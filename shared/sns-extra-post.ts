// 追加の対応先と同じサイトの、短い投稿の画面。投稿の画面(dialog)の欄に、md の extra_post: の文を入れる。
// - サービス名は、このファイルの外(README・Issue・PR・リリースノートなど)に書かず「追加の対応先」と呼ぶ(AGENTS.md)
// - セレクタは、保存した画面の HTML で確かめた(2026-12-28)。同じクラスの欄が返信の画面にもあるので、返信の欄には当てない
// - 投稿のボタンは押さない。欄は textarea で、値を入れるだけ(Shift + Enter で投稿される設定があるので、キーは送らない)
// - 権限は増やさない。記事の編集画面とはホストが違い、ほかの SNS と同じく activeTab で今のタブにだけ入れる
import type { SnsService } from "./sns.js";

/** 1 つの投稿の上限(画面の「0/2000文字」) */
export const EXTRA_POST_MAX_WEIGHT = 2000;

const FIELD = ["#tweetInputModal textarea.tweetInput", '.log_detail > .tweetInputArea textarea.tweetInput:not([placeholder*="返信"])'];

export const EXTRA_POST_SERVICE: SnsService = {
  id: "extra-post",
  name: "libecity.com",
  color: "#2b4a6f",
  hosts: ["libecity.com"],
  // 同じホストにチャットなどもあるので、投稿の一覧の画面だけで使う
  pathPrefix: "/tweet",
  unlisted: true,
  fields: [{ key: "extra_post", label: "投稿の文", labelEn: "Post text", selectors: FIELD }],
  // 右上の自分のボタン。投稿の一覧にはほかの人のアイコンもあるので、このボタンの中だけを見る
  account: { icon: [".btn_mypage img.user_proficon"], name: [".btn_mypage .username"] },
  // 投稿の画面を開くボタン(アイコンだけで、文字も aria-label も無い)
  openPost: { ready: FIELD, dialogs: ['[role="dialog"]'], buttons: ["button.btn_tweetInput"] },
  postLabel: "つぶやく",
  openHint: "投稿の一覧の画面で、投稿の画面を開くボタン(右下のペンの印)を押してから、もう一度押してください。",
  openHintEn: "On the post list screen, press the button that opens the post screen (the pen mark at the bottom right), then try again.",
  maxWeight: EXTRA_POST_MAX_WEIGHT,
};
