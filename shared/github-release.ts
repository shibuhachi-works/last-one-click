// GitHub のリリースの URL から、記事の md と、md と一緒に使うファイル(画像・字幕)を読む(#401)。拡張と Playwright 版で共通の、通信しない判断だけを置く。
//
// 流れ: リリースの URL → API でリリース(上がっているファイルの一覧)を読む → md・画像・字幕だけを、API のファイルの問い合わせで読む
// → フォルダ・ZIP をドロップしたときと同じ振り分け(shared/bundle.ts)に渡す。動画などほかのファイルは読まない。
// ファイルは API から GitHub のファイルの置き場所(release-assets.githubusercontent.com)へ転送されて渡され、そこは CORS を開いていない。
// 転送をたどって読むには api.github.com と release-assets.githubusercontent.com の両方の権限が要るので、
// 入れるときには求めず、リリースの URL を読み込むときだけ求める(optional_host_permissions)。
import { API_HOST } from "./github-pr";
import { SUBTITLE_FILE } from "./sns-youtube-subtitles";

/** リリースのファイルの置き場所(API のファイルの問い合わせが、ここへ転送する) */
export const RELEASE_ASSET_HOST = "release-assets.githubusercontent.com";
/** リリースを読むときだけ求める権限 */
export const RELEASE_ORIGINS = [`https://${API_HOST}/*`, `https://${RELEASE_ASSET_HOST}/*`];

/** 読むファイルの数と大きさの上限(md・画像・字幕の合計。動画は読まない) */
export const MAX_RELEASE_FILES = 30;
export const MAX_RELEASE_FILE_BYTES = 20 * 1024 * 1024;

export type ReleaseRef = { repo: string; tag: string };

const NAME = /^[A-Za-z0-9_.-]+$/;
const MD = /\.(md|markdown)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/** `https://github.com/<owner>/<repo>/releases/tag/<タグ>` なら読む。リリースの URL でなければ null */
export function parseReleaseUrl(input: string): ReleaseRef | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "github.com") return null;
  const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/releases\/tag\/(.+?)\/?$/);
  if (!m) return null;
  const [, owner, repo, rawTag] = m;
  if (!NAME.test(owner!) || !NAME.test(repo!) || [owner, repo].some((p) => p === "." || p === "..")) return null;
  let tag: string;
  try {
    tag = decodeURIComponent(rawTag!);
  } catch {
    return null;
  }
  if (!tag.trim()) return null;
  return { repo: `${owner}/${repo}`, tag };
}

/** リリースの問い合わせ(上がっているファイルの一覧が付く) */
export function releaseApiUrl(ref: ReleaseRef): string {
  return `https://${API_HOST}/repos/${ref.repo}/releases/tags/${encodeURIComponent(ref.tag)}`;
}

/** リリースのファイル 1 つの問い合わせ(Accept: application/octet-stream で中身が返る) */
export function releaseAssetApiUrl(repo: string, id: number): string {
  return `https://${API_HOST}/repos/${repo}/releases/assets/${id}`;
}

/** 送り先が API のリリースの問い合わせか(トークンを付けてよいのはここだけ) */
export function isReleaseApiUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return u.protocol === "https:" && u.hostname === API_HOST && /^\/repos\/[^/]+\/[^/]+\/releases\/(tags\/[^/]+|assets\/\d+)$/.test(u.pathname);
}

/** API のリリースのファイルのうち、使う項目だけ */
export type ReleaseAsset = { id: number; name: string; size: number };

/** リリースの API の答えから、ファイルの一覧を取り出す(形の崩れたものは捨てる) */
export function readReleaseAssets(json: unknown): ReleaseAsset[] {
  const assets = (json as { assets?: unknown } | null)?.assets;
  if (!Array.isArray(assets)) return [];
  return assets.flatMap((a) => {
    const r = a as Record<string, unknown>;
    return typeof r?.id === "number" && typeof r.name === "string" && typeof r.size === "number" ? [{ id: r.id, name: r.name, size: r.size }] : [];
  });
}

/** 読むファイル(md・画像・字幕)と、読まないファイルの名前(動画・ZIP など、大きすぎるもの、数の上限を超えたもの) */
export function pickReleaseAssets(assets: ReleaseAsset[]): { read: ReleaseAsset[]; skipped: string[] } {
  const read: ReleaseAsset[] = [];
  const skipped: string[] = [];
  // md を先に数える(上限を超えても md は落とさない)
  const ordered = [...assets.filter((a) => MD.test(a.name)), ...assets.filter((a) => !MD.test(a.name))];
  for (const a of ordered) {
    const usable = MD.test(a.name) || IMAGE.test(a.name) || SUBTITLE_FILE.test(a.name);
    if (!usable || a.size > MAX_RELEASE_FILE_BYTES || read.length >= MAX_RELEASE_FILES) skipped.push(a.name);
    else read.push(a);
  }
  return { read, skipped };
}

/** ファイルの名前から、ブラウザのファイルの種類を決める(画像は見出し画像・本文の画像の振り分けに使う) */
export function releaseAssetType(name: string): string {
  const n = name.toLowerCase();
  if (/\.jpe?g$/.test(n)) return "image/jpeg";
  if (n.endsWith(".png")) return "image/png";
  if (n.endsWith(".gif")) return "image/gif";
  if (n.endsWith(".webp")) return "image/webp";
  if (MD.test(n)) return "text/markdown";
  return "application/octet-stream";
}
