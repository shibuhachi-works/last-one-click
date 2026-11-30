// ショート動画の投稿(#258)。X の投稿の欄に入れる関数(fillXCaption)を、拡張と同じように「関数の文字だけ」をページに渡して動かす。
// chrome.scripting.executeScript は関数を文字にして渡すので、外の変数を使っていると動かない。クリックをしないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { X_COMPOSER_SELECTORS } from "./sns.js";

/** 拡張のビルドと同じく esbuild でまとめ、fillXCaption の関数の文字を取り出す */
function fillSource(): string {
  const out = buildSync({
    stdin: {
      contents: `import { fillXCaption } from "./shared/sns"; globalThis.__src = fillXCaption.toString();`,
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
  assert.ok(scope.__src, "fillXCaption の文字を取り出せませんでした");
  return scope.__src;
}

// X の投稿の欄(Draft.js)のように、貼り付け(paste)を受け取って文字を入れる欄。「ポストする」を押すと記録する
const DRAFT_LIKE = `<!doctype html><html><body>
  <div data-testid="tweetTextarea_0" role="textbox"><div contenteditable="true" id="ed"></div></div>
  <button type="button" data-testid="tweetButtonInline" onclick="window.posted = true">ポストする</button>
  <script>
    document.getElementById("ed").addEventListener("paste", (e) => {
      e.preventDefault();
      const t = e.clipboardData.getData("text/plain");
      for (const line of t.split("\\n")) { const d = document.createElement("div"); d.textContent = line; e.target.closest("[contenteditable]").append(d); }
    });
  </script>
</body></html>`;

describe("fillXCaption (DOM。#258)", () => {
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

  /** 関数の文字だけをページに渡して動かす(executeScript と同じ)。クリックの記録と、欄の文字も返す */
  async function run(html: string, text = "1 行目\n#ハッシュタグ") {
    await page.setContent(html);
    return page.evaluate(
      async ({ src, selectors, text }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const result = await (new Function(`return (${src})`)() as (s: string[], t: string) => Promise<string>)(selectors, text);
        const ed = document.querySelector('[contenteditable="true"]');
        return { result, clicks, text: ed?.textContent ?? null, posted: (window as unknown as { posted?: boolean }).posted ?? false };
      },
      { src, selectors: X_COMPOSER_SELECTORS, text },
    );
  }

  it("X の投稿の欄(貼り付けを受け取る欄)に入れる。クリックはせず、「ポストする」も押さない", async () => {
    const r = await run(DRAFT_LIKE);
    assert.equal(r.result, "filled");
    assert.equal(r.text, "1 行目#ハッシュタグ");
    assert.deepEqual(r.clicks, []);
    assert.equal(r.posted, false);
  });

  it("貼り付けを受け取らない欄には、文字の入力として入れる", async () => {
    const r = await run(`<!doctype html><html><body><div role="textbox" contenteditable="true"></div></body></html>`, "キャプション");
    assert.equal(r.result, "filled");
    assert.equal(r.text, "キャプション");
    assert.deepEqual(r.clicks, []);
  });

  it("欄に文字がもうあれば、消さずに止める", async () => {
    const r = await run(DRAFT_LIKE.replace('id="ed"></div>', 'id="ed">人が書いた文</div>'));
    assert.equal(r.result, "notEmpty");
    assert.equal(r.text, "人が書いた文");
  });

  it("欄が無ければ notFound、2 つあれば(返信の欄と新しい投稿の欄など)many で、何も入れない", async () => {
    assert.equal((await run(`<!doctype html><html><body><p>ログインしてください</p></body></html>`)).result, "notFound");
    const two = `<!doctype html><html><body><div role="textbox" contenteditable="true"></div><div role="textbox" contenteditable="true"></div></body></html>`;
    const r = await run(two);
    assert.equal(r.result, "many");
    assert.equal(r.text, "");
  });
});
