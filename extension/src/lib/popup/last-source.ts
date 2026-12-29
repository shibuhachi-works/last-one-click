// 読み込んだ md とファイルを chrome.storage.session に置き、次にツールバーのポップアップを開いたときに戻す(#356)。
// SNS の「下書きを作成」を押すとポップアップが閉じるので、続けて別のサービスに入れるときに、md を入れ直さなくてよいように。
// 戻すだけで、下書きは作り始めない。形と判定は shared/last-source.ts。GitHub のトークンは置かない
import { filesFit, lastSourceName, readLastSource, type LastSource, type LastSourceFile } from "../../../../shared/last-source";
import { fileToPayload, payloadToFile } from "../article";
import { STORAGE } from "../types";
import { $, setStatus } from "./dom";
import { state } from "./state";
import { HANDOFF_IMAGE_MAX_BYTES, advancedToggle, fieldsEditEl, fieldsEl, githubUrlEl, markdownBoxEl, markdownEl, thumbnailEl, titleEl } from "./elements";
import { fillFieldsFromMarkdown, forgetSource, renderPicked, setThumbnailFile, stillNotCarried } from "./fields";
import { checkTargetNow } from "./destination";
import { forgetGitHubUrl } from "./last-github";
import { t } from "../i18n";

/** 書き込みは 1 つずつ順に行う(続けて読み込んだとき、前の md があとから上書きしないように) */
let saving: Promise<void> = Promise.resolve();

/** 今の md とファイルを置く。md が空なら消す。前に置いたものは残さない。失敗しても、今の画面の動きは止めない */
export function saveLastSource(): void {
  saving = saving.then(save).catch((e: unknown) => console.warn("読み込んだ md を覚えられませんでした", e));
}

/** 置き終わるのを待つ。ポップアップを閉じる前に使う(途中で閉じると、置けないことがあるため)。失敗しない */
export async function lastSourceSaved(): Promise<void> {
  await saving;
}

async function save(): Promise<void> {
  const key = STORAGE.lastSource;
  // 画面の状態は、はじめに一度に読む(待っているあいだに別の md を読み込んだら、次の順番でそれを置く)
  const now: Omit<LastSource, "files" | "notCarried"> = { markdown: markdownEl.value, mdName: state.pickedMdName, ...(state.baseUrl ? { baseUrl: state.baseUrl } : {}), at: Date.now() };
  const thumbnail = thumbnailEl.files?.[0];
  const paths = new Map<File, string[]>();
  if (thumbnail) paths.set(thumbnail, []);
  for (const [path, file] of state.snsFiles) paths.set(file, [...(paths.get(file) ?? []), path]);
  const files = [...paths.keys()];
  // note の本文だけに使う画像は置かない。見出し画像・SNS の画像を兼ねているものは置くので、本文に書いた参照先も覚えて、本文用にも戻す(#453)
  const bodySrcs = new Map<File, string[]>(state.bodyImageFiles.map((f) => [f, []]));
  for (const [src, file] of state.bodyImagesBySrc) bodySrcs.set(file, [...(bodySrcs.get(file) ?? []), src]);
  const body = [...bodySrcs.keys()].filter((f) => !paths.has(f)).map((f) => f.name);
  const earlier = stillNotCarried();

  await chrome.storage.session.remove(key);
  if (!now.markdown.trim()) return;
  const mdOnly: LastSource = { ...now, files: [], notCarried: [...new Set([...earlier, ...files.map((f) => f.name), ...body])] };
  if (filesFit(files.map((f) => f.size), HANDOFF_IMAGE_MAX_BYTES)) {
    try {
      const kept: LastSourceFile[] = [];
      for (const f of files) {
        const { base64 } = await fileToPayload(f);
        const srcs = bodySrcs.get(f);
        // 種類は File のまま(fileToPayload は、分からない字幕ファイルを画像にするため)。空のファイルは base64 が無い
        kept.push({ name: f.name, mimeType: f.type, base64: base64 ?? "", paths: paths.get(f)!, ...(f === thumbnail ? { thumbnail: true } : {}), ...(srcs ? { body: srcs } : {}) });
      }
      await chrome.storage.session.set({ [key]: { ...now, files: kept, notCarried: [...new Set([...earlier, ...body])] } satisfies LastSource });
      return;
    } catch {
      // md と合わせて storage.session の上限を超えた・ファイルが読めないときは、md だけにする
    }
  }
  await chrome.storage.session.set({ [key]: mdOnly });
}

/**
 * ツールバーのポップアップを開いたとき、まだ何も読み込んでいなければ戻す。
 * 「ウィンドウで開く」の引き継ぎか、リリースの URL の続きの読み込みがあるときは、そちらを優先して戻さない
 */
export async function restoreLastSource(pendingRelease: (raw: unknown) => boolean): Promise<void> {
  // どれも 1 回で読む(先に読んだほうが消す前の状態を見るため)
  const s = await chrome.storage.session.get([STORAGE.lastSource, STORAGE.windowHandoff, STORAGE.pendingReleaseUrl]);
  const raw = s[STORAGE.lastSource];
  if (raw === undefined) return;
  const last = readLastSource(raw, Date.now());
  if (!last) {
    // 待っているあいだに読み込んだ md を消さないよう、空のときだけ消す(読み込んでいれば saveLastSource が置き換える)
    if (!markdownEl.value.trim()) await chrome.storage.session.remove(STORAGE.lastSource);
    return;
  }
  if (s[STORAGE.windowHandoff] !== undefined || pendingRelease(s[STORAGE.pendingReleaseUrl]) || markdownEl.value.trim()) return;

  markdownEl.value = last.markdown;
  markdownBoxEl.hidden = false;
  state.baseUrl = last.baseUrl;
  state.pickedMdName = last.mdName;
  let thumbnail: File | undefined;
  const restored = new Set<File>();
  // 戻していない本文の画像と同じ名前(別のフォルダ)なら、名前では当てない(違う画像を黙って本文に入れないため)
  const missingNames = new Set(last.notCarried.map((name) => name.toLowerCase()));
  for (const f of last.files) {
    const file = payloadToFile(f);
    restored.add(file);
    for (const path of f.paths) state.snsFiles.set(path, file);
    if (f.thumbnail) thumbnail = file;
    if (!f.body) continue;
    for (const src of f.body) state.bodyImagesBySrc.set(src, file);
    if (!missingNames.has(f.name.toLowerCase())) state.bodyImageFiles.push(file);
  }
  if (thumbnail) setThumbnailFile(thumbnail);
  state.restored = { name: lastSourceName(last), notCarried: last.notCarried, thumbnail, files: restored };
  fillFieldsFromMarkdown(last.markdown, { newSource: true });
  renderPicked(); // 受け取り済みの一覧と「前の md を使っています」の行
  // 読み込み直さなくてよいので、上級者向けで URL の欄に移したフォーカスを外す(貼り直しが要るように見えるため)
  if (document.activeElement === githubUrlEl) githubUrlEl.blur();
}

/** 「消す」。置いたものと画面の md・ファイル・欄を消し、読み込む前の状態に戻す */
export async function clearLastSource(): Promise<void> {
  markdownEl.value = "";
  thumbnailEl.value = "";
  githubUrlEl.value = "";
  await forgetGitHubUrl();
  forgetSource();
  fillFieldsFromMarkdown("", { newSource: true });
  titleEl.classList.remove("missing");
  fieldsEl.hidden = true;
  fieldsEditEl.open = false;
  // 上級者向けでは、md の欄をいつも出している(settings.ts の applyAdvanced)
  markdownBoxEl.hidden = !advancedToggle.checked;
  checkTargetNow();
  saveLastSource(); // md が空なので、置いたものを消す
  await lastSourceSaved();
  setStatus(t("msg_last_source_cleared"), { near: "drop" });
  $("dropzone").scrollIntoView({ block: "nearest" });
}
