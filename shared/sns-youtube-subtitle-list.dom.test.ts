// ショート動画の投稿(#258): YouTube Studio の動画の「字幕」の画面(言語の一覧)で、md の字幕ファイルの言語をまとめて入れる。
// 似せたページは、2026-12-09 にメンテナーが保存した「字幕」の画面の HTML の作り
// (ytgn-video-translations-section の「言語を追加」(#add-translations-button)、ytcp-text-menu の言語の一覧
// tp-yt-paper-item[test-id=<言語コード>]、行の ytgn-video-translation-row と字幕の欄 ytgn-video-translation-cell-captions)に合わせた。
// 字幕の無い行の「追加」は、マウスを載せたときに出るものとして似せた(保存した画面に無かったため推測)。
// 押すのは「言語を追加」・言語・字幕の「追加」・「ファイルをアップロード」だけで、「公開」「ドラフトを保存」は押さないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsImageFile } from "./sns.js";
import type { YoutubeSubtitleRequest } from "./sns-youtube-subtitles.js";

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
 * rows: はじめからある行(言語の名前と、字幕が入っていれば状態の文字)
 * noMenuItem: 言語の一覧に無い言語
 * addAlwaysShown: 字幕の「追加」が、マウスを載せなくても出ている
 * noAddButton: 字幕の「追加」が出ない
 */
const studio = (opts: { rows?: Array<[string, string?]>; noMenuItem?: string[]; addAlwaysShown?: boolean; noAddButton?: boolean } = {}) => `<!doctype html><html><body>
<main id="main">
  <ytgn-video-translations-section>
    <ytgn-video-translations-list>
      <table><tbody id="rows"></tbody></table>
    </ytgn-video-translations-list>
    <ytcp-button id="add-translations-button"><button aria-label="言語を追加">言語を追加</button></ytcp-button>
  </ytgn-video-translations-section>
</main>
<ytcp-text-menu id="menu" style="display:none">
  <tp-yt-paper-dialog role="dialog">
    <tp-yt-paper-listbox role="listbox">
      ${[
        ["ar", "アラビア語"],
        ["en", "英語"],
        ["en-US", "英語（アメリカ）"],
        ["ja", "日本語"],
      ]
        .filter(([, name]) => !(opts.noMenuItem ?? []).includes(name!))
        .map(([code, name]) => `<tp-yt-paper-item role="option" test-id="${code}"><tp-yt-paper-item-body><div><div><yt-formatted-string>${name}</yt-formatted-string></div></div></tp-yt-paper-item-body></tp-yt-paper-item>`)
        .join("")}
    </tp-yt-paper-listbox>
  </tp-yt-paper-dialog>
</ytcp-text-menu>
<ytve-captions-editor-modal id="modal" style="display:none">
  <tp-yt-paper-dialog aria-modal="true">
    <div id="video-editor-captions-modal-title"></div>
    <button type="button" onclick="window.pressed.push('ドラフトを保存')">ドラフトを保存</button>
    <button type="button" onclick="window.pressed.push('公開')">公開</button>
    <button id="choose-upload-file"><span>ファイルをアップロード</span></button>
  </tp-yt-paper-dialog>
</ytve-captions-editor-modal>
<ytve-captions-editor-upload-dialog>
  <tp-yt-paper-dialog id="upload" role="dialog" style="display:none">
    <tp-yt-paper-radio-button name="with-timing" role="radio" aria-checked="true">タイムコードあり</tp-yt-paper-radio-button>
    <button type="button" id="continue" onclick="window.pressed.push('続行')">続行</button>
  </tp-yt-paper-dialog>
  <input id="captions-file-loader" accept="" type="file" style="display:none">
</ytve-captions-editor-upload-dialog>
<script>
{
  window.pressed = [];
  window.got = [];
  const addRow = (name, status) => {
    const tr = document.createElement("ytgn-video-translation-row");
    // 本物と同じく、行の中に tr#row-container を置く(innerHTML の td は、tr の中でないと捨てられる)
    const inner = document.createElement("tr");
    inner.id = "row-container";
    tr.appendChild(inner);
    inner.innerHTML = '<td><div>' + name + '</div></td><td><ytgn-video-translation-cell-captions><div><ytgn-video-translation-hover-cell><div id="cell-container"><div id="info-container">' +
      (status ? '<div id="status-with-icon-container"><div id="status-info">' + status + '</div></div>' : '') +
      '</div><div id="actions"></div></div></ytgn-video-translation-hover-cell></div><input id="captions-file-loader" type="file"></ytgn-video-translation-cell-captions></td><td></td>';
    document.getElementById("rows").appendChild(tr);
    if (status || ${opts.noAddButton ? "true" : "false"}) return;
    const hover = tr.querySelector("ytgn-video-translation-hover-cell");
    const show = () => {
      const actions = tr.querySelector("#actions");
      if (actions.children.length) return;
      actions.innerHTML = '<ytcp-button><button aria-label="字幕を追加">追加</button></ytcp-button>';
      actions.querySelector("button").addEventListener("click", () => {
        window.pressed.push(name + "の追加");
        document.getElementById("video-editor-captions-modal-title").textContent = name.replace(/（動画の言語）/, "").trim();
        setTimeout(() => { document.getElementById("modal").style.display = "block"; }, 50);
      });
    };
    if (${opts.addAlwaysShown ? "true" : "false"}) show();
    else hover.addEventListener("mouseover", show);
  };
  for (const [name, status] of ${JSON.stringify(opts.rows ?? [["日本語 （動画の言語）", "公開済み"]])}) addRow(name, status);
  document.querySelector("#add-translations-button button").addEventListener("click", () => {
    window.pressed.push("言語を追加");
    setTimeout(() => { document.getElementById("menu").style.display = "block"; }, 50);
  });
  for (const item of document.querySelectorAll("tp-yt-paper-item")) {
    item.addEventListener("click", () => {
      const name = item.textContent.trim();
      window.pressed.push(name);
      document.getElementById("menu").style.display = "none";
      setTimeout(() => addRow(name), 50);
    });
  }
  document.getElementById("choose-upload-file").addEventListener("click", () => {
    window.pressed.push("ファイルをアップロード");
    setTimeout(() => { document.getElementById("upload").style.display = "block"; }, 50);
  });
  const input = document.querySelector("ytve-captions-editor-upload-dialog input");
  input.addEventListener("change", () => {
    const f = input.files[0];
    window.got.push(f ? { name: f.name, language: document.getElementById("video-editor-captions-modal-title").textContent } : null);
  });
}
</script>
</body></html>`;

const file = (name: string): SnsImageFile => ({ name, mimeType: "application/x-subrip", base64: Buffer.from("1\n00:00:00,000 --> 00:00:01,000\nhi\n").toString("base64") });
const en: YoutubeSubtitleRequest = { language: "英語", path: "./intro.en.srt", file: file("intro.en.srt") };
const ar: YoutubeSubtitleRequest = { language: "アラビア語", path: "./intro.ar.srt", file: file("intro.ar.srt") };
const ja: YoutubeSubtitleRequest = { language: "日本語", path: "./intro.ja.srt", file: file("intro.ja.srt") };

describe("fillYoutubeSubtitleList: YouTube の「字幕」の画面で、字幕をまとめて入れる(DOM。#258)", () => {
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

  async function run(html: string, reqs: YoutubeSubtitleRequest[]) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    return page.evaluate(async (reqs) => {
      const w = window as unknown as { __lastOneClickYoutubeSubtitleList: (r: unknown) => Promise<Record<string, unknown>>; pressed: string[]; got: unknown[] };
      const result = await w.__lastOneClickYoutubeSubtitleList(reqs);
      const rows = Array.from(document.querySelectorAll("ytgn-video-translation-row td:first-child")).map((td) => td.textContent!.trim());
      return { result, pressed: w.pressed, got: w.got, rows };
    }, reqs);
  }

  it("一覧に無い言語を「言語を追加」で全部足し、字幕の無い 1 つ目の言語の字幕の画面を開いて入れる。「公開」は押さない", async () => {
    const r = await run(studio(), [ja, en, ar]);
    assert.deepEqual(r.rows, ["日本語 （動画の言語）", "英語", "アラビア語"]);
    assert.deepEqual(r.result, { page: true, added: ["英語", "アラビア語"], notAdded: [], done: ["日本語"], opened: { language: "英語", result: "filled" }, rest: ["アラビア語"] });
    assert.deepEqual(r.pressed, ["言語を追加", "英語", "言語を追加", "アラビア語", "英語の追加", "ファイルをアップロード"]);
    assert.deepEqual(r.got, [{ name: "intro.en.srt", language: "英語" }]);
  });

  it("公開したあとにもう一度押すと、足さずに次の言語を開いて入れる", async () => {
    const r = await run(
      studio({
        rows: [
          ["日本語 （動画の言語）", "公開済み"],
          ["英語", "公開済み"],
          ["アラビア語", undefined],
        ],
        addAlwaysShown: true,
      }),
      [ja, en, ar],
    );
    assert.deepEqual(r.result, { page: true, added: [], notAdded: [], done: ["日本語", "英語"], opened: { language: "アラビア語", result: "filled" }, rest: [] });
    assert.deepEqual(r.pressed, ["アラビア語の追加", "ファイルをアップロード"]);
    assert.deepEqual(r.got, [{ name: "intro.ar.srt", language: "アラビア語" }]);
  });

  it("どの言語にも字幕が入っていれば、何も押さない", async () => {
    const r = await run(studio({ rows: [["日本語 （動画の言語）", "公開済み"], ["英語", "公開済み"]] }), [ja, en]);
    assert.deepEqual(r.result, { page: true, added: [], notAdded: [], done: ["日本語", "英語"], rest: [] });
    assert.deepEqual(r.pressed, []);
  });

  it("言語の一覧に無い言語は足さずに知らせる。字幕の「追加」が見つからなければ、開かずに知らせる", async () => {
    const r = await run(studio({ noMenuItem: ["アラビア語"], noAddButton: true }), [en, ar]);
    assert.equal(r.result.page, true);
    assert.deepEqual(r.result.added, ["英語"]);
    assert.deepEqual(r.result.notAdded, ["アラビア語"]);
    assert.equal(r.result.noAddButton, "英語");
    assert.equal(r.result.opened, undefined);
    assert.ok(!r.pressed.includes("公開") && !r.pressed.includes("ドラフトを保存"));
    assert.deepEqual(r.got, []);
  });

  it("「字幕」の画面でなければ、何も押さずに page: false", async () => {
    const r = await run(studio().replace('<main id="main">', '<main id="main" style="display:none">'), [en]);
    assert.deepEqual(r.result, { page: false });
    assert.deepEqual(r.pressed, []);
  });
});
