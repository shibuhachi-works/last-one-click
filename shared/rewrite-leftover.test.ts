import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LEFTOVER_MIN_LINE, leftoverLines, leftoverMessage, normalizeText } from "./rewrite-leftover.js";

const OLD = ["この記事で分かること", "AI と一緒に Markdown で書いた記事を、note に貼り直さずに下書きを作る方法です。", "これまで: マークダウンで書いた記事を、note に貼り直す手間", "1 本なら我慢できます。でも毎週続けると、書くことより貼り直すことに時間を取られるようになりました。"].join("\n");
const NEW = ["結論: ツールは無料で使え、有料部分では毎週使っている型と手順が手に入る", "公開ボタンだけは押さない作りにした", "この記事は、Last One Click で下書きしました。"].join("\n");

describe("leftoverLines(書き換えのあとに前の本文が残っていないか)", () => {
  it("新しい本文の下に前の本文が全部残っていたら、前の本文の行を返す(#296)", () => {
    const got = leftoverLines(OLD, NEW, `${NEW}\n${OLD}`);
    assert.ok(got.length >= 3);
    assert.ok(got.includes(normalizeText("これまで: マークダウンで書いた記事を、note に貼り直す手間")));
  });
  it("前の本文が消えていれば、何も返さない", () => {
    assert.deepEqual(leftoverLines(OLD, NEW, NEW), []);
  });
  it("新しい本文にも同じ行があるときは、残っていても数えない", () => {
    const shared = "AI と一緒に Markdown で書いた記事を、note に貼り直さずに下書きを作る方法です。";
    assert.deepEqual(leftoverLines(OLD, `${NEW}\n${shared}`, `${NEW}\n${shared}`), []);
  });
  it("短い行(見出しなど)は比べない", () => {
    assert.ok("この記事で分かること".length < LEFTOVER_MIN_LINE);
    assert.deepEqual(leftoverLines("この記事で分かること", NEW, `${NEW}\nこの記事で分かること`), []);
  });
  it("空白や改行の違いは同じとみなす", () => {
    const old = "1 本なら我慢できます。でも毎週続けると、書くことより貼り直すことに時間を取られるようになりました。";
    const current = `${NEW}\n1 本なら我慢できます。でも毎週続けると、\n書くことより貼り直すことに時間を取られるようになりました。`;
    assert.equal(leftoverLines(old, NEW, current).length, 1);
  });
  it("前の本文が空なら、何も返さない", () => {
    assert.deepEqual(leftoverLines("", NEW, NEW), []);
  });
});

describe("leftoverMessage", () => {
  it("見つけた行の先頭と数を出す", () => {
    const m = leftoverMessage(["これまで: マークダウンで書いた記事を、note に貼り直す手間", "1 本なら我慢できます。"]);
    assert.match(m, /前の本文が残っています/);
    assert.match(m, /2 行/);
    assert.match(m, /保存せずに閉じて/);
  });
});
