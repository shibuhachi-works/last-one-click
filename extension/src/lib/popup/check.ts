// 記事の点検(#225)を、「② 入れる内容を確かめる」の一覧の下に出す。読むだけ。どこにも送らない。
// 作成のボタンは止めない(知らせるだけ)。note に入れるときだけ出す(追加の対応先は、入らない書き方を別に知らせている)
import { Marked } from "marked";
import { parseFrontMatter } from "../../../../shared/article";
import { checkArticle, checkLine, type CheckToken } from "../../../../shared/article-check";
import { findDroppedImage } from "../../../../shared/body-images";
import { CJK_EMPHASIS_EXTENSIONS } from "../../../../shared/cjk-emphasis";
import { $ } from "./dom";
import { markdownEl } from "./elements";
import { destination } from "./destination";
import { state } from "./state";

// 本文の変換(lib/article.ts)と同じ設定で読む(gfm・日本語の強調)
const lexer = new Marked({ gfm: true, breaks: true, extensions: CJK_EMPHASIS_EXTENSIONS as never });

export function renderArticleCheck() {
  const ok = $<HTMLParagraphElement>("article-check-ok");
  const warn = $<HTMLDetailsElement>("article-check");
  const md = markdownEl.value;
  if (!md.trim() || destination() !== "note") {
    ok.hidden = warn.hidden = true;
    return;
  }
  let body: string;
  try {
    // 中身(YAML)は使わないので読まない。front matter が読めないときの知らせは、作成のときに出る
    body = parseFrontMatter(md, () => null).content;
  } catch {
    ok.hidden = warn.hidden = true;
    return;
  }
  // GitHub から読んだ記事は、画像を作成のときに取りに行くので、ここでは足りない画像を調べない(通信を足さない)
  const hasImage = state.baseUrl
    ? undefined
    : (src: string) => state.bodyImagesBySrc.has(src) || findDroppedImage(state.bodyImageFiles, src) !== undefined;
  const c = checkArticle(body, (s) => lexer.lexer(s) as unknown as CheckToken[], hasImage);
  const line = checkLine(c);
  if (c.problems.length === 0) {
    ok.textContent = line;
    ok.hidden = false;
    warn.hidden = true;
    return;
  }
  $("article-check-line").textContent = line;
  $("article-check-list").replaceChildren(
    ...c.problems.map((p) => {
      const li = document.createElement("li");
      li.textContent = p;
      return li;
    }),
  );
  warn.hidden = false;
  ok.hidden = true;
}
