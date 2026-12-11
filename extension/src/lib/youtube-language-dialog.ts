// ショート動画の投稿(#258): YouTube Studio の新しい「言語」の画面の、言語のダイアログ(ytgn-language-dialog)。
// 一覧の言語を押すと開くダイアログに、その言語の「タイトルと説明」の欄・「音声」・「手動字幕起こし」が並ぶ(2026-12-11 のスクリーンショット)。
// 前の「タイトルと説明」だけのダイアログ(ytgn-metadata-editor)は shared/sns-youtube-translations.ts のセレクタで入れる。
// - タイトル・説明の欄の id はまだ実機で読み出していないので、ダイアログの中の書ける欄を、欄の名前(「タイトル」「説明」)で見分ける
// - ダイアログの言語の名前も、ダイアログの中に出ている文字のうち、言語の名前と同じものを読む
// - 欄に入れるだけで、ダイアログの「更新」は押さない(人が押す)。欄にもう文字があれば消さない
// sns-settings.js に入れてページ(ISOLATED の世界)で動く
import { fillSnsFields, type SnsFieldResult } from "../../../shared/sns";
import {
  isSameYoutubeLanguage,
  normalizeLanguageName,
  pickYoutubeTranslation,
  youtubeTranslationRequests,
  type YoutubeTranslation,
  type YoutubeTranslations,
} from "../../../shared/sns-youtube-translations";
import { YOUTUBE_LANGUAGES, youtubeLanguageNames } from "../../../shared/youtube-languages";

/** 言語のダイアログ */
export const LANGUAGE_DIALOG = "ytgn-language-dialog";
/** 見分けた欄に付ける印(fillSnsFields にセレクタで渡すため) */
const MARK = "data-last-one-click-field";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 大きさのある、見えている要素か(0×0 の要素・透明・見えないものは除く) */
export function hasBox(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const cv = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
  return cv ? cv.call(el, { opacityProperty: true, visibilityProperty: true }) : true;
}

/**
 * ダイアログ(か画面)が開いて見えているか。要素そのものか、中の要素のどれかに大きさがあれば開いている。
 * Studio は、一度開いた言語のダイアログ(ytgn-language-dialog)を、閉じたあとも中身を隠したままページに残す。
 * 外側の要素は大きさの無い行内の要素なので、getClientRects() では「出ている」と数えてしまい、
 * 「言語」の一覧で押しても「ほかのダイアログか字幕の画面が開いています」と止まっていた(2026-12-11)
 */
export function isOpen(el: Element): boolean {
  if (hasBox(el)) return true;
  for (const child of Array.from(el.querySelectorAll("*"))) if (hasBox(child)) return true;
  return false;
}

/** 開いている言語のダイアログ */
export function openLanguageDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(LANGUAGE_DIALOG)).filter(isOpen);
}

/** 言語の名前(比べる形)の一覧 */
let knownNames: Set<string> | undefined;
function isLanguageName(text: string): boolean {
  knownNames ??= new Set(Object.values(YOUTUBE_LANGUAGES).flatMap((l) => youtubeLanguageNames(l).map(normalizeLanguageName)));
  const n = normalizeLanguageName(text);
  return !!n && knownNames.has(n);
}

/**
 * ダイアログに出ている言語の名前(右上の「アラビア語」など)。
 * 見えている要素の、そのものの文字(子の要素の文字は含めない)が言語の名前と同じものを読む。
 * 1 つも無ければ null、違う言語が 2 つ以上あれば { ambiguous }
 */
export function readDialogLanguage(dialog: Element): string | null | { ambiguous: string[] } {
  const names: string[] = [];
  for (const el of [dialog, ...Array.from(dialog.querySelectorAll("*"))]) {
    const own = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!own || own.length > 60 || !isLanguageName(own) || !hasBox(el)) continue;
    if (!names.some((x) => isSameYoutubeLanguage(x, own) || normalizeLanguageName(x) === normalizeLanguageName(own))) names.push(own);
  }
  if (names.length === 0) return null;
  return names.length === 1 ? names[0]! : { ambiguous: names.slice(0, 5) };
}

type FieldKey = "title" | "description";
const KEYWORDS: Record<FieldKey, RegExp> = { title: /タイトル|title/i, description: /説明|description/i };

/** 欄の名前の文字から、タイトルか説明かを決める(両方の言葉があれば決めない) */
function keyOf(text: string): FieldKey | "both" | undefined {
  const t = KEYWORDS.title.test(text);
  const d = KEYWORDS.description.test(text);
  return t && d ? "both" : t ? "title" : d ? "description" : undefined;
}

/** 書ける欄(読むだけ・使えない欄は除く) */
function editors(dialog: Element): HTMLElement[] {
  const found = Array.from(dialog.querySelectorAll<HTMLElement>('textarea, input[type="text"], input:not([type]), [contenteditable="true"], [contenteditable=""]'));
  return found.filter(
    (el) =>
      hasBox(el) &&
      !el.hasAttribute("readonly") &&
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-readonly") !== "true" &&
      el.getAttribute("aria-disabled") !== "true" &&
      // 書ける欄の中の書ける欄は、外側の欄として 1 つに数える
      !found.some((other) => other !== el && other.contains(el)),
  );
}

/** 欄の名前。aria-label・placeholder・aria-labelledby、なければ近い外側の要素の見えている文字(欄の中の文字は除く) */
function fieldKey(el: HTMLElement, dialog: Element): FieldKey | undefined {
  const own = [el.getAttribute("aria-label"), el.getAttribute("placeholder")];
  for (const id of (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) own.push(document.getElementById(id)?.textContent ?? null);
  for (const text of own) {
    const k = text ? keyOf(text) : undefined;
    if (k === "title" || k === "description") return k;
  }
  const inner = el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? "" : (el.innerText ?? "").trim();
  let p = el.parentElement;
  for (let depth = 0; p && p !== dialog && depth < 8; depth++, p = p.parentElement) {
    let text = p.innerText ?? "";
    if (inner) text = text.replace(inner, "");
    const k = keyOf(text);
    if (k === "both") return undefined; // 「タイトルと説明」の見出しまで来た
    if (k) return k;
  }
  return undefined;
}

/** ダイアログの、訳のタイトルと説明の欄(見分けられたものだけ) */
export function findTranslationFields(dialog: Element): Partial<Record<FieldKey, HTMLElement>> {
  const list = editors(dialog);
  const keys = list.map((el) => fieldKey(el, dialog));
  const out: Partial<Record<FieldKey, HTMLElement>> = {};
  for (const key of ["title", "description"] as const) {
    const hits = list.filter((_, i) => keys[i] === key);
    if (hits.length === 1) out[key] = hits[0];
  }
  // 名前で見分けられない欄が残り、書ける欄がちょうど 2 つなら、上をタイトル・下を説明とする(画面の並び)
  if (list.length === 2 && (!out.title || !out.description)) {
    const [first, second] = list as [HTMLElement, HTMLElement];
    if (!out.title && out.description !== first) out.title = first;
    if (!out.description && out.title !== second) out.description = second;
    if (out.title === out.description) return {};
  }
  return out;
}

/** ダイアログの欄に入れた結果(md に文がある欄だけ) */
export type DialogFieldResult = { label: string; result: SnsFieldResult };

/**
 * 言語のダイアログ(dialog)の、訳のタイトルと説明の欄に入れる。欄が出るまで少し待つ。
 * 欄が 1 つも見つからなければ null。見つからない欄は "notFound"
 */
export async function fillDialogTranslation(dialog: Element, translation: YoutubeTranslation): Promise<DialogFieldResult[] | null> {
  let fields: Partial<Record<FieldKey, HTMLElement>> = {};
  for (let i = 0; i <= 30; i++) {
    fields = findTranslationFields(dialog);
    if (fields.title || fields.description) break;
    if (i < 30) await wait(100);
  }
  if (!fields.title && !fields.description) return null;
  for (const el of Array.from(document.querySelectorAll(`[${MARK}]`))) el.removeAttribute(MARK);
  const reqs = youtubeTranslationRequests(translation);
  const results: DialogFieldResult[] = [];
  for (const r of reqs) {
    const el = fields[r.key];
    if (!el) {
      results.push({ label: r.label, result: "notFound" });
      continue;
    }
    el.setAttribute(MARK, r.key);
    const [result] = await fillSnsFields([{ ...r.request, selectors: [`${LANGUAGE_DIALOG} [${MARK}="${r.key}"]`] }]);
    results.push({ label: r.label, result: result ?? "failed" });
  }
  for (const el of Array.from(document.querySelectorAll(`[${MARK}]`))) el.removeAttribute(MARK);
  return results;
}

/** 開いている言語のダイアログに入れた結果 */
export type YoutubeLanguageDialogResult =
  | { open: false }
  | {
      open: true;
      /** 開いている言語のダイアログが 2 つ以上ある */
      ambiguous?: true;
      /** ダイアログに出ている言語(読めなければ undefined) */
      language?: string;
      /** 出ている言語が 2 つ以上で決まらない */
      languages?: string[];
      /** md に、その言語のタイトルと説明が無い */
      missing?: true;
      /** タイトル・説明の欄が見つからない */
      noFields?: true;
      /** 入れた結果 */
      fields?: DialogFieldResult[];
    };

/**
 * 「言語」の画面で言語のダイアログが開いていれば、その言語の、md のタイトルと説明を欄に入れる。
 * 開いていなければ { open: false }(何もしない)。「更新」は押さない
 */
export async function fillYoutubeLanguageDialog(input: { translations: YoutubeTranslations }): Promise<YoutubeLanguageDialogResult> {
  const dialogs = openLanguageDialogs();
  if (dialogs.length === 0) return { open: false };
  if (dialogs.length > 1) return { open: true, ambiguous: true };
  const dialog = dialogs[0]!;
  const read = readDialogLanguage(dialog);
  if (read === null) return { open: true };
  if (typeof read !== "string") return { open: true, languages: read.ambiguous };
  const hit = pickYoutubeTranslation(input.translations, read);
  if (!hit) return { open: true, language: read, missing: true };
  const fields = await fillDialogTranslation(dialog, hit.translation);
  return fields ? { open: true, language: read, fields } : { open: true, language: read, noFields: true };
}
