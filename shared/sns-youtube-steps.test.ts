// ショート動画の投稿(#258): YouTube のアップロードの「動画の要素」で入れる関連動画(md の youtube_related)の読み方と、候補の選び方
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { pickRelatedCandidate, readYoutubeRelated, youtubeVideoId } from "./sns-youtube-steps.js";

describe("youtube_related(関連動画)", () => {
  it("front matter の youtube_related を、ほかの SNS の項目と同じく読む(note の項目には影響しない)", () => {
    const md = "---\ntitle: 動画\nyoutube_title: タイトル\nyoutube_related: 最後の1クリックは自分で、の続き\n---\n\n本文\n";
    const { data } = parseFrontMatter(md, parseYaml);
    assert.equal(data.title, "動画");
    assert.equal(data.sns?.youtube_related, "最後の1クリックは自分で、の続き");
    assert.equal(parseFrontMatter("---\nyoutube_related: '  '\n---\n", parseYaml).data.sns, undefined);
  });

  it("URL から動画 ID を取る(watch?v=・youtu.be・shorts・Studio の video)。動画の URL でなければ取らない", () => {
    assert.equal(youtubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s"), "dQw4w9WgXcQ");
    assert.equal(youtubeVideoId("https://youtu.be/dQw4w9WgXcQ?si=abc"), "dQw4w9WgXcQ");
    assert.equal(youtubeVideoId("https://youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(youtubeVideoId("https://m.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(youtubeVideoId("https://studio.youtube.com/video/dQw4w9WgXcQ/edit"), "dQw4w9WgXcQ");
    assert.equal(youtubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ"), undefined);
    assert.equal(youtubeVideoId("https://www.youtube.com/@channel"), undefined);
    assert.equal(youtubeVideoId("最後の1クリックは自分で"), undefined);
  });

  it("タイトルはそのまま、動画の URL は動画 ID で検索する。ID の取れない URL はそのまま。空なら無し", () => {
    assert.deepEqual(readYoutubeRelated("  最後の  1クリック "), { value: "最後の 1クリック", query: "最後の 1クリック" });
    assert.deepEqual(readYoutubeRelated("https://youtu.be/dQw4w9WgXcQ"), { value: "https://youtu.be/dQw4w9WgXcQ", query: "dQw4w9WgXcQ", videoId: "dQw4w9WgXcQ" });
    assert.deepEqual(readYoutubeRelated("https://www.youtube.com/@channel"), { value: "https://www.youtube.com/@channel", query: "https://www.youtube.com/@channel" });
    assert.equal(readYoutubeRelated(""), undefined);
    assert.equal(readYoutubeRelated(undefined), undefined);
  });

  it("候補は、タイトルが同じもの(動画 ID なら ID を含むもの)を先に選び、無ければ最初の候補。候補が無ければ選ばない", () => {
    const cards = [
      { title: "別の動画", text: '<a href="/watch?v=aaaaaaaaaaa">' },
      { title: "最後の1クリックは自分で", text: '<img src="https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg">' },
    ];
    assert.equal(pickRelatedCandidate(cards, readYoutubeRelated("最後の1クリックは自分で")!), 1);
    assert.equal(pickRelatedCandidate(cards, readYoutubeRelated("ＳＨＯＲＴ")!), 0);
    assert.equal(pickRelatedCandidate(cards, readYoutubeRelated("https://youtu.be/dQw4w9WgXcQ")!), 1);
    assert.equal(pickRelatedCandidate(cards, readYoutubeRelated("https://youtu.be/zzzzzzzzzzz")!), 0);
    assert.equal(pickRelatedCandidate([], readYoutubeRelated("最後の1クリックは自分で")!), -1);
  });
});
