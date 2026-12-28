// 「絶対に押さないボタン」の判定。Chrome 拡張と Playwright 版の両方が、クリックの直前に必ずここを通る。
//
// 設計の芯: 投稿・公開ボタンはスクリプトから押さない。
// 押さない文字の一覧は selectors/note.json とは無関係に、このファイルに直接書く。
// JSON が差し替えられても、ここが変わらない限り公開ボタンは押せない。

/** 完全一致で禁止する文字(正規化後に比較) */
export const FORBIDDEN_CLICK_TEXTS: readonly string[] = [
  "投稿する",
  "公開する",
  "投稿",
  "公開",
  "有料で公開する",
  "予約投稿",
  "予約投稿する",
  "今すぐ公開",
  "今すぐ公開する",
  "記事を公開",
  "記事を公開する",
  "更新する", // 公開済み記事の再公開
  "確認画面へ", // 追加の対応先で、公開へ進むボタン
  // SNS の投稿画面の、投稿のボタン(#306)。拡張は設定のスイッチを押すので、投稿のボタンも一覧で止める。
  // shared/sns-services.ts の各サービスの postLabel は、全部ここで止まる(forbidden-click.test.ts で検査)。
  // YouTube の「保存」は note の「下書き保存」・各画面の「保存」とぶつかるので入れない(YouTube の最後の「公開」は上にある)
  "ポストする", // X
  "ポスト",
  "すべてポスト", // X のスレッド
  "シェア", // Instagram
  "投稿内容を確認", // ニコニコ動画(投稿へ進むボタン)
  // Bluesky の投稿・返信のボタンの文字と aria-label(日本語・英語・韓国語の画面。「投稿」「Post」などは上と下にある)
  "投稿を公開",
  "返信",
  "返信を公開",
  "Reply",
  "Publish post",
  "Publish posts",
  "Publish reply",
  "Publish replies",
  "게시하기",
  "모두 게시하기",
  "게시물 등록하기",
  "답글 보내기",
  "답글 등록하기",
  "つぶやく", // 追加の対応先の、短い投稿のボタン
  "Publish",
  "Post",
  "Post all",
  "Tweet",
  "Tweet all",
  "Share",
];

/** 部分一致で禁止する文字。「有料で投稿する」「今すぐ公開する」などの派生を拾う */
export const FORBIDDEN_CLICK_SUBSTRINGS: readonly string[] = ["投稿する", "公開する"];

/**
 * 追加の対応先(library.libecity.com)のページでだけ、さらに押さない文字(部分一致)。
 * 「確認画面へ」は公開へ進むボタン、「下書き保存」は人が中身を確かめてから押すボタン。
 * note では「下書き保存」を Playwright 版(tools/draft.ts の --save)が押すので、全体の一覧には入れない
 */
export const EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS: readonly string[] = ["確認画面", "下書き保存"];

/**
 * note のすでにある記事を書き換えているあいだだけ、さらに押さない文字(部分一致。#193)。
 * 書き換えは「拡張は保存のボタンを押さないので、保存せずに閉じれば記事は変わらない」ことが前提なので、
 * 記事を保存するボタン(「下書き保存」)と、公開設定の画面へ移るボタン(「公開に進む」。移ると保存される可能性がある)を押さない。
 * 新しい下書きを作る流れは「公開に進む」を押して公開設定を入れるので、全体の一覧には入れない
 */
export const NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS: readonly string[] = ["下書き保存", "公開に進む"];

/**
 * Chrome ウェブストアのダッシュボード(申請ヘルパー。tools/store.ts)でだけ、さらに押さない文字(部分一致)。
 * 「下書きとして保存する」「審査のため送信」「公開」は、人が中身を確かめてから押す
 */
// 「破棄」「ロールバック」「アーカイブ」は、画面右上のメニュー(ドラフトを破棄・バージョンをロールバック・アーカイブ解除)。
// 「非公開」は「公開」で押さない。「別の投稿者に転送」の「転送」は、プライバシーの認定のチェック(「…転送しません」)と重なるので入れない(ツールはメニューを開かない)
export const STORE_FORBIDDEN_CLICK_SUBSTRINGS: readonly string[] = ["保存", "送信", "審査", "公開", "削除", "破棄", "ロールバック", "アーカイブ"];

export class ForbiddenClickError extends Error {
  constructor(label: string, context?: string) {
    super(`公開・投稿ボタンはスクリプトから押しません: 「${label}」${context ? ` (${context})` : ""}`);
    this.name = "ForbiddenClickError";
  }
}

/** 全角→半角、空白除去、末尾の記号除去をしてから比較する */
export function normalizeLabel(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\s　]+/g, "")
    .replace(/[!！?？.。…→›»]+$/g, "")
    .toLowerCase();
}

export function isForbiddenClickText(text: string | null | undefined): boolean {
  return isForbiddenClickTextWith(text, []);
}

/** extraSubstrings は、そのページでだけさらに押さない文字(部分一致。EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS) */
export function isForbiddenClickTextWith(text: string | null | undefined, extraSubstrings: readonly string[]): boolean {
  if (!text) return false;
  const n = normalizeLabel(text);
  if (!n) return false;
  if (FORBIDDEN_CLICK_TEXTS.some((t) => normalizeLabel(t) === n)) return true;
  return [...FORBIDDEN_CLICK_SUBSTRINGS, ...extraSubstrings].some((s) => n.includes(normalizeLabel(s)));
}

/**
 * クリック対象の表示文字・aria-label・value などをまとめて渡す。
 * 1 つでも禁止文字に当たれば ForbiddenClickError を投げる。
 */
export function assertClickAllowed(
  labels: ReadonlyArray<string | null | undefined>,
  context?: string,
  extraSubstrings: readonly string[] = [],
): void {
  for (const label of labels) {
    if (isForbiddenClickTextWith(label, extraSubstrings)) throw new ForbiddenClickError(label!.trim(), context);
  }
}
