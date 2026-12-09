// ショート動画の投稿(#258): YouTube Studio の動画の「字幕」の画面(言語の一覧)で、md の字幕ファイルの言語をまとめて入れる。
// sns-settings.js に入れてページ(ISOLATED の世界)で動く。呼ぶのは service worker(lib/sns-run.ts)。
// - md に字幕ファイルがある言語のうち、一覧に無い言語を「言語を追加」で全部足す
// - md の順に、字幕がまだ無い言語を 1 つ選び、その行の字幕の「追加」を押して字幕の画面を開き、字幕ファイルを入れる(fillYoutubeSubtitle と同じ)
// - 字幕の画面の「公開」「ドラフトを保存」は押さない(人が押す)。公開したあと、もう一度押すと次の言語に入れる
// - 画面の作りは、2026-12-09 に保存した Studio の「字幕」の画面(ytgn-video-translations-section・#add-translations-button、
//   言語の一覧の tp-yt-paper-item[test-id=<言語コード>]、行の ytgn-video-translation-row)から取った。
//   字幕がまだ無い行の「追加」ボタンは、保存した画面に無かった(マウスを載せたときに出る)ので推測。実機ではまだ確かめていない
import type { SnsFieldResult } from "../../../shared/sns";
import type { YoutubeSubtitleRequest } from "../../../shared/sns-youtube-subtitles";
import { isSameYoutubeLanguage, normalizeLanguageName } from "../../../shared/sns-youtube-translations";
import { safeClick, withForbid } from "./safe-click";
import { SNS_FORBID, fillYoutubeSubtitle } from "./sns-settings-fill";

/** 「字幕」の画面の「言語を追加」 */
export const YOUTUBE_ADD_LANGUAGE_BUTTON = ["ytgn-video-translations-section #add-translations-button", "#add-translations-button"];
/** 言語の一覧の行 */
const ROW = "ytgn-video-translation-row";
/** 行の、字幕の欄 */
const CAPTIONS_CELL = "ytgn-video-translation-cell-captions";
/** 「言語を追加」で開く言語の一覧の項目 */
const LANGUAGE_ITEM = "ytcp-text-menu tp-yt-paper-item";
/** 字幕の画面 */
const CAPTIONS_MODAL = "ytve-captions-editor-modal #video-editor-captions-modal-title";
/** 字幕の欄の「追加」(字幕がまだ無い言語) */
const ADD_TEXTS = ["追加", "Add"];

/** ページから返す結果 */
export type YoutubeSubtitleListResult =
  | { page: false }
  | {
      page: true;
      /** 「言語を追加」で足した言語 */
      added: string[];
      /** 足せなかった言語(一覧に名前が無いなど) */
      notAdded: string[];
      /** もう字幕が入っている言語(md の言語のうち) */
      done: string[];
      /** 字幕の画面を開いた言語と、入れた結果 */
      opened?: { language: string; result: SnsFieldResult };
      /** 字幕の画面を開けなかった言語(「追加」が見つからない) */
      noAddButton?: string;
      /** 今回入れていない、まだ字幕の無い言語(次に押したときに入れる) */
      rest: string[];
    };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shown = (el: Element) => el.getClientRects().length > 0;
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

function findShown(selectors: readonly string[], root: ParentNode = document): HTMLElement[] {
  for (const s of selectors) {
    try {
      const found = Array.from(root.querySelectorAll<HTMLElement>(s)).filter(shown);
      if (found.length) return found;
    } catch {
      // 読めないセレクタは飛ばす
    }
  }
  return [];
}

/** ytcp-button などの外側の要素なら、中のボタンを押す */
const pressTarget = (el: HTMLElement): HTMLElement => (el.tagName === "BUTTON" ? el : (el.querySelector<HTMLElement>("button") ?? el));

async function until<T>(get: () => T | undefined | null | false, times: number, ms = 100): Promise<T | undefined> {
  for (let i = 0; i <= times; i++) {
    const v = get();
    if (v) return v;
    if (i < times) await wait(ms);
  }
  return undefined;
}

/** 行の言語の名前(1 つ目の欄。「（動画の言語）」などの注記は比べるときに外す) */
function rowLanguage(row: Element): string {
  // 字幕の欄の状態の文字(「公開済み」など)を混ぜないよう、行の全体の文字は使わない
  const cell = row.querySelector("td") ?? row.querySelector("div") ?? row;
  return (cell.textContent ?? "").replace(/\s+/g, " ").trim();
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>(ROW)).filter(shown);
const findRow = (language: string) => rows().find((r) => isSameYoutubeLanguage(language, rowLanguage(r)) || normalizeLanguageName(rowLanguage(r)) === normalizeLanguageName(language));

/** 字幕の欄の「追加」。マウスを載せたときに出ることがあるので、載せてから探す */
async function captionsAddButton(row: HTMLElement): Promise<HTMLElement | undefined> {
  const cell = row.querySelector<HTMLElement>(CAPTIONS_CELL);
  if (!cell) return undefined;
  const find = () => {
    const buttons = Array.from(cell.querySelectorAll<HTMLElement>('button, ytcp-button, [role="button"]')).filter(shown);
    const outer = buttons.filter((b) => !buttons.some((o) => o !== b && o.contains(b)));
    return outer.find((b) => {
      const t = norm(`${b.textContent ?? ""}`) || norm(b.getAttribute("aria-label") ?? "");
      return ADD_TEXTS.some((x) => t === norm(x));
    });
  };
  const now = find();
  if (now) return now;
  const hover = row.querySelector<HTMLElement>(`${CAPTIONS_CELL} ytgn-video-translation-hover-cell`) ?? cell;
  for (const type of ["mouseover", "mouseenter", "pointerover", "pointerenter"]) hover.dispatchEvent(new MouseEvent(type, { bubbles: type.endsWith("over") }));
  return until(find, 10);
}

/** 字幕の欄に、もう字幕が入っているか(「追加」が無く、状態の文字(「公開済み」など)が出ている) */
const hasCaptions = (row: HTMLElement) => (row.querySelector(`${CAPTIONS_CELL} #status-info`)?.textContent ?? "").trim() !== "";

/** 「言語を追加」を押して、一覧から language を選ぶ。足せたら true */
async function addLanguage(language: string): Promise<boolean> {
  const add = findShown(YOUTUBE_ADD_LANGUAGE_BUTTON);
  if (add.length !== 1) return false;
  safeClick(pressTarget(add[0]!), "字幕の「言語を追加」");
  const items = await until(() => {
    const list = findShown([LANGUAGE_ITEM]);
    return list.length ? list : undefined;
  }, 30);
  const item = items?.find((el) => isSameYoutubeLanguage(language, (el.textContent ?? "").trim()) || norm(el.textContent ?? "") === norm(language));
  if (!item) {
    // 一覧を閉じる(開いたままにしない)。押す操作ではないので、Esc のキーを送るだけ
    const target = items?.[0] ?? document.body;
    for (const type of ["keydown", "keyup"]) target.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", bubbles: true, composed: true }));
    return false;
  }
  safeClick(item, `言語の一覧の「${language}」`);
  return !!(await until(() => findRow(language), 30));
}

/**
 * 「字幕」の画面(言語の一覧)なら、md の字幕ファイルの言語を足し、字幕の無い言語を 1 つ開いて字幕ファイルを入れる。
 * 「字幕」の画面でなければ { page: false }(何も押さない)
 */
export function fillYoutubeSubtitleList(reqs: YoutubeSubtitleRequest[]): Promise<YoutubeSubtitleListResult> {
  return withForbid(SNS_FORBID, async () => {
    if (findShown(YOUTUBE_ADD_LANGUAGE_BUTTON).length === 0) return { page: false } as const;
    const added: string[] = [];
    const notAdded: string[] = [];
    for (const r of reqs) {
      if (findRow(r.language)) continue;
      if (await addLanguage(r.language)) added.push(r.language);
      else notAdded.push(r.language);
    }
    const done: string[] = [];
    const todo: YoutubeSubtitleRequest[] = [];
    for (const r of reqs) {
      const row = findRow(r.language);
      if (!row) continue;
      if (hasCaptions(row)) done.push(r.language);
      else todo.push(r);
    }
    const target = todo.find((r) => r.file) ?? todo[0];
    if (!target) return { page: true, added, notAdded, done, rest: [] };
    const rest = todo.filter((r) => r !== target).map((r) => r.language);
    const button = await captionsAddButton(findRow(target.language)!);
    if (!button) return { page: true, added, notAdded, done, noAddButton: target.language, rest };
    safeClick(pressTarget(button), `「${target.language}」の字幕の「追加」`);
    const modal = await until(() => findShown([CAPTIONS_MODAL]).length > 0, 50);
    if (!modal) return { page: true, added, notAdded, done, noAddButton: target.language, rest };
    const result = await fillYoutubeSubtitle(target);
    return { page: true, added, notAdded, done, opened: { language: target.language, result }, rest };
  });
}
