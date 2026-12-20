// X の投票と Threads のアンケートを、extension/src/sns-settings.ts と同じ関数で入れる(DOM)。
// 似せたページは、X の画面の data-testid(createPollButton・selectPollDays など)と Threads の欄の placeholder から作った。実機の HTML ではまだ確かめていない
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsSettingRequests, type SnsFrontMatterKey, type SnsService } from "./sns.js";
import { X_SERVICE } from "./sns-x.js";
import { THREADS_SERVICE } from "./sns-threads.js";

function settingsScript(): string {
  const out = buildSync({
    entryPoints: [new URL("../extension/src/sns-settings.ts", import.meta.url).pathname],
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

const options = (n: number, selected: number) => Array.from({ length: n }, (_, i) => `<option value="${i}" ${i === selected ? "selected" : ""}>${i}</option>`).join("");

// X の「ポストする」の画面。「投票を追加」で選択肢 2 つと期間のプルダウンが出る。「選択肢を追加」で 4 つまで増える
const xPage = (opts: { disabled?: boolean; inline?: boolean; homePollOpen?: boolean } = {}) => `<!doctype html><html><body>
${opts.homePollOpen ? '<div class="home"><div data-testid="tweetTextarea_0" contenteditable="true"></div><div id="home-poll"><input name="Choice1" value="前の1"><input name="Choice2" value="前の2"><button data-testid="addPollChoice" aria-label="選択肢を追加" onclick="window.pressed.push(\'home-add\')">+</button></div></div>' : ""}
${opts.inline ? '<div class="home"><div data-testid="tweetTextarea_0" contenteditable="true"></div><button data-testid="createPollButton" aria-label="投票を追加" onclick="window.pressed.push(\'home-poll\')">p</button></div>' : ""}
<div role="dialog" aria-modal="true">
  <div data-testid="tweetTextarea_0" contenteditable="true"></div>
  <div id="poll"></div>
  <button data-testid="createPollButton" aria-label="投票を追加" ${opts.disabled ? 'disabled aria-disabled="true"' : ""}>p</button>
  <button data-testid="tweetButton" onclick="window.pressed.push('ポストする')">ポストする</button>
</div>
<script>
{
  window.pressed = [];
  window.clicks = [];
  const poll = document.getElementById("poll");
  const addInput = () => {
    const n = poll.querySelectorAll("input").length + 1;
    const i = document.createElement("input");
    i.name = "Choice" + n;
    i.placeholder = "選択肢" + n;
    poll.querySelector(".choices").append(i);
  };
  document.querySelector('[role="dialog"] [data-testid="createPollButton"]').addEventListener("click", () => {
    window.clicks.push("投票を追加");
    setTimeout(() => {
      poll.innerHTML = '<div class="choices"></div><button data-testid="addPollChoice" aria-label="選択肢を追加">+</button>' +
        '<select data-testid="selectPollDays">${options(8, 1)}</select>' +
        '<select data-testid="selectPollHours">${options(24, 0)}</select>' +
        '<select data-testid="selectPollMinutes">${options(60, 0)}</select>';
      addInput(); addInput();
      poll.querySelector('[data-testid="addPollChoice"]').addEventListener("click", () => {
        window.clicks.push("選択肢を追加");
        if (poll.querySelectorAll("input").length < 4) setTimeout(addInput, 50);
      });
    }, 100);
  });
}
</script>
</body></html>`;

// Threads の「新規スレッド」の画面。「アンケートを追加」で、はい・いいえ・別の選択肢を追加 の欄が出て、3 つ目に入れると 4 つ目が出る
const threadsPage = () => `<!doctype html><html><body>
<div role="dialog">
  <div contenteditable="true" role="textbox"></div>
  <div id="poll"></div>
  <div role="button" tabindex="0"><svg aria-label="アンケートを追加" role="img"><title>アンケートを追加</title></svg></div>
  <div role="button" tabindex="0" onclick="window.pressed.push('投稿')">投稿</div>
</div>
<script>
{
  window.pressed = [];
  window.clicks = [];
  const poll = document.getElementById("poll");
  const add = (ph) => { const i = document.createElement("input"); i.type = "text"; i.placeholder = ph; poll.append(i); return i; };
  document.querySelector('svg[aria-label="アンケートを追加"]').closest('[role="button"]').addEventListener("click", () => {
    window.clicks.push("アンケートを追加");
    setTimeout(() => {
      add("はい"); add("いいえ");
      const third = add("別の選択肢を追加");
      third.addEventListener("input", () => { if (third.value && poll.querySelectorAll("input").length < 4) setTimeout(() => add("別の選択肢を追加"), 50); });
    }, 100);
  });
}
</script>
</body></html>`;

describe("fillSnsSettings: X の投票・Threads のアンケート(DOM)", () => {
  let browser: Browser;
  let page: Page;
  let script = "";

  before(async () => {
    script = settingsScript();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  async function run(service: SnsService, html: string, texts: Partial<Record<SnsFrontMatterKey, string>>) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const requests = snsSettingRequests(service, texts).map((r) => r.request);
    return page.evaluate(async (requests) => {
      const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown) => Promise<string[]>; pressed: string[]; clicks: string[] };
      const results = await w.__lastOneClickSnsSettings(requests);
      const values = Array.from(document.querySelectorAll("#poll input")).map((i) => (i as HTMLInputElement).value);
      const selects = Array.from(document.querySelectorAll("#poll select")).map((s) => (s as HTMLSelectElement).value);
      return { results, values, selects, pressed: w.pressed, clicks: w.clicks };
    }, requests);
  }

  it("X: 「投票を追加」を押し、選択肢を 4 つ入れ(足りない欄は「選択肢を追加」で足す)、期間を合わせる。「ポストする」は押さない", async () => {
    const r = await run(X_SERVICE, xPage(), { x_poll: '["龍", "羊", "馬", "蛇"]', x_poll_duration: "2h30m" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["龍", "羊", "馬", "蛇"]);
    assert.deepEqual(r.selects, ["0", "2", "30"]);
    assert.deepEqual(r.clicks, ["投票を追加", "選択肢を追加", "選択肢を追加"]);
    assert.deepEqual(r.pressed, []);
  });

  it("X: 期間を書かなければ、プルダウンは初期値(1 日)のまま", async () => {
    const r = await run(X_SERVICE, xPage(), { x_poll: "[はい, いいえ]" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["はい", "いいえ"]);
    assert.deepEqual(r.selects, ["1", "0", "0"]);
    assert.deepEqual(r.clicks, ["投票を追加"]);
  });

  it("X: 後ろにホームの上の欄が残っていても、前に開いている画面の投票を使う", async () => {
    const r = await run(X_SERVICE, xPage({ inline: true }), { x_poll: "[A, B]" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["A", "B"]);
    assert.deepEqual(r.pressed, []);
  });

  it("X: 後ろのホームで投票が開いていても、前の画面の「投票を追加」を押して前の画面に入れる(後ろの選択肢は変えない)", async () => {
    const r = await run(X_SERVICE, xPage({ homePollOpen: true }), { x_poll: "[A, B, C]" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["A", "B", "C"]);
    assert.deepEqual(r.clicks, ["投票を追加", "選択肢を追加"]);
    assert.deepEqual(r.pressed, []);
    const home = await page.evaluate(() => Array.from(document.querySelectorAll("#home-poll input")).map((i) => (i as HTMLInputElement).value));
    assert.deepEqual(home, ["前の1", "前の2"]);
  });

  it("X: 投票がもう開いていれば「投票を追加」は押さず、多く残った選択肢は空にする", async () => {
    await page.setContent(xPage());
    await page.addScriptTag({ content: script });
    const first = snsSettingRequests(X_SERVICE, { x_poll: "[1, 2, 3]" }).map((x) => x.request);
    const second = snsSettingRequests(X_SERVICE, { x_poll: "[A, B]" }).map((x) => x.request);
    const r = await page.evaluate(
      async ([first, second]) => {
        const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown) => Promise<string[]>; clicks: string[] };
        await w.__lastOneClickSnsSettings(first);
        const before = w.clicks.length;
        const results = await w.__lastOneClickSnsSettings(second);
        const values = Array.from(document.querySelectorAll("#poll input")).map((i) => (i as HTMLInputElement).value);
        return { results, values, more: w.clicks.slice(before) };
      },
      [first, second],
    );
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["A", "B", ""]);
    assert.deepEqual(r.more, []);
  });

  it("X: 画像・動画を付けて「投票を追加」が押せないときは、押さずに pollDisabled", async () => {
    const r = await run(X_SERVICE, xPage({ disabled: true }), { x_poll: "[A, B]" });
    assert.deepEqual(r.results, ["pollDisabled"]);
    assert.deepEqual(r.clicks, []);
  });

  it("X: 選択肢の数が合わなければ、何も押さずに badPoll", async () => {
    const r = await run(X_SERVICE, xPage(), { x_poll: "[A]" });
    assert.deepEqual(r.results, ["badPoll"]);
    assert.deepEqual(r.clicks, []);
  });

  it("Threads: 「アンケートを追加」(アイコン)を押し、入れると出る次の欄にも順に入れる。「投稿」は押さない", async () => {
    const r = await run(THREADS_SERVICE, threadsPage(), { threads_poll: "[龍, 羊, 馬, 蛇]" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["龍", "羊", "馬", "蛇"]);
    assert.deepEqual(r.clicks, ["アンケートを追加"]);
    assert.deepEqual(r.pressed, []);
  });

  it("Threads: 選択肢が 2 つなら、3 つ目の欄は空のまま", async () => {
    const r = await run(THREADS_SERVICE, threadsPage(), { threads_poll: "[はい, いいえ]" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["はい", "いいえ", ""]);
  });
});
