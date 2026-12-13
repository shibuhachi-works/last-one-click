// ショート動画の投稿(#258)。入れる先(lib/popup/pick.ts)が SNS のサービス(shared/sns-services.ts)のとき、
// ③ に「<サービス> の下書きを作成」を出す。押すと、入れるものを service worker に渡して閉じる。
// 入れるのは service worker(lib/sns-run.ts)で、activeTab で今のタブに関数を動かし、途中と結果はページの右下の知らせに出す。
// 動画は人が選ぶ。投稿のボタンは押さない。設定(タグ・ラジオボタンなど)は sns-settings.js の中で safeClick を通して押す
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { postLabelOf, readSnsAccount, shownLabel, snsRequests, snsSettingRequests, type SnsAccount, type SnsService } from "../../../../shared/sns";
import { snsServiceForUrl } from "../../../../shared/sns-services";
import type { YoutubeTranslations } from "../../../../shared/sns-youtube-translations";
import { quizTimeLabel, type YoutubeQuizzes } from "../../../../shared/sns-youtube-quiz";
import { $, accountRow, setStatus } from "./dom";
import { checkTargetNow, destination } from "./destination";
import { pickedSnsService } from "./pick";
import { isWindow, markdownEl } from "./elements";
import { state } from "./state";
import { collectSnsFiles } from "./sns-images";
import { autoYoutubeSubtitles, mergeYoutubeSubtitles, type YoutubeSubtitles } from "../../../../shared/sns-youtube-subtitles";
import type { SnsPlan } from "../sns-run";
import type { Message, SnsFillResponse } from "../types";
import { t } from "../i18n";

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

/** md の YouTube のクイズ(youtube_quizzes。YouTube のときだけ。無い・読めなければ undefined。#398) */
function quizzesFor(service: SnsService): YoutubeQuizzes | undefined {
  if (service.id !== "youtube") return undefined;
  try {
    return parseFrontMatter(markdownEl.value, parseYaml).data.youtubeQuizzes;
  } catch {
    return undefined;
  }
}

/**
 * YouTube の字幕ファイル(YouTube のときだけ。無ければ undefined)。md に書いたものを先に使い、
 * md に無い言語は、md と一緒に受け取った字幕ファイルの名前の言語コード(clip.ar.srt)から決める
 */
function subtitlesFor(service: SnsService): YoutubeSubtitles | undefined {
  if (service.id !== "youtube") return undefined;
  let md: YoutubeSubtitles | undefined;
  try {
    md = parseFrontMatter(markdownEl.value, parseYaml).data.youtubeSubtitles;
  } catch {
    md = undefined;
  }
  return mergeYoutubeSubtitles(md, autoYoutubeSubtitles([...state.snsFiles.keys()], state.pickedMdName));
}

/** md の YouTube の関連動画(youtube_related。YouTube のときだけ。アップロードの「動画の要素」で入れる) */
function relatedFor(service: SnsService, texts: Partial<Record<string, string>>): string | undefined {
  if (service.id !== "youtube") return undefined;
  return (texts.youtube_related ?? "").trim() || undefined;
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
    ...snsRequests(service, texts).map((r): [string, string] => [shownLabel(r.field), r.request.text]),
    ...snsSettingRequests(service, texts).map((r): [string, string] => [shownLabel(r.setting), texts[r.setting.key] ?? ""]),
  ];
  // YouTube の、ほかの言語のタイトルと説明は、言語の名前だけを並べる(「字幕」で開いたダイアログに、その言語のものを入れる)
  const translations = translationsFor(service);
  if (translations) rows.push([t("popup_sns_row_translations"), Object.keys(translations).join("・")]);
  const subtitles = subtitlesFor(service);
  if (subtitles) rows.push([t("popup_sns_row_subtitles"), Object.entries(subtitles).map(([l, p]) => `${l}: ${p}`).join("・")]);
  const related = relatedFor(service, texts);
  if (related) rows.push([t("popup_sns_row_related"), related]);
  // クイズは、数と時刻だけを並べる(動画エディタの「クイズ」の画面で入れる)
  const quizzes = quizzesFor(service);
  if (quizzes) {
    const value = t("popup_sns_quiz_value", [quizzes.quizzes.length, quizzes.quizzes.map((q) => quizTimeLabel(q.at)).join("・")]);
    rows.push([t("popup_sns_row_quizzes"), value + (quizzes.skipped ? t("popup_sns_quiz_skipped", [quizzes.skipped]) : "")]);
  }
  const nodes: Node[] = [];
  if (rows.length === 0) {
    const keys = [...service.fields, ...(service.settings ?? [])].map((f) => `${f.key}:`).join("・");
    const dt = document.createElement("dt");
    dt.textContent = service.name;
    const dd = document.createElement("dd");
    dd.className = "missing";
    dd.textContent = t("popup_sns_missing", [service.name, keys]);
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
  button.textContent = t("popup_sns_fill_service", [service.name]);
  const texts = snsTexts();
  const reqs = snsRequests(service, texts);
  const settings = snsSettingRequests(service, texts);
  const translations = translationsFor(service);
  const subtitles = subtitlesFor(service);
  const related = relatedFor(service, texts);
  const quizzes = quizzesFor(service);
  const onTab = state.snsTarget?.service.id === service.id;
  let ready = false;
  let hint: string;
  if (isWindow) {
    hint = t("popup_sns_hint_window", [service.name]);
  } else if (!onTab) {
    hint = t("popup_sns_hint_open_tab", [service.name]);
  } else if (!markdownEl.value.trim()) {
    hint = t("popup_sns_hint_need_md");
  } else if (reqs.length + settings.length === 0 && !translations && !subtitles && !related && !quizzes) {
    hint = t("popup_sns_hint_no_text", [service.name]);
  } else {
    ready = true;
    hint = t("popup_sns_hint_ready", [service.name, postLabelOf(service)]);
    if (settings.some((r) => r.setting.kind !== "tags" && r.setting.kind !== "image")) hint += t("popup_sns_hint_settings");
    if (settings.some((r) => r.setting.kind === "image")) hint += t("popup_sns_hint_image");
    if (translations) hint += t("popup_sns_hint_translations");
    if (subtitles) hint += t("popup_sns_hint_subtitles");
    if (related || subtitles) hint += t("popup_sns_hint_related");
    if (quizzes) hint += t("popup_sns_hint_quizzes");
    if (service.maxWeight && reqs.length) {
      const w = Math.max(...reqs.map((r) => (service.weight ?? ((t: string) => [...t].length))(r.request.text)));
      hint += t("popup_sns_hint_weight", [w, service.maxWeight]);
      if (w > service.maxWeight) hint += t("popup_sns_hint_over");
    }
  }
  button.disabled = !ready || filling;
  // ログイン中のアカウントは、今のタブのサービスを選んでいるときだけ「(サービス): [アイコン] 名前」で出す(note と同じ形)
  const account = onTab ? state.snsAccount : null;
  const accountEl = $("sns-account");
  accountEl.hidden = !account;
  if (account) {
    accountEl.replaceChildren(...accountRow(service.name, account.iconUrl, account.name));
    accountEl.title = t("popup_account_sns_title", [service.name]);
  }
  $("sns-hint").textContent = hint;
}

/**
 * 「<サービス> の下書きを作成」。md から入れるもの(文・設定・画像・字幕ファイル)をまとめて service worker に渡し、
 * 入れ始めたらポップアップを閉じる(note・追加の対応先と同じ)。途中と結果は、そのタブの右下の知らせに出る(lib/sns-run.ts)
 */
export async function fillSns() {
  const target = state.snsTarget;
  if (!target || pickedSnsService(destination)?.id !== target.service.id) return;
  const service: SnsService = target.service;
  const texts = snsTexts();
  const translations = translationsFor(service);
  const subtitles = subtitlesFor(service);
  const quizzes = quizzesFor(service);
  const settings = snsSettingRequests(service, texts);
  if (snsRequests(service, texts).length + settings.length === 0 && !translations && !subtitles && !quizzes && !relatedFor(service, texts)) return;
  // 渡すファイルは、このサービスの画像の設定(サムネイルなど)と字幕ファイルだけ
  const paths = [...settings.flatMap((r) => (r.request.kind === "image" ? [r.request.path] : [])), ...Object.values(subtitles ?? {})];
  // 頼んでいるあいだは押せなくする(続けて押すと、欄に文が 2 回入ることがあるため)
  const button = $<HTMLButtonElement>("sns-fill");
  if (filling) return;
  filling = true;
  button.disabled = true;
  try {
    const plan: SnsPlan = { tabId: target.tabId, serviceId: service.id, texts, translations, subtitles, quizzes, files: await collectSnsFiles(paths) };
    const res = (await chrome.runtime.sendMessage({ type: "snsFill", plan } satisfies Message).catch((e: unknown) => ({ ok: false, error: (e as Error).message }))) as SnsFillResponse | undefined;
    if (!res) {
      // 拡張の裏側(service worker)から返事が無い。ビルドし直したあと拡張を再読み込みしていない(裏側が前の版のまま)ときなど
      console.warn("SNS の下書きの頼みに、service worker から返事がありませんでした");
      setStatus(t("msg_sns_fill_no_reply", [service.name]), { error: true, near: "sns" });
      return;
    }
    if (!res.ok) {
      setStatus(res.error ?? t("msg_sns_fill_failed", [service.name]), { error: true, near: "sns" });
      return;
    }
    setStatus(t("msg_sns_fill_started", [service.name]), { near: "sns" });
    // ツールバーのポップアップは閉じる(閉じるとタブに戻る)。SNS はツールバーのポップアップからだけ入れる(isWindow では押せない)
    window.close();
  } catch (e) {
    setStatus(t("msg_sns_fill_failed_why", [service.name, (e as Error).message]), { error: true, near: "sns" });
  } finally {
    filling = false;
    renderSns();
  }
}
