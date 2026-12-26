// Bluesky の投稿(#474)の、ページを使わない部分
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertClickAllowed, ForbiddenClickError } from "./forbidden-click.js";
import { matchesService, snsFillMessage, snsRequests } from "./sns.js";
import { BLUESKY_MAX_WEIGHT, BLUESKY_SERVICE, blueskyWeight } from "./sns-bluesky.js";
import { snsServiceForUrl } from "./sns-services.js";

describe("Bluesky(#474)", () => {
  it("bsky.app の https だけ", () => {
    for (const u of ["https://bsky.app/", "https://bsky.app/profile/example.bsky.social", "https://bsky.app/intent/compose"]) {
      assert.equal(snsServiceForUrl(u)?.id, "bluesky", u);
    }
    for (const u of ["http://bsky.app/", "https://bsky.app.example.com/", "https://notbsky.app/", "https://bsky.social/", undefined]) {
      assert.equal(matchesService(BLUESKY_SERVICE, u), false, String(u));
    }
  });

  it("snsRequests: md の bluesky: の文だけを、dialog の中の欄に入れる。文字のある欄は入れ替えない", () => {
    assert.deepEqual(snsRequests(BLUESKY_SERVICE, { x: "X の文" }), []);
    const reqs = snsRequests(BLUESKY_SERVICE, { x: "X の文", bluesky: "Bluesky の文\n#タグ" }).map((r) => r.request);
    assert.deepEqual(reqs, [{ selectors: BLUESKY_SERVICE.fields[0]!.selectors, text: "Bluesky の文\n#タグ", replace: false }]);
    for (const s of BLUESKY_SERVICE.fields[0]!.selectors) assert.match(s, /^div\[role="dialog"\] /, "投稿の画面の外の欄に当たらない");
  });

  it("blueskyWeight: 全角も半角も絵文字も 1。URL は投稿に出る短い形で数える", () => {
    assert.equal(BLUESKY_MAX_WEIGHT, 300);
    assert.equal(blueskyWeight("abcあいう"), 6);
    assert.equal(blueskyWeight("👨‍👩‍👧‍👦🇯🇵か\u3099"), 3);
    assert.equal(blueskyWeight("あ".repeat(300)), BLUESKY_MAX_WEIGHT);
    assert.equal(blueskyWeight("見て https://example.com/"), "見て example.com".length);
    assert.equal(blueskyWeight("https://example.com/very/long/path?x=1 です"), "example.com/very/long/pa... です".length);
    // 「|」で書いた複数行の値の、最後の改行は数えない
    assert.equal(blueskyWeight("文\n"), 1);
  });

  it("知らせ: 「投稿」は自分で押すことが分かる。欄が無ければ「新しい投稿」からの案内を出す", () => {
    const f = BLUESKY_SERVICE.fields;
    const ok = snsFillMessage(BLUESKY_SERVICE, f, ["filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /自分で「投稿」を押してください/);
    assert.match(snsFillMessage(BLUESKY_SERVICE, f, ["notFound"]).text, /「新しい投稿」/);
  });

  // 日本語・英語・韓国語の画面の、投稿・返信のボタンの文字と aria-label
  for (const label of [
    ...["投稿", "すべてポスト", "返信", "投稿を公開", "返信を公開"],
    ...["Post", "Post All", "Reply", "Publish post", "Publish posts", "Publish reply", "Publish replies"],
    ...["게시하기", "모두 게시하기", "답글 보내기", "게시물 등록하기", "답글 등록하기"],
  ]) {
    it(`投稿のボタン「${label}」は押さない`, () => assert.throws(() => assertClickAllowed([label], "Bluesky"), ForbiddenClickError));
  }
});
