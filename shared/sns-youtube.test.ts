// ショート動画の投稿(#258): YouTube(YouTube Studio)の、ページを使わない部分を確かめる
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { matchesService, problemOf, settingChoices, snsFillMessage, snsRequests, snsSettingRequests, splitNames, splitTags, youtubeLanguageOf } from "./sns.js";
import { snsServiceForUrl } from "./sns-services.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

describe("ショート動画の投稿: YouTube(#258)", () => {
  it("YouTube Studio(studio.youtube.com)のときだけ。youtube.com・www.youtube.com の動画のページでは出さない", () => {
    for (const u of ["https://studio.youtube.com/channel/UCxxxx/videos/upload", "https://studio.youtube.com/"]) {
      assert.equal(matchesService(YOUTUBE_SERVICE, u), true, u);
      assert.equal(snsServiceForUrl(u)?.id, "youtube", u);
    }
    for (const u of ["https://youtube.com/", "https://www.youtube.com/watch?v=abc", "https://m.youtube.com/", "http://studio.youtube.com/", "https://studio.youtube.com.example.com/"]) {
      assert.equal(matchesService(YOUTUBE_SERVICE, u), false, u);
      assert.equal(snsServiceForUrl(u), undefined, u);
    }
  });

  it("snsRequests: タイトルは入れ替える(Studio が先にファイル名を入れるため)。説明は、文字があれば消さない", () => {
    const [title, desc] = YOUTUBE_SERVICE.fields;
    assert.deepEqual(
      snsRequests(YOUTUBE_SERVICE, { youtube_title: "動画のタイトル", youtube: "説明\n#ハッシュタグ" }).map((r) => r.request),
      [
        { selectors: title.selectors, text: "動画のタイトル", replace: true },
        { selectors: desc.selectors, text: "説明\n#ハッシュタグ", replace: false },
      ],
    );
    // md に文が無い欄は入れない。x: は YouTube には入れない
    assert.deepEqual(snsRequests(YOUTUBE_SERVICE, { youtube: "説明だけ", x: "X の文" }).map((r) => r.field.key), ["youtube"]);
    assert.deepEqual(snsRequests(YOUTUBE_SERVICE, { x: "X の文" }), []);
  });

  it("snsFillMessage: 「公開」は自分で押すことが分かる文にする。欄が無ければ「詳細」を開く案内を出す", () => {
    const f = YOUTUBE_SERVICE.fields;
    const ok = snsFillMessage(YOUTUBE_SERVICE, f, ["filled", "filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /「タイトル」・「説明」に入れました/);
    assert.match(ok.text, /自分で「公開」を押してください/);
    const nf = snsFillMessage(YOUTUBE_SERVICE, f, ["notFound", "notFound"]);
    assert.equal(nf.error, true);
    assert.match(nf.text, /「詳細」/);
  });
});

describe("ショート動画の投稿: YouTube の設定(タグ・ラジオボタン。#258)", () => {
  it("snsSettingRequests: md に値がある設定だけ。はい・いいえは yes/no・true/false も受け、ラジオボタンのセレクタにする", () => {
    const reqs = snsSettingRequests(YOUTUBE_SERVICE, {
      youtube_tags: "#見本のタグ, 個人開発、アプリ開発",
      youtube_kids: "いいえ",
      youtube_age_restriction: "false",
      youtube_ai: "Yes",
      youtube_remix: "音声のみ",
      youtube: "説明",
    }).map((r) => r.request);
    assert.deepEqual(reqs, [
      { kind: "tags", label: "タグ", selectors: ["#tags-container input#text-input", "ytcp-free-text-chip-bar input#text-input"], tags: ["見本のタグ", "個人開発", "アプリ開発"] },
      { kind: "choice", label: "子ども向けか", selectors: ['tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]'] },
      { kind: "choice", label: "年齢制限", selectors: ['tp-yt-paper-radio-button[name="VIDEO_AGE_RESTRICTION_NONE"]'], reveal: ["button:has(#age-restriction-label)"] },
      { kind: "choice", label: "AI の使用", selectors: ['tp-yt-paper-radio-button[name="VIDEO_HAS_ALTERED_CONTENT_YES"]'] },
      { kind: "choice", label: "ショート リミックス", selectors: ['tp-yt-paper-radio-button[name="REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS"]'] },
    ]);
    // 分からない値は invalid(ページでは何もしない)。知らせには書ける値を出す
    const [bad] = snsSettingRequests(YOUTUBE_SERVICE, { youtube_kids: "たぶん" });
    assert.deepEqual(bad!.request, { kind: "invalid", label: "子ども向けか" });
    const m = snsFillMessage(YOUTUBE_SERVICE, [{ label: "子ども向けか", choices: { はい: [], いいえ: [] } }], ["invalid"]);
    assert.equal(m.error, true);
    assert.match(m.text, /はい・いいえ のどれかで書いてください/);
  });

  it("ショート リミックスは英語でも書ける(大文字・小文字、「_」「-」・空白のちがいは問わない)", () => {
    const sel = (v: string) => snsSettingRequests(YOUTUBE_SERVICE, { youtube_remix: v })[0]!.request;
    const both = { kind: "choice", label: "ショート リミックス", selectors: ['tp-yt-paper-radio-button[name="REMIX_SOURCE_OPTION_OPT_IN"]'] };
    const audio = { kind: "choice", label: "ショート リミックス", selectors: ['tp-yt-paper-radio-button[name="REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS"]'] };
    for (const v of ["video_and_audio", "Video and audio", "video-and-audio", "動画と音声"]) assert.deepEqual(sel(v), both, v);
    for (const v of ["audio_only", "Audio only", "AUDIO-ONLY", "音声のみ"]) assert.deepEqual(sel(v), audio, v);
    assert.deepEqual(sel("video_only"), { kind: "invalid", label: "ショート リミックス" });
  });

  it("splitTags: 空白は区切らない(タグに空白が入ることがあるため)", () => {
    assert.deepEqual(splitTags("[Last One Click, 個人開発]"), ["Last One Click", "個人開発"]);
    assert.deepEqual(splitTags("a,,b"), ["a", "b"]);
  });

  it("front matter のタグは配列でも書ける", () => {
    const md = "---\nyoutube_tags: [見本のタグ, 個人開発]\nyoutube_kids: いいえ\nyoutube_ai: no\n---\n本文";
    const sns = parseFrontMatter(md, parseYaml).data.sns!;
    assert.equal(sns.youtube_tags, "見本のタグ, 個人開発");
    assert.deepEqual(splitTags(sns.youtube_tags!), ["見本のタグ", "個人開発"]);
    assert.equal(sns.youtube_kids, "いいえ");
    assert.equal(sns.youtube_ai, "no");
  });

  it("再生リストの名前: 配列なら要素の中の「,」「、」で分けず、先頭の # も残す。文字のときは「,」「、」で分ける", () => {
    const md = '---\nyoutube_playlists: ["見本、その一", "#見本", "見本, その二"]\n---\n本文';
    const sns = parseFrontMatter(md, parseYaml).data.sns!;
    assert.deepEqual(splitNames(sns.youtube_playlists!), ["見本、その一", "#見本", "見本, その二"]);
    assert.deepEqual(splitNames("見本 A、見本 B, #見本"), ["見本 A", "見本 B", "#見本"]);
    assert.deepEqual(splitNames("[見本 A, 見本 B]"), ["見本 A", "見本 B"]);
  });

  it("一部だけ入らなかったときは、画面を開き直す案内を出さない(何も入らなかったときだけ出す。2026-12-09 の実機で、「詳細」を開いているのに出ていた件)", () => {
    const f = [{ label: "タイトル" }, { label: "年齢制限" }];
    const partial = snsFillMessage(YOUTUBE_SERVICE, f, ["filled", "notFound"]);
    assert.equal(partial.error, true);
    assert.match(partial.text, /「年齢制限」の欄が見つかりませんでした/);
    assert.doesNotMatch(partial.text, /「詳細」を開いてから/);
    assert.match(snsFillMessage(YOUTUBE_SERVICE, f, ["notFound", "notFound"]).text, /「詳細」を開いてから、もう一度押してください/);
  });

  it("動画の言語(youtube_language): 言語コードか Studio に出る名前で書け、その言語の Studio の名前の項目を押す指示になる", () => {
    for (const v of ["ja", "JA", "ja-JP", "日本語", "Japanese", "ｊａ"]) assert.equal(youtubeLanguageOf(v)?.en, "Japanese", v);
    assert.equal(youtubeLanguageOf("pt_br")?.en, "Portuguese (Brazil)");
    assert.equal(youtubeLanguageOf("en-GB")?.ja, "英語（イギリス）");
    assert.equal(youtubeLanguageOf("English (UK)")?.ja, "英語（イギリス）");
    // Studio の画面に出るままの名前(括弧の前に空白)でも引ける
    assert.equal(youtubeLanguageOf("英語 (イギリス)")?.en, "English (United Kingdom)");
    assert.equal(youtubeLanguageOf("ポルトガル語 (ブラジル)")?.en, "Portuguese (Brazil)");
    // Studio の日本語の画面の名前が、一覧の名前と違う言語(2026-12-17 の実機の「動画の言語」の一覧と比べたもの)
    assert.equal(youtubeLanguageOf("英語 (アメリカ合衆国)")?.en, "English (United States)");
    assert.equal(youtubeLanguageOf("スペイン語 (アメリカ合衆国)")?.en, "Spanish (United States)");
    assert.equal(youtubeLanguageOf("ペルシア語")?.en, "Persian");
    assert.equal(youtubeLanguageOf("klingon"), undefined);
    const [r] = snsSettingRequests(YOUTUBE_SERVICE, { youtube_language: "ja" });
    assert.equal(r!.request.kind, "menu");
    assert.deepEqual(r!.request.kind === "menu" && r!.request.texts, ["日本語", "Japanese"]);
  });

  it("動画の言語: 分からない値は invalid で、知らせには書き方の例を出す(言語の一覧は並べない)", () => {
    const [r] = snsSettingRequests(YOUTUBE_SERVICE, { youtube_language: "klingon" });
    assert.equal(r!.request.kind, "invalid");
    const msg = problemOf({ label: r!.setting.label, choices: settingChoices(r!.setting) }, "invalid");
    assert.match(msg, /動画の言語/);
    assert.match(msg, /ja, en, pt-BR/);
  });
});
