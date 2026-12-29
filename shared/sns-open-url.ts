// 投稿の画面を開くボタンを押せない・当てにくいサービス(X・Bluesky)で、同じタブを投稿の画面の URL に移して開く。
// X は、画面を開くボタンも投稿するボタンも同じ「ポストする」で、押さない文字に入っている(shared/forbidden-click.ts)ため、押さずに URL で開く。
// ここにはページを読むだけの関数と形を置く。移るのは service worker(extension/src/background.ts)、順番は extension/src/lib/sns-run.ts

export type SnsOpenUrl = {
  /** 投稿の画面の URL。今のタブが同じオリジンのときだけ移る(activeTab の権限は、別のオリジンに移ると切れるため)。md の文は URL に付けない */
  url: string;
  /** 投稿の欄。画面に出ていれば、もう開いている */
  ready: string[];
  /** この文字が道筋に入る画面(個別の投稿)では、ダイアログの外の欄は返信の欄なので、投稿の画面が開いていることにしない */
  replyPath?: string;
};

/**
 * open: 投稿の欄が出ている。closed: 出ていないので移ってよい。typed: 出ていないが、ほかの欄に書きかけの文字がある(移ると消える)。
 * other: 今のページが、開く URL と別のオリジン
 */
export type SnsPostState = "open" | "closed" | "typed" | "other";

/**
 * ページに入れて動かす(読むだけ。関数の外は使えない)。
 * dialogOnly は、移ったあとに使う。X では後ろのホームの欄が先に出ることがあるので、前に開くダイアログの中の欄が出るまで待つ
 */
export function readSnsPostState(spec: SnsOpenUrl, dialogOnly: boolean): SnsPostState {
  if (location.origin !== new URL(spec.url).origin) return "other";
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const inDialog = (el: Element) => el.closest('[aria-modal="true"], [role="dialog"], dialog[open]') !== null;
  const needDialog = dialogOnly || (spec.replyPath !== undefined && location.pathname.includes(spec.replyPath));
  const fields = spec.ready.flatMap((s) => Array.from(document.querySelectorAll(s)));
  if (fields.some((el) => shown(el) && (!needDialog || inDialog(el)))) return "open";
  const typed = Array.from(document.querySelectorAll('[contenteditable="true"], textarea')).some(
    (el) => shown(el) && (el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? "")).replace(/[\s\u200b\ufeff]/g, "") !== "",
  );
  return typed ? "typed" : "closed";
}
