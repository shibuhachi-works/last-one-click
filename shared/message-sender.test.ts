import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isFromExtensionPage } from "./message-sender.js";

const SELF_ID = "abcdefghijklmnopabcdefghijklmnop";
const OTHER_ID = "ponmlkjihgfedcbaponmlkjihgfedcba";
/** chrome.runtime.getURL("") が返す形(末尾の / まで) */
const SELF_ORIGIN = `chrome-extension://${SELF_ID}/`;

const accepts = (sender: { id?: string; url?: string }) => isFromExtensionPage(sender, SELF_ID, SELF_ORIGIN);

describe("isFromExtensionPage(拡張のページから来た頼みか)", () => {
  it("ポップアップから: 受ける", () => {
    assert.equal(accepts({ id: SELF_ID, url: `${SELF_ORIGIN}popup.html` }), true);
  });
  it("独立したウィンドウ・タブで開いたポップアップ(クエリ付き)から: 受ける", () => {
    assert.equal(accepts({ id: SELF_ID, url: `${SELF_ORIGIN}popup.html?window=1` }), true);
  });
  it("同じ id でも url が無い: 断る", () => {
    assert.equal(accepts({ id: SELF_ID }), false);
    assert.equal(accepts({ id: SELF_ID, url: "" }), false);
  });
  it("同じ id でも web のページ(content script)から: 断る", () => {
    assert.equal(accepts({ id: SELF_ID, url: "https://note.com/notes/new" }), false);
    assert.equal(accepts({ id: SELF_ID, url: "https://example.com/" }), false);
  });
  it("別の拡張の id から: 断る", () => {
    assert.equal(accepts({ id: OTHER_ID, url: `chrome-extension://${OTHER_ID}/popup.html` }), false);
  });
  it("別の拡張の id で、自分のページの url を名乗っても: 断る", () => {
    assert.equal(accepts({ id: OTHER_ID, url: `${SELF_ORIGIN}popup.html` }), false);
  });
  it("id が無い(web のページから直接など): 断る", () => {
    assert.equal(accepts({ url: `${SELF_ORIGIN}popup.html` }), false);
    assert.equal(accepts({}), false);
  });
  it("url が自分の id を頭に含むだけの別の拡張のページ: 断る", () => {
    assert.equal(accepts({ id: SELF_ID, url: `chrome-extension://${SELF_ID}x/popup.html` }), false);
  });
});
