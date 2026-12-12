// ポップアップの表示言語の選び方と、言葉の表(_locales)の差し込みを確かめる
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMessage, lookupMessage, pickUiLang, type Messages } from "./i18n.js";

describe("pickUiLang", () => {
  it("ブラウザが日本語なら日本語", () => {
    assert.equal(pickUiLang("ja"), "ja");
    assert.equal(pickUiLang("ja-JP"), "ja");
    assert.equal(pickUiLang("ja_JP"), "ja");
    assert.equal(pickUiLang("JA"), "ja");
  });
  it("日本語以外の言語なら英語", () => {
    for (const l of ["en", "en-US", "en-GB", "fr", "zh-CN", "ko", "pt-BR"]) assert.equal(pickUiLang(l), "en", l);
  });
  it("言語が分からないときは、今までどおり日本語", () => {
    assert.equal(pickUiLang(undefined), "ja");
    assert.equal(pickUiLang(""), "ja");
  });
});

describe("formatMessage", () => {
  it("$NAME$ を placeholders の $1 などで差し込む(大文字小文字は問わない)", () => {
    const e = { message: "$SERVICE$ に入れる($n$ 件)", placeholders: { service: { content: "$1" }, n: { content: "$2" } } };
    assert.equal(formatMessage(e, ["X", 3]), "X に入れる(3 件)");
  });
  it("$$ は $ 1 字にする", () => {
    assert.equal(formatMessage({ message: "US$$ $PRICE$", placeholders: { price: { content: "$1" } } }, ["5"]), "US$ 5");
  });
  it("差し込む値が無ければ空にする", () => {
    assert.equal(formatMessage({ message: "[$A$]", placeholders: { a: { content: "$1" } } }), "[]");
  });
});

describe("lookupMessage", () => {
  const bundles: Record<"ja" | "en", Messages> = {
    ja: { hello: { message: "こんにちは" }, only_ja: { message: "日本語だけ" } },
    en: { hello: { message: "Hello" } },
  };
  it("選んだ言語の言葉を返す", () => {
    assert.equal(lookupMessage(bundles, "en", "hello"), "Hello");
    assert.equal(lookupMessage(bundles, "ja", "hello"), "こんにちは");
  });
  it("その言語に無ければもう一方の言語、どちらにも無ければキーを返す", () => {
    assert.equal(lookupMessage(bundles, "en", "only_ja"), "日本語だけ");
    assert.equal(lookupMessage(bundles, "en", "missing"), "missing");
  });
});
