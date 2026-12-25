// YouTube Studio の動画の「言語」の画面で、1 回押すだけで md の言語をぜんぶ入れる(続けて入れる)。
// sns-settings.js に入れてページ(ISOLATED の世界)で動く。service worker(lib/sns-run.ts)が 1 つ目を入れたあと、ここを呼ぶ。
// - 拡張は「更新」(タイトルと説明)・「公開」(字幕)を押さない。人が押して、言語のダイアログ・字幕の画面が閉じる(か「更新」がグレーになる)のを待ち、
//   続けて次の言語のタイトルと説明・字幕を入れる(fillYoutubeSubtitleList をもう一度呼ぶのと同じ)
// - 止まるとき: 残りが無い・入らなかった・同じ所をもう一度入れた(人が「更新」を押さずに閉じた)・「言語」の画面を離れた・
//   同じタブで別の動画に移った・30 分押されなかった・知らせの「止める」が押された・拡張のボタンがもう一度押された(新しく入れ始める)
import type { YoutubeListAutoInput } from "./sns-run";
import { subtitleListOutcome, youtubeListStepKey } from "./sns-run";
import { fillYoutubeSubtitleList, youtubeListTurn, YoutubeListCancelled } from "./youtube-subtitle-list";
import { t } from "./i18n";
import type { BannerAction, BannerKind } from "./page-banner";

/** 人が押すのを待つ長さ(これを過ぎたら止める) */
export const YOUTUBE_LIST_AUTO_TIMEOUT_MS = 30 * 60 * 1000;
/** 押されたかを見る間隔。続けて 2 回、押し終えた状態なら次を入れる(Studio が保存し終えるのを待つ) */
const POLL_MS = 500;

type Show = (text: string, kind: BannerKind, actions: BannerAction[], fixable?: boolean) => void;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ページに 1 つだけ置く、続けて入れている流れの番号(新しく始めたら、前の流れは止まる) */
function autoState(): { gen: number } {
  const g = globalThis as unknown as { __lastOneClickYoutubeListAutoState?: { gen: number } };
  g.__lastOneClickYoutubeListAutoState ??= { gen: 0 };
  return g.__lastOneClickYoutubeListAutoState;
}

/** 続けて入れている流れを止める(拡張のボタンがもう一度押されたとき・知らせの「止める」) */
export function stopYoutubeListAuto(): void {
  autoState().gen++;
}

/** 今の動画(Studio の URL の /video/<ID> まで)。同じタブのまま別の動画に移ったら、続けて入れない(前の動画の md を入れないため) */
export function youtubeVideoPath(): string {
  return location.pathname.replace(/\/translations.*$/, "");
}

/** 人が押し終えるまで待つ。"ready": 次を入れられる、"left": 画面(動画)を離れた、"stopped": 止められた、"timeout": 待ち切れなかった */
async function waitTurn(gen: number, video: string, timeoutMs: number): Promise<"ready" | "left" | "stopped" | "timeout"> {
  const end = Date.now() + timeoutMs;
  let readyCount = 0;
  while (Date.now() < end) {
    if (autoState().gen !== gen) return "stopped";
    if (youtubeVideoPath() !== video) return "left";
    const turn = youtubeListTurn();
    if (turn === "left") return "left";
    readyCount = turn ? readyCount + 1 : 0;
    if (readyCount >= 2) return "ready";
    await wait(POLL_MS);
  }
  return "timeout";
}

/**
 * 1 つ目の結果(text・kind)を知らせに出し、人が「更新」「公開」を押すのを待って、続けて次を入れる。
 * 知らせには「止める」を付ける。最後の結果の知らせを出して終わる
 */
export async function runYoutubeListAuto(text: string, kind: BannerKind, input: YoutubeListAutoInput, show: Show, timeoutMs = YOUTUBE_LIST_AUTO_TIMEOUT_MS): Promise<void> {
  const state = autoState();
  const gen = ++state.gen;
  const video = youtubeVideoPath();
  const stop: BannerAction = { label: t("yt_auto_stop"), onClick: () => {
    if (autoState().gen !== gen) return;
    stopYoutubeListAuto();
    show(`${current}${t("yt_auto_stopped")}`, "ok", []);
  } };
  let current = text;
  let lastKey = input.step;
  show(current, kind, [stop]);
  for (;;) {
    const turn = await waitTurn(gen, video, timeoutMs);
    if (turn === "stopped") return; // 知らせは止めた側が出す
    if (turn === "left") return show(t("yt_auto_left"), "ok", []);
    if (turn === "timeout") return show(`${current}${t("yt_auto_timeout")}`, "ok", []);
    // 入れる直前にも、同じ動画かを確かめる
    if (youtubeVideoPath() !== video) return show(t("yt_auto_left"), "ok", []);
    // 入れている途中(メニュー・ダイアログを待っている間)に止められたら、そこで止める(古い md で押さない・入れない)
    let r: Awaited<ReturnType<typeof fillYoutubeSubtitleList>>;
    try {
      r = await fillYoutubeSubtitleList(input.requests, input.translations, () => autoState().gen === gen);
    } catch (e) {
      if (e instanceof YoutubeListCancelled) return;
      throw e;
    }
    if (autoState().gen !== gen) return;
    if (!r.page) return show(t("yt_auto_left"), "ok", []);
    // 押し終えたように見えたのに、まだダイアログが開いていた。待ち直す
    if (r.busy) continue;
    const key = youtubeListStepKey(r);
    const repeated = !!key && key === lastKey;
    const out = subtitleListOutcome(r, !repeated);
    lastKey = key;
    current = out.text;
    if (!out.youtubeListContinues) {
      stopYoutubeListAuto();
      return show(`${out.text}${repeated ? t("yt_auto_repeated") : ""}`, out.kind, [], out.fixable);
    }
    show(current, out.kind, [stop]);
  }
}
