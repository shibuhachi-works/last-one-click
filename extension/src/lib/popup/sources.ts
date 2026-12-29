// 記事を受け取る: GitHub から読む・md ファイル・ばらばらのドロップ・記事のフォルダや ZIP(popup.ts から分けた。動きは変えていない)。
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { chooseArticleMarkdown, findRelative, findThumbnail } from "../../../../shared/bundle";
import { fetchMarkdownFromGitHub, localImageNames, localImageSrcs } from "../article";
import { setStatus, setStatusPick, type StatusPlace } from "./dom";
import { state } from "./state";
import { markdownEl, titleEl, markdownFileEl, markdownBoxEl, MAX_MD_BYTES, fieldsEditEl } from "./elements";
import { checkTargetNow } from "./destination";
import { saveLastSource } from "./last-source";
import { forgetGitHubUrl } from "./last-github";
import { forgetRestored, forgetSource, fillFieldsFromMarkdown, setThumbnailFile, renderPicked } from "./fields";
import { imageBaseName, snsFileLabel, snsFilePaths } from "./sns-images";
import { SUBTITLE_FILE, subtitleLanguageCode } from "../../../../shared/sns-youtube-subtitles";
import { t } from "../i18n";

export async function loadGitHubArticle(url: string, label?: string) {
  const r = await fetchMarkdownFromGitHub(url);
  markdownEl.value = r.markdown;
  forgetSource(); // 手元の md と一緒にドロップした本文の画像は、GitHub の記事には使わない
  state.baseUrl = r.baseUrl;
  fillFieldsFromMarkdown(r.markdown, { newSource: true });
  saveLastSource();
  setStatus(label ? t("msg_loaded_named", [label]) : t("msg_loaded"), { near: "github" });
  checkTargetNow(); // target が入れる先と合わなければ、読み込みの知らせより先にこちらを出す
}

/** fromGitHub: GitHub のリリースから読んだ md か。手元の md なら、覚えた GitHub の URL を消す(別の記事に移ったので、前の URL を欄に出さない) */
export async function loadMarkdownFile(file: File, { fromGitHub = false }: { fromGitHub?: boolean } = {}) {
  if (file.size > MAX_MD_BYTES) throw new Error(t("msg_md_too_big", [Math.round(file.size / 1024)]));
  const text = await file.text();
  if (text.includes("\u0000")) throw new Error(t("msg_md_not_text"));
  if (!fromGitHub) await forgetGitHubUrl();
  forgetRestored();
  markdownEl.value = text;
  markdownBoxEl.hidden = false;
  state.baseUrl = undefined;
  state.bodyImagesBySrc = new Map();
  state.bodyImageFiles = []; // 本文の画像は、この md と一緒に(またはあとから)ドロップしたものだけを使う
  state.snsFiles = new Map(); // SNS の画像(サムネイルなど)も同じ
  state.pickedMdName = file.name;
  renderPicked();
  markdownFileEl.value = ""; // 同じファイルをもう一度選んでも change が出るように
  const fm = text.split(/^---\s*$/m)[1] ?? "";
  const hasThumbnail = /^thumbnail:/m.test(fm);
  const { titleMissing } = fillFieldsFromMarkdown(text, { newSource: true });
  saveLastSource(); // 一緒に受け取ったファイルは、振り分けたあとにもう一度置く(loadLooseFiles・loadBundle)
  setStatus(
    t("msg_md_loaded", [file.name]) +
      (titleMissing ? t("msg_enter_title") : "") +
      (hasThumbnail ? t("msg_pick_thumb_too") : ""),
    { error: titleMissing, near: "drop" },
  );
  checkTargetNow(); // target が入れる先と合わなければ、読み込みの知らせより先にこちらを出す
  if (titleMissing) {
    fieldsEditEl.open = true;
    titleEl.focus();
  }
}

/** ① の「md を貼り付ける」で読み込んだときに、md ファイルの名前の代わりに出す名前(#226) */
export const pastedMdName = () => t("msg_pasted_md_name");

/**
 * ① の「md を貼り付ける」(#226)。md ファイルを選んだときと同じ読み方をする(front matter・大きさの上限・知らせも同じ)。
 * 貼った文字は、ファイルのときと同じくこのポップアップの中にだけ置き、どこにも送らない
 */
export async function loadPastedMarkdown(text: string) {
  await loadMarkdownFile(new File([text], pastedMdName(), { type: "text/markdown" }));
}

/** md に書いていない字幕ファイルを、md と同じフォルダの ./名前 として覚える(md に書いて受け取り済みのファイルは足さない) */
function addAutoSubtitle(name: string, file: File) {
  if ([...state.snsFiles.values()].includes(file)) return;
  state.snsFiles.set(`./${name}`, file);
}

/** md と画像を、ばらばらにドロップしたとき。md の本文に ![説明](ファイル名) で書いてある画像は本文の画像、それ以外の 1 枚は見出し画像にする */
export async function loadLooseFiles(files: File[]) {
  const imgs = files.filter((f) => f.type.startsWith("image/"));
  const subs = files.filter((f) => SUBTITLE_FILE.test(f.name)); // YouTube の字幕ファイル(md ではない)
  const md = files.find((f) => !f.type.startsWith("image/") && !SUBTITLE_FILE.test(f.name));
  const got: string[] = [];
  // md を先に読む
  if (md) {
    await loadMarkdownFile(md);
    got.push(t("msg_got_md", [md.name]));
  }
  const names = localImageNames(markdownEl.value);
  // md の SNS の画像の設定(youtube_thumbnail など)に書いた名前の画像は、そちらに使う(見出し画像にはしない)
  const snsPaths = snsFilePaths(markdownEl.value);
  const sns = [...imgs, ...subs].filter((f) => snsPaths.some((p) => imageBaseName(p) === f.name.toLowerCase()));
  for (const f of sns) for (const p of snsPaths) if (imageBaseName(p) === f.name.toLowerCase()) state.snsFiles.set(p, f);
  // md に書いていない字幕ファイルも、名前に言語コードがあれば(clip.ar.srt)、その言語の字幕ファイルとして受け取る
  for (const f of subs) {
    if (sns.includes(f) || !subtitleLanguageCode(f.name)) continue;
    addAutoSubtitle(f.name, f);
    sns.push(f);
  }
  // 本文に ![説明](ファイル名) で書いた画像は、SNS の画像と兼ねていても本文の画像にする(見出し画像にしないのは SNS の画像だけ)
  const body = imgs.filter((f) => names.has(f.name.toLowerCase()));
  const thumb = imgs.find((f) => !names.has(f.name.toLowerCase()) && !sns.includes(f));
  if (thumb) {
    setThumbnailFile(thumb);
    got.push(t("msg_got_thumb", [thumb.name]));
  }
  if (body.length) {
    // 同じ名前の画像をもう一度ドロップしたら、新しいほうに置き換える
    state.bodyImageFiles = [...state.bodyImageFiles.filter((f) => !body.some((b) => b.name.toLowerCase() === f.name.toLowerCase())), ...body];
    // フォルダ・ZIP で見つけた同じ名前の画像より、あとからドロップしたほうを使う
    for (const [src, f] of state.bodyImagesBySrc) if (body.some((b) => b.name.toLowerCase() === f.name.toLowerCase())) state.bodyImagesBySrc.delete(src);
    renderPicked();
    got.push(t("msg_got_body_images", [body.length]));
  }
  if (sns.length) {
    renderPicked();
    got.push(...sns.map((f) => `${snsFileLabel(f)}: ${f.name}`));
  }
  saveLastSource();
  const ignored = files.filter((f) => f !== md && !body.includes(f) && f !== thumb && !sns.includes(f)).length;
  if (ignored) got.push(t("msg_got_ignored", [ignored]));
  setStatus(t("msg_received", [got.join(" / ")]), { near: "drop" });
  checkTargetNow(); // target が入れる先と合わなければ、受け取りの知らせより先にこちらを出す
}

/**
 * 記事のフォルダ・ZIP をまとめて受け取ったとき。記事の md を 1 つ選び、
 * 本文に ![説明](ファイル名) で書いてある画像を本文の画像に、front matter の thumbnail に当たる画像を見出し画像にする
 * (ばらばらのドロップと違い、関係ない画像を見出し画像にはしない)
 */
/** onLoaded: 読んだ md の場所を知らせる(選んでもらったときは、選んだあと)。near・note: 受け取りの知らせを出す所と、そのあとに足す文(GitHub のリリースから読んだときは、GitHub の欄の近くに、読まなかったファイルの名前を足す。#401) */
export async function loadBundle(items: Array<{ path: string; file: File }>, label: string, { near = "drop", note = "", mdPath, onLoaded }: { near?: StatusPlace; note?: string; mdPath?: string; onLoaded?: (mdPath: string) => Promise<void> } = {}) {
  const chosen = mdPath ? items.find((i) => i.path === mdPath) : chooseArticleMarkdown(items);
  if (!chosen) return;
  if (Array.isArray(chosen)) {
    // 記事の md が決められない(md が 2 つ以上あり、article.md も index.md も無い)。どれを読むかを選んでもらう
    setStatusPick(t("msg_bundle_pick_md", [chosen.length]), chosen.map((i) => i.path), {
      near,
      label: t("msg_bundle_pick_label"),
      buttonText: t("msg_bundle_pick_load"),
      onPick: (path) => void loadBundle(items, label, { near, note, mdPath: path, onLoaded }).catch((e: unknown) => setStatus((e as Error).message, { error: true, near })),
    });
    return;
  }
  const md = chosen;
  await loadMarkdownFile(md.file, { fromGitHub: near === "github" });
  await onLoaded?.(md.path);
  state.pickedMdName = md.path;
  const imgs = items.filter((i) => i !== md && i.file.type.startsWith("image/"));
  // 本文に書いた参照先ごとに、md の場所からの相対パスで探す(別のフォルダの同じ名前の画像と取り違えない)
  const bySrc = new Map<string, File>();
  for (const src of localImageSrcs(markdownEl.value)) {
    const hit = findRelative(imgs, md.path, src);
    if (hit) bySrc.set(src, hit.file);
  }
  const body = [...new Set(bySrc.values())];
  state.bodyImagesBySrc = bySrc;
  state.bodyImageFiles = body;
  const got = [t("msg_got_md", [md.path])];
  let thumbName: string | undefined;
  try {
    thumbName = parseFrontMatter(markdownEl.value, parseYaml).data.thumbnail;
  } catch {
    // front matter が読めないときは、組み立て時に同じエラーを案内する
  }
  const thumb = findThumbnail(imgs, md.path, thumbName);
  if (thumb) {
    setThumbnailFile(thumb.file);
    got.push(t("msg_got_thumb", [thumb.file.name]));
  }
  const others = items.filter((i) => i !== md);
  for (const p of snsFilePaths(markdownEl.value)) {
    const hit = findRelative(others, md.path, p);
    if (hit) state.snsFiles.set(p, hit.file);
  }
  // md に書いていない字幕ファイルも、md と同じフォルダにあって名前に言語コードがあれば(clip.ar.srt)、その言語の字幕ファイルとして受け取る
  const mdDir = md.path.slice(0, md.path.lastIndexOf("/") + 1);
  for (const i of others) {
    const name = i.path.slice(i.path.lastIndexOf("/") + 1);
    if (i.path === mdDir + name && SUBTITLE_FILE.test(name) && subtitleLanguageCode(name)) addAutoSubtitle(name, i.file);
  }
  renderPicked();
  saveLastSource();
  if (body.length) got.push(t("msg_got_body_images", [body.length]));
  for (const f of state.snsFiles.values()) got.push(`${snsFileLabel(f)}: ${f.name}`);
  const missingThumb = thumbName && !thumb ? t("msg_thumb_missing_pick", [thumbName]) : "";
  setStatus(t("msg_received_from", [label, got.join(" / ")]) + missingThumb + note, { near });
  checkTargetNow(); // target が入れる先と合わなければ、受け取りの知らせより先にこちらを出す
}
