// note の編集画面の右下に出す知らせ(バナー)と、工程の結果の記録(content.ts から分けた)。知らせの作りは共通の部品(../page-banner.ts)。
import { type CurrentUser } from "../../../../shared/current-user";
import { showPageBanner, updatePageBannerStatus, type BannerAction, type BannerKind, type PageBannerOptions } from "../page-banner";
import { t } from "../i18n";

/** 工程を途中で止めるべきときに投げる(後続の工程に進まない)。普通のエラーは記録して次へ進む */
export class StopError extends Error {}

/** 工程を 1 つ実行して結果を記録する。後続に進んでよければ true、StopError なら false */
export async function step(name: string, results: string[], fn: () => Promise<unknown> | unknown): Promise<boolean> {
  // いま何をしているかをバナーに出す(待ちが長いときに、固まったと思わないように)
  bannerStatus(t("page_step_running", [name]));
  try {
    const r = await fn();
    results.push(`${name} ✓${typeof r === "string" ? `(${r})` : ""}`);
    return true;
  } catch (e) {
    results.push(`${name} ✗ ${(e as Error).message}`);
    console.warn(`[lastclick-pigeon] ${name}:`, e);
    return !(e instanceof StopError);
  }
}

export type { BannerAction } from "../page-banner";

/** note の編集画面の知らせの、ページに置く要素の id(Playwright 版 tools/lib/extension.ts も、これで読む) */
export const NOTE_BANNER_ID = "lastclick-pigeon-banner";

/** note のイメージカラー(上の帯・たたんだときの枠・入れている途中の印) */
export const NOTE_ACCENT = "#41c9b4";

/**
 * 画面右下に進捗を出す。作りは共通の部品(../page-banner.ts)で、追加の対応先・SNS の知らせと同じ。
 * text の空行(\n\n)より前を出し、後ろは「詳細」で開く(本文の確認の邪魔にならないように)。
 * 「たたむ」で小さなピルにし、押すと戻る。actions を渡すとボタンを出す(押すとボタンを無効にして onClick を呼ぶ。失敗はエラーの知らせにする)
 * fixable: 利用者が直せば済む知らせ(「不具合を報告」を出さない)
 */
export function banner(text: string, kind: BannerKind = "info", actions: BannerAction[] = [], account: CurrentUser | null = null, fixable = false) {
  showPageBanner(text, kind, { ...noteBannerOptions(), actions, account: account ? { heading: t("page_note_account_heading"), user: account } : undefined, fixable });
}

/** note の知らせの id・見出し・お願いの文・色 */
function noteBannerOptions(): PageBannerOptions {
  // 進めているあいだは、操作を控えてもらう。拡張が文字を選んで画像を貼ったり、目印を消したりしている途中に
  // 文字を打ったりクリックしたりすると、目印が残ったり、違う場所に入ったりする。note のダイアログ(OK を押すもの)だけは押してもらう
  // (この関数は main() から最初の await より前に呼ばれるので、文はファイルの先頭の const にせず、ここに置く)
  return {
    id: NOTE_BANNER_ID,
    title: "Last One Click for note",
    wait: t("page_note_wait"),
    accent: NOTE_ACCENT,
    reportService: "note",
  };
}

/**
 * 進めているあいだのお知らせの文だけを書き換える(バナーを作り直さないので、「たたむ」で小さくしたままにできる)。
 * 進めている途中のバナーが無いとき(ボタンや結果を出しているときなど)は、新しく出す
 */
export function bannerStatus(text: string) {
  updatePageBannerStatus(text, noteBannerOptions());
}

export { accountNodes } from "../page-banner";
