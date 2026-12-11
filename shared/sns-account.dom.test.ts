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
       <ytcp-navigation-drawer><div id="entity-name" class="entity-name"> 見本の書き手【公式】 <ytcp-tooltip></ytcp-tooltip></div></ytcp-navigation-drawer>`,
    );
    assert.deepEqual(r.account, { name: "見本の書き手【公式】", iconUrl: ICON });
    assert.equal(r.clicks, 0);
  });

  // 動画のページで読む(location.pathname を見るので、ページの URL を決めて開く。文字コードを書かないと日本語が化ける)
  async function readAt(service: SnsService, url: string, body: string): Promise<{ account: SnsAccount | null; clicks: number }> {
    await page.route(url, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>` }));
    await page.goto(url);
    await page.unroute(url);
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

  const TITLE = "声だけで ゴールまで いける？ #shorts";
  const topbar = `<ytd-topbar-menu-button-renderer><button id="avatar-btn"><yt-img-shadow><img id="img" src="${ICON}"></yt-img-shadow></button></ytd-topbar-menu-button-renderer>`;
  // 動画のページの左の欄: チャンネルではなく動画の欄(サムネイルと動画のタイトル)
  const videoDrawer = `<ytcp-navigation-drawer><img src="https://example.com/thumb.jpg"><div id="entity-name" class="entity-name"> ${TITLE} </div></ytcp-navigation-drawer>`;

  it("YouTube Studio: 動画のページ(/video/…)では、左の欄の動画のタイトルを名前にしない。右上のアイコンだけを出す", async () => {
    const r = await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/video/abc123/edit", `${topbar}${videoDrawer}`);
    assert.deepEqual(r.account, { iconUrl: ICON });
    assert.equal(r.clicks, 0);
    // 右上のアイコンが無くても、左の欄の動画のサムネイルをアイコンにしない
    assert.equal((await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/video/abc123/edit", videoDrawer)).account, null);
  });

  it("YouTube Studio: チャンネルのページでは、これまでどおり左の欄のチャンネル名を読む", async () => {
    const drawer = `<ytcp-navigation-drawer><img src="https://example.com/channel.jpg"><div id="entity-name" class="entity-name"> 見本の書き手【公式】 </div></ytcp-navigation-drawer>`;
    const r = await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/channel/UCsample/videos/upload", `${topbar}${drawer}`);
    assert.deepEqual(r.account, { name: "見本の書き手【公式】", iconUrl: ICON });
  });

  it("YouTube Studio: 左の欄の名前が「詳細」のタイトルの欄と同じなら、名前にしない(ページの道筋が変わっていても)", async () => {
    const dialog = `<ytcp-social-suggestions-textbox id="title-textarea"><div id="textbox" contenteditable="true">${TITLE}</div></ytcp-social-suggestions-textbox>`;
    const r = await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/channel/UCsample/videos/upload", `${topbar}${videoDrawer}${dialog}`);
    assert.deepEqual(r.account, { iconUrl: ICON });
  });

  // 2026-12-11 にメンテナーが保存した動画のページ(言語)の HTML の作りに合わせた: ytcfg に開いているチャンネルの ID、
  // chunkedPrefetchResolvers[…].resolve({…}) に開いているチャンネルの情報(channelId・title など)
  const channelScripts = (cfgId: string, dataId: string) =>
    `<script>window.ytcfg = { set() {} }; window.chunkedPrefetchResolvers = { "id-0": { resolve() {} } };</script>` +
    `<script>ytcfg.set({"CHANNEL_ID":"${cfgId}","DELEGATION_CONTEXT":{"externalChannelId":"${cfgId}"}});</script>` +
    `<script>window.chunkedPrefetchResolvers['id-0'].resolve({"channelId":"${dataId}","title":"見本の書き手【公式】","thumbnailDetails":{"thumbnails":[]},"features":{}});</script>`;

  it("YouTube Studio: 動画のページでも、ページに埋め込まれた、開いているチャンネルの情報からチャンネル名を読む", async () => {
    const r = await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/video/abc123/translations", `${topbar}${videoDrawer}${channelScripts("UCsample", "UCsample")}`);
    assert.deepEqual(r.account, { name: "見本の書き手【公式】", iconUrl: ICON });
    assert.equal(r.clicks, 0);
  });

  it("YouTube Studio: 埋め込まれた情報のチャンネルの ID が、開いているチャンネルの ID と違えば、名前にしない", async () => {
    const r = await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/video/abc123/edit", `${topbar}${videoDrawer}${channelScripts("UCsample", "UCother")}`);
    assert.deepEqual(r.account, { iconUrl: ICON });
    // 開いているチャンネルの ID が無いときも、名前にしない
    const noCfg = `<script>window.chunkedPrefetchResolvers = { "id-0": { resolve() {} } };</script><script>window.chunkedPrefetchResolvers['id-0'].resolve({"channelId":"UCsample","title":"見本の書き手【公式】"});</script>`;
    assert.deepEqual((await readAt(YOUTUBE_SERVICE, "https://studio.youtube.com/video/abc123/edit", `${topbar}${videoDrawer}${noCfg}`)).account, { iconUrl: ICON });
  });

  it("Instagram: 「作成」の画面(dialog)の中のアイコンの alt(「<ユーザー名>のプロフィール写真」)から @ユーザー名", async () => {
    const r = await read(INSTAGRAM_SERVICE, `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article><div role="dialog"><img alt="sample_writerのプロフィール写真" src="${ICON}"></div>`);
    assert.deepEqual(r.account, { name: "@sample_writer", iconUrl: ICON });
    // 「作成」の画面を開いていなければ、フィードのほかの人のアイコンを本人として出さない
    assert.equal((await read(INSTAGRAM_SERVICE, `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article>`)).account, null);
  });

  it("Instagram: 「作成」の画面でなくても、埋め込まれたログイン中の本人の情報(PolarisViewer)から @ユーザー名とアイコンを読む。ほかの人の情報は使わない", async () => {
    const viewer = `{"require":[["Other",[],{"username":"someone_else"}],["PolarisViewer",[],{"data":{"full_name":"見本","profile_pic_url":"https:\\/\\/example.com\\/me.jpg","username":"sample_writer"}}]]}`;
    const r = await read(
      INSTAGRAM_SERVICE,
      `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article><script type="application/json">${viewer}</script>`,
    );
    assert.deepEqual(r.account, { name: "@sample_writer", iconUrl: "https://example.com/me.jpg" });
    // 本人の情報の data が空なら、後ろにあるほかの人の情報を本人として出さない(Codex の指摘)
    const empty = `{"require":[["PolarisViewer",[],{"data":null}],["Other",[],{"data":{"username":"someone_else","profile_pic_url":"https:\\/\\/example.com\\/other.jpg"}}]]}`;
    assert.equal((await read(INSTAGRAM_SERVICE, `<script type="application/json">${empty}</script>`)).account, null);
  });

  it("TikTok Studio: 右上のアイコンと、動画の見本に出る名前(名前が無ければアイコンだけ)", async () => {
    const header = `<button><div data-tt="components_Avatar_AvatarContainer"><img src="${ICON}" data-tt="components_Avatar_AvatarImg"></div></button>`;
    const r = await read(TIKTOK_SERVICE, `${header}<div class="username-container"><div class="username">見本の書き手【公式】</div></div>`);
    assert.deepEqual(r.account, { name: "見本の書き手【公式】", iconUrl: ICON });
    const onlyIcon = await read(TIKTOK_SERVICE, header);
    assert.deepEqual(onlyIcon.account, { iconUrl: ICON });
    // 動画の見本が無くても、埋め込まれたログイン中のユーザーの情報から名前を読む(保存した画面の作り)
    const ctx = JSON.stringify({ isGoofy: true, user: { uid: "1", nickName: "見本の書き手【公式】", uniqueId: "sample_writer" }, abtest: { nickname_web_display: { vid: "v1" } } });
    const fromJson = await read(TIKTOK_SERVICE, `${header}<script type="application/json" id="__Creator_Center_Context__">${ctx}</script>`);
    assert.deepEqual(fromJson.account, { name: "見本の書き手【公式】", iconUrl: ICON });
    // 保存した画面のように、JSON の「"」が「&quot;」と書かれていても読む
    const escaped = ctx.replace(/"/g, "&quot;");
    const fromEscaped = await read(TIKTOK_SERVICE, `${header}<script type="application/json" id="__Creator_Center_Context__">${escaped}</script>`);
    assert.deepEqual(fromEscaped.account, { name: "見本の書き手【公式】", iconUrl: ICON });
  });

  it("X: 左下のアカウントのボタン", async () => {
    // 実機では、ボタンの中の文字の span から名前が読めなかった。アイコンを包む要素の data-testid から @ユーザー名を読む
    const r = await read(
      X_SERVICE,
      `<button data-testid="SideNav_AccountSwitcher_Button"><div data-testid="UserAvatar-Container-handle_1"><img src="${ICON}"></div><div dir="ltr"><span></span><span>表示名</span></div><div dir="ltr"><span>@handle_1</span></div></button>`,
    );
    assert.deepEqual(r.account, { name: "@handle_1", iconUrl: ICON });
  });

  it("Threads: 投稿の画面(dialog)の中の自分のアイコンの alt から @ユーザー名(dialog の外の、ほかの人のアイコンより先に見る)", async () => {
    const r = await read(
      THREADS_SERVICE,
      `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article><div role="dialog"><img alt="sample_writerのプロフィール写真" src="${ICON}"></div>`,
    );
    assert.deepEqual(r.account, { name: "@sample_writer", iconUrl: ICON });
    // 「新規スレッド」を開いていなければ、タイムラインのほかの人のアイコンを本人として出さない
    assert.equal((await read(THREADS_SERVICE, `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article>`)).account, null);
  });

  it("Threads: 「新規スレッド」を開いていなくても、埋め込まれたログイン中の本人の情報(viewer)から @ユーザー名とアイコンを読む。ほかの人の情報は使わない", async () => {
    const data = `{"require":[["X",[],{"user":{"username":"someone_else","profile_picture_url":"https:\\/\\/example.com\\/other.jpg"}}],["Y",[],{"viewer":{"id":"1","username":"sample_writer","profile_picture_url":"https:\\/\\/example.com\\/me.jpg"}}]]}`;
    const r = await read(
      THREADS_SERVICE,
      `<article><img alt="otherのプロフィール写真" src="https://example.com/other.jpg"></article><script type="application/json">${data}</script>`,
    );
    assert.deepEqual(r.account, { name: "@sample_writer", iconUrl: "https://example.com/me.jpg" });
  });

  it("どれも無ければ null。https でないアイコンは出さない", async () => {
    assert.equal((await read(YOUTUBE_SERVICE, "<p>なし</p>")).account, null);
    const r = await read(YOUTUBE_SERVICE, `<button id="avatar-btn"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button>`);
    assert.equal(r.account, null);
  });
});
