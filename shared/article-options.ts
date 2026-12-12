// ポップアップの「記事の設定」(たたんだ所)の見出しの横に、いまオンになっているものを短く出す。
// たたんだままでも、何が入るかが分かるようにする。

export type ArticleOptions = { toc: boolean; tablesAsList?: boolean; embed?: boolean; images?: boolean; skipReview?: boolean };

/** 見出しの横に出す言葉(ポップアップの表示言語で渡す。渡さなければ日本語) */
export type ArticleOptionWords = {
  toc: string;
  tablesAsList: string;
  embed: string;
  images: string;
  skipReview: string;
  none: string;
  sep: string;
};

export const ARTICLE_OPTION_WORDS_JA: ArticleOptionWords = {
  toc: "目次",
  tablesAsList: "表を箇条書き",
  embed: "埋め込み",
  images: "画像",
  skipReview: "公開設定まで進む",
  none: "なし",
  sep: "・",
};

/** 例: 「(目次・表を箇条書き・埋め込み・画像・公開設定まで進む)」。全部オフなら「(なし)」 */
export function articleOptionsLabel(o: ArticleOptions, w: ArticleOptionWords = ARTICLE_OPTION_WORDS_JA): string {
  const on = [o.toc && w.toc, o.tablesAsList && w.tablesAsList, o.embed && w.embed, o.images && w.images, o.skipReview && w.skipReview].filter(Boolean);
  return `(${on.length ? on.join(w.sep) : w.none})`;
}
