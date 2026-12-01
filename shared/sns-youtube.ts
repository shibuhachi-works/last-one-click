// ショート動画の投稿(#258): YouTube。YouTube Studio のアップロードの画面(「詳細」)の、タイトルと説明の欄に、md の youtube_title:・youtube: の文を入れる
// セレクタは、YouTube Studio の画面の作り(ytcp-social-suggestions-textbox の中の #textbox)から見当を付けたもので、実機ではまだ確かめていない。
// 当たらなかったら、実機で確かめて足す(古いものは消さない)
import type { SnsService } from "./sns.js";

// 文字数の上限は欄ごとに違う(タイトル 100・説明 5000)。今の SnsService は上限をサービスに 1 つしか持てないので、まだ出さない(maxWeight を書かない)
export const YOUTUBE_SERVICE: SnsService = {
  id: "youtube",
  name: "YouTube",
  hosts: ["studio.youtube.com"],
  fields: [
    {
      key: "youtube_title",
      label: "タイトル",
      // Studio は動画のファイル名を先にタイトルへ入れるので、入れ替える
      selectors: ["#title-textarea #textbox", 'ytcp-social-suggestions-textbox#title-textarea [contenteditable="true"]'],
      replace: true,
    },
    {
      key: "youtube",
      label: "説明",
      selectors: ["#description-textarea #textbox", 'ytcp-social-suggestions-textbox#description-textarea [contenteditable="true"]'],
    },
  ],
  postLabel: "公開",
  openHint: "YouTube Studio で動画を選び、アップロードの画面の「詳細」を開いてから、もう一度押してください。",
};
