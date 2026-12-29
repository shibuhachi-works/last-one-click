// ショート動画の投稿(#258)の「<サービス> の下書きを作成」の中身。service worker(background.ts)で動かす。
// ポップアップは、md から入れるもの(文・設定・画像・字幕ファイル)をまとめて渡したら閉じる(note・追加の対応先と同じ)。
// ここで activeTab の今のタブに 1 回ずつ関数を動かして欄に入れ、途中と結果は、そのページの右下の知らせ(バナー)に出す。
// 動画は人が選ぶ。投稿のボタンは押さない。押す操作は sns-settings.js(safeClick を通す)の中だけ。
// chrome.scripting には直接触らず、exec(タブに 1 回入れて、最初のフレームの答えを返す)を通す(テストで差し替えるため)
import {
  fillSnsFields,
  onlyUserFixable,
  openHintOf,
  postLabelOf,
  quotedList,
  settingChoices,
  shownLabel,
  snsFillMessage,
  snsRequests,
  snsSettingRequests,
  syncDraftText,
  type DraftSyncResult,
  type SnsExpand,
  type SnsFieldResult,
  type SnsImageFile,
  type SnsOpenPost,
  type SnsService,
  type SnsSettingRequest,
} from "../../../shared/sns";
import type { SnsFrontMatterKey } from "../../../shared/sns";
import { readSnsPostState, type SnsOpenUrl, type SnsPostState } from "../../../shared/sns-open-url";
import { SNS_SERVICES } from "../../../shared/sns-services";
import {
  YOUTUBE_TRANSLATION_FIELDS,
  YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS,
  isKnownYoutubeLanguage,
  pickYoutubeTranslation,
  readYoutubeTranslationLanguage,
  youtubeTranslationRequests,
  type YoutubeTranslations,
} from "../../../shared/sns-youtube-translations";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, pickYoutubeSubtitle, type YoutubeSubtitleRequest, type YoutubeSubtitles } from "../../../shared/sns-youtube-subtitles";
import { YOUTUBE_STEP_SPEC, readYoutubeStepsBusy, readYoutubeUploadStep, type YoutubeStepPlan } from "../../../shared/sns-youtube-steps";
import type { YoutubeSubtitleListResult, YoutubeSubtitleListRest } from "./youtube-subtitle-list";
import type { DialogFieldResult, YoutubeLanguageDialogResult } from "./youtube-language-dialog";
import { getUiLang, listSep, t } from "../../../shared/messages";
import { readPageLang, snsUiLanguageSupported } from "../../../shared/sns-ui-language";

/** ポップアップから受け取る、入れるもの一式(関数を含まない。メッセージで渡せる形) */
export type SnsPlan = {
  tabId: number;
  serviceId: string;
  /** md のサービスごとの文・設定の値 */
  texts: Partial<Record<SnsFrontMatterKey, string>>;
  translations?: YoutubeTranslations;
  subtitles?: YoutubeSubtitles;
  /** md に書いた画像・字幕ファイルの場所 → ポップアップが見つけたファイル(見つからなかったものは無い) */
  files: Record<string, SnsImageFile>;
};

/**
 * 結果の知らせ。ok は入れ終えた、error は入らなかったものがある・入れられなかった。
 * youtubeSteps があれば(YouTube の「詳細」に入れたとき)、ページで知らせに「次へ」を付け、「動画の要素」でそれを入れる(lib/youtube-steps.ts)
 */
export type SnsOutcome = {
  text: string;
  kind: "ok" | "error";
  /** 利用者が直せば済むもの(表示言語・md に書いていないなど)。「不具合を報告」を出さない */
  fixable?: true;
  youtubeSteps?: YoutubeStepPlan;
  /** YouTube の「言語」の画面で、人が「更新」「公開」を押したら、ページで続けて次の言語を入れる(lib/youtube-subtitle-list-auto.ts) */
  youtubeList?: YoutubeListAutoInput;
  /** subtitleListOutcome が、人が押したあとに続けて入れられる結果だと判断した */
  youtubeListContinues?: true;
};

/** 「言語」の画面で続けて入れるときに、ページに渡すもの(関数を含まない) */
export type YoutubeListAutoInput = {
  requests: YoutubeSubtitleRequest[];
  translations: YoutubeTranslations | null;
  /** 今入れた所(youtubeListStepKey)。同じ所をもう一度入れることになったら止める */
  step: string;
};

/** 「言語」の画面で入れた所の印(「タイトルと説明」か「字幕」と、その言語) */
export function youtubeListStepKey(r: YoutubeSubtitleListResult): string {
  if (!r.page) return "";
  if (r.translated) return `titles:${r.translated.language}`;
  if (r.opened) return `subtitle:${r.opened.language}`;
  return "";
}

/** タブに 1 回入れて、最初のフレームの答えを返す。func か files のどちらか。world を書かなければ ISOLATED */
export type SnsInject = { func?: (...args: never[]) => unknown; args?: unknown[]; files?: string[]; world?: "MAIN" | "ISOLATED" };
export type SnsExec = (inject: SnsInject) => Promise<unknown>;
/** タブを url に移し、新しいページに知らせを出し直せたら true。移れなければ false(投げない) */
export type SnsNavigate = (url: string) => Promise<boolean>;

/** 移ったあと、投稿の欄が出るのを待つ間隔と回数(合わせて 15 秒) */
const OPEN_WAIT_MS = 500;
const OPEN_WAIT_TRIES = 30;

/** ページに置く、押す操作と知らせのファイル(sns-settings.ts をビルドしたもの) */
export const SNS_PAGE_SCRIPT = "sns-settings.js";

export function snsServiceById(id: string): SnsService | undefined {
  return SNS_SERVICES.find((s) => s.id === id);
}

const fail = (text: string): SnsOutcome => ({ text, kind: "error" });
/** 利用者が画面・md・ファイルを直せば済む理由で、入れられなかった */
const failFixable = (text: string): SnsOutcome => ({ text, kind: "error", fixable: true });

/**
 * ページで「動画の要素」などに入れている途中なら、断る文を返す(人がポップアップから押し直したとき)。
 * ページの知らせ(「次へ」のボタン付き)を消さないよう、知らせを出す前に確かめ、文はポップアップに返す
 */
export async function snsPageBusyError(serviceId: string, exec: SnsExec): Promise<string | null> {
  if (serviceId !== "youtube") return null;
  if ((await exec({ func: readYoutubeStepsBusy })) !== true) return null;
  return t("yt_busy");
}

/**
 * 開いている画面の表示言語が日本語・英語以外だと分かったら、断る文を返す(#351)。
 * ボタン・欄を探す文字と押さない文字の一覧が日本語・英語だけなので、ほかの言語の画面では何も入れず・何も押さない。
 * lang が空・読めないときは null(今までどおり進める)
 */
export async function snsUiLanguageError(serviceId: string, exec: SnsExec): Promise<string | null> {
  let lang: unknown;
  try {
    lang = await exec({ func: readPageLang });
  } catch {
    return null;
  }
  if (typeof lang !== "string" || snsUiLanguageSupported(lang)) return null;
  return serviceId === "youtube" ? `${t("sns_ui_lang_unsupported")}${t("sns_ui_lang_youtube_hint")}` : t("sns_ui_lang_unsupported");
}

/**
 * md の文・設定を、開いているそのサービスの画面に入れる。投げずに、知らせる文を返す。
 * null は、ページの側が知らせをもう出した(段に分かれた投稿の画面。知らせの「次へ」で続ける)
 */
export async function runSnsFill(plan: SnsPlan, exec: SnsExec, navigate?: SnsNavigate, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<SnsOutcome | null> {
  const service = snsServiceById(plan.serviceId);
  if (!service) return fail(t("sns_service_unknown"));
  // 表示言語が日本語・英語以外の画面なら、欄に入れる・押す前に止める
  const lang = await snsUiLanguageError(service.id, exec);
  if (lang) return failFixable(lang);
  try {
    if (service.steps) return await runSteps(service, plan, exec);
    if (service.openUrl && navigate && snsRequests(service, plan.texts).length + snsSettingRequests(service, plan.texts).length > 0) {
      const opened = await openByUrl(service.openUrl, exec, navigate, sleep);
      if (opened === "typed") return failFixable(t("sns_open_url_typed", [service.name, openHintOf(service)]));
      if (opened === "failed") return fail(t("sns_open_url_failed", [service.name, openHintOf(service)]));
    }
    return await run(service, plan, exec);
  } catch (e) {
    return fail(t("msg_sns_fill_failed_why", [service.name, (e as Error).message]));
  }
}

/**
 * 投稿の画面が開いていなければ、URL に移って開き、欄が出るのを待つ。typed は、書きかけの文字があって移らなかった。
 * failed は、移れなかったか、待っても欄が出なかった(ログインしていないなど)。後ろのホームの欄や返信の欄に入れないよう、入れずに止める
 */
async function openByUrl(spec: SnsOpenUrl, exec: SnsExec, navigate: SnsNavigate, sleep: (ms: number) => Promise<void>): Promise<"ready" | "typed" | "failed"> {
  const read = (dialogOnly: boolean) => exec({ func: readSnsPostState, args: [spec, dialogOnly] }) as Promise<SnsPostState | undefined>;
  const now = await read(false);
  if (now === "typed") return "typed";
  if (now !== "closed") return "ready";
  if (!(await navigate(spec.url))) return "failed";
  // 出てすぐの欄は、ページがまだ作り直すことがある。続けて 2 回見えたら入れる
  let seen = 0;
  for (let i = 0; i < OPEN_WAIT_TRIES && seen < 2; i++) {
    await sleep(OPEN_WAIT_MS);
    // ページが移っている途中は動かせないことがあるので、次の回で見直す
    seen = (await read(true).catch(() => undefined)) === "open" ? seen + 1 : 0;
  }
  return seen >= 2 ? "ready" : "failed";
}

/**
 * 段に分かれた投稿の画面(Instagram)。ページに置いた sns-settings.js の関数に、入れるもの一式を渡す。
 * ページが今の段を見分けて入れ、知らせ(「次へ」のボタン付き)も出す(extension/src/lib/sns-steps-run.ts)
 */
async function runSteps(service: SnsService, plan: SnsPlan, exec: SnsExec): Promise<SnsOutcome | null> {
  const input = { serviceId: service.id, texts: plan.texts, files: plan.files, title: `Last One Click for ${service.name}`, accent: service.color };
  const r = await exec({
    func: (i: typeof input) => (globalThis as unknown as { __lastOneClickSnsSteps?: (i: unknown) => Promise<string> }).__lastOneClickSnsSteps?.(i),
    args: [input],
  });
  if (r === "done") return null;
  if (r === "busy") return failFixable(t("sns_screen_busy", [service.name]));
  return fail(t("sns_screen_failed", [service.name]));
}

async function run(service: SnsService, plan: SnsPlan, exec: SnsExec): Promise<SnsOutcome> {
  const reqs = snsRequests(service, plan.texts);
  const settings = snsSettingRequests(service, plan.texts);
  const { translations, subtitles } = plan;
  // YouTube の言語の字幕の画面が開いていれば、その言語の字幕ファイルだけを入れる(md に無ければ知らせる。「詳細」の欄には入れない)
  if (service.id === "youtube") {
    // 閉じた字幕の画面が見えないまま残っていても、開いていることにしない(「詳細」や「タイトルと説明」に入れられなくなるため)
    const read = (await exec({ func: readYoutubeTranslationLanguage, args: [YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true] })) as ReturnType<typeof readYoutubeTranslationLanguage> | undefined;
    if (read && typeof read === "object" && Array.isArray(read.ambiguous)) {
      return fail(t("yt_sub_ambiguous", [read.ambiguous.join(listSep())]));
    }
    if (typeof read === "string" && read) return fillSubtitle(plan, subtitles, read, exec);
  }
  // YouTube の「字幕」で「タイトルと説明」のダイアログが開いていれば、その言語のタイトルと説明だけを入れる
  // (md に訳が無くても、ダイアログが開いていれば「詳細」の欄には入れず、訳が無いことを知らせる)
  if (translations || service.id === "youtube") {
    const read = (await exec({ func: readYoutubeTranslationLanguage, args: [YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS] })) as ReturnType<typeof readYoutubeTranslationLanguage> | undefined;
    if (read && typeof read === "object" && Array.isArray(read.ambiguous)) {
      // 言語のダイアログが 2 つ以上出ていて、どの言語か決まらない。開いていないのとは違うので、「詳細」の欄や設定にも入れずに止める
      return fail(t("yt_tr_ambiguous", [read.ambiguous.join(listSep())]));
    }
    const language = typeof read === "string" ? read : null;
    if (language && !translations) {
      return failFixable(t("yt_tr_no_md", [language]));
    }
    if (language && translations) return fillTranslation(translations, language, exec);
    // 新しい「言語」の画面で、言語のダイアログ(タイトルと説明・音声・手動字幕起こし)が開いていれば、その言語のタイトルと説明を入れる
    if (service.id === "youtube" && translations) {
      const dialog = (await exec({
        func: (input: { translations: YoutubeTranslations }) =>
          (globalThis as unknown as { __lastOneClickYoutubeLanguageDialog?: (i: { translations: YoutubeTranslations }) => Promise<YoutubeLanguageDialogResult> }).__lastOneClickYoutubeLanguageDialog?.(
            input,
          ),
        args: [{ translations }],
      })) as YoutubeLanguageDialogResult | undefined;
      // 開いているダイアログの言語の欄にもう文字があれば(「更新」のあと開いたまま)、一覧の流れで閉じて次の言語へ進む
      const alreadyIn = !!dialog && dialog.open && !!dialog.fields?.length && dialog.fields.every((f) => f.result === "notEmpty");
      if (dialog && dialog.open && !alreadyIn) return languageDialogOutcome(dialog, translations, !!subtitles);
      if (dialog && dialog.open && alreadyIn) {
        const list = await youtubeSubtitleList(exec, plan, translations);
        return list && list.page && !list.busy ? withListAuto(list, plan, translations) : languageDialogOutcome(dialog, translations, !!subtitles);
      }
    }
    // 動画の「言語」の画面なら、まだ字幕(かタイトルと説明)を入れていない言語を 1 つ開いて入れる(「詳細」の欄・設定には入れない)
    if (service.id === "youtube" && (subtitles || translations)) {
      const list = await youtubeSubtitleList(exec, plan, translations);
      if (list && list.page) return withListAuto(list, plan, translations);
    }
    const related = (plan.texts.youtube_related ?? "").trim();
    // md に訳(youtube_translations など)が併記されていても、訳のダイアログが開いていなければ、アップロードの段を確かめる
    if ((subtitles || related) && reqs.length + settings.length === 0) {
      // 「詳細」に入れるものは無いが、アップロードのダイアログなら「次へ」で「動画の要素」に進んで関連動画・字幕を入れる
      const step = await exec({ func: readYoutubeUploadStep, args: [YOUTUBE_STEP_SPEC] });
      if (step === "details" || step === "elements" || step === "checks" || step === "unknown") {
        return { text: t("yt_details_nothing"), kind: "ok", youtubeSteps: youtubeStepPlan(plan) };
      }
      if (!subtitles && !translations) {
        return failFixable(t("yt_related_needs_upload"));
      }
    }
    if (subtitles && !translations && reqs.length + settings.length === 0) {
      return fail(t("yt_sub_screen_missing"));
    }
    if (translations && reqs.length + settings.length === 0) {
      return fail(t("yt_tr_dialog_missing"));
    }
  }
  // 投稿の画面が開いていなければ開く(押す操作なので、ページに置いた sns-settings.js の関数を呼ぶ)。開けなければ、下で「見つからない」と案内する
  if (service.openPost && reqs.length + settings.length > 0) {
    await exec({
      func: (i: { openPost: SnsOpenPost }) =>
        (globalThis as unknown as { __lastOneClickSnsOpenPost?: (s: SnsOpenPost) => Promise<boolean> }).__lastOneClickSnsOpenPost?.(i.openPost),
      args: [{ openPost: service.openPost }],
    });
  }
  let results: SnsFieldResult[] | undefined = [];
  if (reqs.length) {
    // 入れ替える欄が Draft.js(TikTok のキャプション)なら、画面(DOM)には触らず、欄の中身(editorState)だけを md の文にする。
    // 画面は中身から React が描き直す。先に画面を書き換えると、中身に先のファイル名が残り(#319)、
    // そのあと中身を入れ替えると React が消えた部品を外そうとしてページが落ちた(removeChild の NotFoundError。2026-12-08)
    const pre: Array<SnsFieldResult | null> = reqs.map(() => null);
    const draft = reqs.map((x, i) => ({ x, i })).filter(({ x }) => x.request.replace);
    if (draft.length) {
      const synced = (await exec({ world: "MAIN", func: syncDraftText, args: [draft.map(({ x }) => ({ selectors: x.request.selectors, text: x.request.text }))] })) as DraftSyncResult[] | undefined;
      draft.forEach(({ i }, j) => {
        const v = synced?.[j];
        if (v === "synced" || v === "same") pre[i] = "filled";
        else if (v === "failed") pre[i] = "failed";
        // "none"(Draft.js の欄ではない)・分からないときは、今までどおり画面に入れる
      });
    }
    const rest = reqs.map((x, i) => ({ x, i })).filter(({ i }) => pre[i] === null);
    let got: SnsFieldResult[] | undefined = [];
    if (rest.length) {
      const g = (await exec({ func: fillSnsFields, args: [rest.map(({ x }) => x.request)] })) as SnsFieldResult[] | undefined;
      got = g && g.length === rest.length ? g : undefined;
    }
    if (got) {
      rest.forEach(({ i }, j) => (pre[i] = got![j]));
      results = pre as SnsFieldResult[];
    } else results = undefined;
  }
  if (results && settings.length) {
    // 設定は、押す操作(safeClick)が要るので、ページに置いた sns-settings.js の関数を呼ぶ(同じ ISOLATED の世界)
    const got = (await exec({
      func: (requests: SnsSettingRequest[], expand: SnsExpand | null) =>
        (globalThis as unknown as { __lastOneClickSnsSettings?: (r: SnsSettingRequest[], e?: SnsExpand) => Promise<SnsFieldResult[]> }).__lastOneClickSnsSettings?.(requests, expand ?? undefined),
      // 画像の設定(サムネイルなど)は、ポップアップが見つけた画像を付けて渡す
      args: [attachFiles(settings.map((x) => x.request), plan.files), service.expand ?? null],
    })) as SnsFieldResult[] | undefined;
    results = got && got.length === settings.length ? [...results, ...got] : undefined;
  }
  const items = [...reqs.map((x) => x.field), ...settings.map((x) => ({ label: x.setting.label, labelEn: x.setting.labelEn, choices: settingChoices(x.setting) }))];
  const m = snsFillMessage(service, items, results);
  const out: SnsOutcome = { text: m.text, kind: m.error ? "error" : "ok", ...(results && onlyUserFixable(results) ? { fixable: true as const } : {}) };
  // YouTube の「詳細」に入れたら、アップロードのダイアログなら知らせに「次へ」を出す(ページで、ダイアログかを見て決める)
  if (service.id === "youtube") out.youtubeSteps = youtubeStepPlan(plan);
  return out;
}

/** 「動画の要素」で入れるもの(md の関連動画と、言語ごとの字幕ファイル。ファイルはポップアップが見つけたものを付ける) */
export function youtubeStepPlan(plan: SnsPlan): YoutubeStepPlan {
  const related = (plan.texts.youtube_related ?? "").trim();
  const subtitles: YoutubeSubtitleRequest[] = Object.entries(plan.subtitles ?? {}).map(([language, path]) => {
    const file = fileFor(plan.files, path);
    return file ? { language, path, file } : { language, path };
  });
  return { ...(related ? { related } : {}), subtitles };
}

/** md に書いた場所のファイル(前後の空白は見ない) */
function fileFor(files: Record<string, SnsImageFile>, path: string): SnsImageFile | undefined {
  return Object.prototype.hasOwnProperty.call(files, path) ? files[path] : Object.prototype.hasOwnProperty.call(files, path.trim()) ? files[path.trim()] : undefined;
}

/** 画像の設定に、ポップアップが見つけた画像を付ける(見つからなければ付けない。ページで「見つからない」と知らせる) */
export function attachFiles(requests: SnsSettingRequest[], files: Record<string, SnsImageFile>): SnsSettingRequest[] {
  return requests.map((r) => {
    if (r.kind !== "image") return r;
    const file = fileFor(files, r.path);
    return file ? { ...r, file } : r;
  });
}

/** 開いている字幕の画面(language の言語)に、md のその言語の字幕ファイルをアップロードさせる。「公開」「ドラフトを保存」は押さない */
async function fillSubtitle(plan: SnsPlan, subtitles: YoutubeSubtitles | undefined, language: string, exec: SnsExec): Promise<SnsOutcome> {
  const hit = subtitles ? pickYoutubeSubtitle(subtitles, language) : undefined;
  if (!hit) {
    // 見出しが言語の名前でない(動画の言語が決まっていないと「字幕」になる)
    if (!isKnownYoutubeLanguage(language)) return failFixable(t("yt_sub_video_lang_unset", [language]));
    const has = subtitles ? t("yt_sub_has", [Object.keys(subtitles).join(listSep())]) : "";
    return failFixable(t("yt_sub_no_file_for_lang", [language, has]));
  }
  const file = fileFor(plan.files, hit.path);
  if (!file) return failFixable(t("yt_sub_file_missing", [hit.path]));
  const req: YoutubeSubtitleRequest = { language: hit.language, path: hit.path, file };
  const result = (await exec({
    func: (request: YoutubeSubtitleRequest) =>
      (globalThis as unknown as { __lastOneClickYoutubeSubtitle?: (r: YoutubeSubtitleRequest) => Promise<SnsFieldResult> }).__lastOneClickYoutubeSubtitle?.(request),
    args: [req],
  })) as SnsFieldResult | undefined;
  const name = file.name;
  if (result === "filled") {
    return { text: t("yt_sub_uploaded", [language, name]), kind: "ok" };
  }
  if (result === "notFound") {
    return fail(t("yt_sub_no_upload", [language]));
  }
  if (result === "many") return fail(t("yt_sub_many"));
  return fail(t("yt_sub_failed", [language, name]));
}

/** 動画の「言語」の画面(一覧)で、まだ入れていない言語を 1 つ開いて、字幕・タイトルと説明を入れる(ページの関数を呼ぶ) */
async function youtubeSubtitleList(exec: SnsExec, plan: SnsPlan, translations: YoutubeTranslations | undefined): Promise<YoutubeSubtitleListResult | undefined> {
  return (await exec({
    func: (requests: YoutubeSubtitleRequest[], trs: YoutubeTranslations | null) =>
      (
        globalThis as unknown as {
          __lastOneClickYoutubeSubtitleList?: (r: YoutubeSubtitleRequest[], t: YoutubeTranslations | null) => Promise<YoutubeSubtitleListResult>;
        }
      ).__lastOneClickYoutubeSubtitleList?.(requests, trs),
    args: [youtubeStepPlan(plan).subtitles, translations ?? null],
  })) as YoutubeSubtitleListResult | undefined;
}

/** 続けて入れられる結果なら、ページで続けるのに要るもの(字幕ファイルと、タイトルと説明)を付ける */
function withListAuto(list: YoutubeSubtitleListResult, plan: SnsPlan, translations: YoutubeTranslations | undefined): SnsOutcome {
  const out = list.page ? subtitleListOutcome(list) : fail(t("yt_auto_left"));
  return out.youtubeListContinues
    ? { ...out, youtubeList: { requests: youtubeStepPlan(plan).subtitles, translations: translations ?? null, step: youtubeListStepKey(list) } }
    : out;
}

/** まだ入れていない 1 つの言語で、残っているもの(「英語」の字幕、「アラビア語」のタイトルと説明・字幕 など) */
function restItemText(item: YoutubeSubtitleListRest): string {
  const what = [item.titles ? t("yt_rest_titles") : "", item.subtitle ? t("yt_rest_subtitle") : ""].filter(Boolean).join(getUiLang() === "ja" ? "・" : " and ") || t("yt_rest_subtitle");
  return t(item.video ? "yt_rest_item_video" : "yt_rest_item", [item.language, what]);
}

/** 次に押したときに入れるものと、残り(入れる順) */
export function restText(rest: YoutubeSubtitleListRest[]): string {
  return t("yt_rest_text", [restItemText(rest[0]!), rest.map(restItemText).join(getUiLang() === "ja" ? "、" : ", ")]);
}

/**
 * 人が「更新」「公開」を押したあと、ページで続けて次を入れられる結果か
 * (タイトルと説明を入れて「更新」を待つか、ほかの言語の字幕の画面を開いて「公開」を待っていて、まだ残りがある)。
 * 動画の言語(アップロードのダイアログの「続行」が要る)・入らなかったもの・確かめること(askVideo)では続けない
 */
export function youtubeListContinues(r: Extract<YoutubeSubtitleListResult, { page: true }>): boolean {
  if (!r.rest.length || r.busy || r.stuck || r.askVideo) return false;
  if (r.translated) return r.translated.fields.every((f) => f.result === "filled");
  return !!r.opened && r.opened.result === "filled" && !r.opened.video;
}

/**
 * 「字幕」の画面(言語の一覧)でまとめて入れた結果の知らせ。
 * auto: 続けて入れられる結果なら、「押すと続けて入れる」と知らせ、youtubeListContinues を付ける(false なら「もう一度押すと」)
 */
export function subtitleListOutcome(r: Extract<YoutubeSubtitleListResult, { page: true }>, auto = true): SnsOutcome {
  const q = (list: string[]) => list.map((x) => t("sns_quote", [x])).join(getUiLang() === "ja" ? "" : ", ");
  if (r.busy) {
    return failFixable(t("yt_list_busy"));
  }
  const continues = auto && youtubeListContinues(r);
  const cont = continues ? ({ youtubeListContinues: true } as const) : {};
  const next = r.rest.length ? t(continues ? "yt_list_next_publish_auto" : "yt_list_next_publish", [restText(r.rest)]) : "";
  const noFile = r.noFile?.length
    ? t("yt_list_no_file", [q(r.noFile)])
    : "";
  if (r.translated) {
    const { language, fields } = r.translated;
    const failed = dialogFieldsError(language, fields);
    if (failed) return onlyUserFixable(fields.map((f) => f.result)) ? failFixable(failed) : fail(failed);
    const after = r.rest.length ? t(continues ? "yt_list_next_update_auto" : "yt_list_next_update", [restText(r.rest)]) : "";
    return {
      text: `${t("yt_list_translated", [language, labels(fields)])}${after}${noFile}`,
      kind: "ok",
      ...cont,
    };
  }
  if (r.askVideo) {
    return {
      text: `${r.done.length ? t("yt_list_done_subs", [q(r.done)]) : ""}${t("yt_list_ask_video", [r.askVideo])}${noFile}`,
      kind: "ok",
    };
  }
  if (r.opened) {
    const { language, result } = r.opened;
    const isVideo = !!r.opened.video;
    if (result === "filled") {
      const where = isVideo
        ? t("yt_list_video_filled", [language])
        : t("yt_list_sub_filled", [language]);
      return { text: `${where}${next}${noFile}`, kind: "ok", ...cont };
    }
    if (result === "missingFile") {
      return failFixable(t("yt_list_missing_file", [language]));
    }
    if (result === "many") return fail(t("yt_list_many"));
    return fail(t("yt_list_sub_failed", [language]));
  }
  if (r.stuck) {
    const { language, at } = r.stuck;
    const key = ({ menu: "yt_stuck_menu", dialog: "yt_stuck_dialog", editor: "yt_stuck_editor", upload: "yt_stuck_upload", close: "yt_stuck_close", fields: "yt_stuck_fields" } as const)[at];
    return fail(t(key, [language]));
  }
  if (noFile) return failFixable(`${r.done.length ? t("yt_list_done_subs", [q(r.done)]) : ""}${noFile}`);
  const done = r.done.length ? t("yt_list_done_paren", [q(r.done)]) : "";
  const titled = r.titled?.length ? t("yt_list_titled", [q(r.titled)]) : "";
  if (!r.done.length && titled) return { text: titled, kind: "ok" };
  return { text: `${t("yt_list_all_done", [done])}${titled}`, kind: "ok" };
}

/** 訳の欄の、知らせに出す名前(英語の名前があれば、表示言語に合わせる) */
const trLabel = (label: string) => shownLabel(YOUTUBE_TRANSLATION_FIELDS.find((f) => f.label === label) ?? { label });

/** 欄の名前を「「タイトル」・「説明」」の形にする */
const labels = (fields: ReadonlyArray<{ label: string }>) => quotedList(fields.map((f) => trLabel(f.label)));

/** 言語のダイアログの欄に入れた結果のうち、入らなかったものの知らせ(どれも入れば null) */
function dialogFieldsError(language: string, fields: DialogFieldResult[]): string | null {
  const bad = fields.filter((f) => f.result !== "filled");
  if (bad.length === 0) return null;
  const ok = fields.filter((f) => f.result === "filled");
  const head = ok.length ? t("yt_dlg_head_some", [language, labels(ok)]) : t("yt_dlg_head", [language]);
  const why = (f: DialogFieldResult) =>
    f.result === "notEmpty"
      ? t("yt_dlg_not_empty", [labels([f])])
      : f.result === "notFound"
        ? t("yt_dlg_not_found", [labels([f])])
        : f.result === "many"
          ? t("yt_dlg_many", [labels([f])])
          : t("yt_dlg_failed", [labels([f])]);
  const tail = ok.length ? t("yt_dlg_tail_ok") : t("yt_dlg_tail_retry");
  return t("yt_dlg_error", [head, bad.map(why).join(t("sentence_sep")), tail]);
}

/** 開いている言語のダイアログ(新しい「言語」の画面)にタイトルと説明を入れた結果の知らせ */
export function languageDialogOutcome(d: Extract<YoutubeLanguageDialogResult, { open: true }>, translations: YoutubeTranslations, hasSubtitles: boolean): SnsOutcome {
  const subs = hasSubtitles ? t("yt_dlg_subs") : "";
  if (d.ambiguous) return fail(t("yt_dlg_ambiguous"));
  if (d.languages) {
    return fail(t("yt_dlg_languages", [d.languages.join(listSep())]));
  }
  if (!d.language) return fail(t("yt_dlg_no_language"));
  const language = d.language;
  if (d.missing) {
    return failFixable(t("yt_dlg_missing", [language, Object.keys(translations).join(listSep()), subs]));
  }
  if (d.noFields || !d.fields) {
    return fail(t("yt_dlg_no_fields", [language]));
  }
  if (d.fields.length && d.fields.every((f) => f.result === "notEmpty")) {
    return {
      text: t("yt_dlg_already", [language, labels(d.fields)]),
      kind: "ok",
    };
  }
  const failed = dialogFieldsError(language, d.fields);
  if (failed) return onlyUserFixable(d.fields.map((f) => f.result)) ? failFixable(failed) : fail(failed);
  return { text: t("yt_dlg_filled", [language, labels(d.fields)]), kind: "ok" };
}

/** 開いている「タイトルと説明」のダイアログに、その言語(language)のタイトルと説明を入れる。「公開」は押さない */
async function fillTranslation(translations: YoutubeTranslations, language: string, exec: SnsExec): Promise<SnsOutcome> {
  const hit = pickYoutubeTranslation(translations, language);
  if (!hit) {
    return failFixable(t("yt_tr_not_in_md", [language, Object.keys(translations).join(listSep())]));
  }
  const reqs = youtubeTranslationRequests(hit.translation);
  const got = (await exec({ func: fillSnsFields, args: [reqs.map((x) => x.request)] })) as SnsFieldResult[] | undefined;
  const service = { name: t("yt_tr_service", [language]), postLabel: "公開", postLabelEn: "Publish", openHint: t("yt_tr_hint") } as SnsService;
  const items = reqs.map((x) => ({ label: trLabel(x.label) }));
  const m = snsFillMessage(service, items, got && got.length === reqs.length ? got : undefined);
  // 文字の欄だけなので、「動画を選んで」は出さない
  if (m.error) return got && onlyUserFixable(got) ? failFixable(m.text) : fail(m.text);
  return { text: t("yt_tr_filled", [language, labels(reqs), postLabelOf(service)]), kind: "ok" };
}
