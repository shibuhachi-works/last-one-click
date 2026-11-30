// 申請ヘルパーの Playwright 版(tools/store.ts・tools/lib/store-chrome.ts。#240)の、Chrome の起動とつなぎ方を確かめる
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser } from "playwright";
import { DEFAULT_STORE_PORT, chromeArgs, chromeCandidates, dashboardPage, editUrl, parsePort, readDashboard } from "../tools/lib/store-chrome.js";

describe("申請ヘルパー用の Chrome", () => {
  it("CHROME_PATH があればそれだけを使い、無ければ OS ごとの場所を探す", () => {
    assert.deepEqual(chromeCandidates("darwin", { CHROME_PATH: "/x/chrome" }), ["/x/chrome"]);
    assert.match(chromeCandidates("darwin", {})[0], /Google Chrome\.app/);
    assert.deepEqual(chromeCandidates("win32", { PROGRAMFILES: "C:\\Program Files" }), ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"]);
    assert.ok(chromeCandidates("linux", {}).includes("/usr/bin/google-chrome"));
  });

  it("専用のプロフィールとリモートデバッグで起動し、自動操作の検知を外す指定は入れない", () => {
    const args = chromeArgs("/p/.store-profile", 9222);
    assert.ok(args.includes("--user-data-dir=/p/.store-profile"));
    assert.ok(args.includes("--remote-debugging-port=9222"));
    assert.ok(!args.some((a) => /AutomationControlled|enable-automation|remote-debugging-address/.test(a)));
  });

  it("ポートは既定 9222。範囲の外は止める", () => {
    assert.equal(parsePort(undefined), DEFAULT_STORE_PORT);
    assert.equal(parsePort("9333"), 9333);
    assert.throws(() => parsePort("80"));
    assert.throws(() => parsePort("abc"));
  });

  it("ダッシュボードの画面を URL から見分ける", () => {
    assert.equal(dashboardPage("https://chrome.google.com/u/1/webstore/devconsole/x/y/edit/listing"), "listing");
    assert.equal(dashboardPage("https://chrome.google.com/webstore/devconsole/x/y/edit/privacy"), "privacy");
    assert.equal(dashboardPage("https://chrome.google.com/webstore/devconsole/x"), "other");
    assert.equal(dashboardPage("https://example.com/webstore/devconsole/x/edit/listing"), null);
    assert.equal(dashboardPage("about:blank"), null);
  });
});

describe("ダッシュボードを読む", () => {
  let browser: Browser;
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("数とあり・なしだけを返し、欄の中身やアカウントの名前は返さない", async () => {
    const page = await browser.newPage();
    await page.setContent(`<h1>アイテム</h1><a aria-label="Google アカウント: 山田 (a@example.com)">A</a>
      <textarea>秘密の説明</textarea><input value="https://example.com"><button onclick="window.saved = true">下書きとして保存する</button>`);
    const info = await readDashboard(page);
    assert.deepEqual({ ...info, webdriver: undefined }, { title: true, textareas: 1, inputs: 1, saveButton: true, webdriver: undefined });
    assert.doesNotMatch(JSON.stringify(info), /秘密|山田|example/);
    assert.equal(await page.evaluate("window.saved ?? false"), false);
  });
  it("同じアイテムの別の画面の URL を作る(アカウントの番号は残し、検索の部分は外す)。アイテムの画面でなければ作らない", () => {
    assert.equal(editUrl("https://chrome.google.com/webstore/devconsole/p/i/edit/listing", "privacy"), "https://chrome.google.com/webstore/devconsole/p/i/edit/privacy");
    assert.equal(editUrl("https://chrome.google.com/u/1/webstore/devconsole/p/i/edit/privacy?hl=ja", "listing"), "https://chrome.google.com/u/1/webstore/devconsole/p/i/edit/listing");
    assert.equal(editUrl("https://chrome.google.com/webstore/devconsole/p/i/edit/status/published", "listing"), "https://chrome.google.com/webstore/devconsole/p/i/edit/listing");
    assert.equal(editUrl("https://chrome.google.com/webstore/devconsole/p/i/edit", "privacy"), "https://chrome.google.com/webstore/devconsole/p/i/edit/privacy");
    assert.equal(editUrl("https://chrome.google.com/webstore/devconsole/p", "listing"), null);
    assert.equal(editUrl("https://example.com/webstore/devconsole/p/i/edit/listing", "listing"), null);
  });
});
