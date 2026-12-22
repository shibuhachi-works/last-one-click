// ショート動画の投稿(#258): YouTube の字幕ファイル。YouTube Studio で開いた言語の字幕の画面(ytve-captions-editor-modal)に、
// md に書いた字幕ファイル(.srt など)をアップロードさせる。
// - md の書き方: youtube_subtitles_<言語コード>: ./clip.ar.srt(例: youtube_subtitles_ar)か、
//   youtube_subtitles: { 言語の名前: ./clip.ar.srt }(地域で分かれる言語など、コードで書けない言語)
// - md に書かなくても、md と同じフォルダの字幕ファイルの名前に言語コードがあれば(clip.ar.srt の ar)、その言語の字幕ファイルとして使う(md に書いたほうが先)
// - 字幕の画面は、人が Studio で言語の「字幕」の「追加」(か「編集」)を押して開く。拡張は、開いている画面の言語に当たるファイルだけを入れる
// - 押すのは「ファイルをアップロード」と「タイムコードあり」だけ。「続行」(ファイルを選ぶ画面が開く)・「ドラフトを保存」・「公開」「完了」は押さない。
//   ファイルは、アップロードのダイアログのファイルの欄に直接入れる(サムネイルと同じ)
// - 画面の作りは、2026-12-08 に保存した Studio の画面(アップロードの「動画の要素」から開いた「日本語」の字幕の画面)から取った。実機ではまだ確かめていない
import type { SnsImageFile } from "./sns.js";
import { isSameYoutubeLanguage, pickYoutubeTranslation } from "./sns-youtube-translations.js";
import { readLanguageKeys, YOUTUBE_LANGUAGES, youtubeLanguageCode } from "./youtube-languages.js";

/** 言語の名前 → 字幕ファイルの場所(md に書いたまま) */
export type YoutubeSubtitles = Record<string, string>;

/**
 * 開いている字幕の画面の、言語の名前(「日本語」など)。上から順に探す。
 * 2026-12-22 の実機では見出しの id が無くなり、見出しの帯(.video-editor-captions-modal-header)の中の、アイコンの隣の div に言語の名前があった
 */
export const YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS = [
  "ytve-captions-editor-modal #video-editor-captions-modal-title",
  "ytve-captions-editor-modal .video-editor-captions-modal-header > div",
];

/** 字幕の画面の「ファイルをアップロード」 */
export const YOUTUBE_SUBTITLE_UPLOAD_BUTTON = "ytve-captions-editor-modal #choose-upload-file";
/** アップロードのダイアログ */
export const YOUTUBE_SUBTITLE_UPLOAD_DIALOG = "ytve-captions-editor-upload-dialog tp-yt-paper-dialog";
/** アップロードのダイアログの「タイムコードあり」 */
export const YOUTUBE_SUBTITLE_WITH_TIMING = 'ytve-captions-editor-upload-dialog tp-yt-paper-radio-button[name="with-timing"]';
/** アップロードのダイアログのファイルの欄(見えない欄。「続行」でこの欄のファイルを選ぶ画面が開く) */
export const YOUTUBE_SUBTITLE_FILE_INPUT = 'ytve-captions-editor-upload-dialog input#captions-file-loader[type="file"]';

/** 字幕ファイルとして受け取る拡張子(YouTube が受け付ける主なもの) */
export const SUBTITLE_FILE = /\.(srt|vtt|sbv)$/i;

const path = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** front matter の youtube_subtitles と youtube_subtitles_<コード> を読む。同じ言語は youtube_subtitles が先。1 つも無ければ undefined */
export function readYoutubeSubtitles(obj: Record<string, unknown>): YoutubeSubtitles | undefined {
  const out: YoutubeSubtitles = {};
  const raw = obj.youtube_subtitles;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [language, v] of Object.entries(raw as Record<string, unknown>)) {
      const p = path(v);
      if (language.trim() && p) out[language.trim()] = p;
    }
  }
  for (const [code, v] of readLanguageKeys(obj, "youtube_subtitles_")) {
    const p = path(v);
    const name = YOUTUBE_LANGUAGES[code]!.ja;
    if (p && !hasLanguage(out, name)) out[name] = p;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * 字幕ファイルの名前の、拡張子の前の言語コード(clip-09.ar.srt → ar、clip.pt-BR.srt → pt-BR)。
 * 地域付きのコードが一覧に無ければ地域を外したコード(clip.de-DE.srt → de)。知っている言語のコードでなければ undefined
 */
export function subtitleLanguageCode(name: string): string | undefined {
  const m = /\.([a-z]{2,3}(?:[-_][a-z0-9]{2,4})?)\.(?:srt|vtt|sbv)$/i.exec(name.trim());
  return m ? youtubeLanguageCode(m[1]!) : undefined;
}

/** 名前の、言語コードと拡張子を除いた部分(小文字。clip-09.ar.srt → clip-09) */
function subtitleStem(name: string): string {
  return name.trim().replace(/\.[a-z]{2,3}(?:[-_][a-z0-9]{2,4})?\.(?:srt|vtt|sbv)$/i, "").toLowerCase();
}

/**
 * md と一緒に受け取った字幕ファイル(paths。場所か名前)から、名前の言語コード(clip-09.ar.srt の ar)で、言語ごとの字幕ファイルを決める。
 * 同じ言語のファイルが 2 つ以上あれば、md と同じ名前のもの(clip-09.md なら clip-09.ar.srt)を使い、決められなければ使わない(取り違えないように)
 */
export function autoYoutubeSubtitles(paths: string[], mdName?: string): YoutubeSubtitles | undefined {
  const byCode = new Map<string, string[]>();
  for (const p of paths) {
    const name = p.slice(p.lastIndexOf("/") + 1);
    const code = SUBTITLE_FILE.test(name) ? subtitleLanguageCode(name) : undefined;
    if (code) byCode.set(code, [...(byCode.get(code) ?? []), p]);
  }
  const stem = mdName ? mdName.slice(mdName.lastIndexOf("/") + 1).replace(/\.(md|markdown)$/i, "").toLowerCase() : undefined;
  const out: YoutubeSubtitles = {};
  for (const [code, list] of byCode) {
    const same = list.length === 1 ? list : list.filter((p) => stem !== undefined && subtitleStem(p.slice(p.lastIndexOf("/") + 1)) === stem);
    if (same.length === 1) out[YOUTUBE_LANGUAGES[code]!.ja] = same[0]!;
  }
  return Object.keys(out).length ? out : undefined;
}

/** md に書いた字幕ファイルを先に使い、md に無い言語だけ、名前から決めたもの(auto)を足す */
export function mergeYoutubeSubtitles(md: YoutubeSubtitles | undefined, auto: YoutubeSubtitles | undefined): YoutubeSubtitles | undefined {
  const out: YoutubeSubtitles = { ...md };
  for (const [language, p] of Object.entries(auto ?? {})) if (!hasLanguage(out, language)) out[language] = p;
  return Object.keys(out).length ? out : undefined;
}

/** 同じ言語(地域も同じ)がもうあるか。地域だけ違う言語(英語と英語（アメリカ）)は別の言語として両方持つ */
const hasLanguage = (subtitles: YoutubeSubtitles, language: string): boolean => Object.keys(subtitles).some((k) => isSameYoutubeLanguage(k, language));

/** 字幕の画面に出ている言語に当たる字幕ファイル。md に無ければ undefined */
export function pickYoutubeSubtitle(subtitles: YoutubeSubtitles, language: string): { language: string; path: string } | undefined {
  const hit = pickYoutubeTranslation(subtitles, language);
  return hit ? { language: hit.language, path: hit.translation } : undefined;
}

/** 字幕ファイルの種類(拡張子から) */
export function subtitleMimeType(name: string): string {
  const ext = name.toLowerCase().split(/[?#]/)[0]!.split(".").pop() ?? "";
  return ({ srt: "application/x-subrip", vtt: "text/vtt", sbv: "text/plain" } as Record<string, string>)[ext] ?? "";
}

/** ページに渡す、字幕ファイル 1 つ分の指示(file は md と一緒に受け取ったファイル。見つからなければ無し) */
export type YoutubeSubtitleRequest = { language: string; path: string; file?: SnsImageFile };
