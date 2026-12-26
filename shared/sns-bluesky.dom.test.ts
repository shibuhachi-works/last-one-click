// Bluesky の投稿(#474)。「新しい投稿」の画面(dialog)に似せたページで、拡張と同じく「関数の文字だけ」を渡して動かす。
// クリックをしないこと、「投稿」を押さないこと、dialog の外の欄に入れないこと、アカウントに自分のものだけを読むことを見る。
// 似せたページは、公開されている Bluesky の Web 版のソースから作った。実機の HTML ではまだ確かめていない
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { BLUESKY_SERVICE } from "./sns-bluesky.js";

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

const EMPTY = '<p data-placeholder="最近どう？" class="is-empty"><br></p>';
const nav = (profile = "プロフィール", accounts = "アカウントを切り替える") => `<div role="navigation">
  <button aria-label="${accounts}"><div data-testid="userAvatarImage"><img src="https://example.com/me.jpg"></div></button>
  <a role="link" href="/" aria-label="ホーム"></a>
  <a role="link" href="/profile/me.example.com" aria-label="${profile}"></a>
  <button aria-label="新しい投稿を作成">新しい投稿</button>
</div>`;
// タイムライン(ほかの人の名前とアイコン)と、dialog の外の書ける欄
const FEED = `<main><a href="/profile/other.example.com" aria-label="プロフィール"><img src="https://example.com/other.jpg"></a>
  <div contenteditable="true" role="textbox" id="outside"></div></main>`;
const dialog = (editors: string) => `<div role="dialog" aria-modal="true">
  <div data-testid="composePostView">
    <button aria-label="キャンセル">キャンセル</button>
    <button data-testid="composerPublishBtn" aria-label="投稿を公開" onclick="window.posted = true">投稿</button>
    ${editors}
  </div></div>`;
const editor = (inner = EMPTY) => `<div class="tiptap ProseMirror ProseMirror-light" contenteditable="true" translate="no">${inner}</div>`;
// ProseMirror と同じく、貼り付けを自分で受けて 1 行を 1 段落にする
const SCRIPT = `<script>
  document.querySelectorAll(".ProseMirror").forEach((ed) => ed.addEventListener("paste", (e) => {
    e.preventDefault();
    ed.replaceChildren(...e.clipboardData.getData("text/plain").split("\\n").map((line) => {
      const p = document.createElement("p");
      if (line) p.textContent = line; else p.append(document.createElement("br"));
      return p;
    }));
  }));
</script>`;
const html = (body: string) => `<!doctype html><html><body>${nav()}${FEED}${body}${SCRIPT}</body></html>`;

describe("Bluesky の「新しい投稿」の画面に入れる(DOM。#474)", () => {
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

  async function fill(body: string) {
    await page.setContent(html(body));
    return page.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        return {
          results,
          clicks,
          lines: Array.from(document.querySelectorAll(".ProseMirror p")).map((p) => p.textContent),
          outside: document.getElementById("outside")!.textContent,
          posted: (window as unknown as { posted?: boolean }).posted ?? false,
        };
      },
      { src: src.fill, requests: snsRequests(BLUESKY_SERVICE, { bluesky: "1 行目\n\n#ハッシュタグ" }).map((r) => r.request) },
    );
  }

  it("dialog の中の欄に、改行どおりに入れる。dialog の外の欄には入れない。クリックはせず、「投稿」も押さない", async () => {
    assert.deepEqual(await fill(dialog(editor())), { results: ["filled"], clicks: [], lines: ["1 行目", "", "#ハッシュタグ"], outside: "", posted: false });
  });

  it("composePostView の目印が無くなっても、dialog の中の ProseMirror の欄に入れる", async () => {
    const r = await fill(dialog(editor()).replace(' data-testid="composePostView"', ""));
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.posted, false);
  });

  it("欄にもう文字があれば、消さずに止める", async () => {
    const r = await fill(dialog(editor("<p>人が書いた文</p>")));
    assert.deepEqual(r.results, ["notEmpty"]);
    assert.deepEqual(r.lines, ["人が書いた文"]);
  });

  it("投稿を足して欄が 2 つあれば、どれか分からないので入れずに止める", async () => {
    const r = await fill(dialog(editor() + editor()));
    assert.deepEqual(r.results, ["many"]);
    assert.deepEqual(r.lines, ["", ""]);
  });

  it("「新しい投稿」の画面を開いていなければ notFound で、何も入れない", async () => {
    const r = await fill("");
    assert.deepEqual(r.results, ["notFound"]);
    assert.equal(r.outside, "");
  });

  it("ログイン中のアカウントは、左の欄からハンドルとアイコンを読む(日本語・英語・韓国語)。ほかの人のものは使わず、読めなければ出さない", async () => {
    const read = async (body: string) => {
      await page.setContent(`<!doctype html><html><body>${body}</body></html>`);
      return page.evaluate(({ src, spec }) => (new Function(`return (${src})`)() as (s: unknown) => unknown)(spec), { src: src.account, spec: BLUESKY_SERVICE.account });
    };
    const me = { name: "@me.example.com", iconUrl: "https://example.com/me.jpg" };
    assert.deepEqual(await read(FEED + nav()), me);
    assert.deepEqual(await read(FEED + nav("Profile", "Switch accounts")), me);
    assert.deepEqual(await read(FEED + nav("프로필", "계정 전환")), me);
    assert.equal(await read(FEED), null);
  });
});
