// ポップアップの欄で Enter を押すと、その欄の横のボタン(「読み込む」「保存」など)を押す。
// 日本語の変換を確定する Enter では押さない(isComposing・keyCode 229)。
// 複数行の欄(貼り付けの md)は Enter で改行するので、Ctrl+Enter・⌘+Enter で押す。
// ボタンが押せない(disabled・隠れている)ときは何もしない。クリックは safeClick を通す(AGENTS.md)
import { safeClick } from "../safe-click";

export interface EnterKeyOptions {
  /** true なら Ctrl+Enter・⌘+Enter だけで押す(複数行の欄) */
  withModifier?: boolean;
}

/** Enter のキー入力が、ボタンを押すものか */
export function isSubmitEnter(e: KeyboardEvent, opts: EnterKeyOptions = {}): boolean {
  if (e.key !== "Enter") return false;
  if (e.isComposing || e.keyCode === 229) return false;
  if (e.shiftKey || e.altKey) return false;
  const modifier = e.ctrlKey || e.metaKey;
  return opts.withModifier ? modifier : !modifier;
}

/**
 * field(またはその中の欄)で Enter を押すと button を押す。
 * field に欄の入れ物(あとから行が増える一覧など)を渡すと、中のどの欄でも効く
 */
export function pressOnEnter(field: HTMLElement, button: HTMLButtonElement, context: string, opts: EnterKeyOptions = {}): void {
  field.addEventListener("keydown", (e) => {
    if (!isSubmitEnter(e, opts)) return;
    const target = e.target as HTMLElement | null;
    // 入れ物の中のボタン(トークンの「削除」など)での Enter は、そのボタンのふつうの動きに任せる
    if (target && target !== field && target.closest("button")) return;
    if (button.disabled || button.hidden || button.closest("[hidden]")) return;
    e.preventDefault();
    safeClick(button, context);
  });
}
