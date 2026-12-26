// ショート動画の投稿(#258): ニコニコ動画。ニコニコガレージの「動画情報を入力」の画面に似せたページで、
// 拡張と同じく「関数の文字だけ」を渡して動かす。タイトルは入れ替え、説明文は見た目で書くほうの欄にだけ入れ、何も押さないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests, snsSettingRequests, type SnsFrontMatterKey } from "./sns.js";
import { NICONICO_GENRES, NICONICO_SERVICE } from "./sns-niconico.js";

/** 拡張のビルドと同じく esbuild でまとめ、ページに渡す関数の文字を取り出す */
function sources(): { fill: string; account: string } {
  const out = buildSync({
    stdin: {
      contents: `import { fillSnsFields, readSnsAccount } from "./shared/sns"; globalThis.__src = { fill: fillSnsFields.toString(), account: readSnsAccount.toString() };`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  const scope: { __src?: { fill: string; account: string } } = {};
  new Function("globalThis", out.outputFiles[0]!.text)(scope);
  assert.ok(scope.__src, "関数の文字を取り出せませんでした");
  return scope.__src;
}

// 保存した画面(2026-12-26)の、要る所だけの形。説明文の欄は Quill で、貼り付けを自分で受けて段落に分ける。
// #descriptionForm には、HTML で書くための欄もある。一覧の検索の欄が後ろに残る
const page_ = (description = "", htmlMode = false) => `<!doctype html><html><body>
  <header><a href="https://www.nicovideo.jp/my?cmnhd_ref=device%3Dpc%26pos%3Dheader"><div><img src="https://example.com/icon.jpg"></div><span>見本の投稿者</span></a></header>
  <a href="https://www.nicovideo.jp/my?ref=garage_menu"><li>左の欄の名前</li></a>
  <input name="keyword" type="text" placeholder="動画を検索">
  <div role="dialog" aria-modal="true">
    <button type="button">下書き保存</button><button type="button">投稿内容を確認</button>
    <div id="titleForm"><label>動画タイトル</label><input name="title" type="text" value="video-01"></div>
    <div id="descriptionForm">
      <div ${htmlMode ? 'style="display:none"' : ""}><div class="ql-container"><div class="ql-editor" contenteditable="true" data-placeholder="動画説明文を入力..."><p>${description || "<br>"}</p></div>
        <div class="ql-tooltip" style="display:none"><input type="text" data-link="https://quilljs.com"></div></div></div>
      <div ${htmlMode ? "" : 'style="display:none"'}><div class="ql-container"><div class="ql-editor" contenteditable="true" data-placeholder="HTMLで動画説明文を入力..."><p><br></p></div></div></div>
    </div>
  </div>
  <script>
    document.querySelectorAll(".ql-editor").forEach((ed) => ed.addEventListener("paste", (e) => {
      e.preventDefault();
      ed.replaceChildren(...e.clipboardData.getData("text/plain").split("\\n").map((line) => {
        const p = document.createElement("p");
        if (line) p.textContent = line; else p.append(document.createElement("br"));
        return p;
      }));
    }));
  </script>
</body></html>`;

describe("fillSnsFields: ニコニコ動画 (DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let src: { fill: string; account: string };

  before(async () => {
    src = sources();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  const fill = () =>
    page.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        const [visual, html] = Array.from(document.querySelectorAll(".ql-editor"));
        return {
          results,
          clicks,
          title: document.querySelector<HTMLInputElement>('input[name="title"]')!.value,
          keyword: document.querySelector<HTMLInputElement>('input[name="keyword"]')!.value,
          lines: Array.from(visual!.querySelectorAll("p")).map((p) => p.textContent),
          html: html!.textContent,
        };
      },
      { src: src.fill, requests: snsRequests(NICONICO_SERVICE, { niconico_title: "タイトル #tag", niconico: "1 行目\n\n#ハッシュタグ" }).map((r) => r.request) },
    );

  it("タイトルのファイル名を入れ替え、説明文を改行どおりに入れる。HTML の欄・検索の欄には入れず、何も押さない", async () => {
    await page.setContent(page_());
    const r = await fill();
    assert.deepEqual(r, { results: ["filled", "filled"], clicks: [], title: "タイトル #tag", keyword: "", lines: ["1 行目", "", "#ハッシュタグ"], html: "" });
  });

  it("説明文にもう文字があれば、消さずに止める", async () => {
    await page.setContent(page_("自分で書いた文"));
    const r = await fill();
    assert.deepEqual(r.results, ["filled", "notEmpty"]);
    assert.deepEqual(r.lines, ["自分で書いた文"]);
  });

  it("HTML で書く欄に切り替えてあるときは、説明文を入れずに知らせる(HTML として読まれ、改行が消えるため)", async () => {
    await page.setContent(page_("", true));
    const r = await fill();
    assert.deepEqual(r.results, ["filled", "notFound"]);
    assert.equal(r.html, "");
  });

  it("ログイン中のアカウントは、上の帯の名前とアイコンを読む", async () => {
    await page.setContent(page_());
    const a = await page.evaluate(({ src, spec }) => (new Function(`return (${src})`)() as (s: unknown) => unknown)(spec), { src: src.account, spec: NICONICO_SERVICE.account });
    assert.deepEqual(a, { name: "見本の投稿者", iconUrl: "https://example.com/icon.jpg" });
  });
});

// ジャンル・シリーズの欄(MUI の Select)。click では開かず、Enter か mousedown で開く。一覧は body の最後に出て、選ぶか Escape で閉じる。
// 閉じた一覧が少し残る(本物は薄くなって消える)。本物の MUI でも、手元で同じ結果になることを確かめた(2026-12-27)
const selects = (series: string[] | null) => `<!doctype html><html><body>
  <div role="dialog" aria-modal="true">
    <div><div><label>ジャンルの設定</label></div><div class="sel" data-items='${JSON.stringify(NICONICO_GENRES.map(([n]) => n))}' data-empty="ジャンルを選択..."></div></div>
    <div><div><label>シリーズの設定</label></div>${series ? `<div class="sel" data-items='${JSON.stringify(series)}' data-empty="シリーズを選択..."></div>` : ""}<button>シリーズの新規作成</button></div>
    <div><div><label>公開設定</label></div><div class="sel" data-items='["公開","非公開"]' data-empty="公開"></div></div>
    <button>投稿内容を確認</button>
  </div>
  <script>
    window.clicks = [];
    document.addEventListener("click", (e) => window.clicks.push(e.target.textContent), true);
    document.querySelectorAll(".sel").forEach((host, n) => {
      const box = document.createElement("div");
      box.setAttribute("role", "combobox"); box.setAttribute("aria-haspopup", "listbox"); box.setAttribute("aria-expanded", "false"); box.tabIndex = 0;
      box.textContent = host.dataset.empty;
      host.append(box);
      box.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        const menu = document.createElement("div");
        menu.innerHTML = '<ul role="listbox" id="list' + n + '"></ul>';
        const close = () => { box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-controls"); menu.firstChild.removeAttribute("id"); setTimeout(() => menu.remove(), 400); };
        for (const name of [host.dataset.empty, ...JSON.parse(host.dataset.items)]) {
          const li = document.createElement("li");
          li.setAttribute("role", "option"); li.textContent = name;
          li.addEventListener("click", () => { box.textContent = name; close(); });
          menu.firstChild.append(li);
        }
        menu.addEventListener("keydown", (k) => { if (k.key === "Escape") close(); });
        document.body.append(menu);
        box.setAttribute("aria-expanded", "true"); box.setAttribute("aria-controls", "list" + n);
      });
    });
  </script>
</body></html>`;

describe("fillSnsSettings: ニコニコ動画のジャンル・シリーズ (DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let script = "";

  before(async () => {
    script = buildSync({
      entryPoints: [new URL("../extension/src/sns-settings.ts", import.meta.url).pathname],
      bundle: true,
      format: "iife",
      target: "chrome120",
      write: false,
    }).outputFiles[0]!.text;
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  const fill = async (series: string[] | null, md: Partial<Record<SnsFrontMatterKey, string>>, times = 1) => {
    await page.setContent(selects(series));
    await page.addScriptTag({ content: script });
    const requests = snsSettingRequests(NICONICO_SERVICE, md).map((r) => r.request);
    let results: unknown;
    for (let i = 0; i < times; i++) {
      results = await page.evaluate((r) => (globalThis as unknown as { __lastOneClickSnsSettings: (r: unknown) => Promise<string[]> }).__lastOneClickSnsSettings(r), requests);
    }
    return page.evaluate(
      (results) => ({
        results,
        boxes: Array.from(document.querySelectorAll('[role="combobox"]')).map((b) => b.textContent),
        open: document.querySelectorAll('[aria-expanded="true"]').length,
        clicks: (window as unknown as { clicks: string[] }).clicks,
      }),
      results,
    );
  };

  it("md の項目だけを押して選ぶ。もう一度動かしても、選んであるものは押さない", async () => {
    const r = await fill(["見本のシリーズ", "ほか"], { niconico_genre: "game", niconico_series: "見本のシリーズ" }, 2);
    assert.deepEqual(r, { results: ["filled", "filled"], boxes: ["ゲーム", "見本のシリーズ", "公開"], open: 0, clicks: ["ゲーム", "見本のシリーズ"] });
  });

  it("シリーズの名前がジャンルと同じでも、閉じかけのジャンルの一覧ではなく、シリーズの一覧から選ぶ", async () => {
    const r = await fill(["ゲーム"], { niconico_genre: "料理", niconico_series: "ゲーム" });
    assert.deepEqual([r.results, r.boxes], [["filled", "filled"], ["料理", "ゲーム", "公開"]]);
  });

  it("一覧に無い・同じ名前が 2 つある・シリーズを作っていないときは、選ばずに閉じて知らせる", async () => {
    for (const series of [["ほか"], ["見本", "見本"], null]) {
      const r = await fill(series, { niconico_series: "見本" });
      assert.deepEqual([r.results, r.open, r.clicks], [["noItem"], 0, []], String(series));
    }
  });

  it("押さない文字の入った名前(「公開」など)のシリーズは、選ばずに閉じる", async () => {
    const r = await fill(["公開収録"], { niconico_series: "公開収録" });
    assert.deepEqual([r.results, r.open, r.clicks], [["failed"], 0, []]);
  });
});
