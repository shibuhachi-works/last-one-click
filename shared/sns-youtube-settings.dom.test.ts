// ショート動画の投稿(#258): YouTube Studio の「詳細」の設定(タグ・ラジオボタン)を、extension/src/sns-settings.ts と同じ関数で入れる。
// 似せたページは、2026-12-02 にメンテナーが保存した「詳細」の画面の HTML の作り(tp-yt-paper-radio-button の name・ytcp-chip-bar の input#text-input)に合わせた。
// 押すのは md で選んだラジオボタンだけで、「公開」「次へ」は押さないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsSettingRequests, type SnsFrontMatterKey } from "./sns.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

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

const radio = (name: string, label: string, checked = false) =>
  `<tp-yt-paper-radio-button name="${name}" role="radio" aria-checked="${checked}"><div id="radioLabel">${label}</div></tp-yt-paper-radio-button>`;

// 「詳細」に似せたページ。ラジオボタンは押すと同じ組の中で 1 つだけ選ばれる。タグの欄は Enter で入っている文字をチップにする
// collapsed は「すべて表示」がたたまれた状態(中の欄は DOM にあるが表示されない)。toggle が無ければ、開くボタンも無い
const studio = (opts: { chips?: string[]; kidsChecked?: boolean; noAdvanced?: boolean; collapsed?: boolean; noToggle?: boolean } = {}) => `<!doctype html><html><body>
<ytcp-uploads-dialog>
  <div id="audience">
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_MADE_FOR_KIDS_MFK", "はい、子ども向けです")}
      ${radio("VIDEO_MADE_FOR_KIDS_NOT_MFK", "いいえ、子ども向けではありません", opts.kidsChecked)}
    </tp-yt-paper-radio-group>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_AGE_RESTRICTION_SELF", "はい、動画を 18 歳以上の視聴者のみに制限します")}
      ${radio("VIDEO_AGE_RESTRICTION_NONE", "いいえ、動画を 18 歳以上の視聴者のみに制限しません")}
    </tp-yt-paper-radio-group>
  </div>
  ${
    opts.noAdvanced
      ? ""
      : `${opts.noToggle ? "" : `<ytcp-video-metadata-editor><ytcp-button id="toggle-button">${opts.collapsed ? "すべて表示" : "折りたたむ"}</ytcp-button></ytcp-video-metadata-editor>`}
  <div id="advanced"${opts.collapsed ? " hidden" : ""}>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_PAID_PRODUCT_PLACEMENT_NOTIFY", "はい、この動画には有料プロモーションが含まれています")}
      ${radio("VIDEO_PAID_PRODUCT_PLACEMENT_NO", "いいえ、この動画には有料プロモーションは含まれていません")}
    </tp-yt-paper-radio-group>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_HAS_ALTERED_CONTENT_YES", "はい")}
      ${radio("VIDEO_HAS_ALTERED_CONTENT_NO", "いいえ")}
    </tp-yt-paper-radio-group>
    <tp-yt-paper-radio-group>
      ${radio("REMIX_SOURCE_OPTION_OPT_IN", "動画と音声のリミックスを許可", true)}
      ${radio("REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS", "音声のリミックスのみを許可")}
    </tp-yt-paper-radio-group>
    <ytcp-form-input-container id="tags-container"><div id="outer"><div id="child-input"><ytcp-free-text-chip-bar>
      <ytcp-chip-bar id="chip-bar"><div class="chip-and-bar"><span id="chips">${(opts.chips ?? []).map((c) => `<ytcp-chip>${c}</ytcp-chip>`).join("")}</span><input aria-label="タグ" id="text-input" placeholder="タグを追加"></div></ytcp-chip-bar>
    </ytcp-free-text-chip-bar></div></div></ytcp-form-input-container>
  </div>`
  }
  <button type="button" id="next" onclick="window.pressed.push('次へ')">次へ</button>
  <button type="button" id="publish" onclick="window.pressed.push('公開')">公開</button>
</ytcp-uploads-dialog>
<script>
{ // setContent は同じ window に書き直すので、ブロックで包む(const を重ねて宣言しない)
  window.pressed = [];
  window.clicks = [];
  window.toggles = 0;
  const toggle = document.getElementById("toggle-button");
  toggle?.addEventListener("click", () => {
    window.toggles++;
    // 本物と同じく、少し遅れて開く
    setTimeout(() => {
      const adv = document.getElementById("advanced");
      adv.hidden = !adv.hidden;
      toggle.textContent = adv.hidden ? "すべて表示" : "折りたたむ";
    }, 150);
  });
  for (const r of document.querySelectorAll("tp-yt-paper-radio-button")) {
    r.addEventListener("click", () => {
      window.clicks.push(r.getAttribute("name"));
      for (const s of r.parentElement.children) s.setAttribute("aria-checked", String(s === r));
    });
  }
  const input = document.getElementById("text-input");
  input?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !input.value.trim()) return;
    const chip = document.createElement("ytcp-chip");
    chip.textContent = input.value.trim();
    document.getElementById("chips").append(chip);
    input.value = "";
  });
}
</script>
</body></html>`;

describe("fillSnsSettings: YouTube Studio の「詳細」の設定(DOM。#258)", () => {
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

  async function run(html: string, texts: Partial<Record<SnsFrontMatterKey, string>>) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const requests = snsSettingRequests(YOUTUBE_SERVICE, texts).map((r) => r.request);
    return page.evaluate(async ({ requests, expand }) => {
      const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown, e: unknown) => Promise<string[]>; pressed: string[]; clicks: string[]; toggles: number };
      const results = await w.__lastOneClickSnsSettings(requests, expand);
      const checked = Array.from(document.querySelectorAll('tp-yt-paper-radio-button[aria-checked="true"]')).map((r) => r.getAttribute("name"));
      const chips = Array.from(document.querySelectorAll("ytcp-chip")).map((c) => c.textContent);
      const input = (document.getElementById("text-input") as HTMLInputElement | null)?.value ?? null;
      return { results, checked, chips, input, pressed: w.pressed, clicks: w.clicks, toggles: w.toggles };
    }, { requests, expand: YOUTUBE_SERVICE.expand });
  }

  it("md で選んだ値のラジオボタンだけを押し、タグを 1 つずつ入れる。「公開」「次へ」は押さない", async () => {
    const r = await run(studio(), {
      youtube_tags: "あうんジャンプ, 個人開発",
      youtube_kids: "いいえ",
      youtube_age_restriction: "いいえ",
      youtube_paid_promotion: "いいえ",
      youtube_ai: "いいえ",
      youtube_remix: "音声のみ",
    });
    assert.deepEqual(r.results, ["filled", "filled", "filled", "filled", "filled", "filled"]);
    assert.deepEqual(r.chips, ["あうんジャンプ", "個人開発"]);
    assert.equal(r.input, "");
    assert.deepEqual(r.checked, [
      "VIDEO_MADE_FOR_KIDS_NOT_MFK",
      "VIDEO_AGE_RESTRICTION_NONE",
      "VIDEO_PAID_PRODUCT_PLACEMENT_NO",
      "VIDEO_HAS_ALTERED_CONTENT_NO",
      "REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS",
    ]);
    assert.deepEqual(r.pressed, []);
  });

  it("もう選ばれているボタンは押さない。もう入っているタグは重ねない", async () => {
    const r = await run(studio({ chips: ["あうんジャンプ"], kidsChecked: true }), {
      youtube_tags: "[あうんジャンプ, 個人開発]",
      youtube_kids: "いいえ",
      youtube_remix: "動画と音声",
    });
    assert.deepEqual(r.results, ["filled", "filled", "filled"]);
    assert.deepEqual(r.chips, ["あうんジャンプ", "個人開発"]);
    assert.deepEqual(r.clicks, []);
    assert.deepEqual(r.pressed, []);
  });

  it("タグはチップ 1 つずつの完全一致で見る。「動画公開」のような文字のタグも入れる(タグの文字は押さない文字の判定に入れない)", async () => {
    const r = await run(studio({ chips: ["ゲーム開発"] }), { youtube_tags: "開発, 動画公開, 保存方法" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.chips, ["ゲーム開発", "開発", "動画公開", "保存方法"]);
    assert.equal(r.input, "");
    assert.deepEqual(r.pressed, []);
  });

  it("「すべて表示」がたたまれていれば 1 回だけ押して開き、中の設定(有料プロモーション・AI の使用・タグ)を入れる(2026-12-02 の実機で入らなかった件)", async () => {
    const r = await run(studio({ collapsed: true }), {
      youtube_tags: "あうんジャンプ, 個人開発",
      youtube_kids: "いいえ",
      youtube_paid_promotion: "いいえ",
      youtube_ai: "いいえ",
    });
    assert.equal(r.toggles, 1);
    assert.deepEqual(r.results, ["filled", "filled", "filled", "filled"]);
    assert.deepEqual(r.chips, ["あうんジャンプ", "個人開発"]);
    assert.deepEqual(r.checked, ["VIDEO_MADE_FOR_KIDS_NOT_MFK", "VIDEO_PAID_PRODUCT_PLACEMENT_NO", "VIDEO_HAS_ALTERED_CONTENT_NO", "REMIX_SOURCE_OPTION_OPT_IN"]);
    assert.deepEqual(r.pressed, []);
  });

  it("「すべて表示」が開いていれば押さない(閉じない)", async () => {
    const r = await run(studio(), { youtube_ai: "いいえ" });
    assert.equal(r.toggles, 0);
    assert.deepEqual(r.results, ["filled"]);
  });

  it("たたまれていて開けないとき、表示されていない欄は押さずに notFound(「入れました」と出さない)", async () => {
    const r = await run(studio({ collapsed: true, noToggle: true }), { youtube_tags: "あうんジャンプ", youtube_kids: "いいえ", youtube_ai: "いいえ" });
    assert.deepEqual(r.results, ["notFound", "filled", "notFound"]);
    assert.deepEqual(r.clicks, ["VIDEO_MADE_FOR_KIDS_NOT_MFK"]);
    assert.deepEqual(r.chips, []);
  });

  it("値が分からないものは何もしない(invalid)。「すべて表示」を開いていなくて欄が無ければ notFound", async () => {
    const r = await run(studio({ noAdvanced: true }), {
      youtube_tags: "あうんジャンプ",
      youtube_kids: "たぶん",
      youtube_age_restriction: "no",
      youtube_paid_promotion: "いいえ",
    });
    assert.deepEqual(r.results, ["notFound", "invalid", "filled", "notFound"]);
    assert.deepEqual(r.clicks, ["VIDEO_AGE_RESTRICTION_NONE"]);
    assert.deepEqual(r.pressed, []);
  });
});
