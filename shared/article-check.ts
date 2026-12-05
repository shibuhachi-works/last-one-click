// 記事の点検(#225)。md を読むだけで分かることを、下書きを作る前にポップアップの ② に短く出す。
// - 字数・読了時間の目安・見出しの数・本文の画像の数を数え、note に入らない書き方や、足りない画像を知らせる
// - 読むだけ。どこにも送らない(AI・サーバーは使わない)。今の変換の結果(note に入る中身)は変えない
// - 知らせるだけで、作成のボタンは止めない
//
// marked はここでは import しない(使う側の lexer を渡す。本文の変換と同じ marked・同じ拡張で読むため)。
import { MAX_BODY_IMAGES, isLocalImageSrc } from "./body-images.js";
import { stripHtmlComments } from "./markdown-safe.js";

/** marked の lexer が返すトークンのうち、点検で使う所だけ */
export type CheckToken = {
  type: string;
  depth?: number;
  text?: string;
  href?: string;
  task?: boolean;
  tokens?: CheckToken[];
  items?: CheckToken[];
  header?: Array<{ tokens?: CheckToken[] }>;
  rows?: Array<Array<{ tokens?: CheckToken[] }>>;
  /** 参照形式のリンクの定義([名前]: URL)の名前 */
  tag?: string;
};

export type ArticleCheck = {
  /** 本文のおおよその字数(空白・改行を除く。画像の説明・コードの印は数えない) */
  chars: number;
  /** 読了時間の目安(分。1 分あたり 500 字で数える。目安なので 1 分より短くは出さない) */
  minutes: number;
  /** 見出し(## と ###)の数 */
  headings: number;
  /** 本文の画像(![説明](…))の数 */
  images: number;
  /** 気をつけること(無ければ空) */
  problems: string[];
  /** 本文の表の数(引用・箇条書きの中も数える) */
  tables: number;
};

export type CheckOptions = {
  /**
   * 表を箇条書きに書き換えて入れるか(#227。「記事の設定」のスイッチ)。オンなら、表を「入らない書き方」に数えない。
   * 切ったとき(渡さないとき)は今までどおり数える
   */
  tablesAsList?: boolean;
};

/** 1 分あたりの字数(読了時間の目安に使う。日本語の文の、ゆっくりめの読む速さとして置いた値) */
export const CHARS_PER_MINUTE = 500;

/** 「ここから有料」の印(有料のラインに使う HTML コメント)。HTML の書き方として数えない */
const PAYWALL_LINE = /<!--\s*ここから有料\s*-->/g;

/**
 * 脚注の参照・定義([^1])。note に脚注は無い。定義([^1]: …)があると、marked は参照形式のリンクとして読み、
 * 定義が無いと文字のまま残る。どちらも数える
 */
const FOOTNOTE = /\[\^[^\]\s]+\]/g;

function children(t: CheckToken): CheckToken[] {
  const out: CheckToken[] = [...(t.tokens ?? []), ...(t.items ?? [])];
  for (const cell of t.header ?? []) out.push(...(cell.tokens ?? []));
  for (const row of t.rows ?? []) for (const cell of row) out.push(...(cell.tokens ?? []));
  return out;
}

/**
 * md の本文(front matter を外したもの)を点検する。
 * - lex: 本文の変換と同じ marked の lexer(gfm)
 * - opts.tablesAsList: 表を箇条書きに書き換えて入れるとき(#227)。表を気をつけることに数えない
 * - hasImage: 手元の画像(ファイル名・相対パスで書いたもの)が、受け取った画像の中にあるか。分からないとき(GitHub から読んだ記事など)は渡さない
 */
export function checkArticle(body: string, lex: (src: string) => CheckToken[], hasImage?: (src: string) => boolean, opts: CheckOptions = {}): ArticleCheck {
  let text = "";
  let headings = 0;
  let h2Seen = false;
  let h3BeforeH2 = false;
  let images = 0;
  const localImages: string[] = [];
  let tables = 0;
  let italics = 0;
  let html = 0;
  let footnotes = 0;
  let tasks = 0;

  const walk = (tokens: CheckToken[]) => {
    for (const t of tokens) {
      switch (t.type) {
        case "heading":
          if (t.depth === 2) {
            headings++;
            h2Seen = true;
          } else if (t.depth === 3) {
            headings++;
            if (!h2Seen) h3BeforeH2 = true;
          }
          break;
        case "table":
          tables++;
          break;
        case "em":
          italics++;
          break;
        case "image":
          images++;
          if (t.href && isLocalImageSrc(t.href)) localImages.push(t.href);
          continue; // 画像の説明(alt)は字数に数えない
        case "html": {
          const rest = stripHtmlComments(t.text ?? "").replace(PAYWALL_LINE, "");
          if (rest.trim() !== "") html++;
          continue;
        }
        case "list_item":
          if (t.task) tasks++;
          break;
        case "link":
          // 定義のある脚注の参照([^1])は、文字が ^ で始まる参照形式のリンクになる
          if ((t.text ?? "").startsWith("^")) {
            footnotes++;
            continue;
          }
          break;
        case "def":
          if ((t.tag ?? "").startsWith("^")) footnotes++;
          continue;
      }
      const kids = children(t);
      if (kids.length) {
        walk(kids);
      } else if (t.type === "text" || t.type === "codespan" || t.type === "code" || t.type === "escape") {
        const s = t.text ?? "";
        text += s;
        if (t.type === "text" || t.type === "escape") footnotes += (s.match(FOOTNOTE) ?? []).length;
      }
    }
  };
  walk(lex(body));

  const chars = [...text.replace(/\s+/g, "")].length;
  const minutes = Math.max(1, Math.ceil(chars / CHARS_PER_MINUTE));
  const problems: string[] = [];
  if (headings === 0) problems.push("見出し(## と ###)が 1 つもありません");
  if (h3BeforeH2) problems.push("最初の大見出し(##)より前に、小見出し(###)があります");
  if (localImages.length > MAX_BODY_IMAGES) {
    problems.push(`手元の画像が ${localImages.length} 枚あります。本文に入るのは ${MAX_BODY_IMAGES} 枚までです`);
  }
  if (hasImage) {
    const missing = [...new Set(localImages)].filter((src) => !hasImage(src));
    if (missing.length) problems.push(`md に書いたのに受け取っていない画像が ${missing.length} 枚あります: ${missing.join("、")}`);
  }
  if (tables && !opts.tablesAsList) problems.push(`表が ${tables} 個あります(note に入りません。箇条書きにしてください)`);
  if (italics) problems.push(`斜体(*文字*)が ${italics} か所あります(note に斜体が無いため、文字だけ残ります)`);
  if (html) problems.push(`HTML の書き方が ${html} か所あります(文字のまま出ます)`);
  if (footnotes) problems.push(`脚注([^1])が ${footnotes} か所あります(文字のまま残ります)`);
  if (tasks) problems.push(`チェックボックス(- [ ])が ${tasks} 個あります(文字のまま残ります)`);
  return { chars, minutes, headings, images, problems, tables };
}

/** ② の下に出す 1 行。問題が無ければ ✓、あれば ⚠ と件数 */
export function checkLine(c: ArticleCheck): string {
  const counts = `${c.chars.toLocaleString("en-US")} 字・約 ${c.minutes} 分・見出し ${c.headings}・画像 ${c.images}`;
  return c.problems.length ? `⚠ 点検: 気をつけること ${c.problems.length} 件(${counts})` : `✓ 点検: ${counts}`;
}
