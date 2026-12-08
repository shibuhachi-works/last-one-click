// ショート動画の投稿(#258): YouTube の、ほかの言語のタイトルと説明(翻訳)。
// YouTube Studio の動画の「字幕」で、言語の「タイトルと説明」の「追加」(か「編集」)を押して開くダイアログ(ytgn-metadata-editor)の、
// 訳のタイトルと説明の欄に、md の youtube_translations のうち、ダイアログに出ている言語のものを入れる。
// - ダイアログは人が開く(拡張は字幕の一覧のボタンを押さない)。「公開」も人が押す(拡張は押さない)
// - セレクタは、2026-12-05 にメンテナーが保存した、ダイアログを開いた画面の HTML から取った。実機で入るかはまだ確かめていない
//
// md の書き方(言語は、Studio のダイアログの右上に出る言語の名前で書く):
//   youtube_translations:
//     英語:
//       title: "English title #Shorts"
//       description: |
//         English description.
import type { SnsFillRequest } from "./sns.js";

export type YoutubeTranslation = { title?: string; description?: string };
/** 言語の名前(md に書いたまま)→ その言語のタイトルと説明 */
export type YoutubeTranslations = Record<string, YoutubeTranslation>;

/** 開いている「タイトルと説明」のダイアログ(閉じると opened が外れる) */
const DIALOG = "ytgn-metadata-editor tp-yt-paper-dialog#metadata-editor[opened]";

/** ダイアログの右上(訳の側)に出る言語の名前 */
export const YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS = [`${DIALOG} #language-name-row .metadata-editor-translated .language-header`];

/** 訳のタイトルと説明の欄(左の元の言語の欄は書けない。触らない) */
export const YOUTUBE_TRANSLATION_FIELDS = [
  { key: "title", label: "タイトル", selectors: [`${DIALOG} #translated-title textarea`] },
  { key: "description", label: "説明", selectors: [`${DIALOG} #translated-description textarea`] },
] as const;

const scalar = (v: unknown): string | undefined =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;

/** front matter の youtube_translations を読む。言語ごとの形の崩れたもの・文の無いものは捨てる。1 つも無ければ undefined */
export function readYoutubeTranslations(raw: unknown): YoutubeTranslations | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: YoutubeTranslations = {};
  for (const [language, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!language.trim() || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const r = v as Record<string, unknown>;
    const title = scalar(r.title)?.trim();
    const description = scalar(r.description)?.trim();
    if (!title && !description) continue;
    out[language.trim()] = { ...(title ? { title } : {}), ...(description ? { description } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * youtube_title_<言語コード>・youtube_<言語コード> の形(例: youtube_title_en・youtube_en)で書いたときの、言語コードと Studio の画面に出る名前。
 * Studio の画面が日本語なら ja、英語なら en の名前で出る。地域で分かれる言語(中国語・ポルトガル語など)は、コードだけでは決まらないので入れない
 * (それらは youtube_translations に、画面に出る名前で書く)
 */
export const YOUTUBE_LANGUAGE_CODES: Readonly<Record<string, { ja: string; en: string }>> = {
  en: { ja: "英語", en: "English" },
  ar: { ja: "アラビア語", en: "Arabic" },
  ja: { ja: "日本語", en: "Japanese" },
  ko: { ja: "韓国語", en: "Korean" },
  fr: { ja: "フランス語", en: "French" },
  de: { ja: "ドイツ語", en: "German" },
  it: { ja: "イタリア語", en: "Italian" },
  ru: { ja: "ロシア語", en: "Russian" },
  hi: { ja: "ヒンディー語", en: "Hindi" },
  id: { ja: "インドネシア語", en: "Indonesian" },
  th: { ja: "タイ語", en: "Thai" },
  vi: { ja: "ベトナム語", en: "Vietnamese" },
  tr: { ja: "トルコ語", en: "Turkish" },
};

/**
 * front matter の youtube_title_<コード>・youtube_<コード>(例: youtube_title_ar・youtube_ar)を、言語ごとの訳として読む。
 * 名前は Studio の日本語の画面に出る名前にする(英語の画面の名前でも当たる。pickYoutubeTranslation)。1 つも無ければ undefined
 */
export function readYoutubeTranslationsFromCodes(obj: Record<string, unknown>): YoutubeTranslations | undefined {
  const raw: Record<string, { title?: unknown; description?: unknown }> = {};
  for (const [code, names] of Object.entries(YOUTUBE_LANGUAGE_CODES)) {
    const title = obj[`youtube_title_${code}`];
    const description = obj[`youtube_${code}`];
    if (title !== undefined || description !== undefined) raw[names.ja] = { title, description };
  }
  return readYoutubeTranslations(raw);
}

/** youtube_translations と、youtube_title_<コード> の形を合わせる。同じ言語が両方にあれば youtube_translations の方を使う */
export function mergeYoutubeTranslations(
  primary: YoutubeTranslations | undefined,
  fromCodes: YoutubeTranslations | undefined,
): YoutubeTranslations | undefined {
  if (!fromCodes) return primary;
  const out: YoutubeTranslations = { ...(primary ?? {}) };
  for (const [language, t] of Object.entries(fromCodes)) {
    if (!pickYoutubeTranslation(out, language)) out[language] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Studio が言語の名前の後ろに付ける注記(言語を区別しない括弧書き)。地域などの括弧書き(「ポルトガル語（ブラジル）」)は外さない */
const LANGUAGE_NOTE = /[（(]\s*(?:動画の言語|元の言語|オリジナル|video language|original(?: language)?)\s*[）)]\s*$/i;

/** 言語の名前を比べる形にする(空白を除く。「（動画の言語）」などの注記だけを外し、地域などの括弧書きは残す) */
export function normalizeLanguageName(name: string): string {
  return name
    .replace(/[\s　]+/g, " ")
    .trim()
    .replace(LANGUAGE_NOTE, "")
    .replace(/[\s　]+/g, "")
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .toLowerCase();
}

/** ダイアログに出ている言語に当たる訳。md に無ければ undefined(地域の違う言語は、別の言語として扱う) */
export function pickYoutubeTranslation<T = YoutubeTranslation>(
  translations: Record<string, T>,
  language: string,
): { language: string; translation: T } | undefined {
  const want = normalizeLanguageName(language);
  if (!want) return undefined;
  // 同じ言語の、日本語の画面の名前と英語の画面の名前(「英語」と「English」)は同じものとして当てる
  const names = (k: string): string[] => {
    const n = normalizeLanguageName(k);
    const same = Object.values(YOUTUBE_LANGUAGE_CODES).find((c) => normalizeLanguageName(c.ja) === n || normalizeLanguageName(c.en) === n);
    return same ? [n, normalizeLanguageName(same.ja), normalizeLanguageName(same.en)] : [n];
  };
  const entries = Object.entries(translations);
  const hit = entries.find(([k]) => normalizeLanguageName(k) === want) ?? entries.find(([k]) => names(k).includes(want));
  return hit ? { language: hit[0], translation: hit[1] } : undefined;
}

/** 入れる欄(md に文があるものだけ)。タイトルは改行できないので、改行は空白にする。欄に文字があれば消さずに止める */
export function youtubeTranslationRequests(t: YoutubeTranslation): Array<{ label: string; request: SnsFillRequest }> {
  return YOUTUBE_TRANSLATION_FIELDS.filter((f) => (t[f.key] ?? "").trim() !== "").map((f) => ({
    label: f.label,
    request: {
      selectors: [...f.selectors],
      text: f.key === "title" ? t.title!.replace(/\s*\n\s*/g, " ") : t[f.key]!,
      replace: false,
    },
  }));
}

/**
 * 開いている「タイトルと説明」のダイアログの、訳の側の言語の名前を読む(ダイアログが開いていなければ null)。
 * 画面に出ている言語が 2 つ以上で 1 つに決まらなければ { ambiguous: [言語の名前] } を返す(開いていないのとは分けて、呼ぶ側で止める)。
 * shownOnly なら、当たったものが 1 つでも、画面に出ていなければ読まない(開いていないことにする)。
 * chrome.scripting.executeScript で関数の文字だけをページに渡して動かすので、外の変数・import を使わない。読むだけで、押さない・書き換えない
 */
export function readYoutubeTranslationLanguage(selectors: string[], shownOnly = false): string | null | { ambiguous: string[] } {
  // 当たったものが 2 つ以上あるときは(前に開いた言語のダイアログが残っているなど)、画面に出ているものだけを見る。
  // 出ている言語が 1 つに決まらなければ、読めなかったことにする(違う言語の欄に入れないため)
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cv = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    return cv ? cv.call(el, { opacityProperty: true, visibilityProperty: true }) : true;
  };
  for (const s of selectors) {
    let found: Element[] = [];
    try {
      found = Array.from(document.querySelectorAll(s));
    } catch {
      continue; // 読めないセレクタは飛ばす
    }
    const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
    const all = found.filter((el) => text(el) !== "");
    if (all.length === 0) continue;
    // shownOnly のときは、1 つだけでも画面に出ているかを見る(閉じた字幕の画面が、見えないまま残ることがあるため)
    const pick = all.length === 1 && !shownOnly ? all : all.filter(visible);
    if (pick.length === 0) continue;
    const names = Array.from(new Set(pick.map(text)));
    if (names.length === 1) return names[0].slice(0, 60);
    return { ambiguous: names.map((n) => n.slice(0, 60)).slice(0, 5) };
  }
  return null;
}
