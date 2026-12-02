// ショート動画の投稿(#258): 投稿画面に出ているログイン中のアカウントを読む(readSnsAccount)。拡張と同じく、関数の文字だけをページに渡して動かす。
// 似せた画面は、2026-12-02 にメンテナーが保存した YouTube Studio・Instagram・TikTok Studio の画面の HTML の作りに合わせた(X は実機で確かめていない)
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsAccount, SnsService } from "./sns.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";
import { INSTAGRAM_SERVICE } from "./sns-instagram.js";
import { TIKTOK_SERVICE } from "./sns-tiktok.js";
import { X_SERVICE } from "./sns-x.js";
import { THREADS_SERVICE } from "./sns-threads.js";

function readSource(): string {
  const out = buildSync({
    stdin: { contents: `import { readSnsAccount } from "./shared/sns"; globalThis.__src = readSnsAccount.toString();`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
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

const ICON = "https://example.com/icon.jpg";

describe("readSnsAccount: 投稿画面のログイン中のアカウント(DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let src = "";

  before(async () => {
    src = readSource();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
    // 画像は読みに行かない
    await page.route("**/*", (r) => (r.request().resourceType() === "image" ? r.fulfill({ status: 204 }) : r.continue()));
  });
  after(async () => {
    await browser?.close();
  });

  async function read(service: SnsService, body: string): Promise<{ account: SnsAccount | null; clicks: number }> {
    await page.setContent(`<!doctype html><html><body>${body}</body></html>`);
    return page.evaluate(
      ({ src, spec }) => {
        let clicks = 0;
        document.addEventListener("click", () => clicks++, true);
        const account = (new Function(`return (${src})`)() as (s: unknown) => SnsAccount | null)(spec);
        return { account, clicks };
      },
      { src, spec: service.account },
    );
  }

  it("YouTube Studio: 左の欄のチャンネル名と、右上のアイコン", async () => {
    const r = await read(
      YOUTUBE_SERVICE,
      `<ytd-topbar-menu-button-renderer><button id="avatar-btn"><yt-img-shadow><img id="img" src="${ICON}"></yt-img-shadow></button></ytd-topbar-menu-button-renderer>
       <ytcp-navigation-drawer><div id="entity-name" class="entity-name"> あうん じゃんぷ【公式】 <ytcp-tooltip></ytcp-tooltip></div></ytcp-navigation-drawer>`,
    );
    assert.deepEqual(r.account, { name: "あうん じゃんぷ【公式】", iconUrl: ICON });
    assert.equal(r.clicks, 0);
  });

  it("Instagram: 「作成」の画面(dialog)の中のアイコンの alt(「<ユーザー名>のプロフィール写真」)から @ユーザー名", async () => {
    const r = await read(INSTAGRAM_SERVICE, `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article><div role="dialog"><img alt="aun_jumpのプロフィール写真" src="${ICON}"></div>`);
    assert.deepEqual(r.account, { name: "@aun_jump", iconUrl: ICON });
    // 「作成」の画面を開いていなければ、フィードのほかの人のアイコンを本人として出さない
    assert.equal((await read(INSTAGRAM_SERVICE, `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article>`)).account, null);
  });

  it("TikTok Studio: 右上のアイコンと、動画の見本に出る名前(名前が無ければアイコンだけ)", async () => {
    const header = `<button><div data-tt="components_Avatar_AvatarContainer"><img src="${ICON}" data-tt="components_Avatar_AvatarImg"></div></button>`;
    const r = await read(TIKTOK_SERVICE, `${header}<div class="username-container"><div class="username">あうん じゃんぷ【公式】</div></div>`);
    assert.deepEqual(r.account, { name: "あうん じゃんぷ【公式】", iconUrl: ICON });
    const onlyIcon = await read(TIKTOK_SERVICE, header);
    assert.deepEqual(onlyIcon.account, { iconUrl: ICON });
  });

  it("X: 左下のアカウントのボタン", async () => {
    const r = await read(X_SERVICE, `<button data-testid="SideNav_AccountSwitcher_Button"><img src="${ICON}"><div dir="ltr"><span>表示名</span></div><div dir="ltr"><span>@handle</span></div></button>`);
    assert.deepEqual(r.account, { name: "表示名", iconUrl: ICON });
  });

  it("Threads: 投稿の画面(dialog)の中の自分のアイコンの alt から @ユーザー名(dialog の外の、ほかの人のアイコンより先に見る)", async () => {
    const r = await read(
      THREADS_SERVICE,
      `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article><div role="dialog"><img alt="aun_jumpのプロフィール写真" src="${ICON}"></div>`,
    );
    assert.deepEqual(r.account, { name: "@aun_jump", iconUrl: ICON });
    // 「新規スレッド」を開いていなければ、タイムラインのほかの人のアイコンを本人として出さない
    assert.equal((await read(THREADS_SERVICE, `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article>`)).account, null);
  });

  it("どれも無ければ null。https でないアイコンは出さない", async () => {
    assert.equal((await read(YOUTUBE_SERVICE, "<p>なし</p>")).account, null);
    const r = await read(YOUTUBE_SERVICE, `<button id="avatar-btn"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button>`);
    assert.equal(r.account, null);
  });
});
