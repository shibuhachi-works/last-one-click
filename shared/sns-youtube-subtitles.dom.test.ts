// ショート動画の投稿(#258): YouTube Studio の言語の字幕の画面に、md の字幕ファイルをアップロードさせる。
// 似せたページは、2026-12-08 にメンテナーが保存した字幕の画面の HTML の作り
// (ytve-captions-editor-modal の「ファイルをアップロード」(button#choose-upload-file)で開く ytve-captions-editor-upload-dialog の、
// 「タイムコードあり」のラジオボタンと、隠れた input#captions-file-loader)に合わせた。
// 押すのは「ファイルをアップロード」と「タイムコードあり」だけで、「続行」(ファイルを選ぶ画面)・「ドラフトを保存」・「公開」は押さないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsImageFile } from "./sns.js";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, type YoutubeSubtitleRequest } from "./sns-youtube-subtitles.js";

/** 拡張のビルドと同じく esbuild でまとめ、言語を読む関数の文字を取り出す */
function readSource(): string {
  const out = buildSync({
    stdin: {
      contents: `import { readYoutubeTranslationLanguage } from "./shared/sns-youtube-translations"; globalThis.__src = readYoutubeTranslationLanguage.toString();`,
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
  assert.ok(scope.__src);
  return scope.__src;
}

function settingsScript(): string {
  const out = buildSync({
    entryPoints: [new URL("../extension/src/sns-settings.ts", import.meta.url).pathname],
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

const studio = (opts: { noUpload?: boolean; withoutTimingChecked?: boolean } = {}) => `<!doctype html><html><body>
<ytve-captions-editor-modal>
  <tp-yt-paper-dialog aria-modal="true" aria-label="アラビア語字幕">
    <div id="video-editor-captions-modal-title">アラビア語</div>
    <button type="button" onclick="window.pressed.push('ドラフトを保存')">ドラフトを保存</button>
    <button type="button" onclick="window.pressed.push('公開')">公開</button>
    <ytve-captions-editor-options-panel>
      ${opts.noUpload ? "" : `<button id="choose-upload-file"><span>ファイルをアップロード</span></button>`}
      <button id="choose-auto-sync" onclick="window.pressed.push('自動同期')">自動同期</button>
    </ytve-captions-editor-options-panel>
  </tp-yt-paper-dialog>
</ytve-captions-editor-modal>
<ytve-captions-editor-upload-dialog>
  <tp-yt-paper-dialog id="upload" role="dialog" style="display:none">
    <div>アップロードする字幕のファイル形式を選択</div>
    <tp-yt-paper-radio-button name="with-timing" role="radio" aria-checked="${opts.withoutTimingChecked ? "false" : "true"}">タイムコードあり</tp-yt-paper-radio-button>
    <tp-yt-paper-radio-button name="without-timing" role="radio" aria-checked="${opts.withoutTimingChecked ? "true" : "false"}">タイムコードなし</tp-yt-paper-radio-button>
    <button type="button" onclick="window.pressed.push('キャンセル')">キャンセル</button>
    <button type="button" id="continue" onclick="window.pressed.push('続行')">続行</button>
  </tp-yt-paper-dialog>
  <input id="captions-file-loader" accept="" type="file" style="display:none">
</ytve-captions-editor-upload-dialog>
<script>
{
  window.pressed = [];
  window.got = [];
  window.pickerOpened = 0;
  document.getElementById("choose-upload-file")?.addEventListener("click", () => {
    window.pressed.push("ファイルをアップロード");
    setTimeout(() => { document.getElementById("upload").style.display = "block"; }, 50);
  });
  for (const r of document.querySelectorAll("tp-yt-paper-radio-button")) {
    r.addEventListener("click", () => {
      window.pressed.push(r.textContent.trim());
      for (const o of document.querySelectorAll("tp-yt-paper-radio-button")) o.setAttribute("aria-checked", String(o === r));
    });
  }
  const input = document.getElementById("captions-file-loader");
  input.addEventListener("click", () => window.pickerOpened++);
  input.addEventListener("change", () => {
    const f = input.files[0];
    window.got.push(f ? { name: f.name, type: f.type, size: f.size, timing: document.querySelector('[name="with-timing"]').getAttribute("aria-checked") } : null);
  });
}
</script>
</body></html>`;

// 字幕ファイル(SRT。1 行だけ)
const SRT = "1\n00:00:00,000 --> 00:00:01,000\nمرحبا\n";
const srt: SnsImageFile = { name: "intro.ar.srt", mimeType: "application/x-subrip", base64: Buffer.from(SRT).toString("base64") };

describe("fillYoutubeSubtitle: YouTube の字幕ファイル(DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let script = "";

  before(async () => {
    script = settingsScript();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  async function run(html: string, file: SnsImageFile | undefined) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const request: YoutubeSubtitleRequest = { language: "アラビア語", path: "./intro.ar.srt", file };
    return page.evaluate(async (request) => {
      const w = window as unknown as { __lastOneClickYoutubeSubtitle: (r: unknown) => Promise<string>; pressed: string[]; got: unknown[]; pickerOpened: number };
      const result = await w.__lastOneClickYoutubeSubtitle(request);
      return { result, pressed: w.pressed, got: w.got, pickerOpened: w.pickerOpened };
    }, request);
  }

  it("「ファイルをアップロード」でダイアログを開き、ファイルの欄に字幕ファイルを入れる。「続行」「ドラフトを保存」「公開」は押さない", async () => {
    const r = await run(studio(), srt);
    assert.equal(r.result, "filled");
    assert.deepEqual(r.pressed, ["ファイルをアップロード"]);
    assert.deepEqual(r.got, [{ name: "intro.ar.srt", type: "application/x-subrip", size: Buffer.byteLength(SRT), timing: "true" }]);
    assert.equal(r.pickerOpened, 0);
  });

  it("「タイムコードなし」が選ばれていれば、「タイムコードあり」を選んでから入れる", async () => {
    const r = await run(studio({ withoutTimingChecked: true }), srt);
    assert.equal(r.result, "filled");
    assert.deepEqual(r.pressed, ["ファイルをアップロード", "タイムコードあり"]);
    assert.equal((r.got[0] as { timing: string }).timing, "true");
  });

  it("字幕の画面の言語を読む。閉じて見えないまま残った画面の言語は読まない", async () => {
    const read = readSource();
    const lang = (html: string) =>
      page.setContent(html).then(() =>
        page.evaluate(({ read, selectors }) => (new Function(`return (${read})`)() as (s: string[], o: boolean) => unknown)(selectors, true), { read, selectors: YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS }),
      );
    assert.equal(await lang(studio()), "アラビア語");
    assert.equal(await lang(studio().replace('<ytve-captions-editor-modal>', '<ytve-captions-editor-modal style="display:none">')), null);
  });

  it("ファイルが見つからなければ missingFile で、何も押さない", async () => {
    const r = await run(studio(), undefined);
    assert.equal(r.result, "missingFile");
    assert.deepEqual(r.pressed, []);
    assert.deepEqual(r.got, []);
  });

  it("「ファイルをアップロード」が無ければ(字幕がもうある言語など) notFound", async () => {
    const r = await run(studio({ noUpload: true }), srt);
    assert.equal(r.result, "notFound");
    assert.deepEqual(r.got, []);
  });
});
