// ショート動画の投稿(#258): TikTok Studio のアップロードの画面の設定(ユーザーに許可する項目のチェックボックス・AI 生成コンテンツ・視聴者制限のスイッチ)を、
// extension/src/sns-settings.ts と同じ関数で入れる。似せたページは、2026-12-02 に保存した画面の HTML の作り
// (data-e2e="user_perm_container" の中のチェックボックス・data-e2e="advanced_settings_container" の中の input[role="switch"])に合わせた
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsSettingRequests, type SnsFrontMatterKey } from "./sns.js";
import { TIKTOK_SERVICE } from "./sns-tiktok.js";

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

const perm = (label: string, on = true) =>
  `<div class="checkbox"><label aria-checked="${on}"><div><input type="checkbox" aria-checked="${on}" ${on ? "checked" : ""}></div><span>${label}</span></label></div>`;
const sw = (title: string, desc = "", on = false) =>
  `<div class="switch-row"><div><span>${title}</span><span>${desc}</span></div><input type="checkbox" role="switch" ${on ? "checked" : ""}></div>`;

// AI 生成コンテンツと視聴者制限。実機では「さらに表示」の入れ物(advanced_settings_container)の外にあった(outside)
const lower = (aiOn?: boolean) => `<div data-e2e="aigc_container">${sw("AI生成コンテンツ", "Add this label for aigc.", aiOn)}</div>
  ${sw("視聴者制限", "あなたの動画を18歳以上のユーザーに限定します。")}`;

const studio = (opts: { aiOn?: boolean; noAdvanced?: boolean; outside?: boolean } = {}) => `<!doctype html><html><body>
<div data-e2e="caption_container"><div contenteditable="true">video.mp4</div></div>
${
  opts.noAdvanced
    ? ""
    : `<div data-e2e="advanced_settings_container">
  <div data-e2e="schedule_container"><input type="radio" name="postSchedule" value="post_now" checked><input type="radio" name="postSchedule" value="schedule"></div>
  ${sw("高画質でのアップロード", "Web Studioから投稿すると、既定でHDになります", true)}
  <div data-e2e="user_perm_container"><span>ユーザーに許可する項目：</span>
    <div class="checkbox-container">${perm("コメント")}${perm("コンテンツの再利用")}${perm("リミックス")}</div>
  </div>
  <div data-e2e="disclose_content_container">${sw("投稿コンテンツを開示", "この投稿がブランド、商品、またはサービスを宣伝していることを他のユーザーに知らせてください。")}</div>
  ${opts.outside ? "" : lower(opts.aiOn)}
</div>${opts.outside ? lower(opts.aiOn) : ""}`
}
<button data-e2e="post_video_button" onclick="window.pressed.push('投稿')">投稿</button>
<button data-e2e="save_draft_button" onclick="window.pressed.push('下書きを保存')">下書きを保存</button>
<script>
{
  window.pressed = [];
  window.clicks = [];
  for (const i of document.querySelectorAll('input[type="checkbox"]')) {
    i.addEventListener("click", () => window.clicks.push(i.closest(".checkbox, .switch-row").textContent.trim().slice(0, 6)));
  }
  // 「投稿コンテンツを開示」をオンにすると、少しあとに、入れ物の外(すぐ下)に「あなたのブランド」のチェックボックスが出る(2026-12-08 に保存した画面の作り)。オフにすると消える
  const disclose = document.querySelector('[data-e2e="disclose_content_container"] input[role="switch"]');
  if (disclose) disclose.addEventListener("click", () => setTimeout(() => {
    document.getElementById("brand")?.remove();
    if (!disclose.checked) return;
    const box = document.createElement("div");
    box.id = "brand";
    box.innerHTML = '<div><div class="checkbox"><label for="checkbox-x" aria-checked="false"><div><input type="checkbox" id="checkbox-x" aria-checked="false" value=""><span></span></div></label><span>あなたのブランド</span></div></div>';
    document.querySelector('[data-e2e="disclose_content_container"]').after(box);
    box.querySelector("input").addEventListener("click", () => window.clicks.push("あなたのブランド"));
  }, 300));
}
</script>
</body></html>`;

describe("fillSnsSettings: TikTok Studio の設定(DOM。#258)", () => {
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
    const requests = snsSettingRequests(TIKTOK_SERVICE, texts).map((r) => r.request);
    return page.evaluate(async (requests) => {
      const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown) => Promise<string[]>; pressed: string[]; clicks: string[] };
      const results = await w.__lastOneClickSnsSettings(requests);
      const on = Array.from(document.querySelectorAll('input[type="checkbox"]')).map((s) => (s as HTMLInputElement).checked);
      const schedule = (document.querySelector('input[value="post_now"]') as HTMLInputElement | null)?.checked ?? null;
      return { results, on, schedule, pressed: w.pressed, clicks: w.clicks };
    }, requests);
  }

  it("md の値と違うものだけを押す。許可する項目は同じ段の文字で見分ける。投稿・下書きの保存・投稿のタイミングは触らない", async () => {
    const r = await run(studio(), {
      tiktok_allow_comments: "はい",
      tiktok_allow_reuse: "いいえ",
      tiktok_allow_remix: "いいえ",
      tiktok_ai_label: "はい",
      tiktok_age_restriction: "いいえ",
    });
    assert.deepEqual(r.results, ["filled", "filled", "filled", "filled", "filled"]);
    // 並び: 高画質・コメント・再利用・リミックス・開示・AI・視聴者制限
    assert.deepEqual(r.on, [true, true, false, false, false, true, false]);
    assert.deepEqual(r.clicks.length, 3);
    assert.equal(r.schedule, true);
    assert.deepEqual(r.pressed, []);
  });

  it("オンの AI 生成コンテンツを、いいえ でオフにする", async () => {
    const r = await run(studio({ aiOn: true }), { tiktok_ai_label: "no" });
    assert.deepEqual(r.results, ["filled"]);
    assert.equal(r.on[5], false);
    assert.deepEqual(r.pressed, []);
  });

  it("実機のように、AI 生成コンテンツと視聴者制限のスイッチが「さらに表示」の入れ物の外にあっても押す", async () => {
    const r = await run(studio({ outside: true }), { tiktok_ai_label: "はい", tiktok_age_restriction: "はい" });
    assert.deepEqual(r.results, ["filled", "filled"]);
    // 並び: 高画質・コメント・再利用・リミックス・開示・AI・視聴者制限。AI と視聴者制限だけが変わる
    assert.deepEqual(r.on, [true, true, true, true, false, true, true]);
    assert.deepEqual(r.pressed, []);
  });

  it("「投稿コンテンツを開示」をオンにし、あとから出る「あなたのブランド」にチェックを入れる。投稿は押さない", async () => {
    const r = await run(studio(), { tiktok_disclose: "はい", tiktok_your_brand: "はい" });
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.clicks, ["投稿コンテン", "あなたのブランド"]);
    // 並び: 高画質・コメント・再利用・リミックス・開示・あなたのブランド・AI・視聴者制限
    assert.deepEqual(r.on, [true, true, true, true, true, true, false, false]);
    assert.deepEqual(r.pressed, []);
  });

  it("開示がオフのままなら「あなたのブランド」は出ないので notFound(押さない)", async () => {
    const r = await run(studio(), { tiktok_your_brand: "はい" });
    assert.deepEqual(r.results, ["notFound"]);
    assert.deepEqual(r.clicks, []);
  });

  it("見本どおり開示もブランドも いいえ なら、ブランドの欄が無くても入ったことにする(見つからないと知らせない)", async () => {
    const r = await run(studio(), { tiktok_disclose: "いいえ", tiktok_your_brand: "いいえ" });
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.clicks, []);
  });

  it("「さらに表示」を開いていなくて欄が無ければ notFound。値が分からなければ invalid", async () => {
    const r = await run(studio({ noAdvanced: true }), { tiktok_allow_comments: "いいえ", tiktok_ai_label: "たぶん" });
    assert.deepEqual(r.results, ["notFound", "invalid"]);
    assert.deepEqual(r.pressed, []);
  });
});
