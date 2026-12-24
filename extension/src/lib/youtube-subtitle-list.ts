// ショート動画の投稿(#258): YouTube Studio の動画の「言語」の画面で、md の字幕ファイルを言語ごとに入れる。
// sns-settings.js に入れてページ(ISOLATED の世界)で動く。呼ぶのは service worker(lib/sns-run.ts)。
// 1 回押すごとに、まだ入れていない言語を 1 つだけ開いて字幕ファイルを入れる(公開したあと、もう一度押すと次の言語):
// - 動画の言語(「動画の言語: 日本語」の言語)の字幕は、最後に、上の「手動でアップロード」で開くアップロードのダイアログに入れる。
//   字幕が入っているかを画面から読めないので、はじめは確かめるだけにし、もう一度押したときに開く
// - 字幕ファイルの無い言語は足さない(一覧にある言語は、字幕が入っているかを先に見る)
// - ほかの言語は、一覧に無ければ「言語を追加」で言語を選ぶ。開いた言語のダイアログの「手動字幕起こし」の「追加」で
//   字幕の画面を開き、字幕ファイルを入れる(fillYoutubeSubtitle と同じ)
// - 一覧にもうある言語は、行の言語を押してダイアログを開き、字幕の「追加」があるときだけ入れる(無ければ字幕が入っているとして閉じる)
// - 字幕の画面の「公開」「ドラフトを保存」、アップロードのダイアログの「続行」、言語のダイアログの「更新」は押さない(人が押す)
// - 言語のダイアログは Esc のキーで閉じ、閉じなければ右上の ✕ を押す(「更新」が押せる、保存していない変更があるときは押さない)。
//   「更新」のあと開いたままのダイアログ(「更新」がグレー)は、次に押したときに閉じてから続ける
// - 画面の作りは、2026-12-10 にメンテナーが実機の「言語」の画面から読み出した要素
//   (#default-language-title・#upload-default-language-button・#add-translations-button・言語の一覧の tp-yt-paper-item[test-id=<コード>]、
//   ytgn-language-dialog の #language-details-text-button-subtitles、一覧の行 ytgn-video-translation-row)から取った。
//   Studio の画面の言語は日本語と英語だけを見る(ほかの言語は #344)
import type { SnsFieldResult } from "../../../shared/sns";
import type { YoutubeSubtitleRequest } from "../../../shared/sns-youtube-subtitles";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, YOUTUBE_SUBTITLE_UPLOAD_DIALOG } from "../../../shared/sns-youtube-subtitles";
import { isSameYoutubeLanguage, normalizeLanguageName, pickYoutubeTranslation, type YoutubeTranslation, type YoutubeTranslations } from "../../../shared/sns-youtube-translations";
import { YOUTUBE_LANGUAGES, youtubeLanguageNames } from "../../../shared/youtube-languages";
import { safeClick, withForbid } from "./safe-click";
import { SNS_FORBID, fillYoutubeSubtitle } from "./sns-settings-fill";
import { fillDialogTranslation, dialogUpdateState, findDialogCloseButton, isOpen, openLanguageDialogs, readDialogLanguage, type DialogFieldResult } from "./youtube-language-dialog";

/** 「言語」の画面の「言語を追加」 */
export const YOUTUBE_ADD_LANGUAGE_BUTTON = ["ytgn-video-translations-section #add-translations-button", "#add-translations-button"];
/** 「動画の言語: 日本語」の見出し */
export const VIDEO_LANGUAGE_TITLE = "#default-language-title";
/** 動画の言語の「手動でアップロード」 */
export const UPLOAD_DEFAULT_BUTTON = "#upload-default-language-button";
/** 一覧の行と、行の言語のボタン */
export const ROW = "ytgn-video-translation-row";
export const ROW_LANGUAGE = "td button";
/** 「言語を追加」で開く言語の一覧の項目(test-id に言語コード) */
export const LANGUAGE_ITEM = "ytcp-text-menu tp-yt-paper-item";
/** 言語のダイアログの「手動字幕起こし」の「追加」 */
export const DIALOG_SUBTITLES_BUTTON = "ytgn-language-dialog #language-details-text-button-subtitles";
/** 字幕の画面(見出しの言語の名前)。見出しの id は無くなったので(2026-12-22 実機)、もう一度押したときの読み取りと同じセレクタのどれかで探す */
const CAPTIONS_MODAL = YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS.join(", ");
/**
 * 「追加」を押してから字幕の画面が開くのを待つ回数(100ms ずつ。20 秒)。開いたらすぐ進む。
 * 字幕の画面は動画と音の波形を読み込むので、開くまでに時間がかかることがある
 */
const CAPTIONS_OPEN_WAIT_TICKS = 200;
/** 字幕の「追加」の文字(字幕がまだ無い言語。入っていれば「編集」などになる) */
const ADD_TEXTS = ["追加", "Add"];
/** この画面でさらに押さない文字(言語のダイアログの「更新」) */
const LIST_FORBID = [...SNS_FORBID, "更新", "Update"];

/** ページから返す結果 */
export type YoutubeSubtitleListResult =
  | { page: false }
  | {
      page: true;
      /** 画面の「動画の言語」(読めなければ undefined) */
      videoLanguage?: string;
      /** 字幕が入っているとみた言語(md の言語のうち。この画面で入れた言語も含む) */
      done: string[];
      /** 字幕の画面(かアップロードのダイアログ)を開いた言語と、入れた結果。video: 動画の言語(「手動でアップロード」で開いた) */
      opened?: { language: string; result: SnsFieldResult; video?: boolean };
      /** 動画の言語の字幕を入れるか、人に確かめる(字幕が入っているかを画面から読めないため。もう一度押すと入れる) */
      askVideo?: string;
      /** 字幕ファイルが無く、入れられない言語(字幕が入っている言語は含めない) */
      noFile?: string[];
      /** 言語のダイアログを開いて、md のタイトルと説明を入れた言語と、欄ごとの結果(「更新」は人が押す) */
      translated?: { language: string; fields: DialogFieldResult[] };
      /** タイトルと説明が入っているとみた言語(md の youtube_translations の言語のうち。欄に文字があった) */
      titled?: string[];
      /** 開けなかった言語と、どこで止まったか(fields: 言語のダイアログにタイトル・説明の欄が見つからない) */
      stuck?: { language: string; at: "menu" | "dialog" | "editor" | "upload" | "close" | "fields" };
      /** 開いているダイアログがあって、始められなかった */
      busy?: boolean;
      /** 今回入れていない、まだ字幕(かタイトルと説明)の無い言語と、その言語で残っているもの(次に押したときに入れる。順に入れる) */
      rest: YoutubeSubtitleListRest[];
    };

/**
 * まだ入れていない言語と、残っているもの。subtitle: 字幕ファイル、titles: タイトルと説明、video: 動画の言語(字幕だけ。タイトルと説明は「詳細」のもの)。
 * タイトルと説明を入れたばかりの言語は、字幕だけが残る(タイトルと説明は人が「更新」を押す)
 */
export type YoutubeSubtitleListRest = { language: string; subtitle?: true; titles?: true; video?: true };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shown = (el: Element) => el.getClientRects().length > 0;
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const findShown = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(shown);

/** ytcp-button などの外側の要素なら、中のボタンを押す */
const pressTarget = (el: HTMLElement): HTMLElement => (el.tagName === "BUTTON" ? el : (el.querySelector<HTMLElement>("button") ?? el));

/** 続けて入れる流れが止められた(fillYoutubeSubtitleList の alive が false になった)。待ったあと、押す前・入れる前に投げる */
export class YoutubeListCancelled extends Error {
  constructor() {
    super("youtube list auto cancelled");
  }
}

const untilAlive = <T>(get: () => T | undefined | null | false, times: number, alive?: () => boolean) => until(get, times, 100, alive);

/** alive が false なら YoutubeListCancelled を投げる(止められたあとに、古い md で押さない・入れないため) */
function checkAlive(alive?: () => boolean): void {
  if (alive && !alive()) throw new YoutubeListCancelled();
}

async function until<T>(get: () => T | undefined | null | false, times: number, ms = 100, alive?: () => boolean): Promise<T | undefined> {
  for (let i = 0; i <= times; i++) {
    checkAlive(alive);
    const v = get();
    if (v) return v;
    if (i < times) await wait(ms);
  }
  return undefined;
}

const sameLanguage = (a: string, b: string) => isSameYoutubeLanguage(a, b) || normalizeLanguageName(a) === normalizeLanguageName(b);

/** 「動画の言語: 日本語」(英語の画面は「Video language: Japanese」)の言語の名前 */
function readVideoLanguage(): string | undefined {
  const title = document.querySelector(VIDEO_LANGUAGE_TITLE)?.textContent ?? "";
  const m = /[:：]\s*(.+)$/.exec(title.replace(/\s+/g, " ").trim());
  return m ? m[1]!.trim() : undefined;
}

/** md の言語の名前の、言語コード(一覧の項目の test-id と比べる) */
function languageCode(language: string): string | undefined {
  return Object.entries(YOUTUBE_LANGUAGES).find(([, l]) => youtubeLanguageNames(l).some((n) => sameLanguage(language, n)))?.[0];
}

const rows = () => findShown(ROW);
const rowLanguage = (row: HTMLElement) => (row.querySelector(ROW_LANGUAGE)?.textContent ?? "").replace(/\s+/g, " ").trim();
const findRow = (language: string) => rows().find((r) => sameLanguage(language, rowLanguage(r)));

/**
 * この画面(動画)で、もう字幕を入れた(か入っているとみた)言語と、動画の言語を入れるか確かめたか。ページを読み直すまで覚えておく(「公開」したかは見ない)。
 * titled は、言語のダイアログでタイトルと説明の欄に文字があった言語(拡張が入れただけの言語は入れない。「更新」を押したかは、次に開いたときに欄で見る)
 */
function stateHere(): { done: Set<string>; titled: Set<string>; askedVideo: boolean } {
  const g = globalThis as unknown as { __lastOneClickSubtitleListDone?: { path: string; done: Set<string>; titled: Set<string>; askedVideo: boolean } };
  const path = location.pathname.replace(/\/translations.*$/, "");
  if (!g.__lastOneClickSubtitleListDone || g.__lastOneClickSubtitleListDone.path !== path)
    g.__lastOneClickSubtitleListDone = { path, done: new Set(), titled: new Set(), askedVideo: false };
  return g.__lastOneClickSubtitleListDone;
}

const pressEscape = (target: Element) => {
  for (const type of ["keydown", "keyup"]) target.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", bubbles: true, composed: true }));
};

/** 「言語を追加」で言語を選ぶ。言語のダイアログが開けば true */
async function addLanguage(language: string, alive?: () => boolean): Promise<boolean> {
  const add = YOUTUBE_ADD_LANGUAGE_BUTTON.map(findShown).find((x) => x.length) ?? [];
  if (add.length !== 1) return false;
  safeClick(pressTarget(add[0]!), "「言語を追加」");
  const items = await until(() => {
    const list = findShown(LANGUAGE_ITEM);
    return list.length ? list : undefined;
  }, 30, 100, alive);
  const code = languageCode(language);
  const item =
    (code ? items?.find((el) => el.getAttribute("test-id") === code) : undefined) ??
    items?.find((el) => isSameYoutubeLanguage(language, (el.textContent ?? "").trim()) || norm(el.textContent ?? "") === norm(language));
  if (!item) {
    // 一覧を閉じる(開いたままにしない)。押す操作ではないので、Esc のキーを送るだけ
    pressEscape(items?.[0] ?? document.body);
    return false;
  }
  checkAlive(alive);
  safeClick(item, `言語の一覧の「${language}」`);
  return !!(await until(dialogShown, 50, 100, alive));
}

/** 言語のダイアログが開いて、中身が出ている */
const dialogShown = () => findShown(DIALOG_SUBTITLES_BUTTON).length > 0 || openLanguageDialogs().length > 0;

/** 言語のダイアログの「手動字幕起こし」の「追加」。字幕が入っていて「追加」でなければ undefined */
function dialogAddButton(): HTMLElement | undefined {
  const b = findShown(DIALOG_SUBTITLES_BUTTON)[0];
  if (!b) return undefined;
  const t = norm(b.textContent ?? "") || norm(b.getAttribute("aria-label") ?? "");
  return ADD_TEXTS.some((x) => t === norm(x)) ? b : undefined;
}

/** 1 つの言語で入れるもの(字幕ファイルと、タイトルと説明) */
type Target = { language: string; sub?: YoutubeSubtitleRequest; tr?: YoutubeTranslation; video?: boolean };

/**
 * 「言語」の画面なら、まだ字幕(かタイトルと説明)を入れていない言語を 1 つ開いて入れる。
 * - タイトルと説明(md の youtube_translations など)は、言語のダイアログの欄に入れて、ダイアログを開いたままにする(「更新」は人が押す)。
 *   欄にもう文字があれば入っているとみて、同じ言語の字幕・次の言語へ進む
 * - 字幕ファイルは、言語のダイアログの「手動字幕起こし」の「追加」で字幕の画面を開いて入れる
 * 「言語」の画面でなければ { page: false }(何も押さない)
 * alive(続けて入れるとき): 待ったあと、押す前・入れる前に確かめ、false なら YoutubeListCancelled を投げる(止められた流れで押さない・入れない)
 */
export function fillYoutubeSubtitleList(reqs: YoutubeSubtitleRequest[], translations?: YoutubeTranslations | null, alive?: () => boolean): Promise<YoutubeSubtitleListResult> {
  return withForbid(LIST_FORBID, async () => {
    const until = <T>(get: () => T | undefined | null | false, times: number) => untilAlive(get, times, alive);
    const check = () => checkAlive(alive);
    check();
    const onPage = YOUTUBE_ADD_LANGUAGE_BUTTON.some((s) => findShown(s).length > 0) || findShown(UPLOAD_DEFAULT_BUTTON).length > 0;
    if (!onPage) return { page: false } as const;
    const videoLanguage = readVideoLanguage();
    const state = stateHere();
    const here = state.done;
    const titled = state.titled;
    const noFile = new Set<string>();
    const isVideo = (language: string) => !!videoLanguage && sameLanguage(language, videoLanguage);
    // ほかの言語を md の順に入れ、動画の言語は最後(アップロードのとき「動画の要素」で入れていることが多いため)。
    // タイトルと説明は、字幕と同じ言語ならその言語といっしょに、字幕の無い言語は字幕の言語のあとに入れる。
    // 動画の言語のタイトルと説明は「詳細」のものなので、ここでは入れない
    const trs = Object.entries(translations ?? {});
    const trFor = (language: string) => (translations ? pickYoutubeTranslation(translations, language) : undefined);
    const targets: Target[] = [
      ...reqs.filter((r) => !isVideo(r.language)).map((r) => ({ language: r.language, sub: r, tr: trFor(r.language)?.translation })),
      ...trs
        .filter(([language]) => !isVideo(language) && !reqs.some((r) => trFor(r.language)?.language === language))
        .map(([language, tr]) => ({ language, tr })),
      ...reqs.filter((r) => isVideo(r.language)).map((r) => ({ language: r.language, sub: r, video: true })),
    ];
    const needSub = (t: Target) => !!t.sub && !here.has(t.sub.language) && !noFile.has(t.sub.language);
    const needTr = (t: Target) => !!t.tr && !titled.has(t.language);
    let justTranslated: string | undefined;
    const left = () => targets.filter((t) => needSub(t) || (needTr(t) && t.language !== justTranslated));
    const result = (extra: Partial<Extract<YoutubeSubtitleListResult, { page: true }>>): YoutubeSubtitleListResult => ({
      page: true,
      videoLanguage,
      done: reqs.filter((r) => here.has(r.language)).map((r) => r.language),
      rest: left().map((t) => ({
        language: t.language,
        ...(needSub(t) ? { subtitle: true as const } : {}),
        ...(needTr(t) && t.language !== justTranslated ? { titles: true as const } : {}),
        ...(t.video ? { video: true as const } : {}),
      })),
      ...(noFile.size ? { noFile: [...noFile] } : {}),
      ...(titled.size ? { titled: targets.filter((t) => t.tr && titled.has(t.language)).map((t) => t.language) } : {}),
      ...extra,
    });
    // 言語のダイアログを閉じる。Esc のキーで閉じなければ、右上の「閉じる」(✕)を押す(実機の Studio は Esc で閉じないことがある。2026-12-11)。
    // 閉じるのは、タイトルと説明が入っていて「更新」の要らないときだけ(入れたばかりの欄は、閉じずに人が「更新」を押す)。
    // 「更新」が押せる(保存していない変更がある)ときは ✕ を押さない
    const closeDialog = async () => {
      const dialog = openLanguageDialogs()[0];
      if (!dialog) return true;
      check();
      pressEscape(dialog);
      if (await until(() => openLanguageDialogs().length === 0, 10)) return true;
      // 「更新」が押せる(保存していない変更がある)ときは、✕ で閉じると変更が消えるので押さない
      if (dialogUpdateState(dialog) === "unsaved") return false;
      const close = findDialogCloseButton(dialog);
      if (!close) return false;
      check();
      safeClick(close, "言語のダイアログの「閉じる」(✕)");
      return !!(await until(() => openLanguageDialogs().length === 0, 30));
    };
    // ほかのダイアログ・字幕の画面が開いていれば、何も押さない(続けて押すと、開いている画面に重なるため)。
    // 閉じたダイアログは、中身を隠したままページに残るので、中身が見えているかで見る
    const openNow = (selector: string) => Array.from(document.querySelectorAll(selector)).some(isOpen);
    // 言語のダイアログが 1 つだけ開いていて、「更新」がグレー(保存済み)なら、閉じてから続ける(人が「更新」を押したあと、開いたままのとき)
    {
      const open = openLanguageDialogs();
      if (open.length === 1 && !openNow(YOUTUBE_SUBTITLE_UPLOAD_DIALOG) && !openNow(CAPTIONS_MODAL) && dialogUpdateState(open[0]!) === "saved") {
        const shown = readDialogLanguage(open[0]!);
        if (!(await closeDialog())) return result({ stuck: { language: typeof shown === "string" ? shown : "言語", at: "close" } });
      }
    }
    if (openLanguageDialogs().length || openNow(YOUTUBE_SUBTITLE_UPLOAD_DIALOG) || openNow(CAPTIONS_MODAL)) {
      return result({ busy: true });
    }
    const finish = async (target: YoutubeSubtitleRequest, video = false) => {
      check();
      const r = await fillYoutubeSubtitle(target);
      if (r === "filled") here.add(target.language);
      return result({ opened: { language: target.language, result: r, ...(video ? { video: true } : {}) } });
    };

    for (const target of targets) {
      if (!needSub(target) && !needTr(target)) continue;
      const sub = needSub(target) ? target.sub : undefined;
      if (target.video && sub) {
        // 動画の言語は、字幕が入っているかを画面から読めない。最初は確かめるだけにして、もう一度押したら「手動でアップロード」を開く
        if (!sub.file) {
          noFile.add(sub.language);
          continue;
        }
        if (!state.askedVideo) {
          state.askedVideo = true;
          return result({ askVideo: sub.language });
        }
        const up = findShown(UPLOAD_DEFAULT_BUTTON)[0];
        if (!up) return result({ stuck: { language: sub.language, at: "upload" } });
        check();
        safeClick(pressTarget(up), `動画の言語(${sub.language})の「手動でアップロード」`);
        if (!(await until(() => findShown(YOUTUBE_SUBTITLE_UPLOAD_DIALOG).length > 0, 50))) return result({ stuck: { language: sub.language, at: "upload" } });
        return finish(sub, true);
      }
      const tr = needTr(target) ? target.tr : undefined;
      const row = findRow(target.language);
      if (row) {
        // 一覧にもうある言語: ダイアログを開いて、タイトルと説明・字幕の「追加」を見る(ファイルが要るかは、そのあとで見る)
        const name = row.querySelector<HTMLElement>(ROW_LANGUAGE);
        if (!name) return result({ stuck: { language: target.language, at: "dialog" } });
        check();
        safeClick(name, `一覧の「${target.language}」`);
        if (!(await until(dialogShown, 50))) return result({ stuck: { language: target.language, at: "dialog" } });
      } else if (!tr && !sub?.file) {
        // 一覧に無く、入れるもの(タイトルと説明・字幕ファイル)も無い言語は足さない
        if (sub) noFile.add(sub.language);
        continue;
      } else if (!(await addLanguage(target.language, alive))) {
        return result({ stuck: { language: target.language, at: dialogShown() ? "dialog" : "menu" } });
      }
      if (tr) {
        // 開いたダイアログが、違う言語のものなら入れない(違う言語の欄に入れないため)。名前が読めなければ、押した言語のものとみる
        const dialog = openLanguageDialogs()[0];
        const shownLanguage = dialog ? readDialogLanguage(dialog) : null;
        if (!dialog || (typeof shownLanguage === "string" && !sameLanguage(target.language, shownLanguage))) {
          return result({ stuck: { language: target.language, at: "dialog" } });
        }
        check();
        const fields = await fillDialogTranslation(dialog, tr);
        if (!fields) return result({ stuck: { language: target.language, at: "fields" } });
        if (fields.every((f) => f.result === "notEmpty")) {
          // 欄にもう文字がある(前に入れて「更新」した)。入っているとみて、同じ言語の字幕・次の言語へ
          titled.add(target.language);
        } else {
          // 入れた(か入れられなかった)。ダイアログは開いたままにして、人が確かめて「更新」を押す
          justTranslated = target.language;
          return result({ translated: { language: target.language, fields } });
        }
      }
      const add = sub ? dialogAddButton() : undefined;
      if (!sub || !add || !sub.file) {
        // 字幕が要らない・入っている(「追加」でない)か、入れるファイルが無い。ダイアログを閉じて次の言語へ
        if (sub && add) noFile.add(sub.language);
        else if (sub) here.add(sub.language);
        if (!(await closeDialog())) return result({ stuck: { language: target.language, at: "close" } });
        continue;
      }
      check();
      safeClick(pressTarget(add), `「${sub.language}」の「手動字幕起こし」の「追加」`);
      if (!(await until(() => findShown(CAPTIONS_MODAL).length > 0, CAPTIONS_OPEN_WAIT_TICKS))) return result({ stuck: { language: sub.language, at: "editor" } });
      return finish(sub);
    }
    return result({});
  });
}

/**
 * 人が「更新」「公開」を押し終えて、次を入れられる状態か(fillYoutubeSubtitleList が busy を返さない状態)。
 * 字幕の画面・アップロードのダイアログが閉じていて、言語のダイアログが無いか、1 つだけで「更新」がグレー(保存済み)のとき true。
 * 「言語」の画面でなくなったら "left"。読むだけで、押さない
 */
export function youtubeListTurn(): boolean | "left" {
  const onPage = YOUTUBE_ADD_LANGUAGE_BUTTON.some((s) => findShown(s).length > 0) || findShown(UPLOAD_DEFAULT_BUTTON).length > 0;
  if (!onPage) return "left";
  const openNow = (selector: string) => Array.from(document.querySelectorAll(selector)).some(isOpen);
  if (openNow(YOUTUBE_SUBTITLE_UPLOAD_DIALOG) || openNow(CAPTIONS_MODAL)) return false;
  const dialogs = openLanguageDialogs();
  return dialogs.length === 0 || (dialogs.length === 1 && dialogUpdateState(dialogs[0]!) === "saved");
}
