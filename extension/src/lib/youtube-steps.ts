// YouTube Studio のアップロードのダイアログを、知らせ(バナー)の「次へ」で 1 段ずつ進める(shared/sns-youtube-steps.ts)。
// sns-settings.js に入れてページ(ISOLATED の世界)で動く。service worker(lib/sns-run.ts)が「詳細」に入れ終えたら、ここで知らせに「次へ」を出す。
// - 画面の「次へ」は、人が知らせの「次へ」を押したときだけ、safeClick で 1 回押す。「公開」「保存」は押さない(押さない文字を足して包む)
// - 「動画の要素」では、関連動画(md の youtube_related)と字幕ファイル(言語ごと)を入れる。字幕は既存の fillYoutubeSubtitle で入れる
// - 字幕の画面(ytve-captions-editor-modal)の「完了」「公開」「ドラフトを保存」は押さない。ここで入れる字幕は動画の言語の 1 つだけ(動画の言語が決まっていなければ md の 1 つ目)。ほかの言語は Studio の「字幕」の画面で入れる
// - 見つからないものは止まらずに、何が見つからなかったかを詳細の行(✗)に出す
import {
  YOUTUBE_ELEMENTS,
  YOUTUBE_STEP_SPEC,
  YOUTUBE_UPLOAD_STEPS,
  pickRelatedCandidate,
  readYoutubeRelated,
  readYoutubeUploadStep,
  type YoutubeRelated,
  type YoutubeStepPlan,
  type YoutubeUploadStep,
} from "../../../shared/sns-youtube-steps";
import type { SnsFieldResult } from "../../../shared/sns";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, type YoutubeSubtitleRequest } from "../../../shared/sns-youtube-subtitles";
import { isKnownYoutubeLanguage, isSameYoutubeLanguage, pickYoutubeTranslation, readYoutubeTranslationLanguage } from "../../../shared/sns-youtube-translations";
import { showPageBanner, type BannerAction, type BannerKind, type PageBannerOptions } from "./page-banner";
import { safeClick, safeKey, withForbid } from "./safe-click";
import { SNS_FORBID, fillYoutubeSubtitle } from "./sns-settings-fill";
import { t } from "./i18n";
import { getUiLang } from "../../../shared/messages";
import { quotedList, shownLabel } from "../../../shared/sns";
import { readPageLang, snsUiLanguageSupported } from "../../../shared/sns-ui-language";

export type { YoutubeStepPlan } from "../../../shared/sns-youtube-steps";

/** 画面の「次へ」を押すあいだだけ、さらに押さない文字(部分一致)。「次へ」は押すので SNS_FORBID は使わない */
const NEXT_FORBID = ["保存", "公開", "シェア", "スケジュール", "Save", "Publish", "Share", "Schedule"];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const shown = (el: Element) => el.getClientRects().length > 0;

/** セレクタを上から試し、当たって画面に出ている要素 */
function findAll(selectors: readonly string[], root: ParentNode = document): HTMLElement[] {
  for (const s of selectors) {
    try {
      const found = Array.from(root.querySelectorAll<HTMLElement>(s)).filter(shown);
      if (found.length) return found;
    } catch {
      // 読めないセレクタは飛ばす
    }
  }
  return [];
}

/** ytcp-button などの外側の要素なら、中のボタンを押す(中のボタンにだけ押したときの処理があることがあるため) */
function pressTarget(el: HTMLElement): HTMLElement {
  if (el.tagName === "BUTTON") return el;
  return el.querySelector<HTMLElement>("button") ?? el;
}

/** 「字幕」の「追加」が押せるようになるのを待つ回数(100ms ごと。5 秒) */
const SUBTITLE_ADD_WAIT_TICKS = 50;
/** 「追加」を押してから、字幕の画面か言語の一覧が出るのを待つ回数(100ms ごと。10 秒) */
const CAPTIONS_OPEN_WAIT_TICKS = 100;
/** 字幕の画面の見出しが「字幕」から言語の名前に変わるのを待つ回数(100ms ごと。5 秒) */
const CAPTIONS_TITLE_WAIT_TICKS = 50;

const disabled = (el: HTMLElement) =>
  el.getAttribute("aria-disabled") === "true" || el.hasAttribute("disabled") || (pressTarget(el) as HTMLButtonElement).disabled === true;

/** 段の名前(知らせに出す) */
const stepLabel = (step: YoutubeUploadStep) => {
  const s = YOUTUBE_UPLOAD_STEPS.find((x) => x.step === step);
  return s ? shownLabel(s) : step;
};

/**
 * 行の中のボタンを、ボタンの近く(4 つ上の親まで)にある文字(labels)で探す。いちばん近いものを返す。
 * texts があれば、ボタンの文字・aria-label にそのどれかを含むものだけ
 */
function buttonNear(root: ParentNode, labels: readonly string[], texts?: readonly string[]): HTMLElement[] {
  const want = labels.map(norm);
  const buttons = Array.from(root.querySelectorAll<HTMLElement>('button, ytcp-button, ytcp-dropdown-trigger, [role="button"]')).filter(shown);
  // 中のボタンと外側の ytcp-button の両方に当たったら、外側を使う
  const outer = buttons.filter((b) => !buttons.some((o) => o !== b && o.contains(b)));
  let best: HTMLElement[] = [];
  let bestDepth = 99;
  for (const b of outer) {
    if (texts) {
      const t = norm(`${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`);
      if (!texts.some((x) => t.includes(norm(x)))) continue;
    }
    let p: HTMLElement | null = b.parentElement;
    for (let depth = 1; p && depth <= 4; depth++, p = p.parentElement) {
      const text = norm(p.textContent ?? "");
      if (!want.some((w) => text.includes(w))) continue;
      if (depth < bestDepth) {
        best = [b];
        bestDepth = depth;
      } else if (depth === bestDepth) best.push(b);
      break;
    }
  }
  return best;
}

/**
 * 開いているダイアログ(アップロードのダイアログそのものと字幕の画面は除く)。
 * セレクタを順に試し、除いたあとに残るものがあった最初のセレクタの分を返す(除くものだけに当たったら、次のセレクタを試す)
 */
function openDialogs(selectors: readonly string[]): HTMLElement[] {
  for (const sel of selectors) {
    const hits = findAll([sel]).filter(
      (d) => d.getAttribute("aria-hidden") !== "true" && !d.matches("ytcp-uploads-dialog, ytcp-uploads-dialog > tp-yt-paper-dialog") && !d.closest("ytve-captions-editor-modal"),
    );
    if (hits.length) return hits;
  }
  return [];
}

/** 字幕の画面が開いているか */
const captionsOpen = () => findAll(YOUTUBE_ELEMENTS.captionsModal).length > 0;

/** 字幕の言語を選ぶダイアログが開いているか */
const languagePickerOpen = () => openDialogs(YOUTUBE_ELEMENTS.languageDialog).some((d) => findAll(YOUTUBE_ELEMENTS.languageItems, d).length > 0);

/** 字幕の画面か、言語を選ぶダイアログが開いたままなら、閉じてほしいことの説明を返す */
function subtitleUiOpen(): string | null {
  if (captionsOpen()) return t("yt_open_captions");
  if (languagePickerOpen()) return t("yt_open_picker");
  return null;
}

/** 欄に文字を入れて input を起こす(React などが気づくように、元の setter で入れる) */
function setValue(input: HTMLInputElement, v: string) {
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, v);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** 画面の「次へ」を 1 回押し、段が変わるのを待つ。押せなければ、知らせる文を返す */
export async function pressYoutubeNext(): Promise<{ step: YoutubeUploadStep | "unknown" } | { error: string }> {
  const before = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
  if (before === null) return { error: t("yt_no_dialog") };
  const found = findAll(YOUTUBE_STEP_SPEC.next);
  if (found.length === 0) return { error: t("yt_next_missing") };
  if (found.length > 1) return { error: t("yt_next_many") };
  const button = found[0]!;
  const text = norm(`${button.textContent ?? ""} ${button.getAttribute("aria-label") ?? ""}`);
  if (!text.includes(norm("次へ")) && !text.includes("next")) return { error: t("yt_next_not_next", [(button.textContent ?? "").trim().slice(0, 20)]) };
  if (disabled(button)) return { error: t("yt_next_disabled") };
  try {
    await withForbid(NEXT_FORBID, () => safeClick(pressTarget(button), "YouTube のアップロードの「次へ」"));
  } catch (e) {
    return { error: t("yt_next_failed", [(e as Error).message]) };
  }
  // 段の表示が入れ替わる途中は、どの段か分からない(unknown)ことがあるので、分かる段に変わるまで待つ
  let sawUnknown = false;
  for (let i = 0; i < 50; i++) {
    await wait(100);
    const now = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
    if (now === "unknown") sawUnknown = true;
    else if (now !== before && now !== null) return { step: now };
  }
  if (sawUnknown) return { step: "unknown" };
  return { error: t("yt_next_stuck") };
}

/** 関連動画を入れる。結果を詳細の 1 行で返す(✓・⚠・✗) */
export async function fillYoutubeRelated(related: YoutubeRelated): Promise<string> {
  const label = t("yt_related_label", [related.value]);
  return withForbid(SNS_FORBID, async () => {
    const [root] = findAll(YOUTUBE_ELEMENTS.root);
    let triggers = findAll(YOUTUBE_ELEMENTS.relatedTrigger);
    if (triggers.length === 0 && root) triggers = buttonNear(root, YOUTUBE_ELEMENTS.relatedLabel, [...YOUTUBE_ELEMENTS.addText, "動画", "video"]);
    if (triggers.length === 0) return `✗ ${label}: ${t("yt_related_no_button")}`;
    if (triggers.length > 1) return `✗ ${label}: ${t("yt_related_many")}`;
    const before = new Set(openDialogs(YOUTUBE_ELEMENTS.relatedDialog));
    try {
      triggers[0]!.scrollIntoView?.({ block: "center" });
      safeClick(pressTarget(triggers[0]!), "YouTube の「関連動画」");
    } catch (e) {
      return `✗ ${label}: ${t("yt_related_press_failed", [(e as Error).message])}`;
    }
    // 開いたダイアログ(前から開いていたものは除く)
    let dialog: HTMLElement | undefined;
    for (let i = 0; i < 30 && !dialog; i++) {
      await wait(100);
      dialog = openDialogs(YOUTUBE_ELEMENTS.relatedDialog).find((d) => !before.has(d) && findAll(YOUTUBE_ELEMENTS.relatedSearch, d).length > 0);
    }
    if (!dialog) return `✗ ${label}: ${t("yt_related_no_dialog")}`;
    const [search] = findAll(YOUTUBE_ELEMENTS.relatedSearch, dialog) as HTMLInputElement[];
    if (!(search instanceof HTMLInputElement)) return `✗ ${label}: ${t("yt_related_no_search")}`;
    // 検索の前から出ている候補(最初の候補・前の検索の結果)。検索の結果に入れ替わるまで待つ(古い候補を選ばないように)
    const signature = (list: HTMLElement[]) => list.map((c) => c.textContent ?? "").join("\u0000");
    const stale = signature(findAll(YOUTUBE_ELEMENTS.relatedCandidates, dialog));
    setValue(search, related.query);
    try {
      safeKey(search, "YouTube の「関連動画」の検索", "Enter", { ignoreOwnValue: true });
    } catch {
      // Enter を押せなくても、文字を入れただけで候補が出ることがあるので続ける
    }
    // 候補が出るのを待つ(検索の結果は少し遅れて出る)
    let cards: HTMLElement[] = [];
    let updated = false;
    for (let i = 0; i < 50 && !updated; i++) {
      await wait(100);
      cards = findAll(YOUTUBE_ELEMENTS.relatedCandidates, dialog);
      updated = cards.length > 0 && signature(cards) !== stale;
    }
    if (cards.length === 0) return `✗ ${label}: ${t("yt_related_no_results", [related.query])}`;
    const candidates = cards.map((c) => ({
      title: (findAll(YOUTUBE_ELEMENTS.relatedCandidateTitle, c)[0]?.textContent ?? c.textContent ?? "").replace(/\s+/g, " ").trim(),
      text: `${c.innerHTML}`,
    }));
    const i = pickRelatedCandidate(candidates, related);
    const sameAsQuery = related.videoId ? candidates[i]!.text?.includes(related.videoId) : norm(candidates[i]!.title) === norm(related.query);
    // 候補が検索の前と同じまま(結果に入れ替わったか分からない)なら、md と同じものがあるときか、
    // どの候補も検索の語を含むとき(動画の少ないチャンネルでは、最初の候補と検索の結果が同じになる。2026-12-20 実機)だけ選ぶ
    const q = norm(related.query);
    const allMatch = !related.videoId && !!q && candidates.every((c) => norm(c.title).includes(q));
    if (!updated && !sameAsQuery && !allMatch) return `✗ ${label}: ${t("yt_related_not_updated", [related.query])}`;
    const card = cards[i]!;
    const title = candidates[i]!.title.slice(0, 60);
    try {
      card.scrollIntoView?.({ block: "center" });
      safeClick(pressTarget(card), "YouTube の「関連動画」の候補");
    } catch (e) {
      return `✗ ${label}: ${t("yt_related_pick_failed", [title, (e as Error).message])}`;
    }
    for (let t = 0; t < 30 && shown(dialog) && dialog.getAttribute("aria-hidden") !== "true"; t++) await wait(100);
    const closed = !shown(dialog) || dialog.getAttribute("aria-hidden") === "true";
    const exact = sameAsQuery;
    const note = exact ? "" : t("yt_related_first");
    if (!closed) return `⚠ ${label}: ${t("yt_related_open", [title, note])}`;
    return `${exact ? "✓" : "⚠"} ${label}: ${t("yt_related_chosen", [title, note])}`;
  });
}

/**
 * 字幕を 1 言語入れる。「字幕」の「追加」を押し、開いた字幕の画面に fillYoutubeSubtitle でファイルを入れる。
 * 入れる言語は「動画の言語」に合わせる: 動画の言語が決まっていれば字幕の画面がその言語で開くので、md の字幕からその言語のものを選ぶ。
 * 決まっていなければ言語を選ぶダイアログが出るので、md の 1 つ目の言語を選ぶ。字幕の画面の「完了」は押さない(人が確かめて押す)
 */
export async function addYoutubeSubtitle(reqs: readonly YoutubeSubtitleRequest[]): Promise<{ line: string; opened: boolean }> {
  let req = reqs[0]!;
  let label = t("yt_sub_label", [req.language]);
  const step = await withForbid(SNS_FORBID, async (): Promise<{ line: string; opened: boolean } | null> => {
    const findAdds = () => {
      const [root] = findAll(YOUTUBE_ELEMENTS.root);
      const found = findAll(YOUTUBE_ELEMENTS.subtitlesAdd);
      return found.length === 0 && root ? buttonNear(root, YOUTUBE_ELEMENTS.subtitlesLabel, YOUTUBE_ELEMENTS.addText) : found;
    };
    let adds = findAdds();
    if (adds.length === 0) return { line: `✗ ${label}: ${t("yt_sub_add_missing")}`, opened: false };
    if (adds.length > 1) return { line: `✗ ${label}: ${t("yt_sub_add_many")}`, opened: false };
    // 動画の言語が決まっていないと、YouTube は「追加」を押せなくする(「字幕を追加する前に、動画の言語を選択してください」。2026-12-20 実機)。
    // 「詳細」で動画の言語を選んですぐ「動画の要素」に進むと、しばらく押せないままのことがあり、1 回目だけ入らなかった(2026-12-20 実機)。
    // 押せるようになるまで少し待つ(待つあいだにボタンが描き直されることがあるので、探し直す)
    for (let i = 0; i < SUBTITLE_ADD_WAIT_TICKS && adds.length === 1 && disabled(adds[0]!); i++) {
      await wait(100);
      const again = findAdds();
      if (again.length === 1) adds = again;
    }
    if (disabled(adds[0]!)) return { line: `✗ ${label}: ${t("yt_sub_add_disabled")}`, opened: false };
    const before = new Set(openDialogs(YOUTUBE_ELEMENTS.languageDialog));
    try {
      adds[0]!.scrollIntoView?.({ block: "center" });
      safeClick(pressTarget(adds[0]!), "YouTube の「字幕」の「追加」");
    } catch (e) {
      return { line: `✗ ${label}: ${t("yt_sub_add_failed", [(e as Error).message])}`, opened: false };
    }
    // 字幕の画面がすぐ開くか、言語を選ぶダイアログが出るのを待つ
    let picker: HTMLElement | undefined;
    // 1 回目は字幕の画面を読み込むので、開くまでに時間がかかることがある。長めに待つ
    for (let i = 0; i < CAPTIONS_OPEN_WAIT_TICKS && !captionsOpen() && !picker; i++) {
      await wait(100);
      picker = openDialogs(YOUTUBE_ELEMENTS.languageDialog).find((d) => !before.has(d) && findAll(YOUTUBE_ELEMENTS.languageItems, d).length > 0);
    }
    // 言語の一覧で選んだ項目の名前(字幕の画面の言語は、これと同じかを確かめる)
    let chosen: string | undefined;
    if (!captionsOpen() && picker) {
      if (!req.file) return { line: noFile(label, req), opened: false };
      const c = await chooseLanguage(picker, req.language);
      const r = c.error;
      chosen = c.chosen;
      // 選べずにダイアログが開いたままなら、次の言語は人が閉じてから(開いたままだと次の言語も選べないため)
      if (r) return { line: `✗ ${label}: ${r}`, opened: languagePickerOpen() };
      for (let i = 0; i < CAPTIONS_OPEN_WAIT_TICKS && !captionsOpen(); i++) await wait(100);
    }
    if (!captionsOpen()) return { line: `✗ ${label}: ${t("yt_sub_editor_missing")}`, opened: false };
    // 開いた字幕の画面の言語が違えば入れない(違う言語に入れないように)
    // 見出しの言語は少し遅れて出ることがあるので、読めるまで待つ。読めなければ(空・2 つ以上)入れない
    let shownLanguage = readYoutubeTranslationLanguage(YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true);
    for (let i = 0; i < 30 && typeof shownLanguage !== "string"; i++) {
      await wait(100);
      shownLanguage = readYoutubeTranslationLanguage(YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true);
    }
    // 開いてすぐは見出しが「字幕」で、少しあとに言語の名前(「日本語」)に変わることがあり、1 回目だけ「動画の言語が決まっていない」と
    // 止まっていた(2026-12-20 実機)。言語の名前になるまで少し待つ(待っても変わらなければ、今までどおり知らせる)
    for (let i = 0; i < CAPTIONS_TITLE_WAIT_TICKS && typeof shownLanguage === "string" && !isKnownYoutubeLanguage(shownLanguage); i++) {
      await wait(100);
      const again = readYoutubeTranslationLanguage(YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true);
      if (typeof again === "string") shownLanguage = again;
    }
    if (typeof shownLanguage !== "string") {
      return { line: `⚠ ${label}: ${t("yt_sub_lang_unread")}`, opened: true };
    }
    // 一覧で選んだなら、その項目と同じ言語(地域も同じ)か
    if (chosen) {
      if (!isSameYoutubeLanguage(chosen, shownLanguage)) {
        return { line: `⚠ ${label}: ${t("yt_sub_lang_other", [shownLanguage])}`, opened: true };
      }
      return null;
    }
    // 選んでいなければ(動画の言語で開いた)、md の字幕からその言語のものを選ぶ
    const byLanguage = Object.fromEntries(reqs.map((r) => [r.language, r]));
    const hit = pickYoutubeTranslation(byLanguage, shownLanguage)?.translation;
    if (!hit) {
      // 見出しが言語の名前でない(動画の言語が決まっていないと「字幕」になる)。どの言語にも入れず、動画の言語を選ぶよう知らせる
      if (!isKnownYoutubeLanguage(shownLanguage)) {
        return { line: `⚠ ${t("yt_sub_label_bare")}: ${t("yt_sub_video_lang_unset", [shownLanguage])}`, opened: true };
      }
      const has = quotedList(reqs.map((r) => r.language));
      return { line: `⚠ ${t("yt_sub_label_bare")}: ${t("yt_sub_video_lang_no_file", [shownLanguage, has])}`, opened: true };
    }
    req = hit;
    label = t("yt_sub_label", [req.language]);
    if (!req.file) return { line: noFile(label, req), opened: true };
    return null;
  });
  if (step) return step;
  if (!req.file) return { line: noFile(label, req), opened: true };
  const result: SnsFieldResult = await fillYoutubeSubtitle(req).catch(() => "failed" as const);
  const name = req.file.name;
  if (result === "filled") return { line: `✓ ${label}: ${t("yt_sub_line_filled", [name])}`, opened: true };
  if (result === "notFound") return { line: `✗ ${label}: ${t("yt_sub_line_no_upload")}`, opened: true };
  if (result === "many") return { line: `✗ ${label}: ${t("yt_sub_line_many")}`, opened: true };
  return { line: `✗ ${label}: ${t("yt_sub_line_failed", [name])}`, opened: true };
}

const noFile = (label: string, req: YoutubeSubtitleRequest) =>
  `✗ ${label}: ${t("yt_sub_line_no_file", [req.path])}`;

/**
 * 言語を選ぶダイアログで、その言語の項目を押す。押せなければ理由(error)を、押せば項目の名前(chosen)を返す。
 * 一覧全体で、同じ名前・同じ言語の別の名前を先に探し、無いときだけ地域を外して 1 つに決まるものを選ぶ(「英語（アメリカ）」がほしいときに「英語」を選ばない)
 */
async function chooseLanguage(picker: HTMLElement, language: string): Promise<{ error?: string; chosen?: string }> {
  const matching = () => {
    const byName: Record<string, HTMLElement[]> = {};
    for (const it of findAll(YOUTUBE_ELEMENTS.languageItems, picker)) (byName[(it.textContent ?? "").trim()] ??= []).push(it);
    return pickYoutubeTranslation(byName, language)?.translation ?? [];
  };
  let items = matching();
  // 一覧に無ければ、検索の欄があれば言語の名前で絞る
  if (items.length === 0) {
    const [search] = findAll(['input[type="search"]', 'input[type="text"]', "input"], picker);
    if (search instanceof HTMLInputElement) {
      setValue(search, language);
      for (let i = 0; i < 20 && items.length === 0; i++) {
        await wait(100);
        items = matching();
      }
    }
  }
  if (items.length === 0) return { error: t("yt_lang_not_in_list", [language]) };
  try {
    items[0]!.scrollIntoView?.({ block: "center" });
    safeClick(items[0]!, `YouTube の字幕の言語「${language}」`);
  } catch (e) {
    return { error: t("yt_lang_press_failed", [language, (e as Error).message]) };
  }
  await wait(200);
  // 確かめのボタン(「確認」など)があれば押す。文字が当たるものだけ
  if (shown(picker)) {
    const hits = Array.from(picker.querySelectorAll<HTMLElement>("button, ytcp-button"))
      .filter(shown)
      .filter((b) => YOUTUBE_ELEMENTS.languageConfirm.some((t) => norm(b.textContent ?? "") === norm(t)));
    // ytcp-button の中の button のように、重なったものは外側の 1 つにまとめる(buttonNear と同じ)
    const confirm = hits.filter((b) => !hits.some((o) => o !== b && o.contains(b)));
    if (confirm.length === 1) {
      try {
        safeClick(pressTarget(confirm[0]!), `YouTube の字幕の言語の「${(confirm[0]!.textContent ?? "").trim()}」`);
      } catch (e) {
        return { error: t("yt_lang_confirm_failed", [(e as Error).message]) };
      }
    }
  }
  return { chosen: (items[0]!.textContent ?? "").trim() };
}

/** 知らせを出すのに要るもの(sns-settings.ts が渡す) */
export type StepBannerOptions = Pick<PageBannerOptions, "id" | "title" | "wait" | "accent" | "reportService">;

/** 「動画の要素」の進み具合(ページの中にだけ持つ) */
type Flow = {
  opts: StepBannerOptions;
  plan: YoutubeStepPlan;
  related?: YoutubeRelated;
  relatedDone: boolean;
  /** 字幕を入れたか(入れるのは 1 つだけ) */
  subtitleDone: boolean;
  /** 何回目の入れ始めか(ポップアップから入れ始め直したら、前の知らせのボタンは何もしない) */
  run: number;
  /** 知らせを出したときの段(人が画面の「次へ」で先に進めたかを見分ける) */
  at: YoutubeUploadStep | "unknown";
};

/**
 * ページの中の状態。このファイルは注入のたびに読み直される(IIFE)ので、ページの window に 1 つだけ置いて、注入し直しても共有する。
 * - busy: 入れている途中か(ポップアップから続けて押しても、同じ画面に 2 つ並んで入れないように。sns-run.ts が readYoutubeStepsBusy で見る)
 * - run: 何回目の入れ始めか
 */
type StepsState = { busy: boolean; run: number };
function state(): StepsState {
  const w = globalThis as unknown as { __lastOneClickYoutubeStepsState?: StepsState };
  return (w.__lastOneClickYoutubeStepsState ??= { busy: false, run: 0 });
}

/** 入れる処理を 1 つずつ走らせる。入れている途中か、前の入れ始めの知らせのボタンなら何もしない */
async function exclusive(flow: Flow, fn: () => Promise<void>) {
  const st = state();
  if (st.busy || flow.run !== st.run) return;
  st.busy = true;
  try {
    await fn();
  } catch (e) {
    show(flow, t("page_error", [(e as Error).message]), "error", actionsFor(flow));
  } finally {
    st.busy = false;
  }
}

function show(flow: Flow, text: string, kind: BannerKind, actions: BannerAction[] = [], { collapsed = false, fixable = false } = {}) {
  showPageBanner(text, kind, { ...flow.opts, actions, collapsed, fixable });
}

const kindOf = (lines: string[]): BannerKind => (lines.some((l) => l.startsWith("✗")) ? "error" : lines.some((l) => l.startsWith("⚠")) ? "warn" : "ok");

/** その段で出すボタン */
function actionsFor(flow: Flow): BannerAction[] {
  return [{ label: t("sns_next"), onClick: () => exclusive(flow, () => goNext(flow)) }];
}

/** 字幕を入れる。入れるのは動画の言語の 1 つだけ(ほかの言語は Studio の「字幕」の画面で入れるので、ここでは知らせない) */
async function subtitleLines(flow: Flow): Promise<string[]> {
  if (flow.plan.subtitles.length === 0 || flow.subtitleDone) return [];
  flow.subtitleDone = true;
  return [(await addYoutubeSubtitle(flow.plan.subtitles)).line];
}

/** 「動画の要素」に入れる */
async function fillElements(flow: Flow) {
  if (!flow.related && flow.plan.subtitles.length === 0) {
    show(flow, t("yt_elements_nothing"), "ok", actionsFor(flow));
    return;
  }
  show(flow, t("yt_elements_filling"), "info");
  const lines: string[] = [];
  if (flow.related && !flow.relatedDone) {
    flow.relatedDone = true;
    lines.push(await fillYoutubeRelated(flow.related).catch((e) => `✗ ${t("yt_related_error")}: ${(e as Error).message}`));
  }
  lines.push(...(await subtitleLines(flow)));
  report(flow, t("yt_elements_where"), lines);
}

function report(flow: Flow, where: string, lines: string[]) {
  const kind = kindOf(lines);
  const head =
    kind === "ok"
      ? t("yt_report_ok", [where])
      : kind === "warn"
        ? t("yt_report_warn", [where])
        : t("yt_report_error", [where]);
  show(flow, `${head}\n\n${lines.join("\n")}`, kind, actionsFor(flow));
}

/** 知らせの「次へ」。画面の「次へ」を押し、進んだ段に合わせて入れる・知らせる */
async function goNext(flow: Flow) {
  // 表示言語が日本語・英語以外に変わっていたら、画面の「次へ」も押さずに止める(#351。sns-run.ts の確かめと同じ)
  if (!snsUiLanguageSupported(readPageLang())) {
    show(flow, `${t("sns_ui_lang_unsupported")}${t("sns_ui_lang_youtube_hint")}`, "error", actionsFor(flow), { fixable: true });
    return;
  }
  const open = subtitleUiOpen();
  if (open) {
    show(flow, t("yt_open_then_next", [open]), "warn", actionsFor(flow), { fixable: true });
    return;
  }
  // 知らせを出したあと、人が画面の「次へ」で先に進めていれば、画面の「次へ」は押さずに今の段を扱う(段を飛ばさないように)
  const now = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
  if (now && now !== "unknown" && now !== flow.at) return arrive(flow, now, false);
  show(flow, t("yt_pressing_next"), "info");
  const r = await pressYoutubeNext();
  if ("error" in r) {
    show(flow, `${r.error}${t("sentence_sep")}`, "error", actionsFor(flow));
    return;
  }
  return arrive(flow, r.step);
}

/** 進んだ段に合わせて入れる・知らせる */
async function arrive(flow: Flow, step: YoutubeUploadStep | "unknown", pressed = true) {
  flow.at = step;
  if (step === "elements") return fillElements(flow);
  if (step === "checks") {
    show(flow, t("yt_checks"), "ok", actionsFor(flow));
    return;
  }
  if (step === "visibility") {
    // 最後の段。「次へ」は出さず、「保存」「公開」は押さない。知らせが画面の「保存」に重なるので、最初からたたんで出す
    show(flow, t("yt_visibility"), "ok", [], { collapsed: true });
    return;
  }
  const where = step === "unknown" ? t("yt_step_unknown") : t("yt_step_is", [stepLabel(step)]);
  show(flow, `${pressed ? t("yt_pressed_next") : ""}${t("yt_check_screen", [where])}`, "warn", actionsFor(flow));
}

/**
 * 「詳細」に入れ終えた結果を出す。アップロードのダイアログの「詳細」(か「動画の要素」「チェック」)なら、知らせに「次へ」を付ける。
 * ダイアログでなければ(動画の編集の画面など)、ふつうの知らせだけを出す
 */
export function showYoutubeSteps(text: string, kind: BannerKind, opts: StepBannerOptions, plan: YoutubeStepPlan, fixable = false) {
  const flow: Flow = { opts, plan, related: readYoutubeRelated(plan.related), relatedDone: false, subtitleDone: false, run: 0, at: "unknown" };
  const st = state();
  // 入れている途中なら、その知らせを残す(sns-run.ts が先に断るので、ふつうは来ない)
  if (st.busy) return;
  flow.run = ++st.run;
  const step = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
  if (step === null || step === "visibility" || findAll(YOUTUBE_STEP_SPEC.next).length === 0) {
    show(flow, text, kind, [], { fixable });
    return;
  }
  // もう「動画の要素」の画面なら、そこで関連動画・字幕を入れる(「次へ」で飛ばさないように)
  flow.at = step;
  if (step === "elements") {
    void exclusive(flow, () => fillElements(flow));
    return;
  }
  const what = [flow.related ? t("yt_what_related") : "", plan.subtitles.length ? t("yt_what_subtitles") : ""].filter(Boolean).join(getUiLang() === "ja" ? "・" : " and ");
  const hint = what
    ? t("yt_hint_go_elements", [what])
    : t("yt_hint_go_next");
  const sep = text.indexOf("\n\n");
  const out = sep < 0 ? `${text}\n${hint}` : `${text.slice(0, sep)}\n${hint}${text.slice(sep)}`;
  show(flow, out, kind, actionsFor(flow), { fixable });
}
