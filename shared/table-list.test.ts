// 表を箇条書きに書き換える(shared/table-list.ts。#227)を確かめる。
// 拡張の本文の変換と同じ設定(gfm・breaks・SAFE_RENDERER・日本語の強調)に、表の書き換えを足して変換する
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marked } from "marked";
import { CJK_EMPHASIS_EXTENSIONS } from "./cjk-emphasis.js";
import { SAFE_RENDERER } from "./markdown-safe.js";
import { makeImageRenderer, makeMarkerTag, type BodyImageRef } from "./body-images.js";
import { countTables, tableAsListNote, tableAsListRenderer, tableRowHtml } from "./table-list.js";

const withList = new Marked({ gfm: true, breaks: true, renderer: { ...SAFE_RENDERER, table: tableAsListRenderer } as never, extensions: CJK_EMPHASIS_EXTENSIONS as never });
const plain = new Marked({ gfm: true, breaks: true, renderer: SAFE_RENDERER as never, extensions: CJK_EMPHASIS_EXTENSIONS as never });
const html = (md: string) => withList.parse(md) as string;
const count = (md: string) => countTables(withList.lexer(md) as unknown[]);

const PLAN = "| プラン | 料金 | 容量 |\n|---|---|---|\n| ベーシック | 無料 | 5GB |\n| プロ | 500円 | 100GB |\n";

describe("表を箇条書きにする(#227)", () => {
  it("見出しの行のある表: 1 行 1 つの箇条書き。1 列目が太字、残りは「見出し: 値」を / でつなぐ", () => {
    assert.equal(
      html(PLAN),
      "<ul>\n<li><strong>ベーシック</strong>: 料金: 無料 / 容量: 5GB</li>\n<li><strong>プロ</strong>: 料金: 500円 / 容量: 100GB</li>\n</ul>\n",
    );
    assert.doesNotMatch(html(PLAN), /<table/);
    assert.equal(count(PLAN), 1);
  });

  it("コードのかたまりの中の表の形の行は書き換えない(数えない)", () => {
    const md = "```\n| a | b |\n|---|---|\n| 1 | 2 |\n```\n";
    assert.equal(html(md), plain.parse(md));
    assert.match(html(md), /<pre><code>\| a \| b \|/);
    assert.equal(count(md), 0);
  });

  it("表が 2 つあれば 2 つとも書き換え、数は 2(引用・箇条書きの中の表も数える)", () => {
    const md = `${PLAN}\n本文\n\n| 名前 | 値 |\n|---|---|\n| x | 1 |\n`;
    assert.equal((html(md).match(/<ul>/g) ?? []).length, 2);
    assert.equal(count(md), 2);
    assert.equal(tableAsListNote(count(md)), "表を箇条書きにしました(2 つ)");
    assert.equal(count(`> ${PLAN.trim().split("\n").join("\n> ")}\n`), 1);
  });

  it("見出しの行が空のとき: 見出しを付けず、値だけを / でつなぐ", () => {
    const md = "| | | |\n|---|---|---|\n| りんご | 赤 | 100円 |\n";
    assert.equal(html(md), "<ul>\n<li><strong>りんご</strong>: 赤 / 100円</li>\n</ul>\n");
  });

  it("列が 1 つだけのとき: 見出しを太字の段落にし、その下に値を箇条書きにする(見出しが空なら箇条書きだけ)", () => {
    assert.equal(html("| 持ち物 |\n|---|\n| 傘 |\n| 水筒 |\n"), "<p><strong>持ち物</strong></p>\n<ul>\n<li>傘</li>\n<li>水筒</li>\n</ul>\n");
    assert.equal(html("| |\n|---|\n| 傘 |\n"), "<ul>\n<li>傘</li>\n</ul>\n");
  });

  it("空のセル: 値が空の列は出さず、1 列目が空なら太字を出さない。全部空の行は出さない", () => {
    assert.equal(tableRowHtml(["a", "b", "c"], ["x", "", "3"]), "<strong>x</strong>: c: 3");
    assert.equal(tableRowHtml(["a", "b", "c"], ["", "2", "3"]), "b: 2 / c: 3");
    assert.equal(tableRowHtml(["a", "b"], ["x", ""]), "<strong>x</strong>");
    assert.equal(tableRowHtml(["a", "b"], ["", ""]), null);
    assert.equal(html("| a | b |\n|---|---|\n|  |  |\n| x | 1 |\n"), "<ul>\n<li><strong>x</strong>: b: 1</li>\n</ul>\n");
  });

  it("セルの中の太字・リンク・コードは壊れない(危ないリンクは、ほかの本文と同じく落とす)", () => {
    const md = "| 名前 | 説明 |\n|---|---|\n| **太字** | [リンク](https://example.com) と `code` |\n| x | [悪い](javascript:alert(1)) |\n";
    assert.equal(
      html(md),
      '<ul>\n<li><strong>太字</strong>: 説明: <a href="https://example.com">リンク</a> と <code>code</code></li>\n<li><strong>x</strong>: 説明: 悪い</li>\n</ul>\n',
    );
    // セルの中の生の HTML は、ほかの本文と同じく文字のまま
    assert.match(html("| a | b |\n|---|---|\n| <b>x</b> | 1 |\n"), /&lt;b&gt;x&lt;\/b&gt;/);
  });

  it("表の無い記事は、書き換えないときと同じ中身になる", () => {
    const md = "## 見出し\n\n本文 *斜体* と **太字**。\n\n- 箇条書き\n\n| これは表ではない\n";
    assert.equal(html(md), plain.parse(md));
    assert.equal(count(md), 0);
  });

  it("見出しのセルの手元の画像は、使う行ごとに目印と入れる画像を作る(値の無い列・1 列目の見出しでは作らない)", () => {
    const md = "| 名前 | ![図](fig.png) | 容量 |\n|---|---|---|\n| a | 1 | 5GB |\n| b | 2 | |\n| c | | 1GB |\n";
    const refs: BodyImageRef[] = [];
    const m = new Marked({
      gfm: true,
      breaks: true,
      renderer: { ...SAFE_RENDERER, image: makeImageRenderer(refs, SAFE_RENDERER.image, makeMarkerTag(md)), table: tableAsListRenderer } as never,
    });
    const out = m.parse(md) as string;
    assert.equal(refs.length, 2);
    assert.notEqual(refs[0].marker, refs[1].marker);
    for (const r of refs) assert.equal(out.split(r.marker).length - 1, 1);
    assert.match(out, /<li><strong>c<\/strong>: 容量: 1GB<\/li>/);
  });
});
