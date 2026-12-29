// 投稿の画面が開いているかの判定(X・Bluesky。shared/sns-open-url.ts)。拡張と同じく、関数の文字だけをページに渡して動かす。
// 似せたページは、X の data-testid と、公開されている Bluesky の Web 版のソースの作りに合わせた。実機ではまだ確かめていない
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { BLUESKY_SERVICE } from "./sns-bluesky.js";
import type { SnsOpenUrl } from "./sns-open-url.js";
import { X_SERVICE } from "./sns-x.js";

function source(): string {
  const out = buildSync({
    stdin: { contents: `import { readSnsPostState } from "./shared/sns-open-url"; globalThis.__src = readSnsPostState.toString();`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  const scope: { __src?: string } = {};
  new Function("globalThis", out.outputFiles[0]!.text)(scope);
  assert.ok(scope.__src);
  return scope.__src;
}

const box = (text = "") => `<div data-testid="tweetTextarea_0" role="textbox" contenteditable="true" style="width:200px;height:20px">${text}</div>`;
const modal = (html: string) => `<div role="dialog" aria-modal="true">${html}</div>`;

describe("投稿の画面が開いているか(DOM)", () => {
  let browser: Browser;
  let page: Page;
  let src = "";
  before(async () => {
    src = source();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  async function read(url: string, html: string, spec: SnsOpenUrl, dialogOnly = false) {
    await page.unrouteAll();
    await page.route("**/*", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="ja"><body>${html}</body></html>` }));
    await page.goto(url);
    return page.evaluate(({ src, spec, dialogOnly }) => (new Function(`return (${src})`)() as (s: unknown, d: boolean) => string)(spec, dialogOnly), { src, spec, dialogOnly });
  }
  const x = X_SERVICE.openUrl!;
  const bs = BLUESKY_SERVICE.openUrl!;

  it("X: 通知の画面は閉じている。ホームの上の欄・「ポストする」の画面は開いている", async () => {
    assert.equal(await read("https://x.com/notifications", `<input value="検索の言葉"><article>通知</article>`, x), "closed");
    assert.equal(await read("https://x.com/home", box(), x), "open");
    assert.equal(await read("https://x.com/compose/post", box() + modal(box()), x), "open");
  });

  it("X: 移ったあとは、後ろのホームの欄だけでは開いたことにしない", async () => {
    assert.equal(await read("https://x.com/compose/post", box(), x, true), "closed");
    assert.equal(await read("https://x.com/compose/post", box() + modal(box()), x, true), "open");
  });

  it("X: 個別のポストの返信の欄は、投稿の画面に数えない。返信やメッセージに書きかけの文字があれば typed", async () => {
    assert.equal(await read("https://x.com/a/status/1", box(), x), "closed");
    assert.equal(await read("https://x.com/a/status/1", box("書きかけ"), x), "typed");
    assert.equal(await read("https://x.com/messages/1", `<div contenteditable="true">書きかけ</div>`, x), "typed");
    assert.equal(await read("https://x.com/messages/1", `<div contenteditable="true"><br></div><textarea></textarea>`, x), "closed");
  });

  it("Bluesky: 通知の画面は閉じている。投稿の画面は開いている。チャットの書きかけは typed", async () => {
    const editor = `<div data-testid="composePostView"><div class="ProseMirror" contenteditable="true"><p>a</p></div></div>`;
    assert.equal(await read("https://bsky.app/notifications", `<button aria-label="新しい投稿">新しい投稿</button>`, bs), "closed");
    assert.equal(await read("https://bsky.app/", modal(editor), bs, true), "open");
    assert.equal(await read("https://bsky.app/messages/1", `<textarea>書きかけ</textarea>`, bs), "typed");
  });

  it("開く URL と別のオリジンでは移らない", async () => {
    assert.equal(await read("https://twitter.com/home", "", x), "other");
  });
});
