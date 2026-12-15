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
import { readLanguageKeys, YOUTUBE_LANGUAGES, youtubeLanguageNames } from "./youtube-languages.js";

export type YoutubeTranslation = { title?: string; description?: string };
/** 言語の名前(md に書いたまま)→ その言語のタイトルと説明 */
export type YoutubeTranslations = Record<string, YoutubeTranslation>;

/** 開いている「タイトルと説明」のダイアログ(閉じると opened が外れる) */
const DIALOG = "ytgn-metadata-editor tp-yt-paper-dialog#metadata-editor[opened]";

/** ダイアログの右上(訳の側)に出る言語の名前 */
export const YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS = [`${DIALOG} #language-name-row .metadata-editor-translated .language-header`];

/** 訳のタイトルと説明の欄(左の元の言語の欄は書けない。触らない) */
export const YOUTUBE_TRANSLATION_FIELDS = [
  { key: "title", label: "タイトル", labelEn: "Title", selectors: [`${DIALOG} #translated-title textarea`] },
  { key: "description", label: "説明", labelEn: "Description", selectors: [`${DIALOG} #translated-description textarea`] },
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
 * 一覧は youtube-languages.ts(YouTube の主な言語。地域付きのコード pt-BR・zh-Hans なども)
 */
export const YOUTUBE_LANGUAGE_CODES = YOUTUBE_LANGUAGES;

/**
 * front matter の youtube_title_<コード>・youtube_<コード>(例: youtube_title_ar・youtube_ar)を、言語ごとの訳として読む。
 * 名前は Studio の日本語の画面に出る名前にする(英語の画面の名前でも当たる。pickYoutubeTranslation)。1 つも無ければ undefined
 */
export function readYoutubeTranslationsFromCodes(obj: Record<string, unknown>): YoutubeTranslations | undefined {
  const raw: Record<string, { title?: unknown; description?: unknown }> = {};
  const titles = readLanguageKeys(obj, "youtube_title_");
  const descriptions = readLanguageKeys(obj, "youtube_");
  for (const code of new Set([...titles.keys(), ...descriptions.keys()])) {
    raw[YOUTUBE_LANGUAGES[code]!.ja] = { title: titles.get(code), description: descriptions.get(code) };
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
    if (!Object.keys(out).some((k) => isSameYoutubeLanguage(k, language))) out[language] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Studio が言語の名前の後ろに付ける注記(言語を区別しない括弧書き)。地域などの括弧書き(「ポルトガル語（ブラジル）」)は外さない */
const LANGUAGE_NOTE = /[（(]\s*(?:動画の言語|元の言語|オリジナル|自動|自動生成|video language|original(?: language)?|automatic|auto-generated)\s*[）)]\s*$/i;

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
  const entries = Object.entries(translations);
  const found = (match: (k: string) => boolean) => {
    const hit = entries.find(([k]) => match(k));
    return hit ? { language: hit[0], translation: hit[1] } : undefined;
  };
  // 1. 書いたままの名前 2. 同じ言語の、日本語の画面の名前と英語の画面の名前(「英語」と「English」)
  // 3. 片方だけに地域があれば、地域を外して当てる(ダイアログが「英語」で md が「英語（アメリカ）」など)。地域が両方にあって違えば当てない
  return (
    found((k) => normalizeLanguageName(k) === want) ??
    found((k) => isSameYoutubeLanguage(k, language)) ??
    (() => {
      const base = baseLanguage(want);
      const regional = want !== base;
      const hits = entries.filter(([k]) => sameLanguageNames(k).some((n) => baseLanguage(n) === base && (n !== baseLanguage(n)) !== regional));
      return hits.length === 1 ? { language: hits[0]![0], translation: hits[0]![1] } : undefined;
    })()
  );
}

/** 2 つの名前が同じ言語(地域も同じ)か。「英語」と「English」は同じ、「英語」と「英語（アメリカ）」は違う */
export function isSameYoutubeLanguage(a: string, b: string): boolean {
  const n = normalizeLanguageName(b);
  return !!n && sameLanguageNames(a).includes(n);
}

/**
 * YouTube の言語の名前か(youtube-languages.ts の一覧の、日本語の画面・英語の画面の名前。地域の括弧書き・「（動画の言語）」などの注記は外して比べる)。
 * 字幕の画面の見出しが言語の名前でない(動画の言語が決まっていないと「字幕」になる)ことを見分けるのに使う
 */
export function isKnownYoutubeLanguage(name: string): boolean {
  const n = normalizeLanguageName(name);
  if (!n) return false;
  const base = baseLanguage(n);
  return Object.values(YOUTUBE_LANGUAGES).some((l) =>
    youtubeLanguageNames(l).some((x) => {
      const k = normalizeLanguageName(x);
      return k === n || baseLanguage(k) === base;
    }),
  );
}

/** 名前(比べる形)と、同じ言語のほかの画面の名前 */
function sameLanguageNames(name: string): string[] {
  const n = normalizeLanguageName(name);
  const same = Object.values(YOUTUBE_LANGUAGES).find((l) => youtubeLanguageNames(l).some((x) => normalizeLanguageName(x) === n));
  return same ? [n, ...youtubeLanguageNames(same).map(normalizeLanguageName)] : [n];
}

/** 地域の括弧書きを外した名前(比べる形。「ポルトガル語(ブラジル)」→「ポルトガル語」) */
function baseLanguage(normalized: string): string {
  return normalized.replace(/\([^()]*\)$/, "");
}

/** 入れる欄(md に文があるものだけ)。タイトルは改行できないので、改行は空白にする。欄に文字があれば消さずに止める */
export function youtubeTranslationRequests(t: YoutubeTranslation): Array<{ key: "title" | "description"; label: string; request: SnsFillRequest }> {
  return YOUTUBE_TRANSLATION_FIELDS.filter((f) => (t[f.key] ?? "").trim() !== "").map((f) => ({
    key: f.key,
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
