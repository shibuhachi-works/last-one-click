// ショート動画の投稿(#258): Instagram。Web の「作成」で開く画面の、キャプションの段の欄に、md の instagram: の文を入れる
// - Instagram は自動の操作に厳しい。拡張は、人がボタンを押したときに 1 回だけ入れる(投稿・繰り返しはしない)
// - キャプションは 2026-12-02 に実機で入った(そのとき保存した画面の欄の aria-label は「キャプションを追加…」)
// - 設定のスイッチ(AI ラベル・「いいね！」数を隠す・コメントをオフ)は、md に書いたときだけ、md の値と違うものを safeClick で押す。
//   スイッチには決まった名前が無いので、同じ段の文字で選ぶ。セレクタは 2026-12-02 に保存した画面の HTML から取った。押す動きは実機でまだ確かめていない
import type { SnsService } from "./sns.js";

/** Instagram のキャプションの上限(文字数) */
export const INSTAGRAM_MAX_WEIGHT = 2200;

export const INSTAGRAM_SERVICE: SnsService = {
  id: "instagram",
  name: "Instagram",
  color: "linear-gradient(90deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)",
  hosts: ["instagram.com"],
  fields: [
    {
      key: "instagram",
      label: "キャプション",
      // 「作成」の画面(dialog)の中の、Lexical の欄。当たらなければ、実機で確かめて足す(古いものは消さない)
      selectors: [
        'div[role="dialog"] div[aria-label="キャプションを追加…"][contenteditable="true"]',
        'div[role="dialog"] div[aria-label="キャプションを入力…"][contenteditable="true"]',
        'div[role="dialog"] div[aria-label="Write a caption..."][contenteditable="true"]',
        'div[role="dialog"] div[contenteditable="true"][role="textbox"]',
      ],
    },
  ],
  settings: [
    // 「詳細設定」「アクセシビリティ」を開かなくても、スイッチは画面の中にある(保存した HTML で確かめた)
    { key: "instagram_ai_label", label: "AI ラベル", kind: "switch", selectors: ['div[role="dialog"] input[role="switch"]'], rowText: ["AIラベルを追加", "Add AI label"] },
    {
      key: "instagram_hide_likes",
      label: "「いいね！」数と閲覧数を隠す",
      kind: "switch",
      selectors: ['div[role="dialog"] input[role="switch"]'],
      rowText: ["「いいね！」数と閲覧数を非表示にする", "Hide like and view counts"],
    },
    {
      key: "instagram_comments_off",
      label: "コメントをオフ",
      kind: "switch",
      selectors: ['div[role="dialog"] input[role="switch"]'],
      rowText: ["コメントをオフにする", "Turn off commenting"],
    },
  ],
  // ログイン中のアカウント。アイコンの alt が「<ユーザー名>のプロフィール写真」。保存した画面の HTML では、「作成」の画面(dialog)の中に自分のアイコンがある。
  // フィードにはほかの人のアイコンもあるので、dialog の中だけを見る(無ければ出さない)
  account: {
    icon: ['div[role="dialog"] img[alt$="のプロフィール写真"]', `div[role="dialog"] img[alt$="'s profile picture"]`],
    nameFromIconAlt: ["のプロフィール写真", "'s profile picture"],
    // 「作成」の画面でないとき(フィードなど)は、ページに埋め込まれたログイン中の本人の情報(PolarisViewer)から読む。保存した画面の HTML で確かめた
    fromJsonEntry: { selector: 'script[type="application/json"]', entry: "PolarisViewer", nameKey: "username", iconKey: "profile_pic_url" },
    namePrefix: "@",
  },
  postLabel: "シェア",
  openHint: "「作成」から動画を選び、キャプション(キャプションを入力)の画面まで進めてから、もう一度押してください。",
  maxWeight: INSTAGRAM_MAX_WEIGHT,
};
