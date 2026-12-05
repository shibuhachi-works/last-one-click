// 記事の点検(shared/article-check.ts。#225)を確かめる。問題の無い md では ⚠ が 0 件、
// 項目ごとに問題のある md では、その項目だけが ⚠ になることを見る
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marked } from "marked";
import { checkArticle, checkLine, CHARS_PER_MINUTE, type CheckToken } from "./article-check.js";
import { CJK_EMPHASIS_EXTENSIONS } from "./cjk-emphasis.js";
import { MAX_BODY_IMAGES } from "./body-images.js";

// 拡張の本文の変換と同じ設定(gfm・日本語の強調)で読む
const marked = new Marked({ gfm: true, breaks: true, extensions: CJK_EMPHASIS_EXTENSIONS as never });
const lex = (s: string) => marked.lexer(s) as unknown as CheckToken[];

const OK = `## はじめに

本文の段落です。**「太字」**と~~取り消し~~と[リンク](https://example.com)。

### 小見出し

- 箇条書き
1. 番号

> 引用

\`\`\`
| 表に見えるコード |
\`\`\`

![図1](fig1.png)

<!-- 自分用のメモ -->

<!-- ここから有料 -->

## おわりに

おしまい。
`;

describe("記事の点検(#225)", () => {
  it("問題の無い md: ⚠ は 0 件。字数・読了時間・見出し・画像を数える", () => {
    const c = checkArticle(OK, lex, () => true);
    assert.deepEqual(c.problems, []);
    assert.equal(c.headings, 3);
    assert.equal(c.images, 1);
    assert.ok(c.chars > 20 && c.chars < 100, String(c.chars));
    assert.equal(c.minutes, 1);
    assert.equal(checkLine(c), `✓ 点検: ${c.chars} 字・約 1 分・見出し 3・画像 1`);
  });

  it("字数は空白・改行を除いて数え、画像の説明は数えない。読了時間は 500 字で 1 分", () => {
    assert.equal(checkArticle("## 見出し\n\nあいう えお\n\n![長い説明の文](a.png)\n", lex).chars, "見出しあいうえお".length);
    const long = `## 見出し\n\n${"あ".repeat(CHARS_PER_MINUTE * 3 + 1)}\n`;
    const c = checkArticle(long, lex);
    assert.equal(c.minutes, 4);
    assert.match(checkLine(c), /^✓ 点検: 1,50\d 字・約 4 分・見出し 1・画像 0$/);
  });

  // 項目ごとに、問題のある md ではその項目だけが ⚠ になる
  const cases: Array<[string, string, RegExp]> = [
    ["見出しが無い", "本文だけ。\n", /見出し\(## と ###\)が 1 つもありません/],
    ["大見出しの前に小見出し", "### 小\n\n本文\n\n## 大\n", /最初の大見出し\(##\)より前に、小見出し\(###\)があります/],
    ["表", "## 見出し\n\n| a | b |\n|---|---|\n| 1 | 2 |\n", /表が 1 個あります/],
    ["斜体", "## 見出し\n\n*斜体* と _斜体_\n", /斜体\(\*文字\*\)が 2 か所あります/],
    ["HTML", "## 見出し\n\n<div>枠</div>\n\n文の中の <b>太</b>\n", /HTML の書き方が 3 か所あります/],
    ["脚注", "## 見出し\n\n本文[^1]\n\n[^1]: 注\n", /脚注\(\[\^1\]\)が 2 か所あります/],
    ["チェックボックス", "## 見出し\n\n- [ ] まだ\n- [x] 済み\n", /チェックボックス\(- \[ \]\)が 2 個あります/],
  ];
  for (const [name, md, want] of cases) {
    it(`${name}: その項目だけが ⚠ になる`, () => {
      const c = checkArticle(md, lex, () => true);
      assert.equal(c.problems.length, 1, c.problems.join(" / "));
      assert.match(c.problems[0], want);
      assert.match(checkLine(c), /^⚠ 点検: 気をつけること 1 件\(/);
    });
  }

  it(`本文の画像(手元のファイル)が ${MAX_BODY_IMAGES} 枚を超えたら ⚠。URL の画像は上限に数えない`, () => {
    const imgs = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => `![](${f(i)})`).join("\n\n");
    assert.deepEqual(checkArticle(`## 見出し\n\n${imgs(MAX_BODY_IMAGES, (i) => `a${i}.png`)}\n`, lex, () => true).problems, []);
    const over = checkArticle(`## 見出し\n\n${imgs(MAX_BODY_IMAGES + 1, (i) => `a${i}.png`)}\n`, lex, () => true);
    assert.deepEqual(over.problems, [`手元の画像が ${MAX_BODY_IMAGES + 1} 枚あります。本文に入るのは ${MAX_BODY_IMAGES} 枚までです`]);
    assert.deepEqual(checkArticle(`## 見出し\n\n${imgs(MAX_BODY_IMAGES + 1, (i) => `https://example.com/${i}.png`)}\n`, lex, () => true).problems, []);
  });

  it("md に書いたのに受け取っていない画像を ⚠ に出す(同じ画像は 1 回)。分からないとき(hasImage なし)は出さない", () => {
    const md = "## 見出し\n\n![](fig1.png)\n\n![](img/fig2.png)\n\n![](fig1.png)\n\n![](https://example.com/x.png)\n";
    const c = checkArticle(md, lex, (src) => src === "fig1.png");
    assert.deepEqual(c.problems, ["md に書いたのに受け取っていない画像が 1 枚あります: img/fig2.png"]);
    assert.equal(c.images, 4);
    assert.deepEqual(checkArticle(md, lex).problems, []);
  });

  it("コードの中の表・斜体・HTML・脚注は数えない(文字のまま入るので)", () => {
    const md = "## 見出し\n\n```\n| a | b |\n|---|---|\n*x* <b> [^1]\n```\n\n`*y* <i>`\n";
    assert.deepEqual(checkArticle(md, lex, () => true).problems, []);
  });

  it("表を箇条書きにするとき(#227)は、表を気をつけることに数えない。切ったときは今までどおり数える", () => {
    const md = "## 見出し\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> | c |\n> |---|\n> | 3 |\n";
    const on = checkArticle(md, lex, () => true, { tablesAsList: true });
    assert.deepEqual(on.problems, []);
    assert.equal(on.tables, 2);
    const off = checkArticle(md, lex, () => true, { tablesAsList: false });
    assert.deepEqual(off.problems, ["表が 2 個あります(note に入りません。箇条書きにしてください)"]);
    assert.deepEqual(checkArticle(md, lex, () => true).problems, off.problems);
  });

  it("問題が 2 つ以上なら、件数を出す", () => {
    const c = checkArticle("本文 *斜体*\n\n| a |\n|---|\n| 1 |\n", lex, () => true);
    assert.equal(c.problems.length, 3);
    assert.match(checkLine(c), /^⚠ 点検: 気をつけること 3 件\(\d+ 字・約 1 分・見出し 0・画像 0\)$/);
  });
});
