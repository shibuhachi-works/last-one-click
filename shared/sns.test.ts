// ショート動画の投稿(#258)の、ページを使わない部分を確かめる
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { X_MAX_WEIGHT, isXUrl, snsFillMessage, xWeight } from "./sns.js";

describe("ショート動画の投稿: X(#258)", () => {
  it("isXUrl: x.com・twitter.com の https だけ", () => {
    for (const u of ["https://x.com/home", "https://x.com/compose/post", "https://twitter.com/home", "https://www.x.com/home"]) assert.equal(isXUrl(u), true, u);
    for (const u of ["http://x.com/home", "https://xx.com/", "https://x.com.example.com/", "https://note.com/", "chrome-extension://abc/popup.html", "", undefined]) {
      assert.equal(isXUrl(u), false, String(u));
    }
  });

  it("front matter の x: を読む(複数行も)。無ければ undefined。note の項目には影響しない", () => {
    const md = "---\ntitle: 動画\nx: |\n  1 行目\n  #ハッシュタグ\n---\n\n本文\n";
    const { data } = parseFrontMatter(md, parseYaml);
    assert.equal(data.xCaption, "1 行目\n#ハッシュタグ");
    assert.equal(data.title, "動画");
    assert.equal(parseFrontMatter("---\ntitle: a\n---\n", parseYaml).data.xCaption, undefined);
    assert.equal(parseFrontMatter("---\nx: '  '\n---\n", parseYaml).data.xCaption, undefined);
  });

  it("xWeight: 全角は 2、半角は 1、URL は 23", () => {
    assert.equal(xWeight("abc"), 3);
    assert.equal(xWeight("あいう"), 6);
    assert.equal(xWeight("見て https://example.com/very/long/path?x=1"), 2 * 2 + 1 + 23);
    assert.equal(xWeight("あ".repeat(140)), X_MAX_WEIGHT);
  });

  it("snsFillMessage: 入れたときも、止めたときも、「ポストする」は自分で押すことが分かる文にする", () => {
    assert.match(snsFillMessage("filled").text, /自分で「ポストする」を押してください/);
    assert.equal(snsFillMessage("filled").error, false);
    for (const r of ["notFound", "many", "notEmpty", "failed", undefined] as const) assert.equal(snsFillMessage(r).error, true, String(r));
    assert.match(snsFillMessage("notEmpty").text, /消さずに止めました/);
  });
});
