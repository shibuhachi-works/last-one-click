// ショート動画の投稿(#258)。md に書いた、サービスごとのキャプションを、開いている投稿画面に入れる。
// - 動画は人が各サービスの画面で選ぶ。拡張は文字だけを入れる(2026-11-30 の決定。動画は大きく、今の渡し方では渡せないため)
// - 「ポストする」「投稿」「公開」は押さない。この関数はクリックをしない
// - 最初の対応先は X。ツールバーのアイコンを押したタブにだけ、activeTab で 1 回動かす(ホストの権限は増やさない)

/** X の投稿画面になりうるホスト(タイムラインの上の欄・/compose/post のどちらでもよい) */
export const X_HOSTS = ["x.com", "twitter.com"];

/** 今のタブが X か(ページの中では何もしない。URL だけで見る) */
export function isXUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && X_HOSTS.some((h) => u.hostname === h || u.hostname === `www.${h}`);
  } catch {
    return false;
  }
}

/**
 * X の投稿の欄。上から順に試し、当たったものを使う。当たった要素が書ける欄(contenteditable)でなければ、その中の書ける欄を使う。
 * 画面が変わって当たらなくなったら、ここに足す(古いものは消さない)
 */
export const X_COMPOSER_SELECTORS = ['[data-testid="tweetTextarea_0"]', 'div[role="textbox"][contenteditable="true"]'];

/** X の 1 つの投稿の上限(半角の文字数で数えた重み。全角は 2、URL は 23。X の有料プランでは長く書ける) */
export const X_MAX_WEIGHT = 280;

/**
 * X の文字数の重み(おおよそ)。全角(日本語など)は 2、半角は 1、URL(http(s)://…)は 23 で数える。
 * ポップアップで上限に近いかを知らせるだけに使う(止めない)
 */
export function xWeight(text: string): number {
  let w = 0;
  const rest = text.replace(/https?:\/\/\S+/g, () => {
    w += 23;
    return "";
  });
  for (const ch of rest) {
    const c = ch.codePointAt(0)!;
    w += c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037) ? 1 : 2;
  }
  return w;
}

export type SnsFillResult = "filled" | "notFound" | "many" | "notEmpty" | "failed";

/**
 * 開いている X の投稿画面の欄に、キャプションを入れる。chrome.scripting.executeScript で、関数の文字だけをページに渡して動かす
 * (外の変数・import を使わない)。クリックはしない。
 * - 欄が見つからなければ "notFound"、2 つ以上あれば(返信の欄と新しい投稿の欄など)どれか分からないので "many"
 * - 欄に文字がもうあれば、消さずに "notEmpty"(人が書いた文を消さない)
 * - 貼り付け(paste)で入れ、入らなければ insertText で入れる。入ったかを確かめて "filled"、入らなければ "failed"
 */
export async function fillXCaption(selectors: string[], text: string): Promise<SnsFillResult> {
  let target: HTMLElement | null = null;
  for (const selector of selectors) {
    let found: Element[] = [];
    try {
      found = Array.from(document.querySelectorAll(selector));
    } catch {
      continue; // 書き方の誤ったセレクタは、当たらなかったことにする
    }
    // 当たった要素が書ける欄でなければ、その中の書ける欄
    const editors = found
      .map((el) => ((el as HTMLElement).isContentEditable ? el : el.querySelector('[contenteditable="true"]')))
      .filter((el, i, all): el is HTMLElement => el !== null && all.indexOf(el) === i);
    if (editors.length > 1) return "many";
    if (editors.length === 1) {
      target = editors[0];
      break;
    }
  }
  if (!target) return "notFound";
  const norm = (s: string) => s.replace(/\s+/g, "");
  if (norm(target.textContent ?? "") !== "") return "notEmpty";
  target.focus();
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  const want = norm(text).slice(0, 20);
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (norm(target.textContent ?? "").includes(want)) return "filled";
  }
  // 貼り付けを受け取らない欄には、文字の入力として入れる
  if (norm(target.textContent ?? "") === "") document.execCommand("insertText", false, text);
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (norm(target.textContent ?? "").includes(want)) return "filled";
  }
  return "failed";
}

/** fillXCaption の結果を、ポップアップに出す文にする */
export function snsFillMessage(r: SnsFillResult | undefined): { text: string; error: boolean } {
  switch (r) {
    case "filled":
      return { text: "X の投稿の欄にキャプションを入れました。動画を選んで、中身を確かめてから、自分で「ポストする」を押してください。", error: false };
    case "notFound":
      return { text: "X の投稿の欄が見つかりませんでした。投稿の画面(ホームの上の欄か「ポストする」で開く画面)を開いてから、もう一度押してください。", error: true };
    case "many":
      return { text: "X の投稿の欄が 2 つ以上あり、どれに入れるか分かりません。新しい投稿の画面だけを開いてから、もう一度押してください。", error: true };
    case "notEmpty":
      return { text: "X の投稿の欄に、もう文字があります。消さずに止めました。欄を空にしてから、もう一度押してください。", error: true };
    default:
      return { text: "X の投稿の欄に入れられませんでした。欄をクリックしてから、もう一度押してください。", error: true };
  }
}
