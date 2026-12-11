// ショート動画の投稿(#258)の「<サービス> の下書きを作成」の中身。service worker(background.ts)で動かす。
// ポップアップは、md から入れるもの(文・設定・画像・字幕ファイル)をまとめて渡したら閉じる(note・追加の対応先と同じ)。
// ここで activeTab の今のタブに 1 回ずつ関数を動かして欄に入れ、途中と結果は、そのページの右下の知らせ(バナー)に出す。
// 動画は人が選ぶ。投稿のボタンは押さない。押す操作は sns-settings.js(safeClick を通す)の中だけ。
// chrome.scripting には直接触らず、exec(タブに 1 回入れて、最初のフレームの答えを返す)を通す(テストで差し替えるため)
import {
  fillSnsFields,
  settingChoices,
  snsFillMessage,
  snsRequests,
  snsSettingRequests,
  syncDraftText,
  type DraftSyncResult,
  type SnsExpand,
  type SnsFieldResult,
  type SnsImageFile,
  type SnsService,
  type SnsSettingRequest,
} from "../../../shared/sns";
import type { SnsFrontMatterKey } from "../../../shared/sns";
import { SNS_SERVICES } from "../../../shared/sns-services";
import {
  YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS,
  pickYoutubeTranslation,
  readYoutubeTranslationLanguage,
  youtubeTranslationRequests,
  type YoutubeTranslations,
} from "../../../shared/sns-youtube-translations";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, pickYoutubeSubtitle, type YoutubeSubtitleRequest, type YoutubeSubtitles } from "../../../shared/sns-youtube-subtitles";
import { YOUTUBE_STEP_SPEC, readYoutubeStepsBusy, readYoutubeUploadStep, type YoutubeStepPlan } from "../../../shared/sns-youtube-steps";
import type { YoutubeSubtitleListResult, YoutubeSubtitleListRest } from "./youtube-subtitle-list";
import type { DialogFieldResult, YoutubeLanguageDialogResult } from "./youtube-language-dialog";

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
export type SnsOutcome = { text: string; kind: "ok" | "error"; youtubeSteps?: YoutubeStepPlan };

/** タブに 1 回入れて、最初のフレームの答えを返す。func か files のどちらか。world を書かなければ ISOLATED */
export type SnsInject = { func?: (...args: never[]) => unknown; args?: unknown[]; files?: string[]; world?: "MAIN" | "ISOLATED" };
export type SnsExec = (inject: SnsInject) => Promise<unknown>;

/** ページに置く、押す操作と知らせのファイル(sns-settings.ts をビルドしたもの) */
export const SNS_PAGE_SCRIPT = "sns-settings.js";

export function snsServiceById(id: string): SnsService | undefined {
  return SNS_SERVICES.find((s) => s.id === id);
}

const fail = (text: string): SnsOutcome => ({ text, kind: "error" });

/**
 * ページで「動画の要素」などに入れている途中なら、断る文を返す(人がポップアップから押し直したとき)。
 * ページの知らせ(「次へ」のボタン付き)を消さないよう、知らせを出す前に確かめ、文はポップアップに返す
 */
export async function snsPageBusyError(serviceId: string, exec: SnsExec): Promise<string | null> {
  if (serviceId !== "youtube") return null;
  if ((await exec({ func: readYoutubeStepsBusy })) !== true) return null;
  return "YouTube の画面に入れている途中です。右下の知らせを確かめてから、もう一度押してください。";
}

/**
 * md の文・設定を、開いているそのサービスの画面に入れる。投げずに、知らせる文を返す。
 * null は、ページの側が知らせをもう出した(段に分かれた投稿の画面。知らせの「次へ」で続ける)
 */
export async function runSnsFill(plan: SnsPlan, exec: SnsExec): Promise<SnsOutcome | null> {
  const service = snsServiceById(plan.serviceId);
  if (!service) return fail("入れる先のサービスが分かりませんでした。ポップアップを開き直してください。");
  try {
    if (service.steps) return await runSteps(service, plan, exec);
    return await run(service, plan, exec);
  } catch (e) {
    return fail(`${service.name} のタブに入れられませんでした(${(e as Error).message})。${service.name} のタブでツールバーのアイコンを押して、ポップアップを開き直してください。`);
  }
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
  if (r === "busy") return fail(`${service.name} の画面に入れている途中です。右下の知らせを確かめてください。`);
  return fail(`${service.name} の画面に入れられませんでした。${service.name} のタブでツールバーのアイコンを押して、ポップアップを開き直してください。`);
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
      return fail(`YouTube の字幕の画面が 2 つ以上出ていて(${read.ambiguous.join("・")})、どの言語に入れるか分かりませんでした。入れたい言語の字幕の画面だけを開いてから、もう一度押してください。`);
    }
    if (typeof read === "string" && read) return fillSubtitle(plan, subtitles, read, exec);
  }
  // YouTube の「字幕」で「タイトルと説明」のダイアログが開いていれば、その言語のタイトルと説明だけを入れる
  // (md に訳が無くても、ダイアログが開いていれば「詳細」の欄には入れず、訳が無いことを知らせる)
  if (translations || service.id === "youtube") {
    const read = (await exec({ func: readYoutubeTranslationLanguage, args: [YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS] })) as ReturnType<typeof readYoutubeTranslationLanguage> | undefined;
    if (read && typeof read === "object" && Array.isArray(read.ambiguous)) {
      // 言語のダイアログが 2 つ以上出ていて、どの言語か決まらない。開いていないのとは違うので、「詳細」の欄や設定にも入れずに止める
      return fail(
        `YouTube の「タイトルと説明」のダイアログが 2 つ以上出ていて(${read.ambiguous.join("・")})、どの言語に入れるか分かりませんでした。ほかのダイアログを閉じて、入れたい言語のダイアログだけを開いてから、もう一度押してください。`,
      );
    }
    const language = typeof read === "string" ? read : null;
    if (language && !translations) {
      return fail(
        `YouTube の「${language}」の「タイトルと説明」のダイアログが開いていますが、md にほかの言語のタイトルと説明がありません。md の youtube_translations:(か youtube_title_en:・youtube_en: のような言語コードの形)に書いてから、もう一度押してください。`,
      );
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
        return list && list.page && !list.busy ? subtitleListOutcome(list) : languageDialogOutcome(dialog, translations, !!subtitles);
      }
    }
    // 動画の「言語」の画面なら、まだ字幕(かタイトルと説明)を入れていない言語を 1 つ開いて入れる(「詳細」の欄・設定には入れない)
    if (service.id === "youtube" && (subtitles || translations)) {
      const list = await youtubeSubtitleList(exec, plan, translations);
      if (list && list.page) return subtitleListOutcome(list);
    }
    const related = (plan.texts.youtube_related ?? "").trim();
    // md に訳(youtube_translations など)が併記されていても、訳のダイアログが開いていなければ、アップロードの段を確かめる
    if ((subtitles || related) && reqs.length + settings.length === 0) {
      // 「詳細」に入れるものは無いが、アップロードのダイアログなら「次へ」で「動画の要素」に進んで関連動画・字幕を入れる
      const step = await exec({ func: readYoutubeUploadStep, args: [YOUTUBE_STEP_SPEC] });
      if (step === "details" || step === "elements" || step === "checks" || step === "unknown") {
        return { text: "YouTube の「詳細」には、md に入れるものがありません。", kind: "ok", youtubeSteps: youtubeStepPlan(plan) };
      }
      if (!subtitles && !translations) {
        return fail("関連動画(youtube_related)は、YouTube Studio のアップロードのダイアログの「動画の要素」で入れます。動画を選んでアップロードのダイアログを開いてから、もう一度押してください。");
      }
    }
    if (subtitles && !translations && reqs.length + settings.length === 0) {
      return fail(
        `YouTube の字幕の画面が見つかりませんでした。YouTube Studio で、動画の「字幕」の言語の「追加」(か、アップロードの「動画の要素」の「字幕」の「追加」)を押して字幕の画面を開いてから、もう一度押してください。`,
      );
    }
    if (translations && reqs.length + settings.length === 0) {
      return fail(
        `YouTube の「タイトルと説明」のダイアログが見つかりませんでした。YouTube Studio の動画の「字幕」で、言語の「タイトルと説明」の「追加」(か「編集」)を押してダイアログを開いてから、もう一度押してください。`,
      );
    }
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
  const items = [...reqs.map((x) => x.field), ...settings.map((x) => ({ label: x.setting.label, choices: settingChoices(x.setting) }))];
  const m = snsFillMessage(service, items, results);
  const out: SnsOutcome = { text: m.text, kind: m.error ? "error" : "ok" };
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
    const has = subtitles ? `(書いてある言語: ${Object.keys(subtitles).join("・")})` : "";
    return fail(
      `YouTube の「${language}」の字幕の画面が開いていますが、md にその言語の字幕ファイルがありません${has}。字幕ファイルの名前に言語コードを付けて(例: clip.ar.srt)md と一緒に入れるか、md の youtube_subtitles_<言語コード>:(例: youtube_subtitles_ar: ./clip.ar.srt)・youtube_subtitles: に書いてから、もう一度押してください。`,
    );
  }
  const file = fileFor(plan.files, hit.path);
  if (!file) return fail(`字幕ファイル(${hit.path})が見つかりませんでした。md に書いたファイルを、md と一緒にドロップするか、記事のフォルダ・ZIP ごと入れてください。`);
  const req: YoutubeSubtitleRequest = { language: hit.language, path: hit.path, file };
  const result = (await exec({
    func: (request: YoutubeSubtitleRequest) =>
      (globalThis as unknown as { __lastOneClickYoutubeSubtitle?: (r: YoutubeSubtitleRequest) => Promise<SnsFieldResult> }).__lastOneClickYoutubeSubtitle?.(request),
    args: [req],
  })) as SnsFieldResult | undefined;
  const name = file.name;
  if (result === "filled") {
    return { text: `YouTube の「${language}」の字幕に、${name} をアップロードさせました。字幕の中身とタイミングを確かめてから、自分で「公開」(か「ドラフトを保存」)を押してください。`, kind: "ok" };
  }
  if (result === "notFound") {
    return fail(`YouTube の「${language}」の字幕の画面に「ファイルをアップロード」が見つかりませんでした。字幕がまだ無い言語の字幕の画面を開いて、「字幕を追加」の方法を選ぶ画面が出ているときに、もう一度押してください。`);
  }
  if (result === "many") return fail(`YouTube の字幕のアップロードの欄が 2 つ以上あり、どれに入れるか分かりませんでした。ほかの画面を閉じてから、もう一度押してください。`);
  return fail(`YouTube の「${language}」の字幕に、${name} を入れられませんでした。字幕の画面を開き直してから、もう一度押してください。`);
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

/** まだ入れていない 1 つの言語で、残っているもの(「英語」の字幕、「アラビア語」のタイトルと説明・字幕 など) */
function restItemText(item: YoutubeSubtitleListRest): string {
  const what = [item.titles ? "タイトルと説明" : "", item.subtitle ? "字幕" : ""].filter(Boolean).join("・") || "字幕";
  return `「${item.language}」の${what}${item.video ? "(動画の言語)" : ""}`;
}

/** 次に押したときに入れるものと、残り(入れる順) */
export function restText(rest: YoutubeSubtitleListRest[]): string {
  return `次は${restItemText(rest[0]!)}を入れます(残り: ${rest.map(restItemText).join("、")})。`;
}

/** 「字幕」の画面(言語の一覧)でまとめて入れた結果の知らせ */
export function subtitleListOutcome(r: Extract<YoutubeSubtitleListResult, { page: true }>): SnsOutcome {
  const q = (list: string[]) => list.map((x) => `「${x}」`).join("");
  if (r.busy) {
    return fail("ほかのダイアログか字幕の画面が開いています。字幕の画面で「公開」を押すか、ダイアログを閉じて「言語」の一覧に戻ってから、もう一度押してください。");
  }
  const next = r.rest.length ? `「公開」(か「更新」)を押したあと、もう一度押すと、${restText(r.rest)}` : "";
  const noFile = r.noFile?.length
    ? `${q(r.noFile)}は字幕ファイルが見つからず、入れませんでした(md に書いたファイルを、md と一緒にドロップするか、記事のフォルダ・ZIP ごと入れてください)。`
    : "";
  if (r.translated) {
    const { language, fields } = r.translated;
    const failed = dialogFieldsError(language, fields);
    if (failed) return fail(failed);
    const after = r.rest.length ? `「更新」を押したあと、もう一度押すと、${restText(r.rest)}` : "";
    return {
      text: `「${language}」の言語のダイアログを開いて、${labels(fields)}に入れました。中身を確かめてから、自分で「更新」を押してください。${after}${noFile}`,
      kind: "ok",
    };
  }
  if (r.askVideo) {
    return {
      text: `${r.done.length ? `${q(r.done)}は字幕を入れました。` : ""}あとは動画の言語(「${r.askVideo}」)です。アップロードのときに「動画の要素」で入れていれば要りません。まだなら、もう一度押すと「手動でアップロード」を開いて入れます。${noFile}`,
      kind: "ok",
    };
  }
  if (r.opened) {
    const { language, result } = r.opened;
    const isVideo = !!r.opened.video;
    if (result === "filled") {
      const where = isVideo
        ? `動画の言語(「${language}」)の「手動でアップロード」を開いて、字幕ファイルを入れました。アップロードのダイアログの「続行」を自分で押し、字幕の中身とタイミングを確かめてから「公開」を押してください。`
        : `「${language}」の字幕の画面を開いて、字幕ファイルをアップロードさせました。字幕の中身とタイミングを確かめてから、自分で「公開」(か「ドラフトを保存」)を押してください。`;
      return { text: `${where}${next}${noFile}`, kind: "ok" };
    }
    if (result === "missingFile") {
      return fail(`「${language}」の字幕ファイルが見つかりませんでした。md に書いたファイルを、md と一緒にドロップするか、記事のフォルダ・ZIP ごと入れてください。`);
    }
    if (result === "many") return fail("字幕のアップロードの欄が 2 つ以上あり、どれに入れるか分かりませんでした。ほかの画面を閉じてから、もう一度押してください。");
    return fail(`「${language}」の字幕の画面を開きましたが、字幕ファイルを入れられませんでした。字幕の画面で「ファイルをアップロード」を選べる状態で、もう一度押してください。`);
  }
  if (r.stuck) {
    const { language, at } = r.stuck;
    const why = {
      menu: `「${language}」を「言語を追加」の一覧で見つけられず、足せませんでした。言語の名前を Studio の一覧に出る名前で md に書くか、自分で足してから、もう一度押してください。`,
      dialog: `「${language}」の言語のダイアログで、「手動字幕起こし」の「追加」が見つかりませんでした。ダイアログで字幕を入れてから、もう一度押してください。`,
      editor: `「${language}」の「手動字幕起こし」の「追加」を押しましたが、字幕の画面が開きませんでした。字幕の画面を開いてから、もう一度押してください。`,
      upload: `動画の言語(「${language}」)の「手動でアップロード」を開けませんでした。「手動でアップロード」を押してから、もう一度押してください。`,
      close: `「${language}」はもう字幕(やタイトルと説明)が入っているので、言語のダイアログを閉じようとしましたが、閉じられませんでした。「更新」が押せるときは中身を確かめて「更新」を押し、ダイアログを閉じてから、もう一度押してください。`,
      fields: `「${language}」の言語のダイアログで、「タイトルと説明」の「タイトル」「説明」の欄が見つかりませんでした。ダイアログを閉じて「言語」の一覧に戻ってから、もう一度押してください。`,
    }[at];
    return fail(why);
  }
  if (noFile) return fail(`${r.done.length ? `${q(r.done)}は字幕を入れました。` : ""}${noFile}`);
  const done = r.done.length ? `(${q(r.done)})` : "";
  const titled = r.titled?.length ? `md のタイトルと説明の言語(${q(r.titled)})は、どれもタイトルと説明が入っています。` : "";
  if (!r.done.length && titled) return { text: titled, kind: "ok" };
  return { text: `md の字幕ファイルの言語${done}は、どれも字幕を入れました。${titled}`, kind: "ok" };
}

/** 欄の名前を「「タイトル」・「説明」」の形にする */
const labels = (fields: DialogFieldResult[]) => fields.map((f) => `「${f.label}」`).join("・");

/** 言語のダイアログの欄に入れた結果のうち、入らなかったものの知らせ(どれも入れば null) */
function dialogFieldsError(language: string, fields: DialogFieldResult[]): string | null {
  const bad = fields.filter((f) => f.result !== "filled");
  if (bad.length === 0) return null;
  const ok = fields.filter((f) => f.result === "filled");
  const head = ok.length ? `「${language}」の${labels(ok)}には入れましたが、` : `「${language}」の`;
  const why = (f: DialogFieldResult) =>
    f.result === "notEmpty"
      ? `${labels([f])}はもう文字があるので、消さずにそのままにしました`
      : f.result === "notFound"
        ? `${labels([f])}の欄が見つかりませんでした`
        : f.result === "many"
          ? `${labels([f])}の欄が 2 つ以上あり、どれに入れるか分かりませんでした`
          : `${labels([f])}に入れられませんでした`;
  const tail = ok.length ? "中身を確かめてから、自分で「更新」を押してください。" : "言語のダイアログを開き直してから、もう一度押してください。";
  return `YouTube の${head}${bad.map(why).join("。")}。${tail}`;
}

/** 開いている言語のダイアログ(新しい「言語」の画面)にタイトルと説明を入れた結果の知らせ */
export function languageDialogOutcome(d: Extract<YoutubeLanguageDialogResult, { open: true }>, translations: YoutubeTranslations, hasSubtitles: boolean): SnsOutcome {
  const subs = hasSubtitles ? "字幕を入れるときは、ダイアログを閉じて「言語」の一覧に戻ってから、もう一度押してください。" : "";
  if (d.ambiguous) return fail("YouTube の言語のダイアログが 2 つ以上開いていて、どれに入れるか分かりませんでした。ダイアログを閉じて、入れたい言語のダイアログだけを開いてから、もう一度押してください。");
  if (d.languages) {
    return fail(`YouTube の言語のダイアログに言語が 2 つ以上出ていて(${d.languages.join("・")})、どの言語に入れるか分かりませんでした。ダイアログを閉じて「言語」の一覧に戻ってから、もう一度押してください。`);
  }
  if (!d.language) return fail(`YouTube の言語のダイアログの言語が読めませんでした。ダイアログを閉じて「言語」の一覧に戻ってから、もう一度押してください(一覧から開いて入れます)。`);
  const language = d.language;
  if (d.missing) {
    return fail(`YouTube の「${language}」の言語のダイアログが開いていますが、md に「${language}」のタイトルと説明がありません(書いてある言語: ${Object.keys(translations).join("・")})。${subs}`);
  }
  if (d.noFields || !d.fields) {
    return fail(`YouTube の「${language}」の言語のダイアログに、「タイトルと説明」の「タイトル」「説明」の欄が見つかりませんでした。ダイアログを閉じて「言語」の一覧に戻ってから、もう一度押してください。`);
  }
  if (d.fields.length && d.fields.every((f) => f.result === "notEmpty")) {
    return {
      text: `YouTube の「${language}」の${labels(d.fields)}には、もう文字が入っています(消さずにそのままにしました)。「更新」が押せるときは中身を確かめて「更新」を押し、ダイアログを閉じてから、もう一度押すと、次の言語に入れます。`,
      kind: "ok",
    };
  }
  const failed = dialogFieldsError(language, d.fields);
  if (failed) return fail(failed);
  return { text: `YouTube の「${language}」の${labels(d.fields)}に入れました。中身を確かめてから、自分で「更新」を押してください。`, kind: "ok" };
}

/** 開いている「タイトルと説明」のダイアログに、その言語(language)のタイトルと説明を入れる。「公開」は押さない */
async function fillTranslation(translations: YoutubeTranslations, language: string, exec: SnsExec): Promise<SnsOutcome> {
  const hit = pickYoutubeTranslation(translations, language);
  if (!hit) {
    return fail(`md の youtube_translations に「${language}」がありません(書いてある言語: ${Object.keys(translations).join("・")})。言語の名前は、ダイアログの右上に出る名前で書いてください。`);
  }
  const reqs = youtubeTranslationRequests(hit.translation);
  const got = (await exec({ func: fillSnsFields, args: [reqs.map((x) => x.request)] })) as SnsFieldResult[] | undefined;
  const service = { name: `YouTube の「${language}」`, postLabel: "公開", openHint: "「タイトルと説明」のダイアログを開き直してから、もう一度押してください。" } as SnsService;
  const m = snsFillMessage(service, reqs, got && got.length === reqs.length ? got : undefined);
  // 文字の欄だけなので、「動画を選んで」は出さない
  if (m.error) return fail(m.text);
  return { text: `YouTube の「${language}」の${reqs.map((x) => `「${x.label}」`).join("・")}に入れました。中身を確かめてから、自分で「${service.postLabel}」を押してください。`, kind: "ok" };
}
