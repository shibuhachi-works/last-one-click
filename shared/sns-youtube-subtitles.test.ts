// YouTube の字幕ファイル(#258)の、md の読み方と、字幕の画面の言語との当て方
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { isBundleFile } from "./zip.js";
import { mimeTypeOf } from "./bundle.js";
import { autoYoutubeSubtitles, mergeYoutubeSubtitles, pickYoutubeSubtitle, readYoutubeSubtitles, subtitleLanguageCode, subtitleMimeType } from "./sns-youtube-subtitles.js";

describe("YouTube の字幕ファイル", () => {
  it("youtube_subtitles_<言語コード> と youtube_subtitles を読む。同じ言語は youtube_subtitles が先", () => {
    const md = `---
youtube_subtitles_ar: ./clip.ar.srt
youtube_subtitles_en: ./code-en.srt
youtube_subtitles:
  英語: ./clip.en.srt
  ポルトガル語（ブラジル）: ./clip.pt-br.vtt
---
本文`;
    assert.deepEqual(parseFrontMatter(md, parseYaml).data.youtubeSubtitles, {
      英語: "./clip.en.srt",
      "ポルトガル語（ブラジル）": "./clip.pt-br.vtt",
      アラビア語: "./clip.ar.srt",
    });
  });

  it("書いていなければ undefined。空や文字でない値は読まない", () => {
    assert.equal(readYoutubeSubtitles({}), undefined);
    assert.equal(readYoutubeSubtitles({ youtube_subtitles_ar: " ", youtube_subtitles: { 英語: 1 } }), undefined);
  });

  it("字幕の画面の言語(日本語・英語の画面の名前、注記つき)に当てる", () => {
    const subs = { アラビア語: "./clip.ar.srt", 日本語: "./clip.ja.srt" };
    assert.deepEqual(pickYoutubeSubtitle(subs, "アラビア語"), { language: "アラビア語", path: "./clip.ar.srt" });
    assert.deepEqual(pickYoutubeSubtitle(subs, "Arabic"), { language: "アラビア語", path: "./clip.ar.srt" });
    assert.deepEqual(pickYoutubeSubtitle(subs, "日本語 (動画の言語)"), { language: "日本語", path: "./clip.ja.srt" });
    assert.equal(pickYoutubeSubtitle(subs, "英語"), undefined);
  });

  it("字幕ファイルは記事のフォルダ・ZIP から取り出し、種類を付ける", () => {
    assert.ok(isBundleFile("post/clip.ar.srt"));
    assert.ok(isBundleFile("post/clip.en.vtt"));
    assert.ok(!isBundleFile("post/clip.txt"));
    assert.equal(mimeTypeOf("clip.ar.srt"), "application/x-subrip");
    assert.equal(subtitleMimeType("./clip.en.VTT"), "text/vtt");
    assert.equal(subtitleMimeType("clip.png"), "");
  });

  it("subtitleLanguageCode: 拡張子の前の言語コードを読む。知らないコード・コードの無い名前は undefined", () => {
    assert.equal(subtitleLanguageCode("clip-09.ar.srt"), "ar");
    assert.equal(subtitleLanguageCode("clip-09.JA.vtt"), "ja");
    assert.equal(subtitleLanguageCode("clip.en-US.sbv"), "en-US");
    assert.equal(subtitleLanguageCode("clip.pt-br.srt"), "pt-BR");
    assert.equal(subtitleLanguageCode("clip.zh_hans.vtt"), "zh-Hans");
    assert.equal(subtitleLanguageCode("clip.es-419.srt"), "es-419");
    // 一覧に無い地域は、地域を外したコード
    assert.equal(subtitleLanguageCode("clip.de-DE.srt"), "de");
    assert.equal(subtitleLanguageCode("clip.fil.srt"), "fil");
    assert.equal(subtitleLanguageCode("clip.zz.srt"), undefined);
    assert.equal(subtitleLanguageCode("clip.srt"), undefined);
    assert.equal(subtitleLanguageCode("clip.ar.txt"), undefined);
  });

  it("autoYoutubeSubtitles: フォルダの字幕ファイルの名前から、言語ごとのファイルを決める", () => {
    // 実際の並び(字幕のほかに、台本の md・画像・csv がある)
    const files = ["./clip-09.ar.srt", "./clip-09.en.srt", "./clip-09.ja.srt", "./clip-09-cover.png", "./clip-09-notes.csv"];
    assert.deepEqual(autoYoutubeSubtitles(files, "clip-09/clip-09.md"), { アラビア語: "./clip-09.ar.srt", 英語: "./clip-09.en.srt", 日本語: "./clip-09.ja.srt" });
    // 開いている字幕の画面の言語(日本語・英語の画面の名前)に当たる
    assert.equal(pickYoutubeSubtitle(autoYoutubeSubtitles(files)!, "日本語")?.path, "./clip-09.ja.srt");
    assert.equal(pickYoutubeSubtitle(autoYoutubeSubtitles(files)!, "Arabic")?.path, "./clip-09.ar.srt");
    assert.equal(autoYoutubeSubtitles(["./clip.srt", "./a.png"]), undefined);
  });

  it("autoYoutubeSubtitles: 同じ言語が 2 つ以上あれば md と同じ名前のものを使い、決められなければ使わない", () => {
    const files = ["./clip-09.ja.srt", "./extra.ja.srt", "./extra.en.srt", "./a.en.vtt"];
    assert.deepEqual(autoYoutubeSubtitles(files, "clip-09.md"), { 日本語: "./clip-09.ja.srt" });
    assert.equal(autoYoutubeSubtitles(files, "other.md"), undefined);
    assert.equal(autoYoutubeSubtitles(files), undefined);
  });

  it("mergeYoutubeSubtitles: md に書いた言語が先。md に無い言語だけ名前から決めたものを足す", () => {
    const md = { 日本語: "./subs/main.srt", Arabic: "./ar-final.srt" };
    const auto = { 日本語: "./clip.ja.srt", アラビア語: "./clip.ar.srt", 英語: "./clip.en.srt" };
    assert.deepEqual(mergeYoutubeSubtitles(md, auto), { 日本語: "./subs/main.srt", Arabic: "./ar-final.srt", 英語: "./clip.en.srt" });
    assert.deepEqual(mergeYoutubeSubtitles(undefined, auto), auto);
    assert.equal(mergeYoutubeSubtitles(undefined, undefined), undefined);
  });

  it("全言語: 日本語・地域付きのコード・大文字小文字の違うキーも読む", () => {
    assert.deepEqual(
      readYoutubeSubtitles({
        youtube_subtitles_ja: "./clip.ja.srt",
        youtube_subtitles_pt_BR: "./clip.pt-BR.srt",
        "youtube_subtitles_zh-hant": "./clip.zh-Hant.vtt",
        YouTube_Subtitles_ES: "./clip.es.srt",
        youtube_subtitles_sw: "./clip.sw.srt",
        youtube_subtitles_xx: "./clip.xx.srt",
      }),
      {
        日本語: "./clip.ja.srt",
        "ポルトガル語（ブラジル）": "./clip.pt-BR.srt",
        "中国語（繁体）": "./clip.zh-Hant.vtt",
        スペイン語: "./clip.es.srt",
        スワヒリ語: "./clip.sw.srt",
      },
    );
  });

  it("全言語: 英語と英語（アメリカ）は別の言語として両方持ち、画面の言語に合うものを使う", () => {
    const subs = mergeYoutubeSubtitles({ 英語: "./clip.en.srt" }, autoYoutubeSubtitles(["./clip.en-US.srt", "./clip.ja.srt"]));
    assert.deepEqual(subs, { 英語: "./clip.en.srt", "英語（アメリカ）": "./clip.en-US.srt", 日本語: "./clip.ja.srt" });
    assert.equal(pickYoutubeSubtitle(subs!, "English (United States)")?.path, "./clip.en-US.srt");
    assert.equal(pickYoutubeSubtitle(subs!, "英語")?.path, "./clip.en.srt");
    // 画面が地域付き・md が地域なし(か、その逆)でも、1 つに決まれば当てる
    assert.equal(pickYoutubeSubtitle({ 英語: "./a.srt" }, "英語（イギリス）")?.path, "./a.srt");
    assert.equal(pickYoutubeSubtitle({ "スペイン語（ラテンアメリカ）": "./b.srt" }, "Spanish")?.path, "./b.srt");
    // 地域が両方にあって違えば当てない
    assert.equal(pickYoutubeSubtitle({ "英語（アメリカ）": "./a.srt" }, "英語（イギリス）"), undefined);
  });

  it("全言語: 日本語の字幕の画面(注記つき・英語の画面)に、日本語のファイルを当てる", () => {
    const subs = autoYoutubeSubtitles(["./clip-09.ja.srt", "./clip-09.ar.srt", "./clip-09.en.srt"], "clip-09.md")!;
    for (const title of ["日本語", "日本語（動画の言語）", "日本語 (自動)", "Japanese", "Japanese (Automatic)"]) {
      assert.equal(pickYoutubeSubtitle(subs, title)?.path, "./clip-09.ja.srt", title);
    }
  });
});
