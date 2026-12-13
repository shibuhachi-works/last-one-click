// ショート動画の投稿(#398): YouTube Studio の動画エディタの「クイズ」の画面に、md の youtube_quizzes を入れる。
// - 「クイズを追加」を押して行を足し、時刻・問題・回答・説明を入れ、正解の丸を押す。使わない空の回答の欄(3・4 番目)は、ごみ箱で消す
// - エディタの「保存」「変更を破棄」は押さない(人が押す。押さない文字の一覧にも足す)。クイズがもうあれば、上書きせずに止める
// - 要素は、表示言語によらないよう、要素の名前と class で探す(shared/sns-youtube-quiz.ts の YOUTUBE_QUIZ_SELECTORS)
// sns-settings.js に入れてページ(ISOLATED の世界)で動く
import { fillSnsFields, type SnsFieldResult } from "../../../shared/sns";
import { formatQuizTime, YOUTUBE_QUIZ_SELECTORS as S, type YoutubeQuiz } from "../../../shared/sns-youtube-quiz";
import { safeClick, withForbid } from "./safe-click";
import { SNS_FORBID } from "./sns-settings-fill";
import { isOpen } from "./youtube-language-dialog";

/** エディタの上の「保存」「変更を破棄」も押さない */
const QUIZ_FORBID = [...SNS_FORBID, "変更を破棄", "破棄", "Discard changes", "Discard"];
/** 入れる欄に付ける印(fillSnsFields にセレクタで渡すため) */
const MARK = "data-last-one-click-quiz";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pressTarget = (el: HTMLElement): HTMLElement => (el.tagName === "BUTTON" ? el : (el.querySelector<HTMLElement>("button") ?? el));
const disabled = (el: Element) =>
  el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true" || !!el.querySelector('button[disabled], button[aria-disabled="true"]');

async function until<T>(get: () => T | undefined | null | false, times: number, ms = 100): Promise<T | undefined> {
  for (let i = 0; i <= times; i++) {
    const v = get();
    if (v) return v;
    if (i < times) await wait(ms);
  }
  return undefined;
}

/** 入れた欄の結果。key は欄の種類、n は回答の番号(1 から) */
export type QuizFieldResult = { key: "time" | "question" | "answer" | "correct" | "explanation"; n?: number; result: SnsFieldResult };
/** クイズ 1 つ分の結果。added: false は「クイズを追加」で行が足せなかった */
export type QuizResult = { at: number; added: boolean; fields: QuizFieldResult[] };

export type YoutubeQuizFillResult =
  | { screen: false }
  | {
      screen: true;
      /** 画面にもうあるクイズの数(上書きしないので、何も入れない) */
      existing?: number;
      /** 入れた結果(md のクイズの順) */
      results?: QuizResult[];
    };

/** 開いている「クイズ」のパネル(「クイズを追加」があるもの) */
function quizPanel(): HTMLElement | undefined {
  const panels = Array.from(document.querySelectorAll<HTMLElement>(S.panel)).filter((p) => isOpen(p) && p.querySelector(S.addQuiz));
  return panels.length === 1 ? panels[0] : undefined;
}

const rows = (panel: Element) => Array.from(panel.querySelectorAll<HTMLElement>(S.row));

/** 印を付けた欄に、文字を入れる(欄にもう文字があれば消さない) */
async function fillMarked(el: HTMLTextAreaElement | undefined | null, value: string, key: string): Promise<SnsFieldResult> {
  if (!el) return "notFound";
  for (const m of Array.from(document.querySelectorAll(`[${MARK}]`))) m.removeAttribute(MARK);
  el.setAttribute(MARK, key);
  try {
    const [r] = await fillSnsFields([{ selectors: [`[${MARK}="${key}"]`], text: value, replace: false }]);
    return r ?? "failed";
  } finally {
    el.removeAttribute(MARK);
  }
}

/** 行の時刻の欄に、秒を入れる。欄の形は、欄に出ている今の時刻(「00:00」)に合わせる */
async function fillTime(row: HTMLElement, sec: number): Promise<SnsFieldResult> {
  const input = row.querySelector<HTMLInputElement>(S.time);
  if (!input) return "notFound";
  const template = (row.querySelector(S.timeDisplay)?.textContent ?? "").trim() || input.value.trim() || "00:00";
  const value = formatQuizTime(sec, template);
  if (!value) return "invalid";
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
  input.blur();
  // 欄が決めた時刻を、出ている時刻で確かめる(出ていなければ、欄の値で)
  const shown = await until(() => {
    const d = (row.querySelector(S.timeDisplay)?.textContent ?? "").trim();
    return d === value || (!d && input.value === value);
  }, 10);
  return shown ? "filled" : "failed";
}

/** 回答の欄の数を、md の回答の数に合わせる(足りなければ「回答を追加」、多ければ後ろの空の欄をごみ箱で消す) */
async function fitOptions(editor: HTMLElement, count: number): Promise<HTMLElement[]> {
  const options = () => Array.from(editor.querySelectorAll<HTMLElement>(S.option));
  for (let guard = 0; options().length < count && guard < 4; guard++) {
    const add = editor.querySelector<HTMLElement>(S.addOption);
    if (!add || disabled(add)) break;
    const before = options().length;
    safeClick(pressTarget(add), "クイズの「回答を追加」");
    await until(() => options().length > before, 20);
  }
  for (let guard = 0; options().length > count && guard < 4; guard++) {
    const last = options()[options().length - 1]!;
    const textarea = last.querySelector<HTMLTextAreaElement>(S.optionText);
    const del = last.querySelector<HTMLElement>(S.optionDelete);
    // 文字のある欄・消せない欄は残す(人が書いたものを消さない)
    if (!del || disabled(del) || (textarea && textarea.value.trim())) break;
    const before = options().length;
    safeClick(pressTarget(del), "クイズの空の回答の「削除」");
    await until(() => options().length < before, 20);
  }
  return options();
}

/** 新しく足した行(行の中身が開いていなければ、見出しを押して開く) */
async function openEditor(row: HTMLElement): Promise<HTMLElement | undefined> {
  const shown = () => {
    const e = row.querySelector<HTMLElement>(S.editor);
    return e && isOpen(e) ? e : undefined;
  };
  // 足したすぐあとは中身がまだ出ていないことがあるので、少し待ってから見出しを押す
  const first = await until(shown, 10);
  if (first) return first;
  const header = row.querySelector<HTMLElement>(S.rowHeader);
  if (header) safeClick(header, "クイズの行の見出し");
  return until(shown, 20);
}

async function fillQuiz(row: HTMLElement, quiz: YoutubeQuiz): Promise<QuizFieldResult[]> {
  const fields: QuizFieldResult[] = [];
  const editor = await openEditor(row);
  if (!editor) return [{ key: "question", result: "notFound" }];
  fields.push({ key: "question", result: await fillMarked(editor.querySelector<HTMLTextAreaElement>(S.question), quiz.question, "question") });
  const options = await fitOptions(editor, quiz.answers.length);
  for (const [i, answer] of quiz.answers.entries()) {
    const option = options[i];
    fields.push({ key: "answer", n: i + 1, result: await fillMarked(option?.querySelector<HTMLTextAreaElement>(S.optionText), answer, `answer-${i + 1}`) });
  }
  // 正解の丸(もう正解になっていれば押さない)
  const correct = options[quiz.correct - 1]?.querySelector<HTMLElement>(S.optionCorrect);
  if (!correct) fields.push({ key: "correct", n: quiz.correct, result: "notFound" });
  else if (correct.classList.contains(S.optionCorrectSelected)) fields.push({ key: "correct", n: quiz.correct, result: "filled" });
  else {
    safeClick(pressTarget(correct), `クイズの回答 ${quiz.correct} の「正解としてマーク」`);
    const ok = await until(() => correct.classList.contains(S.optionCorrectSelected), 10);
    fields.push({ key: "correct", n: quiz.correct, result: ok ? "filled" : "failed" });
  }
  if (quiz.explanation) {
    fields.push({ key: "explanation", result: await fillMarked(editor.querySelector<HTMLTextAreaElement>(S.explanation), quiz.explanation, "explanation") });
  }
  // 時刻は最後に入れる(時刻を変えると、行が時刻の順に並べ替わることがあるため)
  fields.push({ key: "time", result: await fillTime(row, quiz.at) });
  return fields;
}

/**
 * エディタの「クイズ」の画面が開いていれば、md のクイズを 1 つずつ足して入れる。開いていなければ { screen: false }(何もしない)。
 * quizzes が空なら、画面が開いているかだけを返す。「保存」「変更を破棄」は押さない
 */
export async function fillYoutubeQuizzes(input: { quizzes: YoutubeQuiz[] }): Promise<YoutubeQuizFillResult> {
  return withForbid(QUIZ_FORBID, async () => {
    const panel = quizPanel();
    if (!panel) return { screen: false } as const;
    const existing = rows(panel).length;
    if (existing > 0) return { screen: true, existing } as const;
    if (input.quizzes.length === 0) return { screen: true } as const;
    const results: QuizResult[] = [];
    for (const quiz of input.quizzes) {
      const add = panel.querySelector<HTMLElement>(S.addQuiz);
      const before = new Set(rows(panel));
      if (!add || disabled(add)) {
        results.push({ at: quiz.at, added: false, fields: [] });
        continue;
      }
      safeClick(pressTarget(add), "「クイズを追加」");
      const row = await until(() => rows(panel).find((r) => !before.has(r)), 30);
      if (!row) {
        results.push({ at: quiz.at, added: false, fields: [] });
        continue;
      }
      results.push({ at: quiz.at, added: true, fields: await fillQuiz(row, quiz) });
    }
    return { screen: true, results } as const;
  });
}
