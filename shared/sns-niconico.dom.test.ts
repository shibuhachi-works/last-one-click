// ショート動画の投稿(#258): ニコニコ動画。ニコニコガレージの「動画情報を入力」の画面に似せたページで、
// 拡張と同じく「関数の文字だけ」を渡して動かす。タイトルは入れ替え、説明文は見た目で書くほうの欄にだけ入れ、何も押さないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { NICONICO_SERVICE } from "./sns-niconico.js";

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
