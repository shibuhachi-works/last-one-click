// スマホで開く試作ページ(extension/mobile/)の中身。md の front matter から SNS ごとの文を取り出し、投稿画面を開く URL を作る。
// - X・Threads は、文を入れた状態で投稿画面を開く公式の URL(Web Intent)がある。ほかは文をコピーして貼ってもらう
// - 投稿のボタンは押さない(押せない)。画像・動画と、投票などの設定は渡せない
import { parseFrontMatter, type YamlParse } from "./article.js";
import { splitNames, type SnsFrontMatterKey } from "./sns.js";
import { THREADS_MAX_WEIGHT } from "./sns-threads.js";
import { X_MAX_WEIGHT, xWeight } from "./sns-x.js";

export type MobilePost = {
  key: SnsFrontMatterKey;
  name: string;
  text: string;
  /** 投票・アンケートの選択肢(URL では渡せないので、画面に出して自分で足してもらう) */
  poll?: string[];
};

const POSTS: { key: SnsFrontMatterKey; name: string; poll?: SnsFrontMatterKey }[] = [
  { key: "x", name: "X", poll: "x_poll" },
  { key: "threads", name: "Threads", poll: "threads_poll" },
  { key: "youtube_title", name: "YouTube のタイトル" },
  { key: "youtube", name: "YouTube の説明" },
  { key: "instagram", name: "Instagram" },
  { key: "tiktok", name: "TikTok" },
];

/** AI の答えをそのまま貼ったとき、前後の文や ``` の囲みを外して、「---」から始まる md だけにする。見つからなければ前後の空白だけ外す */
export function extractMarkdown(input: string): string {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (/^---[ \t]*\n/.test(text)) return text.replace(/^---[ \t]+\n/, "---\n");
  const fenced = /^(`{3,}|~{3,})[^\n]*\n\s*(---[ \t]*\n[\s\S]*?)\n\1[ \t]*$/m.exec(text);
  if (fenced) return fenced[2].replace(/^---[ \t]+\n/, "---\n").trim();
  // 共有で届いた文は、``` の囲みが消えて前後の文だけ残ることがある。SNS の項目がある「---」から「---」までを取り出す
  const lines = text.split("\n");
  const marks = lines.flatMap((l, i) => (/^---[ \t]*$/.test(l) ? [i] : []));
  for (let i = 0; i + 1 < marks.length; i++) {
    const block = lines.slice(marks[i] + 1, marks[i + 1]);
    if (block.some((l) => POSTS.some(({ key }) => l.startsWith(`${key}:`)))) return ["---", ...block, "---"].join("\n");
  }
  return text;
}

/** 貼られた文字から、SNS ごとの文を画面に出す順に取り出す。YAML として読めなければエラー */
export function readMobilePosts(input: string, parseYaml: YamlParse): MobilePost[] {
  // 閉じる「---」の後ろの空白は、parseFrontMatter が読めないので外す
  const sns = parseFrontMatter(extractMarkdown(input).replace(/^---[ \t]+$/gm, "---"), parseYaml).data.sns ?? {};
  return POSTS.flatMap(({ key, name, poll }) => {
    const text = sns[key];
    if (!text) return [];
    const choices = poll && sns[poll] ? splitNames(sns[poll]) : [];
    return [{ key, name, text, ...(choices.length ? { poll: choices } : {}) }];
  });
}

/** 文を入れた状態で投稿画面を開く URL。用意の無い SNS は null */
export function composeUrl(key: SnsFrontMatterKey, text: string): string | null {
  const q = encodeURIComponent(text);
  if (key === "x") return `https://x.com/intent/tweet?text=${q}`;
  if (key === "threads") return `https://www.threads.com/intent/post?text=${q}`;
  return null;
}

/** 文字数と上限(X は全角 2・半角 1 の重み)。上限を見ない SNS は null */
export function postLength(key: SnsFrontMatterKey, text: string): { count: number; max: number } | null {
  if (key === "x") return { count: xWeight(text), max: X_MAX_WEIGHT };
  if (key === "threads") return { count: [...text].length, max: THREADS_MAX_WEIGHT };
  return null;
}
