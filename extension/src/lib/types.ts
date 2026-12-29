import type { SnsPlan } from "./sns-run";
/** popup → content script に渡す、組み立て済みの記事 */
export type ArticlePayload = {
  title: string;
  hashtags: string[];
  magazine?: string;
  /** 有料記事の価格(円)。あれば公開設定で「有料」を選んで入れる。無ければ記事タイプに触らない */
  price?: number;
  /** 本文の「ここから有料」の印の直前のブロックの文字。あれば「有料エリア設定」で、そのすぐ下にラインを引く */
  paywallAnchor?: string;
  /**
   * 記事が指定した note のアカウントの ID(front matter の note_account。#102)。
   * あれば、工程を始める前にログイン中のアカウントと比べ、違えば何も入れずに止める。無ければ比べない
   */
  noteAccount?: string;
  /** front matter の note_url(書き換える記事の URL。#174) */
  noteUrl?: string;
  /** front matter の summary・category。note には入れない(追加の対応先の編集画面でだけ使う) */
  summary?: string;
  category?: string;
  /** front matter の「外部公開」「読了目安時間」。note には入れない */
  publishScope?: "public" | "limited";
  readingTime?: boolean;
  /** note に貼り付ける HTML */
  html: string;
  /** base64 で持ち回る(chrome.storage に入れるため) */
  thumbnail?: { name: string; mimeType: string; base64: string };
  /** 作成時刻。古すぎる pending を無視するため */
  createdAt: number;
  /**
   * ポップアップが開いたタブの ID。content script は自分のタブがこれと一致するときだけ動く。
   * タブを開く前に保存するので、最初は null。開いた直後に埋める
   */
  tabId: number | null;
  /**
   * 本文の確認を飛ばして公開設定まで一気に進むか。
   * false(既定)なら、タイトル・本文・見出し画像を入れたところで止まり、バナーの「公開設定を入れる」を待つ
   */
  skipBodyReview: boolean;
  /**
   * 開いている記事の編集画面を書き換えるとき(#174)、その記事の ID。無ければ新しい下書きを作る(今までどおり)。
   * あれば、今の本文を消してから入れ、公開設定(ハッシュタグ・マガジン・価格・有料ライン)には進まない
   */
  rewriteKey?: string;
  /** 本文の先頭に note の目次を入れるか(「記事の先頭に目次を入れる」のチェック) */
  insertToc: boolean;
  /** URL だけの行を note の埋め込み(カード)にするか(「URL だけの行を埋め込みにする」のチェック) */
  embedUrls: boolean;
  /** 本文の画像。本文の中の目印(［画像1・ab12: image1.png］。ab12 は変換のたびに変わる印)の位置に、この画像を貼り付ける(#51) */
  /** caption は md で ![説明](image1.png "キャプション") と書いたときの「キャプション」。note の画像のキャプションに入れる */
  images?: { marker: string; name: string; mimeType: string; base64: string; caption?: string }[];
  /** 表を箇条書きに書き換えた数(#227)。0 なら無い。バナーの結果に「表を箇条書きにしました(n つ)」と出す */
  tableLists?: number;
  /** 本文の画像で、入れられなかったもの(上限・見つからない・大きすぎる)の知らせ。バナーに出す */
  imageNotes?: string[];
};

/** selectors/note.json の形(検査は shared/selectors-schema.ts) */
import type { SelectorsJson } from "../../../shared/selectors-schema";
import type { CurrentUser } from "../../../shared/current-user";
import type { ExtraSiteAccount, ExtraSiteArticle } from "../../../shared/extra-site";
export type Selectors = SelectorsJson;

/** popup ⇄ content script ⇄ service worker のメッセージ */
export type Message =
  | { type: "diagnose" }
  | { type: "whoami" }
  | { type: "selectors" }
  | { type: "account" }
  /** popup → note の content script(#174)。開いている記事のタイトルを読む(書き換える前の確かめに出す) */
  | { type: "noteArticle" }
  /** popup → note の content script(#174)。このタブ向けの pending(書き換え)を読んで、入れ始める */
  | { type: "noteRewrite" }
  /** popup → 追加の対応先の content script(#120)。今開いているタブに下書きを入れる。notes は入らない書き方の知らせ */
  | { type: "extraSiteFill"; article: ExtraSiteArticle; notes: string[] }
  /** popup → service worker。新しいタブで新規記事のエディタを開き、開いたら extraSiteFill を送る(note と同じく、別のページからも作れるように) */
  | { type: "extraSiteOpenAndFill"; article: ExtraSiteArticle; notes: string[] }
  /** service worker → 追加の対応先の content script。エディタが開かなかったときなどの知らせを、そのページに出す */
  | { type: "extraSiteNotice"; text: string; kind: "info" | "warn" | "error" }
  /** popup → 追加の対応先の content script。ページに出ているログイン中のアカウントを読む(問い合わせはしない) */
  | { type: "extraSiteAccount" }
  /** popup → service worker。ショート動画の投稿(#258)の、SNS の投稿画面のタブに入れる。ポップアップは返事を受けたら閉じる(結果はページの知らせに出す) */
  | { type: "snsFill"; plan: SnsPlan };
/** 追加の対応先のアカウントの答え。読めなければ account は null。画面に出すだけで、保存しない */
export type ExtraSiteAccountResponse = { account: ExtraSiteAccount | null };
/** 追加の対応先の content script の返事。入れ始めたら ok(入れ終わるのは待たない。結果はページのバナーに出す) */
export type ExtraSiteFillResponse = { ok: true } | { ok: false; error: string };
/** snsFill の返事。ok なら、そのタブに入れ始めた(知らせを出した) */
export type SnsFillResponse = { ok: true } | { ok: false; error: string };
/** 開いている note の記事(#174)。タイトルが読めなければ title は空 */
export type NoteArticleResponse = { key: string | null; title: string };
/** 書き換えを始めたか。入れ終わるのは待たない(結果はページのバナーに出す) */
export type NoteRewriteResponse = { ok: true } | { ok: false; error: string };
export type WhoAmIResponse = { tabId: number | null };
/**
 * content script → service worker。content script は note.com の origin で動くので、
 * 同梱の selectors.json(chrome-extension://)も GitHub も自分では fetch できない。service worker が代わりに読む
 */
export type SelectorsResponse =
  | { ok: true; selectors: Selectors; source: "remote" | "cache" | "bundled"; warning?: string }
  | { ok: false; error: string };
/**
 * popup → content script(note のタブがあるとき)、または popup → service worker(無いとき。#127)の
 * 「ログイン中のアカウント」の答え(#106)。読めなければ null。
 * 名前・ID・アイコンの URL は画面に出すだけ。chrome.storage には入れない
 */
export type AccountResponse = { account: CurrentUser | null };
export type DiagnoseResponse = { ok: true; report: string } | { ok: false; error: string };

/** chrome.storage.local のキー */
export const STORAGE = {
  pendingArticle: "pendingArticle",
  selectorsUrl: "selectorsUrl",
  selectorsCache: "selectorsCache",
  /** 前の版の GitHub トークン(1 本だけ)。今は githubTokens に移し、読むだけ */
  githubToken: "githubToken",
  /** GitHub トークンの一覧({ id, label, token }[]。shared/github-tokens.ts) */
  githubTokens: "githubTokens",
  /** アカウント・組織ごとに選んだトークン(アカウント・組織 → トークンの id か "none") */
  githubTokenChoices: "githubTokenChoices",
  /** フォークの PR の記事を読むときだけ使う選択(commit の下 → トークンの id か "none"。次に「読み込む」を押したら消す。shared/github-tokens.ts) */
  githubTokenPins: "githubTokenPins",
  /** GitHub 連携と上級者向けの設定を表示するか(「拡張機能の設定」のチェックで切り替わる) */
  advancedMode: "advancedMode",
  /** 「本文の確認を飛ばして、公開設定まで進む」のチェック(覚えておく) */
  skipBodyReview: "skipBodyReview",
  /** 「記事の最後に『Last One Click で下書きしました』のリンクを入れる」のチェック(覚えておく。値が無いときは入れる) */
  creditLink: "creditLink",
  /** 「記事の先頭に目次を入れる」のチェック(覚えておく) */
  insertToc: "insertToc",
  /** 「表を箇条書きにする」のスイッチ(#227。覚えておく。値が無いときは書き換える) */
  tablesAsList: "tablesAsList",
  /** 「URL だけの行を埋め込みにする」のチェック(覚えておく) */
  embedUrls: "embedUrls",
  /** 「本文の画像を入れる」のチェック(覚えておく。値が無いときは入れる) */
  insertImages: "insertImages",
  /** 「ウィンドウで開く」で入力途中の状態を新しいウィンドウへ渡す(chrome.storage.session。受け取ったら消す) */
  windowHandoff: "windowHandoff",
  /** リリースの読み込みで権限を求めたときの URL(許可の画面でポップアップが閉じても、開き直したときに続けて読む。chrome.storage.session) */
  pendingReleaseUrl: "pendingReleaseUrl",
  /** 前に読み込んだ md とファイル(shared/last-source.ts の LastSource。次にツールバーのポップアップを開いたときに戻す。chrome.storage.session だけに置く) */
  lastSource: "lastSource",
  /** 最後に読み込んだ GitHub の URL と、選んだ md の名前(shared/last-source.ts の LastGitHub。chrome.storage.session だけに置く) */
  lastGitHub: "lastGitHub",
} as const;

/** ポップアップ → 別ウィンドウに引き継ぐ入力状態 */
export type WindowHandoff = {
  markdown: string;
  title: string;
  hashtags: string;
  magazine: string;
  /** 価格の欄(古い版から渡されたときは無い) */
  price?: string;
  baseUrl?: string;
  /** ドロップ領域に出している md のファイル名(GitHub や貼り付け由来なら空) */
  mdName?: string;
  /** 欄をユーザーが直したか(移動先でも、直した欄を本文の再読み取りで上書きしないため) */
  fieldsEdited?: { title: boolean; hashtags: boolean; magazine: boolean; price?: boolean };
  thumbnail?: ArticlePayload["thumbnail"];
  /** 大きすぎて渡せなかった画像の名前(新しい側で再選択を案内する) */
  skippedImageName?: string;
  /** 書き換える記事の編集画面のタブ(#174)。ウィンドウで開いても、同じ記事を書き換えられるように */
  rewriteTabId?: number;
  /** 入れる先を並びのボタンで選び直していれば、その先(lib/popup/pick.ts)。ウィンドウでも同じ先に入れるように */
  picked?: string;
  /** 「md を貼り付ける」の欄の文字(まだ「読み込む」を押していない分や、読み込んだあとに直した分も)。空なら無い */
  pasteMd?: string;
  /** 「md を貼り付ける」を開いていたか */
  pasteOpen?: boolean;
};
