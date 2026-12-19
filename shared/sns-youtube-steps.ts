// ショート動画の投稿(#258): YouTube Studio のアップロードのダイアログを、知らせ(バナー)の「次へ」で 1 段ずつ進める。
// ダイアログは「詳細」→「動画の要素」→「チェック」→「公開設定」の順で、右下に「次へ」がある。
// - 「詳細」に入れ終えたら、知らせに「次へ」を出す。人がそれを押したときだけ、画面の「次へ」を safeClick で 1 回押す(拡張から勝手に進めない)
// - 「動画の要素」では、md の youtube_related(関連動画)と字幕ファイル(youtube_subtitles_<コード>・自動で拾ったもの)を入れる
// - 「チェック」「公開設定」では何も入れない。「公開」「保存」は押さない(公開設定では、人に押してもらうよう知らせる)
// - 画面の作り(セレクタ・文字)は、YouTube Studio の公開されている作り(ytcp-* の要素・#next-button・aria-label、日本語と英語の文字)から推測した。
//   実機ではまだ確かめていない(2026-12-08)。当たらなかったら、実機で確かめて足す(古いものは消さない)。見つからないときは止まらずに、何が見つからなかったかを知らせる
// - selectors/note.json は note 専用なので、YouTube のセレクタはここに定数で持つ
import type { YoutubeSubtitleRequest } from "./sns-youtube-subtitles.js";

/** 「動画の要素」で入れるもの(service worker が md から作ってページに渡す。関数を含まない) */
export type YoutubeStepPlan = {
  /** md の youtube_related(動画のタイトルか URL) */
  related?: string;
  /** 言語ごとの字幕ファイル(md に書いたものと、自動で拾ったもの) */
  subtitles: YoutubeSubtitleRequest[];
};

/** アップロードのダイアログの段 */
export type YoutubeUploadStep = "details" | "elements" | "checks" | "visibility";

/** 段ごとの、知らせに出す名前・ステッパーに出る文字(日本語・英語)・その段の中身の要素 */
export const YOUTUBE_UPLOAD_STEPS: ReadonlyArray<{ step: YoutubeUploadStep; label: string; labelEn: string; texts: string[]; content: string[] }> = [
  { step: "details", label: "詳細", labelEn: "Details", texts: ["詳細", "Details"], content: ["ytcp-uploads-details"] },
  { step: "elements", label: "動画の要素", labelEn: "Video elements", texts: ["動画の要素", "Video elements"], content: ["ytcp-uploads-video-elements"] },
  { step: "checks", label: "チェック", labelEn: "Checks", texts: ["チェック", "Checks"], content: ["ytcp-uploads-checks"] },
  { step: "visibility", label: "公開設定", labelEn: "Visibility", texts: ["公開設定", "Visibility"], content: ["ytcp-uploads-review"] },
];

/** readYoutubeUploadStep に渡す、ダイアログの読み方 */
export type YoutubeStepSpec = {
  /** アップロードのダイアログ */
  dialog: string[];
  /** ステッパーの段のボタン(id の末尾の数が段の順番) */
  badges: string[];
  /** 右下の「次へ」 */
  next: string[];
  /** 右下の「保存」「公開」(公開設定の段だけに出る。拡張は押さない) */
  done: string[];
  steps: ReadonlyArray<{ step: YoutubeUploadStep; texts: string[]; content: string[] }>;
};

/** アップロードのダイアログの読み方(推測。実機で未確認) */
export const YOUTUBE_STEP_SPEC: YoutubeStepSpec = {
  dialog: ["ytcp-uploads-dialog tp-yt-paper-dialog#dialog", "ytcp-uploads-dialog"],
  badges: ["ytcp-uploads-dialog ytcp-stepper [id^='step-badge-']", "ytcp-uploads-dialog [id^='step-badge-']"],
  next: ["ytcp-uploads-dialog ytcp-button#next-button", "ytcp-uploads-dialog #next-button"],
  done: ["ytcp-uploads-dialog ytcp-button#done-button", "ytcp-uploads-dialog #done-button"],
  steps: YOUTUBE_UPLOAD_STEPS,
};

/**
 * 「動画の要素」の関連動画・字幕の作り。関連動画の「追加」・選ぶダイアログ・検索の欄・候補は、2026-12-17 にメンテナーが保存した、
 * 関連動画のダイアログを開いた画面の HTML から取った(ショートのアップロード)。字幕は推測で、実機で未確認
 */
export const YOUTUBE_ELEMENTS = {
  /** 「動画の要素」の中身(この中で「関連動画」「字幕」の行を探す。無ければダイアログ全体) */
  root: ["ytcp-uploads-video-elements", "ytcp-uploads-dialog"],
  /** 関連動画の「追加」(ドロップダウン)。当たらなければ、「関連動画」の文字のある行のボタンを探す */
  relatedTrigger: [
    // 2026-12-17 の実機: ytcp-shorts-content-links-picker の中の ytcp-button#shorts-content-links-add-button(文字は「追加」)
    "ytcp-shorts-content-links-picker #shorts-content-links-add-button",
    "ytcp-uploads-video-elements #related-video-button",
    "ytcp-uploads-video-elements ytcp-video-related-video ytcp-dropdown-trigger",
    "ytcp-uploads-dialog ytcp-shorts-related-video-picker ytcp-dropdown-trigger",
    "ytcp-uploads-dialog #related-video ytcp-dropdown-trigger",
  ],
  relatedLabel: ["関連動画", "Related video"],
  /** 関連動画を選ぶダイアログ */
  relatedDialog: ["ytcp-video-pick-dialog tp-yt-paper-dialog", "ytcp-related-video-picker-dialog tp-yt-paper-dialog", "ytcp-video-pick-dialog", "tp-yt-paper-dialog[opened]", '[role="dialog"]'],
  /** ダイアログの検索の欄 */
  // 2026-12-17 の実機: 「自分の動画を検索」の input#search-yours(type も aria-label も無く、前の候補のどれにも当たらなかった)。
  // 隣の「他のチャンネルの動画を検索」(input#search-any)は、別のタブなので使わない
  relatedSearch: ["input#search-yours", "input#search-input", 'input[type="search"]', 'input[aria-label*="検索"]', 'input[aria-label*="Search" i]', "input#text-input", 'input[type="text"]'],
  /** 出た候補 1 つずつ */
  relatedCandidates: ["ytcp-video-pick-dialog-contents ytcp-entity-card", "ytcp-entity-card", "ytcp-video-row", '[role="option"]', '[role="listitem"]', ".video-card"],
  /** 候補の中のタイトル */
  relatedCandidateTitle: ["#title", "#video-title", ".title", "h3", "#entity-title"],
  /** 字幕の「追加」。当たらなければ、「字幕」の文字のある行のボタンを探す */
  subtitlesAdd: ["ytcp-uploads-video-elements #subtitles-button", "ytcp-uploads-dialog #subtitles-button"],
  subtitlesLabel: ["字幕", "Subtitles", "Add subtitles"],
  /** 「追加」で出る、字幕の言語を選ぶダイアログ(出ないこともある) */
  languageDialog: ["ytcp-language-picker tp-yt-paper-dialog", "ytcp-uploads-language-dialog tp-yt-paper-dialog", "tp-yt-paper-dialog[opened]", '[role="dialog"]', '[role="listbox"]'],
  /** 言語の一覧の項目 */
  languageItems: ["tp-yt-paper-item", '[role="option"]', '[role="menuitem"]', '[role="menuitemradio"]'],
  /** 言語を選んだあとに押す確かめのボタン(あれば。文字が当たるものだけ) */
  languageConfirm: ["確認", "Confirm", "選択", "Select", "OK", "設定", "Set"],
  /** 行の中で押してよい「追加」のボタンの文字(部分一致) */
  addText: ["追加", "Add", "選択", "Select"],
  /** 字幕の画面(開いているあいだは「次へ」を押さない) */
  captionsModal: ["ytve-captions-editor-modal tp-yt-paper-dialog", "ytve-captions-editor-modal"],
} as const;

/**
 * 今のアップロードのダイアログの段を読む。ダイアログが無ければ null、段が分からなければ "unknown"。
 * 背景(service worker)から chrome.scripting で関数の文字だけを渡して動かすこともあるので、外の変数・import を使わない。読むだけで、押さない
 */
export function readYoutubeUploadStep(spec: YoutubeStepSpec): YoutubeUploadStep | "unknown" | null {
  const shown = (el: Element) => el.getClientRects().length > 0;
  const all = (selectors: string[], root: ParentNode = document): Element[] => {
    for (const s of selectors) {
      try {
        const found = Array.from(root.querySelectorAll(s)).filter(shown);
        if (found.length) return found;
      } catch {
        // 読めないセレクタは飛ばす
      }
    }
    return [];
  };
  const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  const [dialog] = all(spec.dialog);
  if (!dialog) return null;
  // ステッパーの、今の段のボタン
  const badges = all(spec.badges);
  const active = badges.find(
    (b) =>
      b.getAttribute("aria-selected") === "true" ||
      b.getAttribute("aria-current") === "step" ||
      b.getAttribute("aria-current") === "true" ||
      b.getAttribute("state") === "active" ||
      b.hasAttribute("active") ||
      b.classList.contains("active") ||
      b.classList.contains("iron-selected"),
  );
  if (active) {
    const n = /step-badge-(\d+)/.exec(active.id)?.[1];
    if (n !== undefined && spec.steps[Number(n)]) return spec.steps[Number(n)]!.step;
    const text = norm(active.textContent ?? "");
    const hit = spec.steps.find((s) => s.texts.some((t) => text.includes(norm(t))));
    if (hit) return hit.step;
  }
  // ステッパーで分からなければ、画面に出ている段の中身で見る
  for (const s of spec.steps) if (all(s.content, dialog).length) return s.step;
  // 「次へ」が無く「保存」「公開」が出ていれば、最後の段(公開設定)
  if (all(spec.done).length && !all(spec.next).length) return "visibility";
  return "unknown";
}

/** md の youtube_related を読んだもの。query は検索の欄に入れる文字(URL なら動画 ID) */
/**
 * ページの中で、YouTube の段(「動画の要素」など)に入れている途中か。ページに注入して読む(注入する関数なので、外の名前を使わない)。
 * 状態は lib/youtube-steps.ts がページの window に置く(注入し直しても共有する)
 */
export function readYoutubeStepsBusy(): boolean {
  return (globalThis as unknown as { __lastOneClickYoutubeStepsState?: { busy?: boolean } }).__lastOneClickYoutubeStepsState?.busy === true;
}

export type YoutubeRelated = { value: string; query: string; videoId?: string };

/** YouTube の動画の URL から動画 ID を取る(watch?v=・youtu.be/・shorts/・Studio の video/)。URL でなければ undefined */
export function youtubeVideoId(text: string): string | undefined {
  let u: URL;
  try {
    u = new URL(text.trim());
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(u.protocol)) return undefined;
  const host = u.hostname.replace(/^(www|m)\./, "");
  const id = (s: string | null | undefined) => (s && /^[A-Za-z0-9_-]{11}$/.test(s) ? s : undefined);
  if (host === "youtu.be") return id(u.pathname.split("/")[1]);
  if (host === "youtube.com" || host === "studio.youtube.com" || host === "music.youtube.com") {
    const v = id(u.searchParams.get("v"));
    if (v) return v;
    const m = /^\/(?:shorts|video|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
    return id(m?.[1]);
  }
  return undefined;
}

/** front matter の youtube_related(動画のタイトルか URL)。空なら undefined。URL で動画 ID が取れなければ、URL をそのまま検索する */
export function readYoutubeRelated(value: string | undefined): YoutubeRelated | undefined {
  const v = (value ?? "").replace(/\s+/g, " ").trim();
  if (!v) return undefined;
  const videoId = youtubeVideoId(v);
  return videoId ? { value: v, query: videoId, videoId } : { value: v, query: v };
}

/** 比べるための形(全角・半角、空白、大文字・小文字をそろえる) */
const key = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * 関連動画の候補から選ぶものを決める(-1 は選ばない)。
 * 動画 ID なら、その ID を含む候補(リンク・サムネイルの URL)を先に、タイトルならタイトルが同じ候補を先に選び、無ければ最初の候補
 */
export function pickRelatedCandidate(candidates: ReadonlyArray<{ title: string; text?: string }>, related: YoutubeRelated): number {
  if (candidates.length === 0) return -1;
  if (related.videoId) {
    const i = candidates.findIndex((c) => (c.text ?? "").includes(related.videoId!));
    if (i >= 0) return i;
  } else {
    const i = candidates.findIndex((c) => key(c.title) === key(related.query));
    if (i >= 0) return i;
  }
  return 0;
}
