// 記事の設定・上級者向けの表示・診断のコピーの表示(popup.ts から分けた。動きは変えていない)。
import { articleOptionsLabel } from "../../../../shared/article-options";
import { $ } from "./dom";
import { state } from "./state";
import { markdownEl, markdownBoxEl, skipReviewEl, insertTocEl, tablesAsListEl, advancedToggle } from "./elements";
import { t } from "../i18n";

// 「記事の設定」はたたんでおき、見出しの横にオンになっているものを出す
export function showArticleOptions() {
  $("article-options-on").textContent = articleOptionsLabel({
    toc: insertTocEl.checked,
    tablesAsList: tablesAsListEl.checked,
    skipReview: skipReviewEl.checked,
  }, {
    toc: t("popup_opt_toc"),
    tablesAsList: t("popup_opt_tables"),
    embed: t("popup_opt_embed"),
    images: t("popup_opt_images"),
    skipReview: t("popup_opt_skip_review"),
    none: t("popup_opt_none"),
    sep: t("popup_opt_sep"),
  });
}

// 上級者向けで、たたんだファイル・貼り付けを出しているか(ポップアップを開き直すとたたむ)
let fileSourceOpen = false;

/**
 * 上級者向けを表示しているときは、GitHub から読み込む前提にする(① の先頭に「GitHub から読み込む」を出し、
 * ファイルのドロップ・貼り付けは「ファイル・貼り付けで入れる」を押すまでたたむ)。
 * たたんでいても、ポップアップへのドロップはそのまま受け付ける
 */
function applySource(on: boolean) {
  const filesShown = !on || fileSourceOpen;
  $("dropzone").hidden = !filesShown;
  $("paste-fold").hidden = !filesShown;
  const toggle = $<HTMLButtonElement>("file-source-toggle");
  toggle.textContent = fileSourceOpen ? t("popup_file_source_close") : t("popup_file_source_open");
  toggle.setAttribute("aria-expanded", String(fileSourceOpen));
  $("step-source").textContent = on ? t("popup_step_source_github") : t("popup_step_source");
  $("step-check-empty").textContent = on ? t("popup_step_check_empty_github") : t("popup_step_check_empty");
}

export function setupFileSourceToggle() {
  $("file-source-toggle").addEventListener("click", () => {
    fileSourceOpen = !fileSourceOpen;
    applySource(advancedToggle.checked);
  });
}

export function applyAdvanced(on: boolean) {
  advancedToggle.checked = on;
  $("advanced-github").hidden = !on;
  // 閉じたままだと見落とすので、上級者向けを表示しているときは「GitHub から読み込む」を開いておく
  $<HTMLDetailsElement>("github-fold").open = on;
  applySource(on);
  $("advanced-settings").hidden = !on;
  // 上級者向けでは textarea を編集(貼り付け)できる。普段はファイルの中身の確認用
  markdownEl.readOnly = !on;
  markdownBoxEl.hidden = !on && !markdownEl.value;
  // 上級者向けでは貼り付けに使うので、「読み込んだ md を見る」を開いておく。普段はたたむ(確認のためだけの欄なので)
  $<HTMLDetailsElement>("markdown-fold").open = on;
  $("markdown-note").textContent = on ? t("popup_markdown_note_edit") : t("popup_markdown_note_view");
}

/**
 * コピーできたことを、「コピー」ボタンの上でも見せる(案内の文は、診断のボタンのすぐ下に出る)。
 * 少したつと元の「コピー」に戻す
 */
export function showCopied() {
  const button = $<HTMLButtonElement>("diagnose-copy");
  clearTimeout(state.copiedTimer);
  button.textContent = t("popup_copied");
  button.classList.add("copied");
  state.copiedTimer = setTimeout(() => {
    button.textContent = t("popup_copy");
    button.classList.remove("copied");
  }, 2000);
}
