// ショート動画の投稿(#258): YouTube Studio の動画の「言語」の画面で、md の字幕ファイルを言語ごとに入れる。
// 似せたページは、2026-12-10 にメンテナーが実機の「言語」の画面から読み出した要素の作り
// (#default-language-title「動画の言語: 日本語」、#upload-default-language-button「手動でアップロード」、#add-translations-button「言語を追加」、
// ytcp-text-menu の言語の一覧 tp-yt-paper-item[test-id=<言語コード>]、言語のダイアログ ytgn-language-dialog の
// #language-details-text-button-subtitles「手動字幕起こし」の「追加」、一覧の行 ytgn-video-translation-row の言語のボタン)に合わせた。
// 押すのは「手動でアップロード」・「言語を追加」・言語・「追加」・「ファイルをアップロード」だけで、
// 「公開」「ドラフトを保存」「続行」「更新」は押さないことも見る。
// 言語のダイアログは、2026-12-11 のスクリーンショットに合わせて、右上に言語の名前、「タイトルと説明」の「タイトル」「説明」の欄、
// 「更新」を置いた。Studio は一度開いたダイアログを、閉じたあとも中身を隠したままページに残す(外側の ytgn-language-dialog は残る)ので、そう似せた
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsImageFile } from "./sns.js";
import type { YoutubeSubtitleRequest } from "./sns-youtube-subtitles.js";
import type { YoutubeTranslations } from "./sns-youtube-translations.js";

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

/**
 * video: 動画の言語(見出しに出す名前)
 * rows: はじめからある行(言語の名前と、字幕が入っているか)
 * noMenuItem: 言語の一覧に無い言語のコード
 */
// noEscape: Esc のキーで言語のダイアログが閉じない(実機の Studio。2026-12-11)。closeLabel: false なら ✕ に名前が無い(アイコンだけ)
const studio = (opts: { video?: string; rows?: Array<[string, boolean] | [string, boolean, string]>; noMenuItem?: string[]; noEscape?: boolean; closeLabel?: boolean; captionsDelay?: number; titleId?: boolean } = {}) => `<!doctype html><html><body>
<ytgn-video-translations-section>
  <ytgn-video-languages-section>
    <section id="header-section">
      <h2 id="default-language-title">動画の言語: ${opts.video ?? "日本語"}</h2>
      <ytcp-button id="m2-editor-button"><button>字幕を編集</button></ytcp-button>
      <ytcp-button id="upload-default-language-button"><button>手動でアップロード</button></ytcp-button>
    </section>
    <section id="translations-section">
      <ytcp-button id="add-translations-button"><button>言語を追加</button></ytcp-button>
      <ytgn-video-translations-list><table id="ytgn-video-translations-list-table"><tbody id="rows"></tbody></table></ytgn-video-translations-list>
    </section>
  </ytgn-video-languages-section>
</ytgn-video-translations-section>
<ytcp-text-menu id="create-menu" style="display:none"><tp-yt-paper-dialog><tp-yt-paper-listbox>
  <tp-yt-paper-item test-id="upload">動画をアップロード</tp-yt-paper-item>
</tp-yt-paper-listbox></tp-yt-paper-dialog></ytcp-text-menu>
<ytcp-text-menu id="menu" style="display:none"><tp-yt-paper-dialog><tp-yt-paper-listbox>
  ${[
    ["ar", "アラビア語"],
    ["en", "英語"],
    ["en-US", "英語 (アメリカ合衆国)"],
    ["ja", "日本語"],
  ]
    .filter(([code]) => !(opts.noMenuItem ?? []).includes(code!))
    .map(([code, name]) => `<tp-yt-paper-item test-id="${code}"><tp-yt-paper-item-body><div>${name}</div></tp-yt-paper-item-body></tp-yt-paper-item>`)
    .join("")}
</tp-yt-paper-listbox></tp-yt-paper-dialog></ytcp-text-menu>
<ytgn-language-dialog id="lang">
  <tp-yt-paper-dialog id="lang-box" style="display:none">
    <section>
      <div style="display:flex;align-items:center;gap:8px">
        <h1><span class="icon"></span><span id="lang-title"></span></h1>
        <ytcp-button id="update-button"><button onclick="window.pressed.push('更新')">更新</button></ytcp-button>
        <ytcp-icon-button id="${opts.closeLabel === false ? "icon" : "close-button"}" ${opts.closeLabel === false ? "" : 'aria-label="閉じる"'} style="display:inline-block;width:24px;height:24px"><svg width="24" height="24"></svg></ytcp-icon-button>
      </div>
      <div class="section-title">タイトルと説明</div>
      <div class="tooltip" style="display:none">タイトルと説明は、視聴者の言語で表示されます</div>
      <ytcp-form-textarea id="title-box"><div class="label">タイトル <span>?</span></div><textarea id="tr-title"></textarea></ytcp-form-textarea>
      <ytcp-form-textarea id="description-box"><div class="label">説明 <span>?</span></div><textarea id="tr-description"></textarea></ytcp-form-textarea>
      <ytgn-language-dialog-row><table><tbody>
        <tr><td>音声</td><td><ytcp-button><button>追加</button></ytcp-button></td></tr>
        <tr><td>手動字幕起こし</td><td><ytcp-button id="language-details-text-button-subtitles"><button id="subs"></button></ytcp-button></td></tr>
      </tbody></table></ytgn-language-dialog-row>
    </section>
  </tp-yt-paper-dialog>
</ytgn-language-dialog>
<ytve-captions-editor-modal id="modal" style="display:none">
  <tp-yt-paper-dialog aria-modal="true">
    ${opts.titleId ? '<div id="video-editor-captions-modal-title" data-title></div>' : '<div class="video-editor-captions-modal-header no-select" slot="primary-header"><yt-icon icon="yt-sys-icons:subtitles"></yt-icon><div data-title></div></div>'}
    <ytcp-button id="save-draft-button"><button onclick="window.pressed.push('ドラフトを保存')">ドラフトを保存</button></ytcp-button>
    <ytcp-button id="publish-button"><button onclick="window.pressed.push('公開')">公開</button></ytcp-button>
    <button id="choose-upload-file">ファイルをアップロード</button>
  </tp-yt-paper-dialog>
</ytve-captions-editor-modal>
<ytve-captions-editor-upload-dialog>
  <tp-yt-paper-dialog id="upload" role="dialog" style="display:none">
    <tp-yt-paper-radio-button name="with-timing" role="radio" aria-checked="true">タイムコードあり</tp-yt-paper-radio-button>
    <button type="button" onclick="window.pressed.push('続行')">続行</button>
  </tp-yt-paper-dialog>
  <input id="captions-file-loader" type="file" style="display:none">
</ytve-captions-editor-upload-dialog>
<script>
{
  window.pressed = [];
  window.got = [];
  const captions = {};
  const titles = {};
  let current = "";
  const show = (id) => { document.getElementById(id).style.display = "block"; };
  const setSaved = (saved) => { const b = document.getElementById("update-button"); if (saved) b.setAttribute("disabled", ""); else b.removeAttribute("disabled"); };
  const hide = (id) => { document.getElementById(id).style.display = "none"; };
  const openDialog = (name) => {
    current = name;
    document.getElementById("lang-title").textContent = name;
    document.getElementById("subs").textContent = captions[name] ? "編集" : "追加";
    document.getElementById("tr-title").value = titles[name]?.title ?? "";
    document.getElementById("tr-description").value = titles[name]?.description ?? "";
    // 開いたときは保存済みなので「更新」はグレー。欄を書き換えると押せる
    setSaved(true);
    setTimeout(() => show("lang-box"), 50);
  };
  const addRow = (name) => {
    const row = document.createElement("ytgn-video-translation-row");
    const tr = document.createElement("tr");
    tr.id = "row-container";
    row.appendChild(tr);
    tr.innerHTML = '<td><div><ytcp-ve><button><span>' + name + '</span></button></ytcp-ve></div></td><td></td><td></td>';
    tr.querySelector("button").addEventListener("click", () => { window.pressed.push("行の" + name); openDialog(name); });
    document.getElementById("rows").appendChild(row);
  };
  const hasRow = (name) => [...document.querySelectorAll("ytgn-video-translation-row button")].some((b) => b.textContent === name);
  for (const [name, has, title] of ${JSON.stringify(opts.rows ?? [])}) { captions[name] = has; if (title) titles[name] = { title, description: title }; addRow(name); }
  document.querySelector("#add-translations-button button").addEventListener("click", () => { window.pressed.push("言語を追加"); setTimeout(() => show("menu"), 50); });
  for (const item of document.querySelectorAll("#menu tp-yt-paper-item")) {
    item.addEventListener("click", () => { const name = item.textContent.trim(); window.pressed.push(name); hide("menu"); openDialog(name); });
  }
  document.getElementById("lang").addEventListener("keydown", (e) => { if (e.key === "Escape") { window.pressed.push("Esc"); if (!${JSON.stringify(!!opts.noEscape)}) hide("lang-box"); } });
  document.querySelector("#lang ytcp-icon-button").addEventListener("click", () => { window.pressed.push("✕"); hide("lang-box"); });
  for (const id of ["tr-title", "tr-description"]) document.getElementById(id).addEventListener("input", () => setSaved(false));
  document.getElementById("subs").addEventListener("click", () => {
    window.pressed.push(current + "の" + document.getElementById("subs").textContent);
    hide("lang-box");
    document.querySelector("#modal [data-title]").textContent = current;
    setTimeout(() => show("modal"), ${opts.captionsDelay ?? 50});
  });
  document.querySelector("#upload-default-language-button button").addEventListener("click", () => {
    window.pressed.push("手動でアップロード");
    current = "(動画の言語)";
    setTimeout(() => show("upload"), 50);
  });
  document.getElementById("choose-upload-file").addEventListener("click", () => { window.pressed.push("ファイルをアップロード"); setTimeout(() => show("upload"), 50); });
  const input = document.getElementById("captions-file-loader");
  input.addEventListener("change", () => { const f = input.files[0]; window.got.push(f ? { name: f.name, language: current } : null); });
  // 字幕の画面・アップロードのダイアログを人が「公開」したことにして閉じる(テストから呼ぶ)
  window.publish = () => { if (current && current !== "(動画の言語)") { captions[current] = true; if (!hasRow(current)) addRow(current); } hide("modal"); hide("upload"); };
  // 言語のダイアログで、人が「更新」を押したことにして閉じる(タイトルと説明を保存する。テストから呼ぶ)
  window.update = () => {
    titles[current] = { title: document.getElementById("tr-title").value, description: document.getElementById("tr-description").value };
    if (!hasRow(current)) addRow(current);
    hide("lang-box");
  };
  // 言語のダイアログで、人が「更新」を押したことにする。ダイアログは開いたまま、「更新」はグレーになる(テストから呼ぶ)
  window.saveOnly = () => {
    titles[current] = { title: document.getElementById("tr-title").value, description: document.getElementById("tr-description").value };
    if (!hasRow(current)) addRow(current);
    setSaved(true);
  };
  // 人が欄を書き換える(「更新」が押せるようになる。テストから呼ぶ)
  window.typeTitle = (text) => { const t = document.getElementById("tr-title"); t.value = text; t.dispatchEvent(new Event("input", { bubbles: true })); };
  // 人が一覧の言語を押してダイアログを開く・× で閉じる(テストから呼ぶ)
  window.openByHand = (name) => openDialog(name);
  window.closeByHand = () => hide("lang-box");
  window.fields = () => ({ title: document.getElementById("tr-title").value, description: document.getElementById("tr-description").value });
}
</script>
</body></html>`;

const file = (name: string): SnsImageFile => ({ name, mimeType: "application/x-subrip", base64: Buffer.from("1\n00:00:00,000 --> 00:00:01,000\nhi\n").toString("base64") });
const en: YoutubeSubtitleRequest = { language: "英語", path: "./clip.en.srt", file: file("clip.en.srt") };
const ar: YoutubeSubtitleRequest = { language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") };
const ja: YoutubeSubtitleRequest = { language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") };

type Out = { result: Record<string, unknown>; pressed: string[]; got: Array<{ name: string; language: string } | null> };

describe("fillYoutubeSubtitleList: YouTube の「言語」の画面で、字幕を言語ごとに入れる(DOM。#258)", () => {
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

  async function open(html: string) {
    // この画面で入れた言語はページを読み直すまで覚えているので、テストごとに新しいページにする
    await page.close();
    page = await browser.newPage();
    await page.setContent(html);
    await page.addScriptTag({ content: script });
  }
  /** 拡張のボタンを 1 回押す(押したものと入れたファイルは、その回の分だけ返す) */
  async function press(reqs: YoutubeSubtitleRequest[], translations?: YoutubeTranslations): Promise<Out> {
    return page.evaluate(
      async ({ reqs, translations }) => {
        const w = window as unknown as { __lastOneClickYoutubeSubtitleList: (r: unknown, t: unknown) => Promise<Record<string, unknown>>; pressed: string[]; got: Out["got"] };
        w.pressed.length = 0;
        w.got.length = 0;
        const result = await w.__lastOneClickYoutubeSubtitleList(reqs, translations ?? null);
        return { result, pressed: [...w.pressed], got: [...w.got] };
      },
      { reqs, translations },
    );
  }
  /** 開いている言語のダイアログに入れる(拡張のボタンを 1 回押す) */
  async function pressDialog(translations: YoutubeTranslations): Promise<{ result: Record<string, unknown>; pressed: string[] }> {
    return page.evaluate(async (translations) => {
      const w = window as unknown as { __lastOneClickYoutubeLanguageDialog: (i: unknown) => Promise<Record<string, unknown>>; pressed: string[] };
      w.pressed.length = 0;
      const result = await w.__lastOneClickYoutubeLanguageDialog({ translations });
      return { result, pressed: [...w.pressed] };
    }, translations);
  }
  const update = () => page.evaluate(() => (window as unknown as { update: () => void }).update());
  const fields = () => page.evaluate(() => (window as unknown as { fields: () => { title: string; description: string } }).fields());
  const saveOnly = () => page.evaluate(() => (window as unknown as { saveOnly: () => void }).saveOnly());
  const dialogShown = () => page.evaluate(() => getComputedStyle(document.getElementById("lang-box")!).display !== "none");
  const publish = () => page.evaluate(() => (window as unknown as { publish: () => void }).publish());
  const forbidden = (pressed: string[]) => pressed.filter((p) => ["公開", "ドラフトを保存", "続行", "更新"].includes(p));

  it("ほかの言語は「言語を追加」→「手動字幕起こし」の「追加」で 1 回に 1 言語ずつ入れ、動画の言語は最後に、確かめてから「手動でアップロード」で入れる", async () => {
    await open(studio());
    const first = await press([en, ja, ar]);
    assert.deepEqual(first.result, { page: true, videoLanguage: "日本語", done: ["英語"], rest: [{ language: "アラビア語", subtitle: true }, { language: "日本語", subtitle: true, video: true }], opened: { language: "英語", result: "filled" } });
    assert.deepEqual(first.pressed, ["言語を追加", "英語", "英語の追加", "ファイルをアップロード"]);
    assert.deepEqual(first.got, [{ name: "clip.en.srt", language: "英語" }]);
    await publish();

    const second = await press([en, ja, ar]);
    assert.deepEqual(second.pressed, ["言語を追加", "アラビア語", "アラビア語の追加", "ファイルをアップロード"]);
    assert.deepEqual(second.got, [{ name: "clip.ar.srt", language: "アラビア語" }]);
    assert.deepEqual(second.result.rest, [{ language: "日本語", subtitle: true, video: true }]);
    await publish();

    // 動画の言語は、字幕が入っているかを読めないので、はじめは確かめるだけ(何も押さない)
    const ask = await press([en, ja, ar]);
    assert.deepEqual(ask.result, { page: true, videoLanguage: "日本語", done: ["英語", "アラビア語"], rest: [{ language: "日本語", subtitle: true, video: true }], askVideo: "日本語" });
    assert.deepEqual(ask.pressed, []);

    const video = await press([en, ja, ar]);
    assert.deepEqual(video.result, { page: true, videoLanguage: "日本語", done: ["英語", "日本語", "アラビア語"], rest: [], opened: { language: "日本語", result: "filled", video: true } });
    assert.deepEqual(video.pressed, ["手動でアップロード"]);
    assert.deepEqual(video.got, [{ name: "clip.ja.srt", language: "(動画の言語)" }]);
    await publish();

    const last = await press([en, ja, ar]);
    assert.deepEqual(last.result, { page: true, videoLanguage: "日本語", done: ["英語", "日本語", "アラビア語"], rest: [] });
    assert.deepEqual(last.pressed, []);
  });

  it("字幕の画面の見出しに id がある前の作りでも、字幕の画面が開いたとみて入れる", async () => {
    await open(studio({ titleId: true }));
    const { result, got } = await press([en]);
    assert.deepEqual(result.opened, { language: "英語", result: "filled" });
    assert.deepEqual(got, [{ name: "clip.en.srt", language: "英語" }]);
  });

  it("「追加」を押してから字幕の画面が開くまで 7 秒かかっても、待ってから入れる", async () => {
    await open(studio({ captionsDelay: 7000 }));
    const { result, got } = await press([en]);
    assert.deepEqual(result.opened, { language: "英語", result: "filled" });
    assert.equal(result.stuck, undefined);
    assert.deepEqual(got, [{ name: "clip.en.srt", language: "英語" }]);
  });

  it("動画の言語が英語なら、日本語を「言語を追加」で足し、英語は確かめてから「手動でアップロード」で入れる", async () => {
    await open(studio({ video: "英語" }));
    const first = await press([ja, en]);
    assert.deepEqual(first.pressed, ["言語を追加", "日本語", "日本語の追加", "ファイルをアップロード"]);
    await publish();
    const ask = await press([ja, en]);
    assert.equal(ask.result.askVideo, "英語");
    assert.deepEqual(ask.pressed, []);
    const video = await press([ja, en]);
    assert.deepEqual(video.pressed, ["手動でアップロード"]);
    assert.deepEqual(video.got, [{ name: "clip.en.srt", language: "(動画の言語)" }]);
  });

  it("字幕ファイルが無い言語は足さない。一覧にある言語は、字幕が入っているかを先に見る", async () => {
    const noFile = (r: YoutubeSubtitleRequest): YoutubeSubtitleRequest => ({ language: r.language, path: r.path });
    await open(studio({ rows: [["アラビア語", true]] }));
    const r = await press([noFile(ar), noFile(en), ja]);
    assert.deepEqual(r.pressed, ["行のアラビア語", "Esc"]);
    assert.deepEqual(r.result, { page: true, videoLanguage: "日本語", done: ["アラビア語"], rest: [{ language: "日本語", subtitle: true, video: true }], noFile: ["英語"], askVideo: "日本語" });

    await open(studio({ rows: [["英語", false]] }));
    const row = await press([noFile(en)]);
    assert.deepEqual(row.pressed, ["行の英語", "Esc"]);
    assert.deepEqual(row.result, { page: true, videoLanguage: "日本語", done: [], rest: [], noFile: ["英語"] });
  });

  it("一覧にもうある言語は、行からダイアログを開く。字幕が入っていれば(「追加」でなければ)閉じて次の言語へ", async () => {
    await open(studio({ rows: [["アラビア語", true], ["英語", false]] }));
    const r = await press([ar, en]);
    assert.deepEqual(r.pressed, ["行のアラビア語", "Esc", "行の英語", "英語の追加", "ファイルをアップロード"]);
    assert.deepEqual(r.got, [{ name: "clip.en.srt", language: "英語" }]);
    assert.deepEqual(r.result.done, ["アラビア語", "英語"]);
  });

  it("言語の一覧に無い言語は、一覧を閉じて知らせる。「公開」「ドラフトを保存」「続行」「更新」は押さない", async () => {
    await open(studio({ noMenuItem: ["ar"] }));
    const r = await press([ar]);
    assert.deepEqual(r.result.stuck, { language: "アラビア語", at: "menu" });
    assert.deepEqual(r.pressed, ["言語を追加"]);
    assert.deepEqual(forbidden(r.pressed), []);
  });

  it("字幕の画面が開いたままなら、何も押さずに知らせる", async () => {
    await open(studio());
    await press([en]);
    const again = await press([en]);
    assert.equal(again.result.busy, true);
    assert.deepEqual(again.pressed, []);
  });

  it("一度開いて閉じた言語のダイアログ(中身を隠して残る)があっても、開いていることにしない", async () => {
    await open(studio({ rows: [["アラビア語", true], ["英語", false]] }));
    await page.evaluate(() => (window as unknown as { openByHand: (n: string) => void }).openByHand("アラビア語"));
    await page.waitForTimeout(100);
    await page.evaluate(() => (window as unknown as { closeByHand: () => void }).closeByHand());
    const r = await press([ar, en]);
    assert.equal(r.result.busy, undefined);
    assert.deepEqual(r.pressed, ["行のアラビア語", "Esc", "行の英語", "英語の追加", "ファイルをアップロード"]);
  });

  it("タイトルと説明: 一覧の言語のダイアログを開いて欄に入れ、開いたままにする(「更新」は押さない)。次に押すと、入っている言語は閉じて次の言語へ", async () => {
    const translations: YoutubeTranslations = { アラビア語: { title: "عنوان #Shorts", description: "وصف" }, 英語: { title: "English title", description: "English description" } };
    await open(studio({ rows: [["アラビア語", true], ["英語", true]] }));
    const first = await press([], translations);
    assert.deepEqual(first.pressed, ["行のアラビア語"]);
    assert.deepEqual(first.result, {
      page: true,
      videoLanguage: "日本語",
      done: [],
      rest: [{ language: "英語", titles: true }],
      translated: {
        language: "アラビア語",
        fields: [
          { label: "タイトル", result: "filled" },
          { label: "説明", result: "filled" },
        ],
      },
    });
    assert.deepEqual(await fields(), { title: "عنوان #Shorts", description: "وصف" });
    assert.equal(await dialogShown(), true);
    await update();

    const second = await press([], translations);
    assert.deepEqual(second.pressed, ["行のアラビア語", "Esc", "行の英語"]);
    assert.deepEqual((second.result.translated as { language: string }).language, "英語");
    assert.deepEqual(await fields(), { title: "English title", description: "English description" });
    await update();

    const last = await press([], translations);
    assert.deepEqual(last.pressed, ["行の英語", "Esc"]);
    assert.deepEqual(last.result, { page: true, videoLanguage: "日本語", done: [], rest: [], titled: ["アラビア語", "英語"] });
    assert.deepEqual(forbidden([...first.pressed, ...second.pressed, ...last.pressed]), []);
  });

  it("タイトルと説明と字幕: 一覧に無い言語は「言語を追加」で足してタイトルと説明を入れ、「更新」のあとに押すと字幕を入れる。動画の言語のタイトルと説明は入れない", async () => {
    const translations: YoutubeTranslations = { アラビア語: { title: "عنوان" }, 日本語: { title: "日本語の題" } };
    await open(studio());
    const first = await press([ar], translations);
    assert.deepEqual(first.pressed, ["言語を追加", "アラビア語"]);
    assert.deepEqual(first.result.translated, { language: "アラビア語", fields: [{ label: "タイトル", result: "filled" }] });
    // タイトルと説明は入れたので、字幕だけが残る
    assert.deepEqual(first.result.rest, [{ language: "アラビア語", subtitle: true }]);
    assert.deepEqual(await fields(), { title: "عنوان", description: "" });
    await update();

    const second = await press([ar], translations);
    assert.deepEqual(second.pressed, ["行のアラビア語", "アラビア語の追加", "ファイルをアップロード"]);
    assert.deepEqual(second.got, [{ name: "clip.ar.srt", language: "アラビア語" }]);
    assert.deepEqual(second.result.titled, ["アラビア語"]);
  });

  it("タイトルと説明を入れたばかりの言語は、残りに字幕だけを出す。動画の言語は video を付けて最後に出す(2026-12-11 の実機)", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title", description: "English description" }, アラビア語: { title: "عنوان", description: "وصف" } };
    await open(studio());
    const first = await press([en, ar, ja], translations);
    assert.deepEqual(first.pressed, ["言語を追加", "英語"]);
    assert.equal((first.result.translated as { language: string }).language, "英語");
    assert.deepEqual(first.result.rest, [
      { language: "英語", subtitle: true },
      { language: "アラビア語", subtitle: true, titles: true },
      { language: "日本語", subtitle: true, video: true },
    ]);
  });

  it("タイトルと説明: 欄にもう文字があれば消さず、入っているとみて次の言語へ", async () => {
    await open(studio({ rows: [["アラビア語", true, "前の題"]] }));
    const r = await press([], { アラビア語: { title: "عنوان", description: "وصف" } });
    assert.deepEqual(r.pressed, ["行のアラビア語", "Esc"]);
    assert.deepEqual(r.result.titled, ["アラビア語"]);
  });

  it("開いている言語のダイアログには、その言語のタイトルと説明を入れる。md に無い言語・開いていなければ入れない", async () => {
    const translations: YoutubeTranslations = { アラビア語: { title: "عنوان #Shorts", description: "وصف" } };
    await open(studio({ rows: [["アラビア語", true], ["英語", true]] }));
    assert.deepEqual((await pressDialog(translations)).result, { open: false });

    await page.evaluate(() => (window as unknown as { openByHand: (n: string) => void }).openByHand("アラビア語"));
    await page.waitForTimeout(100);
    const r = await pressDialog(translations);
    assert.deepEqual(r.result, {
      open: true,
      language: "アラビア語",
      fields: [
        { label: "タイトル", result: "filled" },
        { label: "説明", result: "filled" },
      ],
    });
    assert.deepEqual(r.pressed, []);
    assert.deepEqual(await fields(), { title: "عنوان #Shorts", description: "وصف" });
    // 一覧で言語のダイアログが開いたままなので、一覧からはまとめて入れない
    assert.equal((await press([en], translations)).result.busy, true);

    await page.evaluate(() => (window as unknown as { closeByHand: () => void }).closeByHand());
    await page.evaluate(() => (window as unknown as { openByHand: (n: string) => void }).openByHand("英語"));
    await page.waitForTimeout(100);
    assert.deepEqual((await pressDialog(translations)).result, { open: true, language: "英語", missing: true });
    assert.deepEqual(await fields(), { title: "", description: "" });
  });

  it("Esc で閉じない言語のダイアログは、右上の ✕(「閉じる」)で閉じて次の言語へ。✕ に名前が無くても、「更新」の右のアイコンのボタンを押す", async () => {
    for (const closeLabel of [true, false]) {
      await open(studio({ rows: [["アラビア語", true, "前の題"]], noEscape: true, closeLabel }));
      const r = await press([], { アラビア語: { title: "عنوان", description: "وصف" } });
      assert.deepEqual(r.pressed, ["行のアラビア語", "Esc", "✕"], `closeLabel: ${closeLabel}`);
      assert.deepEqual(r.result, { page: true, videoLanguage: "日本語", done: [], rest: [], titled: ["アラビア語"] });
      assert.equal(await dialogShown(), false);
    }
  });

  it("「更新」のあと言語のダイアログが開いたままでも、次に押すと閉じて次の言語に入れる。最後は、どれも入っていると知らせる", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title", description: "English description" }, アラビア語: { title: "عنوان", description: "وصف" } };
    await open(studio({ rows: [["英語", true], ["アラビア語", true]], noEscape: true }));
    const first = await press([], translations);
    assert.deepEqual(first.pressed, ["行の英語"]);
    assert.equal((first.result.translated as { language: string }).language, "英語");
    // 入れたばかり(「更新」が押せる)なので、次に押しても閉じない
    assert.equal((await press([], translations)).result.busy, true);
    await saveOnly();

    const second = await press([], translations);
    assert.deepEqual(second.pressed, ["Esc", "✕", "行の英語", "Esc", "✕", "行のアラビア語"]);
    assert.equal((second.result.translated as { language: string }).language, "アラビア語");
    assert.deepEqual(await fields(), { title: "عنوان", description: "وصف" });
    await saveOnly();

    const last = await press([], translations);
    assert.deepEqual(last.pressed, ["Esc", "✕", "行のアラビア語", "Esc", "✕"]);
    assert.deepEqual(last.result, { page: true, videoLanguage: "日本語", done: [], rest: [], titled: ["英語", "アラビア語"] });
    assert.deepEqual(forbidden([...first.pressed, ...second.pressed, ...last.pressed]), []);
  });

  it("人が書き換えて「更新」が押せる言語のダイアログは、✕ で閉じない(書き換えが消えないように)", async () => {
    await open(studio({ rows: [["アラビア語", true]], noEscape: true }));
    await page.evaluate(() => (window as unknown as { openByHand: (n: string) => void }).openByHand("アラビア語"));
    await page.waitForTimeout(100);
    await page.evaluate(() => (window as unknown as { typeTitle: (t: string) => void }).typeTitle("書きかけ"));
    const r = await press([], { アラビア語: { title: "عنوان" } });
    assert.equal(r.result.busy, true);
    assert.deepEqual(r.pressed, []);
    assert.deepEqual(await fields(), { title: "書きかけ", description: "" });
  });

  it("「言語」の画面でなければ、何も押さずに page: false", async () => {
    await open(studio().replace("<ytgn-video-translations-section>", '<ytgn-video-translations-section style="display:none">'));
    const r = await press([en]);
    assert.deepEqual(r.result, { page: false });
    assert.deepEqual(r.pressed, []);
  });

  /** 1 つ目を入れた結果から、人が「更新」「公開」を押すたびに続けて入れる流れを始める(service worker がするのと同じ) */
  async function startAuto(text: string, reqs: YoutubeSubtitleRequest[], translations: YoutubeTranslations, step: string) {
    await page.evaluate(
      ({ text, reqs, translations, step }) => {
        const w = window as unknown as { __lastOneClickYoutubeListAuto: (t: string, k: string, ti: string, c: string, i: unknown) => void; pressed: string[]; got: unknown[] };
        w.pressed.length = 0;
        w.got.length = 0;
        w.__lastOneClickYoutubeListAuto(text, "ok", "Last One Click for YouTube", "#ff0000", { requests: reqs, translations, step });
      },
      { text, reqs, translations, step },
    );
  }
  const bannerText = () =>
    page.evaluate(() => document.getElementById("last-one-click-sns-banner")?.shadowRoot?.textContent ?? "");
  const pressedNow = () => page.evaluate(() => [...(window as unknown as { pressed: string[] }).pressed]);
  const gotNow = () => page.evaluate(() => [...(window as unknown as { got: unknown[] }).got]);
  const waitShown = (id: string) => page.waitForFunction((id) => getComputedStyle(document.getElementById(id)!).display !== "none", id, { timeout: 10_000 });
  const waitBanner = (text: string) => page.waitForFunction((text) => (document.getElementById("last-one-click-sns-banner")?.shadowRoot?.textContent ?? "").includes(text), text, { timeout: 10_000 });

  it("続けて入れる: 1 回押したあとは、人が「更新」「公開」を押すたびに、英語の字幕・アラビア語のタイトルと説明・字幕を続けて入れる。最後は動画の言語を確かめて止まる", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title", description: "English description" }, アラビア語: { title: "عنوان", description: "وصف" } };
    await open(studio());
    const first = await press([en, ar, ja], translations);
    assert.equal((first.result.translated as { language: string }).language, "英語");
    await startAuto("英語のタイトルと説明を入れました", [en, ar, ja], translations, "titles:英語");
    assert.match(await bannerText(), /続けて入れるのを止める/);
    // 人が「更新」を押すまでは何もしない
    await page.waitForTimeout(1500);
    assert.deepEqual(await pressedNow(), []);

    await update();
    await waitShown("modal");
    await page.waitForFunction(() => (window as unknown as { got: unknown[] }).got.length === 1, undefined, { timeout: 10_000 });
    assert.deepEqual(await gotNow(), [{ name: "clip.en.srt", language: "英語" }]);
    await waitBanner("「公開」(か「ドラフトを保存」)を押して字幕の画面が閉じると、続けて入れます");

    await publish();
    await page.waitForFunction(() => (window as unknown as { fields: () => { title: string } }).fields().title === "عنوان", undefined, { timeout: 10_000 });
    assert.deepEqual(await fields(), { title: "عنوان", description: "وصف" });

    await update();
    await page.waitForFunction(() => (window as unknown as { got: unknown[] }).got.length === 2, undefined, { timeout: 10_000 });
    assert.deepEqual((await gotNow())[1], { name: "clip.ar.srt", language: "アラビア語" });

    await publish();
    // 動画の言語(日本語)は、確かめる知らせで止まる(「手動でアップロード」は押さない)
    await waitBanner("あとは動画の言語");
    await page.waitForTimeout(1500);
    const pressed = await pressedNow();
    assert.ok(!pressed.includes("手動でアップロード"), pressed.join(","));
    assert.doesNotMatch(await bannerText(), /続けて入れるのを止める/);
    assert.deepEqual(forbidden(pressed), []);
  });

  it("続けて入れる: 「更新」を押さずにダイアログを閉じたら、同じ言語に入れ直して止まる。知らせの「止める」でも止まる", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title" }, アラビア語: { title: "عنوان" } };
    await open(studio());
    await press([], translations);
    await startAuto("英語", [], translations, "titles:英語");
    await page.evaluate(() => (window as unknown as { closeByHand: () => void }).closeByHand());
    await waitBanner("同じ所をもう一度入れたので");
    assert.equal(await dialogShown(), true);
    assert.equal((await fields()).title, "English title");

    // 止める: 「止める」を押したら、「更新」を押しても続けない
    await startAuto("英語", [], translations, "titles:英語");
    await page.evaluate(() => {
      const root = document.getElementById("last-one-click-sns-banner")!.shadowRoot!;
      const b = [...root.querySelectorAll("button")].find((x) => x.textContent?.includes("続けて入れるのを止める"))!;
      b.click();
    });
    await waitBanner("続けて入れるのを止めました");
    await page.evaluate(() => ((window as unknown as { pressed: string[] }).pressed.length = 0));
    await update();
    await page.waitForTimeout(1500);
    assert.deepEqual(await pressedNow(), []);
  });


  it("続けて入れる: 次の言語を入れている途中(言語の一覧が出るのを待っている間)に「止める」を押したら、そのあと何も押さず・入れない", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title" }, アラビア語: { title: "عنوان" } };
    await open(studio());
    await press([], translations);
    await startAuto("英語", [], translations, "titles:英語");
    // 言語の一覧がなかなか出ない(Studio が遅い)
    await page.addStyleTag({ content: "#menu { display: none !important; }" });
    await update();
    await page.waitForFunction(() => (window as unknown as { pressed: string[] }).pressed.includes("言語を追加"), undefined, { timeout: 10_000 });
    await page.evaluate(() => {
      const root = document.getElementById("last-one-click-sns-banner")!.shadowRoot!;
      [...root.querySelectorAll("button")].find((x) => x.textContent?.includes("続けて入れるのを止める"))!.click();
    });
    await waitBanner("続けて入れるのを止めました");
    // 一覧が出ても、アラビア語は押さない・入れない
    await page.evaluate(() => document.querySelectorAll("style").forEach((s) => s.textContent?.includes("#menu") && s.remove()));
    await page.waitForTimeout(1500);
    const pressed = await pressedNow();
    assert.equal(pressed.at(-1), "言語を追加", pressed.join(","));
    assert.ok(!pressed.includes("アラビア語"), pressed.join(","));
    assert.notEqual((await fields()).title, "عنوان");
  });

  it("続けて入れる: 待っているあいだに同じタブで別の動画に移ったら、前の動画の md は入れずに止まる", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title" }, アラビア語: { title: "عنوان" } };
    // URL を変えられるように、似せた画面を URL から開く(外へは出ない)
    await page.close();
    page = await browser.newPage();
    const html = studio();
    await page.route("https://studio.test/**", (r) => r.fulfill({ body: html, contentType: "text/html" }));
    await page.goto("https://studio.test/video/AAAAAAAAAAA/translations");
    await page.addScriptTag({ content: script });
    await press([], translations);
    await startAuto("英語", [], translations, "titles:英語");
    // 別の動画の「言語」の画面に移る(Studio は同じタブのまま URL だけが変わる)。画面の作りは同じまま
    await page.evaluate(() => history.pushState(null, "", "/video/BBBBBBBBBBB/translations"));
    await update();
    await waitBanner("「言語」の画面を離れたので");
    await page.waitForTimeout(1500);
    assert.deepEqual(await pressedNow(), []);
  });

  it("続けて入れる: 拡張のボタンがもう一度押されたら(字幕の画面に入れるときなど、どの入口でも)、前の流れは止まる", async () => {
    const translations: YoutubeTranslations = { 英語: { title: "English title" }, アラビア語: { title: "عنوان" } };
    await open(studio());
    await press([], translations);
    await startAuto("英語", [], translations, "titles:英語");
    // service worker は、押されるとまず「入れています」の知らせを出す
    await page.evaluate(() =>
      (window as unknown as { __lastOneClickSnsBanner: (t: string, k: string, ti: string) => void }).__lastOneClickSnsBanner("入れています", "info", "Last One Click for YouTube"),
    );
    await update();
    await page.waitForTimeout(1500);
    assert.deepEqual(await pressedNow(), []);
  });

});
