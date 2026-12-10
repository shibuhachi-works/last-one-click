// ページの中に出す知らせの共通の部品(extension/src/lib/page-banner.ts)。note・追加の対応先・SNS の知らせは、どれもこれで出す。
// ボタン(actions)・アカウント・状態(data-state)・結果を開いて出すことを、ブラウザで確かめる
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

function bundle(): string {
  const out = buildSync({
    stdin: {
      contents: `import { showPageBanner, updatePageBannerStatus } from "./extension/src/lib/page-banner";
        import { banner, bannerStatus, NOTE_BANNER_ID } from "./extension/src/lib/content/banner";
        import { showBanner } from "./extension/src/lib/extra-site-banner";
        Object.assign(globalThis, { __show: showPageBanner, __status: updatePageBannerStatus, __note: banner, __noteStatus: bannerStatus, __noteId: NOTE_BANNER_ID, __snsShow: showBanner });`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

describe("ページの知らせの共通の部品 (DOM)", () => {
  let browser: Browser;
  let page: Page;
  const src = bundle();
  const opts = { id: "loc-test-banner", title: "Last One Click for テスト", wait: "お待ちください。", accent: "#ff0000" };

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });
  beforeEach(async () => {
    await page.goto("about:blank");
    await page.setContent(`<!doctype html><html><body></body></html>`);
    await page.addScriptTag({ content: src });
  });

  it("状態を data-state に出す(入れている途中は working、結果は ok・warn・error)", async () => {
    await page.evaluate((o) => (globalThis as any).__status("入れています", o), opts);
    const host = page.locator("#loc-test-banner");
    assert.equal(await host.getAttribute("data-state"), "working");
    await page.evaluate((o) => (globalThis as any).__status("まだ入れています", o), opts);
    assert.equal(await host.locator("#sum").textContent(), "まだ入れています");
    await page.evaluate((o) => (globalThis as any).__show("入れました。\n\n✓ タイトル\n本文の画像 ✗ 見つかりません", "warn", o), opts);
    assert.equal(await host.getAttribute("data-state"), "warn");
    await host.getByRole("button", { name: "詳細" }).click();
    // 行の中の ✗(note の「本文の画像 ✗ …」の形)も色を分ける
    const colors = await host.locator("#det div").evaluateAll((ds) => ds.map((d) => (d as HTMLElement).style.color));
    assert.deepEqual(colors, ["rgb(31, 165, 107)", "rgb(214, 54, 59)"]);
    // 詳細の文は行ごとに読める(Playwright 版の readBanner・failedSteps が #det の textContent を改行で分ける)
    assert.equal(await host.locator("#det").textContent(), "✓ タイトル\n本文の画像 ✗ 見つかりません");
  });

  it("ボタンを押すと、ボタンを無効にして onClick を呼ぶ。失敗はエラーの知らせにする", async () => {
    // 関数を渡すので、ページの中の文として書く(テストの変換が関数に名前を付ける処理を足し、ページで動かないため)
    await page.addScriptTag({
      content: `globalThis.__clicked = 0;
        globalThis.__show("公開設定を入れられます。", "info", Object.assign(${JSON.stringify(opts)}, { actions: [
          { label: "公開設定を入れる", onClick: function () { globalThis.__clicked++; } },
          { label: "失敗する", onClick: function () { return Promise.reject(new Error("だめでした")); } },
        ] }));`,
    });
    const host = page.locator("#loc-test-banner");
    // ボタンのある知らせは、入れている途中にしない(回る印もお願いも出さない)
    assert.equal(await host.getAttribute("data-state"), "info");
    assert.equal(await host.locator(".spin").count(), 0);
    assert.equal(await host.locator("#wait").count(), 0);
    assert.deepEqual(await host.locator("button[data-action]").allTextContents(), ["公開設定を入れる", "失敗する"]);
    await host.locator("button[data-action='0']").click();
    assert.equal(await page.evaluate(() => (globalThis as any).__clicked), 1);
    assert.equal(await host.locator("button[data-action='1']").isDisabled(), true);

    await page.addScriptTag({
      content: `globalThis.__show("もう一度", "info", Object.assign(${JSON.stringify(opts)}, { actions: [{ label: "失敗する", onClick: function () { return Promise.reject(new Error("だめでした")); } }] }));`,
    });
    await host.locator("button[data-action='0']").click();
    await page.waitForFunction(() => document.getElementById("loc-test-banner")?.dataset.state === "error");
    assert.equal(await host.locator("#sum").textContent(), "エラー: だめでした");
  });

  it("collapsed なら最初からたたんで(ピルで)出し、ピルを押すと開く", async () => {
    await page.evaluate((o) => (globalThis as any).__show("「公開設定」の画面です。", "ok", { ...o, collapsed: true }), opts);
    const host = page.locator("#loc-test-banner");
    assert.equal(await host.getAttribute("data-state"), "ok");
    assert.equal(await host.locator("#box").isHidden(), true);
    await host.locator("#pill").click();
    assert.equal(await host.locator("#box").isVisible(), true);
    assert.equal(await host.locator("#sum").textContent(), "「公開設定」の画面です。");
    // 書かなければ、たたまずに出す
    await page.evaluate((o) => (globalThis as any).__show("入れました", "ok", o), opts);
    assert.equal(await host.locator("#box").isVisible(), true);
    assert.equal(await host.locator("#pill").isHidden(), true);
  });

  it("SNS の知らせ(extra-site-banner の showBanner)も collapsed を渡せば、たたんで出す(Threads の入れ終えた知らせ)", async () => {
    await page.evaluate((o) => (globalThis as any).__snsShow("Threads の「キャプション」に入れました。", "ok", { ...o, collapsed: true }), opts);
    const host = page.locator("#loc-test-banner");
    assert.equal(await host.locator("#box").isHidden(), true);
    assert.equal(await host.locator("#pill").isVisible(), true);
    await page.evaluate((o) => (globalThis as any).__snsShow("入れました", "ok", o), opts);
    assert.equal(await host.locator("#box").isVisible(), true);
  });

  it("アカウントは文字として出し、https でないアイコンは出さない", async () => {
    await page.evaluate((o) => (globalThis as any).__show("入れました", "ok", { ...o, account: { heading: "使ったアカウント:", user: { name: "<b>見本</b>", id: "sample", iconUrl: "javascript:alert(1)" } } }), opts);
    const acc = page.locator("#loc-test-banner #account");
    assert.equal(await acc.textContent(), "使ったアカウント:<b>見本</b>(@sample)");
    assert.equal(await acc.locator("img").count(), 0);
  });

  it("note の知らせも同じ部品で出す(id・見出し・お願い・イメージカラーだけが違う)", async () => {
    await page.evaluate(() => (globalThis as any).__noteStatus("タイトルを入れています…"));
    const host = page.locator("#lastclick-pigeon-banner");
    assert.equal(await host.getAttribute("data-state"), "working");
    assert.equal(await host.locator(".title").textContent(), "Last One Click for note");
    assert.match((await host.locator("#wait").textContent()) ?? "", /ダイアログが出たら「OK」を押してください。$/);
    assert.equal(await host.locator(".stripe").evaluate((e) => getComputedStyle(e).backgroundColor), "rgb(65, 201, 180)");
    await page.evaluate(() => (globalThis as any).__note("✅ 下書きを入れました。\n\nタイトル ✓", "ok", [], { name: "見本の書き手", id: "sample" }));
    assert.equal(await host.getAttribute("data-state"), "ok");
    assert.match((await host.locator("#account").textContent()) ?? "", /作成に使った note のアカウント:見本の書き手\(@sample\)/);
  });
});
