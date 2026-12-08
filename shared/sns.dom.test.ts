// ショート動画の投稿(#258)。投稿画面の欄に入れる関数(fillSnsFields)を、拡張と同じように「関数の文字だけ」をページに渡して動かす。
// chrome.scripting.executeScript は関数を文字にして渡すので、外の変数を使っていると動かない。クリックをしないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsFillRequest } from "./sns.js";
import { SNS_SERVICES } from "./sns-services.js";
import { X_SERVICE } from "./sns-x.js";
import { TIKTOK_SERVICE } from "./sns-tiktok.js";
import { YOUTUBE_TRANSLATION_FIELDS, YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS } from "./sns-youtube-translations.js";

/** 拡張のビルドと同じく esbuild でまとめ、fillSnsFields の関数の文字を取り出す */
function fillSource(fn = "fillSnsFields", from = "./shared/sns"): string {
  const out = buildSync({
    stdin: {
      contents: `import { ${fn} } from "${from}"; globalThis.__src = ${fn}.toString();`,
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

// X の投稿の欄(Draft.js)のように、貼り付け(paste)を受け取って文字を入れる欄。投稿のボタンを押すと記録する
const DRAFT_LIKE = `<!doctype html><html><body>
  <div data-testid="tweetTextarea_0" role="textbox"><div contenteditable="true" id="ed"></div></div>
  <button type="button" onclick="window.posted = true">ポストする</button>
  <script>
    document.getElementById("ed").addEventListener("paste", (e) => {
      e.preventDefault();
      const ed = e.target.closest("[contenteditable]");
      const sel = getSelection();
      if (sel && !sel.isCollapsed) ed.textContent = "";
      for (const line of e.clipboardData.getData("text/plain").split("\\n")) { const d = document.createElement("div"); d.textContent = line; ed.append(d); }
    });
  </script>
</body></html>`;

describe("fillSnsFields (DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let src = "";
  let langSrc = "";

  before(async () => {
    src = fillSource();
    langSrc = fillSource("readYoutubeTranslationLanguage", "./shared/sns-youtube-translations");
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  /** 関数の文字だけをページに渡して動かす(executeScript と同じ)。クリックの記録と、欄の中身も返す */
  async function run(html: string, requests: SnsFillRequest[]) {
    await page.setContent(html);
    return page.evaluate(
      async ({ src, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(requests);
        const values = Array.from(document.querySelectorAll('[contenteditable="true"], input, textarea')).map((el) =>
          el.tagName === "INPUT" || el.tagName === "TEXTAREA" ? (el as HTMLInputElement).value : (el.textContent ?? ""),
        );
        return { results, clicks, values, posted: (window as unknown as { posted?: boolean }).posted ?? false };
      },
      { src, requests },
    );
  }
  const xReq = (text = "1 行目\n#ハッシュタグ", replace = false): SnsFillRequest => ({ selectors: X_SERVICE.fields[0].selectors, text, replace });

  it("貼り付けを受け取る欄(X の投稿の欄など)に入れる。クリックはせず、投稿のボタンも押さない", async () => {
    const r = await run(DRAFT_LIKE, [xReq()]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["1 行目#ハッシュタグ"]);
    assert.deepEqual(r.clicks, []);
    assert.equal(r.posted, false);
  });

  it("貼り付けを受け取らない欄には、文字の入力として入れる", async () => {
    const r = await run(`<!doctype html><html><body><div role="textbox" contenteditable="true"></div></body></html>`, [xReq("キャプション")]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["キャプション"]);
  });

  it("input・textarea には値を入れて、input を起こす", async () => {
    const html = `<!doctype html><html><body><input type="text" id="t"><textarea id="d"></textarea>
      <script>window.events = []; for (const el of document.querySelectorAll("input, textarea")) el.addEventListener("input", () => events.push(el.id));</script></body></html>`;
    const r = await run(html, [
      { selectors: ["#t"], text: "タイトル", replace: false },
      { selectors: ["#d"], text: "説明\n2 行目", replace: false },
    ]);
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.values, ["タイトル", "説明\n2 行目"]);
    assert.deepEqual(await page.evaluate("window.events"), ["t", "d"]);
  });

  it("欄に文字がもうあれば、消さずに止める。replace の欄(サービスがファイル名を先に入れる欄)は入れ替える", async () => {
    const r = await run(DRAFT_LIKE.replace('id="ed"></div>', 'id="ed">人が書いた文</div>'), [xReq()]);
    assert.deepEqual(r.results, ["notEmpty"]);
    assert.deepEqual(r.values, ["人が書いた文"]);
    const r2 = await run(DRAFT_LIKE.replace('id="ed"></div>', 'id="ed">video-01.mp4</div>'), [xReq("新しい文", true)]);
    assert.deepEqual(r2.results, ["filled"]);
    assert.deepEqual(r2.values, ["新しい文"]);
    const r3 = await run(`<!doctype html><html><body><div role="textbox" contenteditable="true">video-01</div></body></html>`, [xReq("新しい文", true)]);
    assert.deepEqual(r3.results, ["filled"]);
    assert.deepEqual(r3.values, ["新しい文"]);
  });

  it("入れ替える欄で、今の文字が入れたい文の先頭を含んでいても(sample-video → sample)、入れ替える。文が丸ごと同じになったときだけ filled", async () => {
    const r = await run(`<!doctype html><html><body><div role="textbox" contenteditable="true">sample-video</div></body></html>`, [xReq("sample", true)]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["sample"]);
    // 長い文の末尾だけを変えて入れ直すときも、入れ替える(先頭の 20 字だけで「同じ」としない)
    const long = "あいうえおかきくけこさしすせそたちつてとなにぬねの";
    const r2 = await run(`<!doctype html><html><body><div role="textbox" contenteditable="true">${long}(旧)</div></body></html>`, [xReq(`${long}(新)`, true)]);
    assert.deepEqual(r2.results, ["filled"]);
    assert.deepEqual(r2.values, [`${long}(新)`]);
  });

  it("YouTube の言語のダイアログが 2 つ残っていても、画面に出ている言語を読み、出ている欄にだけ入れる(アラビア語。2026-12-07)", async () => {
    const dialog = (lang: string, hidden: boolean) => `<ytgn-metadata-editor${hidden ? ' style="display:none"' : ""}><tp-yt-paper-dialog id="metadata-editor" opened>
      <div id="language-name-row"><div class="metadata-editor-translated"><span class="language-header">${lang}</span></div></div>
      <div id="translated-title"><textarea></textarea></div><div id="translated-description"><textarea></textarea></div>
    </tp-yt-paper-dialog></ytgn-metadata-editor>`;
    const html = `<!doctype html><html><body>${dialog("英語", true)}${dialog("アラビア語", false)}</body></html>`;
    const fields = YOUTUBE_TRANSLATION_FIELDS;
    const r = await run(html, [
      { selectors: [...fields[0].selectors], text: "عنوان", replace: true },
      { selectors: [...fields[1].selectors], text: "وصف", replace: true },
    ]);
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.values, ["", "", "عنوان", "وصف"]);
    const lang = await page.evaluate(
      ({ src, sel }) => (new Function(`return (${src})`)() as (s: string[]) => string | null)(sel),
      { src: langSrc, sel: YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS },
    );
    assert.equal(lang, "アラビア語");
    // 出ている言語が 2 つあれば、どちらか決めずに、決まらないこと(ambiguous)を返す(開いていないときの null とは分ける)
    await page.setContent(`<!doctype html><html><body>${dialog("英語", false)}${dialog("アラビア語", false)}</body></html>`);
    const lang2 = await page.evaluate(
      ({ src, sel }) => (new Function(`return (${src})`)() as (s: string[]) => unknown)(sel),
      { src: langSrc, sel: YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS },
    );
    assert.deepEqual(lang2, { ambiguous: ["英語", "アラビア語"] });
  });

  it("Draft.js が選んだ範囲を写さなくても(中の位置は文の最後のまま)、キーで先に消してから入れ、中身からもファイル名を消す(TikTok。2026-12-08)", async () => {
    // 実機の TikTok: 画面は md の文だけになったのに、中身(model)は「ファイル名 + md の文」だった。
    // 模擬の欄: 選びは中に写さない。Backspace・Delete のキーは中の位置で消して描き直す。貼り付けは中の位置に入れて描き直す。
    // 文字の入力(insertText)は、中の位置に足すが、画面は描き直さない(Draft.js が画面の変化を任せる動き)
    const html = `<!doctype html><html><body><div data-e2e="caption_container"><div class="DraftEditor-root"><div contenteditable="true" id="ed"><div data-contents="true"><div><span><span data-text="true" id="leaf">sample-video-08</span></span></div></div></div></div></div>
      <script>
        window.model = "sample-video-08";
        let c = model.length;
        const ed = document.getElementById("ed");
        const draw = () => { document.getElementById("leaf").textContent = model; };
        ed.addEventListener("keydown", (e) => {
          if (e.keyCode === 8 && c > 0) { model = model.slice(0, c - 1) + model.slice(c); c--; e.preventDefault(); draw(); }
          else if (e.keyCode === 46 && c < model.length) { model = model.slice(0, c) + model.slice(c + 1); e.preventDefault(); draw(); }
        });
        ed.addEventListener("paste", (e) => {
          e.preventDefault();
          const t = e.clipboardData.getData("text/plain");
          model = model.slice(0, c) + t + model.slice(c); c += t.length; draw();
        });
        ed.addEventListener("beforeinput", (e) => {
          if (e.inputType === "insertText" && e.data) { model = model.slice(0, c) + e.data + model.slice(c); c += e.data.length; }
        });
      </script></body></html>`;
    const r = await run(html, [{ selectors: TIKTOK_SERVICE.fields[0].selectors, text: "見本の キャプション、です。", replace: true }]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["見本の キャプション、です。"]);
    assert.equal(await page.evaluate("window.model"), "見本の キャプション、です。");
  });

  it("キーのあと画面の描き直しが遅れても、1 文字で止まらずに全部消してから入れる(TikTok。実機では最後の 1 文字だけ消えていた。2026-12-08)", async () => {
    // 実機の TikTok: 画面は md の文だけになったのに、中身(model)は「ファイル名 + md の文」だった。
    // 模擬の欄: 選びは中に写さない。Backspace・Delete のキーは中の位置で消して描き直す。貼り付けは中の位置に入れて描き直す。
    // 文字の入力(insertText)は、中の位置に足すが、画面は描き直さない(Draft.js が画面の変化を任せる動き)
    const html = `<!doctype html><html><body><div data-e2e="caption_container"><div class="DraftEditor-root"><div contenteditable="true" id="ed"><div data-contents="true"><div><span><span data-text="true" id="leaf">sample-video-08</span></span></div></div></div></div></div>
      <script>
        window.model = "sample-video-08";
        let c = model.length;
        const ed = document.getElementById("ed");
        const draw = () => { setTimeout(() => { document.getElementById("leaf").textContent = model; }, 60); };
        ed.addEventListener("keydown", (e) => {
          if (e.keyCode === 8 && c > 0) { model = model.slice(0, c - 1) + model.slice(c); c--; e.preventDefault(); draw(); }
          else if (e.keyCode === 46 && c < model.length) { model = model.slice(0, c) + model.slice(c + 1); e.preventDefault(); draw(); }
        });
        ed.addEventListener("paste", (e) => {
          e.preventDefault();
          const t = e.clipboardData.getData("text/plain");
          model = model.slice(0, c) + t + model.slice(c); c += t.length; draw();
        });
        ed.addEventListener("beforeinput", (e) => {
          if (e.inputType === "insertText" && e.data) { model = model.slice(0, c) + e.data + model.slice(c); c += e.data.length; }
        });
      </script></body></html>`;
    const r = await run(html, [{ selectors: TIKTOK_SERVICE.fields[0].selectors, text: "見本の キャプション、です。", replace: true }]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["見本の キャプション、です。"]);
    assert.equal(await page.evaluate("window.model"), "見本の キャプション、です。");
  });

  it("Draft.js のように、選んだ範囲を文字の位置でしか写せない欄でも、先のファイル名ごと入れ替える(TikTok。2026-12-07)", async () => {
    // 欄の中の文(model)と選んだ範囲を、画面とは別に持つ。選びの端が文字のノードでなければ写せず、前の位置(文の最後)のまま。
    // 貼り付けは、その範囲を model の中で置き換えてから画面に描く(Draft.js と同じ)
    const html = `<!doctype html><html><body><div data-e2e="caption_container"><div contenteditable="true" id="ed"><div data-contents="true"><div><span><span data-text="true" id="leaf">sample-video-08</span></span></div></div></div></div>
      <script>
        window.model = "sample-video-08";
        let s = { start: model.length, end: model.length };
        const ed = document.getElementById("ed");
        const offsetOf = (node, off) => (node.nodeType === Node.TEXT_NODE && ed.contains(node) ? off : null);
        document.addEventListener("selectionchange", () => {
          const sel = getSelection();
          if (!sel || sel.rangeCount === 0) return;
          const r = sel.getRangeAt(0);
          const a = offsetOf(r.startContainer, r.startOffset), b = offsetOf(r.endContainer, r.endOffset);
          if (a !== null && b !== null) s = { start: a, end: b };
        });
        ed.addEventListener("paste", (e) => {
          e.preventDefault();
          const text = e.clipboardData.getData("text/plain");
          model = model.slice(0, s.start) + text + model.slice(s.end);
          s = { start: s.start + text.length, end: s.start + text.length };
          document.getElementById("leaf").textContent = model;
        });
      </script></body></html>`;
    const r = await run(html, [{ selectors: TIKTOK_SERVICE.fields[0].selectors, text: "見本の キャプション、です。", replace: true }]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["見本の キャプション、です。"]);
    assert.equal(await page.evaluate("window.model"), "見本の キャプション、です。");
  });

  it("欄が無ければ notFound、2 つあれば(返信の欄と新しい投稿の欄など)many で、何も入れない。欄ごとに結果を返す", async () => {
    const two = `<!doctype html><html><body><div role="textbox" contenteditable="true"></div><div role="textbox" contenteditable="true"></div><input id="t"></body></html>`;
    const r = await run(two, [xReq(), { selectors: ["#nothing"], text: "a", replace: false }, { selectors: ["#t"], text: "タイトル", replace: false }]);
    assert.deepEqual(r.results, ["many", "notFound", "filled"]);
    assert.deepEqual(r.values, ["", "", "タイトル"]);
  });

  it("「ポストする」で開く画面のように、前に開いたダイアログの中に欄が 1 つあれば、後ろの欄があってもダイアログの欄に入れる", async () => {
    const box = (id: string) => `<div data-testid="tweetTextarea_0" role="textbox"><div contenteditable="true" id="${id}"></div></div>`;
    const html = `<!doctype html><html><body><main>${box("home")}</main>
      <div role="dialog" aria-modal="true">${box("modal")}<button type="button" onclick="window.posted = true">ポストする</button></div></body></html>`;
    const r = await run(html, [xReq("キャプション")]);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.values, ["", "キャプション"]);
    assert.deepEqual(r.clicks, []);
    assert.equal(r.posted, false);
    // ダイアログの中にも 2 つあれば(返信の画面など)、どれか分からないので止める
    const two = `<!doctype html><html><body><main>${box("home")}</main><div role="dialog" aria-modal="true">${box("a")}${box("b")}</div></body></html>`;
    const r2 = await run(two, [xReq("キャプション")]);
    assert.deepEqual(r2.results, ["many"]);
    assert.deepEqual(r2.values, ["", "", ""]);
  });

  it("続けて 2 回動いても(ボタンを続けて押したとき)、貼り付けを受け取らない欄に文が 2 回入らない", async () => {
    await page.setContent(`<!doctype html><html><body><div role="textbox" contenteditable="true"></div></body></html>`);
    const r = await page.evaluate(
      async ({ src, req }) => {
        const fill = new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>;
        const both = await Promise.all([fill([req]), fill([req])]);
        return { both, text: document.querySelector('[contenteditable="true"]')?.textContent ?? "" };
      },
      { src, req: xReq("キャプション") },
    );
    // 文は 1 回だけ。あとの呼び出しは、同じ文がもう入っていれば filled、違う文があれば notEmpty
    assert.equal(r.text, "キャプション");
    for (const x of r.both.flat()) assert.ok(x === "filled" || x === "notEmpty", x);
  });

  it("選び直して待つあいだに人が文字を書いたら、その欄には貼り付けない(notEmpty)", async () => {
    await page.setContent(`<!doctype html><html><body><div role="textbox" contenteditable="true"></div></body></html>`);
    const r = await page.evaluate(
      async ({ src, req }) => {
        const fill = new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>;
        const ed = document.querySelector('[contenteditable="true"]')!;
        setTimeout(() => (ed.textContent = "人が書いた文"), 20);
        const results = await fill([req]);
        return { results, text: ed.textContent ?? "" };
      },
      { src, req: xReq("キャプション") },
    );
    assert.deepEqual(r.results, ["notEmpty"]);
    assert.equal(r.text, "人が書いた文");
  });

  it("文字として入れる前に待つあいだ、人がほかの欄を選んだら、そちらには入れない(failed)", async () => {
    await page.setContent(`<!doctype html><html><body><div role="textbox" contenteditable="true"></div><textarea id="other"></textarea></body></html>`);
    const r = await page.evaluate(
      async ({ src, req }) => {
        const fill = new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>;
        const other = document.getElementById("other") as HTMLTextAreaElement;
        // 貼り付けを受け取らない欄なので、約 1 秒待ってから文字として入れる。その手前で、人がほかの欄を選ぶ
        setTimeout(() => other.focus(), 1200);
        const results = await fill([req]);
        return { results, text: document.querySelector('[contenteditable="true"]')?.textContent ?? "", other: other.value };
      },
      { src, req: xReq("キャプション") },
    );
    assert.deepEqual(r.results, ["failed"]);
    assert.equal(r.other, "");
    assert.equal(r.text, "");
  });

  it("入れ替える欄で、文字として入れる前に人が欄の中をクリックして選びが外れたら、書き足さない(failed)", async () => {
    await page.setContent(`<!doctype html><html><body><div role="textbox" contenteditable="true">video-01</div></body></html>`);
    const r = await page.evaluate(
      async ({ src, req }) => {
        const fill = new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>;
        const ed = document.querySelector('[contenteditable="true"]')!;
        // 貼り付けを受け取らない欄なので、約 1 秒待ってから文字として入れる。その手前で、人が欄の最後をクリックする(選びが外れる)
        setTimeout(() => {
          const range = document.createRange();
          range.selectNodeContents(ed);
          range.collapse(false);
          getSelection()!.removeAllRanges();
          getSelection()!.addRange(range);
        }, 1200);
        const results = await fill([{ ...req, replace: true }]);
        return { results, text: ed.textContent ?? "" };
      },
      { src, req: xReq("キャプション") },
    );
    assert.deepEqual(r.results, ["failed"]);
    assert.equal(r.text, "video-01");
  });

  it("入れ替える欄が空なら(人が先に消していたら)、カーソルだけでも文字として入れる(filled)", async () => {
    await page.setContent(`<!doctype html><html><body><div role="textbox" contenteditable="true"></div></body></html>`);
    const r = await page.evaluate(
      async ({ src, req }) => {
        const fill = new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>;
        const ed = document.querySelector('[contenteditable="true"]')!;
        const results = await fill([{ ...req, replace: true }]);
        return { results, text: ed.textContent ?? "" };
      },
      { src, req: xReq("キャプション") },
    );
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.text, "キャプション");
  });

  it("サービスの一覧のセレクタは、どれも CSS として読める", async () => {
    await page.setContent("<!doctype html><html><body></body></html>");
    for (const s of SNS_SERVICES) {
      for (const f of s.fields) {
        const bad = await page.evaluate((sels) => sels.filter((sel) => { try { document.querySelectorAll(sel); return false; } catch { return true; } }), f.selectors);
        assert.deepEqual(bad, [], `${s.id}: ${f.key}`);
      }
    }
  });
});
