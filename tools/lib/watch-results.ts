// 見張り役(tools/watch.ts)の結果の記録(#265)。記事 1 本の処理が終わるたびに、1 行の JSON を手元のファイルに足す。
// あとから「何本作れて、何本止まったか」「どの工程で止まったか」を機械で数えるため。
//
// 1 行に書くのは、時刻・記事のフォルダ名・動き・結果・止まった工程だけ。
// 記事の本文・タイトル・URL・アカウントの名前・Cookie・トークンは書かない(書く項目を決め打ちにし、工程の名前も決まった一覧から選ぶ)。
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * 結果。見張り役の今の分かれ方のとおり:
 * saved 保存できた / stopped_after_save 保存のあとで止まった / failed 作れなかった /
 * not_logged_in ログインしていない / maintenance note がメンテナンス中
 */
export const WATCH_RESULTS = ["saved", "stopped_after_save", "failed", "not_logged_in", "maintenance"] as const;
export type WatchResult = (typeof WATCH_RESULTS)[number];

/**
 * 止まった工程として書いてよい名前。前半は拡張のバナーの工程の名前(extension/src/content.ts の step)、
 * 後半は tools/draft.ts が拡張の外で行う工程。これ以外の文字(エラーの文など)は書かない
 */
export const WATCH_STEPS = [
  "タイトル",
  "目次",
  "本文",
  "本文の画像",
  "埋め込み",
  "見出し画像",
  "有料エリア",
  "公開設定",
  "マガジン",
  "有料・価格",
  "拡張のビルド",
  "記事の読み込み",
  "エディタを開く",
  "下書き保存",
] as const;
export type WatchStep = (typeof WATCH_STEPS)[number];

export type WatchResultEntry = {
  /** 時刻(ISO 8601) */
  time: string;
  /** 記事のフォルダ名(パスの最後の部分) */
  article: string;
  /** 動き */
  mode: "save" | "hold";
  result: WatchResult;
  /** 止まった工程。分からなければ空 */
  steps: readonly string[];
};

function isStep(s: string): s is WatchStep {
  return (WATCH_STEPS as readonly string[]).includes(s);
}

/** 決まった一覧にある工程だけを、重ねずに残す */
export function pickSteps(steps: readonly unknown[]): WatchStep[] {
  const out: WatchStep[] = [];
  for (const s of steps) if (typeof s === "string" && isStep(s) && !out.includes(s)) out.push(s);
  return out;
}

/** 記録の 1 行(末尾に改行)。決まった項目だけを、決まった順に書く */
export function resultLine(e: WatchResultEntry): string {
  if (!(WATCH_RESULTS as readonly string[]).includes(e.result)) throw new Error(`結果が不正です: ${e.result}`);
  if (e.mode !== "save" && e.mode !== "hold") throw new Error(`動きが不正です: ${e.mode}`);
  const line = { time: e.time, article: e.article, mode: e.mode, result: e.result, steps: pickSteps(e.steps) };
  return JSON.stringify(line) + "\n";
}

/** 記録のファイルに 1 行足す。ファイルが決まっていなければ(環境変数が無ければ)何もしない */
export function appendResult(file: string | undefined, e: WatchResultEntry): boolean {
  if (!file) return false;
  const line = resultLine(e);
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, line);
  return true;
}

/**
 * 拡張のバナーの文から、失敗した工程(「本文 ✗ …」の行)の名前を取り出す。
 * ✗ のあとのエラーの文は使わない。一覧に無い名前は捨てる
 */
export function failedSteps(bannerText: string): WatchStep[] {
  const names = bannerText.split("\n").flatMap((line) => {
    const i = line.indexOf(" ✗");
    return i > 0 ? [line.slice(0, i).trim()] : [];
  });
  return pickSteps(names);
}

/**
 * tools/draft.ts → tools/watch.ts へ、止まった工程を渡す小さなファイル(下書き保存の印と同じ形)。
 * 中身は工程の名前を 1 行に 1 つ。ファイルが決まっていなければ何もしない
 */
export function writeStepFile(file: string | undefined, steps: readonly string[]): void {
  if (!file) return;
  const picked = pickSteps(steps);
  if (picked.length === 0) return;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, picked.join("\n") + "\n");
}

/** 渡された工程を読む。無い・読めないときは空。一覧に無い名前は捨てる */
export function readStepFile(file: string): WatchStep[] {
  if (!existsSync(file)) return [];
  try {
    return pickSteps(readFileSync(file, "utf8").split("\n").map((s) => s.trim()));
  } catch {
    return [];
  }
}
