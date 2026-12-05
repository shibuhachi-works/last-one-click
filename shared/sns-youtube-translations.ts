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
export function pickYoutubeTranslation(
  translations: YoutubeTranslations,
  language: string,
): { language: string; translation: YoutubeTranslation } | undefined {
  const want = normalizeLanguageName(language);
  if (!want) return undefined;
  const hit = Object.entries(translations).find(([k]) => normalizeLanguageName(k) === want);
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
 * chrome.scripting.executeScript で関数の文字だけをページに渡して動かすので、外の変数・import を使わない。読むだけで、押さない・書き換えない
 */
export function readYoutubeTranslationLanguage(selectors: string[]): string | null {
  for (const s of selectors) {
    try {
      const t = document.querySelector(s)?.textContent?.replace(/\s+/g, " ").trim();
      if (t) return t.slice(0, 60);
    } catch {
      // 読めないセレクタは飛ばす
    }
  }
  return null;
}
