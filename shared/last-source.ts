// 前に読み込んだ md とファイルを、次にポップアップを開いたときに戻すための形と判定(#356)。画面・chrome.* には触らない。
// 置き場は chrome.storage.session(ブラウザを閉じると消え、ディスクに残らない)。戻すのは extension/src/lib/popup/last-source.ts

/** 読み込んでから、この時間を過ぎたら戻さずに消す(別の動画の md と取り違えないため) */
export const LAST_SOURCE_TTL_MS = 3 * 60 * 60 * 1000;

/** md と一緒に戻すファイル 1 つ。同じファイルを見出し画像・SNS の画像・本文の画像に兼ねていても、1 つだけ置く */
export type LastSourceFile = {
  name: string;
  /** 元の File の type のまま(字幕ファイルなど、分からないものは空) */
  mimeType: string;
  base64: string;
  /** md に書いた場所(youtube_thumbnail など)。見出し画像だけに使うなら空 */
  paths: string[];
  /** 見出し画像に使うか */
  thumbnail?: boolean;
  /**
   * note の本文の画像も兼ねるとき、本文に書いた参照先(記事のフォルダ・ZIP で、相対パスから見つけたもの)。
   * ばらばらに受け取って名前で当てる画像は空。本文に使わないなら無し
   */
  body?: string[];
};

export type LastSource = {
  markdown: string;
  /** 受け取った md のファイル名(GitHub から読んだときは空) */
  mdName: string;
  /** GitHub から読んだときの、md のあるフォルダの場所。画像は置かず、ここからそのつど取る */
  baseUrl?: string;
  files: LastSourceFile[];
  /** 置いていないファイルの名前(大きすぎた画像・字幕と、note の本文だけに使う画像)。戻したときに、入れ直すよう知らせる */
  notCarried: string[];
  /** 置いた時刻(Date.now()) */
  at: number;
};

/** ファイルを一緒に置ける大きさか。合わせて上限を超えたら、md だけを置く */
export function filesFit(sizes: readonly number[], maxBytes: number): boolean {
  return sizes.reduce((sum, n) => sum + n, 0) <= maxBytes;
}

/** 画面に出す名前。GitHub から読んだ md は、記事のフォルダの名前(…/posts/a → a) */
export function lastSourceName(s: Pick<LastSource, "mdName" | "baseUrl">): string {
  if (s.mdName) return s.mdName;
  const path = (s.baseUrl ?? "").split(/[?#]/)[0]!.split("/").at(-1)!;
  try {
    return decodeURIComponent(path) || "md";
  } catch {
    return path; // %xx が壊れていれば書いたまま
  }
}

const isString = (v: unknown): v is string => typeof v === "string";
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);

function isFile(v: unknown): v is LastSourceFile {
  const f = v as Partial<LastSourceFile> | null;
  return !!f && isString(f.name) && isString(f.mimeType) && isString(f.base64) && isStrings(f.paths) && (f.body === undefined || isStrings(f.body));
}

/** 置いてあったものを読む。期限を過ぎた・形が違う・md が空なら null(呼んだ側で消す) */
export function readLastSource(raw: unknown, now: number): LastSource | null {
  const s = raw as Partial<LastSource> | null | undefined;
  if (!s || !isString(s.markdown) || !s.markdown.trim() || !isString(s.mdName) || typeof s.at !== "number") return null;
  if (s.baseUrl !== undefined && !isString(s.baseUrl)) return null;
  if (!Array.isArray(s.files) || !s.files.every(isFile) || !Array.isArray(s.notCarried) || !s.notCarried.every(isString)) return null;
  // 時計を戻したときなど、先の時刻のものも戻さない(期限が決められないため)
  if (now < s.at || now - s.at >= LAST_SOURCE_TTL_MS) return null;
  return s as LastSource;
}

/** 最後に読み込んだ GitHub の URL(chrome.storage.session に置く。次に開いたポップアップの欄に入れておき、貼り直さなくてよいように) */
export type LastGitHub = {
  url: string;
  /** リリースに md が 2 つ以上あって、どれを読むか選んだときの、その md の名前。同じ URL をもう一度読むときは聞かずに使う */
  mdPath?: string;
};

/**
 * 覚えてよい URL か。よければ前後の空白を除いて返す。
 * private の raw の URL に付く ?token= などを残さないよう、? か ユーザー名・パスワードの付いた URL は覚えない
 */
export function rememberableGitHubUrl(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !["github.com", "raw.githubusercontent.com"].includes(u.hostname)) return null;
  if (u.search || u.username || u.password) return null;
  return input.trim();
}

/** 覚えた URL を読む。形が違えば null */
export function readLastGitHub(raw: unknown): LastGitHub | null {
  const s = raw as Partial<LastGitHub> | null | undefined;
  if (!s || !isString(s.url)) return null;
  const url = rememberableGitHubUrl(s.url);
  if (!url) return null;
  return { url, ...(isString(s.mdPath) && s.mdPath ? { mdPath: s.mdPath } : {}) };
}
