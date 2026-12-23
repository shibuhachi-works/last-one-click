// note の編集画面の中で入れる工程: タイトル・目次・本文・埋め込み・本文の画像・本文を消す(書き換え)(content.ts から分けた。動きは変えていない)。
import { activeClock } from "../../../../shared/active-clock";
import { GIF_UPLOAD_WAIT_MS, IMAGE_UPLOAD_WAIT_MS, LATE_UPLOAD_WAIT_MS, gifUploadHint, hasGif } from "../../../../shared/upload-hint";
import { safeClick, safeKey } from "../safe-click";
import { htmlToText } from "../../../../shared/markdown-safe";
import { type ArticlePayload, type Selectors } from "../types";
import { placeCaret, visibleMatch, findTextRange, selectRange, caretToEnd, waitFor, waitUntil, waitWithStatus, formatWait, findByText, setNativeValue, base64ToFile, sleep } from "./dom";
import { StopError, bannerStatus } from "./banner";
import { t } from "../i18n";
import { sentences } from "../../../../shared/messages";

/**
 * 書き換えで、今の本文を消す(#174)。本文の中を全部選んで消し、空になったかを確かめる。
 * 空にならなければ投げる(前の本文の上に貼って混ざらないように)
 */
export async function clearBody(S: Selectors) {
  // どんな失敗でも StopError にする(step は StopError のときだけ false を返し、本文の工程に進まない)
  try {
    return await clearBodyOnce(S);
  } catch (e) {
    throw e instanceof StopError ? e : new StopError(t("page_clear_failed", [(e as Error).message]));
  }
}

/** 消したあと、本文が空のままかを見張る時間。note のエディタが前の本文を描き直すことがある(#296) */
export const CLEAR_SETTLE_MS = 1_500;
/** 消しても前の本文が戻ったとき、消し直す回数 */
export const CLEAR_RETRIES = 2;

/** 文字が無くても本文に残っていれば「空ではない」とみなすもの(画像・埋め込み・区切り線) */
const NON_TEXT_BLOCKS = "img, iframe, figure, hr";

/** 本文の欄(selectors の body に合うもの全部。有料記事などで欄が分かれていても見落とさない)が、すべて空か */
export function bodiesEmpty(S: Selectors): boolean {
  const els = Array.from(document.querySelectorAll<HTMLElement>(S.body));
  return els.length > 0 && els.every((el) => (el.innerText ?? "").trim() === "" && !el.querySelector(NON_TEXT_BLOCKS));
}

/**
 * 本文の欄の文字(書き換えの前後で、前の本文が残っていないかを比べるため。#296)。
 * 画像(キャプション)・埋め込みのカードは数えない。カードの文字はリンク先のページから来るので、md の本文に無く、
 * 同じ URL を入れ直しただけでも「前の本文が残っている」と誤って出るため
 */
export function bodyText(S: Selectors): string {
  const lines: string[] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(S.body))) {
    for (const child of Array.from(el.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.matches("figure, iframe") || child.querySelector("figure, iframe, img")) continue;
      lines.push(child.innerText ?? "");
    }
  }
  return lines.join("\n");
}

/**
 * 本文の欄の中身を全部選んで消す。
 * byKey: 選んだあと Backspace を押した体にし、エディタ(note の ProseMirror)に自分で消させる。
 * 長い記事(目次・画像・埋め込みが多い有料記事)では、execCommand で消してもエディタが前の本文を描き直し、何度消しても戻った。
 * 人が全部選んで Delete を押すと消えた(2026-12-18 実機)ので、消し直すときはキーで消す。エディタがキーを受けなければ、今までどおり execCommand で消す
 */
async function deleteAllIn(el: HTMLElement, byKey: boolean) {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  await sleep(200);
  if (byKey && safeKey(el, "書き換え: 今の本文を消す", "Backspace", { ignoreOwnText: true })) return;
  document.execCommand("delete", false);
}

export async function clearBodyOnce(S: Selectors) {
  await waitFor(S.body, 10_000);
  for (let attempt = 0; attempt <= CLEAR_RETRIES; attempt++) {
    // 本文の欄が 2 つ以上あっても、全部の中身を消す(文字の無い区切り線などだけでも消す。前の版と同じく、中身を見ずに全部選んで消す)
    // 1 回目は今までどおり execCommand で、消し直すときはキーで消す
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(S.body))) await deleteAllIn(el, attempt > 0);
    const empty = await waitUntil(() => (bodiesEmpty(S) ? true : null), 3_000);
    if (!empty) continue;
    // 空になったあとも、しばらく空のままかを確かめる。消した直後は空でも、エディタが前の本文を描き直すことがある(#296)
    await sleep(CLEAR_SETTLE_MS);
    if (bodiesEmpty(S)) return attempt ? t("page_cleared_n", [attempt + 1]) : t("page_cleared");
  }
  throw new StopError(t("page_clear_reverted"));
}

/** 本文の直下のブロック(ラインが何かに包まれていても、本文の中での位置で見る) */
function topBlockOf(body: HTMLElement, el: Element): Element {
  let block: Element = el;
  while (block.parentElement && block.parentElement !== body) block = block.parentElement;
  return block;
}

/**
 * 本文の中の有料ライン(note のエディタでは本文の直下の 1 ブロック)の、すぐ上のブロック。
 * ラインが無ければ undefined。first はラインが本文の先頭にあるとき true、text はすぐ上のブロックの文字(画像・区切り線などは "")。
 * 書き換えは本文を全部消して入れ直すので、ラインも一緒に消え、note が先頭に置き直す(2026-12-18 実機)。その前後で比べるために使う
 */
export function paywallLineAnchor(S: Selectors): { first: boolean; text: string } | undefined {
  const sel = S.publishSettings.editorPaywallLine;
  for (const body of Array.from(document.querySelectorAll<HTMLElement>(S.body))) {
    const line = body.querySelector(sel);
    if (!line) continue;
    const prev = topBlockOf(body, line).previousElementSibling;
    return prev ? { first: false, text: (prev.textContent ?? "").trim() } : { first: true, text: "" };
  }
  return undefined;
}

/** 有料ラインの目印の文字を比べるための形(findPaywallTarget と同じく、NFKC にして空白を詰める) */
export function anchorKey(text: string): string {
  return text.normalize("NFKC").replace(/[\s　]+/g, "");
}

/** 知らせに出す目印の文字(長ければ先頭だけ) */
export function shortAnchor(text: string): string {
  const s = text.replace(/\s+/g, " ").trim();
  return s.length > 30 ? `${s.slice(0, 30)}…` : s;
}

/**
 * 有料ラインの位置が前と違う、または確かめられないときに投げる。
 * redraw: 拡張が「有料エリア設定」で引き直せる(目印の段落が本文に 1 つだけある)とき true
 * unknown: 位置を確かめられない(動いたとは限らない)とき true
 * missing: 書き換える前にも後にも、本文にラインが見つからない(動いたのではない)とき true
 */
export class PaywallLineError extends Error {
  /** where: ラインがどこに移ったか(バナーの短い 1 行に使う)。shortAnchor: 引き直す段落の文字(短くしたもの) */
  constructor(message: string, readonly redraw: boolean, readonly unknown: boolean, readonly where = "", readonly shortAnchor = "", readonly missing = false) {
    super(message);
  }
}

/** 本文の直下のブロックのうち、文字が anchor と同じものの数(ラインそのものは数えない) */
function countAnchorBlocks(S: Selectors, anchor: string): number {
  const key = anchorKey(anchor);
  const sel = S.publishSettings.editorPaywallLine;
  let n = 0;
  for (const body of Array.from(document.querySelectorAll<HTMLElement>(S.body))) {
    for (const el of Array.from(body.children)) {
      if (el.matches(sel) || el.querySelector(sel)) continue;
      if (anchorKey(el.textContent ?? "") === key) n++;
    }
  }
  return n;
}

/**
 * 前の有料ラインのすぐ上のブロックに文字が無い(画像・区切り線など)ため、どこに引けばよいか文字で決められないとき。
 * ラインが先頭にあったときとは違い、無料の範囲があったので、位置を確かめられないと知らせる
 */
export function paywallLineUnknownNoText(): never {
  throw new PaywallLineError(t("page_rw_line_unknown", [t("page_rw_line_reason_notext")]), false, true);
}

/**
 * 書き換えたあと、有料ラインが anchor(引きたい段落の文字)のすぐ下にあるか。
 * 同じ文字の段落が 2 つ以上あれば、どちらの下かを文字では決められないので、確かめられないとして投げる。
 * 違えば、どこに移ったかを添えて投げる。
 * hadLine: 書き換える前の本文にラインがあったか。無かったとき(md の印だけがあるとき)は、「変わった」ではなく「見つからない」と知らせる
 */
export function checkPaywallLineKept(S: Selectors, anchor: string, hadLine = true) {
  const count = countAnchorBlocks(S, anchor);
  if (count > 1) throw new PaywallLineError(t("page_rw_line_unknown", [t("page_rw_line_reason_many", [shortAnchor(anchor), count])]), false, true);
  const now = paywallLineAnchor(S);
  if (now && !now.first && now.text && anchorKey(now.text) === anchorKey(anchor)) return t("page_rw_line_kept", [shortAnchor(anchor)]);
  if (!now && !hadLine) {
    throw new PaywallLineError(t("page_rw_line_missing", [shortAnchor(anchor)]), count === 1, false, t("page_rw_line_where_missing"), shortAnchor(anchor), true);
  }
  const where = !now
    ? t("page_rw_line_where_gone")
    : now.first
      ? t("page_rw_line_where_top")
      : now.text
        ? t("page_rw_line_where_other", [shortAnchor(now.text)])
        : t("page_rw_line_where_notext");
  throw new PaywallLineError(t("page_rw_line_moved", [where, shortAnchor(anchor)]), count === 1, false, where, shortAnchor(anchor));
}

/** エディタのいちばん上(タイトル欄)まで画面を戻す。ページ全体と、エディタを包むスクロールする箱のどちらにも効くようにする */
export function scrollToTop(titleEl: HTMLElement) {
  titleEl.scrollIntoView({ block: "start", behavior: "auto" });
  window.scrollTo({ top: 0, behavior: "auto" });
}

// ---------------------------------------------------------------------------
// 各工程

export function fillTitle(el: HTMLElement, a: ArticlePayload) {
  el.focus();
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    setNativeValue(el, a.title);
  } else {
    // contenteditable
    document.execCommand("selectAll", false);
    document.execCommand("insertText", false, a.title);
  }
}

/** 目次の工程で入った目次の要素(本文を、その次の行に貼るために使う) */
export type TocRef = { node: Element | null };

export const tocManual = () => t("page_toc_manual");

/**
 * 空の本文の 1 行目にカーソルを置き、「+」(メニューを開く)→「目次」を押す。
 * 目次はカーソルのある行の次の行に入る(2026-11-10 実機)。入ったかは、本文の子要素が増えたかで確かめる。
 * 失敗しても下書きづくりは止めない(step が ✗ を記録して先へ進む)
 */
export async function insertToc(S: Selectors, ref: TocRef) {
  const el = await waitFor(S.body, 10_000);
  // 「+」の並びは、ページにフォーカスがあるときだけ出る。書き換えではポップアップから移るのを少し待つ
  if (!document.hasFocus()) await waitUntil(() => (document.hasFocus() ? true : null), 5_000);
  el.focus();
  placeCaret(el, el.firstElementChild ?? el, "start");
  await sleep(200);
  const before = new Set(Array.from(el.children));

  const open = await waitUntil(() => visibleMatch(S.toc.openMenuButton), 3_000);
  if (!open && !document.hasFocus()) throw new Error(t("page_toc_no_focus", [tocManual()]));
  if (!open) throw new Error(t("page_toc_no_plus", [tocManual()]));
  safeClick(open, "目次: メニューを開く");

  const item = await waitUntil(() => visibleMatch(S.toc.itemSelector) ?? findByText("button", S.toc.itemText), 3_000);
  if (!item) throw new Error(t("page_toc_no_item", [tocManual()]));
  safeClick(item, "目次: 目次を入れる");

  const added = await waitUntil(() => Array.from(el.children).find((c) => !before.has(c)) ?? null, 3_000);
  if (!added) throw new Error(t("page_toc_unconfirmed", [tocManual()]));
  ref.node = added;
  return t("page_toc_at_top");
}

/** md→HTML を、クリップボードから貼り付けたのと同じ経路でエディタに渡す */
export async function pasteBody(S: Selectors, a: ArticlePayload, toc: TocRef = { node: null }) {
  const el = await waitFor(S.body, 10_000);
  el.focus();
  if (toc.node?.isConnected) {
    // 目次の下に貼る。目次の次の行があればその行頭、無ければ本文の最後にカーソルを置く
    const next = toc.node.nextElementSibling;
    if (next) placeCaret(el, next, "start");
    else placeCaret(el, el, "end");
    await sleep(200);
  }
  const dt = new DataTransfer();
  dt.setData("text/html", a.html);
  dt.setData("text/plain", htmlToText(a.html)); // innerHTML は使わない
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  await sleep(500);
  // 貼ったあとに目次が残っているかは確かめない。note のエディタは貼り付けで目次の要素を作り直し、作りも変わるので、
  // 要素や特徴で探すと、目次が残っていても「消えた」と誤って出た(2026-11-10 実機で 2 回)
}

/** URL だけの行(段落)の文字。前後の空白は無視する */
export const URL_LINE = /^https?:\/\/\S+$/;
/** 1 記事で埋め込みにする URL の行の上限(多すぎる記事で止まらないように) */
export const MAX_EMBEDS = 20;
export const embedManual = () => t("page_embed_manual");

/** 本文の直下にある、URL だけが書かれた段落 */
export function urlLines(body: HTMLElement): HTMLElement[] {
  return Array.from(body.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.tagName === "P" && URL_LINE.test((c.textContent ?? "").trim()),
  );
}

/**
 * URL だけの行の末尾にカーソルを置いて Enter を送り、note の埋め込み(カード)に変える。
 * note は「URL の行の末尾で Enter」で埋め込みにする(2026-11-10 実機)。変わったかは、同じ URL の行が減ったかで確かめる
 * (エディタは画面の要素を作り直すので、要素そのものでは確かめない)。変わらなければ Enter で増えた空の行を消して残す。
 * キーは本文全体ではなく URL の行に送る(safeKey は送り先の文字を見るので、記事の中の言葉で止まらないように)
 */
export async function embedUrlLines(S: Selectors) {
  const body = await waitFor(S.body, 10_000);
  const all = urlLines(body).map((p) => (p.textContent ?? "").trim());
  if (all.length === 0) return t("page_embed_none");
  // 上限を超えた分は触らずに残し、最後にその件数を知らせる(黙って飛ばさない)
  const urls = all.slice(0, MAX_EMBEDS);
  const skipped = all.length - urls.length;
  const failed: string[] = [];
  for (const url of urls) {
    const count = () => urlLines(body).filter((p) => (p.textContent ?? "").trim() === url).length;
    const before = count();
    const line = urlLines(body).find((p) => (p.textContent ?? "").trim() === url);
    if (!line) continue;
    body.focus();
    caretToEnd(body, line);
    await sleep(200);
    safeKey(line, "埋め込み: URL の行で Enter", "Enter");
    const done = await waitUntil(() => (count() < before ? true : null), 5_000);
    if (!done) {
      failed.push(url);
      // Enter で増えた空の行を消す(カーソルは新しい空の行にある)
      const sel = window.getSelection();
      let n: Node | null = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
      while (n && n.parentNode !== body) n = n.parentNode;
      if (n instanceof HTMLElement && n.tagName === "P" && (n.textContent ?? "").trim() === "") safeKey(n, "埋め込み: 空の行を消す", "Backspace");
      await sleep(200);
    }
  }
  const problems: string[] = [];
  if (failed.length > 0) problems.push(t("page_embed_failed", [failed.join(", ")]));
  if (skipped > 0) problems.push(t("page_embed_over", [MAX_EMBEDS, skipped]));
  if (problems.length > 0) throw new Error(`${sentences(problems)}${embedManual()}`);
  return t("page_embed_count", [urls.length]);
}

export const imageManual = () => t("page_image_manual");

/**
 * 本文の目印(［画像1・ab12: image1.png］。ab12 は変換のたびに変わる印)を 1 つずつ選び、その画像のファイルを貼り付ける(#51)。
 * 2026-11-10 の実機で、貼り付けのイベントに画像のファイルを載せると、note がアップロードして本文に入れることを確かめた。
 * 入ったかは、新しい <img> が増えて、その src がアップロード後の https の URL になったかで確かめる
 */
export async function insertBodyImages(S: Selectors, a: ArticlePayload) {
  const body = await waitFor(S.body, 10_000);
  const images = a.images ?? [];
  type Img = (typeof images)[number];
  const failed: string[] = [];
  /** note に送ったが入らなかった画像(gif のひとことを出すため) */
  const uploadFailed: Img[] = [];
  const captionFailed: string[] = [];
  /** 待ちきれなかった画像。最後にもう一度、遅れて入っていないかを確かめる */
  const pending: { img: Img; before: Set<HTMLImageElement>; own: Set<HTMLImageElement> }[] = [];
  /** すでにどれかの画像のものと分かった <img>(遅れて入った画像の取り違えを防ぐ) */
  const claimed = new Set<HTMLImageElement>();
  let ok = 0;

  /** 貼り付けたあとに増えた <img> のうち、アップロードが終わった(src が https の)もの。ほかの画像のものは除く */
  const uploaded = (before: Set<HTMLImageElement>) => {
    const added = Array.from(body.querySelectorAll("img")).filter((i) => !before.has(i) && !claimed.has(i));
    return added.length > 0 && added.every((i) => /^https?:/.test(i.src)) ? added[0] : null;
  };

  /** 入った画像の後始末: 残った目印を消し、キャプションを入れる */
  const finish = async (img: Img, done: HTMLImageElement) => {
    claimed.add(done);
    ok++;
    // 貼り付けで目印が置き換わらずに残ったときは、目印だけ消す
    const rest = findTextRange(body, img.marker);
    const holder = rest?.startContainer.parentElement;
    if (rest && holder) {
      selectRange(rest);
      await sleep(100);
      safeKey(holder, "本文の画像: 目印を消す", "Backspace");
      await sleep(200);
    }
    // md で ![説明](image1.png "キャプション") と書いたときは、画像のキャプションの欄に入れる
    if (img.caption && !(await setImageCaption(body, done, img.caption))) captionFailed.push(img.name);
  };

  /**
   * 遅れて入った画像が、この画像のものだと分かるときだけ返す(取り違えて、ほかの画像の目印を消したり、キャプションを入れたりしない)。
   * (1) この画像を貼ったときの仮の画像が、アップロードを終えた
   * (2) この画像の目印が残っていて、その後ろ、次の目印より前に、新しい画像が入った
   * (3) 待っているのがこの画像だけで、目印も仮の画像も無くなっていて、新しい画像が 1 枚だけ入った(仮の画像が作り直されたとき)
   */
  const lateUploaded = (p: (typeof pending)[number]): HTMLImageElement | null => {
    const https = (i: HTMLImageElement) => /^https?:/.test(i.src);
    const own = Array.from(p.own).find((i) => body.contains(i) && !claimed.has(i) && https(i));
    if (own) return own;
    const others = new Set(pending.flatMap((q) => (q === p ? [] : Array.from(q.own))));
    const fresh = Array.from(body.querySelectorAll("img")).filter((i) => !p.before.has(i) && !claimed.has(i) && !others.has(i) && https(i));
    const mark = findTextRange(body, p.img.marker);
    if (mark) {
      const after = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      const next = images
        .filter((o) => o !== p.img)
        .map((o) => findTextRange(body, o.marker)?.startContainer)
        .filter((n): n is Node => !!n && after(mark.startContainer, n));
      return fresh.find((i) => after(mark.startContainer, i) && next.every((n) => after(i, n))) ?? null;
    }
    const ownLeft = Array.from(p.own).some((i) => body.contains(i));
    return pending.length === 1 && !ownLeft && fresh.length === 1 ? fresh[0] : null;
  };

  for (const [i, img] of images.entries()) {
    const range = findTextRange(body, img.marker);
    if (!range) {
      failed.push(img.name);
      continue;
    }
    body.focus();
    selectRange(range);
    await sleep(200);
    const before = new Set(Array.from(body.querySelectorAll("img")));
    const dt = new DataTransfer();
    dt.items.add(base64ToFile(img));
    body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    // gif は note の側の処理に時間がかかり、30 秒を過ぎてから入ることがある(2026-11-13 実機)ので長めに待つ
    const limit = hasGif([img]) ? GIF_UPLOAD_WAIT_MS : IMAGE_UPLOAD_WAIT_MS;
    const done = await waitWithStatus(
      () => uploaded(before),
      limit,
      (sec) => t("page_image_inserting", [i + 1, images.length, sec, formatWait(limit)]),
    );
    if (!done) {
      // 貼り付けで入った仮の画像(まだ blob: のもの)を覚えておく。遅れて入ったかは、まずこれで確かめる
      const own = new Set(Array.from(body.querySelectorAll("img")).filter((i) => !before.has(i) && !claimed.has(i) && !pending.some((q) => q.own.has(i))));
      pending.push({ img, before, own });
      continue;
    }
    await finish(img, done);
  }

  // 待ちきれなかった画像が、そのあと遅れて入っていないかを確かめる(入っていれば、目印を消してキャプションを入れる)
  if (pending.length) {
    // ダイアログなどでページが止まっていた時間は数えない(shared/active-clock.ts)
    const clock = activeClock();
    for (;;) {
      bannerStatus(t("page_image_waiting", [pending.length, Math.floor(clock.elapsed() / 1000), formatWait(LATE_UPLOAD_WAIT_MS)]));
      for (const p of [...pending]) {
        const done = lateUploaded(p);
        if (!done) continue;
        pending.splice(pending.indexOf(p), 1);
        await finish(p.img, done);
      }
      if (!pending.length || clock.elapsed() >= LATE_UPLOAD_WAIT_MS) break;
      await sleep(500);
    }
    for (const p of pending) {
      failed.push(p.img.name);
      uploadFailed.push(p.img);
    }
  }

  const problems = [...(a.imageNotes ?? [])];
  if (captionFailed.length) problems.unshift(t("page_caption_failed", [captionFailed.join(", ")]));
  const gifHint = gifUploadHint(uploadFailed);
  if (failed.length) problems.unshift(`${t("page_image_failed", [failed.join(", ")])}${gifHint ? `${t("sentence_sep")}${gifHint}` : ""}`);
  // 1 枚も入らなかったときは「0 枚は入れました」と出さない
  if (problems.length) throw new Error(`${ok ? t("page_image_partial_ok", [ok]) : ""}${sentences(problems)}${imageManual()}`);
  return t("page_image_count", [ok]);
}

/**
 * 入れた画像の下のキャプションの欄(figcaption)にカーソルを置き、文字を入れる。
 * 入ったかどうかは、欄の文字で確かめる(入らなければ false)
 */
export async function setImageCaption(body: HTMLElement, img: HTMLImageElement, caption: string): Promise<boolean> {
  // 入れた画像の要素がまだ本文にあれば、それを使う。作り直されていたときだけ、同じ src の画像のうち
  // キャプションが空のもの(最後のもの)を探す(同じ画像を 2 回使っても、前の画像のキャプションに入れない)
  const current = body.contains(img)
    ? img
    : Array.from(body.querySelectorAll("img"))
        .filter((i) => i.src === img.src && !i.closest("figure")?.querySelector("figcaption")?.textContent?.trim())
        .pop();
  if (!current) return false;
  const cap = current.closest("figure")?.querySelector<HTMLElement>("figcaption");
  if (!cap) return false;
  body.focus();
  // 空の欄(ProseMirror では <br> だけが入っている)の先頭にカーソルを置く
  const sel = window.getSelection();
  if (!sel) return false;
  const range = document.createRange();
  range.setStart(cap, 0);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  await sleep(100);
  document.execCommand("insertText", false, caption);
  return Boolean(await waitUntil(() => (cap.isConnected ? cap : current.closest("figure")?.querySelector("figcaption"))?.textContent?.includes(caption) || null, 3_000));
}
