// ショート動画の投稿(#258): TikTok。TikTok Studio のアップロードの画面の「キャプション」の欄に、md の tiktok: の文を入れる
// - TikTok は自動の操作に厳しい。拡張は、人がボタンを押したときに 1 回だけ欄に文字を入れる。クリック・投稿はしない(「投稿」は人が押す)
// - 動画を選ぶと、TikTok がキャプションの欄に動画のファイル名を先に入れるので、replace: true で入れ替える。
//   そのため、欄にもう文字があれば(人が書いた文も)md の文に入れ替わる
import type { SnsService } from "./sns.js";

/** TikTok のキャプションの上限(文字数) */
export const TIKTOK_MAX_WEIGHT = 4000;

export const TIKTOK_SERVICE: SnsService = {
  id: "tiktok",
  name: "TikTok",
  hosts: ["tiktok.com"],
  fields: [
    {
      key: "tiktok",
      label: "キャプション",
      // Draft.js の欄。2026-12-02 に実機で、先に入っていた動画のファイル名が md の文に入れ替わることを確かめた(当たらなくなったら、画面を見てここに足す。古いものは消さない)
      selectors: [
        '[data-e2e="caption_container"] [contenteditable="true"]',
        '.caption-editor [contenteditable="true"]',
        'div.public-DraftEditor-content[contenteditable="true"]',
      ],
      replace: true,
    },
  ],
  postLabel: "投稿",
  openHint: "TikTok Studio のアップロードの画面(「アップロード」)を開いて動画を選び、キャプションの欄が出てから、もう一度押してください。",
  maxWeight: TIKTOK_MAX_WEIGHT,
};
