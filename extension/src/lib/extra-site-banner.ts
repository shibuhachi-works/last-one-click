// 追加の対応先と、ショート動画の投稿(#258。SNS の投稿画面)のページの中に出す知らせ(バナー)。
// 作りは note の編集画面と同じ共通の部品(./page-banner.ts)。ここでは、追加の対応先の id・見出し・お願いの文を既定にするだけ。
// 色は、イメージカラーを渡さなければ多色(サイトのロゴや画像は使わない)。SNS の投稿画面では、サービスのイメージカラー(accent)にする
import { EXTRA_SITE_HOST } from "../../../shared/extra-site";
import { showPageBanner, updatePageBannerStatus, type BannerKind, type PageBannerOptions } from "./page-banner";

export type { BannerKind } from "./page-banner";

/** どのページ向けの知らせか。書かなければ追加の対応先のもの */
export type BannerOptions = Partial<Pick<PageBannerOptions, "id" | "title" | "wait" | "accent" | "collapsed" | "reportService" | "fixable">>;

export const BANNER_ID = "last-one-click-extra-site-banner";

/** 知らせの見出し。どのサイト向けの知らせかが分かるように、入れる先のドメインを添える */
export const BANNER_TITLE = `Last One Click for ${EXTRA_SITE_HOST}`;

const WAIT = "処理中です。編集画面は操作せずにお待ちください。";

function withDefaults(opts: BannerOptions): PageBannerOptions {
  // reportService は SNS の投稿画面だけが渡す。追加の対応先の知らせには「不具合を報告」を出さない(相手の画面のことを公開の Issue に書かせないため)
  return {
    id: opts.id ?? BANNER_ID,
    title: opts.title ?? BANNER_TITLE,
    wait: opts.wait ?? WAIT,
    accent: opts.accent,
    collapsed: opts.collapsed,
    reportService: opts.reportService,
    fixable: opts.fixable,
  };
}

/**
 * 知らせを出す(出ていれば中身を入れ替える)。入れている途中にたたんでいたら、たたんだまま中身だけ変える。
 * kind が info のときは「入れている途中」として、回る印と操作を控えるお願いを出す
 */
export function showBanner(text: string, kind: BannerKind = "info", opts: BannerOptions = {}) {
  showPageBanner(text, kind, withDefaults(opts));
}

/** 入れている途中の知らせの文だけを書き換える。途中の知らせが出ていなければ、新しく出す */
export function showBannerStatus(text: string, opts: BannerOptions = {}) {
  updatePageBannerStatus(text, withDefaults(opts));
}
