// GitHub のフォルダの URL で article.md・post.md が無いとき、フォルダの中の .md を探す。
// 一覧は api.github.com の contents(フォルダの中身)で読む。読むのは md のファイルだけで、本文は今までどおり raw から取る
import { API_HOST, isOtherMarkdown } from "./github-pr.js";

/** 枝の名前に / が入るときに試す、分け方の数の上限 */
export const MAX_REF_SPLITS = 4;

/**
 * フォルダの raw の URL(https://raw.githubusercontent.com/<owner>/<repo>/<枝>/<パス>)を、
 * contents の URL の候補にする。枝の名前に / が入ることがあるので、枝とパスの分け方を短い順に並べる
 */
export function folderContentsApiUrls(baseUrl: string): string[] {
  const u = new URL(baseUrl);
  if (u.hostname !== "raw.githubusercontent.com") return [];
  const [owner, repo, ...rest] = u.pathname.split("/").filter(Boolean);
  if (!owner || !repo || rest.length === 0) return [];
  const out: string[] = [];
  for (let k = 1; k <= Math.min(rest.length, MAX_REF_SPLITS); k++) {
    const ref = rest.slice(0, k).map(decodeURIComponent).join("/");
    const path = rest.slice(k).join("/");
    out.push(`https://${API_HOST}/repos/${owner}/${repo}/contents${path ? `/${path}` : ""}?ref=${encodeURIComponent(ref)}`);
  }
  return out;
}

/** フォルダの中身の問い合わせか。これ以外には送らない */
export function isContentsApiUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    u.protocol === "https:" &&
    u.hostname === API_HOST &&
    /^\/repos\/[^/]+\/[^/]+\/contents(\/.*)?$/.test(u.pathname) &&
    [...u.searchParams.keys()].join(",") === "ref"
  );
}

/** contents の答えのうち、使う項目だけ */
export type ContentsEntry = { name: string; type: string };

/**
 * フォルダの中の .md(README などは除く)から、読むものを選ぶ。
 * 1 つならそれ。いくつかあれば「フォルダの名前.md」。決められなければエラー。無ければ null
 */
export function pickFolderMarkdown(entries: readonly ContentsEntry[], folderName: string): string | null {
  const mds = entries.filter((e) => e?.type === "file" && typeof e.name === "string" && isOtherMarkdown(e.name)).map((e) => e.name);
  if (mds.length === 0) return null;
  if (mds.length === 1) return mds[0];
  const same = mds.filter((n) => n.toLowerCase() === `${folderName.toLowerCase()}.md`);
  if (same.length === 1) return same[0];
  throw new Error(`このフォルダに md がいくつかあります(${mds.join("・")})。読む md のファイルの URL を入れてください。`);
}

/** フォルダの中身を 1 回読む。見つからない(404)なら null、ほかの失敗はエラーを投げる */
export type GetContents = (url: string) => Promise<unknown | null>;

/**
 * フォルダの中の、読む md の raw の URL。md が無い・フォルダでなければ null。
 * どの分け方でもフォルダが見つからなかった(すべて 404)ときは "missing"(非公開のリポジトリを読めないトークンでも 404 になる)
 */
export async function findFolderMarkdown(baseUrl: string, getContents: GetContents): Promise<string | null | "missing"> {
  const folderName = decodeURIComponent(baseUrl.slice(baseUrl.lastIndexOf("/") + 1));
  for (const url of folderContentsApiUrls(baseUrl)) {
    const got = await getContents(url);
    if (got === null) continue;
    if (!Array.isArray(got)) return null; // フォルダでない
    const name = pickFolderMarkdown(got as ContentsEntry[], folderName);
    return name === null ? null : `${baseUrl}/${encodeURIComponent(name)}`;
  }
  return "missing";
}
