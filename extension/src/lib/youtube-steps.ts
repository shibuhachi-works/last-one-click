// YouTube Studio のアップロードのダイアログを、知らせ(バナー)の「次へ」で 1 段ずつ進める(shared/sns-youtube-steps.ts)。
// sns-settings.js に入れてページ(ISOLATED の世界)で動く。service worker(lib/sns-run.ts)が「詳細」に入れ終えたら、ここで知らせに「次へ」を出す。
// - 画面の「次へ」は、人が知らせの「次へ」を押したときだけ、safeClick で 1 回押す。「公開」「保存」は押さない(押さない文字を足して包む)
// - 「動画の要素」では、関連動画(md の youtube_related)と字幕ファイル(言語ごと)を入れる。字幕は既存の fillYoutubeSubtitle で入れる
// - 字幕の画面(ytve-captions-editor-modal)の「完了」「公開」「ドラフトを保存」は押さない。2 つ目からの言語は、人が「完了」で閉じてから「次の字幕へ」で入れる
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
import { isSameYoutubeLanguage, pickYoutubeTranslation, readYoutubeTranslationLanguage } from "../../../shared/sns-youtube-translations";
import { showPageBanner, type BannerAction, type BannerKind, type PageBannerOptions } from "./page-banner";
import { safeClick, safeKey, withForbid } from "./safe-click";
import { SNS_FORBID, fillYoutubeSubtitle } from "./sns-settings-fill";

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

const disabled = (el: HTMLElement) =>
  el.getAttribute("aria-disabled") === "true" || el.hasAttribute("disabled") || (pressTarget(el) as HTMLButtonElement).disabled === true;

/** 段の名前(知らせに出す) */
const stepLabel = (step: YoutubeUploadStep) => YOUTUBE_UPLOAD_STEPS.find((s) => s.step === step)?.label ?? step;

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
  if (captionsOpen()) return "字幕の画面が開いたままです。中身を確かめて「完了」で閉じてから";
  if (languagePickerOpen()) return "字幕の言語を選ぶダイアログが開いたままです。閉じてから";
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
  if (before === null) return { error: "YouTube Studio のアップロードのダイアログが見つかりませんでした(探したもの: ytcp-uploads-dialog)" };
  const found = findAll(YOUTUBE_STEP_SPEC.next);
  if (found.length === 0) return { error: "画面の「次へ」が見つかりませんでした(探したもの: #next-button)" };
  if (found.length > 1) return { error: "画面の「次へ」が 2 つ以上あり、どれを押すか分かりませんでした" };
  const button = found[0]!;
  const text = norm(`${button.textContent ?? ""} ${button.getAttribute("aria-label") ?? ""}`);
  if (!text.includes(norm("次へ")) && !text.includes("next")) return { error: `画面の右下のボタンが「次へ」ではありませんでした(「${(button.textContent ?? "").trim().slice(0, 20)}」)。押していません` };
  if (disabled(button)) return { error: "画面の「次へ」が押せない状態でした。画面に出ている必須の欄・エラーを確かめてください" };
  try {
    await withForbid(NEXT_FORBID, () => safeClick(pressTarget(button), "YouTube のアップロードの「次へ」"));
  } catch (e) {
    return { error: `画面の「次へ」を押せませんでした(${(e as Error).message})` };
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
  return { error: "画面の「次へ」を押しましたが、次の画面に進みませんでした。画面に出ている必須の欄・エラーを確かめてください" };
}

/** 関連動画を入れる。結果を詳細の 1 行で返す(✓・⚠・✗) */
export async function fillYoutubeRelated(related: YoutubeRelated): Promise<string> {
  const label = `「関連動画」(${related.value})`;
  return withForbid(SNS_FORBID, async () => {
    const [root] = findAll(YOUTUBE_ELEMENTS.root);
    let triggers = findAll(YOUTUBE_ELEMENTS.relatedTrigger);
    if (triggers.length === 0 && root) triggers = buttonNear(root, YOUTUBE_ELEMENTS.relatedLabel, [...YOUTUBE_ELEMENTS.addText, "動画", "video"]);
    if (triggers.length === 0) return `✗ ${label}: 「関連動画」の追加のボタンが見つかりませんでした(探したもの: #related-video-button・「関連動画」の行のボタン)`;
    if (triggers.length > 1) return `✗ ${label}: 「関連動画」のボタンが 2 つ以上あり、どれを押すか分かりませんでした`;
    const before = new Set(openDialogs(YOUTUBE_ELEMENTS.relatedDialog));
    try {
      triggers[0]!.scrollIntoView?.({ block: "center" });
      safeClick(pressTarget(triggers[0]!), "YouTube の「関連動画」");
    } catch (e) {
      return `✗ ${label}: 「関連動画」のボタンを押せませんでした(${(e as Error).message})`;
    }
    // 開いたダイアログ(前から開いていたものは除く)
    let dialog: HTMLElement | undefined;
    for (let i = 0; i < 30 && !dialog; i++) {
      await wait(100);
      dialog = openDialogs(YOUTUBE_ELEMENTS.relatedDialog).find((d) => !before.has(d) && findAll(YOUTUBE_ELEMENTS.relatedSearch, d).length > 0);
    }
    if (!dialog) return `✗ ${label}: 関連動画を選ぶダイアログ(検索の欄のあるもの)が開きませんでした`;
    const [search] = findAll(YOUTUBE_ELEMENTS.relatedSearch, dialog) as HTMLInputElement[];
    if (!(search instanceof HTMLInputElement)) return `✗ ${label}: ダイアログに検索の欄が見つかりませんでした`;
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
    if (cards.length === 0) return `✗ ${label}: 「${related.query}」で検索しましたが、候補が出ませんでした`;
    const candidates = cards.map((c) => ({
      title: (findAll(YOUTUBE_ELEMENTS.relatedCandidateTitle, c)[0]?.textContent ?? c.textContent ?? "").replace(/\s+/g, " ").trim(),
      text: `${c.innerHTML}`,
    }));
    const i = pickRelatedCandidate(candidates, related);
    const sameAsQuery = related.videoId ? candidates[i]!.text?.includes(related.videoId) : norm(candidates[i]!.title) === norm(related.query);
    // 候補が検索の前と同じまま(結果に入れ替わったか分からない)なら、md と同じものがあるときだけ選ぶ
    if (!updated && !sameAsQuery) return `✗ ${label}: 「${related.query}」で検索しましたが、候補が検索の結果に変わりませんでした。自分で選んでください`;
    const card = cards[i]!;
    const title = candidates[i]!.title.slice(0, 60);
    try {
      card.scrollIntoView?.({ block: "center" });
      safeClick(pressTarget(card), "YouTube の「関連動画」の候補");
    } catch (e) {
      return `✗ ${label}: 候補「${title}」を押せませんでした(${(e as Error).message})`;
    }
    for (let t = 0; t < 30 && shown(dialog) && dialog.getAttribute("aria-hidden") !== "true"; t++) await wait(100);
    const closed = !shown(dialog) || dialog.getAttribute("aria-hidden") === "true";
    const exact = sameAsQuery;
    const note = exact ? "" : "(同じものが見つからなかったので、最初の候補です。違えば選び直してください)";
    if (!closed) return `⚠ ${label}: 候補「${title}」を選びました${note}。ダイアログが開いたままなので、選べているか確かめて閉じてください`;
    return `${exact ? "✓" : "⚠"} ${label}: 「${title}」を選びました${note}`;
  });
}

/**
 * 字幕を 1 言語入れる。「字幕」の「追加」を押し、言語を選ぶダイアログが出れば言語を選び、開いた字幕の画面に fillYoutubeSubtitle でファイルを入れる。
 * 字幕の画面の「完了」は押さない(人が確かめて押す)
 */
export async function addYoutubeSubtitle(req: YoutubeSubtitleRequest): Promise<{ line: string; opened: boolean }> {
  const label = `「字幕」(${req.language})`;
  if (!req.file) return { line: `✗ ${label}: 字幕ファイル(${req.path})が見つかりませんでした(md と一緒にドロップするか、記事のフォルダ・ZIP ごと入れてください)`, opened: false };
  const step = await withForbid(SNS_FORBID, async (): Promise<{ line: string; opened: boolean } | null> => {
    const [root] = findAll(YOUTUBE_ELEMENTS.root);
    let adds = findAll(YOUTUBE_ELEMENTS.subtitlesAdd);
    if (adds.length === 0 && root) adds = buttonNear(root, YOUTUBE_ELEMENTS.subtitlesLabel, YOUTUBE_ELEMENTS.addText);
    if (adds.length === 0) return { line: `✗ ${label}: 「字幕」の「追加」が見つかりませんでした(探したもの: #subtitles-button・「字幕」の行の「追加」)`, opened: false };
    if (adds.length > 1) return { line: `✗ ${label}: 「字幕」の「追加」が 2 つ以上あり、どれを押すか分かりませんでした`, opened: false };
    const before = new Set(openDialogs(YOUTUBE_ELEMENTS.languageDialog));
    try {
      adds[0]!.scrollIntoView?.({ block: "center" });
      safeClick(pressTarget(adds[0]!), "YouTube の「字幕」の「追加」");
    } catch (e) {
      return { line: `✗ ${label}: 「字幕」の「追加」を押せませんでした(${(e as Error).message})`, opened: false };
    }
    // 字幕の画面がすぐ開くか、言語を選ぶダイアログが出るのを待つ
    let picker: HTMLElement | undefined;
    for (let i = 0; i < 30 && !captionsOpen() && !picker; i++) {
      await wait(100);
      picker = openDialogs(YOUTUBE_ELEMENTS.languageDialog).find((d) => !before.has(d) && findAll(YOUTUBE_ELEMENTS.languageItems, d).length > 0);
    }
    // 言語の一覧で選んだ項目の名前(字幕の画面の言語は、これと同じかを確かめる)
    let chosen: string | undefined;
    if (!captionsOpen() && picker) {
      const c = await chooseLanguage(picker, req.language);
      const r = c.error;
      chosen = c.chosen;
      // 選べずにダイアログが開いたままなら、次の言語は人が閉じてから(開いたままだと次の言語も選べないため)
      if (r) return { line: `✗ ${label}: ${r}`, opened: languagePickerOpen() };
      for (let i = 0; i < 30 && !captionsOpen(); i++) await wait(100);
    }
    if (!captionsOpen()) return { line: `✗ ${label}: 「追加」を押しましたが、字幕の画面が開きませんでした(探したもの: ytve-captions-editor-modal)`, opened: false };
    // 開いた字幕の画面の言語が違えば入れない(違う言語に入れないように)
    // 見出しの言語は少し遅れて出ることがあるので、読めるまで待つ。読めなければ(空・2 つ以上)入れない
    let shownLanguage = readYoutubeTranslationLanguage(YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true);
    for (let i = 0; i < 30 && typeof shownLanguage !== "string"; i++) {
      await wait(100);
      shownLanguage = readYoutubeTranslationLanguage(YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS, true);
    }
    if (typeof shownLanguage !== "string") {
      return { line: `⚠ ${label}: 開いた字幕の画面の言語が読めなかったので、入れていません。字幕の画面の言語を確かめて、違えば閉じてください`, opened: true };
    }
    // 一覧で選んだなら、その項目と同じ言語(地域も同じ)か。選んでいなければ md の言語に当たるか
    if (chosen ? !isSameYoutubeLanguage(chosen, shownLanguage) : !pickYoutubeTranslation({ [req.language]: true }, shownLanguage)) {
      return { line: `⚠ ${label}: 開いた字幕の画面の言語が「${shownLanguage}」だったので、入れていません。字幕の画面を閉じて、言語を確かめてください`, opened: true };
    }
    return null;
  });
  if (step) return step;
  const result: SnsFieldResult = await fillYoutubeSubtitle(req).catch(() => "failed" as const);
  const name = req.file.name;
  if (result === "filled") return { line: `✓ ${label}: ${name} をアップロードさせました(中身とタイミングを確かめて、字幕の画面の「完了」を自分で押してください)`, opened: true };
  if (result === "notFound") return { line: `✗ ${label}: 字幕の画面に「ファイルをアップロード」が見つかりませんでした`, opened: true };
  if (result === "many") return { line: `✗ ${label}: 字幕のアップロードの欄が 2 つ以上あり、どれに入れるか分かりませんでした`, opened: true };
  return { line: `✗ ${label}: ${name} を入れられませんでした`, opened: true };
}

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
  if (items.length === 0) return { error: `言語を選ぶ一覧に「${language}」が見つかりませんでした` };
  try {
    items[0]!.scrollIntoView?.({ block: "center" });
    safeClick(items[0]!, `YouTube の字幕の言語「${language}」`);
  } catch (e) {
    return { error: `言語「${language}」を押せませんでした(${(e as Error).message})` };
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
        return { error: `言語を選んだあとのボタンを押せませんでした(${(e as Error).message})` };
      }
    }
  }
  return { chosen: (items[0]!.textContent ?? "").trim() };
}

/** 知らせを出すのに要るもの(sns-settings.ts が渡す) */
export type StepBannerOptions = Pick<PageBannerOptions, "id" | "title" | "wait" | "accent">;

/** 「動画の要素」の進み具合(ページの中にだけ持つ) */
type Flow = {
  opts: StepBannerOptions;
  plan: YoutubeStepPlan;
  related?: YoutubeRelated;
  relatedDone: boolean;
  nextSubtitle: number;
  /** 「動画の要素」の画面にいるか(「次の字幕へ」はこのときだけ出す) */
  onElements: boolean;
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
    show(flow, `エラー: ${(e as Error).message}`, "error", actionsFor(flow));
  } finally {
    st.busy = false;
  }
}

function show(flow: Flow, text: string, kind: BannerKind, actions: BannerAction[] = []) {
  showPageBanner(text, kind, { ...flow.opts, actions });
}

const kindOf = (lines: string[]): BannerKind => (lines.some((l) => l.startsWith("✗")) ? "error" : lines.some((l) => l.startsWith("⚠")) ? "warn" : "ok");

/** 残っている字幕の言語 */
const remaining = (flow: Flow) => flow.plan.subtitles.slice(flow.nextSubtitle);

/** その段で出すボタン(字幕が残っていれば「次の字幕へ」も) */
function actionsFor(flow: Flow): BannerAction[] {
  const next: BannerAction = { label: "次へ", onClick: () => exclusive(flow, () => goNext(flow)) };
  return flow.onElements && remaining(flow).length
    ? [{ label: `次の字幕へ(${remaining(flow)[0]!.language})`, onClick: () => exclusive(flow, () => continueSubtitles(flow)) }, next]
    : [next];
}

/** 字幕を、残っている言語の分だけ入れる。字幕の画面を開いたら、そこで止める(人が「完了」で閉じてから続ける) */
async function subtitleLines(flow: Flow): Promise<string[]> {
  const lines: string[] = [];
  while (flow.nextSubtitle < flow.plan.subtitles.length) {
    const req = flow.plan.subtitles[flow.nextSubtitle]!;
    flow.nextSubtitle++;
    const r = await addYoutubeSubtitle(req);
    lines.push(r.line);
    // 字幕の画面・言語のダイアログが開いたままなら、次の言語は人が閉じてから
    if (r.opened || subtitleUiOpen()) break;
  }
  if (remaining(flow).length) {
    const close = languagePickerOpen() && !captionsOpen() ? "字幕の言語を選ぶダイアログを閉じてから" : "字幕の画面の中身を確かめて「完了」で閉じてから";
    lines.push(`⚠ まだの字幕: ${remaining(flow).map((s) => `「${s.language}」`).join("・")}。${close}、知らせの「次の字幕へ」を押してください`);
  }
  return lines;
}

/** 「動画の要素」に入れる */
async function fillElements(flow: Flow) {
  if (!flow.related && flow.plan.subtitles.length === 0) {
    show(flow, "「動画の要素」の画面です。md に関連動画(youtube_related)も字幕ファイルも無いので、ここでは何も入れません。確かめてから「次へ」を押してください。", "ok", actionsFor(flow));
    return;
  }
  show(flow, "「動画の要素」に入れています。", "info");
  const lines: string[] = [];
  if (flow.related && !flow.relatedDone) {
    flow.relatedDone = true;
    lines.push(await fillYoutubeRelated(flow.related).catch((e) => `✗ 「関連動画」: ${(e as Error).message}`));
  }
  lines.push(...(await subtitleLines(flow)));
  report(flow, "「動画の要素」", lines);
}

function report(flow: Flow, where: string, lines: string[]) {
  const kind = kindOf(lines);
  const head =
    kind === "ok"
      ? `${where}に入れました。確かめてから「次へ」を押してください。`
      : kind === "warn"
        ? `${where}に入れました。⚠ の行を確かめてください。`
        : `${where}に入れられなかったものがあります(「詳細」で確かめてください)。`;
  show(flow, `${head}\n\n${lines.join("\n")}`, kind, actionsFor(flow));
}

/** 知らせの「次の字幕へ」 */
async function continueSubtitles(flow: Flow) {
  const open = subtitleUiOpen();
  if (open) {
    show(flow, `${open}、もう一度「次の字幕へ」を押してください。`, "warn", actionsFor(flow));
    return;
  }
  show(flow, "「動画の要素」の字幕を入れています。", "info");
  report(flow, "「動画の要素」の字幕", await subtitleLines(flow));
}

/** 知らせの「次へ」。画面の「次へ」を押し、進んだ段に合わせて入れる・知らせる */
async function goNext(flow: Flow) {
  const open = subtitleUiOpen();
  if (open) {
    show(flow, `${open}、もう一度「次へ」を押してください。`, "warn", actionsFor(flow));
    return;
  }
  // 知らせを出したあと、人が画面の「次へ」で先に進めていれば、画面の「次へ」は押さずに今の段を扱う(段を飛ばさないように)
  const now = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
  if (now && now !== "unknown" && now !== flow.at) return arrive(flow, now, false);
  show(flow, "画面の「次へ」を押しています。", "info");
  const r = await pressYoutubeNext();
  if ("error" in r) {
    show(flow, `${r.error}。`, "error", actionsFor(flow));
    return;
  }
  return arrive(flow, r.step);
}

/** 進んだ段に合わせて入れる・知らせる */
async function arrive(flow: Flow, step: YoutubeUploadStep | "unknown", pressed = true) {
  flow.at = step;
  flow.onElements = step === "elements";
  if (step === "elements") return fillElements(flow);
  if (step === "checks") {
    show(flow, "「チェック」の画面です。拡張は何も入れません。チェックの結果を確かめてから「次へ」を押してください。", "ok", actionsFor(flow));
    return;
  }
  if (step === "visibility") {
    // 最後の段。「次へ」は出さず、「保存」「公開」は押さない
    show(flow, "「公開設定」の画面です。拡張は何も入れず、「公開」「保存」も押しません。公開範囲などを確かめてから「保存」(公開)を押してください。", "ok");
    return;
  }
  const where = step === "unknown" ? "どの画面か分かりませんでした" : `「${stepLabel(step)}」の画面です`;
  show(flow, `${pressed ? "画面の「次へ」を押しました。" : ""}${where}。画面を確かめてください。`, "warn", actionsFor(flow));
}

/**
 * 「詳細」に入れ終えた結果を出す。アップロードのダイアログの「詳細」(か「動画の要素」「チェック」)なら、知らせに「次へ」を付ける。
 * ダイアログでなければ(動画の編集の画面など)、ふつうの知らせだけを出す
 */
export function showYoutubeSteps(text: string, kind: BannerKind, opts: StepBannerOptions, plan: YoutubeStepPlan) {
  const flow: Flow = { opts, plan, related: readYoutubeRelated(plan.related), relatedDone: false, nextSubtitle: 0, onElements: false, run: 0, at: "unknown" };
  const st = state();
  // 入れている途中なら、その知らせを残す(sns-run.ts が先に断るので、ふつうは来ない)
  if (st.busy) return;
  flow.run = ++st.run;
  const step = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
  if (step === null || step === "visibility" || findAll(YOUTUBE_STEP_SPEC.next).length === 0) {
    show(flow, text, kind);
    return;
  }
  // もう「動画の要素」の画面なら、そこで関連動画・字幕を入れる(「次へ」で飛ばさないように)
  flow.at = step;
  if (step === "elements") {
    flow.onElements = true;
    void exclusive(flow, () => fillElements(flow));
    return;
  }
  const what = [flow.related ? "関連動画" : "", plan.subtitles.length ? "字幕" : ""].filter(Boolean).join("・");
  const hint = what
    ? `知らせの「次へ」を押すと、画面の「次へ」を押して「動画の要素」に進み、${what}を入れます。`
    : "知らせの「次へ」を押すと、画面の「次へ」を押して次の画面に進みます(md に関連動画・字幕が無いので、「動画の要素」では何も入れません)。";
  const sep = text.indexOf("\n\n");
  const out = sep < 0 ? `${text}\n${hint}` : `${text.slice(0, sep)}\n${hint}${text.slice(sep)}`;
  show(flow, out, kind, actionsFor(flow));
}
