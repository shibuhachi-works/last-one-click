// ショート動画の投稿(#258)で、service worker(lib/sns-run.ts)が activeTab で今のタブに入れる。
// 入れると、同じ ISOLATED の世界から呼べるように関数を置くだけで、自分からは何もしない(呼ぶのは service worker)。
//   - 設定(タグ・ラジオボタン・画像)を入れる・字幕ファイルを入れる(押す操作は safeClick を通す)
//   - 右下に知らせ(バナー)を出す。ポップアップは入れ始めたら閉じるので、途中と結果はここに出す(note・追加の対応先と同じ)
//   - YouTube のアップロードのダイアログでは、知らせに「次へ」を出し、押されたら画面を 1 段ずつ進める(lib/youtube-steps.ts)
import { showBanner, showBannerStatus, type BannerKind } from "./lib/extra-site-banner";
import { fillSnsSettings, fillYoutubeSubtitle } from "./lib/sns-settings-fill";
import { showYoutubeSteps, type YoutubeStepPlan } from "./lib/youtube-steps";

/** SNS の画面に出す知らせの要素の id(追加の対応先の知らせとは分ける) */
export const SNS_BANNER_ID = "last-one-click-sns-banner";

const WAIT = "入れています。投稿画面は操作せずにお待ちください。";

function snsBanner(text: string, kind: BannerKind, title: string, accent?: string) {
  const opts = { id: SNS_BANNER_ID, title, accent, wait: WAIT };
  if (kind === "info") showBannerStatus(text, opts);
  else showBanner(text, kind, opts);
}

/** YouTube の「詳細」に入れ終えた結果を出し、アップロードのダイアログなら「次へ」を付ける */
function youtubeSteps(text: string, kind: BannerKind, title: string, accent: string | undefined, plan: YoutubeStepPlan) {
  showYoutubeSteps(text, kind, { id: SNS_BANNER_ID, title, accent, wait: WAIT }, plan);
}

const g = globalThis as unknown as {
  __lastOneClickSnsSettings?: typeof fillSnsSettings;
  __lastOneClickYoutubeSubtitle?: typeof fillYoutubeSubtitle;
  __lastOneClickSnsBanner?: typeof snsBanner;
  __lastOneClickYoutubeSteps?: typeof youtubeSteps;
};
g.__lastOneClickSnsSettings = fillSnsSettings;
g.__lastOneClickYoutubeSubtitle = fillYoutubeSubtitle;
g.__lastOneClickSnsBanner = snsBanner;
g.__lastOneClickYoutubeSteps = youtubeSteps;
