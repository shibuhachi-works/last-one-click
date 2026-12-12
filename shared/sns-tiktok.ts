// ショート動画の投稿(#258): TikTok。TikTok Studio のアップロードの画面の「キャプション」の欄に、md の tiktok: の文を入れる
// - TikTok は自動の操作に厳しい。拡張は、人がボタンを押したときに 1 回だけ入れる。投稿・繰り返しはしない(「投稿」は人が押す)
// - 設定(ユーザーに許可する項目のチェックボックス・AI 生成コンテンツ・視聴者制限のスイッチ)は、md に書いたときだけ、md の値と違うものを safeClick で押す。
//   セレクタは 2026-12-02 に保存したアップロードの画面の HTML から取った(data-e2e の入れ物の中を、同じ段の文字で見分ける)。押す動きは実機でまだ確かめていない。
//   投稿コンテンツを開示はスイッチと、オンにすると出る「あなたのブランド」のチェックだけ入れる(2026-12-08 に保存した画面から取った)。
//   公開範囲(一覧から選ぶ)・投稿のタイミング(予約投稿はやらない)は入れない
// - 動画を選ぶと、TikTok がキャプションの欄に動画のファイル名を先に入れるので、replace: true で入れ替える。
//   そのため、欄にもう文字があれば(人が書いた文も)md の文に入れ替わる
import type { SnsService } from "./sns.js";

/** 「ユーザーに許可する項目」のチェックボックス */
const PERM = '[data-e2e="user_perm_container"] input[type="checkbox"]';
/**
 * 「さらに表示」で出るスイッチ。同じ段の文字(rowText)で見分ける。
 * 保存した実機の画面の HTML では、スイッチは advanced_settings_container(「さらに表示」のボタンの入れ物)の外にあり、
 * 入れ物の中だけを探していたので見つからなかった(2026-12-05)。画面の全体から探す
 */
const ADVANCED_SWITCH = ['input[role="switch"]'];

/** TikTok のキャプションの上限(文字数) */
export const TIKTOK_MAX_WEIGHT = 4000;

export const TIKTOK_SERVICE: SnsService = {
  id: "tiktok",
  name: "TikTok",
  color: "linear-gradient(90deg,#25f4ee,#fe2c55)",
  hosts: ["tiktok.com"],
  fields: [
    {
      key: "tiktok",
      label: "キャプション",
      labelEn: "Caption",
      // Draft.js の欄。2026-12-02 に実機で、先に入っていた動画のファイル名が md の文に入れ替わることを確かめた(当たらなくなったら、画面を見てここに足す。古いものは消さない)
      selectors: [
        '[data-e2e="caption_container"] [contenteditable="true"]',
        '.caption-editor [contenteditable="true"]',
        'div.public-DraftEditor-content[contenteditable="true"]',
      ],
      replace: true,
    },
  ],
  settings: [
    { key: "tiktok_allow_comments", label: "コメントを許可", labelEn: "Allow comments", kind: "switch", selectors: [PERM], rowText: ["コメント", "Comment"] },
    { key: "tiktok_allow_reuse", label: "コンテンツの再利用を許可", labelEn: "Allow reuse of content", kind: "switch", selectors: [PERM], rowText: ["コンテンツの再利用", "Reuse of content"] },
    { key: "tiktok_allow_remix", label: "リミックスを許可", labelEn: "Allow remix", kind: "switch", selectors: [PERM], rowText: ["リミックス", "Remix"] },
    { key: "tiktok_ai_label", label: "AI 生成コンテンツ", labelEn: "AI-generated content", kind: "switch", selectors: ADVANCED_SWITCH, rowText: ["AI生成コンテンツ", "AI-generated content"] },
    { key: "tiktok_age_restriction", label: "視聴者制限(18 歳以上)", labelEn: "Audience controls (18+)", kind: "switch", selectors: ADVANCED_SWITCH, rowText: ["視聴者制限", "Audience controls"] },
    // 「投稿コンテンツを開示」のスイッチと、オンにすると下に出る「あなたのブランド」のチェックボックス(2026-12-08 に保存した、オンの状態の画面の HTML から取った)。
    // 開示を先に入れる(チェックボックスは開示がオンのときだけ出る)。「ブランドコンテンツ」は保存した画面に無かったので入れない
    { key: "tiktok_disclose", label: "投稿コンテンツを開示", labelEn: "Disclose post content", kind: "switch", selectors: ADVANCED_SWITCH, rowText: ["投稿コンテンツを開示", "Disclose post content"] },
    { key: "tiktok_your_brand", label: "あなたのブランド", labelEn: "Your brand", kind: "switch", selectors: ['input[type="checkbox"]:not([role="switch"])'], rowText: ["あなたのブランド", "Your brand"], absentIsOff: true },
  ],
  // 許可する項目などは「さらに表示」の中にある。ボタンは保存した HTML の advanced_settings_container の .more-btn(開いているときの文字は「折りたたみ表示」)。
  // たたまれているときの文字は実機でまだ確かめていない
  expand: { label: "さらに表示", labelEn: "Show more", selectors: ['[data-e2e="advanced_settings_container"] .more-btn'], collapsedText: ["さらに表示", "Show more", "Showmore"] },
  // ログイン中のアカウント(右上のアイコンと、動画の見本に出る名前)。保存した画面の HTML から取った
  // ログイン中のアカウント。アイコンは右上(2026-12-03 に実機で出た)。名前は動画の見本に出るまで画面に無いので、
  // ページに埋め込まれたログイン中のユーザーの情報(script#__Creator_Center_Context__ の nickName)から読む。保存した画面の HTML で確かめた
  account: {
    name: [".username-container .username"],
    nameFromJson: { selector: "script#__Creator_Center_Context__", keys: ["nickName", "uniqueId", "uid"] },
    icon: ['[data-tt="components_Avatar_AvatarImg"]', ".avatar-container img.avatar"],
  },
  postLabel: "投稿",
  postLabelEn: "Post",
  openHint: "TikTok Studio のアップロードの画面(「アップロード」)を開いて動画を選び、キャプションの欄が出てから(設定は「さらに表示」も開いてから)、もう一度押してください。",
  openHintEn: "Open the TikTok Studio upload screen (\"Upload\") and choose the video. Once the caption field shows (and, for settings, after opening \"Show more\"), try again.",
  maxWeight: TIKTOK_MAX_WEIGHT,
};
