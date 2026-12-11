// YouTube の、ほかの言語のタイトルと説明(#258)。YouTube Studio の「字幕」で開く「タイトルと説明」のダイアログ(ytgn-metadata-editor)に
// 似せたページで、拡張と同じように「関数の文字だけ」をページに渡して、言語の名前を読み(readYoutubeTranslationLanguage)、
// 訳の欄に入れる(fillSnsFields)。クリックをせず、「公開」を押さず、元の言語の欄を変えないことも見る。
// 似せたページは、2026-12-05 にメンテナーが保存した画面の HTML の作り(要素の名前・id・class)をまねたもの。実機ではまだ確かめていない
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS, pickYoutubeTranslation, youtubeTranslationRequests } from "./sns-youtube-translations.js";

/** 拡張のビルドと同じく esbuild でまとめ、ページに渡す関数の文字を取り出す */
function source(name: "fillSnsFields" | "readYoutubeTranslationLanguage"): string {
  const from = name === "fillSnsFields" ? "./shared/sns" : "./shared/sns-youtube-translations";
  const out = buildSync({
    stdin: { contents: `import { ${name} } from "${from}"; globalThis.__src = ${name}.toString();`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  const scope: { __src?: string } = {};
  new Function("globalThis", out.outputFiles[0]!.text)(scope);
  assert.ok(scope.__src, `${name} の文字を取り出せませんでした`);
  return scope.__src;
}

// 「タイトルと説明」のダイアログに似せたページ。左は元の言語(書けない)、右が訳。「公開」を押すと記録する
const dialog = ({ opened = true, language = "英語", title = "", description = "" } = {}) => `<!doctype html><html><body>
  <ytgn-metadata-editor><tp-yt-paper-dialog id="metadata-editor" ${opened ? 'opened=""' : ""} role="dialog">
    <div id="metadata-editor-wrapper">
      <div id="header-row"><div class="metadata-editor-original"><div>元の言語</div></div><div class="metadata-editor-translated"><div>翻訳(見本のチャンネル による)</div></div></div>
      <div id="language-name-row">
        <div class="metadata-editor-original"><div class="language-header">日本語</div></div>
        <div class="metadata-editor-translated"><div class="language-header">
          ${language}
        </div></div>
      </div>
      <ytcp-form-textarea id="original-title"><div><textarea disabled placeholder="タイトル">元のタイトル</textarea></div></ytcp-form-textarea>
      <ytcp-form-textarea id="translated-title"><div><textarea required placeholder="タイトル *">${title}</textarea></div></ytcp-form-textarea>
      <ytcp-form-textarea id="original-description"><div><textarea disabled placeholder="説明">元の説明</textarea></div></ytcp-form-textarea>
      <ytcp-form-textarea id="translated-description"><div><textarea placeholder="説明">${description}</textarea></div></ytcp-form-textarea>
      <div id="footer-row">
        <ytcp-button id="publish-button" label="公開"><button aria-label="公開" onclick="window.published = true">公開</button></ytcp-button>
        <ytcp-button id="cancel-button" label="キャンセル"><button aria-label="キャンセル">キャンセル</button></ytcp-button>
      </div>
    </div>
  </tp-yt-paper-dialog></ytgn-metadata-editor>
</body></html>`;

const TRANSLATIONS = {
  英語: { title: "The last click is yours #Shorts", description: "A short video about leaving Publish to you.\n#LastOneClick" },
  アラビア語: { title: "النقرة الأخيرة لك #Shorts", description: "فيديو قصير عن ترك زر النشر لك.\n#LastOneClick" },
};

describe("YouTube の「タイトルと説明」のダイアログ(DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let fill = "";
  let read = "";

  before(async () => {
    fill = source("fillSnsFields");
    read = source("readYoutubeTranslationLanguage");
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  /** 拡張と同じ順に動かす: 言語を読み、md から選び、その言語の欄に入れる */
  async function run(html: string) {
    await page.setContent(html);
    const language = await page.evaluate(
      ({ read, selectors }) => (new Function(`return (${read})`)() as (s: string[]) => string | null)(selectors),
      { read, selectors: YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS },
    );
    const hit = language ? pickYoutubeTranslation(TRANSLATIONS, language) : undefined;
    const requests = hit ? youtubeTranslationRequests(hit.translation).map((r) => r.request) : [];
    const r = await page.evaluate(
      async ({ fill, requests }) => {
        const clicks: string[] = [];
        document.addEventListener("click", (e) => clicks.push((e.target as Element).tagName), true);
        const results = requests.length ? await (new Function(`return (${fill})`)() as (r: unknown) => Promise<string[]>)(requests) : [];
        const values = Object.fromEntries(Array.from(document.querySelectorAll("ytcp-form-textarea")).map((el) => [el.id, el.querySelector("textarea")!.value]));
        return { results, clicks, values, published: (window as unknown as { published?: boolean }).published ?? false };
      },
      { fill, requests },
    );
    return { language, ...r };
  }

  it("ダイアログの言語(英語)を読み、英語のタイトルと説明を訳の欄に入れる。元の言語の欄は変えず、クリックせず、「公開」も押さない", async () => {
    const r = await run(dialog());
    assert.equal(r.language, "英語");
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.values, {
      "original-title": "元のタイトル",
      "translated-title": TRANSLATIONS.英語.title,
      "original-description": "元の説明",
      "translated-description": TRANSLATIONS.英語.description,
    });
    assert.deepEqual(r.clicks, []);
    assert.equal(r.published, false);
  });

  it("アラビア語のダイアログには、アラビア語のものを入れる", async () => {
    const r = await run(dialog({ language: "アラビア語" }));
    assert.equal(r.language, "アラビア語");
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.equal(r.values["translated-title"], TRANSLATIONS.アラビア語.title);
    assert.equal(r.values["translated-description"], TRANSLATIONS.アラビア語.description);
    assert.equal(r.published, false);
  });

  it("訳の欄にもう文字があれば、消さずに止める(「編集」で開いたとき)", async () => {
    const r = await run(dialog({ title: "人が書いた訳" }));
    assert.deepEqual(r.results, ["notEmpty", "filled"]);
    assert.equal(r.values["translated-title"], "人が書いた訳");
    assert.deepEqual(r.clicks, []);
  });

  it("ダイアログが閉じていれば(opened が無い)、言語を読まず、何も入れない", async () => {
    const r = await run(dialog({ opened: false }));
    assert.equal(r.language, null);
    assert.deepEqual(r.results, []);
    assert.equal(r.values["translated-title"], "");
  });

  it("md に無い言語のダイアログでは、何も入れない", async () => {
    const r = await run(dialog({ language: "韓国語" }));
    assert.equal(r.language, "韓国語");
    assert.deepEqual(r.results, []);
    assert.equal(r.values["translated-title"], "");
  });
});
