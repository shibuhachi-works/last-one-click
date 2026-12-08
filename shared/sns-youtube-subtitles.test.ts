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

  it("subtitleLanguageCode: 拡張子の前の言語コードを読む。知らないコード・コードの無い名前は undefined", () => {
    assert.equal(subtitleLanguageCode("intro-09.ar.srt"), "ar");
    assert.equal(subtitleLanguageCode("intro-09.JA.vtt"), "ja");
    assert.equal(subtitleLanguageCode("intro.en-US.sbv"), "en-US");
    assert.equal(subtitleLanguageCode("intro.pt-br.srt"), "pt-BR");
    assert.equal(subtitleLanguageCode("intro.zh_hans.vtt"), "zh-Hans");
    assert.equal(subtitleLanguageCode("intro.es-419.srt"), "es-419");
    // 一覧に無い地域は、地域を外したコード
    assert.equal(subtitleLanguageCode("intro.de-DE.srt"), "de");
    assert.equal(subtitleLanguageCode("intro.fil.srt"), "fil");
    assert.equal(subtitleLanguageCode("intro.zz.srt"), undefined);
    assert.equal(subtitleLanguageCode("intro.srt"), undefined);
    assert.equal(subtitleLanguageCode("intro.ar.txt"), undefined);
  });

  it("autoYoutubeSubtitles: フォルダの字幕ファイルの名前から、言語ごとのファイルを決める", () => {
    // 実際の並び(字幕のほかに、台本の md・画像・csv がある)
    const files = ["./intro-09.ar.srt", "./intro-09.en.srt", "./intro-09.ja.srt", "./intro-09-course.png", "./intro-09-path.csv"];
    assert.deepEqual(autoYoutubeSubtitles(files, "intro-09/intro-09.md"), { アラビア語: "./intro-09.ar.srt", 英語: "./intro-09.en.srt", 日本語: "./intro-09.ja.srt" });
    // 開いている字幕の画面の言語(日本語・英語の画面の名前)に当たる
    assert.equal(pickYoutubeSubtitle(autoYoutubeSubtitles(files)!, "日本語")?.path, "./intro-09.ja.srt");
    assert.equal(pickYoutubeSubtitle(autoYoutubeSubtitles(files)!, "Arabic")?.path, "./intro-09.ar.srt");
    assert.equal(autoYoutubeSubtitles(["./intro.srt", "./a.png"]), undefined);
  });

  it("autoYoutubeSubtitles: 同じ言語が 2 つ以上あれば md と同じ名前のものを使い、決められなければ使わない", () => {
    const files = ["./intro-09.ja.srt", "./outro.ja.srt", "./outro.en.srt", "./a.en.vtt"];
    assert.deepEqual(autoYoutubeSubtitles(files, "intro-09.md"), { 日本語: "./intro-09.ja.srt" });
    assert.equal(autoYoutubeSubtitles(files, "other.md"), undefined);
    assert.equal(autoYoutubeSubtitles(files), undefined);
  });

  it("mergeYoutubeSubtitles: md に書いた言語が先。md に無い言語だけ名前から決めたものを足す", () => {
    const md = { 日本語: "./subs/main.srt", Arabic: "./ar-final.srt" };
    const auto = { 日本語: "./intro.ja.srt", アラビア語: "./intro.ar.srt", 英語: "./intro.en.srt" };
    assert.deepEqual(mergeYoutubeSubtitles(md, auto), { 日本語: "./subs/main.srt", Arabic: "./ar-final.srt", 英語: "./intro.en.srt" });
    assert.deepEqual(mergeYoutubeSubtitles(undefined, auto), auto);
    assert.equal(mergeYoutubeSubtitles(undefined, undefined), undefined);
  });

  it("全言語: 日本語・地域付きのコード・大文字小文字の違うキーも読む", () => {
    assert.deepEqual(
      readYoutubeSubtitles({
        youtube_subtitles_ja: "./intro.ja.srt",
        youtube_subtitles_pt_BR: "./intro.pt-BR.srt",
        "youtube_subtitles_zh-hant": "./intro.zh-Hant.vtt",
        YouTube_Subtitles_ES: "./intro.es.srt",
        youtube_subtitles_sw: "./intro.sw.srt",
        youtube_subtitles_xx: "./intro.xx.srt",
      }),
      {
        日本語: "./intro.ja.srt",
        "ポルトガル語（ブラジル）": "./intro.pt-BR.srt",
        "中国語（繁体）": "./intro.zh-Hant.vtt",
        スペイン語: "./intro.es.srt",
        スワヒリ語: "./intro.sw.srt",
      },
    );
  });

  it("全言語: 英語と英語（アメリカ）は別の言語として両方持ち、画面の言語に合うものを使う", () => {
    const subs = mergeYoutubeSubtitles({ 英語: "./intro.en.srt" }, autoYoutubeSubtitles(["./intro.en-US.srt", "./intro.ja.srt"]));
    assert.deepEqual(subs, { 英語: "./intro.en.srt", "英語（アメリカ）": "./intro.en-US.srt", 日本語: "./intro.ja.srt" });
    assert.equal(pickYoutubeSubtitle(subs!, "English (United States)")?.path, "./intro.en-US.srt");
    assert.equal(pickYoutubeSubtitle(subs!, "英語")?.path, "./intro.en.srt");
    // 画面が地域付き・md が地域なし(か、その逆)でも、1 つに決まれば当てる
    assert.equal(pickYoutubeSubtitle({ 英語: "./a.srt" }, "英語（イギリス）")?.path, "./a.srt");
    assert.equal(pickYoutubeSubtitle({ "スペイン語（ラテンアメリカ）": "./b.srt" }, "Spanish")?.path, "./b.srt");
    // 地域が両方にあって違えば当てない
    assert.equal(pickYoutubeSubtitle({ "英語（アメリカ）": "./a.srt" }, "英語（イギリス）"), undefined);
  });

  it("全言語: 日本語の字幕の画面(注記つき・英語の画面)に、日本語のファイルを当てる", () => {
    const subs = autoYoutubeSubtitles(["./intro-09.ja.srt", "./intro-09.ar.srt", "./intro-09.en.srt"], "intro-09.md")!;
    for (const title of ["日本語", "日本語（動画の言語）", "日本語 (自動)", "Japanese", "Japanese (Automatic)"]) {
      assert.equal(pickYoutubeSubtitle(subs, title)?.path, "./intro-09.ja.srt", title);
    }
  });
});
