// 画面に出す言葉を引く(拡張のポップアップ・shared の処理が使う)。言葉は extension/_locales/<言語>/messages.json。
//   t("popup_save")               → 「保存」/ "Save"
//   t("msg_md_loaded", [name])    → 値を入れる($NAME$ など)
// 言語は、拡張の入口(extension/src/lib/i18n.ts)がブラウザの表示言語から 1 回だけ決めて setUiLang で入れる。
// 入れていないとき(テストや、言語の分からない所)は、今までどおり日本語。
// note・SNS の画面のボタンや欄を探すための文字は、ここに置かない(相手の画面の文字なので訳さない)。
import ja from "../extension/_locales/ja/messages.json";
import en from "../extension/_locales/en/messages.json";
import ko from "../extension/_locales/ko/messages.json";
import { lookupMessage, type Messages, type UiLang } from "./i18n";

/** 言葉の名前(日本語の messages.json にあるもの。英語にも同じ名前があることは shared/locales.test.ts で確かめる) */
export type MessageKey = keyof typeof ja;

const BUNDLES: Record<UiLang, Messages> = { ja, en, ko };

let current: UiLang = "ja";

/** 画面の言語を決める(拡張の入口で 1 回だけ。テストでは英語の文を確かめるときに使う) */
export function setUiLang(lang: UiLang): void {
  current = lang;
}

/** 今の画面の言語 */
export function getUiLang(): UiLang {
  return current;
}

/** 言葉を引く */
export function t(key: MessageKey, subs?: readonly (string | number)[]): string {
  return lookupMessage(BUNDLES, current, key, subs);
}

/** 並べるときの区切り(日本語は「・」、英語・韓国語は「, 」) */
export function listSep(): string {
  return current === "ja" ? "・" : ", ";
}

/** 文を並べる(日本語は「a。b。」、英語は「a. b. 」)。続けて最後の文を足す形で使う */
export function sentences(parts: readonly string[]): string {
  const sep = t("sentence_sep");
  return parts.map((p) => p + sep).join("");
}
