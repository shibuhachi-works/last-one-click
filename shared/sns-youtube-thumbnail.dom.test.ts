// ショート動画の投稿(#258): YouTube Studio の「詳細」の「サムネイル」に、md の youtube_thumbnail の画像を入れる。
// 似せたページは、2026-12-07 にメンテナーが保存したショートの「詳細」の画面の HTML の作り
// (ytcp-video-thumbnail-editor の中の ytcp-thumbnail-uploader の、隠れた input#file-loader。accept は image/jpeg,image/png)に合わせた。
// ファイルを選ぶ画面は開かない(クリックしない)・「公開」は押さないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsSettingRequests, type SnsImageFile, type SnsSettingRequest } from "./sns.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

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

const studio = (opts: { noUploader?: boolean } = {}) => `<!doctype html><html><body>
<ytcp-uploads-dialog>
  <ytcp-video-thumbnail-editor>
    <div>サムネイル</div>
    ${opts.noUploader ? "" : `<ytcp-thumbnail-uploader><ytcp-button id="upload">ファイルをアップロード</ytcp-button><input id="file-loader" hidden="true" type="file" accept="image/jpeg,image/png"></ytcp-thumbnail-uploader>`}
  </ytcp-video-thumbnail-editor>
  <button type="button" id="publish" onclick="window.pressed.push('公開')">公開</button>
</ytcp-uploads-dialog>
<script>
{
  window.pressed = [];
  window.got = [];
  window.pickerOpened = 0;
  const input = document.getElementById("file-loader");
  input?.addEventListener("click", () => window.pickerOpened++);
  input?.addEventListener("change", () => {
    const f = input.files[0];
    window.got.push(f ? { name: f.name, type: f.type, size: f.size } : null);
  });
}
</script>
</body></html>`;

// 1×1 の PNG(中身は何でもよい。大きさが合うことを見る)
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";
const png: SnsImageFile = { name: "youtube-thumbnail.png", mimeType: "image/png", base64: PNG_BASE64 };

describe("fillSnsSettings: YouTube のサムネイル(DOM。#258)", () => {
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
    const requests: SnsSettingRequest[] = snsSettingRequests(YOUTUBE_SERVICE, { youtube_thumbnail: "./youtube-thumbnail.png" }).map((r) =>
      r.request.kind === "image" && file ? { ...r.request, file } : r.request,
    );
    return page.evaluate(async ({ requests, expand }) => {
      const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown, e: unknown) => Promise<string[]>; pressed: string[]; got: unknown[]; pickerOpened: number };
      const results = await w.__lastOneClickSnsSettings(requests, expand);
      return { results, pressed: w.pressed, got: w.got, pickerOpened: w.pickerOpened };
    }, { requests, expand: YOUTUBE_SERVICE.expand });
  }

  it("md の youtube_thumbnail は、画像の設定の指示になる(画像はポップアップが付ける)", () => {
    const [r] = snsSettingRequests(YOUTUBE_SERVICE, { youtube_thumbnail: " ./youtube-thumbnail.png " });
    assert.equal(r!.request.kind, "image");
    assert.equal((r!.request as Extract<SnsSettingRequest, { kind: "image" }>).path, "./youtube-thumbnail.png");
  });

  it("隠れたファイルの欄に画像を入れて change を起こす。ファイルを選ぶ画面は開かず、「公開」も押さない", async () => {
    const r = await run(studio(), png);
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.got, [{ name: "youtube-thumbnail.png", type: "image/png", size: 70 }]);
    assert.equal(r.pickerOpened, 0);
    assert.deepEqual(r.pressed, []);
  });

  it("画像が見つからなければ missingFile、欄の受け付けない種類なら wrongType で、何も入れない", async () => {
    const missing = await run(studio(), undefined);
    assert.deepEqual(missing.results, ["missingFile"]);
    assert.deepEqual(missing.got, []);
    const webp = await run(studio(), { ...png, name: "youtube-thumbnail.webp", mimeType: "image/webp" });
    assert.deepEqual(webp.results, ["wrongType"]);
    assert.deepEqual(webp.got, []);
  });

  it("「サムネイル」の欄が無ければ notFound", async () => {
    const r = await run(studio({ noUploader: true }), png);
    assert.deepEqual(r.results, ["notFound"]);
  });
});
