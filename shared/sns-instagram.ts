// ショート動画の投稿(#258): Instagram。Web の「作成」で開く画面の、キャプションの段の欄に、md の instagram: の文を入れる
// - Instagram は自動の操作に厳しい。拡張は、人がボタンを押したときに 1 回だけ入れる(投稿・繰り返しはしない)
// - キャプションは 2026-12-02 に実機で入った(そのとき保存した画面の欄の aria-label は「キャプションを追加…」)
// - 設定のスイッチ(AI ラベル・「いいね！」数を隠す・コメントをオフ)は、md に書いたときだけ、md の値と違うものを safeClick で押す。
//   スイッチには決まった名前が無いので、同じ段の文字で選ぶ。セレクタは 2026-12-02 に保存した画面の HTML から取った。押す動きは実機でまだ確かめていない
// - 「作成」の画面は「切り取る」→「編集」→ キャプションの段に分かれている(v0.2.1 から)。入れ始めると今の段を見分けてその段の項目を入れ、
//   知らせ(バナー)の「次へ」を人が押すと、画面の「次へ」を safeClick で押して次の段の項目を入れる(INSTAGRAM_STEPS。「シェア」は押さない)。
//   比率(instagram_ratio)・カバー(instagram_cover)は 2026-12-09 に実機(日本語の画面)で入った。
//   段の見出し・「次へ」のセレクタは、公開されている画面の作りから推測したもので、実機の DOM でまだ確かめていない。当たらなければ、実機で確かめて足す(古いものは消さない)
import type { SnsService, SnsSteps } from "./sns.js";

/** 「作成」の画面(dialog)。見出し・「次へ」・比率の項目は、この中だけで探す */
export const INSTAGRAM_DIALOG = 'div[role="dialog"]';

/** キャプションの欄(キャプションの段の目印にも使う) */
export const INSTAGRAM_CAPTION_SELECTORS = [
  'div[role="dialog"] div[aria-label="キャプションを追加…"][contenteditable="true"]',
  'div[role="dialog"] div[aria-label="キャプションを入力…"][contenteditable="true"]',
  'div[role="dialog"] div[aria-label="Write a caption..."][contenteditable="true"]',
  'div[role="dialog"] div[contenteditable="true"][role="textbox"]',
];

/** 「切り取る」の段の、比率を選ぶ項目を出すボタン(svg の aria-label。押すときは、囲んでいるボタンを押す)。「切り取りを選択」は 2026-12-09 に実機で確かめた */
export const INSTAGRAM_CROP_BUTTON_SELECTORS = [
  'div[role="dialog"] svg[aria-label="切り取りを選択"]',
  'div[role="dialog"] svg[aria-label="Select crop"]',
  'div[role="dialog"] svg[aria-label="Select Crop"]',
  'div[role="dialog"] [role="button"][aria-label="切り取りを選択"]',
  'div[role="dialog"] [role="button"][aria-label="Select crop"]',
];

/** 「切り取る」の比率。値 → 項目のボタンの文字(日本語と英語)。日本語の「元の比率」「1:1」「9:16」「16:9」は 2026-12-09 に実機で確かめた(文字のあとにアイコンの名前が続く) */
export const INSTAGRAM_RATIOS: Record<string, string[]> = {
  元の比率: ["元の比率", "オリジナル", "Original"],
  "1:1": ["1:1"],
  "9:16": ["9:16"],
  "16:9": ["16:9"],
};

/** 「編集」の段の、カバー(サムネイル)の画像を入れるファイルの欄。動画を足す欄(accept に video がある)には入れない。2026-12-09 に実機で入った */
export const INSTAGRAM_COVER_SELECTORS = [
  'div[role="dialog"] input[type="file"][accept*="image"]:not([accept*="video"])',
];

/** 段の見分け方と、画面の「次へ」。推測(見出しの文字・「次へ」の文字は、日本語と英語の両方で探す) */
export const INSTAGRAM_STEPS: SnsSteps = {
  scope: [INSTAGRAM_DIALOG],
  headingSelectors: ["h1", "h2", '[role="heading"]'],
  screens: [
    { id: "crop", label: "切り取る", labelEn: "Crop", headings: ["切り取る", "Crop"], selectors: INSTAGRAM_CROP_BUTTON_SELECTORS, keys: ["instagram_ratio"] },
    {
      id: "edit",
      label: "編集",
      labelEn: "Edit",
      headings: ["編集", "Edit"],
      // 「カバー写真」の段の、カバーの画像の欄
      selectors: INSTAGRAM_COVER_SELECTORS,
      keys: ["instagram_cover"],
    },
    {
      id: "caption",
      label: "キャプション",
      labelEn: "Caption",
      // 見出し(「新規投稿を作成」など)は動画を選ぶ前の画面と同じことがあるので使わず、キャプションの欄で見分ける
      headings: [],
      selectors: INSTAGRAM_CAPTION_SELECTORS,
      keys: ["instagram", "instagram_ai_label", "instagram_hide_likes", "instagram_comments_off"],
      last: true,
    },
  ],
  next: { selectors: ['div[role="dialog"] div[role="button"]', 'div[role="dialog"] button'], text: ["次へ", "Next"] },
  forbid: ["シェア", "Share", "投稿", "公開"],
};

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
      labelEn: "Caption",
      // 「作成」の画面(dialog)の中の、Lexical の欄。当たらなければ、実機で確かめて足す(古いものは消さない)
      selectors: INSTAGRAM_CAPTION_SELECTORS,
    },
  ],
  settings: [
    // 「詳細設定」「アクセシビリティ」を開かなくても、スイッチは画面の中にある(保存した HTML で確かめた)
    { key: "instagram_ai_label", label: "AI ラベル", labelEn: "AI label", kind: "switch", selectors: ['div[role="dialog"] input[role="switch"]'], rowText: ["AIラベルを追加", "Add AI label"] },
    {
      key: "instagram_hide_likes",
      label: "「いいね！」数と閲覧数を隠す",
      labelEn: "Hide like and view counts",
      kind: "switch",
      selectors: ['div[role="dialog"] input[role="switch"]'],
      rowText: ["「いいね！」数と閲覧数を非表示にする", "Hide like and view counts"],
    },
    {
      key: "instagram_comments_off",
      label: "コメントをオフ",
      labelEn: "Turn off commenting",
      kind: "switch",
      selectors: ['div[role="dialog"] input[role="switch"]'],
      rowText: ["コメントをオフにする", "Turn off commenting"],
    },
    // 「切り取る」の段の比率(v0.2.1 から)。「切り取りを選択」で出る項目から、md の値の文字のものを押す
    {
      key: "instagram_ratio",
      label: "比率",
      labelEn: "Aspect ratio",
      kind: "menu",
      trigger: INSTAGRAM_CROP_BUTTON_SELECTORS,
      scope: [INSTAGRAM_DIALOG],
      options: INSTAGRAM_RATIOS,
      aliases: { original: "元の比率", オリジナル: "元の比率" },
    },
    // 「編集」の段のカバー(v0.2.1 から)。md からの相対パスの画像を、ファイルの欄に入れる(ファイルを選ぶ画面は開かない)
    { key: "instagram_cover", label: "カバー", labelEn: "Cover", kind: "image", selectors: INSTAGRAM_COVER_SELECTORS },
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
  postLabelEn: "Share",
  openHint: "「作成」から動画を選び、「切り取る」・「編集」・キャプションの画面のどれかを開いてから、もう一度押してください。",
  openHintEn: "Choose a video from \"Create\", open the crop, edit or caption screen, then try again.",
  maxWeight: INSTAGRAM_MAX_WEIGHT,
  steps: INSTAGRAM_STEPS,
};
