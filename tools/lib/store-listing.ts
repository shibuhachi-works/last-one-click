// extension/store/listing.md(ストアの掲載内容)から、ダッシュボードに入れる内容を取り出す(#240)。
// 取り出した内容は、tools/lib/store-fill.ts が「欄の見出し(ラベル)の先頭」で欄を探して入れる。
// listing.md の形が変わって取り出せないときは、黙って空にせず、止める(間違った内容を入れないため)

/** ``` の中を見出しと取り違えないように、## の見出しごとに行を分ける */
function sections(md: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let name = "";
  let fence = false;
  for (const line of md.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("```")) fence = !fence;
    if (!fence && line.startsWith("## ")) {
      name = line.slice(3).trim();
      out.set(name, []);
      continue;
    }
    out.get(name)?.push(line);
  }
  return out;
}

function section(secs: Map<string, string[]>, prefix: string): string[] {
  for (const [name, lines] of secs) if (name.startsWith(prefix)) return lines;
  throw new Error(`listing.md に「## ${prefix}」がありません`);
}

/** lines の中で、after を含む行より後にある最初の ``` の中身 */
function codeBlock(lines: string[], after: string | null = null): string {
  let i = after === null ? 0 : lines.findIndex((l) => l.includes(after));
  if (i < 0) throw new Error(`listing.md に「${after}」がありません`);
  const start = lines.findIndex((l, j) => j >= i && l.startsWith("```"));
  const end = lines.findIndex((l, j) => j > start && l.startsWith("```"));
  if (start < 0 || end < 0) throw new Error(`listing.md の ${after ?? "節"} に \`\`\` の囲みがありません`);
  return lines.slice(start + 1, end).join("\n");
}

/** 表の行(| 項目 | 値 |)を { 項目: 値 } にする。項目の `` は外す */
function table(lines: string[]): Record<string, string> {
  const rows: Record<string, string> = {};
  for (const l of lines) {
    const m = l.match(/^\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/);
    if (m && !/^-+$/.test(m[1])) rows[m[1].replace(/`/g, "")] = m[2];
  }
  return rows;
}

function url(text: string | undefined, what: string): string {
  const m = String(text ?? "").match(/https?:\/\/[^\s(（)]+/);
  if (!m) throw new Error(`listing.md の「${what}」に URL がありません`);
  return m[0];
}

// プライバシーの画面の「データ使用」のチェック(ダッシュボードの欄の見出しのまま)
export const DATA_TYPES = [
  "個人を特定できる情報",
  "健康に関する情報",
  "財務状況や支払いに関する情報",
  "認証に関する情報",
  "個人的コミュニケーション",
  "位置情報",
  "ウェブ履歴",
  "ユーザーのアクティビティ",
  "ウェブサイトのコンテンツ",
];
export const CERTIFICATIONS = [
  "私は、承認されている以外の用途で第三者にユーザーデータを販売、転送しません",
  "私はアイテムの唯一の目的と関係のない目的でユーザーデータを使用または転送しません",
  "私は信用力を判断する目的または融資目的でユーザーデータを使用または転送しません",
];

/**
 * 欄の種類
 * - text: 文字の欄(pick のときは、入れたあと候補の一覧に同じ文字があれば選ぶ。公式 URL)
 * - checkbox: チェック
 * - select: 選ぶ欄(label は選択肢の一覧の見出し。カテゴリ・言語)
 * - switch: オン・オフのスイッチ(成人向けコンテンツ)
 */
export type StoreItem =
  | { label: string; type: "text"; value: string; pick?: boolean }
  | { label: string; type: "checkbox"; value: boolean }
  | { label: string; type: "select"; value: string }
  | { label: string; type: "switch"; value: boolean };
export type StorePage = "listing" | "privacy";
export type StoreListing = { pages: Record<StorePage, StoreItem[]> };

/** 表の値の、注釈(かっこ)の前だけを取る。「ツール(「仕事効率化」の分類の中)」→「ツール」 */
function plain(text: string | undefined, what: string): string {
  const v = String(text ?? "").split(/[(（]/)[0].trim();
  if (!v) throw new Error(`listing.md の「${what}」が空です`);
  return v;
}

/** 「はい」「いいえ」を true・false にする。それ以外は止める */
function yesNo(text: string | undefined, what: string): boolean {
  const v = plain(text, what);
  if (v === "はい") return true;
  if (v === "いいえ") return false;
  throw new Error(`listing.md の「${what}」は「はい」か「いいえ」にしてください: ${v}`);
}

/** pages のキーは、ダッシュボードの画面(ストアの掲載情報 = listing、プライバシー = privacy) */
export function parseListing(md: string): StoreListing {
  const secs = sections(md);
  const basic = table(section(secs, "基本"));
  const perm = section(secs, "権限の理由");
  const data = section(secs, "データの使用").join("\n");
  const images = section(secs, "画像");

  const listing: StoreItem[] = [
    { label: "説明", type: "text" as const, value: codeBlock(section(secs, "詳細な説明")) },
    { label: "全言語向けプロモーション動画", type: "text" as const, value: url(images.find((l) => l.includes("YouTube 動画")), "YouTube 動画") },
    { label: "ホームページ URL", type: "text" as const, value: url(basic["ホームページ URL"], "ホームページ URL") },
    { label: "サポート URL", type: "text" as const, value: url(basic["サポート URL"], "サポート URL") },
    { label: "公式 URL", type: "text" as const, value: plain(basic["公式 URL"], "公式 URL"), pick: true },
    { label: "カテゴリ", type: "select" as const, value: plain(basic["カテゴリ"], "カテゴリ") },
    { label: "言語", type: "select" as const, value: plain(basic["言語"], "言語") },
    { label: "成人向けコンテンツ", type: "switch" as const, value: yesNo(basic["成人向けコンテンツ"], "成人向けコンテンツ") },
  ];

  // 収集するデータが「なし」以外になったら、どの欄に入れるかを決めてから足す(いまは「なし」だけ扱う)
  if (!/収集するデータ:\s*\*\*なし\*\*/.test(data)) throw new Error("listing.md の「収集するデータ」が「なし」ではありません。fill の作りを足してください");
  if (!/認定[^\n]*すべて「はい」/.test(data)) throw new Error("listing.md の「認定」が「すべて「はい」」ではありません。fill の作りを足してください");

  const reasons = Object.entries(table(perm)).filter(([k]) => k !== "欄");
  if (!reasons.length) throw new Error("listing.md の「権限の理由」の表が空です");
  const privacy: StoreItem[] = [
    { label: "単一用途の説明", type: "text" as const, value: codeBlock(section(secs, "単一の目的")) },
    ...reasons.map(([name, reason]) => ({ label: `${name} が必要な理由`, type: "text" as const, value: reason })),
    { label: "ホスト権限 が必要な理由", type: "text" as const, value: codeBlock(perm, "「ホスト権限 が必要な理由」") },
    ...DATA_TYPES.map((label) => ({ label, type: "checkbox" as const, value: false })),
    ...CERTIFICATIONS.map((label) => ({ label, type: "checkbox" as const, value: true })),
    { label: "プライバシー ポリシーの URL", type: "text" as const, value: url(basic["プライバシーポリシー URL"], "プライバシーポリシー URL") },
  ];
  return { pages: { listing, privacy } };
}

/**
 * ストアに載せる言語の一覧。**言語を足すときは、ここに 1 行足す**(submit の手順・--lang・画像の入れ先は、ここから決まる)。
 * extension/_locales/ か extension/store/<言語>/ を足して、ここに足し忘れると、shared/store-langs.test.ts が落ちる。
 * - name: ダッシュボードの「編集中の言語」の選択肢の先頭と同じ(例: 「英語 – en」)
 * - images: スクリーンショットの入れ先。localized はその言語のローカライズ版、global は全言語向け(ローカライズ版の無い言語すべてに出る。英語だけ)
 * - script: 説明に必ず入っているはずの文字(別の言語の md を貼り間違えていないかを見る)
 * ja の掲載内容は extension/store/listing.md、ほかは extension/store/<言語>/listing.md(#383)
 */
export const STORE_LANGS = {
  ja: { name: "日本語", images: "localized" },
  en: { name: "英語", images: "global" },
  ko: { name: "韓国語", images: "localized", script: /[\uac00-\ud7a3]/ },
} as const satisfies Record<string, { name: string; images: "localized" | "global"; script?: RegExp }>;

export type ListingLang = keyof typeof STORE_LANGS;

export const isListingLang = (v: string): v is ListingLang => Object.hasOwn(STORE_LANGS, v);

/** その言語の掲載内容の md(リポジトリの直下から) */
export const listingFile = (lang: ListingLang): string => (lang === "ja" ? "extension/store/listing.md" : `extension/store/${lang}/listing.md`);

export type SubmitStep = { lang: ListingLang; what: "text" | "images" | "privacy"; name: string };

/**
 * submit の手順。英語 → 日本語 → そのほかの言語(一覧の順)。そのほかの言語が最後なのは、「編集中の言語」にまだ無くて止まっても、
 * 英語と日本語は入れ終わっているようにするため。
 * プライバシー(日本語の md。言語ごとでない)はいちばん最後。途中でプライバシーへ移ると、「ストアの掲載情報」へ戻った直後に
 * 「下書きとして保存する」が押せるままになり、次の言語へ切り替えられずに止まる(2026-12-24 実機)。掲載情報を全部入れてから、1 回だけ移る
 */
export function submitPlan(): SubmitStep[] {
  const others = (Object.keys(STORE_LANGS) as ListingLang[]).filter((l) => l !== "ja" && l !== "en");
  const pair = (lang: ListingLang): SubmitStep[] => [
    { lang, what: "text", name: `${STORE_LANGS[lang].name}の説明` },
    { lang, what: "images", name: `${STORE_LANGS[lang].name}のスクリーンショット` },
  ];
  return [
    ...pair("en"),
    { lang: "ja", what: "images", name: "日本語の画像" },
    { lang: "ja", what: "text", name: "日本語の掲載情報" },
    ...others.flatMap(pair),
    { lang: "ja", what: "privacy", name: "プライバシー" },
  ];
}

/** かな(ひらがな・カタカナ)が入っているか。英語・韓国語の欄に日本語の説明が残っていないかを見る */
export const KANA = /[\u3040-\u30ff]/;

/**
 * extension/store/<言語>/listing.md(英語・韓国語の掲載内容)から、その言語の「ストアの掲載情報」に入れる内容を取り出す(#383)。
 * 言語ごとに入れる文字は「説明」だけ(概要は manifest の説明でダッシュボードでは直せない。カテゴリ・URL・プライバシーの画面は言語ごとでない)。
 * 説明に日本語(かな)が残っていたら止める(貼り間違いを入れないため)
 */
export function parseListingOther(md: string, lang: Exclude<ListingLang, "ja">): StoreListing {
  const value = codeBlock(section(sections(md), "詳細な説明"));
  if (!value.trim()) throw new Error(`${lang}/listing.md の「詳細な説明」が空です`);
  if (KANA.test(value)) throw new Error(`${lang}/listing.md の「詳細な説明」に日本語(かな)が入っています`);
  const { name, script }: { name: string; script?: RegExp } = STORE_LANGS[lang];
  if (script && !script.test(value)) throw new Error(`${lang}/listing.md の「詳細な説明」に${name}の文字がありません`);
  return { pages: { listing: [{ label: "説明", type: "text" as const, value }], privacy: [] } };
}
