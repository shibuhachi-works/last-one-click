// ショート動画の投稿(#258): YouTube。YouTube Studio のアップロードの画面(「詳細」)に似せたページで、fillSnsFields を
// 拡張と同じように「関数の文字だけ」をページに渡して動かす。クリックをせず、「公開」を押さないことも見る。
// 似せたページは画面の作りの見当で、実機の YouTube Studio ではまだ確かめていない
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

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

// YouTube Studio の「詳細」に似せたページ。タイトルには Studio が先にファイル名を入れている。「公開」を押すと記録する
const studio = (description = "") => `<!doctype html><html><body>
  <ytcp-uploads-dialog>
    <ytcp-social-suggestions-textbox id="title-textarea"><div id="container"><div id="textbox" contenteditable="true">video-01.mp4</div></div></ytcp-social-suggestions-textbox>
    <ytcp-social-suggestions-textbox id="description-textarea"><div id="container"><div id="textbox" contenteditable="true">${description}</div></div></ytcp-social-suggestions-textbox>
    <button type="button" onclick="window.published = true">公開</button>
  </ytcp-uploads-dialog>
</body></html>`;

describe("fillSnsFields: YouTube Studio(DOM。#258)", () => {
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

  async function run(html: string, texts: { youtube_title?: string; youtube?: string }) {
    await page.setContent(html);
    const requests = snsRequests(YOUTUBE_SERVICE, texts).map((r) => r.request);
    return page.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        const values = Array.from(document.querySelectorAll('[contenteditable="true"]')).map((el) => el.textContent ?? "");
        return { results, clicks, values, published: (window as unknown as { published?: boolean }).published ?? false };
      },
      { src, requests },
    );
  }

  it("タイトル(ファイル名が入っている)を入れ替え、説明に入れる。クリックはせず、「公開」も押さない", async () => {
    const r = await run(studio(), { youtube_title: "動画のタイトル", youtube: "説明の文 #ハッシュタグ" });
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.values, ["動画のタイトル", "説明の文 #ハッシュタグ"]);
    assert.deepEqual(r.clicks, []);
    assert.equal(r.published, false);
  });

  it("説明にもう文字があれば、消さずに止める(タイトルは入れ替える)", async () => {
    const r = await run(studio("人が書いた説明"), { youtube_title: "動画のタイトル", youtube: "md の説明" });
    assert.deepEqual(r.results, ["filled", "notEmpty"]);
    assert.deepEqual(r.values, ["動画のタイトル", "人が書いた説明"]);
    assert.deepEqual(r.clicks, []);
    assert.equal(r.published, false);
  });
});
