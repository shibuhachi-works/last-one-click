// YouTube の、ほかの言語のタイトルと説明(shared/sns-youtube-translations.ts。#258)の、md の読み方と選び方を確かめる
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { normalizeLanguageName, pickYoutubeTranslation, readYoutubeTranslations, youtubeTranslationRequests } from "./sns-youtube-translations.js";

describe("YouTube のほかの言語のタイトルと説明(md)", () => {
  it("front matter の youtube_translations を、言語ごとに読む(# を含む文は \"…\" で囲む)", () => {
    const md = [
      "---",
      "youtube_translations:",
      "  英語:",
      '    title: "Jump with your voice #Shorts"',
      "    description: |",
      "      A game you play with your voice.",
      "      #LastOneClick",
      "  アラビア語:",
      '    title: "اقفز بصوتك #Shorts"',
      "---",
      "",
    ].join("\n");
    assert.deepEqual(parseFrontMatter(md, parseYaml).data.youtubeTranslations, {
      英語: { title: "Jump with your voice #Shorts", description: "A game you play with your voice.\n#LastOneClick" },
      アラビア語: { title: "اقفز بصوتك #Shorts" },
    });
  });

  it("形の崩れた言語・文の無い言語は捨て、1 つも無ければ無しにする", () => {
    assert.deepEqual(readYoutubeTranslations({ 英語: { title: " T " }, 韓国語: "文だけ", 中国語: { title: "" }, " ": { title: "x" } }), { 英語: { title: "T" } });
    assert.equal(readYoutubeTranslations({ 英語: {} }), undefined);
    assert.equal(readYoutubeTranslations(["英語"]), undefined);
    assert.equal(readYoutubeTranslations(undefined), undefined);
  });

  it("ダイアログに出た言語の名前で選ぶ(空白・括弧書き・英字の大小は気にしない)", () => {
    const t = { 英語: { title: "E" }, "アラビア語": { title: "A" }, French: { title: "F" } };
    assert.equal(pickYoutubeTranslation(t, " 英語 ")?.translation.title, "E");
    assert.equal(pickYoutubeTranslation(t, "アラビア語（動画の言語）")?.language, "アラビア語");
    assert.equal(pickYoutubeTranslation(t, "french")?.translation.title, "F");
    assert.equal(pickYoutubeTranslation(t, "韓国語"), undefined);
    assert.equal(pickYoutubeTranslation(t, ""), undefined);
    assert.equal(normalizeLanguageName("日本語 （動画の言語）"), "日本語");
    // 地域の括弧書きは、言語を区別するので残す
    const regional = {
      "Portuguese (Brazil)": { title: "BR" },
      "Portuguese (Portugal)": { title: "PT" },
      "ポルトガル語（ブラジル）": { title: "ブラジル" },
    };
    assert.equal(pickYoutubeTranslation(regional, "Portuguese (Portugal)")?.translation.title, "PT");
    assert.equal(pickYoutubeTranslation(regional, "Portuguese (Brazil)")?.translation.title, "BR");
    assert.equal(pickYoutubeTranslation(regional, "ポルトガル語 (ブラジル)")?.translation.title, "ブラジル");
    assert.equal(pickYoutubeTranslation(regional, "ポルトガル語（ポルトガル）"), undefined);
    assert.equal(pickYoutubeTranslation(regional, "Portuguese"), undefined);
    assert.equal(pickYoutubeTranslation(regional, "Portuguese (Brazil) (Video language)")?.translation.title, "BR");
  });

  it("入れる欄は、文のあるものだけ。タイトルの改行は空白にし、文字のある欄は消さない(replace しない)", () => {
    const r = youtubeTranslationRequests({ title: "1 行目\n2 行目", description: "説明\n2 行目" });
    assert.deepEqual(
      r.map((x) => [x.label, x.request.text, x.request.replace]),
      [
        ["タイトル", "1 行目 2 行目", false],
        ["説明", "説明\n2 行目", false],
      ],
    );
    assert.match(r[0].request.selectors[0], /tp-yt-paper-dialog#metadata-editor\[opened\] #translated-title textarea$/);
    assert.deepEqual(youtubeTranslationRequests({ description: "説明だけ" }).map((x) => x.label), ["説明"]);
  });
});
