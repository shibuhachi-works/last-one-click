// ショート動画の投稿(#258): Instagram の「新規投稿を作成」の画面のスイッチ(AI ラベル・「いいね！」数を隠す・コメントをオフ)を、
// extension/src/sns-settings.ts と同じ関数で入れる。似せたページは、2026-12-02 に保存した画面の HTML の作り
// (dialog の中の input[role="switch"][type="checkbox"]。決まった名前は無く、同じ段の文字で見分ける)に合わせた
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsSettingRequests, type SnsFrontMatterKey } from "./sns.js";
import { INSTAGRAM_SERVICE } from "./sns-instagram.js";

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

const row = (title: string, desc: string, on = false) =>
  `<div class="row"><div><span>${title}</span><span>${desc}</span></div><div><input type="checkbox" role="switch" aria-checked="${on}" ${on ? "checked" : ""}></div></div>`;

const page_ = (opts: { aiOn?: boolean } = {}) => `<!doctype html><html><body>
<div role="dialog" aria-label="新規投稿を作成">
  <div role="button" id="share" onclick="window.pressed.push('シェア')">シェア</div>
  <div contenteditable="true" role="textbox" aria-label="キャプションを追加…"></div>
  ${row("AIラベルを追加", "AIで作成されたリアルな写真や動画には、このラベルが必須です。", opts.aiOn)}
  ${row("自動生成キャプション", "聴覚障がいのある方のために、ビデオに自動生成キャプションを追加できます。")}
  ${row("この投稿の「いいね！」数と閲覧数を非表示にする", "この投稿の「いいね！」数と閲覧数は他の人には表示されません。")}
  ${row("コメントをオフにする", "投稿の上部にある[···]メニューからこの設定を変更できます。")}
</div>
<script>
{
  window.pressed = [];
  window.clicks = [];
  for (const sw of document.querySelectorAll('input[role="switch"]')) {
    sw.addEventListener("click", () => {
      window.clicks.push(sw.closest(".row").textContent.slice(0, 8));
      sw.setAttribute("aria-checked", String(sw.checked));
    });
  }
}
</script>
</body></html>`;

describe("fillSnsSettings: Instagram の投稿画面のスイッチ(DOM。#258)", () => {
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

  async function run(html: string, texts: Partial<Record<SnsFrontMatterKey, string>>) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const requests = snsSettingRequests(INSTAGRAM_SERVICE, texts).map((r) => r.request);
    return page.evaluate(async (requests) => {
      const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown) => Promise<string[]>; pressed: string[]; clicks: string[] };
      const results = await w.__lastOneClickSnsSettings(requests);
      const on = Array.from(document.querySelectorAll('input[role="switch"]')).map((s) => (s as HTMLInputElement).checked);
      return { results, on, pressed: w.pressed, clicks: w.clicks };
    }, requests);
  }

  it("md の値と違うスイッチだけを押す。同じ段の文字で見分け、ほかのスイッチと「シェア」は押さない", async () => {
    const r = await run(page_(), { instagram_ai_label: "いいえ", instagram_hide_likes: "はい", instagram_comments_off: "はい" });
    assert.deepEqual(r.results, ["filled", "filled", "filled"]);
    // AI ラベル(もとからオフ)・自動生成キャプション(md に無い)は触らない
    assert.deepEqual(r.on, [false, false, true, true]);
    assert.equal(r.clicks.length, 2);
    assert.deepEqual(r.pressed, []);
  });

  it("オンのスイッチを、md の いいえ でオフにする。値が分からなければ何もしない", async () => {
    const r = await run(page_({ aiOn: true }), { instagram_ai_label: "no", instagram_comments_off: "たぶん" });
    assert.deepEqual(r.results, ["filled", "invalid"]);
    assert.deepEqual(r.on, [false, false, false, false]);
    assert.deepEqual(r.pressed, []);
  });

  it("投稿画面でなく、スイッチが無ければ notFound", async () => {
    const r = await run("<!doctype html><html><body><p>ホーム</p><script>window.pressed=[];window.clicks=[];</script></body></html>", { instagram_hide_likes: "はい" });
    assert.deepEqual(r.results, ["notFound"]);
  });
});
