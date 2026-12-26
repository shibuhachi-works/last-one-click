// 拡張の中でクリックを起こすときは必ずここを通す(AGENTS.md)。content script も popup も同じ関数を使う。
// 要素とその親のボタンの表示文字・aria-label・value・title を集めて、
// 「投稿する」「公開する」などに当たればクリックせずに投げる(selectors/note.json とは無関係)。
import { collectClickLabels } from "../../../shared/click-labels";
import { assertClickAllowed } from "../../../shared/forbidden-click";

/** withForbid のあいだだけ、safeClick・safePress・safeKey のどれもがさらに押さない文字(部分一致) */
let scopedForbid: readonly string[] = [];

/**
 * fn が終わるまで(待つものも含む)、このページの safeClick・safePress・safeKey のすべてが、forbid の文字(部分一致)も押さない。
 * 工程ごとに forbid を渡すのではなく、流れの入口の 1 か所で包む(渡し忘れた工程が押せてしまわないように)。
 * note の書き換えでは NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS を渡す(#193)。fn が投げても、終われば元に戻す
 */
export async function withForbid<T>(forbid: readonly string[], fn: () => Promise<T> | T): Promise<T> {
  const before = scopedForbid;
  scopedForbid = [...before, ...forbid];
  try {
    return await fn();
  } finally {
    scopedForbid = before;
  }
}

/**
 * forbid: そのページでだけ、さらに押さない文字(部分一致)。追加の対応先では EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS を渡す
 */
export function safeClick(el: HTMLElement, context: string, opts: { at?: { x: number; y: number }; forbid?: readonly string[] } = {}) {
  assertClickAllowed(collectClickLabels(el), context, [...scopedForbid, ...(opts.forbid ?? [])]);
  if (opts.at) {
    // 実際のクリックと同じ座標・detail を持つ click を起こす(el.click() は座標 0,0・detail 0 で、
    // 座標で当たり判定する部品や detail 0 を無視する部品には効かない)
    el.dispatchEvent(new MouseEvent("click", { ...pointerInit(opts.at), detail: 1 }));
    return;
  }
  el.click();
}

/** マウス系イベントの共通の初期値。座標は画面上の位置(clientX/Y)として載せる */
function pointerInit(at: { x: number; y: number }) {
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    button: 0,
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse",
    clientX: at.x,
    clientY: at.y,
    screenX: at.x,
    screenY: at.y,
  };
}

/**
 * マウスで「押し始める」(pointerdown → mousedown)。禁止クリックの判定は safeClick と同じ。
 * メニューの開閉を click ではなく pointerdown で行う部品(Radix 系のドロップダウンなど)向け。
 * 呼び出し側は、押し始めた結果(メニューが開いたか)を見てから release する:
 * 開いていれば click: false(click まで送ると、click でも開閉する部品では閉じてしまう)、開いていなければ click: true
 */
export function safePress(el: HTMLElement, context: string, at: { x: number; y: number }): { release: (opts: { click: boolean }) => void } {
  assertClickAllowed(collectClickLabels(el), context, scopedForbid);
  const init = pointerInit(at);
  // 実際のマウス操作と同じく、押す前に hover のイベントも起こす(hover で中身を出す部品向け)
  el.dispatchEvent(new PointerEvent("pointerover", init));
  el.dispatchEvent(new MouseEvent("mouseover", init));
  el.dispatchEvent(new PointerEvent("pointermove", init));
  el.dispatchEvent(new MouseEvent("mousemove", init));
  el.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
  el.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
  return {
    release: ({ click }) => {
      el.dispatchEvent(new PointerEvent("pointerup", init));
      el.dispatchEvent(new MouseEvent("mouseup", init));
      if (click) safeClick(el, context, { at });
    },
  };
}

/**
 * キーボードでボタンを押す(keydown → keyup)。禁止クリックの判定は safeClick と同じ。
 * pointer / click に反応しない部品(キー操作だけ別のハンドラで開くもの)向けの最後の手段
 */
/** キーを押した体にする。ページの側がキーを受けて既定の動きを止めた(自分で処理した)ら true */
export function safeKey(
  el: HTMLElement,
  context: string,
  key: "Enter" | " " | "Backspace" | "Escape",
  opts: { ignoreOwnValue?: boolean; ignoreOwnText?: boolean } = {},
): boolean {
  // ignoreOwnValue: 打つ欄(タグの欄など)の値は、人が書いた文字でボタンの名前ではないので、判定から外す。
  // ignoreOwnText: 本文の欄(contenteditable)の中身は記事の文章で、ボタンの名前ではないので、判定から外す
  // (記事に「投稿する」と書いてあっても、本文を消すキーは止めない)。ボタンの中の欄なら外さない。
  // どちらも、欄の aria-label・親のボタンの文字などは、今までどおり見る
  const editable = opts.ignoreOwnText && el.isContentEditable && !el.closest('button, [role="button"], a');
  const own = opts.ignoreOwnValue && el instanceof HTMLInputElement ? el.value : editable ? el.textContent : null;
  const labels = collectClickLabels(el);
  const ownIndex = own === null ? -1 : labels.indexOf(own);
  assertClickAllowed(ownIndex === -1 ? labels : labels.filter((_, i) => i !== ownIndex), context, scopedForbid);
  const init = { key, code: key === " " ? "Space" : key, bubbles: true, cancelable: true, composed: true };
  const handled = !el.dispatchEvent(new KeyboardEvent("keydown", init));
  el.dispatchEvent(new KeyboardEvent("keyup", init));
  return handled;
}
