// YouTube のクイズ(#398)の md の読み方と、時刻の欄の形
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { formatQuizTime, parseQuizTime, quizTimeLabel, readYoutubeQuizzes } from "./sns-youtube-quiz.js";

describe("readYoutubeQuizzes(md の youtube_quizzes)", () => {
  it("時刻・問題・回答・正解・説明を読む", () => {
    const md = `---
youtube_quizzes:
  - at: "0:16"
    question: 太陽の光が地球に届くまで、およそどれくらいかかる？
    answers: [約8分, 約8秒]
    correct: 1
  - at: 75
    question: 3 択
    answers: [A, B, C]
    correct: "3"
    explanation: 説明の文
---
本文`;
    assert.deepEqual(parseFrontMatter(md, parseYaml).data.youtubeQuizzes, {
      quizzes: [
        { at: 16, question: "太陽の光が地球に届くまで、およそどれくらいかかる？", answers: ["約8分", "約8秒"], correct: 1 },
        { at: 75, question: "3 択", answers: ["A", "B", "C"], correct: 3, explanation: "説明の文" },
      ],
      skipped: 0,
    });
  });

  it("形の崩れたもの(回答が 1 つ・5 つ・空、正解の番号が外れる、時刻が読めない、問題が無い)は数えて捨てる", () => {
    const ok = { at: 1, question: "q", answers: ["a", "b"], correct: 2 };
    const r = readYoutubeQuizzes([
      ok,
      { ...ok, answers: ["a"] },
      { ...ok, answers: ["a", "b", "c", "d", "e"] },
      { ...ok, answers: ["a", ""] },
      { ...ok, correct: 3 },
      { ...ok, correct: 0 },
      { ...ok, at: "1:75" },
      { ...ok, at: -1 },
      { ...ok, question: " " },
      "文字",
    ]);
    assert.deepEqual(r, { quizzes: [ok], skipped: 9 });
  });

  it("配列でない・空なら undefined", () => {
    assert.equal(readYoutubeQuizzes(undefined), undefined);
    assert.equal(readYoutubeQuizzes([]), undefined);
    assert.equal(readYoutubeQuizzes({ at: 1 }), undefined);
  });
});

describe("時刻", () => {
  it("parseQuizTime: 秒・分:秒・時:分:秒(全角の数字も)", () => {
    assert.equal(parseQuizTime(16), 16);
    assert.equal(parseQuizTime("16"), 16);
    assert.equal(parseQuizTime("0:16"), 16);
    assert.equal(parseQuizTime("１:０５"), 65);
    assert.equal(parseQuizTime("1:00:05"), 3605);
    assert.equal(parseQuizTime("0:60"), undefined);
    assert.equal(parseQuizTime(1.5), undefined);
    assert.equal(parseQuizTime("abc"), undefined);
  });

  it("quizTimeLabel: 知らせに出す形", () => {
    assert.equal(quizTimeLabel(16), "0:16");
    assert.equal(quizTimeLabel(75), "1:15");
    assert.equal(quizTimeLabel(3605), "1:00:05");
  });

  it("formatQuizTime: 欄に出ている時刻の形(秒:フレーム)に合わせる。入らなければ undefined", () => {
    assert.equal(formatQuizTime(16, "00:00"), "16:00");
    assert.equal(formatQuizTime(5, "00:00"), "05:00");
    assert.equal(formatQuizTime(60, "00:00"), undefined);
    assert.equal(formatQuizTime(75, "0:00:00"), "1:15:00");
    assert.equal(formatQuizTime(75, "00:00:00"), "01:15:00");
    assert.equal(formatQuizTime(3605, "0:00:00:00"), "1:00:05:00");
    assert.equal(formatQuizTime(16, ""), undefined);
    assert.equal(formatQuizTime(16, "--:--"), undefined);
  });
});
