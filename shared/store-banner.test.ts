// 申請ヘルパーの Playwright 版で、ツールが動いている間に出す帯(tools/lib/store-banner.ts。#240)を確かめる。
// 帯が出ること、帯の下のボタンをツールが押せること(マウスの操作を通す)、帯の文が欄の見分けや保存のボタン探しに混ざらないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser } from "playwright";
import { BANNER_ID, BANNER_TEXT, hideBanner, showBanner } from "../tools/lib/store-banner.js";
import { saveDraft } from "../tools/lib/store-fill.js";
import { findImageFields } from "../tools/lib/store-images.js";

describe("申請ヘルパーの帯", () => {
  let browser: Browser;
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("出す・文と色を変える・消す。帯は 1 つだけ", async () => {
    const page = await browser.newPage();
    await page.setContent("<h2>ストアの掲載情報</h2>");
    await showBanner(page, "working", BANNER_TEXT.working("欄に文字を入れています(1 件)"));
    assert.match(await page.locator(`#${BANNER_ID}`).innerText(), /入力中です。終わるまで、この画面を操作しないでください。/);
    await showBanner(page, "done", BANNER_TEXT.done);
    assert.equal(await page.locator(`#${BANNER_ID}`).count(), 1);
    assert.match(await page.locator(`#${BANNER_ID}`).innerText(), /終わりました/);
    assert.equal(await page.locator(`#${BANNER_ID}`).evaluate((e) => getComputedStyle(e).pointerEvents), "none");
    await hideBanner(page);
    assert.equal(await page.locator(`#${BANNER_ID}`).count(), 0);
  });

  it("帯の真下にあるボタンも、ツールが押せる(帯がマウスの操作を通す)", async () => {
    const page = await browser.newPage();
    await page.setViewportSize({ width: 800, height: 600 });
    await page.setContent(`<button id="under" style="position:fixed;right:40px;bottom:30px;width:120px;height:40px" onclick="window.pressed = true">下のボタン</button>`);
    await showBanner(page, "working", BANNER_TEXT.working("画像を入れています(1/4 種類目)"));
    await page.click("#under", { timeout: 3000 });
    assert.equal(await page.evaluate("window.pressed"), true);
  });

  it("帯の文に、欄の見分けに使う言葉(画像の種類の名前・「画像を削除」)を入れない", () => {
    const texts = [BANNER_TEXT.working("画像を入れています(2/4 種類目)"), BANNER_TEXT.working("欄に文字を入れています(3 件)"), BANNER_TEXT.done, BANNER_TEXT.saved, BANNER_TEXT.stopped];
    for (const t of texts) assert.doesNotMatch(t, /アイコン|スクリーンショット|マーキー|タイル|画像を削除/, t);
  });

  it("帯が出ていても、画像の欄の見分けと、保存のボタン探しは変わらない", async () => {
    const page = await browser.newPage();
    await page.setContent(`<div class="block"><div>小さなプロモーション タイル</div><div class="img"><div role="button" aria-label="画像を削除 プロモーション タイル（小）">×</div></div><input type="file" accept=".png"></div>
      <button onclick="window.saved = true">下書きとして保存する</button>`);
    await showBanner(page, "done", BANNER_TEXT.done);
    const fields = await findImageFields(page);
    assert.deepEqual(fields.map((f) => [f.kind, f.existing]), [["promoSmall", 1]]);
    // 帯の文にも「下書きとして保存する」があるが、ボタンではないので数えない(ボタンがちょうど 1 つ)
    await saveDraft(page);
    assert.equal(await page.evaluate("window.saved"), true);
  });
});
