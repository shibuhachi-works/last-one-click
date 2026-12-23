// ストアの概要と詳細な説明で、SNS の名前を並べた書き方は「キーワードの詰め込み」(Yellow Argon)として v0.2.1 で差し戻された(#365)。同じ並べ方に PR の CI で気づけるように確かめる(#367)。
// 「単一の目的」「権限の理由」は審査の担当が読む欄で、名前を書く必要があるので、ここでは見ない。listing.md のコードブロックの外の注意書きも数えない
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseListing, parseListingOther } from "../tools/lib/store-listing.js";

/** 数える SNS の名前。大文字・小文字は区別する(md の例の `x:`・`youtube_title:` のような項目名は数えない) */
const SNS_NAMES = ["X", "Threads", "YouTube", "Instagram", "TikTok"];
/** 詳細な説明で、1 行に並べてよい名前の数(これ以上で落とす) */
const MAX_NAMES_PER_LINE = 2;
/** 詳細な説明で、1 つの名前が出てよい回数 */
const MAX_COUNT_PER_NAME = 2;
/** 詳細な説明で、「ハッシュタグ」(英語は hashtag)が出てよい回数 */
const MAX_HASHTAG = 3;

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** 名前が英字に挟まれていないときだけ数える(「X」が英単語の一部のときは数えない) */
const nameRe = (name: string) => new RegExp(`(?<![A-Za-z])${name}(?![A-Za-z])`, "g");
const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** 概要: SNS の名前を 1 つも含まない */
function summaryProblems(field: string, text: string): string[] {
  return SNS_NAMES.filter((n) => count(text, nameRe(n)) > 0).map((n) => `${field}: SNS の名前「${n}」が入っている`);
}

/** 詳細な説明: 1 行に名前が 3 つ以上並ばない・名前ごとに 2 回まで・ハッシュタグは 3 回まで */
function descriptionProblems(field: string, text: string, hashtag: RegExp): string[] {
  const out: string[] = [];
  text.split("\n").forEach((line, i) => {
    const names = SNS_NAMES.filter((n) => count(line, nameRe(n)) > 0);
    if (names.length > MAX_NAMES_PER_LINE) out.push(`${field}: ${i + 1} 行目に SNS の名前が ${names.length} つ並んでいる(${names.join("・")})`);
  });
  for (const n of SNS_NAMES) {
    const c = count(text, nameRe(n));
    if (c > MAX_COUNT_PER_NAME) out.push(`${field}: SNS の名前「${n}」が ${c} 回出てくる(${MAX_COUNT_PER_NAME} 回まで)`);
  }
  const h = count(text, hashtag);
  if (h > MAX_HASHTAG) out.push(`${field}: 「ハッシュタグ」が ${h} 回出てくる(${MAX_HASHTAG} 回まで)`);
  return out;
}

const JA_HASHTAG = /ハッシュタグ/g;
const EN_HASHTAG = /hashtag/gi;
const KO_HASHTAG = /해시태그/g;

const description = (items: { label: string; value: unknown }[]) => {
  const v = items.find((i) => i.label === "説明")?.value;
  assert.equal(typeof v, "string", "listing.md から「詳細な説明」を取り出せない");
  return v as string;
};

describe("ストアの概要と詳細な説明で、SNS の名前を並べない(キーワードの詰め込みを防ぐ)", () => {
  it("概要(_locales の extDescription。ja・en・ko)に SNS の名前が無い", () => {
    for (const lang of ["ja", "en", "ko"]) {
      const messages = JSON.parse(read(`../extension/_locales/${lang}/messages.json`));
      const text = messages.extDescription?.message;
      assert.equal(typeof text, "string", `${lang} の extDescription がありません`);
      assert.deepEqual(summaryProblems(`概要(${lang})`, text), []);
    }
  });

  it("manifest の description は _locales の extDescription を指している(概要の検査が _locales を見ていることの前提)", () => {
    const manifest = JSON.parse(read("../extension/manifest.json"));
    assert.equal(manifest.description, "__MSG_extDescription__");
  });

  it("詳細な説明(ja)で、名前を並べず、繰り返しすぎない", () => {
    const text = description(parseListing(read("../extension/store/listing.md")).pages.listing);
    assert.deepEqual(descriptionProblems("詳細な説明(ja)", text, JA_HASHTAG), []);
  });

  it("詳細な説明(en)で、名前を並べず、繰り返しすぎない", () => {
    const text = description(parseListingOther(read("../extension/store/en/listing.md"), "en").pages.listing);
    assert.deepEqual(descriptionProblems("詳細な説明(en)", text, EN_HASHTAG), []);
  });

  it("詳細な説明(ko)で、名前を並べず、繰り返しすぎない", () => {
    const text = /## 詳細な説明[\s\S]*?```\n([\s\S]*?)\n```/.exec(read("../extension/store/ko/listing.md"))?.[1] ?? "";
    assert.ok(text.length > 0, "ko/listing.md から「詳細な説明」を取り出せない");
    assert.deepEqual(descriptionProblems("詳細な説明(ko)", text, KO_HASHTAG), []);
  });

  // v0.2.1 で差し戻された文(#365 で直す前)の、名前を並べた 4 か所。決まりが本当に差し戻しを止められるかを確かめる。
  // CI は浅い clone のことがあるので、git の履歴からは読まずに写しておく
  const REJECTED_SUMMARY = "Markdown を選ぶだけで、note の記事と、X・Threads・YouTube・Instagram・TikTok の投稿の下書きを組み立てます。";
  const REJECTED_DESCRIPTION_LINES = [
    "note の「下書き」と、X・Threads・YouTube・Instagram・TikTok の投稿の下書き",
    "いちばん上の「入れる先」(note・X・Threads・YouTube・Instagram・TikTok)",
    "■ SNS の投稿画面(X・Threads・YouTube・Instagram・TikTok)",
  ];

  it("v0.2.1 で差し戻された概要は落ちる", () => {
    assert.equal(summaryProblems("概要", REJECTED_SUMMARY).length, SNS_NAMES.length);
  });

  it("v0.2.1 で差し戻された詳細な説明の、名前を並べた行は 1 行ずつ落ちる", () => {
    for (const line of REJECTED_DESCRIPTION_LINES) {
      const problems = descriptionProblems("詳細な説明", line, JA_HASHTAG);
      assert.equal(problems.length, 1, line);
      assert.match(problems[0], /1 行目に SNS の名前が 5 つ並んでいる/);
    }
  });

  it("回数の上限を超えると、名前と回数を出して落ちる", () => {
    const text = ["X では投稿の欄に入れます。", "X のポストにも。", "X にも入れます。", "ハッシュタグ、ハッシュタグ、ハッシュタグ、ハッシュタグ"].join("\n");
    assert.deepEqual(descriptionProblems("詳細な説明", text, JA_HASHTAG), [
      "詳細な説明: SNS の名前「X」が 3 回出てくる(2 回まで)",
      "詳細な説明: 「ハッシュタグ」が 4 回出てくる(3 回まで)",
    ]);
  });

  it("「X」は英字に挟まれていないときだけ数え、項目名の小文字は数えない", () => {
    assert.deepEqual(summaryProblems("概要", "Xcode や Box、x: と youtube_title: は数えない"), []);
    assert.deepEqual(summaryProblems("概要", "X の投稿"), ["概要: SNS の名前「X」が入っている"]);
  });
});
