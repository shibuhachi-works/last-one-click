// ショート動画の投稿(#258)の、画像の設定(YouTube のサムネイルなど。SnsSetting の kind: "image")。
// md に書いた画像の場所(相対パス)ごとに、md と一緒に受け取った画像を覚えておき、入れるときに base64 にしてページに渡す。
// GitHub から読んだ md は、md と同じ場所から取りに行く(見出し画像と同じ。トークンは同じ repo のときだけ)
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { resolveThumbnailUrl } from "../../../../shared/github-url";
import type { SnsImageFile, SnsSettingRequest } from "../../../../shared/sns";
import { SNS_SERVICES } from "../../../../shared/sns-services";
import { SUBTITLE_FILE, subtitleMimeType } from "../../../../shared/sns-youtube-subtitles";
import { fetchGitHub, fileToPayload } from "../article";
import { state } from "./state";

/** md に書いてある、画像の設定(youtube_thumbnail など)と字幕ファイル(youtube_subtitles_<コード> など)の場所。無い・読めなければ空 */
export function snsFilePaths(markdown: string): string[] {
  let sns: Record<string, string | undefined> = {};
  let subtitles: Record<string, string> = {};
  try {
    const data = parseFrontMatter(markdown, parseYaml).data;
    sns = data.sns ?? {};
    subtitles = data.youtubeSubtitles ?? {};
  } catch {
    return [];
  }
  const keys = new Set(SNS_SERVICES.flatMap((s) => (s.settings ?? []).filter((x) => x.kind === "image").map((x) => x.key)));
  return [...new Set([...[...keys].map((k) => (sns[k] ?? "").trim()), ...Object.values(subtitles)].filter(Boolean))];
}

/** 受け取った SNS のファイルの呼び名(字幕ファイルか、画像か) */
export function snsFileLabel(f: File): string {
  return SUBTITLE_FILE.test(f.name) ? "字幕" : "SNS の画像";
}

/** 場所の最後の名前(小文字)。ばらばらにドロップした画像は、名前で当てる */
export function imageBaseName(path: string): string {
  const p = path.trim().split(/[?#]/)[0]!;
  let name = p.slice(p.lastIndexOf("/") + 1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // %xx が壊れていれば書いたまま
  }
  return name.toLowerCase();
}

/** 入れる画像を探す。md と一緒に受け取ったもの → GitHub の md なら同じ場所から取る。見つからなければ undefined */
export async function findSnsImage(path: string): Promise<File | undefined> {
  const got = state.snsFiles.get(path) ?? [...state.snsFiles.entries()].find(([p]) => imageBaseName(p) === imageBaseName(path))?.[1];
  if (got) return got;
  if (!state.baseUrl || /^[a-z][a-z0-9+.-]*:/i.test(path)) return undefined;
  try {
    const url = resolveThumbnailUrl(path, state.baseUrl);
    const res = await fetchGitHub(url, state.baseUrl);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return new File([blob], imageBaseName(path), { type: blob.type || guessType(path) });
  } catch {
    return undefined;
  }
}

function guessType(path: string): string {
  const n = imageBaseName(path);
  if (/\.jpe?g$/.test(n)) return "image/jpeg";
  if (/\.png$/.test(n)) return "image/png";
  if (/\.webp$/.test(n)) return "image/webp";
  if (/\.gif$/.test(n)) return "image/gif";
  return subtitleMimeType(n);
}

/** 画像の設定に、見つけた画像を付ける(見つからなければ付けない。ページで「見つからない」と知らせる) */
export async function attachSnsImages(requests: SnsSettingRequest[]): Promise<SnsSettingRequest[]> {
  const out: SnsSettingRequest[] = [];
  for (const r of requests) {
    if (r.kind !== "image") {
      out.push(r);
      continue;
    }
    const file = await findSnsImage(r.path);
    if (!file) {
      out.push(r);
      continue;
    }
    const p = await fileToPayload(file);
    const image: SnsImageFile = { name: p.name, mimeType: file.type || guessType(r.path) || p.mimeType, base64: p.base64 };
    out.push({ ...r, file: image });
  }
  return out;
}

/** 字幕ファイルを探し、ページに渡す形にする。見つからなければ undefined */
export async function snsSubtitleFile(path: string): Promise<SnsImageFile | undefined> {
  const file = await findSnsImage(path);
  if (!file) return undefined;
  const p = await fileToPayload(file);
  return { name: p.name, mimeType: file.type || guessType(path) || "text/plain", base64: p.base64 };
}
