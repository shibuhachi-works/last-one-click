// 書き換え(#174)で、前の本文が残っていないかを見つける(#296)。
//
// 有料記事を書き換えたとき、「今の本文を消す」が通ったのに、新しい本文の下に前の本文が全部残った(2026-12 実機)。
// note のエディタが、消したあとに前の本文を描き直した見込み。消した直後の確かめ(本文が空か)だけでは見つけられないので、
// 書き換えを始める前の本文の文字を覚えておき、入れ終えたあとの本文に、その行がまだあるかで確かめる。
// DOM を使わない(Node のテストで確かめる)。
import { t as msg } from "./messages";

/** 行として比べるときの最低の長さ。短い行(「まとめ」など)は新しい本文にもありがちなので比べない */
export const LEFTOVER_MIN_LINE = 12;
/** 比べる前の本文の行の数の上限(長い記事でも重くしない) */
export const LEFTOVER_SAMPLE_LINES = 20;

/** 空白(改行・全角の空白を含む)を 1 つにまとめ、前後を落とす */
export function normalizeText(s: string): string {
  return s.replace(/[\s　]+/g, " ").trim();
}

/** 比べるときの形。空白をすべて落とす(note のエディタは、段落の中の改行や空白の入り方が md と変わることがある) */
function compact(s: string): string {
  return s.replace(/[\s\u3000]+/g, "");
}

/**
 * 前の本文(oldText)の行のうち、新しい本文(newText)には無いのに、入れ終えたあとの本文(current)に残っている行。
 * 新しい本文にも同じ行がある場合は、残っていても前の本文とは言えないので数えない。
 * 前の本文が空(新しく書く記事や、最初から空の本文)なら、何も返さない
 */
export function leftoverLines(oldText: string, newText: string, current: string): string[] {
  const fresh = compact(newText);
  const now = compact(current);
  const samples: string[] = [];
  for (const raw of oldText.split(/\n+/)) {
    const line = normalizeText(raw);
    if (compact(line).length < LEFTOVER_MIN_LINE || fresh.includes(compact(line)) || samples.includes(line)) continue;
    samples.push(line);
    if (samples.length >= LEFTOVER_SAMPLE_LINES) break;
  }
  return samples.filter((line) => now.includes(compact(line)));
}

/** バナーに出す 1 行(見つけた行の先頭だけを見せる) */
export function leftoverMessage(lines: readonly string[]): string {
  const head = lines[0].length > 30 ? `${lines[0].slice(0, 30)}…` : lines[0];
  return msg("page_leftover", [head, lines.length]);
}
