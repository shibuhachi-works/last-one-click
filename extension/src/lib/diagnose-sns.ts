// SNS(X・Threads・Bluesky・YouTube・Instagram・TikTok・ニコニコ動画)の投稿画面の診断(#450)。拡張が使うセレクタが、今の画面で見つかるかを ✓・✗ で出す。
// レポートは、公開の Issue に貼ってもらうことがある。画面から取って出すのは、見つかった数と、要素のタグ名・id・test-id だけ。
// - 要素の文字・aria-label・placeholder・入力欄の値は出さない(投稿の文・アカウントの名前が入るため)
// - id・test-id も、名前や動画の ID が入ることがあるので、単語の並びに見えるものだけを出す(safeValue)
// - URL は、決まった言葉の部分だけを出し、ほかは *** にする(ユーザー名・動画の ID が入るため)
// 読むだけ: 押さない、入力しない、フォーカスを動かさない、外へ送らない。
// セレクタは、下書きを入れるコードの定義(shared/sns-*.ts と、この下の lib/youtube-*.ts)をそのまま使い、ここに書き写さない
import { readSnsAccount, type SnsAccountSpec, type SnsService, type SnsSetting } from "../../../shared/sns";
import { SNS_SERVICES } from "../../../shared/sns-services";
import { readPageLang } from "../../../shared/sns-ui-language";
import { YOUTUBE_ELEMENTS, YOUTUBE_STEP_SPEC, YOUTUBE_UPLOAD_STEPS, readYoutubeUploadStep } from "../../../shared/sns-youtube-steps";
import {
  YOUTUBE_SUBTITLE_FILE_INPUT,
  YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS,
  YOUTUBE_SUBTITLE_UPLOAD_BUTTON,
  YOUTUBE_SUBTITLE_UPLOAD_DIALOG,
  YOUTUBE_SUBTITLE_WITH_TIMING,
} from "../../../shared/sns-youtube-subtitles";
import { YOUTUBE_TRANSLATION_FIELDS, YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS } from "../../../shared/sns-youtube-translations";
import { detectSnsScreen } from "./sns-steps-run";
import { LANGUAGE_DIALOG, isOpen, openLanguageDialogs } from "./youtube-language-dialog";
import {
  DIALOG_SUBTITLES_BUTTON,
  LANGUAGE_ITEM,
  ROW,
  ROW_LANGUAGE,
  UPLOAD_DEFAULT_BUTTON,
  VIDEO_LANGUAGE_TITLE,
  YOUTUBE_ADD_LANGUAGE_BUTTON,
} from "./youtube-subtitle-list";

/** 1 つの項目に出す、近くの要素の数 */
const MAX_NEAR = 5;
/** 近くの要素を探すとき、1 つの親の中で見る要素の数(画面が大きくても重くならないように) */
const MAX_SCAN = 3000;

/** 調べる項目 1 つ。selectors は、使うときに上から試す候補 */
type Item = { name: string; selectors: readonly string[] };
/** 画面ごとのまとまり。near が無ければ、見つからない項目の近くの要素を出す */
type Section = { title: string; items: Item[]; near?: false };

export function buildSnsReport(serviceId: string, version: string): string {
  const service = SNS_SERVICES.find((s) => s.id === serviceId);
  if (!service) throw new Error(`知らないサービスです: ${serviceId}`);
  const youtube = service.id === "youtube";
  const screen = youtube ? youtubeScreen() : { name: otherScreen(service) };
  const hide = hiddenStrings(service);

  const lines: string[] = [];
  lines.push(`# Last One Click 診断レポート(SNS の投稿画面)`);
  lines.push(`(貼る前に、名前・ID・投稿の文が入っていないか目で確かめてください)`);
  lines.push(`サービス: ${service.name}`);
  lines.push(`画面の種類: ${screen.name}`);
  lines.push(`画面の表示言語: ${pageLang()}`);
  lines.push(`拡張の版: ${version}`);
  lines.push(`url: ${location.origin}${safePath(location.pathname)}`); // クエリは除く
  lines.push(``);
  lines.push(`✓ は見つかった、✗ は見つからない。項目の下の行は、使うときに上から試すセレクタ(どれか 1 つが ✓ なら使える)`);
  lines.push(`ボタンを押すと出るもの・ほかの画面のものは、その画面を開いていなければ ✗ になる`);
  lines.push(``);

  const sections: (Section & { current: boolean })[] = youtube
    ? youtubeSections(service).map((s) => ({ ...s, current: !("part" in screen) || screen.part === s.part }))
    : [{ title: "投稿の画面", items: serviceItems(service), current: true }];
  if (service.account) sections.push({ title: "ログイン中のアカウント", items: accountItems(service.account), near: false, current: true });

  for (const s of sections) {
    lines.push(`## ${s.title}${s.current ? "" : "(今の画面ではない)"}`);
    for (const item of s.items) lines.push(...itemLines(item, s.current && s.near !== false, hide));
    if (s.near === false) lines.push(`- (名前が入ることがあるので、近くの要素は出しません)`);
    lines.push(``);
  }
  return lines.join("\n");
}

/** 項目の ✓・✗ と、セレクタごとの ✓・✗ と数。どのセレクタも当たらなければ、近くの要素も出す */
function itemLines(item: Item, near: boolean, hide: string[]): string[] {
  const found = item.selectors.map((s) => all(s));
  const ok = found.some((els) => els.length > 0);
  const lines = [`- ${ok ? "✓" : "✗"} ${item.name}`];
  item.selectors.forEach((sel, i) => {
    const els = found[i]!;
    const visible = els.filter((el) => el.getClientRects().length > 0).length;
    lines.push(`  - ${els.length ? "✓" : "✗"} ${els.length} 件${els.length ? `(見えているもの ${visible} 件)` : ""} \`${sel}\``);
  });
  if (!ok && near) {
    const hints = nearElements(item.selectors);
    lines.push(`  - 近くの要素: ${hints.length ? hints.map((el) => describeNear(el, hide)).join(" / ") : "見つかりません"}`);
  }
  return lines;
}

// ---- 調べる項目(コードの定義から集める) ----

/** 文字の欄・設定・設定を開くボタン・段(Instagram)のセレクタ */
function serviceItems(service: SnsService): Item[] {
  const items: Item[] = service.fields.map((f) => ({ name: `${f.key}(${f.label})`, selectors: f.selectors }));
  if (service.openPost) items.push({ name: `投稿の画面を開くボタン${service.openPost.text ? `の候補(文字が ${service.openPost.text.join("・")} のもの)` : ""}`, selectors: service.openPost.buttons });
  if (service.expand) items.push({ name: `設定を開くボタン(${service.expand.label})`, selectors: service.expand.selectors });
  for (const s of service.settings ?? []) items.push(...settingItems(s));
  if (service.steps) {
    const { scope, headingSelectors, screens, next } = service.steps;
    items.push({ name: "段の画面の入れ物", selectors: scope });
    items.push({ name: "段の見出し", selectors: scope.flatMap((sc) => headingSelectors.map((h) => `${sc} ${h}`)) });
    for (const s of screens) items.push({ name: `段の目印(${s.label})`, selectors: s.selectors });
    items.push({ name: "段を進めるボタンの候補", selectors: next.selectors });
  }
  return items;
}

function settingItems(s: SnsSetting): Item[] {
  const name = (part?: string) => `${s.key}(${s.label}${part ? `: ${part}` : ""})`;
  const optional = (part: string, selectors: string[] | undefined): Item[] => (selectors ? [{ name: name(part), selectors }] : []);
  switch (s.kind) {
    case "tags":
    case "switch":
    case "image":
    case "select":
      return [{ name: name(), selectors: s.selectors }];
    case "choice":
      return [...optional("先に開くボタン", s.reveal), ...Object.entries(s.choices).map(([value, selectors]) => ({ name: name(value), selectors }))];
    case "checklist":
      return [
        { name: name("開くボタン"), selectors: s.trigger },
        { name: name("押すと出るダイアログ"), selectors: s.dialog },
        { name: name("ダイアログを閉じるボタン"), selectors: s.done.selectors },
      ];
    case "language":
    case "menu":
      return [
        { name: name("開くボタン"), selectors: s.trigger },
        { name: name("選ぶ項目の入れ物"), selectors: s.scope },
      ];
    case "poll":
      return [
        { name: name("開くボタン"), selectors: s.trigger },
        { name: name("選択肢の欄"), selectors: s.inputs },
        ...optional("選択肢を足すボタン", s.addChoice),
        ...optional("期間の日", s.duration?.days),
        ...optional("期間の時間", s.duration?.hours),
        ...optional("期間の分", s.duration?.minutes),
      ];
    default: {
      // 設定の種類を足したら、ここにも足す(足し忘れると型チェックで止まる)
      const missing: never = s;
      return missing;
    }
  }
}

function accountItems(a: SnsAccountSpec): Item[] {
  const items: [string, readonly (string | undefined)[] | undefined][] = [
    ["名前", a.name],
    ["アイコン", a.icon],
    ["名前(属性)", [a.nameFromAttr?.selector]],
    ["名前(埋め込まれた情報)", [a.nameFromJson?.selector, a.fromJsonEntry?.selector, a.fromJsonObject?.selector, a.fromCallArg?.selector]],
  ];
  return items.map(([name, selectors]) => ({ name, selectors: (selectors ?? []).filter((s): s is string => !!s) })).filter((i) => i.selectors.length > 0);
}

/** YOUTUBE_ELEMENTS のうち、セレクタではなく画面の文字のもの */
type YoutubeTextKey = "relatedLabel" | "subtitlesLabel" | "languageConfirm" | "addText";
/** 「動画の要素」のセレクタの名前(YOUTUBE_ELEMENTS に足したら、ここにも足さないと型チェックで止まる) */
const YOUTUBE_ELEMENT_NAMES: Record<Exclude<keyof typeof YOUTUBE_ELEMENTS, YoutubeTextKey>, string> = {
  root: "動画の要素の入れ物",
  relatedTrigger: "関連動画の「追加」",
  relatedDialog: "関連動画を選ぶダイアログ",
  relatedSearch: "関連動画の検索の欄",
  relatedCandidates: "関連動画の候補",
  relatedCandidateTitle: "関連動画の候補のタイトル",
  subtitlesAdd: "字幕の「追加」",
  languageDialog: "字幕の言語を選ぶダイアログ",
  languageItems: "字幕の言語の項目",
  captionsModal: "字幕の画面",
};

type YoutubePart = "upload" | "language" | "subtitles";

function youtubeSections(service: SnsService): (Section & { part: YoutubePart })[] {
  const spec = YOUTUBE_STEP_SPEC;
  return [
    { part: "upload", title: "アップロードの画面: 詳細", items: serviceItems(service) },
    {
      part: "upload",
      title: "アップロードの画面: 段",
      items: [
        { name: "ダイアログ", selectors: spec.dialog },
        { name: "段のボタン", selectors: spec.badges },
        { name: "次へ", selectors: spec.next },
        { name: "右下の最後のボタン(拡張は押しません)", selectors: spec.done },
        ...YOUTUBE_UPLOAD_STEPS.map((s) => ({ name: `段の中身(${s.label})`, selectors: s.content })),
      ],
    },
    {
      part: "upload",
      title: "アップロードの画面: 動画の要素",
      items: (Object.keys(YOUTUBE_ELEMENT_NAMES) as (keyof typeof YOUTUBE_ELEMENT_NAMES)[]).map((k) => ({ name: YOUTUBE_ELEMENT_NAMES[k], selectors: YOUTUBE_ELEMENTS[k] })),
    },
    {
      part: "language",
      title: "「言語」の画面",
      items: [
        { name: "言語を追加", selectors: YOUTUBE_ADD_LANGUAGE_BUTTON },
        { name: "動画の言語の見出し", selectors: [VIDEO_LANGUAGE_TITLE] },
        { name: "動画の言語の「手動でアップロード」", selectors: [UPLOAD_DEFAULT_BUTTON] },
        { name: "一覧の行", selectors: [ROW] },
        { name: "一覧の行の言語", selectors: [`${ROW} ${ROW_LANGUAGE}`] },
        { name: "「言語を追加」で出る項目", selectors: [LANGUAGE_ITEM] },
        { name: "言語のダイアログ", selectors: [LANGUAGE_DIALOG] },
        { name: "言語のダイアログの字幕の「追加」", selectors: [DIALOG_SUBTITLES_BUTTON] },
        { name: "「タイトルと説明」のダイアログの言語", selectors: YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS },
        ...YOUTUBE_TRANSLATION_FIELDS.map((f) => ({ name: `「タイトルと説明」のダイアログの${f.label}`, selectors: f.selectors })),
      ],
    },
    {
      part: "subtitles",
      title: "字幕の画面",
      items: [
        { name: "字幕の画面の言語", selectors: YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS },
        { name: "ファイルをアップロード", selectors: [YOUTUBE_SUBTITLE_UPLOAD_BUTTON] },
        { name: "アップロードのダイアログ", selectors: [YOUTUBE_SUBTITLE_UPLOAD_DIALOG] },
        { name: "タイムコードあり", selectors: [YOUTUBE_SUBTITLE_WITH_TIMING] },
        { name: "字幕ファイルの欄", selectors: [YOUTUBE_SUBTITLE_FILE_INPUT] },
      ],
    },
  ];
}

// ---- 画面の種類 ----

const UNKNOWN = "不明";

/** YouTube Studio の画面。字幕の画面は「言語」やアップロードの上に重なって開くので、先に見る。part が無ければ、どの画面か分からない */
function youtubeScreen(): { name: string; part?: YoutubePart } {
  // 閉じた字幕の画面・言語のダイアログは、中身を隠したままページに残るので、見えているかで見る
  if (YOUTUBE_ELEMENTS.captionsModal.some((s) => all(s).some(isOpen))) return { name: "字幕", part: "subtitles" };
  const step = readYoutubeUploadStep(YOUTUBE_STEP_SPEC);
  if (step) return { name: `アップロード(${YOUTUBE_UPLOAD_STEPS.find((s) => s.step === step)?.label ?? "段は不明"})`, part: "upload" };
  const language = [...YOUTUBE_ADD_LANGUAGE_BUTTON, VIDEO_LANGUAGE_TITLE, ROW].some((s) => all(s).some(isOpen));
  if (language || openLanguageDialogs().length || YOUTUBE_TRANSLATION_LANGUAGE_SELECTORS.some((s) => all(s).some(isOpen))) return { name: "言語", part: "language" };
  return { name: UNKNOWN };
}

/** ほかのサービスの画面。段に分かれていれば今の段、そうでなければ文字の欄があるか */
function otherScreen(service: SnsService): string {
  if (service.steps) {
    const step = detectSnsScreen(service.steps);
    return step ? `投稿の画面(${step.label})` : UNKNOWN;
  }
  return service.fields.some((f) => f.selectors.some((s) => all(s).length > 0)) ? "投稿の画面" : UNKNOWN;
}

/** 画面の lang。言語コードの形でなければ出さない */
function pageLang(): string {
  const lang = readPageLang().trim();
  if (!lang) return "(書かれていません)";
  return /^[a-z]{2,3}([-_][a-z0-9]{2,8}){0,3}$/i.test(lang) ? lang : UNKNOWN;
}

// ---- 近くの要素 ----

/**
 * 当たらなかったセレクタの近くの要素。
 * 1. セレクタの前のほう(親)だけなら当たるとき、その親と、中の id・test-id のある要素
 * 2. 親も当たらなければ、セレクタに書いた id・test-id の言葉を、id・test-id に含む要素
 * 言葉が似ているものを先に出す
 */
function nearElements(selectors: readonly string[]): Element[] {
  const words = [...new Set(selectors.flatMap(selectorWords))];
  const similar = (el: Element) => {
    const text = `${el.tagName} ${el.id} ${testId(el)?.value ?? ""}`.toLowerCase();
    return words.some((w) => text.includes(w));
  };
  const out = new Set<Element>();
  const parents = [...new Set(selectors.flatMap(parentSelectors))].flatMap((s) => all(s).slice(0, 1));
  for (const parent of parents) {
    const inside = named(parent);
    for (const el of [parent, ...inside.filter(similar).slice(0, 2), ...inside.slice(0, 2)]) out.add(el);
  }
  if (out.size === 0 && words.length) for (const el of named(document.body).filter(similar)) out.add(el);
  return [...out].slice(0, MAX_NEAR);
}

/** root の中の、id か test-id のある要素 */
function named(root: Element): Element[] {
  return Array.from(root.querySelectorAll("*"))
    .slice(0, MAX_SCAN)
    .filter((el) => !!el.id || !!testId(el));
}

/** セレクタの、いちばん長い当たる親(「a b c」なら「a b」→「a」の順)。無ければ空 */
function parentSelectors(selector: string): string[] {
  const parts = splitTop(selector, " ");
  for (let n = parts.length - 1; n > 0; n--) {
    const parent = parts.slice(0, n).join(" ").replace(/\s*[>+~]\s*$/, "");
    if (parent && all(parent).length) return [parent];
  }
  return [];
}

/** セレクタを、[] () "" の外の区切りの文字で分ける */
function splitTop(selector: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of selector) {
    if (quote) quote = ch === quote ? "" : quote;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === sep && depth === 0) {
      if (cur) parts.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** セレクタに書いた id・test-id の言葉(小文字。どこにでもある短い言葉は除く) */
function selectorWords(selector: string): string[] {
  const ids = [...selector.matchAll(/#([\w-]+)/g)].map((m) => m[1]!);
  const tests = [...selector.matchAll(/\[(?:data-testid|data-e2e|test-id|id)[*^$]?=["']?([\w-]+)/g)].map((m) => m[1]!);
  return [...ids, ...tests].map((w) => w.toLowerCase().replace(/[_-]?\d+$/, "")).filter((w) => w.length >= 5 && w !== "dialog" && w !== "textbox");
}

/** 要素の test-id(サービスごとに属性の名前が違う) */
function testId(el: Element): { attr: string; value: string } | undefined {
  for (const attr of ["data-testid", "data-e2e", "test-id"]) {
    const value = el.getAttribute(attr);
    if (value) return { attr, value };
  }
  return undefined;
}

/** 要素のタグ名・id・test-id だけを書く(文字・ほかの属性は出さない) */
function describeNear(el: Element, hide: string[]): string {
  const id = el.id ? `#${safeValue(el.id, hide)}` : "";
  const test = testId(el);
  return `${el.tagName.toLowerCase()}${id}${test ? `[${test.attr}="${safeValue(test.value, hide)}"]` : ""}`;
}

// ---- 名前・ID を出さない ----

/** ログイン中のアカウントの名前と、URL の中の名前・動画の ID(小文字) */
function hiddenStrings(service: SnsService): string[] {
  const spec = service.account;
  const name = spec ? readSnsAccount(spec)?.name : undefined;
  const fromUrl = location.pathname.split("/").filter((seg) => seg && !PATH_WORDS.has(seg));
  return [name, ...fromUrl].map((s) => (s ?? "").replace(/^@/, "").toLowerCase()).filter(Boolean);
}

/** うしろに人の名前や ID が続きやすい言葉(X の data-testid="UserAvatar-Container-<ユーザー名>" など) */
const ACCOUNT_WORD = /avatar|account|profile|member|user[-_]?(?:name|id)/i;

/** id・test-id を、単語の並びに見えるときだけそのまま出す。名前・動画の ID らしいものは *** にする */
function safeValue(value: string, hide: string[]): string {
  const lower = value.toLowerCase();
  if (value.length > 60 || hide.some((s) => lower.includes(s))) return "***";
  // 区切り(- _)ごとに、英単語(camelCase も)に短い番号が付いた形か、3 文字までの短いものだけ。動画の ID(大文字・小文字・数字が混ざる)は当たらない
  const wordLike = value.split(/[-_]+/).every((w) => /^[a-z0-9]{0,3}$/i.test(w) || /^(?:[A-Z]?[a-z]{2,}|[A-Z]{2,})+\d{0,2}$/.test(w));
  if (!wordLike) return "***";
  const account = ACCOUNT_WORD.exec(value);
  return account ? `${value.slice(0, account.index + account[0].length)}***` : value;
}

/** URL の道筋のうち、そのまま出してよい決まった言葉(ほかは、ユーザー名・動画の ID かもしれないので *** にする) */
const PATH_WORDS = new Set(["home", "compose", "post", "intent", "channel", "video", "videos", "edit", "translations", "upload", "create", "tiktokstudio", "niconico-garage", "creator-center", "content", "status", "reel", "p"]);

function safePath(pathname: string): string {
  return pathname
    .split("/")
    .map((seg) => (!seg || PATH_WORDS.has(seg) ? seg : "***"))
    .join("/");
}

function all(selector: string): Element[] {
  try {
    return Array.from(document.querySelectorAll(selector));
  } catch {
    return []; // 読めないセレクタ
  }
}
