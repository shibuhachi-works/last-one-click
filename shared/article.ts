// 記事の読み込みのうち、ブラウザにも Node にも依存しない部分。拡張と Playwright 版で共通。
//   - GitHub の URL → 記事 md の raw URL と、同ディレクトリの raw ベース URL
//   - front matter(先頭の --- ブロック)の読み取り
//   - タイトルの決定・本文の "# タイトル" の除去・ハッシュタグの正規化・有料記事の価格(price)の読み取り
// Markdown → HTML と YAML の変換関数は呼び出し側が渡す(marked / yaml は各パッケージのものを使う。
// shared/ は 2 つのパッケージが別々に install するので、ここから node_modules を import しない)。
// 取得(fetch / トークン)とサムネイルの持ち方(Buffer / base64)は各パッケージに残す。
import { normalizeNoteAccount } from "./note-account.js";
import { readYoutubeSubtitles, type YoutubeSubtitles } from "./sns-youtube-subtitles.js";
import { SNS_FRONT_MATTER_KEYS, type SnsFrontMatterKey } from "./sns.js";
import { readYoutubeQuizzes, type YoutubeQuizzes } from "./sns-youtube-quiz.js";
import { mergeYoutubeTranslations, readYoutubeTranslations, readYoutubeTranslationsFromCodes, type YoutubeTranslations } from "./sns-youtube-translations.js";
import { findFolderMarkdown, type GetContents } from "./github-folder.js";
import { PAYWALL_MARKER, findMarkerLines, makePaywallToken, markerLinesInCode, replacePaywallMarker, takePaywallAnchor } from "./paywall.js";
import { t as msg } from "./messages";

export type FrontMatter = {
  title?: string;
  hashtags?: string[];
  magazine?: string;
  thumbnail?: string;
  /** 有料記事の価格(円)。正の整数だけ。書かなければ無料のまま(公開設定の記事タイプに触らない) */
  price?: number;
  /**
   * price が正しくないときの直し方(parsePrice のエラーの文)。parseFrontMatter はここで止めず、ほかの項目は読む。
   * ポップアップで欄を直せば送れるようにするため。欄を使わない組み立て(renderArticle の final でない呼び出し)ではエラーにする
   */
  priceError?: string;
  /** price が正しくないときの、書かれていた値(ポップアップの欄にそのまま出して直してもらう) */
  priceRaw?: string;
  /** 入れる先(target)。書かなければ note。note 以外の値は、note には入れない(checkTarget) */
  target?: string;
  /**
   * 記事を作る note のアカウントの ID(front matter の note_account。note.com/<ID> の部分)。先頭の @ は外す。
   * あれば、拡張が工程を始める前にログイン中のアカウントと比べ、違えば止める(#102)。無ければ比べない
   */
  noteAccount?: string;
  /**
   * 書き換える記事の URL(front matter の note_url。#174)。開いている記事の編集画面と違えば、書き換えない。
   * 新しい下書きを作るときは使わない
   */
  noteUrl?: string;
  /** 要約(front matter の summary)。note には入れない。追加の対応先の編集画面の「要約」の欄に入れる */
  summary?: string;
  /** カテゴリ(front matter の category)。note には入れない。追加の対応先の編集画面で使う */
  category?: string;
  /** 外部公開の範囲(front matter の「外部公開」。全文公開 → public、冒頭のみ公開 → limited)。note には入れない */
  publishScope?: PublishScope;
  /** 読了目安時間を出すか(front matter の「読了目安時間」。表示する/表示しない・true/false)。note には入れない */
  readingTime?: boolean;
  /**
   * ショート動画を投稿するときの、サービスごとの文(front matter の x・threads・youtube_title・youtube・instagram・tiktok。#258)。
   * note には入れない。開いている投稿画面の欄に入れる
   */
  sns?: Partial<Record<SnsFrontMatterKey, string>>;
  /**
   * YouTube の、ほかの言語のタイトルと説明(front matter の youtube_translations。言語の名前 → { title, description })。
   * youtube_title_en・youtube_en のような言語コードの形でも書ける(readYoutubeTranslationsFromCodes)。
   * YouTube Studio の「字幕」で開いた「タイトルと説明」のダイアログに入れる(shared/sns-youtube-translations.ts)
   */
  youtubeTranslations?: YoutubeTranslations;
  /**
   * YouTube の字幕ファイル(front matter の youtube_subtitles_<言語コード>・youtube_subtitles。言語の名前 → ファイルの場所)。
   * YouTube Studio で開いた言語の字幕の画面に、そのファイルをアップロードさせる(shared/sns-youtube-subtitles.ts)
   */
  youtubeSubtitles?: YoutubeSubtitles;
  /**
   * YouTube のクイズ(front matter の youtube_quizzes。時刻・問題・回答・正解の番号・説明。#398)。
   * YouTube Studio の動画エディタの「クイズ」の画面に入れる(shared/sns-youtube-quiz.ts)
   */
  youtubeQuizzes?: YoutubeQuizzes;
};

/** 追加の対応先の「外部公開の範囲」。public は全文公開、limited は冒頭のみ公開 */
export type PublishScope = "public" | "limited";

/** front matter の「外部公開」の値 → PublishScope。分からない値は undefined(触らない) */
export function parsePublishScope(v: unknown): PublishScope | undefined {
  const t = scalarToString(v)?.replace(/[\s　]+/g, "");
  if (!t) return undefined;
  if (t === "全文公開" || t === "全文") return "public";
  if (t === "冒頭のみ公開" || t === "冒頭のみ" || t === "冒頭") return "limited";
  return undefined;
}

/** front matter の「読了目安時間」の値 → 出すか。分からない値は undefined(触らない) */
export function parseReadingTime(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  const t = scalarToString(v)?.replace(/[\s　]+/g, "").toLowerCase();
  if (!t) return undefined;
  if (["表示する", "表示", "出す", "true", "yes", "on"].includes(t)) return true;
  if (["表示しない", "非表示", "出さない", "false", "no", "off"].includes(t)) return false;
  return undefined;
}

/** YAML の文字列 → 値。各パッケージの `yaml` の parse を渡す */
export type YamlParse = (src: string) => unknown;

/**
 * GitHub のディレクトリ URL / ファイル URL / raw URL を、
 * 「記事 md の raw URL」と「同ディレクトリの raw ベース URL」に正規化する。
 *
 * 受け付ける形:
 *   https://github.com/owner/repo/tree/main/posts/2026-10-28-xxx
 *   https://github.com/owner/repo/blob/main/posts/2026-10-28-xxx/article.md
 *   https://raw.githubusercontent.com/owner/repo/main/posts/2026-10-28-xxx/article.md
 * フォルダの URL では article.md を返す(post.md も探すときは articleMdCandidates)
 */
export function resolveArticleUrl(input: string): { mdUrl: string; baseUrl: string } {
  const u = new URL(input);
  let path: string;

  if (u.hostname === "raw.githubusercontent.com") {
    path = u.pathname; // /owner/repo/branch/path...
  } else if (u.hostname === "github.com") {
    // /owner/repo/(tree|blob)/branch/path...
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:tree|blob)\/(.+)$/);
    if (!m) throw new Error(msg("msg_gh_url_bad", [input]));
    path = `/${m[1]}/${m[2]}/${m[3]}`;
  } else {
    throw new Error(msg("msg_url_unsupported", [input]));
  }

  const raw = `https://raw.githubusercontent.com${path.replace(/\/$/, "")}`;
  // 拡張子の大文字・小文字は問わない(PR で選ぶ Note.MD なども、フォルダと取り違えない)
  if (/\.md$/i.test(raw)) {
    return { mdUrl: raw, baseUrl: raw.slice(0, raw.lastIndexOf("/")) };
  }
  return { mdUrl: `${raw}/article.md`, baseUrl: raw };
}

/** フォルダの URL で探す記事のファイルの名前。先に書いたほうを先に探す(PR の URL で選ぶ名前と同じ) */
export const FOLDER_ARTICLE_NAMES = ["article.md", "post.md"] as const;

/**
 * 読む md の候補(先頭から順に試す)。ファイルの URL ならそのファイルだけ。
 * フォルダの URL なら article.md、無ければ post.md
 */
export function articleMdCandidates(input: string): { mdUrls: string[]; baseUrl: string } {
  const { mdUrl, baseUrl } = resolveArticleUrl(input);
  // resolveArticleUrl と同じ見分け方(末尾の / を除いて .md で終わればファイル)
  if (/\.md$/i.test(new URL(input).pathname.replace(/\/$/, ""))) return { mdUrls: [mdUrl], baseUrl };
  return { mdUrls: FOLDER_ARTICLE_NAMES.map((name) => `${baseUrl}/${name}`), baseUrl };
}

/**
 * 候補を順に読み、最初に見つかった md を返す。見つからない(404)ときだけ次を試し、ほかの失敗はそのまま投げる。
 * get は、読めなければ「取得失敗 <状態の番号>…」で始まるエラーを投げる(拡張と Playwright 版の fetch)
 */
export async function fetchFirstMarkdown(mdUrls: readonly string[], get: (url: string) => Promise<{ text(): Promise<string> }>): Promise<string> {
  for (let i = 0; i < mdUrls.length; i++) {
    try {
      return await (await get(mdUrls[i])).text();
    } catch (e) {
      const notFound = /^取得失敗 404\b/.test(String((e as Error)?.message ?? ""));
      if (!notFound || i === mdUrls.length - 1) {
        if (notFound && mdUrls.length > 1) {
          const names = mdUrls.map((u) => u.slice(u.lastIndexOf("/") + 1)).join("・");
          throw new NoFolderArticleError(msg("msg_folder_no_article", [names, mdUrls[0].slice(0, mdUrls[0].lastIndexOf("/"))]));
        }
        throw e;
      }
    }
  }
  throw new Error(msg("msg_no_md_to_read"));
}

/** フォルダの一覧まで 404 だったときの文(ファイルが無いのか、トークンが読めないのかは見分けられない) */
export const folderMissingMessage = () => msg("msg_folder_missing");

/** フォルダの URL で、article.md・post.md のどちらも無かった */
export class NoFolderArticleError extends Error {}

/**
 * GitHub の URL から記事の md を読む。フォルダの URL で article.md・post.md が無ければ、
 * フォルダの中の .md(1 つだけ、または「フォルダの名前.md」)を読む。それも無ければ、もとの「ありません」のエラー
 */
export async function fetchArticleMarkdown(
  input: string,
  get: (url: string) => Promise<{ text(): Promise<string> }>,
  getContents: GetContents,
): Promise<{ markdown: string; baseUrl: string }> {
  const { mdUrls, baseUrl } = articleMdCandidates(input);
  try {
    return { markdown: await fetchFirstMarkdown(mdUrls, get), baseUrl };
  } catch (e) {
    if (!(e instanceof NoFolderArticleError)) throw e;
    // 一覧が読めない(通信の失敗・回数の上限など)ときも、もとの「ありません(404)」の文を残し、わけを後ろに足す
    const listed: GetContents = (url) =>
      getContents(url).catch((err: unknown) => {
        throw new NoFolderArticleError(msg("msg_folder_list_failed", [(e as Error).message, (err as Error)?.message ?? String(err)]));
      });
    const mdUrl = await findFolderMarkdown(baseUrl, listed);
    // フォルダの一覧も 404 なら、トークンがそのリポジトリを読めないこともある(GitHub は非公開のリポジトリを 404 で返す)
    if (mdUrl === "missing") throw new NoFolderArticleError(`${folderMissingMessage()} ${baseUrl}`);
    if (!mdUrl) throw e;
    return { markdown: await (await get(mdUrl)).text(), baseUrl };
  }
}

/**
 * front matter(先頭の "---" で囲まれたブロック)を YAML として読む。
 * 使うキーは title / hashtags / magazine / thumbnail / price / target / note_account / note_url / summary / category / 外部公開 / 読了目安時間 だけで、他は無視する。
 * - 値は文字列に揃える(数値などもそのまま文字列に)。null や空は「無し」
 * - hashtags は配列でも "a, b" / "#a #b" の文字列でもよい。`#` は外す
 * - `hashtags: #AI #個人開発`(引用符なし)は YAML ではコメントになるが、README で許している書き方なので
 *   先に引用符で囲んでから読む
 * - price は正の整数(`300` / `"300"`)だけ。ほかの値は止めずに priceError / priceRaw に残す(ほかの項目は読む)
 * front matter が無ければ data は空で、content は入力のまま。YAML として読めなければエラー。
 */
export function parseFrontMatter(md: string, parseYaml: YamlParse): { data: FrontMatter; content: string } {
  // 空の front matter("---" の直後に "---")も直後の区切り行で閉じる(?? で「ブロックなし」を先に試す)
  const m = md.match(/^---\r?\n(?:([\s\S]*?)\r?\n)??---\r?\n?/);
  if (!m) return { data: {}, content: md };

  const block = (m[1] ?? "").replace(/^(hashtags:\s*)(#\S.*)$/m, (_, k: string, v: string) => `${k}${JSON.stringify(v)}`);
  let raw: unknown;
  try {
    raw = parseYaml(block);
  } catch (e) {
    throw new Error(msg("msg_fm_yaml", [(e as Error).message.split("\n")[0]]));
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { data: {}, content: md.slice(m[0].length) };

  const obj = raw as Record<string, unknown>;
  const data: FrontMatter = {};
  for (const key of ["title", "magazine", "thumbnail", "target", "summary", "category"] as const) {
    const v = scalarToString(obj[key]);
    if (v !== undefined) data[key] = v;
  }
  const h = obj.hashtags;
  if (Array.isArray(h)) {
    data.hashtags = h.map(scalarToString).filter((s): s is string => s !== undefined).map((s) => s.replace(/^#/, "")).filter(Boolean);
  } else {
    const s = scalarToString(h);
    if (s !== undefined) data.hashtags = splitList(s);
  }
  const publishScope = parsePublishScope(obj["外部公開"]);
  if (publishScope) data.publishScope = publishScope;
  const readingTime = parseReadingTime(obj["読了目安時間"]);
  if (readingTime !== undefined) data.readingTime = readingTime;
  const noteAccount = normalizeNoteAccount(scalarToString(obj.note_account));
  if (noteAccount) data.noteAccount = noteAccount;
  for (const key of SNS_FRONT_MATTER_KEYS) {
    // タグは [a, b] の配列でも書ける(「,」でつないで渡し、shared/sns.ts の splitTags で分ける)。
    // 再生リストの名前は「,」「、」を含むことがあるので、配列は JSON の形で渡し、splitNames で要素のまま分ける
    const raw = obj[key];
    const items = Array.isArray(raw) ? raw.map((x) => scalarToString(x)?.trim() ?? "").filter(Boolean) : undefined;
    const v = (items ? (key === "youtube_playlists" ? JSON.stringify(items) : items.join(", ")) : scalarToString(raw))?.trim();
    if (v) (data.sns ??= {})[key] = v;
  }
  // youtube_translations のほか、youtube_title_en・youtube_en のような言語コードの形でも書ける(同じ言語は youtube_translations が先)
  const youtubeTranslations = mergeYoutubeTranslations(readYoutubeTranslations(obj.youtube_translations), readYoutubeTranslationsFromCodes(obj));
  if (youtubeTranslations) data.youtubeTranslations = youtubeTranslations;
  const youtubeSubtitles = readYoutubeSubtitles(obj);
  if (youtubeSubtitles) data.youtubeSubtitles = youtubeSubtitles;
  const youtubeQuizzes = readYoutubeQuizzes(obj.youtube_quizzes);
  if (youtubeQuizzes) data.youtubeQuizzes = youtubeQuizzes;
  const noteUrl = scalarToString(obj.note_url)?.trim();
  if (noteUrl) data.noteUrl = noteUrl;
  try {
    const price = parsePrice(obj.price);
    if (price !== undefined) data.price = price;
  } catch (e) {
    data.priceError = (e as Error).message;
    data.priceRaw = scalarToString(obj.price) ?? JSON.stringify(obj.price);
  }
  return { data, content: md.slice(m[0].length) };
}

/**
 * 有料記事の価格を読む。正の整数(`300`)と、数字だけの文字列(`"300"`・ポップアップの欄の値)を受け付ける。
 * null / undefined / 空文字は「無し」(無料のまま)。0・負・小数・数字以外はエラーにして、直し方を出す。
 * 上限・下限は拡張では決めない(note の画面のエラーに任せる)
 */
export function parsePrice(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string" && v.trim() === "") return undefined;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error(msg("msg_price_bad", [JSON.stringify(v)]));
  }
  return n;
}

/** 文字列・数値・真偽値は文字列に。null / undefined / 空文字 / オブジェクトは「無し」 */
function scalarToString(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v);
  return undefined;
}

/** "[a, b]" / "a, b" / "a b" / "#a #b" をすべて配列にする(ポップアップの欄にも使う) */
export function splitList(v: string): string[] {
  return v
    .trim()
    .replace(/^\[|\]$/g, "")
    .split(/[,\s、]+/)
    .map((t) => t.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1").trim().replace(/^#/, ""))
    .filter(Boolean);
}

export type RenderedArticle = {
  title: string;
  hashtags: string[];
  magazine?: string;
  /** note に貼り付ける HTML */
  html: string;
  /** front matter の thumbnail(相対パスのまま。解決と取得は呼び出し側) */
  thumbnail?: string;
  /** 有料記事の価格(円)。無ければ無料のまま */
  price?: number;
  /**
   * 本文に「ここから有料」の印(`<!-- ここから有料 -->`)があったときの、印の直前のブロックの文字。
   * 有料エリア設定の画面で、この文字のブロックのすぐ下にラインを引く。印が無ければ無い
   */
  paywallAnchor?: string;
  /** front matter の target(入れる先)。書かなければ無い(= note) */
  target?: string;
  /** front matter の note_account(記事を作る note のアカウントの ID)。無ければ比べない(#102) */
  noteAccount?: string;
  /** front matter の note_url(書き換える記事の URL)。#174 */
  noteUrl?: string;
  /** front matter の summary(要約)。note には入れない */
  summary?: string;
  /** front matter の category(カテゴリ)。note には入れない */
  category?: string;
  /** front matter の「外部公開」。note には入れない */
  publishScope?: PublishScope;
  /** front matter の「読了目安時間」。note には入れない */
  readingTime?: boolean;
};

/** 下書きを入れる先。note の新しいタブか、今開いている追加の対応先の編集画面か */
export type Destination = "note" | "extra-site";

/**
 * front matter の target が、入れる先と合うか確かめる。合わなければ、直し方を書いたエラーにする(タブを開く前に止める)。
 * - target を書かない・target: note … note に入れる記事(今までどおり)
 * - それ以外の値 … note 以外に入れる記事。note の下書きは作らない。値の決め方は書く人に任せる(拡張は note かどうかだけを見る)
 */
/**
 * md の front matter の target が、入れる先と合わなければ、その直し方の文を返す(合えば null)。
 * ポップアップが、記事を読み込んだ時点で知らせてボタンを止めるのに使う。front matter が読めないときは null
 * (読めないことは、組み立てるときに案内する)
 */
export function targetProblem(md: string, destination: Destination, parseYaml: YamlParse): string | null {
  let target: string | undefined;
  try {
    target = parseFrontMatter(md, parseYaml).data.target;
  } catch {
    return null;
  }
  try {
    checkTarget(target, destination);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function checkTarget(target: string | undefined, destination: Destination): void {
  const t = target?.trim();
  const forNote = !t || t.toLowerCase() === "note";
  if (destination === "note" && !forNote) {
    throw new Error(msg("msg_target_not_note", [t ?? ""]));
  }
  if (destination === "extra-site" && t?.toLowerCase() === "note") {
    throw new Error(msg("msg_target_is_note"));
  }
}

export type ArticleOverride = {
  title?: string;
  hashtags?: string;
  magazine?: string;
  /** 価格の欄の値(数字だけの文字列)。final なら空は「無料のまま」、そうでなければ空は front matter を使う */
  price?: string;
  /**
   * true なら、title / hashtags / magazine / price は「最終的に送る値」として扱う(拡張のポップアップ: md から読み取った値を
   * 欄に出し、ユーザーがそこで直す)。空にしたら front matter に戻らず「なし」。本文先頭の # 見出しは、
   * front matter に title が無く、欄のタイトルがその見出しのままなら落とす(見出しをタイトルに使った扱い)。
   * false / 省略なら従来どおり「空は front matter を使う」上書き(Playwright 版の引数)
   */
  final?: boolean;
  /**
   * true なら、有料の区切り(「ここから有料」の印)を使わない。印の行は今までどおり本文から取り除くが、
   * 価格が無くても止めず、paywallAnchor も返さない。有料の設定が無い入れる先(追加の対応先)で使う
   */
  ignorePaywall?: boolean;
};

/** 各パッケージから渡す変換関数 */
export type Converters = {
  /** Markdown 本文 → HTML(SAFE_RENDERER 適用済みの marked) */
  markdown: (body: string) => string | Promise<string>;
  /** YAML → 値(yaml の parse) */
  yaml: YamlParse;
  /**
   * 「ここから有料」の印がコードの中かを確かめるための変換(shared/paywall.ts の markerLinesInCode)。
   * markdown と同じ読み方で、副作用の無いもの(本文の画像を集めるなど、呼ぶたびに何かを足す変換は渡さない)。
   * 省略すると markdown を使う(markdown に副作用が無いときだけ省略してよい)
   */
  probe?: (body: string) => string | Promise<string>;
};

/**
 * Markdown から、タイトル・ハッシュタグ・マガジン・価格・本文 HTML を決める。
 * - title: override → front matter → 本文の最初の "# 見出し" の順。どれも無ければエラー
 * - 本文側の "# タイトル" は note のタイトル欄と二重になるので、それをタイトルに使ったときは落とす
 * - 本文の「ここから有料」の印(shared/paywall.ts)は本文から取り除き、直前のブロックの文字を paywallAnchor に入れる。
 *   印が 2 つ以上・本文の最初にある・price が無いときはエラー
 */
export async function renderArticle(markdown: string, convert: Converters, override: ArticleOverride = {}): Promise<RenderedArticle> {
  const { data: fm, content } = parseFrontMatter(markdown, convert.yaml);

  const h1 = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const overrideTitle = override.title?.trim();
  const title = override.final ? overrideTitle : overrideTitle || fm.title || h1;
  if (!title) throw new Error(msg("msg_no_title"));

  // 本文の # 見出しをタイトルに使ったとき(final: 欄のタイトルがその見出しのままのとき)は、本文から落とす
  const usedH1 = Boolean(h1) && !fm.title && (override.final ? title === h1 : !overrideTitle);
  const body = usedH1 ? content.replace(/^#\s+.+\n?/m, "") : content;
  // 「ここから有料」の印の行は、目印の段落に置き換えてから HTML にし、HTML から目印を取り除く(印を本文に文字で残さない)
  // コードの中に書いた印は、本文の変換で確かめて除く(印の候補がある記事だけ、もう一度変換する)
  const token = makePaywallToken(markdown);
  const inCode = await markerLinesInCode(body, findMarkerLines(body), token, convert.probe ?? convert.markdown);
  const marked = replacePaywallMarker(body, token, inCode);
  let html = await convert.markdown(marked.content);
  let paywallAnchor: string | undefined;
  if (marked.found) ({ html, anchor: paywallAnchor } = takePaywallAnchor(html, token));

  const hashtags = override.final
    ? splitList(override.hashtags ?? "")
    : override.hashtags?.trim()
      ? splitList(override.hashtags)
      : (fm.hashtags ?? []);
  const magazine = override.final ? override.magazine?.trim() || undefined : override.magazine?.trim() || fm.magazine;
  // final(ポップアップ)は欄の値だけを見る。front matter の price が正しくなくても、欄で直せば送れる
  let price: number | undefined;
  if (override.final) price = parsePrice(override.price);
  else if (override.price?.trim()) price = parsePrice(override.price);
  else if (fm.priceError) throw new Error(fm.priceError);
  else price = fm.price;
  if (override.ignorePaywall) paywallAnchor = undefined;
  if (paywallAnchor !== undefined && price === undefined) {
    throw new Error(msg("msg_paywall_no_price", [PAYWALL_MARKER]));
  }

  return {
    title,
    hashtags,
    magazine,
    html,
    thumbnail: fm.thumbnail,
    ...(fm.target !== undefined ? { target: fm.target } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(paywallAnchor !== undefined ? { paywallAnchor } : {}),
    ...(fm.noteAccount ? { noteAccount: fm.noteAccount } : {}),
    ...(fm.noteUrl ? { noteUrl: fm.noteUrl } : {}),
    ...(fm.summary !== undefined ? { summary: fm.summary } : {}),
    ...(fm.category !== undefined ? { category: fm.category } : {}),
    ...(fm.publishScope ? { publishScope: fm.publishScope } : {}),
    ...(fm.readingTime !== undefined ? { readingTime: fm.readingTime } : {}),
  };
}
