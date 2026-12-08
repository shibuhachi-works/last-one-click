// YouTube の字幕ファイル(#258)の、md の読み方と、字幕の画面の言語との当て方
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { isBundleFile } from "./zip.js";
import { mimeTypeOf } from "./bundle.js";
import { pickYoutubeSubtitle, readYoutubeSubtitles, subtitleMimeType } from "./sns-youtube-subtitles.js";

describe("YouTube の字幕ファイル", () => {
  it("youtube_subtitles_<言語コード> と youtube_subtitles を読む。同じ言語は youtube_subtitles が先", () => {
    const md = `---
youtube_subtitles_ar: ./intro.ar.srt
youtube_subtitles_en: ./code-en.srt
youtube_subtitles:
  英語: ./intro.en.srt
  ポルトガル語（ブラジル）: ./intro.pt-br.vtt
---
本文`;
    assert.deepEqual(parseFrontMatter(md, parseYaml).data.youtubeSubtitles, {
      英語: "./intro.en.srt",
      "ポルトガル語（ブラジル）": "./intro.pt-br.vtt",
      アラビア語: "./intro.ar.srt",
    });
  });

  it("書いていなければ undefined。空や文字でない値は読まない", () => {
    assert.equal(readYoutubeSubtitles({}), undefined);
    assert.equal(readYoutubeSubtitles({ youtube_subtitles_ar: " ", youtube_subtitles: { 英語: 1 } }), undefined);
  });

  it("字幕の画面の言語(日本語・英語の画面の名前、注記つき)に当てる", () => {
    const subs = { アラビア語: "./intro.ar.srt", 日本語: "./intro.ja.srt" };
    assert.deepEqual(pickYoutubeSubtitle(subs, "アラビア語"), { language: "アラビア語", path: "./intro.ar.srt" });
    assert.deepEqual(pickYoutubeSubtitle(subs, "Arabic"), { language: "アラビア語", path: "./intro.ar.srt" });
    assert.deepEqual(pickYoutubeSubtitle(subs, "日本語 (動画の言語)"), { language: "日本語", path: "./intro.ja.srt" });
    assert.equal(pickYoutubeSubtitle(subs, "英語"), undefined);
  });

  it("字幕ファイルは記事のフォルダ・ZIP から取り出し、種類を付ける", () => {
    assert.ok(isBundleFile("post/intro.ar.srt"));
    assert.ok(isBundleFile("post/intro.en.vtt"));
    assert.ok(!isBundleFile("post/intro.txt"));
    assert.equal(mimeTypeOf("intro.ar.srt"), "application/x-subrip");
    assert.equal(subtitleMimeType("./intro.en.VTT"), "text/vtt");
    assert.equal(subtitleMimeType("intro.png"), "");
  });
});
