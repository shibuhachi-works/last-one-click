import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { composeUrl, extractMarkdown, postLength, readMobilePosts } from "./mobile-post.js";

const MD = `---
title: 見本
x: "料理 3 品 #料理"
threads: |
  1 行目
  2 行目
x_poll: [はい, "いいえ、まだ"]
instagram: "作り置き"
---`;

describe("スマホの試作ページ: md から SNS ごとの文を取り出す", () => {
  it("書いてある SNS だけを、決まった順に出す。投票の選択肢も分けて出す", () => {
    assert.deepEqual(readMobilePosts(MD, parse), [
      { key: "x", name: "X", text: "料理 3 品 #料理", poll: ["はい", "いいえ、まだ"] },
      { key: "threads", name: "Threads", text: "1 行目\n2 行目" },
      { key: "instagram", name: "Instagram", text: "作り置き" },
    ]);
  });

  it("AI の答えをそのまま貼っても読む(前後の文・``` の囲み・改行の違い・区切りの後ろの空白)", () => {
    const expected = readMobilePosts(MD, parse);
    const answers = [
      `はい、作りました。\n\n\`\`\`markdown\n${MD}\n\`\`\`\n\n直したい所があれば教えてください。`,
      `\n\n${MD.replace(/\n/g, "\r\n")}\n`,
      MD.replace(/^---$/gm, "---  "),
      `はい、作りました。\n\n---\n\n${MD}\n\n直したい所があれば教えてください。`,
    ];
    for (const a of answers) assert.deepEqual(readMobilePosts(a, parse), expected);
  });

  it("SNS の文が無ければ空。YAML の書き方が違えばエラー", () => {
    assert.deepEqual(readMobilePosts("ただの文", parse), []);
    assert.equal(extractMarkdown("  ただの文 "), "ただの文");
    assert.throws(() => readMobilePosts('---\nx: "閉じていない\n---\n', parse));
  });

  it("投稿画面の URL は、改行・#・& を壊さずに文を渡す", () => {
    const text = "1 行目\n#料理 & 100%";
    for (const key of ["x", "threads"] as const) assert.equal(new URL(composeUrl(key, text)!).searchParams.get("text"), text);
    assert.equal(composeUrl("instagram", text), null);
  });

  it("文字数: X は全角を 2 と数え、Threads は文字の数", () => {
    assert.deepEqual(postLength("x", "あa"), { count: 3, max: 280 });
    assert.deepEqual(postLength("threads", "あa😀"), { count: 3, max: 500 });
    assert.equal(postLength("tiktok", "あ"), null);
  });
});
