// YouTube の、ほかの言語のタイトルと説明(shared/sns-youtube-translations.ts。#258)の、md の読み方と選び方を確かめる
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import {
  mergeYoutubeTranslations,
  normalizeLanguageName,
  isKnownYoutubeLanguage,
  pickYoutubeTranslation,
  readYoutubeTranslations,
  readYoutubeTranslationsFromCodes,
  youtubeTranslationRequests,
} from "./sns-youtube-translations.js";

describe("YouTube のほかの言語のタイトルと説明(md)", () => {
  it("front matter の youtube_translations を、言語ごとに読む(# を含む文は \"…\" で囲む)", () => {
    const md = [
      "---",
      "youtube_translations:",
      "  英語:",
      '    title: "The last click is yours #Shorts"',
      "    description: |",
      "      A short video about leaving Publish to you.",
      "      #LastOneClick",
      "  アラビア語:",
      '    title: "النقرة الأخيرة لك #Shorts"',
      "---",
      "",
    ].join("\n");
    assert.deepEqual(parseFrontMatter(md, parseYaml).data.youtubeTranslations, {
      英語: { title: "The last click is yours #Shorts", description: "A short video about leaving Publish to you.\n#LastOneClick" },
      アラビア語: { title: "النقرة الأخيرة لك #Shorts" },
    });
  });

  it("md の youtube_title_en・youtube_en・youtube_title_ar・youtube_ar も、英語・アラビア語の訳として読む", () => {
    const md = [
      "---",
      "title: t",
      'youtube_title: "日本語のタイトル #shorts"',
      "youtube_title_en: \"Can you make it? #shorts\"",
      "youtube_en: |",
      "  English description.",
      "youtube_title_ar: \"عنوان #shorts\"",
      "youtube_ar: |",
      "  وصف.",
      "youtube_ai: いいえ",
      "---",
      "",
    ].join("\n");
    const data = parseFrontMatter(md, parseYaml).data;
    assert.deepEqual(data.youtubeTranslations, {
      英語: { title: "Can you make it? #shorts", description: "English description." },
      アラビア語: { title: "عنوان #shorts", description: "وصف." },
    });
    assert.equal(data.sns?.youtube_title, "日本語のタイトル #shorts");
    assert.equal(data.sns?.youtube_ai, "いいえ");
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
    // 日本語の画面の名前と英語の画面の名前は、地域付きの言語でも同じものとして当てる
    assert.equal(pickYoutubeTranslation(regional, "ポルトガル語（ポルトガル）")?.translation.title, "PT");
    // 地域の無い名前に、地域付きの言語が 2 つ以上当たるときは決めない
    assert.equal(pickYoutubeTranslation(regional, "Portuguese"), undefined);
    assert.equal(pickYoutubeTranslation({ "Portuguese (Brazil)": { title: "BR" } }, "Spanish (Spain)"), undefined);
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
  it("youtube_title_<コード>・youtube_<コード> の形も、Studio の画面に出る言語の名前で読む。ほかの youtube_ の項目(youtube_ai など)は読まない", () => {
    const t = readYoutubeTranslationsFromCodes({
      youtube_title: "日本語のタイトル",
      youtube: "日本語の説明",
      youtube_ai: "いいえ",
      youtube_kids: "いいえ",
      youtube_title_en: "English title",
      youtube_en: "English description\n",
      youtube_title_ar: "عنوان",
      youtube_ar: "وصف",
      youtube_title_xx: "知らないコード",
    });
    assert.deepEqual(t, {
      英語: { title: "English title", description: "English description" },
      アラビア語: { title: "عنوان", description: "وصف" },
    });
    assert.equal(readYoutubeTranslationsFromCodes({ youtube_title: "a", youtube_ai: "いいえ" }), undefined);
    // 英語の画面の名前(English・Arabic)でも当たる
    assert.equal(pickYoutubeTranslation(t!, "Arabic")?.language, "アラビア語");
    assert.equal(pickYoutubeTranslation(t!, "English (Video language)")?.language, "英語");
    assert.equal(pickYoutubeTranslation({ English: { title: "E" } }, "英語")?.translation.title, "E");
  });

  it("全言語: 地域付きのコード・大文字小文字の違うキーも読み、youtube_translations と合わせても地域の違う言語を消さない", () => {
    const t = readYoutubeTranslationsFromCodes({
      "youtube_title_pt-BR": "Título",
      youtube_PT_br: "Descrição",
      youtube_title_ja: "日本語のタイトル",
      youtube_title_es_419: "Título LA",
    });
    assert.deepEqual(t, {
      "ポルトガル語（ブラジル）": { title: "Título", description: "Descrição" },
      日本語: { title: "日本語のタイトル" },
      "スペイン語（ラテンアメリカ）": { title: "Título LA" },
    });
    const merged = mergeYoutubeTranslations({ ポルトガル語: { title: "PT" }, "Japanese": { title: "J" } }, t);
    assert.deepEqual(Object.keys(merged!), ["ポルトガル語", "Japanese", "ポルトガル語（ブラジル）", "スペイン語（ラテンアメリカ）"]);
  });

  it("youtube_translations と言語コードの形を合わせる。同じ言語は youtube_translations を使う", () => {
    const primary = { English: { title: "from translations" } };
    const codes = { 英語: { title: "from code" }, アラビア語: { title: "ar" } };
    assert.deepEqual(mergeYoutubeTranslations(primary, codes), { English: { title: "from translations" }, アラビア語: { title: "ar" } });
    assert.deepEqual(mergeYoutubeTranslations(undefined, codes), codes);
    assert.deepEqual(mergeYoutubeTranslations(primary, undefined), primary);
    assert.equal(mergeYoutubeTranslations(undefined, undefined), undefined);
  });
});

describe("isKnownYoutubeLanguage", () => {
  it("YouTube の言語の名前(日本語・英語の画面、地域・注記付き)は true、字幕の画面の見出しの「字幕」などは false", () => {
    for (const n of ["日本語", "English", "アラビア語（動画の言語）", "Portuguese (Brazil)", "ポルトガル語（ブラジル）", "英語（アメリカ）", " Japanese (Video language) "]) {
      assert.equal(isKnownYoutubeLanguage(n), true, n);
    }
    for (const n of ["字幕", "Subtitles", "Captions", "", "  "]) assert.equal(isKnownYoutubeLanguage(n), false, n);
  });
});
