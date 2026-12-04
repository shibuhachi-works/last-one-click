// ポップアップの「記事の設定」(たたんだ所)の見出しの横に、いまオンになっているものを短く出す。
// たたんだままでも、何が入るかが分かるようにする。

export type ArticleOptions = { toc: boolean; tablesAsList?: boolean; embed?: boolean; images?: boolean; skipReview?: boolean };

/** 例: 「(目次・表を箇条書き・埋め込み・画像・公開設定まで進む)」。全部オフなら「(なし)」 */
export function articleOptionsLabel(o: ArticleOptions): string {
  const on = [o.toc && "目次", o.tablesAsList && "表を箇条書き", o.embed && "埋め込み", o.images && "画像", o.skipReview && "公開設定まで進む"].filter(Boolean);
  return `(${on.length ? on.join("・") : "なし"})`;
}
