// YouTube の字幕・翻訳で選べる言語の、言語コードと YouTube Studio の画面に出る名前。
// - md の youtube_subtitles_<コード>・youtube_title_<コード>・youtube_<コード>、字幕ファイルの名前の言語コード(clip.ar.srt の ar)に使う
// - コードの大文字小文字は区別しない(pt-BR・pt-br・pt_BR は同じ)。地域付きのコード(pt-BR)が無ければ、地域を外したコード(pt)として読む
// - 名前は Studio の画面が日本語のときの名前(ja)と英語のときの名前(en)。Studio の表記が揺れる言語は aliases にほかの名前も持つ
// - 一覧は YouTube の言語の一覧(Studio の「言語を追加」)の主なもの。ここに無い言語は youtube_subtitles・youtube_translations に、画面に出る名前で書ける

export type YoutubeLanguage = { ja: string; en: string; aliases?: readonly string[] };

export const YOUTUBE_LANGUAGES: Readonly<Record<string, YoutubeLanguage>> = {
  af: { ja: "アフリカーンス語", en: "Afrikaans" },
  ak: { ja: "アカン語", en: "Akan" },
  am: { ja: "アムハラ語", en: "Amharic" },
  ar: { ja: "アラビア語", en: "Arabic" },
  as: { ja: "アッサム語", en: "Assamese" },
  ay: { ja: "アイマラ語", en: "Aymara" },
  az: { ja: "アゼルバイジャン語", en: "Azerbaijani" },
  be: { ja: "ベラルーシ語", en: "Belarusian" },
  bg: { ja: "ブルガリア語", en: "Bulgarian" },
  bho: { ja: "ボージュプリー語", en: "Bhojpuri" },
  bn: { ja: "ベンガル語", en: "Bengali", aliases: ["Bangla"] },
  bo: { ja: "チベット語", en: "Tibetan" },
  bs: { ja: "ボスニア語", en: "Bosnian" },
  ca: { ja: "カタロニア語", en: "Catalan", aliases: ["カタルーニャ語"] },
  ceb: { ja: "セブアノ語", en: "Cebuano" },
  co: { ja: "コルシカ語", en: "Corsican" },
  cs: { ja: "チェコ語", en: "Czech" },
  cy: { ja: "ウェールズ語", en: "Welsh" },
  da: { ja: "デンマーク語", en: "Danish" },
  de: { ja: "ドイツ語", en: "German" },
  "de-AT": { ja: "ドイツ語（オーストリア）", en: "German (Austria)" },
  "de-CH": { ja: "ドイツ語（スイス）", en: "German (Switzerland)" },
  dv: { ja: "ディベヒ語", en: "Divehi", aliases: ["Dhivehi"] },
  ee: { ja: "エウェ語", en: "Ewe" },
  el: { ja: "ギリシャ語", en: "Greek" },
  en: { ja: "英語", en: "English" },
  "en-AU": { ja: "英語（オーストラリア）", en: "English (Australia)" },
  "en-CA": { ja: "英語（カナダ）", en: "English (Canada)" },
  "en-GB": { ja: "英語（イギリス）", en: "English (United Kingdom)", aliases: ["English (UK)"] },
  "en-IE": { ja: "英語（アイルランド）", en: "English (Ireland)" },
  "en-IN": { ja: "英語（インド）", en: "English (India)" },
  "en-US": { ja: "英語（アメリカ）", en: "English (United States)", aliases: ["英語（米国）", "英語（アメリカ合衆国）", "English (US)"] },
  eo: { ja: "エスペラント語", en: "Esperanto" },
  es: { ja: "スペイン語", en: "Spanish" },
  "es-419": { ja: "スペイン語（ラテンアメリカ）", en: "Spanish (Latin America)", aliases: ["スペイン語（中南米）"] },
  "es-ES": { ja: "スペイン語（スペイン）", en: "Spanish (Spain)" },
  "es-MX": { ja: "スペイン語（メキシコ）", en: "Spanish (Mexico)" },
  "es-US": { ja: "スペイン語（アメリカ）", en: "Spanish (United States)", aliases: ["スペイン語（米国）", "スペイン語（アメリカ合衆国）"] },
  et: { ja: "エストニア語", en: "Estonian" },
  eu: { ja: "バスク語", en: "Basque" },
  fa: { ja: "ペルシャ語", en: "Persian", aliases: ["ペルシア語"] },
  ff: { ja: "フラ語", en: "Fulah", aliases: ["Fula"] },
  fi: { ja: "フィンランド語", en: "Finnish" },
  fil: { ja: "フィリピノ語", en: "Filipino", aliases: ["フィリピン語"] },
  fo: { ja: "フェロー語", en: "Faroese" },
  fr: { ja: "フランス語", en: "French" },
  "fr-BE": { ja: "フランス語（ベルギー）", en: "French (Belgium)" },
  "fr-CA": { ja: "フランス語（カナダ）", en: "French (Canada)" },
  "fr-CH": { ja: "フランス語（スイス）", en: "French (Switzerland)" },
  "fr-FR": { ja: "フランス語（フランス）", en: "French (France)" },
  fy: { ja: "西フリジア語", en: "Western Frisian", aliases: ["フリジア語", "Frisian"] },
  ga: { ja: "アイルランド語", en: "Irish" },
  gd: { ja: "スコットランド・ゲール語", en: "Scottish Gaelic" },
  gl: { ja: "ガリシア語", en: "Galician" },
  gn: { ja: "グアラニー語", en: "Guarani" },
  gu: { ja: "グジャラート語", en: "Gujarati" },
  ha: { ja: "ハウサ語", en: "Hausa" },
  haw: { ja: "ハワイ語", en: "Hawaiian" },
  he: { ja: "ヘブライ語", en: "Hebrew" },
  hi: { ja: "ヒンディー語", en: "Hindi" },
  hmn: { ja: "モン語", en: "Hmong" },
  hr: { ja: "クロアチア語", en: "Croatian" },
  ht: { ja: "ハイチ語", en: "Haitian Creole", aliases: ["ハイチ・クレオール語"] },
  hu: { ja: "ハンガリー語", en: "Hungarian" },
  hy: { ja: "アルメニア語", en: "Armenian" },
  id: { ja: "インドネシア語", en: "Indonesian" },
  ig: { ja: "イボ語", en: "Igbo" },
  is: { ja: "アイスランド語", en: "Icelandic" },
  it: { ja: "イタリア語", en: "Italian" },
  iu: { ja: "イヌクティトット語", en: "Inuktitut" },
  ja: { ja: "日本語", en: "Japanese" },
  jv: { ja: "ジャワ語", en: "Javanese" },
  ka: { ja: "ジョージア語", en: "Georgian", aliases: ["グルジア語"] },
  kk: { ja: "カザフ語", en: "Kazakh" },
  km: { ja: "クメール語", en: "Khmer" },
  kn: { ja: "カンナダ語", en: "Kannada" },
  ko: { ja: "韓国語", en: "Korean" },
  ku: { ja: "クルド語", en: "Kurdish" },
  ky: { ja: "キルギス語", en: "Kyrgyz" },
  la: { ja: "ラテン語", en: "Latin" },
  lb: { ja: "ルクセンブルク語", en: "Luxembourgish" },
  lg: { ja: "ガンダ語", en: "Ganda", aliases: ["Luganda"] },
  ln: { ja: "リンガラ語", en: "Lingala" },
  lo: { ja: "ラオ語", en: "Lao" },
  lt: { ja: "リトアニア語", en: "Lithuanian" },
  lv: { ja: "ラトビア語", en: "Latvian" },
  mai: { ja: "マイティリー語", en: "Maithili" },
  mg: { ja: "マダガスカル語", en: "Malagasy" },
  mi: { ja: "マオリ語", en: "Maori", aliases: ["Māori"] },
  mk: { ja: "マケドニア語", en: "Macedonian" },
  ml: { ja: "マラヤーラム語", en: "Malayalam" },
  mn: { ja: "モンゴル語", en: "Mongolian" },
  mr: { ja: "マラーティー語", en: "Marathi" },
  ms: { ja: "マレー語", en: "Malay" },
  mt: { ja: "マルタ語", en: "Maltese" },
  my: { ja: "ミャンマー語", en: "Burmese", aliases: ["ビルマ語", "Myanmar (Burmese)"] },
  ne: { ja: "ネパール語", en: "Nepali" },
  nl: { ja: "オランダ語", en: "Dutch" },
  "nl-BE": { ja: "オランダ語（ベルギー）", en: "Dutch (Belgium)", aliases: ["フラマン語", "Flemish"] },
  no: { ja: "ノルウェー語", en: "Norwegian", aliases: ["ノルウェー語（ブークモール）", "Norwegian Bokmål"] },
  nb: { ja: "ノルウェー語（ブークモール）", en: "Norwegian Bokmål" },
  nn: { ja: "ノルウェー語（ニーノシュク）", en: "Norwegian Nynorsk" },
  ny: { ja: "ニャンジャ語", en: "Chichewa", aliases: ["Nyanja"] },
  oc: { ja: "オック語", en: "Occitan" },
  om: { ja: "オロモ語", en: "Oromo" },
  or: { ja: "オディア語", en: "Odia", aliases: ["オリヤー語", "Oriya"] },
  pa: { ja: "パンジャブ語", en: "Punjabi" },
  pl: { ja: "ポーランド語", en: "Polish" },
  ps: { ja: "パシュトゥー語", en: "Pashto" },
  pt: { ja: "ポルトガル語", en: "Portuguese" },
  "pt-BR": { ja: "ポルトガル語（ブラジル）", en: "Portuguese (Brazil)" },
  "pt-PT": { ja: "ポルトガル語（ポルトガル）", en: "Portuguese (Portugal)" },
  qu: { ja: "ケチュア語", en: "Quechua" },
  rm: { ja: "ロマンシュ語", en: "Romansh" },
  ro: { ja: "ルーマニア語", en: "Romanian" },
  ru: { ja: "ロシア語", en: "Russian" },
  rw: { ja: "キニアルワンダ語", en: "Kinyarwanda" },
  sa: { ja: "サンスクリット語", en: "Sanskrit" },
  sd: { ja: "シンド語", en: "Sindhi" },
  si: { ja: "シンハラ語", en: "Sinhala" },
  sk: { ja: "スロバキア語", en: "Slovak" },
  sl: { ja: "スロベニア語", en: "Slovenian" },
  sm: { ja: "サモア語", en: "Samoan" },
  sn: { ja: "ショナ語", en: "Shona" },
  so: { ja: "ソマリ語", en: "Somali" },
  sq: { ja: "アルバニア語", en: "Albanian" },
  sr: { ja: "セルビア語", en: "Serbian" },
  st: { ja: "南部ソト語", en: "Southern Sotho", aliases: ["ソト語", "Sesotho"] },
  su: { ja: "スンダ語", en: "Sundanese" },
  sv: { ja: "スウェーデン語", en: "Swedish" },
  sw: { ja: "スワヒリ語", en: "Swahili" },
  ta: { ja: "タミル語", en: "Tamil" },
  te: { ja: "テルグ語", en: "Telugu" },
  tg: { ja: "タジク語", en: "Tajik" },
  th: { ja: "タイ語", en: "Thai" },
  ti: { ja: "ティグリニア語", en: "Tigrinya" },
  tk: { ja: "トルクメン語", en: "Turkmen" },
  tn: { ja: "ツワナ語", en: "Tswana" },
  tr: { ja: "トルコ語", en: "Turkish" },
  ts: { ja: "ツォンガ語", en: "Tsonga" },
  tt: { ja: "タタール語", en: "Tatar" },
  ug: { ja: "ウイグル語", en: "Uyghur" },
  uk: { ja: "ウクライナ語", en: "Ukrainian" },
  ur: { ja: "ウルドゥー語", en: "Urdu" },
  uz: { ja: "ウズベク語", en: "Uzbek" },
  vi: { ja: "ベトナム語", en: "Vietnamese" },
  wo: { ja: "ウォロフ語", en: "Wolof" },
  xh: { ja: "コサ語", en: "Xhosa" },
  yi: { ja: "イディッシュ語", en: "Yiddish" },
  yo: { ja: "ヨルバ語", en: "Yoruba" },
  yue: { ja: "広東語", en: "Cantonese" },
  zh: { ja: "中国語", en: "Chinese" },
  "zh-Hans": { ja: "中国語（簡体）", en: "Chinese (Simplified)", aliases: ["中国語（簡体字）"] },
  "zh-Hant": { ja: "中国語（繁体）", en: "Chinese (Traditional)", aliases: ["中国語（繁体字）"] },
  "zh-CN": { ja: "中国語（中国）", en: "Chinese (China)" },
  "zh-HK": { ja: "中国語（香港）", en: "Chinese (Hong Kong)" },
  "zh-TW": { ja: "中国語（台湾）", en: "Chinese (Taiwan)" },
  zu: { ja: "ズールー語", en: "Zulu" },
};

/** 言語コードの形(ar・fil・pt-BR・es-419・zh-Hans。区切りは - か _) */
const TAG = /^([a-z]{2,3})(?:[-_]([a-z0-9]{2,4}))?$/i;

const BY_LOWER = new Map(Object.keys(YOUTUBE_LANGUAGES).map((code) => [code.toLowerCase(), code]));

/**
 * 書いてある言語コード(大文字小文字・- と _ は区別しない)を、一覧のコードにする。
 * 地域付きのコードが一覧に無ければ、地域を外したコードにする(de-DE → de)。知らないコードなら undefined
 */
export function youtubeLanguageCode(tag: string): string | undefined {
  const m = TAG.exec(tag.trim());
  if (!m) return undefined;
  const primary = m[1]!.toLowerCase();
  if (m[2]) {
    const full = BY_LOWER.get(`${primary}-${m[2].toLowerCase()}`);
    if (full) return full;
  }
  return BY_LOWER.get(primary);
}

/** 言語の、Studio に出るすべての名前(日本語の画面・英語の画面・ほかの表記) */
export function youtubeLanguageNames(l: YoutubeLanguage): string[] {
  return [l.ja, l.en, ...(l.aliases ?? [])];
}

/**
 * front matter の、prefix の後ろが言語コードのキー(youtube_subtitles_ja・youtube_subtitles_pt-BR など)を読む。
 * コード → 値(書いた順。同じ言語のキーが 2 つあれば先のもの)
 */
export function readLanguageKeys(obj: Record<string, unknown>, prefix: string): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const lower = prefix.toLowerCase();
  for (const [key, value] of Object.entries(obj)) {
    if (!key.toLowerCase().startsWith(lower)) continue;
    const code = youtubeLanguageCode(key.slice(prefix.length));
    if (code && !out.has(code)) out.set(code, value);
  }
  return out;
}
