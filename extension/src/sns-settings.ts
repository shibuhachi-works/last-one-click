// ショート動画の投稿(#258)で、service worker(lib/sns-run.ts)が activeTab で今のタブに入れる。
// 入れると、同じ ISOLATED の世界から呼べるように関数を置くだけで、自分からは何もしない(呼ぶのは service worker)。
//   - 投稿の画面が開いていなければ、開くボタンを押す(Threads。safeClick を通す)
//   - 設定(タグ・ラジオボタン・画像)を入れる・字幕ファイルを入れる(押す操作は safeClick を通す)
//   - YouTube Studio の「字幕」の画面(言語の一覧)では、md の字幕・タイトルと説明の言語を足し、まだ無い言語を 1 つ開いて入れる(lib/youtube-subtitle-list.ts)。
//     言語のダイアログが開いていれば、その言語のタイトルと説明を入れる(lib/youtube-language-dialog.ts)
//   - 右下に知らせ(バナー)を出す。ポップアップは入れ始めたら閉じるので、途中と結果はここに出す(note・追加の対応先と同じ)
//   - YouTube のアップロードのダイアログでは、知らせに「次へ」を出し、押されたら画面を 1 段ずつ進める(lib/youtube-steps.ts)
//   - 段に分かれた投稿の画面(Instagram)は、今の段の項目を入れ、知らせの「次へ」で次の段に進める(lib/sns-steps-run.ts)
import { t } from "./lib/i18n";
import { showBanner, showBannerStatus, type BannerKind } from "./lib/extra-site-banner";
import { showPageBanner, type BannerAction, type PageBannerOptions } from "./lib/page-banner";
import { fillSnsSettings, fillYoutubeSubtitle, openSnsPost } from "./lib/sns-settings-fill";
import { showYoutubeSteps, type YoutubeStepPlan } from "./lib/youtube-steps";
import { fillYoutubeSubtitleList } from "./lib/youtube-subtitle-list";
import { fillYoutubeLanguageDialog } from "./lib/youtube-language-dialog";
import { runYoutubeListAuto, stopYoutubeListAuto } from "./lib/youtube-subtitle-list-auto";
import type { YoutubeListAutoInput } from "./lib/sns-run";
import { runSnsStep, type SnsStepsInput } from "./lib/sns-steps-run";
import { SNS_SERVICES } from "../../shared/sns-services";

/** SNS の画面に出す知らせの要素の id(追加の対応先の知らせとは分ける) */
export const SNS_BANNER_ID = "last-one-click-sns-banner";

const SNS_WAIT = t("sns_wait");

/** SNS の知らせに共通のもの。「不具合を報告」に入れるサービスの名前は、一覧(SNS_SERVICES)にあるものだけ(unlisted のものは付けない) */
function bannerOptions(title: string, accent: string | undefined): Pick<PageBannerOptions, "id" | "title" | "wait" | "accent" | "reportService"> {
  return { id: SNS_BANNER_ID, title, accent, wait: SNS_WAIT, reportService: SNS_SERVICES.find((s) => !s.unlisted && title === `Last One Click for ${s.name}`)?.name };
}

/** fixable: 利用者が直せば済む知らせ(「不具合を報告」を出さない)。collapsed: 最初からたたんで出す(入れ終えた知らせが投稿のボタンに重なるサービス。SnsService.resultCollapsed) */
function snsBanner(text: string, kind: BannerKind, title: string, accent?: string, collapsed = false, fixable = false) {
  const opts = { ...bannerOptions(title, accent), collapsed, fixable };
  if (kind === "info") showBannerStatus(text, opts);
  else showBanner(text, kind, opts);
}

/** YouTube の「詳細」に入れ終えた結果を出し、アップロードのダイアログなら「次へ」を付ける */
function youtubeSteps(text: string, kind: BannerKind, title: string, accent: string | undefined, plan: YoutubeStepPlan, fixable = false) {
  showYoutubeSteps(text, kind, bannerOptions(title, accent), plan, fixable);
}

/** 段に分かれた投稿の画面(Instagram)の今の段を入れる。知らせはここで出す(「次へ」のボタン付き) */
function snsSteps(input: SnsStepsInput & { title: string; accent?: string }) {
  const banner = (text: string, kind: BannerKind, actions: BannerAction[] = [], fixable = false) => {
    if (kind === "info" && actions.length === 0) snsBanner(text, kind, input.title, input.accent);
    else showPageBanner(text, kind, { ...bannerOptions(input.title, input.accent), actions, fixable });
  };
  return runSnsStep(input, banner);
}

/**
 * YouTube の「言語」の画面で 1 つ入れた結果を出し、人が「更新」「公開」を押したら続けて次を入れる(lib/youtube-subtitle-list-auto.ts)。
 * 待っているあいだに拡張のボタンがもう一度押されたら、下の 2 つの入口で前の流れを止めてから入れ直す
 */
function youtubeListAuto(text: string, kind: BannerKind, title: string, accent: string | undefined, input: YoutubeListAutoInput) {
  const show = (msg: string, k: BannerKind, actions: BannerAction[], fixable = false) => showPageBanner(msg, k, { ...bannerOptions(title, accent), actions, fixable });
  void runYoutubeListAuto(text, kind, input, show).catch((e) => show(t("page_error", [(e as Error).message]), "error", []));
}

const g = globalThis as unknown as {
  __lastOneClickSnsOpenPost?: typeof openSnsPost;
  __lastOneClickSnsSettings?: typeof fillSnsSettings;
  __lastOneClickYoutubeSubtitle?: typeof fillYoutubeSubtitle;
  __lastOneClickYoutubeSubtitleList?: typeof fillYoutubeSubtitleList;
  __lastOneClickYoutubeLanguageDialog?: typeof fillYoutubeLanguageDialog;
  __lastOneClickSnsBanner?: typeof snsBanner;
  __lastOneClickYoutubeSteps?: typeof youtubeSteps;
  __lastOneClickSnsSteps?: typeof snsSteps;
  __lastOneClickYoutubeListAuto?: typeof youtubeListAuto;
};
// 拡張のボタンがもう一度押されたら(どの入口から入っても)、YouTube の「言語」の画面で続けて入れている前の流れを止める。
// 押されると service worker はまず「入れています」の知らせ(snsBanner)を出すので、そこでも止める
// (続けて入れる流れの知らせは showPageBanner で出すので、ここは通らない)
const stopping =
  <A extends unknown[], R>(fn: (...a: A) => R) =>
  (...a: A): R => {
    stopYoutubeListAuto();
    return fn(...a);
  };
g.__lastOneClickSnsOpenPost = stopping(openSnsPost);
g.__lastOneClickSnsSettings = stopping(fillSnsSettings);
g.__lastOneClickYoutubeSubtitle = stopping(fillYoutubeSubtitle);
g.__lastOneClickYoutubeSubtitleList = stopping(fillYoutubeSubtitleList);
g.__lastOneClickYoutubeLanguageDialog = stopping(fillYoutubeLanguageDialog);
g.__lastOneClickSnsBanner = stopping(snsBanner);
g.__lastOneClickYoutubeSteps = stopping(youtubeSteps);
g.__lastOneClickSnsSteps = stopping(snsSteps);
g.__lastOneClickYoutubeListAuto = youtubeListAuto;
