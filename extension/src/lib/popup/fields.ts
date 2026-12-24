// 「② 内容を確認する」の欄と、受け取ったファイルの表示(popup.ts から分けた。動きは変えていない)。
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { $ } from "./dom";
import { state } from "./state";
import { titleEl, hashtagsEl, magazineEl, priceEl, thumbnailEl, fieldsEl } from "./elements";
import { destination, checkTargetNow } from "./destination";
import { renderAccountTarget } from "./account";
import { renderSns, snsSummaryNodes } from "./sns";
import { pickedSnsService } from "./pick";
import { renderArticleCheck } from "./check";
import { snsFileLabel } from "./sns-images";
import { t } from "../i18n";

// GitHub から読んだ記事を少し直しても、見出し画像・本文の画像は同じフォルダから取る(state.baseUrl を残す)。
// 欄を空にしたときと、全体を貼り替えたとき(別の記事にしたとき)だけ、前の記事の取得元と本文の画像を外す
export function forgetSource() {
  forgetRestored();
  state.baseUrl = undefined;
  state.bodyImageFiles = [];
  state.bodyImagesBySrc = new Map();
  state.snsFiles = new Map();
  state.pickedMdName = "";
  renderPicked();
}

/** 戻した md(#356)から別の md に替えるとき、戻した見出し画像と「前の md を使っています」の行を外す(前の動画の画像を、新しい md に使わないため) */
export function forgetRestored() {
  if (!state.restored) return;
  // 戻したあとに選び直した画像は残す
  if (state.restored.thumbnail && thumbnailEl.files?.[0]?.name === state.restored.thumbnail.name) thumbnailEl.value = "";
  state.restored = undefined;
  renderRestored();
}

/** 戻していないファイルのうち、まだ入れ直していないものの名前。別のフォルダの同じ名前のファイルを戻していても、入れ直したとはみない */
export function stillNotCarried(): string[] {
  const restored = state.restored;
  if (!restored) return [];
  const added = [thumbnailEl.files?.[0], ...state.snsFiles.values(), ...state.bodyImageFiles].filter((f) => f && !restored.files.has(f));
  const have = new Set(added.map((f) => f!.name));
  return restored.notCarried.filter((name) => !have.has(name));
}

/** 前に読み込んだ md を戻しているとき、そのことと「消す」、入れ直してほしいファイルを ① に出す */
export function renderRestored() {
  $("last-source").hidden = !state.restored;
  if (!state.restored) return;
  $("last-source-text").textContent = t("popup_last_source", [state.restored.name]);
  const missing = stillNotCarried();
  $("last-source-missing").hidden = missing.length === 0;
  $("last-source-missing").textContent = missing.length ? t("popup_last_source_missing", [missing.join(" / ")]) : "";
}

/**
 * 「② 内容を確認する」の欄は、普段はたたんでおき、入る値を短い一覧で出す(直すときだけ「直す」で開く)。
 * 値が無いものは「なし」。タイトルが無いときは開いて知らせる
 */
export function renderFieldsSummary() {
  // SNS に入れるときは、そのサービスに入る文と設定だけを出す
  const sns = pickedSnsService(destination);
  if (sns) {
    $("fields-summary").replaceChildren(...snsSummaryNodes(sns));
    renderSns();
    renderArticleCheck();
    return;
  }
  // マガジン・価格は note にだけある設定。追加の対応先に入れるときは入らないので、行ごと出さない(「直す」の欄も同じ。#191)
  const noteOnly = destination() !== "note";
  const titleLabel = t("popup_field_title");
  const rows: [string, string][] = [
    [titleLabel, titleEl.value.trim()],
    [t("popup_field_hashtags"), hashtagsEl.value.trim()],
    ...(noteOnly
      ? []
      : ([
          [t("popup_field_magazine"), magazineEl.value.trim()],
          [t("popup_field_price"), priceEl.value.trim() ? t("popup_price_yen", [priceEl.value.trim()]) : ""],
        ] as [string, string][])),
  ];
  const nodes: Node[] = [];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value || (label === titleLabel ? t("popup_field_title_missing") : t("popup_field_none"));
    if (!value && label === titleLabel) dd.classList.add("missing");
    nodes.push(dt, dd);
  }
  $("fields-summary").replaceChildren(...nodes);
  renderSns();
  renderArticleCheck();
}

/** ユーザーが欄を直したか。直した欄は、本文の再読み取りで上書きしない(新しい md を読み込んだときはリセット) */
export const fieldsEdited = { title: false, hashtags: false, magazine: false, price: false };

export function fillFieldsFromMarkdown(md: string, opts: { newSource: boolean }): { titleMissing: boolean } {
  let title = "";
  let hashtags: string[] = [];
  let magazine = "";
  let price = "";
  state.articleNoteAccount = undefined;
  try {
    const { data, content } = parseFrontMatter(md, parseYaml);
    state.articleNoteAccount = data.noteAccount;
    title = data.title ?? content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? "";
    hashtags = data.hashtags ?? [];
    magazine = data.magazine ?? "";
    // price が正しくないときも、ほかの欄は埋める。価格の欄には書かれていた値を出し、送るときに直し方を出す
    price = data.price ? String(data.price) : (data.priceRaw ?? "");
  } catch {
    // front matter が読めないときは空のまま出す(組み立て時に同じエラーを案内する)
  }
  if (opts.newSource) fieldsEdited.title = fieldsEdited.hashtags = fieldsEdited.magazine = fieldsEdited.price = false;
  if (!fieldsEdited.title) titleEl.value = title;
  if (!fieldsEdited.hashtags) hashtagsEl.value = hashtags.join(", ");
  if (!fieldsEdited.magazine) magazineEl.value = magazine;
  if (!fieldsEdited.price) priceEl.value = price;
  fieldsEl.hidden = false;
  renderFieldsSummary();
  renderAccountTarget();
  checkTargetNow();
  const titleMissing = !titleEl.value.trim();
  titleEl.classList.toggle("missing", titleMissing);
  return { titleMissing };
}

/** ドロップされた画像を「見出し画像」の input に入れる(ファイル選択と同じ扱いになる) */
export function setThumbnailFile(file: File) {
  const dt = new DataTransfer();
  dt.items.add(file);
  thumbnailEl.files = dt.files;
  renderPicked();
}

/** ドロップ領域に、受け取り済みのファイル名を出す */
export function renderPicked() {
  const el = $<HTMLParagraphElement>("picked");
  const parts: string[] = [];
  if (state.pickedMdName) parts.push(t("popup_picked_md", [state.pickedMdName]));
  const img = thumbnailEl.files?.[0];
  if (img) parts.push(t("popup_picked_header_image", [img.name]));
  if (state.bodyImageFiles.length) parts.push(t("popup_picked_body_images", [state.bodyImageFiles.length]));
  for (const f of state.snsFiles.values()) parts.push(`${snsFileLabel(f)}: ${f.name}`);
  el.hidden = parts.length === 0;
  el.textContent = parts.length ? t("popup_picked", [parts.join(" / ")]) : "";
  renderRestored();
  // 画像を受け取ったら、足りない画像の点検も変わる。字幕ファイルを受け取ったら、② の字幕ファイルの行と ③ のボタンも変わる
  renderFieldsSummary();
}
