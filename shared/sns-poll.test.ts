// X の投票(x_poll・x_poll_duration)と Threads のアンケート(threads_poll)の、md の値の読み方
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { parsePollDuration, problemOf, snsSettingRequests } from "./sns.js";
import { X_SERVICE } from "./sns-x.js";
import { THREADS_SERVICE } from "./sns-threads.js";

describe("parsePollDuration: 投票の期間", () => {
  it("日・時間・分の書き方(英語・日本語・組み合わせ)を分にする", () => {
    assert.equal(parsePollDuration("1d"), 1440);
    assert.equal(parsePollDuration("2h30m"), 150);
    assert.equal(parsePollDuration("30m"), 30);
    assert.equal(parsePollDuration("1日"), 1440);
    assert.equal(parsePollDuration("3時間"), 180);
    assert.equal(parsePollDuration("１日１２時間"), 2160);
    assert.equal(parsePollDuration("7 days"), 7 * 1440);
    assert.equal(parsePollDuration("5min"), 5);
  });

  it("単位の無い数・知らない書き方・5 分より短い・7 日より長いものは受けない", () => {
    assert.equal(parsePollDuration("1"), undefined);
    assert.equal(parsePollDuration("1週間"), undefined);
    assert.equal(parsePollDuration("4m"), undefined);
    assert.equal(parsePollDuration("7d1m"), undefined);
    assert.equal(parsePollDuration("1d foo"), undefined);
    assert.equal(parsePollDuration(""), undefined);
  });
});

describe("snsSettingRequests: 投票", () => {
  it("X: 選択肢を配列で読み、期間を分にして渡す", () => {
    const [r] = snsSettingRequests(X_SERVICE, { x: "問題", x_poll: '["龍", "羊", "馬", "蛇"]', x_poll_duration: "1d" });
    assert.equal(r!.request.kind, "poll");
    if (r!.request.kind !== "poll") return;
    assert.deepEqual(r!.request.choices, ["龍", "羊", "馬", "蛇"]);
    assert.equal(r!.request.duration?.minutes, 1440);
  });

  it("X: 期間を書かなければ、期間は変えない(X の初期値のまま)", () => {
    const [r] = snsSettingRequests(X_SERVICE, { x_poll: "はい, いいえ" });
    assert.equal(r!.request.kind, "poll");
    if (r!.request.kind !== "poll") return;
    assert.deepEqual(r!.request.choices, ["はい", "いいえ"]);
    assert.equal(r!.request.duration, undefined);
  });

  it("X: 期間だけ書いても、投票は入れない(x_poll と一緒に書く)", () => {
    assert.deepEqual(snsSettingRequests(X_SERVICE, { x: "問題", x_poll_duration: "1d" }), []);
  });

  it("選択肢が 1 個・5 個、26 文字以上、期間の書き方が違うときは badPoll(ページでは何もしない)", () => {
    const kinds = (texts: Parameters<typeof snsSettingRequests>[1]) => snsSettingRequests(X_SERVICE, texts).map((r) => r.request.kind);
    assert.deepEqual(kinds({ x_poll: "[a]" }), ["badPoll"]);
    assert.deepEqual(kinds({ x_poll: "[a, b, c, d, e]" }), ["badPoll"]);
    assert.deepEqual(kinds({ x_poll: `[${"あ".repeat(26)}, b]` }), ["badPoll"]);
    assert.deepEqual(kinds({ x_poll: `[${"あ".repeat(25)}, b]` }), ["poll"]);
    assert.deepEqual(kinds({ x_poll: "[a, b]", x_poll_duration: "8d" }), ["badPoll"]);
  });

  it("md の配列の選択肢は、中に「、」「,」があっても 1 つの選択肢のまま(front matter から読む)", () => {
    const md = '---\ntitle: t\nx_poll: ["赤、青", "その他, 未定"]\nthreads_poll: ["A、B", "C", "D", "E"]\n---\n本文\n';
    const sns = parseFrontMatter(md, parseYaml).data.sns ?? {};
    const [x] = snsSettingRequests(X_SERVICE, sns);
    assert.equal(x!.request.kind, "poll");
    if (x!.request.kind === "poll") assert.deepEqual(x!.request.choices, ["赤、青", "その他, 未定"]);
    const [th] = snsSettingRequests(THREADS_SERVICE, sns);
    assert.equal(th!.request.kind, "poll");
    if (th!.request.kind === "poll") assert.deepEqual(th!.request.choices, ["A、B", "C", "D", "E"]);
  });

  it("Threads: 選択肢を読む(期間は持たない)", () => {
    const [r] = snsSettingRequests(THREADS_SERVICE, { threads: "問題", threads_poll: "[A, B, C]" });
    assert.equal(r!.request.kind, "poll");
    if (r!.request.kind !== "poll") return;
    assert.deepEqual(r!.request.choices, ["A", "B", "C"]);
    assert.equal(r!.request.duration, undefined);
  });

  it("書き方が合わないときと、ボタンが押せないときの知らせ", () => {
    assert.match(problemOf({ label: "投票" }, "badPoll"), /2〜4 個/);
    assert.match(problemOf({ label: "投票" }, "pollDisabled"), /動画/);
  });
});
