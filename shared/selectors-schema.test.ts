import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DEFAULT_ACCOUNT, DEFAULT_PAID, DEFAULT_PAYWALL, DEFAULT_TOC, SelectorsValidationError, isAllowedNoteUrl, validateSelectorsJson } from "./selectors-schema.js";

const bundled = JSON.parse(readFileSync(new URL("../selectors/note.json", import.meta.url), "utf8"));
const clone = () => JSON.parse(JSON.stringify(bundled));

describe("validateSelectorsJson", () => {
  it("同梱の selectors/note.json は通る", () => {
    const v = validateSelectorsJson(bundled);
    assert.equal(v.newNoteUrl, bundled.newNoteUrl);
    assert.equal(v.publishSettings.publishButtonText.length, bundled.publishSettings.publishButtonText.length);
  });

  it("省略できるキー(thumbnail.uploadMenuText / publishSettings.magazineAddButtonText)は既定値になる", () => {
    const j = clone();
    delete j.thumbnail.uploadMenuText;
    delete j.publishSettings.magazineAddButtonText;
    const v = validateSelectorsJson(j);
    assert.deepEqual(v.thumbnail.uploadMenuText, ["画像をアップロード"]);
    assert.deepEqual(v.publishSettings.magazineAddButtonText, ["追加"]);
  });

  it("有料記事の部品(paidRadio / paidLabelText / priceInput / paidAreaButtonText)は省略でき、既定値になる(ストアに出ている版と同じ JSON を読むため、足すだけにする)", () => {
    const j = clone();
    for (const k of ["paidRadio", "paidLabelText", "priceInput", "paidAreaButtonText"]) delete j.publishSettings[k];
    const v = validateSelectorsJson(j);
    assert.equal(v.publishSettings.paidRadio, DEFAULT_PAID.paidRadio);
    assert.deepEqual(v.publishSettings.paidLabelText, ["有料"]);
    assert.equal(v.publishSettings.priceInput, "input#price");
    assert.deepEqual(v.publishSettings.paidAreaButtonText, ["有料エリア設定"]);
    // 同梱の JSON は既定値と同じ値を持つ
    const b = validateSelectorsJson(bundled).publishSettings;
    assert.deepEqual(
      { paidRadio: b.paidRadio, paidLabelText: b.paidLabelText, priceInput: b.priceInput, paidAreaButtonText: b.paidAreaButtonText },
      { ...DEFAULT_PAID, paidLabelText: [...DEFAULT_PAID.paidLabelText], paidAreaButtonText: [...DEFAULT_PAID.paidAreaButtonText] },
    );
  });

  it("有料エリアの部品(paywallContainer / paywallWidget / paywallChangeButtonText / paywallLine / editorPaywallLine)は省略でき、既定値になる(足すだけにする)", () => {
    const j = clone();
    for (const k of ["paywallContainer", "paywallWidget", "paywallChangeButtonText", "paywallLine", "editorPaywallLine"]) delete j.publishSettings[k];
    const v = validateSelectorsJson(j).publishSettings;
    const want = { ...DEFAULT_PAYWALL, paywallChangeButtonText: [...DEFAULT_PAYWALL.paywallChangeButtonText] };
    const pick = (p: typeof v) => ({ paywallContainer: p.paywallContainer, paywallWidget: p.paywallWidget, paywallChangeButtonText: p.paywallChangeButtonText, paywallLine: p.paywallLine, editorPaywallLine: p.editorPaywallLine });
    assert.deepEqual(pick(v), want);
    // 同梱の JSON は既定値と同じ値を持つ
    assert.deepEqual(pick(validateSelectorsJson(bundled).publishSettings), want);
    // 書くなら空でない値にする
    const bad = clone();
    bad.publishSettings.paywallChangeButtonText = [];
    assert.throws(() => validateSelectorsJson(bad), SelectorsValidationError);
  });

  it("toc は省略できる(古い selectors でも既定値で目次を入れられる)", () => {
    const j = clone();
    delete j.toc;
    assert.deepEqual(validateSelectorsJson(j).toc, DEFAULT_TOC);
  });

  it("同梱の toc は「+」(メニューを開く)と「目次」のボタンを指す", () => {
    const v = validateSelectorsJson(bundled);
    assert.equal(v.toc.openMenuButton, 'button[aria-label="メニューを開く"]');
    assert.equal(v.toc.itemSelector, "#toc-setting");
    assert.deepEqual(v.toc.itemText, ["目次"]);
  });

  it("toc の中身が空なら通さない", () => {
    const j = clone();
    j.toc.itemText = [];
    assert.throws(() => validateSelectorsJson(j), SelectorsValidationError);
  });

  it("account(#106)は省略できる(古い selectors でも既定値で読む)。中のキーも 1 つずつ省略できる", () => {
    const j = clone();
    delete j.account;
    assert.deepEqual(validateSelectorsJson(j).account, DEFAULT_ACCOUNT);
    const k = clone();
    k.account = { namePaths: ["data.display_name"] };
    assert.deepEqual(validateSelectorsJson(k).account, { ...DEFAULT_ACCOUNT, namePaths: ["data.display_name"] });
  });

  it("同梱の account は、ログイン中のユーザーの情報の 1 か所(note.com の /api/)を指す", () => {
    const v = validateSelectorsJson(bundled);
    assert.equal(v.account.currentUserUrl, "https://note.com/api/v2/current_user");
    assert.deepEqual(v.account, DEFAULT_ACCOUNT);
  });

  it("account.currentUserUrl は note の origin の /api/ の下だけを通す", () => {
    for (const ok of ["https://note.com/api/v2/current_user", "https://editor.note.com/api/v1/me", "/api/v2/current_user"]) {
      const j = clone();
      j.account.currentUserUrl = ok;
      assert.equal(validateSelectorsJson(j).account.currentUserUrl, ok);
    }
    for (const bad of [
      "https://evil.example/api/v2/current_user",
      "https://note.com.evil.example/api/v2/current_user",
      "http://note.com/api/v2/current_user",
      "//evil.example/api/x",
      "/\\evil.example/api/current_user",
      "/\\/evil.example/api/current_user",
      "https://note.com\\@evil.example/api/x",
      "/api/v2/current user",
      "https://note.com/notes/new",
      "/settings/account",
      "javascript:alert(1)",
      "",
      1,
    ]) {
      const j = clone();
      j.account.currentUserUrl = bad;
      assert.throws(() => validateSelectorsJson(j), SelectorsValidationError, String(bad));
    }
  });

  it("account の道筋は \"data.nickname\" の形だけを通す", () => {
    for (const bad of [[], ["data..x"], ["data[0]"], ["a b"], [""], ["x".repeat(3000)], Array.from({ length: 11 }, () => "data.x"), "data.nickname"]) {
      const j = clone();
      j.account.namePaths = bad;
      assert.throws(() => validateSelectorsJson(j), SelectorsValidationError, JSON.stringify(bad).slice(0, 50));
    }
  });

  it("newNoteUrl が note 以外(フィッシング)なら通さない", () => {
    for (const bad of [
      "https://note.com.evil.example/notes/new",
      "https://evil.example/note.com/notes/new",
      "http://note.com/notes/new",
      "javascript:alert(1)",
      "chrome://extensions",
      "",
    ]) {
      const j = clone();
      j.newNoteUrl = bad;
      assert.throws(() => validateSelectorsJson(j), SelectorsValidationError, bad);
    }
  });

  it("editor.note.com は通る", () => {
    const j = clone();
    j.newNoteUrl = "https://editor.note.com/new";
    assert.doesNotThrow(() => validateSelectorsJson(j));
  });

  it("loginUrlPattern が正規表現として不正・長すぎるなら通さない", () => {
    const j = clone();
    j.loginUrlPattern = "(";
    assert.throws(() => validateSelectorsJson(j), SelectorsValidationError);
    j.loginUrlPattern = "a".repeat(201);
    assert.throws(() => validateSelectorsJson(j), SelectorsValidationError);
  });

  it("キーが無い・型が違う・空配列は通さない", () => {
    const cases: [(j: any) => void, string][] = [
      [(j) => delete j.title, "title 無し"],
      [(j) => (j.body = 123), "body が数値"],
      [(j) => (j.thumbnail = "x"), "thumbnail が文字列"],
      [(j) => (j.openPublishSettingsText = []), "空配列"],
      [(j) => (j.publishSettings.publishButtonText = ["ok", 1]), "配列に数値"],
      [(j) => (j.version = "1"), "version が文字列"],
    ];
    for (const [mutate, name] of cases) {
      const j = clone();
      mutate(j);
      assert.throws(() => validateSelectorsJson(j), SelectorsValidationError, name);
    }
  });

  it("オブジェクト以外は通さない", () => {
    for (const bad of [null, undefined, "str", [], 1]) {
      assert.throws(() => validateSelectorsJson(bad), SelectorsValidationError);
    }
  });

  it("余分なキーは落として返す(そのまま通さない)", () => {
    const j = clone();
    j.extra = "x";
    const v = validateSelectorsJson(j) as any;
    assert.equal(v.extra, undefined);
  });
});

describe("isAllowedNoteUrl", () => {
  it("note.com / editor.note.com の https のみ", () => {
    assert.equal(isAllowedNoteUrl("https://note.com/notes/new"), true);
    assert.equal(isAllowedNoteUrl("https://editor.note.com/x"), true);
    assert.equal(isAllowedNoteUrl("https://www.note.com/"), false);
    assert.equal(isAllowedNoteUrl("http://note.com/"), false);
    assert.equal(isAllowedNoteUrl("not a url"), false);
  });
});
