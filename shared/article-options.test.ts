import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { articleOptionsLabel } from "./article-options.js";

describe("articleOptionsLabel", () => {
  it("オンのものを並べる", () => {
    assert.equal(articleOptionsLabel({ toc: true, embed: true }), "(目次・埋め込み)");
    assert.equal(articleOptionsLabel({ toc: false, embed: true }), "(埋め込み)");
    assert.equal(articleOptionsLabel({ toc: true, embed: true, images: true }), "(目次・埋め込み・画像)");
    assert.equal(articleOptionsLabel({ toc: false, embed: false, images: true, skipReview: true }), "(画像・公開設定まで進む)");
  });
  it("目次と公開設定まで進むだけでも並べる", () => {
    assert.equal(articleOptionsLabel({ toc: true, skipReview: true }), "(目次・公開設定まで進む)");
  });
  it("表を箇条書きにする(#227)も並べる", () => {
    assert.equal(articleOptionsLabel({ toc: true, tablesAsList: true }), "(目次・表を箇条書き)");
    assert.equal(articleOptionsLabel({ toc: false, tablesAsList: true, skipReview: true }), "(表を箇条書き・公開設定まで進む)");
  });
  it("言葉を渡すと、その言葉で並べる(英語の表示)", () => {
    const en = { toc: "contents", tablesAsList: "tables as lists", embed: "embeds", images: "images", skipReview: "go on to publish settings", none: "none", sep: ", " };
    assert.equal(articleOptionsLabel({ toc: true, tablesAsList: true }, en), "(contents, tables as lists)");
    assert.equal(articleOptionsLabel({ toc: false }, en), "(none)");
  });
  it("全部オフなら「なし」", () => {
    assert.equal(articleOptionsLabel({ toc: false, embed: false }), "(なし)");
  });
});
