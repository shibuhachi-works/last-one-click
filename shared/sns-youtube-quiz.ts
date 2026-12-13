// ショート動画の投稿(#398): YouTube Studio の動画エディタの「クイズ」の画面に、md の youtube_quizzes を入れる。
// - 「クイズを追加」を押して行を足し、時刻・問題・回答・説明を入れ、正解の丸を押す(押す操作は safeClick。extension/src/lib/youtube-quiz.ts)
// - エディタの「保存」「変更を破棄」は押さない(人が押す)。クイズがもうあれば、上書きせずに止める
// - セレクタは、2026-12-13 にメンテナーが保存した、エディタの「クイズ」の画面の HTML から取った。実機で入るかはまだ確かめていない。
//   文字(「クイズを追加」など)ではなく、要素の名前と class で探す(画面の表示言語によらない)
//
// md の書き方:
//   youtube_quizzes:
//     - at: "0:16"            # 出す時刻(分:秒。秒だけの数 16 でもよい)
//       question: 太陽の光が地球に届くまで、およそどれくらいかかる？
//       answers: [約8分, 約8秒] # 2〜4 個
//       correct: 1            # 正解の番号(1 から)
//       explanation: 光の速さは秒速約30万km。  # 省略できる

export type YoutubeQuiz = {
  /** 出す時刻(秒。整数) */
  at: number;
  question: string;
  /** 回答(2〜4 個) */
  answers: string[];
  /** 正解の番号(1 から) */
  correct: number;
  explanation?: string;
};

/** md のクイズを読んだ結果。skipped は形が崩れていて読めなかった数 */
export type YoutubeQuizzes = { quizzes: YoutubeQuiz[]; skipped: number };

/** 回答の数の上限と下限(Studio の画面。「回答を追加」は 4 つで押せなくなる) */
export const YOUTUBE_QUIZ_MIN_ANSWERS = 2;
export const YOUTUBE_QUIZ_MAX_ANSWERS = 4;

/** 「クイズ」の画面の要素(表示言語によらないよう、要素の名前と class で探す) */
export const YOUTUBE_QUIZ_SELECTORS = {
  /** 右の「クイズ」のパネル */
  panel: "ytve-posts-editor-options-panel",
  /** 「クイズを追加」 */
  addQuiz: "ytcp-button.ytvePostsEditorOptionsPanelAddQuizButton",
  /** クイズ 1 つ分の行 */
  row: "ytve-posts-editor-expandable-row",
  /** 行の見出し(押すと開く・閉じる) */
  rowHeader: ".ytvePostsEditorExpandableRowHeader",
  /** 行の時刻の欄(見出しの中。動画の下のタイムラインにも時刻の欄があるので、行の中だけで探す) */
  time: "ytcp-media-timestamp-input input",
  /** 時刻の欄に出ている今の時刻(「00:00」。欄の形を決めるのに読む) */
  timeDisplay: "ytcp-media-timestamp-input #display",
  /** 行の中身(開いていると出る) */
  editor: "ytve-quiz-editor",
  question: "ytve-lightweight-textarea.ytveQuizEditorOptionsQuizTextInput textarea",
  option: "ytcp-post-editable-quiz-option",
  optionText: "ytve-lightweight-textarea.ytcpPostEditableQuizOptionOptionText textarea",
  /** 回答の左の丸(正解にする)。回答の中の最初の ytcp-button(右のごみ箱は icon が icons:delete) */
  optionCorrect: 'ytcp-button.ytcpPostEditableQuizOptionIconButton:not([icon="icons:delete"])',
  /** 正解になっている丸に付く class */
  optionCorrectSelected: "ytcpPostEditableQuizOptionIconButtonSelected",
  optionDelete: 'ytcp-button[icon="icons:delete"]',
  addOption: "ytcp-button.ytveQuizEditorOptionsAddQuizOptionButton",
  explanation: "ytve-lightweight-textarea.ytveQuizEditorOptionsQuizExplanationInput textarea",
} as const;

const text = (v: unknown): string | undefined =>
  typeof v === "string" ? v.trim() || undefined : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;

/** 時刻(「0:16」「1:05」「16」・数 16)→ 秒。読めなければ undefined */
export function parseQuizTime(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : undefined;
  if (typeof v !== "string") return undefined;
  const m = v.normalize("NFKC").trim().match(/^(?:(\d+):)?(?:(\d+):)?(\d+)$/);
  if (!m) return undefined;
  const parts = [m[1], m[2], m[3]].filter((x): x is string => x !== undefined).map(Number);
  // 秒だけ・分:秒・時:分:秒。2 つ目からは 60 未満
  if (parts.slice(1).some((n) => n >= 60)) return undefined;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/** front matter の youtube_quizzes を 1 つ読む。形が崩れていれば undefined */
function readQuiz(raw: unknown): YoutubeQuiz | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const at = parseQuizTime(r.at);
  const question = text(r.question);
  const answers = Array.isArray(r.answers) ? r.answers.map(text) : [];
  const correct = typeof r.correct === "number" ? r.correct : typeof r.correct === "string" && /^\d+$/.test(r.correct.trim()) ? Number(r.correct.trim()) : NaN;
  if (at === undefined || !question) return undefined;
  if (answers.length < YOUTUBE_QUIZ_MIN_ANSWERS || answers.length > YOUTUBE_QUIZ_MAX_ANSWERS || answers.some((a) => !a)) return undefined;
  if (!Number.isInteger(correct) || correct < 1 || correct > answers.length) return undefined;
  const explanation = text(r.explanation);
  return { at, question, answers: answers as string[], correct, ...(explanation ? { explanation } : {}) };
}

/** front matter の youtube_quizzes を読む。配列でなければ・1 つも書いていなければ undefined */
export function readYoutubeQuizzes(raw: unknown): YoutubeQuizzes | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const quizzes: YoutubeQuiz[] = [];
  let skipped = 0;
  for (const item of raw) {
    const q = readQuiz(item);
    if (q) quizzes.push(q);
    else skipped++;
  }
  return { quizzes, skipped };
}

/** 秒 → 「0:16」(ポップアップと知らせに出す形) */
export function quizTimeLabel(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * 秒を、Studio の時刻の欄の形にする。形は欄に出ている今の時刻(template。「00:00」)の区切りの数と桁で決める。
 * 区切りの最後はフレーム(「00:00」は 秒:フレーム。aria-label が「0 秒 0 個のフレーム」)で、0 にする。
 * 1 分以上の動画で欄の形がどうなるか(「0:00:00」か)は、まだ確かめていない。入らなければ undefined
 */
export function formatQuizTime(sec: number, template: string): string | undefined {
  const parts = template.trim().split(":");
  if (parts.length < 2 || parts.some((p) => !/^\d+$/.test(p))) return undefined;
  const units = parts.length - 1; // フレームを除いた数(秒・分・時)
  if (units > 3) return undefined;
  const values: number[] = [];
  let rest = sec;
  for (let i = 0; i < units; i++) {
    if (i === units - 1) values.unshift(rest);
    else {
      values.unshift(rest % 60);
      rest = Math.floor(rest / 60);
    }
  }
  // いちばん上の単位も、欄の桁に入らなければ入れない(秒:フレームの欄に 60 秒以上は入れない)
  if (units < 3 && values[0]! >= 60) return undefined;
  const out = [...values, 0].map((n, i) => String(n).padStart(parts[i]!.length, "0"));
  if (out.some((s, i) => s.length > Math.max(parts[i]!.length, 2))) return undefined;
  return out.join(":");
}
