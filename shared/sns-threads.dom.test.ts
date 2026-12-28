// ショート動画の投稿(#258): Threads。「新規スレッド」の画面(dialog)の欄に、関数の文字だけをページに渡して入れる(拡張と同じ)。
// クリックをしないこと、「投稿」を押さないこと、dialog の外の返信の欄に入れないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { THREADS_SERVICE } from "./sns-threads.js";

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

// 投稿の返信の欄(dialog の外)と、「新規スレッド」の dialog の中の欄。貼り付けを受け取る。「投稿」を押すと記録する
const CREATE_DIALOG = `<!doctype html><html><body>
  <article><div contenteditable="true" role="textbox" aria-label="返信..." id="comment"></div></article>
  <div role="dialog">
    <div role="button">戻る</div>
    <div role="button" tabindex="0" onclick="window.shared = true">投稿</div>
    <div contenteditable="true" role="textbox" aria-label="今なにしてる？" id="cap"><p><br></p></div>
  </div>
  <script>
    document.getElementById("cap").addEventListener("paste", (e) => {
      e.preventDefault();
      const ed = e.currentTarget;
      if (!ed.textContent) ed.innerHTML = "";
      for (const line of e.clipboardData.getData("text/plain").split("\\n")) { const p = document.createElement("p"); p.textContent = line; ed.append(p); }
    });
  </script>
</body></html>`;

describe("Threads の「新規スレッド」の画面に入れる(DOM。#258)", () => {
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

  async function run(html: string, text: string) {
    await page.setContent(html);
    const requests = snsRequests(THREADS_SERVICE, { threads: text }).map((r) => r.request);
    return page.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        return {
          results,
          clicks,
          caption: document.getElementById("cap")?.textContent ?? "",
          comment: document.getElementById("comment")?.textContent ?? "",
          shared: (window as unknown as { shared?: boolean }).shared ?? false,
        };
      },
      { src, requests },
    );
  }

  it("dialog の中の欄に入れる。dialog の外の返信の欄には入れない。クリックはせず、「投稿」も押さない", async () => {
    const r = await run(CREATE_DIALOG, "キャプション\n#ハッシュタグ");
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.caption, "キャプション#ハッシュタグ");
    assert.equal(r.comment, "");
    assert.deepEqual(r.clicks, []);
    assert.equal(r.shared, false);
  });

  it("欄にもう文字があれば、消さずに止める", async () => {
    const r = await run(CREATE_DIALOG.replace('id="cap"><p><br></p></div>', 'id="cap"><p>人が書いた文</p></div>'), "新しい文");
    assert.deepEqual(r.results, ["notEmpty"]);
    assert.equal(r.caption, "人が書いた文");
    assert.equal(r.shared, false);
  });

  it("「新規スレッド」の画面を開いていなければ(返信の欄だけ)notFound で、何も入れない", async () => {
    const r = await run(`<!doctype html><html><body><div contenteditable="true" role="textbox" id="comment"></div></body></html>`, "文");
    assert.deepEqual(r.results, ["notFound"]);
    assert.equal(r.comment, "");
  });
});

// 投稿の画面を開いていない「アクティビティ」の画面(2026-12-28 に保存した HTML の、左の列の作り)。広い画面の列(文字)と狭い画面の列(aria-label)が両方あり、
// 片方だけが見える。「新しいスレッド」を押すと、少しあとに投稿の画面が開く
const feed = (opts: { narrow?: boolean; dialog?: string; noButton?: boolean } = {}) => `<!doctype html><html lang="ja"><body>
  ${
    opts.noButton
      ? ""
      : `<div ${opts.narrow ? 'style="display:none"' : ""}><div role="button" tabindex="0" class="new"><svg width="18" height="18"></svg><div>新しいスレッド</div></div></div>
  <div ${opts.narrow ? "" : 'style="display:none"'}><div aria-label="新しいスレッド" role="button" tabindex="0" class="new"><svg width="18" height="18"></svg></div></div>`
  }
  <article><div role="button">返信</div><div role="button"><div>新しいスレッドについての投稿</div></div><div role="button">再投稿</div></article>
  ${opts.dialog ?? ""}
  <script>
    window.clicks = [];
    document.addEventListener("click", (e) => window.clicks.push(e.target.className || e.target.textContent), true);
    document.querySelectorAll(".new").forEach((b) => b.addEventListener("click", () => setTimeout(() => {
      const d = document.createElement("div");
      d.setAttribute("role", "dialog");
      d.innerHTML = '<div role="button">投稿</div><div contenteditable="true" role="textbox" id="cap"><p><br></p></div>';
      document.body.append(d);
    }, 400)));
  </script>
</body></html>`;

describe("Threads の投稿の画面を開く(openSnsPost。DOM)", () => {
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

  const open = async (html: string) => {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    return page.evaluate(
      async (spec) => {
        const opened = await (globalThis as unknown as { __lastOneClickSnsOpenPost: (s: unknown) => Promise<boolean> }).__lastOneClickSnsOpenPost(spec);
        return { opened, clicks: (window as unknown as { clicks: string[] }).clicks, field: !!document.getElementById("cap") };
      },
      THREADS_SERVICE.openPost,
    );
  };

  it("開いていなければ、見えている「新しいスレッド」だけを 1 回押し、欄が出るまで待つ(広い画面・狭い画面)", async () => {
    for (const narrow of [false, true]) assert.deepEqual(await open(feed({ narrow })), { opened: true, clicks: ["new"], field: true }, `narrow: ${narrow}`);
  });

  it("もう開いていれば、何も押さない", async () => {
    const r = await open(feed({ dialog: '<div role="dialog"><div contenteditable="true" role="textbox" id="cap"><p>書きかけ</p></div></div>' }));
    assert.deepEqual(r, { opened: true, clicks: [], field: true });
  });

  it("ほかのダイアログが開いているとき・ボタンが無いときは、何も押さない", async () => {
    assert.deepEqual(await open(feed({ dialog: '<div role="dialog"><div role="button">閉じる</div></div>' })), { opened: false, clicks: [], field: false });
    assert.deepEqual(await open(feed({ noButton: true })), { opened: false, clicks: [], field: false });
  });
});
