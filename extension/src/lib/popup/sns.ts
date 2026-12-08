// ショート動画の投稿(#258)。入れる先(lib/popup/pick.ts)が SNS のサービス(shared/sns-services.ts)のとき、
// ③ に「<サービス> の下書きを作成」を出す。押すと、activeTab で今のタブに 1 回だけ関数を動かし、欄に文を入れる。
// 動画は人が選ぶ。投稿のボタンは押さない。
// タグ・ラジオボタンなどの設定(SnsService.settings)が md にあれば、続けて extension/src/sns-settings.ts を今のタブに入れて呼ぶ(safeClick を通す)
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { fillSnsFields, syncDraftText, readSnsAccount, settingChoices, snsFillMessage, snsRequests, snsSettingRequests, type SnsFieldResult, type SnsAccount, type SnsExpand, type SnsService, type SnsSettingRequest, type DraftSyncResult } from "../../../../shared/sns";
import { snsServiceForUrl } from "../../../../shared/sns-services";
import {
  YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS,
  pickYoutubeTranslation,
  readYoutubeTranslationLanguage,
  youtubeTranslationRequests,
  type YoutubeTranslations,
} from "../../../../shared/sns-youtube-translations";
import { $, accountRow, setStatus } from "./dom";
import { checkTargetNow, destination } from "./destination";
import { pickedSnsService } from "./pick";
import { isWindow, markdownEl } from "./elements";
import { state } from "./state";
import { attachSnsImages, snsSubtitleFile } from "./sns-images";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, pickYoutubeSubtitle, type YoutubeSubtitleRequest, type YoutubeSubtitles } from "../../../../shared/sns-youtube-subtitles";

/** md のサービスごとの文(無い・読めなければ空) */
function snsTexts() {
  try {
    return parseFrontMatter(markdownEl.value, parseYaml).data.sns ?? {};
  } catch {
    return {};
  }
}

/** md の YouTube の、ほかの言語のタイトルと説明(YouTube のときだけ。無い・読めなければ undefined) */
function translationsFor(service: SnsService): YoutubeTranslations | undefined {
  if (service.id !== "youtube") return undefined;
  try {
    return parseFrontMatter(markdownEl.value, parseYaml).data.youtubeTranslations;
  } catch {
    return undefined;
  }
}

/** md の YouTube の字幕ファイル(YouTube のときだけ。無い・読めなければ undefined) */
function subtitlesFor(service: SnsService): YoutubeSubtitles | undefined {
  if (service.id !== "youtube") return undefined;
  try {
    return parseFrontMatter(markdownEl.value, parseYaml).data.youtubeSubtitles;
  } catch {
    return undefined;
  }
}

/** 今のタブが対応するサービスの画面かを見る(ツールバーのポップアップのときだけ。ウィンドウで開いたときは、今のタブに activeTab が無い) */
export function refreshSnsTarget() {
  if (isWindow) return;
  chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      const service = snsServiceForUrl(tab?.url);
      return service && tab?.id !== undefined ? { tabId: tab.id, service } : undefined;
    })
    .catch(() => undefined)
    .then((target) => {
      state.snsTarget = target;
      // 入れる先は今のタブで決まるので、並び・② の一覧・ボタンを出し直す
      checkTargetNow();
      if (target) void readAccount(target.tabId, target.service);
    });
}

/** 今のタブの画面に出ている、ログイン中のアカウントを 1 回だけ読む(activeTab。読むだけで、押さない・保存しない) */
async function readAccount(tabId: number, service: SnsService) {
  if (!service.account) return;
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: readSnsAccount, args: [service.account] });
    state.snsAccount = (r?.result as SnsAccount | null | undefined) ?? null;
  } catch {
    state.snsAccount = null;
  }
  renderSns();
}

/** 入れているあいだか(続けて押すと、欄に文が 2 回入ることがあるため、押せなくしておく) */
let filling = false;

/** ② に出す、そのサービスに入る文と設定(md に無ければ、何を書けばよいか) */
export function snsSummaryNodes(service: SnsService): Node[] {
  const texts = snsTexts();
  const rows: [string, string][] = [
    ...snsRequests(service, texts).map((r): [string, string] => [r.field.label, r.request.text]),
    ...snsSettingRequests(service, texts).map((r): [string, string] => [r.setting.label, texts[r.setting.key] ?? ""]),
  ];
  // YouTube の、ほかの言語のタイトルと説明は、言語の名前だけを並べる(「字幕」で開いたダイアログに、その言語のものを入れる)
  const translations = translationsFor(service);
  if (translations) rows.push(["ほかの言語のタイトルと説明", Object.keys(translations).join("・")]);
  const subtitles = subtitlesFor(service);
  if (subtitles) rows.push(["字幕ファイル", Object.entries(subtitles).map(([l, p]) => `${l}: ${p}`).join("・")]);
  const nodes: Node[] = [];
  if (rows.length === 0) {
    const keys = [...service.fields, ...(service.settings ?? [])].map((f) => `${f.key}:`).join("・");
    const dt = document.createElement("dt");
    dt.textContent = service.name;
    const dd = document.createElement("dd");
    dd.className = "missing";
    dd.textContent = `md に ${service.name} の文がありません(${keys})`;
    return [dt, dd];
  }
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    nodes.push(dt, dd);
  }
  return nodes;
}

/** 入れる先が SNS のときだけ出す。押せるのは、そのサービスの投稿画面のタブで開いて、md にそのサービスの文があるときだけ */
export function renderSns() {
  const service = pickedSnsService(destination);
  $("sns-box").hidden = !service;
  if (!service) return;
  const button = $<HTMLButtonElement>("sns-fill");
  button.textContent = `${service.name} の下書きを作成`;
  const texts = snsTexts();
  const reqs = snsRequests(service, texts);
  const settings = snsSettingRequests(service, texts);
  const translations = translationsFor(service);
  const subtitles = subtitlesFor(service);
  const onTab = state.snsTarget?.service.id === service.id;
  let ready = false;
  let hint: string;
  if (isWindow) {
    hint = `${service.name} には、別ウィンドウからは入れられません。${service.name} の投稿画面のタブで、ツールバーのアイコンからポップアップを開いてください。`;
  } else if (!onTab) {
    hint = `${service.name} の投稿画面のタブを開いて、ツールバーのアイコンからポップアップを開き直してください(今のタブには入れられません)。`;
  } else if (!markdownEl.value.trim()) {
    hint = "md ファイルを入れると、押せるようになります。";
  } else if (reqs.length + settings.length === 0 && !translations && !subtitles) {
    hint = `md に ${service.name} の文が無いので、入れるものがありません。`;
  } else {
    ready = true;
    hint = `今開いている ${service.name} の投稿画面に入れます。動画は ${service.name} の画面で選んでください。「${service.postLabel}」は押しません。`;
    if (settings.some((r) => r.setting.kind !== "tags" && r.setting.kind !== "image")) hint += " 設定は、md で選んだ値のボタン・スイッチだけを押します(今と同じなら押しません)。";
    if (settings.some((r) => r.setting.kind === "image")) hint += " 画像(サムネイルなど)は、md と一緒に受け取った画像をアップロードの欄に入れます。";
    if (translations) hint += " 「字幕」で言語の「タイトルと説明」のダイアログを開いていれば、その言語のタイトルと説明を入れます(「公開」は押しません)。";
    if (subtitles) hint += " 言語の字幕の画面を開いていれば、その言語の字幕ファイルをアップロードさせます(「ファイルをアップロード」と「タイムコードあり」だけを押し、「公開」「ドラフトを保存」は押しません)。";
    if (service.maxWeight && reqs.length) {
      const w = Math.max(...reqs.map((r) => (service.weight ?? ((t: string) => [...t].length))(r.request.text)));
      hint += ` 文字数は約 ${w}/${service.maxWeight} です。`;
      if (w > service.maxWeight) hint += "上限を超えているので、そのままでは投稿できないかもしれません。";
    }
  }
  button.disabled = !ready || filling;
  // ログイン中のアカウントは、今のタブのサービスを選んでいるときだけ「(サービス): [アイコン] 名前」で出す(note と同じ形)
  const account = onTab ? state.snsAccount : null;
  const accountEl = $("sns-account");
  accountEl.hidden = !account;
  if (account) {
    accountEl.replaceChildren(...accountRow(service.name, account.iconUrl, account.name));
    accountEl.title = `${service.name} でログイン中のアカウントです(今のタブの画面から読みました)。`;
  }
  $("sns-hint").textContent = hint;
}

/** 「<サービス> の下書きを作成」 */
export async function fillSns() {
  const target = state.snsTarget;
  if (!target || pickedSnsService(destination)?.id !== target.service.id) return;
  const texts = snsTexts();
  const reqs = snsRequests(target.service, texts);
  const settings = snsSettingRequests(target.service, texts);
  const translations = translationsFor(target.service);
  const subtitles = subtitlesFor(target.service);
  if (reqs.length + settings.length === 0 && !translations && !subtitles) return;
  const service: SnsService = target.service;
  // 入れているあいだは押せなくする(続けて押すと、欄に文が 2 回入ることがあるため)
  const button = $<HTMLButtonElement>("sns-fill");
  if (filling) return;
  filling = true;
  button.disabled = true;
  try {
    // YouTube の言語の字幕の画面が開いていれば、その言語の字幕ファイルだけを入れる(md に無ければ知らせる。「詳細」の欄には入れない)
    if (service.id === "youtube") {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        func: readYoutubeTranslationLanguage,
        // 閉じた字幕の画面が見えないまま残っていても、開いていることにしない(「詳細」や「タイトルと説明」に入れられなくなるため)
        args: [YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true],
      });
      const read = r?.result as ReturnType<typeof readYoutubeTranslationLanguage> | undefined;
      if (read && typeof read === "object" && Array.isArray(read.ambiguous)) {
        setStatus(`YouTube の字幕の画面が 2 つ以上出ていて(${read.ambiguous.join("・")})、どの言語に入れるか分かりませんでした。入れたい言語の字幕の画面だけを開いてから、もう一度押してください。`, {
          error: true,
          near: "sns",
        });
        return;
      }
      if (typeof read === "string" && read) {
        await fillSubtitle(target.tabId, subtitles, read);
        return;
      }
    }
    // YouTube の「字幕」で「タイトルと説明」のダイアログが開いていれば、その言語のタイトルと説明だけを入れる
    // (md に訳が無くても、ダイアログが開いていれば「詳細」の欄には入れず、訳が無いことを知らせる)
    if (translations || service.id === "youtube") {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        func: readYoutubeTranslationLanguage,
        args: [YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS],
      });
      const read = r?.result as ReturnType<typeof readYoutubeTranslationLanguage> | undefined;
      if (read && typeof read === "object" && Array.isArray(read.ambiguous)) {
        // 言語のダイアログが 2 つ以上出ていて、どの言語か決まらない。開いていないのとは違うので、「詳細」の欄や設定にも入れずに止める
        setStatus(
          `YouTube の「タイトルと説明」のダイアログが 2 つ以上出ていて(${read.ambiguous.join("・")})、どの言語に入れるか分かりませんでした。ほかのダイアログを閉じて、入れたい言語のダイアログだけを開いてから、もう一度押してください。`,
          { error: true, near: "sns" },
        );
        return;
      }
      const language = typeof read === "string" ? read : null;
      if (language && !translations) {
        setStatus(
          `YouTube の「${language}」の「タイトルと説明」のダイアログが開いていますが、md にほかの言語のタイトルと説明がありません。md の youtube_translations:(か youtube_title_en:・youtube_en: のような言語コードの形)に書いてから、もう一度押してください。`,
          { error: true, near: "sns" },
        );
        return;
      }
      if (language && translations) {
        await fillTranslation(target.tabId, translations, language);
        return;
      }
      if (subtitles && !translations && reqs.length + settings.length === 0) {
        setStatus(
          `YouTube の字幕の画面が見つかりませんでした。YouTube Studio で、動画の「字幕」の言語の「追加」(か、アップロードの「動画の要素」の「字幕」の「追加」)を押して字幕の画面を開いてから、もう一度押してください。`,
          { error: true, near: "sns" },
        );
        return;
      }
      if (translations && reqs.length + settings.length === 0) {
        setStatus(
          `YouTube の「タイトルと説明」のダイアログが見つかりませんでした。YouTube Studio の動画の「字幕」で、言語の「タイトルと説明」の「追加」(か「編集」)を押してダイアログを開いてから、もう一度押してください。`,
          { error: true, near: "sns" },
        );
        return;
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
        const [s] = await chrome.scripting.executeScript({
          target: { tabId: target.tabId },
          world: "MAIN",
          func: syncDraftText,
          args: [draft.map(({ x }) => ({ selectors: x.request.selectors, text: x.request.text }))],
        });
        const synced = s?.result as DraftSyncResult[] | undefined;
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
        const [r] = await chrome.scripting.executeScript({
          target: { tabId: target.tabId },
          func: fillSnsFields,
          args: [rest.map(({ x }) => x.request)],
        });
        const g = r?.result as SnsFieldResult[] | undefined;
        got = g && g.length === rest.length ? g : undefined;
      }
      if (got) {
        rest.forEach(({ i }, j) => (pre[i] = got![j]));
        results = pre as SnsFieldResult[];
      } else results = undefined;
    }
    if (results && settings.length) {
      // 設定は、押す操作(safeClick)が要るので、関数の文字ではなくビルドしたファイルを入れてから呼ぶ(同じ ISOLATED の世界に置かれる)
      await chrome.scripting.executeScript({ target: { tabId: target.tabId }, files: ["sns-settings.js"] });
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        func: (requests: SnsSettingRequest[], expand: SnsExpand | null) =>
          (
            globalThis as unknown as { __lastOneClickSnsSettings?: (r: SnsSettingRequest[], e?: SnsExpand) => Promise<SnsFieldResult[]> }
          ).__lastOneClickSnsSettings?.(requests, expand ?? undefined),
        // 画像の設定(サムネイルなど)は、md と一緒に受け取った画像を付けて渡す
        args: [await attachSnsImages(settings.map((x) => x.request)), service.expand ?? null],
      });
      const got = r?.result as SnsFieldResult[] | undefined;
      results = got && got.length === settings.length ? [...results, ...got] : undefined;
    }
    const items = [...reqs.map((x) => x.field), ...settings.map((x) => ({ label: x.setting.label, choices: settingChoices(x.setting) }))];
    const m = snsFillMessage(service, items, results);
    setStatus(m.text, { error: m.error, near: "sns" });
  } catch (e) {
    setStatus(`${service.name} のタブに入れられませんでした(${(e as Error).message})。${service.name} のタブでツールバーのアイコンを押して、ポップアップを開き直してください。`, { error: true, near: "sns" });
  } finally {
    filling = false;
    renderSns();
  }
}

/** 開いている字幕の画面(language の言語)に、md のその言語の字幕ファイルをアップロードさせる。「公開」「ドラフトを保存」は押さない */
async function fillSubtitle(tabId: number, subtitles: YoutubeSubtitles | undefined, language: string) {
  const hit = subtitles ? pickYoutubeSubtitle(subtitles, language) : undefined;
  if (!hit) {
    const has = subtitles ? `(書いてある言語: ${Object.keys(subtitles).join("・")})` : "";
    setStatus(
      `YouTube の「${language}」の字幕の画面が開いていますが、md にその言語の字幕ファイルがありません${has}。md の youtube_subtitles_<言語コード>:(例: youtube_subtitles_ar: ./intro.ar.srt)か youtube_subtitles: に書いてから、もう一度押してください。`,
      { error: true, near: "sns" },
    );
    return;
  }
  const req: YoutubeSubtitleRequest = { language: hit.language, path: hit.path, file: await snsSubtitleFile(hit.path) };
  if (!req.file) {
    setStatus(`字幕ファイル(${hit.path})が見つかりませんでした。md に書いたファイルを、md と一緒にドロップするか、記事のフォルダ・ZIP ごと入れてください。`, { error: true, near: "sns" });
    return;
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: ["sns-settings.js"] });
  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (request: YoutubeSubtitleRequest) =>
      (globalThis as unknown as { __lastOneClickYoutubeSubtitle?: (r: YoutubeSubtitleRequest) => Promise<SnsFieldResult> }).__lastOneClickYoutubeSubtitle?.(request),
    args: [req],
  });
  const result = r?.result as SnsFieldResult | undefined;
  const name = req.file.name;
  if (result === "filled") {
    setStatus(`YouTube の「${language}」の字幕に、${name} をアップロードさせました。字幕の中身とタイミングを確かめてから、自分で「公開」(か「ドラフトを保存」)を押してください。`, { near: "sns" });
  } else if (result === "notFound") {
    setStatus(`YouTube の「${language}」の字幕の画面に「ファイルをアップロード」が見つかりませんでした。字幕がまだ無い言語の字幕の画面を開いて、「字幕を追加」の方法を選ぶ画面が出ているときに、もう一度押してください。`, { error: true, near: "sns" });
  } else if (result === "many") {
    setStatus(`YouTube の字幕のアップロードの欄が 2 つ以上あり、どれに入れるか分かりませんでした。ほかの画面を閉じてから、もう一度押してください。`, { error: true, near: "sns" });
  } else {
    setStatus(`YouTube の「${language}」の字幕に、${name} を入れられませんでした。字幕の画面を開き直してから、もう一度押してください。`, { error: true, near: "sns" });
  }
}

/** 開いている「タイトルと説明」のダイアログに、その言語(language)のタイトルと説明を入れる。「公開」は押さない */
async function fillTranslation(tabId: number, translations: YoutubeTranslations, language: string) {
  const hit = pickYoutubeTranslation(translations, language);
  if (!hit) {
    setStatus(`md の youtube_translations に「${language}」がありません(書いてある言語: ${Object.keys(translations).join("・")})。言語の名前は、ダイアログの右上に出る名前で書いてください。`, {
      error: true,
      near: "sns",
    });
    return;
  }
  const reqs = youtubeTranslationRequests(hit.translation);
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: fillSnsFields, args: [reqs.map((x) => x.request)] });
  const got = r?.result as SnsFieldResult[] | undefined;
  const service = { name: `YouTube の「${language}」`, postLabel: "公開", openHint: "「タイトルと説明」のダイアログを開き直してから、もう一度押してください。" } as SnsService;
  const m = snsFillMessage(service, reqs, got && got.length === reqs.length ? got : undefined);
  // 文字の欄だけなので、「動画を選んで」は出さない
  setStatus(m.error ? m.text : `YouTube の「${language}」の${reqs.map((x) => `「${x.label}」`).join("・")}に入れました。中身を確かめてから、自分で「${service.postLabel}」を押してください。`, {
    error: m.error,
    near: "sns",
  });
}
