// ショート動画の投稿(#258): ニコニコ動画。ニコニコガレージの「動画投稿」の画面(「動画情報を入力」)の、動画タイトルと動画説明文の欄に、
// md の niconico_title:・niconico: の文を入れる。
// - セレクタは、2026-12-26 にメンテナーが保存した「動画情報を編集」の画面の HTML から取った。入れる動きは実機でまだ確かめていない
//   (当たらなくなったら、画面を見てここに足す。古いものは消さない)
// - ボタンは何も押さない(「下書き保存」「投稿内容を確認」は人が押す)。
//   タグ(「タグを編集」を押した先)・ジャンル・サムネイル・公開設定は、まだ入れない
import { getUiLang } from "./messages.js";
import type { SnsService } from "./sns.js";

// 文字数の上限は欄ごとに違う(タイトル 100・説明文 1200。画面に出る数)。SnsService は上限をサービスに 1 つしか持てないので出さない(YouTube と同じ)
export const NICONICO_SERVICE: SnsService = {
  id: "niconico",
  // 日本語以外の表示では、公式の英字の名前で出す(ほかのサービスは、どの言語でも同じ名前)
  get name() {
    return getUiLang() === "ja" ? "ニコニコ動画" : "niconico";
  },
  color: "#252525",
  hosts: ["garage.nicovideo.jp"],
  fields: [
    {
      key: "niconico_title",
      label: "動画タイトル",
      labelEn: "Title (動画タイトル)",
      selectors: ['#titleForm input[name="title"]'],
      // 動画のファイル名が先に入っているので、入れ替える
      replace: true,
    },
    {
      key: "niconico",
      label: "動画説明文",
      labelEn: "Description (動画説明文)",
      // Quill の欄。同じ #descriptionForm に、HTML で書くための欄(「HTML/ビジュアルの切り替え」で出る)もあるので、そちらは外す
      selectors: ['#descriptionForm .ql-editor[contenteditable="true"]:not([data-placeholder^="HTML"])'],
    },
  ],
  // ログイン中のアカウント(上の帯の、マイページへのリンクの中の名前とアイコン)
  account: {
    name: ['a[href^="https://www.nicovideo.jp/my?cmnhd_ref="] span'],
    icon: ['a[href^="https://www.nicovideo.jp/my?cmnhd_ref="] img'],
  },
  postLabel: "投稿内容を確認",
  openHint: "ニコニコガレージの「動画投稿」で動画を選び、「動画情報を入力」の画面(動画タイトルの欄)が出てから、もう一度押してください。",
  openHintEn: 'In niconico garage, choose a video in "動画投稿" (post a video). Once the 動画タイトル (title) field shows, try again.',
};
