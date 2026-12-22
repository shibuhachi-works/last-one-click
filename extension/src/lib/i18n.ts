// 拡張の画面の言葉(日本語・英語・韓国語)。決め方は shared/i18n.ts、引くのは shared/messages.ts、言葉は extension/_locales/<言語>/messages.json。
//   t("popup_save")                 → 「保存」/ "Save"
//   t("popup_picked_md", [name])    → 値を入れる($NAME$ など)
//   localizePage()                  → popup.html の data-i18n* の付いた要素に言葉を入れる
// chrome.* が無いとき(テスト)は日本語。
import { pickUiLang, type UiLang } from "../../../shared/i18n";
import { setUiLang, t, type MessageKey } from "../../../shared/messages";

export { t, type MessageKey };

function readUiLanguage(): string | undefined {
  try {
    return globalThis.chrome?.i18n?.getUILanguage?.();
  } catch {
    return undefined;
  }
}

/** 画面の言語(読み込んだときに 1 回だけ決め、shared の言葉もこの言語にする) */
export const uiLang: UiLang = pickUiLang(readUiLanguage());
setUiLang(uiLang);

/** 改行(\n)を <br> にして、要素の中身を言葉にする(innerHTML は使わない) */
function setLines(el: Element, text: string) {
  const lines = text.split("\n");
  el.replaceChildren(...lines.flatMap((line, i) => (i === 0 ? [line] : [document.createElement("br"), line])));
}

/** data-i18n-<属性> → その属性に入れる言葉 */
const ATTRS = [
  ["data-i18n-title", "title"],
  ["data-i18n-placeholder", "placeholder"],
  ["data-i18n-aria-label", "aria-label"],
  ["data-i18n-href", "href"], // 言語で行き先を変えるリンク(「使い方」→ 日本語・英語の紹介ページ)
] as const;

/**
 * data-i18n(中身の文字)・data-i18n-title・data-i18n-placeholder・data-i18n-aria-label・data-i18n-href の付いた要素に、今の言語の言葉を入れる。
 * popup.html には日本語の文字をそのまま書いておく(chrome.* の無いところで開いても、ストアの画像を作るときも日本語で出る)
 */
export function localizePage(root: ParentNode = document) {
  if (root === document) document.documentElement.lang = uiLang;
  for (const el of root.querySelectorAll("[data-i18n]")) setLines(el, t(el.getAttribute("data-i18n") as MessageKey));
  for (const [data, attr] of ATTRS) {
    for (const el of root.querySelectorAll(`[${data}]`)) el.setAttribute(attr, t(el.getAttribute(data) as MessageKey));
  }
}
