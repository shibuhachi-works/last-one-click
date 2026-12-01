// ショート動画の投稿(#258): Instagram。「作成」の画面(dialog)の Lexical の欄に、関数の文字だけをページに渡して入れる(拡張と同じ)。
// クリックをしないこと、「シェア」を押さないこと、dialog の外のコメントの欄に入れないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { INSTAGRAM_SERVICE } from "./sns-instagram.js";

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

// フィードのコメントの欄(dialog の外)と、「作成」の dialog の中の Lexical のような欄。貼り付けを受け取る。「シェア」を押すと記録する
const CREATE_DIALOG = `<!doctype html><html><body>
  <article><div contenteditable="true" role="textbox" aria-label="コメントを追加..." id="comment"></div></article>
  <div role="dialog">
    <div role="button">戻る</div>
    <div role="button" tabindex="0" onclick="window.shared = true">シェア</div>
    <div contenteditable="true" role="textbox" aria-label="キャプションを入力…" id="cap"><p><br></p></div>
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

describe("Instagram の「作成」の画面に入れる(DOM。#258)", () => {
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
    const requests = snsRequests(INSTAGRAM_SERVICE, { instagram: text }).map((r) => r.request);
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

  it("dialog の中のキャプションの欄に入れる。dialog の外のコメントの欄には入れない。クリックはせず、「シェア」も押さない", async () => {
    const r = await run(CREATE_DIALOG, "キャプション\n#ハッシュタグ");
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.caption, "キャプション#ハッシュタグ");
    assert.equal(r.comment, "");
    assert.deepEqual(r.clicks, []);
    assert.equal(r.shared, false);
  });

  it("キャプションの欄にもう文字があれば、消さずに止める", async () => {
    const r = await run(CREATE_DIALOG.replace('id="cap"><p><br></p></div>', 'id="cap"><p>人が書いた文</p></div>'), "新しい文");
    assert.deepEqual(r.results, ["notEmpty"]);
    assert.equal(r.caption, "人が書いた文");
    assert.equal(r.shared, false);
  });

  it("「作成」の画面を開いていなければ(コメントの欄だけ)notFound で、何も入れない", async () => {
    const r = await run(`<!doctype html><html><body><div contenteditable="true" role="textbox" id="comment"></div></body></html>`, "文");
    assert.deepEqual(r.results, ["notFound"]);
    assert.equal(r.comment, "");
  });
});
