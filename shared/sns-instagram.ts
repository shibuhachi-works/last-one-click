// ショート動画の投稿(#258): Instagram。Web の「作成」で開く画面の、キャプションの段の欄に、md の instagram: の文を入れる
// - Instagram は自動の操作に厳しい。拡張は、人がボタンを押したときに 1 回だけ文を入れる(クリック・投稿・繰り返しはしない)
import type { SnsService } from "./sns.js";

/** Instagram のキャプションの上限(文字数) */
export const INSTAGRAM_MAX_WEIGHT = 2200;

export const INSTAGRAM_SERVICE: SnsService = {
  id: "instagram",
  name: "Instagram",
  hosts: ["instagram.com"],
  fields: [
    {
      key: "instagram",
      label: "キャプション",
      // 「作成」の画面(dialog)の中の、Lexical の欄。実機ではまだ確かめていない(推測)。当たらなければ、実機で確かめて足す
      selectors: [
        'div[role="dialog"] div[aria-label="キャプションを入力…"][contenteditable="true"]',
        'div[role="dialog"] div[aria-label="Write a caption..."][contenteditable="true"]',
        'div[role="dialog"] div[contenteditable="true"][role="textbox"]',
      ],
    },
  ],
  postLabel: "シェア",
  openHint: "「作成」から動画を選び、キャプション(キャプションを入力)の画面まで進めてから、もう一度押してください。",
  maxWeight: INSTAGRAM_MAX_WEIGHT,
};
