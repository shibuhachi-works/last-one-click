// 拡張の画面の言葉を、ブラウザの表示言語に合わせて選ぶ(日本語・英語・韓国語)。
// 言葉そのものは extension/_locales/<言語>/messages.json(Chrome の chrome.i18n と同じ形)に置く。
// manifest の名前・説明は Chrome が __MSG_…__ で選ぶ(default_locale は en。日本語でも英語でもない言語の人には英語。#391)。
// 画面の言葉は、この拡張では chrome.i18n.getMessage を使わず、同梱した messages.json から選ぶ。
// こうすると、日本語でも英語でもない表示言語(es など)の人にも、日本語ではなく英語で出せる。
//
// ここに置くのは、言語の決め方と、messages.json の 1 件を文字にする処理だけ(chrome.* に触らない。テストしやすいように)。
// note・SNS の画面のボタンや欄を探すための文字(押さない文字の一覧など)は、ここで訳さない。相手の画面の文字なので。

/** 画面に出す言語。日本語・英語・韓国語(#423)のどれか */
export type UiLang = "ja" | "en" | "ko";

/** messages.json の 1 件(chrome.i18n と同じ形) */
export interface MessageEntry {
  message: string;
  description?: string;
  /** $NAME$ の中身。content は "$1" など、渡した値の何番目か */
  placeholders?: Record<string, { content: string }>;
}

export type Messages = Record<string, MessageEntry>;

/**
 * ブラウザの表示言語(chrome.i18n.getUILanguage() の値。例 "ja", "en-US", "es-419")から、画面の言語を決める。
 * 日本語なら ja、韓国語なら ko、それ以外は en。分からない(空・undefined)ときは、今までどおり ja
 */
export function pickUiLang(uiLanguage: string | undefined | null): UiLang {
  const lang = (uiLanguage ?? "").trim().toLowerCase();
  if (!lang) return "ja";
  const is = (code: string) => lang === code || lang.startsWith(`${code}-`) || lang.startsWith(`${code}_`);
  if (is("ja")) return "ja";
  if (is("ko")) return "ko";
  return "en";
}

/**
 * messages.json の 1 件を、渡した値を入れた文字にする(chrome.i18n.getMessage と同じ決まり)。
 * - $NAME$ は placeholders の同じ名前(大文字・小文字は区別しない)の content に置き換える
 * - content の $1〜$9 は、渡した値の 1〜9 番目に置き換える(無ければ空)
 * - $$ は $ にする
 */
export function formatMessage(entry: MessageEntry, subs: readonly (string | number)[] = []): string {
  const placeholders = new Map(Object.entries(entry.placeholders ?? {}).map(([name, p]) => [name.toLowerCase(), p.content]));
  const fillSubs = (s: string) => s.replace(/\$(\d)/g, (_, n: string) => String(subs[Number(n) - 1] ?? ""));
  return entry.message
    .replace(/\$\$|\$([A-Za-z0-9_@]+)\$/g, (whole, name: string | undefined) => {
      if (name === undefined) return "\u0000"; // $$ は最後に $ にする(置き換えた値の中の $ を、もう一度読まないように)
      const content = placeholders.get(name.toLowerCase());
      return content === undefined ? whole : fillSubs(content);
    })
    .replace(/\u0000/g, "$");
}

/**
 * 言葉を引く。無い名前は、ほかの言語(韓国語は英語 → 日本語、英語は日本語、日本語は英語)、
 * それも無ければ名前そのものを返す(画面が空にならないように)
 */
export function lookupMessage(bundles: Record<UiLang, Messages>, lang: UiLang, key: string, subs?: readonly (string | number)[]): string {
  const order: UiLang[] = lang === "ko" ? ["ko", "en", "ja"] : lang === "en" ? ["en", "ja"] : ["ja", "en"];
  const entry = order.map((l) => bundles[l]?.[key]).find((e) => e !== undefined);
  return entry ? formatMessage(entry, subs) : key;
}
