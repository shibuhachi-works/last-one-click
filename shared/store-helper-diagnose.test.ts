// 申請用ツールの診断(store-helper/diagnose.mjs。#215)を、ダッシュボードを模した DOM で確かめる。
// 読むだけであること、欄の中の文字とメールアドレスを出さないこと、shadow DOM の中も見ることを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
// @ts-expect-error 型の無い .mjs
import { diagnoseDashboard } from "../store-helper/diagnose.mjs";

const HTML = `<!doctype html><meta charset="utf-8">
<h1>ストアの掲載情報</h1>
<button aria-label="アカウント: someone@example.com">A</button>
<a role="button" aria-label="Google アカウント: 山田 花子 (someone@example.com), Google メンバーシップ">G</a>
<a role="button" aria-label="Google Account: Example, Sample (x) (sample@example.com), Google Membership">E</a>
<a role="button" aria-label="Cuenta de Google: María Ejemplo (maria@example.com)">M</a>
<a role="button" href="https://accounts.google.com/SignOutOptions" aria-label="Konto: Hans Muster">H</a>
<button id="jomapffkhcdpnodaffobmpfofnnaihnd-draftTab">ドラフト</button>
<fieldset><legend>説明</legend><textarea maxlength="16000">秘密の説明文</textarea></fieldset>
<label for="cat">カテゴリ</label><select id="cat"><option>仕事効率化</option></select>
<input type="file" accept="image/png" multiple aria-label="スクリーンショット">
<input type="checkbox" aria-label="承認された用途以外で販売しない" checked>
<div role="radio" aria-checked="false" aria-label="いいえ、リモートコードは使用していません"></div>
<button onclick="window.clicked = true">保存</button>
<div contenteditable="true" role="textbox">隠すべき本文</div>
<label>概要<textarea>ラベルに混ざる本文</textarea></label>
<div contenteditable="true"><h2>非公開の原稿見出し</h2></div>
<x-panel id="host"></x-panel>
<script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = '<input name="single" value="中身">';</script>`;

describe("store-helper の診断", () => {
  let browser: Browser;
  let page: Page;
  let report: string;
  before(async () => {
    // chrome.google.com/webstore は Chromium が特別に扱って開けないので、別のホストで同じ形の URL を開く
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
    await page.route("https://dashboard.example/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }).catch(() => {}));
    await page.goto("https://dashboard.example/webstore/devconsole/0123456789abcdef0123456789/jomapffkhcdpnodaffobmpfofnnaihnd/edit");
    report = await page.evaluate(`(${diagnoseDashboard.toString()})()`);
  });
  after(async () => {
    await browser?.close();
  });

  it("見出し・入力欄・role の欄・ボタン・ファイルの欄を出す", () => {
    assert.match(report, /h1: ストアの掲載情報/);
    assert.match(report, /「説明」 type=textarea maxlength=16000 value=6 字/);
    assert.match(report, /「カテゴリ」 type=select value=5 字/);
    assert.match(report, /「スクリーンショット」 type=file accept=image\/png multiple/);
    assert.match(report, /「承認された用途以外で販売しない」 type=checkbox checked/);
    assert.match(report, /role=radio 「いいえ、リモートコードは使用していません」 aria-checked=false/);
    assert.match(report, /「保存」/);
  });

  it("shadow DOM の中の欄も出す", () => {
    assert.match(report, /name=single/);
    assert.match(report, /x-panel#host > input/);
  });

  it("欄の中の文字・メールアドレス・長い ID を出さない", () => {
    assert.doesNotMatch(report, /秘密の説明文|中身/);
    assert.doesNotMatch(report, /someone@example\.com/);
    assert.doesNotMatch(report, /0123456789abcdef0123456789|jomapffkhcdpnodaffobmpfofnnaihnd/);
    assert.match(report, /devconsole\/<id>\/<id>\/edit/);
  });

  it("アカウントの表示は、言語によらず全体を伏せる。要素の id に入ったアイテム ID も伏せる", () => {
    assert.doesNotMatch(report, /山田|花子|Example|Sample|María|Ejemplo|Hans|Muster|@example/);
    assert.match(report, /<アカウント\(伏せました\)>/);
    assert.match(report, /button#<id>-draftTab/);
  });

  it("ラベルの無い、書き込める role の欄も、中身を出さず長さだけにする", () => {
    assert.doesNotMatch(report, /隠すべき本文/);
    assert.match(report, /role=textbox 「\(6 字\)」/);
  });

  it("ラベルが欄を囲む形でも、欄の中身をラベルに混ぜない", () => {
    assert.doesNotMatch(report, /ラベルに混ざる本文/);
    assert.match(report, /「概要」 type=textarea value=9 字/);
  });

  it("書き込める欄の中にある見出しの文字も出さない", () => {
    assert.doesNotMatch(report, /非公開の原稿見出し/);
  });

  it("何も押さない", async () => {
    assert.equal(await page.evaluate("window.clicked"), undefined);
    for (const f of ["diagnose.mjs", "dist/diagnose.snippet.js"]) {
      const src = readFileSync(new URL(`../store-helper/${f}`, import.meta.url), "utf8");
      assert.doesNotMatch(src, /\.click\(|dispatchEvent|\.submit\(/, f);
    }
    // ページの欄に書き込まない
    const diag = readFileSync(new URL("../store-helper/diagnose.mjs", import.meta.url), "utf8");
    assert.doesNotMatch(diag, /\.(value|textContent|innerHTML|innerText)\s*=(?!=)|setAttribute\(/);
  });
});

describe("store-helper のスニペット", () => {
  it("コミットした dist/diagnose.snippet.js が、build.mjs で作り直したものと同じ", async () => {
    // @ts-expect-error 型の無い .mjs
    const { diagnoseSnippet } = await import("../store-helper/build.mjs");
    const committed = readFileSync(new URL("../store-helper/dist/diagnose.snippet.js", import.meta.url), "utf8");
    assert.equal(committed, diagnoseSnippet(), "node store-helper/build.mjs で作り直してコミットしてください");
  });

  it("スニペットをそのまま動かすと、診断を出してコピーする(読むだけ)", async () => {
    const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    try {
      const page = await browser.newPage();
      await page.setContent(HTML);
      const out = await page.evaluate((code) => {
        let copied = "";
        (globalThis as unknown as { copy: (t: string) => void }).copy = (t) => (copied = t);
        (0, eval)(code);
        return { copied, clicked: (window as unknown as { clicked?: boolean }).clicked ?? false };
      }, readFileSync(new URL("../store-helper/dist/diagnose.snippet.js", import.meta.url), "utf8"));
      assert.match(out.copied, /h1: ストアの掲載情報/);
      assert.equal(out.clicked, false);
    } finally {
      await browser.close();
    }
  });
});
