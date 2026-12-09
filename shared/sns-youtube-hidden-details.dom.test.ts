// YouTube Studio の動画の「字幕」(言語の一覧)を開いているとき、隠れたまま残った「詳細」の欄・設定に入れないこと(2026-12-09)。
// Studio は 1 つのページの中で画面を切り替える(div.all-pages の中の ytcp-animatable.page。選ばれていない画面は display: none)。
// 「詳細」から「字幕」に移ると、「詳細」の画面(name="video.edit")が隠れたまま残ることがあり、拡張がそこに入れていた。
// 似せたページの外側の作りは、2026-12-05・12-09 にメンテナーが保存した「字幕」の画面の HTML に合わせた。中の「詳細」の欄は
// shared/sns-youtube.dom.test.ts・sns-youtube-settings.dom.test.ts・sns-youtube-thumbnail.dom.test.ts と同じ作り
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsFillMessage, snsRequests, snsSettingRequests, settingChoices, type SnsFrontMatterKey, type SnsSettingRequest } from "./sns.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

/** fillSnsFields の関数の文字(拡張と同じく、関数の文字だけをページに渡す) */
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

/** 拡張のビルドと同じく esbuild でまとめた sns-settings.js(ページに入れると globalThis.__lastOneClickSnsSettings が置かれる) */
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

const radio = (name: string, label: string) =>
  `<tp-yt-paper-radio-button name="${name}" role="radio" aria-checked="false"><div id="radioLabel">${label}</div></tp-yt-paper-radio-button>`;

/**
 * 「字幕」の言語の一覧を開いたページ。hide は「詳細」の画面の隠し方(none は隠さない = 「詳細」を開いているとき)。
 * 「詳細」の説明には、もう文字がある(報告のときと同じ)
 */
const studio = (hide: "display" | "opacity" | "visibility" | "none") => {
  const style = { display: "display: none;", opacity: "display: flex; opacity: 0;", visibility: "display: flex; visibility: hidden;", none: "display: flex;" }[hide];
  return `<!doctype html><html><body>
<ytcp-app><ytcp-entity-page><main id="main"><div class="all-pages">
  <ytcp-animatable name="video.edit" class="page${hide === "none" ? " selected" : ""}" style="${style}">
    <ytcp-video-metadata-editor>
      <ytcp-social-suggestions-textbox id="title-textarea"><div id="container"><div id="textbox" contenteditable="true">今のタイトル</div></div></ytcp-social-suggestions-textbox>
      <ytcp-social-suggestions-textbox id="description-textarea"><div id="container"><div id="textbox" contenteditable="true">人が書いた説明</div></div></ytcp-social-suggestions-textbox>
      <ytcp-button id="toggle-button">折りたたむ</ytcp-button>
    </ytcp-video-metadata-editor>
    <ytcp-video-thumbnail-editor><ytcp-thumbnail-uploader><ytcp-button id="upload">ファイルをアップロード</ytcp-button><input id="file-loader" hidden="true" type="file" accept="image/jpeg,image/png"></ytcp-thumbnail-uploader></ytcp-video-thumbnail-editor>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_MADE_FOR_KIDS_MFK", "はい、子ども向けです")}
      ${radio("VIDEO_MADE_FOR_KIDS_NOT_MFK", "いいえ、子ども向けではありません")}
    </tp-yt-paper-radio-group>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_PAID_PRODUCT_PLACEMENT_NOTIFY", "はい、この動画には有料プロモーションが含まれています")}
      ${radio("VIDEO_PAID_PRODUCT_PLACEMENT_NO", "いいえ、この動画には有料プロモーションは含まれていません")}
    </tp-yt-paper-radio-group>
    <ytcp-form-input-container id="tags-container"><ytcp-free-text-chip-bar><ytcp-chip-bar id="chip-bar"><span id="chips"></span><input aria-label="タグ" id="text-input" placeholder="タグを追加"></ytcp-chip-bar></ytcp-free-text-chip-bar></ytcp-form-input-container>
  </ytcp-animatable>
  <ytcp-animatable name="video.translations" class="page${hide === "none" ? "" : " selected"}" style="${hide === "none" ? "display: none;" : "display: flex;"}">
    <ytgn-video-translations-section>
      <ytcp-button id="add-translations-button">言語を追加</ytcp-button>
      <ytgn-video-translation-row>日本語(動画の言語)</ytgn-video-translation-row>
    </ytgn-video-translations-section>
  </ytcp-animatable>
</div></main></ytcp-entity-page></ytcp-app>
<script>
{
  window.clicks = [];
  document.addEventListener("click", (e) => window.clicks.push(e.target.id || e.target.getAttribute("name") || e.target.tagName), true);
  for (const r of document.querySelectorAll("tp-yt-paper-radio-button")) {
    r.addEventListener("click", () => { for (const s of r.parentElement.children) s.setAttribute("aria-checked", String(s === r)); });
  }
  window.thumbnail = null;
  document.getElementById("file-loader").addEventListener("change", (e) => { window.thumbnail = e.target.files[0]?.name ?? null; });
  const input = document.getElementById("text-input");
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !input.value.trim()) return;
    const chip = document.createElement("ytcp-chip");
    chip.textContent = input.value.trim();
    document.getElementById("chips").append(chip);
    input.value = "";
  });
}
</script>
</body></html>`;
};

// 報告と同じ md(タイトル・説明・タグ・設定・サムネイル)
const TEXTS: Partial<Record<SnsFrontMatterKey, string>> = {
  youtube_title: "md のタイトル",
  youtube: "md の説明",
  youtube_tags: "見本のタグ",
  youtube_kids: "いいえ",
  youtube_paid_promotion: "いいえ",
  youtube_thumbnail: "./thumb.png",
};
const PNG = { name: "thumb.png", mimeType: "image/png", base64: "iVBORw0KGgo=" };

describe("YouTube Studio の「字幕」の一覧: 隠れたまま残った「詳細」の欄・設定に入れない(DOM)", () => {
  let browser: Browser;
  let page: Page;
  let src = "";
  let script = "";

  before(async () => {
    src = fillSource();
    script = settingsScript();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  /** 拡張の run() と同じ順に、文字の欄 → 設定 を入れる */
  async function run(html: string) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const fields = snsRequests(YOUTUBE_SERVICE, TEXTS);
    const settings = snsSettingRequests(YOUTUBE_SERVICE, TEXTS);
    const requests: SnsSettingRequest[] = settings.map((x) => (x.request.kind === "image" ? { ...x.request, file: PNG } : x.request));
    const r = await page.evaluate(
      async ({ src, fieldRequests, requests, expand }) => {
        const w = window as unknown as {
          __lastOneClickSnsSettings: (r: unknown, e: unknown) => Promise<string[]>;
          clicks: string[];
          thumbnail: string | null;
        };
        const fieldResults = await (new Function(`return (${src})`)() as (r: unknown) => Promise<string[]>)(fieldRequests);
        const settingResults = await w.__lastOneClickSnsSettings(requests, expand);
        return {
          results: [...fieldResults, ...settingResults],
          title: document.querySelector("#title-textarea #textbox")?.textContent ?? "",
          checked: Array.from(document.querySelectorAll('tp-yt-paper-radio-button[aria-checked="true"]')).map((x) => x.getAttribute("name")),
          chips: Array.from(document.querySelectorAll("ytcp-chip")).map((c) => c.textContent),
          tagInput: (document.getElementById("text-input") as HTMLInputElement).value,
          thumbnail: w.thumbnail,
          clicks: w.clicks,
        };
      },
      { src, fieldRequests: fields.map((x) => x.request), requests, expand: YOUTUBE_SERVICE.expand },
    );
    const items = [...fields.map((x) => x.field), ...settings.map((x) => ({ label: x.setting.label, choices: settingChoices(x.setting) }))];
    return { ...r, message: snsFillMessage(YOUTUBE_SERVICE, items, r.results as never) };
  }

  for (const hide of ["display", "opacity", "visibility"] as const) {
    it(`「詳細」の画面が隠れていれば(${hide})、タイトル・説明・タグ・ラジオボタン・サムネイルのどれにも入れず、何も押さない`, async () => {
      const r = await run(studio(hide));
      assert.deepEqual(r.results, ["notFound", "notFound", "notFound", "notFound", "notFound", "notFound"]);
      assert.equal(r.title, "今のタイトル");
      assert.deepEqual(r.checked, []);
      assert.deepEqual(r.chips, []);
      assert.equal(r.tagInput, "");
      assert.equal(r.thumbnail, null);
      assert.deepEqual(r.clicks, []);
      // 何も入らなかったので、「詳細」を開く案内を出す(「〜には入れました」「欄を空にしてから」は出さない)
      assert.equal(r.message.error, true);
      assert.ok(r.message.text.includes(YOUTUBE_SERVICE.openHint), r.message.text);
      assert.ok(!r.message.text.includes("には入れました"), r.message.text);
      assert.ok(!r.message.text.includes("欄を空にしてから"), r.message.text);
    });
  }

  it("「詳細」の画面が出ていれば、今までどおり入れる(説明はもう文字があるので止める)", async () => {
    const r = await run(studio("none"));
    assert.deepEqual(r.results, ["filled", "notEmpty", "filled", "filled", "filled", "filled"]);
    assert.equal(r.title, "md のタイトル");
    assert.deepEqual(r.checked, ["VIDEO_MADE_FOR_KIDS_NOT_MFK", "VIDEO_PAID_PRODUCT_PLACEMENT_NO"]);
    assert.deepEqual(r.chips, ["見本のタグ"]);
    assert.equal(r.thumbnail, "thumb.png");
  });
});
