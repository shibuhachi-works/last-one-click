// ショート動画の投稿(#258): Threads。Web の Threads で「新規スレッド」から開く投稿の画面(dialog)の欄に、md の threads: の文を入れる。
// - セレクタは、ほかのサービスの作り(dialog の中の contenteditable の textbox)から決めた。実機でまだ確かめていない。
//   当たらなかったら、実機で保存した画面の HTML から足す(古いものは消さない)
// - 返信の欄(dialog の外)には入れないよう、dialog の中だけを見る
// - 「投稿」は押さない(欄に入れる関数はクリックをしない)
import type { SnsService } from "./sns.js";

/** Threads の 1 つの投稿の上限(文字数) */
export const THREADS_MAX_WEIGHT = 500;

export const THREADS_SERVICE: SnsService = {
  id: "threads",
  name: "Threads",
  // threads.net から threads.com に移った。どちらの画面でも使えるようにする
  hosts: ["threads.com", "threads.net"],
  fields: [
    {
      key: "threads",
      label: "キャプション",
      selectors: ['div[role="dialog"] div[contenteditable="true"][role="textbox"]', 'div[role="dialog"] [contenteditable="true"]'],
    },
  ],
  // ログイン中のアカウント。Threads も Instagram と同じく、アイコンの alt が「<ユーザー名>のプロフィール写真」と見込む(実機でまだ確かめていない)。
  // 投稿の画面(dialog)の中の自分のアイコンを先に見る
  account: {
    icon: [
      'div[role="dialog"] img[alt$="のプロフィール写真"]',
      `div[role="dialog"] img[alt$="'s profile picture"]`,
      'img[alt$="のプロフィール写真"]',
      `img[alt$="'s profile picture"]`,
    ],
    nameFromIconAlt: ["のプロフィール写真", "'s profile picture"],
    namePrefix: "@",
  },
  postLabel: "投稿",
  openHint: "Threads で「新規スレッド」(「+」か「今なにしてる？」)を押して投稿の画面を開き、動画を選んでから、もう一度押してください。",
  maxWeight: THREADS_MAX_WEIGHT,
};
