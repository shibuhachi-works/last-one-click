// SNS の投稿画面・YouTube Studio の表示言語が、対応している言語(日本語・英語)かの見分け(shared/sns-ui-language.ts。#351)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { snsUiLanguageSupported } from "./sns-ui-language.js";

describe("snsUiLanguageSupported(表示言語が日本語・英語か)", () => {
  for (const lang of ["ja", "ja-JP", "en", "en-US", "en-GB", "EN-us", "ja_JP"]) {
    it(`「${lang}」は通す`, () => assert.equal(snsUiLanguageSupported(lang), true));
  }
  for (const lang of ["es", "es-419", "ko", "zh-Hant", "fr-FR"]) {
    it(`「${lang}」は止める`, () => assert.equal(snsUiLanguageSupported(lang), false));
  }
  it("空文字・空白だけは通す(lang の無い画面)", () => {
    assert.equal(snsUiLanguageSupported(""), true);
    assert.equal(snsUiLanguageSupported("  "), true);
  });
});
