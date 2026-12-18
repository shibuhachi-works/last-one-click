// ショート動画の投稿(#258): YouTube。YouTube Studio のアップロードの画面(「詳細」)の、タイトルと説明の欄に、md の youtube_title:・youtube: の文を入れる。
// タイトル・説明のセレクタは、2026-12-02 に実機で入ることを確かめた。
// タグ・ラジオボタン(子ども向けか・年齢制限・有料プロモーション・AI の使用・ショート リミックス)のセレクタは、
// 2026-12-02 にメンテナーが保存した「詳細」の画面の HTML から取った(ラジオボタンは name で選ぶ)。押す・入れる動きは実機でまだ確かめていない。
// 当たらなかったら、実機で確かめて足す(古いものは消さない)
import type { SnsService } from "./sns.js";

const radio = (name: string) => [`tp-yt-paper-radio-button[name="${name}"]`];

/** 「詳細」のタイトルの欄 */
const YOUTUBE_TITLE_SELECTORS = ["#title-textarea #textbox", 'ytcp-social-suggestions-textbox#title-textarea [contenteditable="true"]'];
/** 左の欄のチャンネル名と画像(動画のページでは、動画のタイトルとサムネイルになる) */
const YOUTUBE_DRAWER_NAME = "ytcp-navigation-drawer #entity-name";
const YOUTUBE_DRAWER_IMG = "ytcp-navigation-drawer img";

// 文字数の上限は欄ごとに違う(タイトル 100・説明 5000)。今の SnsService は上限をサービスに 1 つしか持てないので、まだ出さない(maxWeight を書かない)
export const YOUTUBE_SERVICE: SnsService = {
  id: "youtube",
  name: "YouTube",
  color: "#ff0000",
  hosts: ["studio.youtube.com"],
  fields: [
    {
      key: "youtube_title",
      label: "タイトル",
      labelEn: "Title",
      // Studio は動画のファイル名を先にタイトルへ入れるので、入れ替える
      selectors: YOUTUBE_TITLE_SELECTORS,
      replace: true,
    },
    {
      key: "youtube",
      label: "説明",
      labelEn: "Description",
      selectors: ["#description-textarea #textbox", 'ytcp-social-suggestions-textbox#description-textarea [contenteditable="true"]'],
    },
  ],
  settings: [
    // 「すべて表示」の中のタグの欄(ytcp-chip-bar)。1 つずつ入れて Enter で確定する
    { key: "youtube_tags", label: "タグ", labelEn: "Tags", kind: "tags", selectors: ["#tags-container input#text-input", "ytcp-free-text-chip-bar input#text-input"] },
    {
      key: "youtube_kids",
      label: "子ども向けか",
      labelEn: "Made for kids",
      kind: "choice",
      choices: { はい: radio("VIDEO_MADE_FOR_KIDS_MFK"), いいえ: radio("VIDEO_MADE_FOR_KIDS_NOT_MFK") },
    },
    {
      key: "youtube_age_restriction",
      label: "年齢制限",
      labelEn: "Age restriction",
      kind: "choice",
      choices: { はい: radio("VIDEO_AGE_RESTRICTION_SELF"), いいえ: radio("VIDEO_AGE_RESTRICTION_NONE") },
      // ラジオボタンは「年齢制限(詳細設定)」の枠にたたまれていて、そのままでは見えない(2026-12-09 に実機で)。
      // 枠の見出し(h3#age-restriction-label)を囲むボタンを押して開く
      reveal: ["button:has(#age-restriction-label)"],
    },
    {
      key: "youtube_paid_promotion",
      label: "有料プロモーション",
      labelEn: "Paid promotion",
      kind: "choice",
      choices: { はい: radio("VIDEO_PAID_PRODUCT_PLACEMENT_NOTIFY"), いいえ: radio("VIDEO_PAID_PRODUCT_PLACEMENT_NO") },
    },
    {
      key: "youtube_ai",
      label: "AI の使用",
      labelEn: "Altered content",
      kind: "choice",
      choices: { はい: radio("VIDEO_HAS_ALTERED_CONTENT_YES"), いいえ: radio("VIDEO_HAS_ALTERED_CONTENT_NO") },
    },
    {
      key: "youtube_remix",
      label: "ショート リミックス",
      labelEn: "Shorts remixing",
      kind: "choice",
      choices: {
        動画と音声: radio("REMIX_SOURCE_OPTION_OPT_IN"),
        音声のみ: radio("REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS"),
      },
      // 英語でも書ける(video_and_audio・audio_only。大文字・小文字、「_」「-」・空白のちがいは問わない)
      aliases: { "video and audio": "動画と音声", "audio only": "音声のみ" },
    },
    // 動画の言語。「すべて表示」の中の「言語と字幕の認定」の「動画の言語」のプルダウン(ytcp-form-language-input の ytcp-dropdown-trigger)を開き、
    // 出た一覧(tp-yt-paper-listbox の項目)から、md の言語の Studio に出る名前(日本語・英語の画面)と同じ項目を押す。
    // 「字幕の認定」は法的な意味のある選択なので入れない。
    // セレクタは 2026-12-17 にメンテナーが保存した「詳細」の画面(プルダウンと開いた一覧)の HTML から取った。押す動きは実機でまだ確かめていない
    {
      key: "youtube_language",
      label: "動画の言語",
      labelEn: "Video language",
      kind: "language",
      // 再生リストを作るダイアログ(ytcp-playlist-creation-dialog)にも、再生リストのタイトルと説明の言語の ytcp-form-language-input がある
      // (2026-12-17 に保存した実機の HTML)。それを押さないよう、アップロードのダイアログと動画の「詳細」の中だけで探す
      trigger: [
        "ytcp-uploads-dialog ytcp-form-language-input ytcp-dropdown-trigger",
        "ytcp-video-metadata-editor ytcp-form-language-input ytcp-dropdown-trigger",
        "ytcp-uploads-dialog #language-input ytcp-dropdown-trigger",
      ],
      // 一覧は ytcp-text-menu の tp-yt-paper-listbox(aria-label が「動画の言語」)。項目の tp-yt-paper-item の test-id が言語コード(2026-12-17 の実機)
      scope: [
        'ytcp-text-menu tp-yt-paper-listbox[aria-label="動画の言語"]',
        'ytcp-text-menu tp-yt-paper-listbox[aria-label="Video language"]',
        "ytcp-text-menu tp-yt-paper-listbox",
      ],
    },
    // サムネイル。「詳細」の「サムネイル」の「ファイルをアップロード」が開くファイルの欄(ytcp-thumbnail-uploader の input#file-loader。隠れている)に、
    // md の youtube_thumbnail に書いた画像を入れる(ファイルを選ぶ画面は開かない)。ショートでも出る(推奨は 9:16・JPG か PNG)。
    // セレクタは 2026-12-07 にメンテナーが保存した、ショートの「詳細」の画面の HTML から取った。入れる動きは実機でまだ確かめていない
    {
      key: "youtube_thumbnail",
      label: "サムネイル",
      labelEn: "Thumbnail",
      kind: "image",
      selectors: ['ytcp-thumbnail-uploader input#file-loader[type="file"]', 'ytcp-video-thumbnail-editor input[type="file"]'],
    },
    // 再生リスト。「詳細」の「再生リスト」の「選択」で開くダイアログ(ytcp-playlist-dialog)のチェックボックスから、名前の同じものを選び、「完了」を押す。
    // セレクタは 2026-12-07 にメンテナーが保存した「詳細」の画面の HTML から取った。押す動きは実機でまだ確かめていない。
    // 新しい再生リストは作らない(名前が無ければ知らせる)。もう入っている再生リストは外さない
    {
      key: "youtube_playlists",
      label: "再生リスト",
      labelEn: "Playlists",
      kind: "checklist",
      trigger: ["ytcp-video-metadata-playlists ytcp-dropdown-trigger"],
      dialog: ["ytcp-playlist-dialog tp-yt-paper-dialog#dialog"],
      done: { selectors: ["ytcp-playlist-dialog .done-button button", "ytcp-playlist-dialog .done-button"], text: ["完了", "Done"] },
    },
  ],
  // 有料プロモーション・AI の使用・タグなどは「すべて表示」の中にある。たたまれていると、押しても YouTube の値に入らなかった(2026-12-02 に実機で)。
  // ボタンは保存した HTML の ytcp-video-metadata-editor の #toggle-button(開いているときの文字は「折りたたむ」)
  expand: { label: "すべて表示", labelEn: "Show more", selectors: ["ytcp-video-metadata-editor #toggle-button", "#toggle-button"], collapsedText: ["すべて表示", "Show more", "Showmore"] },
  // ログイン中のチャンネル(左の欄のチャンネル名と、右上のアイコン)。保存した画面の HTML から取った。
  // 動画のページ(/video/<ID>/…)では、左の欄が動画の欄になり、#entity-name に動画のタイトルが出る(2026-12-11 に実機で、ポップアップのアイコンの横に動画のタイトルが出た)。
  // そのページでは左の欄から読まない(名前は出さず、右上のアイコンだけを出す)。念のため、タイトルの欄と同じ文字も名前にしない
  account: {
    name: [YOUTUBE_DRAWER_NAME],
    icon: ["#avatar-btn img", YOUTUBE_DRAWER_IMG],
    skipOnPaths: { paths: ["^/video/"], selectors: [YOUTUBE_DRAWER_NAME, YOUTUBE_DRAWER_IMG] },
    nameNotSameAs: YOUTUBE_TITLE_SELECTORS,
    // 動画のページでは左の欄にチャンネル名が無いので、ページに埋め込まれた、開いているチャンネルの情報から読む
    fromCallArg: { selector: "script", marker: "chunkedPrefetchResolvers", nameKey: "title", idKey: "channelId", sameIdAs: "CHANNEL_ID" },
  },
  postLabel: "公開",
  postLabelEn: "Publish",
  openHint: "YouTube Studio で動画を選び、アップロードの画面の「詳細」を開いてから、もう一度押してください。",
  openHintEn: "In YouTube Studio, choose the video and open \"Details\" on the upload screen, then try again.",
};
