// ショート動画の投稿(#258): TikTok。アップロードの画面のキャプションの欄(Draft.js。動画のファイル名が先に入る)に似せたページで、
// 拡張と同じく「関数の文字だけ」を渡して動かす。ファイル名を md の文に入れ替え、クリックも「投稿」もしないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { TIKTOK_SERVICE } from "./sns-tiktok.js";

/** 拡張のビルドと同じく esbuild でまとめ、fillSnsFields の関数の文字を取り出す */
function fillSource(): string {
  const out = buildSync({
    stdin: {
      contents: `import { fillSnsFields } from "./shared/sns"; globalThis.__src = fillSnsFields.toString();`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  const scope: { __src?: string } = {};
  new Function("globalThis", out.outputFiles[0]!.text)(scope);
  assert.ok(scope.__src, "fillSnsFields の文字を取り出せませんでした");
  return scope.__src;
}

// キャプションの欄(Draft.js に似せたもの)。動画のファイル名「video-01」が先に入っている。
// 貼り付け(paste)を受け取り、選ばれた範囲があれば入れ替える。「投稿」のボタンを押すと記録する
const TIKTOK_LIKE = `<!doctype html><html><body>
  <div data-e2e="caption_container"><div class="DraftEditor-root"><div class="DraftEditor-editorContainer">
    <div class="notranslate public-DraftEditor-content" contenteditable="true" role="combobox" id="ed"><div data-contents="true"><div><span data-text="true">video-01</span></div></div></div>
  </div></div></div>
  <button type="button" onclick="window.posted = true">投稿</button>
  <script>
    document.getElementById("ed").addEventListener("paste", (e) => {
      e.preventDefault();
      const ed = document.getElementById("ed");
      const sel = getSelection();
      if (sel && !sel.isCollapsed) ed.textContent = "";
      for (const line of e.clipboardData.getData("text/plain").split("\\n")) { const d = document.createElement("div"); d.textContent = line; ed.append(d); }
    });
  </script>
</body></html>`;

// Draft.js のように、選んだ範囲を selectionchange のあとで(少し遅れて)自分の中に写す欄。
// 貼り付けのときは、写した範囲だけを見る(DOM の選び方を見ない)。範囲を写す前に貼り付けると、文の最後に書き足す
const LAGGING_SELECTION = `<!doctype html><html><body>
  <div data-e2e="caption_container"><div class="public-DraftEditor-content" contenteditable="true" role="combobox" id="ed">video-01</div></div>
  <script>
  {
    const ed = document.getElementById("ed");
    let all = false; // 欄の中身がすべて選ばれていると、欄が知っているか
    let mutedUntil = 0; // 自分で中身を書き換えた直後の selectionchange は見ない(書き換えで選び方が動くため)
    document.addEventListener("selectionchange", () => {
      if (performance.now() < mutedUntil) return;
      setTimeout(() => {
        const sel = getSelection();
        all = !!sel && !sel.isCollapsed && sel.toString() === ed.textContent;
      }, 30);
    });
    const put = (text) => {
      ed.textContent = all ? text : ed.textContent + text;
      all = false;
      mutedUntil = performance.now() + 60;
    };
    ed.addEventListener("paste", (e) => {
      e.preventDefault();
      put(e.clipboardData.getData("text/plain"));
    });
    // 文字の入力(execCommand の insertText。Chrome では textInput が起きる。React・Draft.js はこれを受ける)も、写した範囲だけを見る
    ed.addEventListener("textInput", (e) => {
      e.preventDefault();
      put(e.data);
    });
  }
  </script>
</body></html>`;

describe("fillSnsFields: TikTok (DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let src = "";

  before(async () => {
    src = fillSource();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  it("先に入っている動画のファイル名を、md の文に入れ替える。クリックはせず、「投稿」も押さない", async () => {
    await page.setContent(TIKTOK_LIKE);
    const requests = snsRequests(TIKTOK_SERVICE, { tiktok: "TikTok のキャプション\n#ハッシュタグ" }).map((r) => r.request);
    const r = await page.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        return { results, clicks, value: document.getElementById("ed")!.textContent, posted: (window as unknown as { posted?: boolean }).posted ?? false };
      },
      { src, requests },
    );
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.value, "TikTok のキャプション#ハッシュタグ");
    assert.deepEqual(r.clicks, []);
    assert.equal(r.posted, false);
  });

  it("選んだ範囲を遅れて写す欄でも、ファイル名を入れ替える(書き足さない。2026-12-02 に実機で書き足しになった)", async () => {
    await page.setContent(LAGGING_SELECTION);
    const requests = snsRequests(TIKTOK_SERVICE, { tiktok: "md のキャプション #タグ" }).map((r) => r.request);
    const r = await page.evaluate(
      async ({ src, requests }) => {
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        return { results, value: document.getElementById("ed")!.textContent };
      },
      { src, requests },
    );
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.value, "md のキャプション #タグ");
  });
});
