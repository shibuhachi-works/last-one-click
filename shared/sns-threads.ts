// ショート動画の投稿(#258): Threads。Web の Threads で「新規スレッド」から開く投稿の画面(dialog)の欄に、md の threads: の文を入れる。
// - セレクタは、ほかのサービスの作り(dialog の中の contenteditable の textbox)から決めた。実機でまだ確かめていない。
//   当たらなかったら、実機で保存した画面の HTML から足す(古いものは消さない)
// - 返信の欄(dialog の外)には入れないよう、dialog の中だけを見る
// - 「投稿」は押さない(欄に入れる関数はクリックをしない)。投稿の画面が開いていなければ、先に「新しいスレッド」を押して開く(openPost)
import type { SnsService } from "./sns.js";

/** Threads の 1 つの投稿の上限(文字数) */
export const THREADS_MAX_WEIGHT = 500;

/** 投稿の画面(dialog)の中の欄 */
const CAPTION = ['div[role="dialog"] div[contenteditable="true"][role="textbox"]', 'div[role="dialog"] [contenteditable="true"]'];

export const THREADS_SERVICE: SnsService = {
  id: "threads",
  name: "Threads",
  color: "#101010",
  // threads.net から threads.com に移った。どちらの画面でも使えるようにする
  hosts: ["threads.com", "threads.net"],
  fields: [
    {
      key: "threads",
      label: "キャプション",
      labelEn: "Post text",
      selectors: CAPTION,
    },
  ],
  // ログイン中のアカウント。2026-12-04 に保存した「新規スレッド」の画面の HTML で、投稿の画面(dialog)の中の自分のアイコンの alt が
  // 「<ユーザー名>のプロフィール写真」だった。タイムラインにはほかの人のアイコンもあるので、dialog の中だけを見る。
  // 投稿の画面が無いとき(ホームなど)は、ページに埋め込まれたログイン中の本人の情報(JSON の viewer)から読む
  account: {
    icon: ['div[role="dialog"] img[alt$="のプロフィール写真"]', `div[role="dialog"] img[alt$="'s profile picture"]`],
    nameFromIconAlt: ["のプロフィール写真", "'s profile picture"],
    fromJsonObject: { selector: 'script[type="application/json"]', key: "viewer", nameKey: "username", iconKey: "profile_picture_url" },
    namePrefix: "@",
  },
  settings: [
    {
      // アンケート。投稿の画面(dialog)の「アンケートを追加」で、選択肢の欄(はい・いいえ・別の選択肢を追加)が出て、入れると次の欄が出る。
      // セレクタは、実機で保存した画面の HTML で確かめた(2026-12-20)。ボタンは dialog の中の role="button"・aria-label="アンケートを追加"、
      // 欄は placeholder が はい・いいえ・別の選択肢を追加 の input(maxlength 25)。英語の名前は確かめていない。当たらなくなったら、保存した HTML から足す
      key: "threads_poll",
      label: "アンケート",
      labelEn: "Poll",
      kind: "poll",
      trigger: [
        'div[role="dialog"] [aria-label="アンケートを追加"]',
        'div[role="dialog"] [aria-label="アンケート"]',
        'div[role="dialog"] [aria-label="Add a poll"]',
        'div[role="dialog"] [aria-label="Poll"]',
      ],
      inputs: [
        'div[role="dialog"] input[placeholder="はい"], div[role="dialog"] input[placeholder="いいえ"], div[role="dialog"] input[placeholder="別の選択肢を追加"]',
        'div[role="dialog"] input[placeholder="Yes"], div[role="dialog"] input[placeholder="No"], div[role="dialog"] input[placeholder="Add another option"]',
      ],
      minChoices: 2,
      maxChoices: 4,
      maxLength: 25,
    },
  ],
  // 左の列の「新しいスレッド」。2026-12-28 に保存した「アクティビティ」の画面の HTML で確かめた。広い画面では文字、狭い画面では aria-label に
  // 同じ名前があり、どちらか片方だけが見える。英語の名前は確かめていない。返信・引用のボタンには当たらないよう、文字が全部同じものだけを押す
  openPost: {
    ready: CAPTION,
    dialogs: ['[role="dialog"]'],
    buttons: ['[role="button"]'],
    text: ["新しいスレッド", "新規スレッド", "New thread"],
  },
  postLabel: "投稿",
  postLabelEn: "Post",
  // 投稿の画面の右下の「投稿」に知らせが重なるので、入れ終えた知らせはたたんで出す(印を押すと開く)
  resultCollapsed: true,
  openHint: "Threads で「新しいスレッド」(「+」か「今なにしてる？」)を押して投稿の画面を開き、動画を選んでから、もう一度押してください。",
  openHintEn: "In Threads, press \"New thread\" (\"+\" or \"What's new?\") to open the post screen, choose the video, then try again.",
  maxWeight: THREADS_MAX_WEIGHT,
};
