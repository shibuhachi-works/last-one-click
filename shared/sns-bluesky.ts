// Bluesky の投稿(#474)。Web の Bluesky で「新しい投稿」から開く投稿の画面(dialog)の欄に、md の bluesky: の文を入れる。画像は人がドロップする。
// - セレクタとボタンの文字は、公開されている Bluesky の Web 版のソース(2026-12-25 の時点)を読んで決めた。実機ではまだ確かめていない。
//   当たらなかったら、実機で保存した画面の HTML から足す(古いものは消さない)
// - 投稿の画面の外の欄(検索・チャットなど)には入れないよう、dialog の中だけを見る
// - 「投稿」は押さない(欄に入れる関数はクリックをしない)
import type { SnsService } from "./sns.js";

/** Bluesky の 1 つの投稿の上限(書記素の数。絵文字や濁点の組み合わせも、見た目の 1 文字を 1 と数える) */
export const BLUESKY_MAX_WEIGHT = 300;

/** 投稿に出る形の URL の、ホストのあとの長さ。これより長いと、先頭だけを残して「...」を付けた形で数えられる */
const URL_TAIL_MAX = 15;
const URL_TAIL_KEPT = 13;

/** URL を、Bluesky が投稿に出す短い形(https:// を外し、ホストのあとが長ければ省く)にする */
function shownUrl(url: string): string {
  try {
    const u = new URL(url);
    const tail = (u.pathname === "/" ? "" : u.pathname) + u.search + u.hash;
    return u.host + (tail.length > URL_TAIL_MAX ? `${tail.slice(0, URL_TAIL_KEPT)}...` : tail);
  } catch {
    return url;
  }
}

/**
 * Bluesky の文字数(おおよそ)。書記素で数え、URL(http(s)://…)は投稿に出る短い形で数える。
 * ポップアップで上限に近いかを知らせるだけに使う(止めない)
 */
export function blueskyWeight(text: string): number {
  const shown = text.trimEnd().replace(/https?:\/\/[\x21-\x7e]+/g, shownUrl);
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(shown)].length;
}

/** 投稿の画面の欄 */
const FIELD = ['div[role="dialog"] [data-testid="composePostView"] [contenteditable="true"]', 'div[role="dialog"] .ProseMirror[contenteditable="true"]'];

export const BLUESKY_SERVICE: SnsService = {
  id: "bluesky",
  name: "Bluesky",
  color: "#1185fe",
  hosts: ["bsky.app"],
  fields: [
    {
      key: "bluesky",
      label: "投稿の文",
      labelEn: "Post text",
      // TipTap(ProseMirror)の欄。どちらも dialog の中だけを見る
      selectors: FIELD,
    },
  ],
  // ログイン中のアカウント。左の欄の「プロフィール」のリンク(/profile/<ハンドル>)と、アカウントを切り替えるボタンのアイコンから読む。
  // 投稿の一覧にはほかの人のリンクとアイコンもあるので、左の欄(navigation)の中の、名前の決まったものだけを見る。
  // 画面の言語が日本語・英語・韓国語以外のとき・幅が狭くて左の欄が無いときは読めない(何も出さない)
  account: {
    icon: ["Switch accounts", "アカウントを切り替える", "계정 전환"].map((label) => `[role="navigation"] button[aria-label="${label}"] img`),
    nameFromAttr: {
      selector: ["Profile", "プロフィール", "프로필"].map((label) => `[role="navigation"] a[href^="/profile/"][aria-label="${label}"]`).join(", "),
      attr: "href",
      stripPrefix: "/profile/",
    },
    namePrefix: "@",
  },
  // 公式の説明にある、投稿の画面を開く URL(docs.bsky.app の Action Intent Links)。文は URL に付けず、開いた欄に入れる。実機ではまだ確かめていない
  openUrl: { url: "https://bsky.app/intent/compose", ready: FIELD },
  postLabel: "投稿",
  postLabelEn: "Post",
  openHint: "Bluesky で「新しい投稿」を押して投稿の画面を開いてから、もう一度押してください。",
  openHintEn: 'In Bluesky, press "New post" to open the post screen, then try again.',
  maxWeight: BLUESKY_MAX_WEIGHT,
  weight: blueskyWeight,
};
