// TikTok のキャプション(Draft.js)で、画面は md の文なのに、欄の中身(editorState)に先のファイル名が残っていた件(2026-12-08)。
// 中身と画面を別に持つ Draft.js に似せた欄で、syncDraftText が中身を md の文にそろえること、クリックも「投稿」もしないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { TIKTOK_SERVICE } from "./sns-tiktok.js";

/** 拡張のビルドと同じく esbuild でまとめ、syncDraftText の関数の文字を取り出す */
function syncSource(): string {
  const out = buildSync({
    stdin: {
      contents: `import { syncDraftText } from "./shared/sns"; globalThis.__src = syncDraftText.toString();`,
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
  assert.ok(scope.__src, "syncDraftText の文字を取り出せませんでした");
  return scope.__src;
}

/**
 * 中身(model)と画面を別に持つ欄。React の印(__reactFiber$)から、editorState と onChange を持つ部品にたどれる。
 * onChange で受けた中身を、少し遅れて画面に描き直す。readd が true なら、1 回目の入れ替えのあとに、ページがもう一度ファイル名を前に足す
 */
const page = (model: string, dom: string, opts: { readd?: boolean; readdLater?: boolean; noCreate?: boolean; draft?: boolean; alternate?: boolean } = {}) => `<!doctype html><html><body>
  <div data-e2e="caption_container"><div class="${opts.draft === false ? "" : "DraftEditor-root"}">
    <div contenteditable="true" id="ed">${dom}</div>
  </div></div>
  <button type="button" onclick="window.posted = true">投稿</button>
  <script>
  {
    class ContentState {
      constructor(t) { this.t = t; }
      getPlainText() { return this.t; }
      ${opts.noCreate ? "" : "static createFromText(t) { return new ContentState(t); }"}
    }
    class EditorState {
      constructor(c) { this.c = c; }
      getCurrentContent() { return this.c; }
      static push(s, c) { return new EditorState(c); }
      static moveSelectionToEnd(s) { return s; }
    }
    const ed = document.getElementById("ed");
    let readd = ${opts.readd ? "true" : "false"};
    const props = { editorState: new EditorState(new ContentState(${JSON.stringify(model)})), onChange: (s) => {
      setTimeout(() => {
        props.editorState = s;
        ed.textContent = s.getCurrentContent().getPlainText();
        if (readd) {
          readd = false;
          setTimeout(() => props.onChange(new EditorState(new ContentState("video-01" + s.getCurrentContent().getPlainText()))), 200);
        }
      }, 30);
    } };
    if (${opts.alternate ? "true" : "false"}) {
      // React のように木を 2 本持ち、描き直すたびに、もう 1 本の木に新しい props を置いて current を切り替える。
      // DOM の印は最初の木(A)を指したまま
      const root = {};
      const tree = () => { const r = { stateNode: root, return: null }; const p = { memoizedProps: null, return: r }; const h = { memoizedProps: { children: [] }, return: p }; return { r, p, h }; };
      const A = tree(), B = tree();
      A.h.alternate = B.h; B.h.alternate = A.h; A.p.alternate = B.p; B.p.alternate = A.p;
      root.current = A.r;
      A.p.memoizedProps = { editorState: props.editorState, onChange: (s) => setTimeout(() => {
        const next = root.current === A.r ? B : A;
        next.p.memoizedProps = { editorState: s, onChange: A.p.memoizedProps.onChange };
        root.current = next.r;
        ed.textContent = s.getCurrentContent().getPlainText();
      }, 30) };
      window.model = () => (root.current === A.r ? A : B).p.memoizedProps.editorState.getCurrentContent().getPlainText();
      ed.__reactFiber$test = A.h;
    } else {
      if (${opts.readdLater ? "true" : "false"}) setTimeout(() => props.onChange(new EditorState(new ContentState("video-01" + props.editorState.getCurrentContent().getPlainText()))), 200);
      window.model = () => props.editorState.getCurrentContent().getPlainText();
      ed.__reactFiber$test = { memoizedProps: { children: [] }, return: { memoizedProps: props, return: null } };
    }
  }
  </script>
</body></html>`;

describe("syncDraftText: Draft.js の欄の中身を md の文にそろえる(TikTok)", () => {
  let browser: Browser;
  let tab: Page;
  let src = "";
  const requests = snsRequests(TIKTOK_SERVICE, { tiktok: "md のキャプション #タグ" }).map(({ request }) => ({ selectors: request.selectors, text: request.text }));
  const run = () =>
    tab.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        const w = window as unknown as { model: () => string; posted?: boolean };
        return { results, clicks, model: w.model(), dom: document.getElementById("ed")!.textContent, posted: w.posted ?? false };
      },
      { src, requests },
    );

  before(async () => {
    src = syncSource();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    tab = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  it("画面は md の文なのに中身にファイル名が残っているとき、中身を md の文にする。クリックはせず、「投稿」も押さない", async () => {
    await tab.setContent(page("video-01md のキャプション #タグ", "md のキャプション #タグ"));
    const r = await run();
    assert.deepEqual(r.results, ["synced"]);
    assert.equal(r.model, "md のキャプション #タグ");
    assert.equal(r.dom, "md のキャプション #タグ");
    assert.deepEqual(r.clicks, []);
    assert.equal(r.posted, false);
  });

  it("DOM の印が前の描き直しの木(alternate)を指していても、今の木の中身を読んで、そろったと分かる", async () => {
    await tab.setContent(page("video-01md のキャプション #タグ", "md のキャプション #タグ", { alternate: true }));
    const r = await run();
    assert.deepEqual(r.results, ["synced"]);
    assert.equal(r.model, "md のキャプション #タグ");
  });

  it("中身がもとから md の文なら、触らない", async () => {
    await tab.setContent(page("md のキャプション #タグ", "md のキャプション #タグ"));
    const r = await run();
    assert.deepEqual(r.results, ["same"]);
  });

  it("入れ替えたあとに、ページがもう一度ファイル名を足しても、もう 1 回入れ替える", async () => {
    await tab.setContent(page("video-01", "video-01", { readd: true }));
    const r = await run();
    assert.deepEqual(r.results, ["synced"]);
    assert.equal(r.model, "md のキャプション #タグ");
  });

  it("中身がもとから md の文でも、あとからページがファイル名を足したら、入れ替える", async () => {
    await tab.setContent(page("md のキャプション #タグ", "md のキャプション #タグ", { readdLater: true }));
    const r = await run();
    assert.deepEqual(r.results, ["synced"]);
    assert.equal(r.model, "md のキャプション #タグ");
  });

  it("中身の文の中の空白が抜けていれば、同じと見なさずに入れ替える", async () => {
    await tab.setContent(page("md のキャプション#タグ", "md のキャプション #タグ"));
    const r = await run();
    assert.deepEqual(r.results, ["synced"]);
    assert.equal(r.model, "md のキャプション #タグ");
  });

  it("Draft.js の欄でなければ、何もしない", async () => {
    await tab.setContent(page("video-01", "video-01", { draft: false }));
    const r = await run();
    assert.deepEqual(r.results, ["none"]);
    assert.equal(r.model, "video-01");
  });

  it("中身を作れない(Draft.js の作りが変わった)ときは、failed", async () => {
    await tab.setContent(page("video-01", "video-01", { noCreate: true }));
    const r = await run();
    assert.deepEqual(r.results, ["failed"]);
  });
});
