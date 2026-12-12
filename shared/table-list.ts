// 表を箇条書きに書き換える(#227)。note のエディタは表に対応していないので、note に入れるときだけ、
// 表の 1 行を 1 つの箇条書きにして入れる。拡張(ブラウザ)と Node で共通。marked はここでは import しない。
//
// 形(見出しの行のある表):
//   | プラン | 料金 | 容量 |
//   |---|---|---|
//   | ベーシック | 無料 | 5GB |
// → - **ベーシック**: 料金: 無料 / 容量: 5GB
//
// - 1 列目を太字にし、残りの列を「見出し: 値」で ` / ` でつなぐ
// - 見出しが空の列は、値だけを出す(見出しの行が全部空なら「**1 列目**: 値 / 値」)
// - 値が空の列は出さない。1 列目が空なら太字を出さず、残りの列だけを出す。全部空の行は出さない
// - 列が 1 つだけの表は、見出しを太字の段落にし、その下に各行の値を箇条書きにする(見出しが空なら箇条書きだけ)
// - セルの中の太字・リンクなどは、ほかの本文と同じ変換(SAFE_RENDERER など)を通す
// - コードのかたまりの中の表の形の行は、marked が表として読まないので書き換わらない
import { t } from "./messages";

/** marked の表のトークンのうち、ここで使う所だけ */
type TableCell = { tokens: unknown[] };
type TableToken = { header: TableCell[]; rows: TableCell[][] };
type Parser = { parser: { parseInline(tokens: unknown[]): string } };

/** HTML からタグを除いて、セルが空かを見る(画像だけのセルは空としない) */
function isEmptyHtml(html: string): boolean {
  return !/<img\b/i.test(html) && html.replace(/<[^>]+>/g, "").replace(/&nbsp;|\s/g, "") === "";
}

/** 表の 1 行を、箇条書きの 1 つの中身(HTML)にする。出すものが無ければ null */
export function tableRowHtml(header: string[], cells: string[]): string | null {
  const [first = "", ...rest] = cells;
  const parts = rest
    .map((value, i) => ({ head: header[i + 1] ?? "", value }))
    .filter((c) => !isEmptyHtml(c.value))
    .map((c) => (isEmptyHtml(c.head) ? c.value : `${c.head}: ${c.value}`));
  // 1 列目がもう太字だけなら、太字を重ねない
  const lead = isEmptyHtml(first) ? "" : /^<strong>(?:(?!<\/strong>).)*<\/strong>$/s.test(first) ? first : `<strong>${first}</strong>`;
  if (!lead && parts.length === 0) return null;
  if (!lead) return parts.join(" / ");
  return parts.length ? `${lead}: ${parts.join(" / ")}` : lead;
}

/**
 * marked の renderer の table。表を箇条書き(<ul>)にする。`this.parser` を使うので、
 * marked.use({ renderer: { table: tableAsListRenderer } }) か new Marked({ renderer: { …, table } }) の形で渡す
 */
export function tableAsListRenderer(this: Parser, token: TableToken): string {
  const inline = (c: TableCell) => this.parser.parseInline(c.tokens).trim();
  const rows = token.rows.map((r) => r.map(inline));
  if (token.header.length <= 1) {
    const head = token.header[0] ? inline(token.header[0]) : "";
    const items = rows.map((r) => r[0] ?? "").filter((v) => !isEmptyHtml(v));
    const lead = isEmptyHtml(head) ? "" : `<p><strong>${head}</strong></p>\n`;
    return items.length ? `${lead}<ul>\n${items.map((v) => `<li>${v}</li>\n`).join("")}</ul>\n` : lead;
  }
  // 見出しは、行ごとに、値のある列のものだけを変換する。手元の画像は、変換するたびに目印と入れる画像を 1 つずつ作るので、
  // 1 度変換したものを行をまたいで使い回すと、同じ目印が何か所にも入り、画像は 1 か所にしか入らない
  const rowHeader = (r: string[]) => token.header.map((c, i) => (i > 0 && !isEmptyHtml(r[i] ?? "") ? inline(c) : ""));
  const items = rows.map((r) => tableRowHtml(rowHeader(r), r)).filter((v): v is string => v !== null);
  return items.length ? `<ul>\n${items.map((v) => `<li>${v}</li>\n`).join("")}</ul>\n` : "";
}

/** 書き換えたことの知らせ(② とバナーに出す 1 行) */
export function tableAsListNote(count: number): string {
  return t("msg_tables_listed", [count]);
}

/** marked の lexer のトークンから、表の数を数える(引用・箇条書きの中の表も数える) */
export function countTables(tokens: unknown[]): number {
  let n = 0;
  const walk = (ts: unknown[]) => {
    for (const t of ts as Array<{ type?: string; tokens?: unknown[]; items?: unknown[] }>) {
      if (t.type === "table") {
        n++;
        continue;
      }
      if (t.tokens) walk(t.tokens);
      if (t.items) walk(t.items);
    }
  };
  walk(tokens);
  return n;
}
