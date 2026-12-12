// SNS の投稿画面・YouTube Studio の表示言語が、対応している言語(日本語・英語)かを見分ける(#351)。
// ボタンや欄は日本語・英語の画面の文字で探し、押さない文字の一覧(SNS_FORBID・FORBIDDEN_CLICK)も日本語・英語だけ。
// ほかの言語の画面では、何も入れず・何も押さずに止め、表示言語を変えるよう知らせる(対応を広げるのは #344)。

/** 対応している表示言語(lang の先頭の言語の部分) */
export const SNS_UI_LANGUAGES = ["ja", "en"] as const;

/**
 * 画面の lang(`ja-JP`・`en-US` など)が、対応している言語か。
 * 空のときは通す(画面によっては lang が無い。止めるのは、ほかの言語だと分かったときだけ)
 */
export function snsUiLanguageSupported(lang: string): boolean {
  const primary = lang.trim().split(/[-_]/)[0]!.toLowerCase();
  if (!primary) return true;
  return (SNS_UI_LANGUAGES as readonly string[]).includes(primary);
}

/** 開いているページの lang を読む(タブに入れて動かす。読むだけ。外の変数を使わない) */
export function readPageLang(): string {
  return document.documentElement?.getAttribute("lang") ?? "";
}
