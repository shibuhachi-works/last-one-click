// 止まった・✗ が出た知らせの「不具合を報告」のリンク(extension/src/lib/report-link.ts・page-banner.ts)。
// note・SNS の知らせにだけ出ること、利用者が直せば済むもの・成功・入れている途中・追加の対応先には出ないこと、
// URL に入るのが版とサービスの名前だけで、知らせの文が入らないことを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { parse } from "yaml";
import { SNS_SERVICES } from "./sns-services.js";

const root = new URL("..", import.meta.url).pathname;

function bundle(): string {
  const out = buildSync({
    stdin: {
      contents: `import "./extension/src/sns-settings";
        import { banner, bannerStatus } from "./extension/src/lib/content/banner";
        import { showBanner } from "./extension/src/lib/extra-site-banner";
        Object.assign(globalThis, { __note: banner, __noteStatus: bannerStatus, __extra: showBanner });`,
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

const NOTE = "#lastclick-pigeon-banner";
const SNS = "#last-one-click-sns-banner";
const EXTRA = "#last-one-click-extra-site-banner";
/** ファイル名・アカウントの名前・URL の混ざった知らせの文 */
const SECRET = "見つからなかった画像があります(himitsu.png)\n\nアカウント ✗ sample_writer https://example.com/himitsu";

describe("知らせの「不具合を報告」のリンク (DOM)", () => {
  let browser: Browser;
  let page: Page;
  const src = bundle();

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });
  beforeEach(async () => {
    await page.goto("about:blank");
    await page.setContent("<!doctype html><html><body></body></html>");
    // 拡張の版(chrome.runtime.getManifest)だけを置く
    await page.addScriptTag({ content: `Object.defineProperty(globalThis, "chrome", { configurable: true, value: { runtime: { getManifest: () => ({ version: "9.8.7" }) } } });` });
    await page.addScriptTag({ content: src });
  });

  const call = (name: string, ...args: unknown[]) => page.evaluate(([n, a]) => void (globalThis as any)[n as string](...(a as unknown[])), [name, args] as const);
  const link = (host: string) => page.locator(`${host} #report`);

  /** 行き先が報告の画面で、入っているのが版とサービスの名前だけ */
  async function assertLink(host: string, service: string) {
    const a = link(host);
    assert.equal(await a.textContent(), "不具合を報告");
    assert.equal(await a.getAttribute("target"), "_blank");
    assert.equal(await a.getAttribute("rel"), "noopener noreferrer");
    const url = new URL((await a.getAttribute("href"))!);
    assert.equal(url.origin + url.pathname, "https://github.com/shibuhachi-works/last-one-click/issues/new");
    assert.deepEqual(Object.fromEntries(url.searchParams), { template: "bug_report.yml", version: "v9.8.7", service });
  }

  it("note: 止まった知らせ(warn・error)に出し、今あるボタンも残す。知らせの文は URL に入れない", async () => {
    for (const kind of ["warn", "error"]) {
      await call("__note", SECRET, kind, [{ label: "もう一度入れる" }]);
      await assertLink(NOTE, "note");
      assert.deepEqual(await page.locator(`${NOTE} button.act`).allTextContents(), ["もう一度入れる"]);
    }
  });

  it("note: 成功・入れている途中・利用者が直せば済む知らせには出さない", async () => {
    await call("__noteStatus", "タイトルを入れています…");
    assert.equal(await link(NOTE).count(), 0);
    await call("__note", "✅ 下書きを入れました。", "ok");
    assert.equal(await link(NOTE).count(), 0);
    await call("__note", "note にログインしていません。", "error", [], null, true);
    assert.equal(await link(NOTE).count(), 0);
  });

  it("SNS: どのサービスでも、止まった知らせにそのサービスの名前で出す。成功・途中・利用者が直せば済むものには出さない", async () => {
    for (const s of SNS_SERVICES.filter((x) => !x.unlisted)) {
      const title = `Last One Click for ${s.name}`;
      await call("__lastOneClickSnsBanner", SECRET, "error", title, s.color, false, false);
      await assertLink(SNS, s.name);
      await call("__lastOneClickSnsBanner", "表示言語を変えてください。", "error", title, s.color, false, true);
      assert.equal(await link(SNS).count(), 0);
      await call("__lastOneClickSnsBanner", "入れました。", "ok", title, s.color, false, false);
      assert.equal(await link(SNS).count(), 0);
      await call("__lastOneClickSnsBanner", "入れています。", "info", title, s.color, false, false);
      assert.equal(await link(SNS).count(), 0);
    }
  });

  it("YouTube の「詳細」・Instagram の段ごとの知らせにも出す", async () => {
    await call("__lastOneClickYoutubeSteps", SECRET, "error", "Last One Click for YouTube", "#ff0000", { subtitles: [] }, false);
    await assertLink(SNS, "YouTube");
    await call("__lastOneClickYoutubeSteps", "もう文字があります。", "error", "Last One Click for YouTube", "#ff0000", { subtitles: [] }, true);
    assert.equal(await link(SNS).count(), 0);
    await call("__lastOneClickSnsSteps", { serviceId: "instagram", texts: {}, files: {}, title: "Last One Click for Instagram" });
    await link(SNS).waitFor({ timeout: 5000 });
    await assertLink(SNS, "Instagram");
  });

  it("サービス名を公開の場所に出さないもの(unlisted)の知らせには、止まっても出さない", async () => {
    const hidden = SNS_SERVICES.filter((s) => s.unlisted);
    assert.ok(hidden.length > 0);
    for (const s of hidden) {
      await call("__lastOneClickSnsBanner", SECRET, "error", `Last One Click for ${s.name}`, s.color, false, false);
      assert.equal(await page.locator(`${SNS} #sum`).count(), 1);
      assert.equal(await link(SNS).count(), 0);
    }
  });

  it("追加の対応先の知らせには、止まっても出さない", async () => {
    for (const kind of ["warn", "error"]) {
      await call("__extra", SECRET, kind);
      assert.equal(await page.locator(`${EXTRA} #sum`).count(), 1);
      assert.equal(await link(EXTRA).count(), 0);
    }
  });

  it("ひな形に、URL で入れる欄(version・service)がある", () => {
    const form = parse(readFileSync(`${root}.github/ISSUE_TEMPLATE/bug_report.yml`, "utf8")) as { body: Array<{ type: string; id?: string }> };
    for (const id of ["version", "service"]) assert.equal(form.body.find((b) => b.id === id)?.type, "input", id);
  });
});
