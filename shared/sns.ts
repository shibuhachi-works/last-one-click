// ショート動画の投稿(#258)。md に書いた、サービスごとのキャプションを、開いている投稿画面の欄に入れる。
// - 動画は人が各サービスの画面で選ぶ。拡張は文字だけを入れる(2026-11-30 の決定。動画は大きく、今の渡し方では渡せないため)
// - 「ポストする」「投稿」「公開」は押さない。欄に入れる関数(fillSnsFields)はクリックをしない
// - タグ・ラジオボタンなどの設定(SnsService.settings)は、extension/src/sns-settings.ts が safeClick を通して入れる。押すのは md で選んだラジオボタンだけ
// - ツールバーのアイコンを押したタブにだけ、activeTab で 1 回動かす(ホストの権限は増やさない)
// - サービスごとの欄(セレクタ)は shared/sns-<サービス>.ts に書き、shared/sns-services.ts で並べる

import type { SnsOpenUrl } from "./sns-open-url.js";
import { getUiLang, listSep, t } from "./messages";
import { YOUTUBE_LANGUAGES, youtubeLanguageCode, youtubeLanguageNames, type YoutubeLanguage } from "./youtube-languages";

/** md の front matter で、サービスのキャプションに使う項目の名前(note には入れない) */
export const SNS_FRONT_MATTER_KEYS = [
  "x",
  // X の投票(選択肢 2〜4 個)と期間(1d・2h30m・30m など)。投稿の画面の「投票を追加」で開いた欄に入れる(shared/sns-x.ts)
  "x_poll",
  "x_poll_duration",
  "threads",
  // Threads のアンケート(選択肢 2〜4 個)。投稿の画面の「アンケートを追加」で開いた欄に入れる(shared/sns-threads.ts)
  "threads_poll",
  // Bluesky の投稿の文(shared/sns-bluesky.ts)
  "bluesky",
  "youtube_title",
  "youtube",
  "youtube_tags",
  "youtube_kids",
  "youtube_age_restriction",
  "youtube_paid_promotion",
  "youtube_ai",
  "youtube_remix",
  "youtube_playlists",
  "youtube_thumbnail",
  // 動画の言語(言語コードか、Studio に出る言語の名前)。「詳細」の「すべて表示」の「言語と字幕の認定」の「動画の言語」で選ぶ
  "youtube_language",
  // 関連動画(動画のタイトルか URL)。「詳細」ではなく、アップロードの「動画の要素」で入れる(shared/sns-youtube-steps.ts)
  "youtube_related",
  "instagram",
  "instagram_ai_label",
  "instagram_hide_likes",
  "instagram_comments_off",
  "instagram_ratio",
  "instagram_cover",
  "tiktok",
  "tiktok_allow_comments",
  "tiktok_allow_reuse",
  "tiktok_allow_remix",
  "tiktok_ai_label",
  "tiktok_age_restriction",
  "tiktok_disclose",
  "tiktok_your_brand",
  // ニコニコ動画の動画タイトルと動画説明文(shared/sns-niconico.ts)
  "niconico_title",
  "niconico",
  "niconico_genre",
  "niconico_series",
  // 追加の対応先と同じサイトの、短い投稿の文(shared/sns-extra-post.ts)
  "extra_post",
] as const;
export type SnsFrontMatterKey = (typeof SNS_FRONT_MATTER_KEYS)[number];

/** 投稿画面の欄 1 つ */
export type SnsField = {
  /** front matter の項目の名前 */
  key: SnsFrontMatterKey;
  /** ポップアップの知らせに出す、欄の名前(「キャプション」「タイトル」など) */
  label: string;
  /** ブラウザの表示言語が日本語以外のときに出す名前(英語の画面に出る名前)。無ければ label */
  labelEn?: string;
  /**
   * 欄のセレクタ。上から順に試し、当たったものを使う。当たった要素が書ける欄(contenteditable・input・textarea)でなければ、その中の書ける欄を使う。
   * 画面が変わって当たらなくなったら、ここに足す(古いものは消さない)
   */
  selectors: string[];
  /**
   * 欄にもう文字があっても入れ替えるか。サービスが動画のファイル名などを先に入れる欄(YouTube のタイトルなど)だけ true。
   * 書かなければ、文字のある欄は消さずに止める(人が書いた文を消さない)
   */
  replace?: boolean;
};

/**
 * 投稿画面に出ているログイン中のアカウントの読み方(SnsService.account)。セレクタは上から試し、当たったものを使う。
 * - name: 名前の文字を読む要素
 * - icon: アイコンの img(src が https のときだけ出す)
 * - nameFromIconAlt: name で読めなかったとき、アイコンの alt の末尾からこの文字を外して名前にする(「〜のプロフィール写真」)
 * - nameFromAttr: name で読めなかったとき、要素の属性の値から名前を取る(stripPrefix はその前の決まった文字。X の data-testid="UserAvatar-Container-<ユーザー名>")
 * - nameFromJson: それでも無ければ、ページに埋め込まれた JSON(script の中身)の中から、keys をすべて持つ最初のものを探し、keys[0] の値を名前にする(TikTok Studio のログイン中のユーザー)
 * - fromJsonEntry: それでも名前かアイコンが無ければ、ページに埋め込まれた JSON(script の中身)から、先頭が entry の配列 [entry, …, { data: {…} }] を探し、
 *   その data の中だけから nameKey・iconKey の値を読む(Instagram の「PolarisViewer」= ログイン中の本人の情報。data が無い・項目が無いときは読まない。
 *   ほかのところにある、ほかの人の情報は使わない)
 * - fromJsonObject: それでも名前かアイコンが無ければ、ページに埋め込まれた JSON から、名前が key の項目(中に nameKey を持つもの)を探し、その中だけから nameKey・iconKey を読む
 *   (Threads の「viewer」= ログイン中の本人の情報。ほかのところにある、ほかの人の情報は使わない)
 * - namePrefix: 名前の前に付ける文字(ユーザー名に「@」など)
 * - skipOnPaths: ページの道筋(location.pathname)が paths(正規表現)のどれかに当たるときは、selectors に挙げたセレクタを name・icon で使わない
 *   (YouTube Studio の動画のページでは、左の欄がチャンネルではなく動画の欄になり、#entity-name が動画のタイトル・画像が動画のサムネイルになる)
 * - nameNotSameAs: name で読んだ名前が、これらの要素の文字と同じなら使わない(動画のタイトルの欄などを、アカウントの名前として出さないため)
 * - fromCallArg: それでも名前が無ければ、ページに埋め込まれた script の中から marker を含むものを探し、その中の呼び出しに渡している
 *   JSON の { … } を読み、nameKey の値を名前にする。idKey の値が、ほかの script にある「"sameIdAs":"…"」の値と同じときだけ使う
 *   (YouTube Studio は、開いているチャンネルの情報 { channelId, title } を chunkedPrefetchResolvers[…].resolve({…}) で渡し、
 *   ytcfg の CHANNEL_ID に開いているチャンネルの ID を入れている。動画のページでも、チャンネル名はここにある)
 */
export type SnsAccountSpec = {
  name?: string[];
  icon?: string[];
  nameFromIconAlt?: string[];
  nameFromAttr?: { selector: string; attr: string; stripPrefix?: string };
  nameFromJson?: { selector: string; keys: string[] };
  fromJsonEntry?: { selector: string; entry: string; nameKey: string; iconKey?: string };
  fromJsonObject?: { selector: string; key: string; nameKey: string; iconKey?: string };
  namePrefix?: string;
  skipOnPaths?: { paths: string[]; selectors: string[] };
  nameNotSameAs?: string[];
  fromCallArg?: { selector: string; marker: string; nameKey: string; idKey: string; sameIdAs: string };
};

/** 読めたアカウント。どちらも無ければ null */
export type SnsAccount = { name?: string; iconUrl?: string };

/**
 * 今のタブの画面から、ログイン中のアカウントの名前とアイコンを読む。ページに入れて 1 回だけ動かすので、import を使わずこの中で完結させる。
 * 読むだけで、押さない・書き換えない・保存しない
 */
export function readSnsAccount(spec: SnsAccountSpec): SnsAccount | null {
  // このページで使わないセレクタ(skipOnPaths)
  const skip = new Set<string>();
  if (spec.skipOnPaths) {
    const path = location.pathname;
    const hit = spec.skipOnPaths.paths.some((p) => {
      try {
        return new RegExp(p).test(path);
      } catch {
        return false;
      }
    });
    if (hit) for (const s of spec.skipOnPaths.selectors) skip.add(s);
  }
  const first = (selectors: string[] | undefined): Element | null => {
    for (const s of selectors ?? []) {
      if (skip.has(s)) continue;
      try {
        const el = document.querySelector(s);
        if (el) return el;
      } catch {
        // 読めないセレクタは飛ばす
      }
    }
    return null;
  };
  const clean = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  let name = clean(first(spec.name)?.textContent);
  // 動画のタイトルなど、アカウントではない欄と同じ文字なら使わない
  if (name && spec.nameNotSameAs) {
    for (const s of spec.nameNotSameAs) {
      let same = false;
      try {
        same = Array.from(document.querySelectorAll(s)).some((el) => clean(el.textContent) === name);
      } catch {
        // 読めないセレクタは飛ばす
      }
      if (same) {
        name = "";
        break;
      }
    }
  }
  if (!name && spec.nameFromAttr) {
    const v = first([spec.nameFromAttr.selector])?.getAttribute(spec.nameFromAttr.attr) ?? "";
    const pre = spec.nameFromAttr.stripPrefix ?? "";
    if (v.startsWith(pre) && v.length > pre.length) name = clean(v.slice(pre.length));
  }
  if (!name && spec.nameFromJson) {
    const { keys } = spec.nameFromJson;
    // 保存した TikTok Studio の画面では、JSON の「"」が「&quot;」と書かれていた。そのまま読めなければ、よく使う文字の書き方を戻して読む
    const raw = first([spec.nameFromJson.selector])?.textContent ?? "null";
    const unescape = (t: string) =>
      t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    let data: unknown = null;
    for (const t of [raw, unescape(raw)]) {
      try {
        data = JSON.parse(t);
        break;
      } catch {
        data = null;
      }
    }
    // keys をすべて持つ最初のもの(深さ優先。深すぎるものは見ない)
    const find = (o: unknown, depth: number): Record<string, unknown> | null => {
      if (!o || typeof o !== "object" || depth > 8) return null;
      const r = o as Record<string, unknown>;
      if (keys.every((k) => k in r)) return r;
      for (const v of Object.values(r)) {
        const hit = find(v, depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    const hit = find(data, 0);
    const v = hit?.[keys[0]!];
    if (typeof v === "string") name = clean(v);
  }
  if (!name && spec.fromCallArg) {
    const f = spec.fromCallArg;
    const texts = Array.from(document.querySelectorAll(f.selector)).map((el) => el.textContent ?? "");
    // 開いているチャンネルの ID(見つからなければ、名前は読まない)
    let id = "";
    const idMark = `"${f.sameIdAs}"`;
    for (const text of texts) {
      const at = text.indexOf(idMark);
      if (at < 0) continue;
      const m = /^\s*:\s*"([^"\\]+)"/.exec(text.slice(at + idMark.length));
      if (m) {
        id = m[1]!;
        break;
      }
    }
    for (const text of id ? texts : []) {
      const at = text.indexOf(f.marker);
      if (at < 0) continue;
      // marker のあとの「({」から、最後の「})」までを、渡している JSON として読む
      const start = text.indexOf("({", at);
      const end = text.lastIndexOf("})");
      if (start < 0 || end < start) continue;
      let obj: unknown = null;
      try {
        obj = JSON.parse(text.slice(start + 1, end + 1));
      } catch {
        continue;
      }
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
      const r = obj as Record<string, unknown>;
      if (r[f.idKey] !== id) continue;
      const n = r[f.nameKey];
      if (typeof n === "string") name = clean(n);
      if (name) break;
    }
  }
  const icon = first(spec.icon);
  let iconUrl = icon instanceof HTMLImageElement && icon.src.startsWith("https://") ? icon.src : undefined;
  if (!name && icon instanceof HTMLImageElement) {
    const alt = icon.alt.trim();
    for (const suffix of spec.nameFromIconAlt ?? []) {
      if (alt.endsWith(suffix) && alt.length > suffix.length) {
        name = clean(alt.slice(0, -suffix.length));
        break;
      }
    }
  }
  if ((!name || !iconUrl) && spec.fromJsonEntry) {
    const f = spec.fromJsonEntry;
    // 先頭が entry の配列を探し、その中の { data: {…} } の data を返す(深さ優先。深すぎるものは見ない)
    const findData = (o: unknown, depth: number): Record<string, unknown> | null => {
      if (!o || typeof o !== "object" || depth > 12) return null;
      if (Array.isArray(o) && o[0] === f.entry) {
        for (const v of o.slice(1)) {
          const d = v && typeof v === "object" ? (v as Record<string, unknown>).data : null;
          if (d && typeof d === "object" && !Array.isArray(d)) return d as Record<string, unknown>;
        }
        return null;
      }
      for (const v of Object.values(o as Record<string, unknown>)) {
        const hit = findData(v, depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    for (const el of Array.from(document.querySelectorAll(f.selector))) {
      const text = el.textContent ?? "";
      // 目印の名前が無い script は読まない(大きい JSON をすべて読み解かないように)
      if (!text.includes(`"${f.entry}"`)) continue;
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        continue;
      }
      const data = findData(parsed, 0);
      if (!data) continue;
      const n = data[f.nameKey];
      if (!name && typeof n === "string") name = clean(n);
      const u = f.iconKey ? data[f.iconKey] : undefined;
      if (!iconUrl && typeof u === "string" && u.startsWith("https://")) iconUrl = u;
      break;
    }
  }
  if ((!name || !iconUrl) && spec.fromJsonObject) {
    const f = spec.fromJsonObject;
    // 名前が key の項目で、中に nameKey を持つものを探す(深さ優先。深すぎるものは見ない)
    const findObj = (o: unknown, depth: number): Record<string, unknown> | null => {
      if (!o || typeof o !== "object" || depth > 16) return null;
      const r = o as Record<string, unknown>;
      const v = Array.isArray(o) ? undefined : r[f.key];
      if (v && typeof v === "object" && !Array.isArray(v) && f.nameKey in (v as Record<string, unknown>)) return v as Record<string, unknown>;
      for (const c of Object.values(r)) {
        const hit = findObj(c, depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    for (const el of Array.from(document.querySelectorAll(f.selector))) {
      const text = el.textContent ?? "";
      if (!text.includes(`"${f.key}":`)) continue;
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        continue;
      }
      const obj = findObj(parsed, 0);
      if (!obj) continue;
      const n = obj[f.nameKey];
      if (!name && typeof n === "string") name = clean(n);
      const u = f.iconKey ? obj[f.iconKey] : undefined;
      if (!iconUrl && typeof u === "string" && u.startsWith("https://")) iconUrl = u;
      break;
    }
  }
  if (name && spec.namePrefix && !name.startsWith(spec.namePrefix)) name = spec.namePrefix + name;
  return name || iconUrl ? { ...(name ? { name } : {}), ...(iconUrl ? { iconUrl } : {}) } : null;
}

/** たたまれた設定を開くボタン(SnsService.expand) */
export type SnsExpand = { label: string; labelEn?: string; selectors: string[]; collapsedText: string[] };

/** 対応するサービス 1 つ */
/**
 * 投稿の画面を開くボタン。ready(投稿の画面の欄)が出ていなければ、buttons で当たって画面に出ているもののうち、
 * 文字か aria-label が text のどれかと同じもの(text が無ければ、当たったもの)を safeClick で 1 回押し、ready が出るまで待つ。dialogs(ほかのダイアログも含む)が開いていれば押さない
 */
export type SnsOpenPost = { ready: string[]; dialogs: string[]; buttons: string[]; text?: string[] };

export type SnsService = {
  id: string;
  /** ボタン・知らせに出す名前 */
  name: string;
  /**
   * サービスのイメージカラー(CSS の色か linear-gradient)。投稿画面に出す知らせ(バナー)の上の帯・たたんだときの枠・入れている途中の印に使う。
   * 結果の色(緑・赤など)は変えない。ロゴや画像は使わない
   */
  color: string;
  /** 投稿画面になりうるホスト(https だけ。www. 付きも同じに扱う) */
  hosts: string[];
  /** ホストのうち、ページの道筋がこれで始まるときだけ使う(同じホストにほかの画面もあるサービス)。無ければホストの全部 */
  pathPrefix?: string;
  /**
   * 普段は「入れる先」に出さない(今のタブがそのサービスのときだけ出す)。サービス名を公開の場所に出さないため、
   * 知らせの「不具合を報告」(GitHub の Issue に名前が入る)も付けない
   */
  unlisted?: boolean;
  fields: SnsField[];
  /** 人が押すボタンの名前(知らせに出す。拡張は押さない) */
  postLabel: string;
  /** ブラウザの表示言語が日本語以外のときに出す、人が押すボタンの名前(英語の画面に出る名前)。無ければ postLabel */
  postLabelEn?: string;
  /**
   * 入れ終えた知らせ(ok)を、最初からたたんで(右下の小さな印で)出す。知らせが投稿のボタン(postLabel)に重なって見えなくなるサービス(Threads)。
   * 入らなかった知らせ(error)はたたまない
   */
  resultCollapsed?: boolean;
  /**
   * 文字の欄のほかに入れる設定(タグ・ラジオボタン)。押す・選ぶ操作が要るので、ページの中では
   * extension/src/sns-settings.ts(safeClick を通す)で入れる。無ければ文字の欄だけ
   */
  settings?: SnsSetting[];
  /**
   * 設定がたたまれた所(YouTube の「すべて表示」・TikTok の「さらに表示」)にあるとき、開くボタン。
   * 設定を入れる前に、ボタンの文字が collapsedText のどれかなら(たたまれていれば)safeClick で 1 回押して開く。開いていれば押さない
   */
  expand?: SnsExpand;
  /** 投稿画面に出ているログイン中のアカウントの読み方(ポップアップに note と同じ形で出す。読めなければ出さない) */
  account?: SnsAccountSpec;
  /** 投稿の画面が開いていないときに、入れる前に拡張が開くためのボタン(Threads の「新しいスレッド」)。無ければ開かずに openHint で案内する */
  openPost?: SnsOpenPost;
  /** 投稿の画面が開いていないときに、同じタブで移って開く URL(X・Bluesky。shared/sns-open-url.ts)。openPost とはどちらか片方だけ */
  openUrl?: SnsOpenUrl;
  /** 欄が見つからないときに、開く画面を案内する文 */
  openHint: string;
  /** ブラウザの表示言語が日本語以外のときの openHint。無ければ openHint */
  openHintEn?: string;
  /** 文字数の上限(あれば、ポップアップに「約 N/上限」を出す。超えても止めない) */
  maxWeight?: number;
  /** 文字数の数え方(maxWeight があるとき)。書かなければ 1 文字 1 */
  weight?: (text: string) => number;
  /**
   * 投稿の画面が何段かに分かれていて、知らせ(バナー)の「次へ」で 1 段ずつ進めるサービス(Instagram の「切り取る」→「編集」→ キャプション)。
   * あれば、入れ始めたときに今の画面がどの段かを見分け、その段の項目だけを入れる(extension/src/lib/sns-steps-run.ts)
   */
  steps?: SnsSteps;
};

/** 段に分かれた投稿の画面の、段 1 つ(SnsService.steps) */
export type SnsScreen = {
  id: string;
  /** 知らせに出す段の名前(「切り取る」など) */
  label: string;
  /** ブラウザの表示言語が日本語以外のときに出す段の名前。無ければ label */
  labelEn?: string;
  /** その段の画面の見出し(scope の中の見出しの文字。日本語と英語)。どれかと同じなら、その段 */
  headings: string[];
  /** 見出しで決まらないとき、どれかが scope の中に出ていれば、その段 */
  selectors: string[];
  /** その段で入れる項目(fields・settings の key)。md に無いものは飛ばす */
  keys: SnsFrontMatterKey[];
  /** 最後の段(ここでは「次へ」を出さず、投稿のボタン(postLabel)を自分で押すよう知らせる) */
  last?: boolean;
};

/** 段に分かれた投稿の画面(SnsService.steps) */
export type SnsSteps = {
  /** 画面の入れ物(「作成」の dialog)。見出し・「次へ」はこの中だけで探す */
  scope: string[];
  /** 見出しの要素 */
  headingSelectors: string[];
  /** 段。後ろの段から順に見分ける */
  screens: SnsScreen[];
  /** 画面の「次へ」のボタン。selectors で当たったもののうち、文字(か aria-label)が text のどれかと同じもの */
  next: { selectors: string[]; text: string[] };
  /** 「次へ」を押すあいだ、さらに押さない文字(部分一致。投稿のボタンなど) */
  forbid: string[];
};

/**
 * 文字の欄のほかの設定 1 つ。
 * - choice: md の値(「はい」など)に合うラジオボタンを 1 つ押す。choices は 値 → そのボタンのセレクタ。
 *   aliases は、choices の値の別の書き方(英語など。choiceAliasKey の形)→ choices の値
 * - tags: タグの欄に、md の値(「,」区切りか [a, b])を 1 つずつ入れて確定する
 * - switch: オン・オフのスイッチ(チェックボックスも)。md の値が はい ならオン、いいえ ならオフにする(今と同じなら押さない)。
 *   スイッチに決まった名前が無いサービス(Instagram)向けに、selectors で当たったスイッチのうち、同じ段に rowText の文字があるものを選ぶ。
 *   absentIsOff: 前の設定がオフのときは出てこない欄(TikTok の「あなたのブランド」)。いいえ で欄が無ければ、オフになっているとみなす
 * - checklist: ボタン(trigger)で開くダイアログ(dialog)の、チェックボックスの一覧から、md に書いた名前(「,」区切りか [a, b])と
 *   同じ名前の項目にチェックを入れ、「完了」(done。ボタンの文字)を押して閉じる。もうチェックが入っていれば押さない。外すことはしない(YouTube の再生リスト)
 * - menu: ボタン(trigger)で開く選ぶ項目(scope の中の、文字が options の値のボタン)から、md の値の項目を 1 つ押す(Instagram の「切り取る」の比率)。
 *   項目がもう出ていれば trigger は押さない
 * - select: 押すと一覧が開く欄(role="combobox"。ニコニコのジャンル・シリーズ)から、md の値の項目を 1 つ選ぶ。欄に決まった名前が無いので、
 *   selectors で当たった欄のうち、同じ段の label の文字が rowText のものを使う。options があれば 値 → 項目の文字、無ければ md の値をそのまま項目の名前とみなす
 *   (人が作った一覧。シリーズ)。もう選ばれていれば押さず、一覧に無ければ選ばずに閉じて知らせる
 * - language: menu と同じく、ボタン(trigger)で開く項目から 1 つ押す。md の値は言語コード(ja・en・pt-BR など)か、Studio に出る言語の名前で、
 *   shared/youtube-languages.ts の一覧で引き、その言語の Studio に出る名前(日本語・英語の画面)の項目を押す(YouTube の「動画の言語」)
 * - poll: 投票(X の投票・Threads のアンケート)。選択肢の欄(inputs)が出ていなければ、開くボタン(trigger)を 1 回押し、md の選択肢(「,」区切りか [a, b])を
 *   上の欄から順に入れる。欄が足りなければ「選択肢を追加」(addChoice)を押す(Threads は、入れると次の欄が出る)。duration があれば、期間の
 *   プルダウン(select。日・時間・分)を md の期間に合わせる(押さずに値を変える)。選択肢は minChoices〜maxChoices 個、1 個 maxLength 文字まで
 * - image: ファイルを選ぶ欄(input type=file。隠れていてもよい)に、md に書いた場所の画像を入れる(YouTube のサムネイル)。
 *   クリックはしない(ファイルを選ぶ画面は開かない)。画像は、ポップアップが md と一緒に受け取った画像から探して渡す
 */
export type SnsSetting =
  | {
      key: SnsFrontMatterKey;
      label: string;
      labelEn?: string;
      kind: "choice";
      choices: Record<string, string[]>;
      aliases?: Record<string, string>;
      /** ボタンが隠れているとき(たたまれた枠の中)に、先に 1 回押して開くもの(YouTube の「年齢制限(詳細設定)」) */
      reveal?: string[];
    }
  | { key: SnsFrontMatterKey; label: string; labelEn?: string; kind: "tags"; selectors: string[] }
  | { key: SnsFrontMatterKey; label: string; labelEn?: string; kind: "switch"; selectors: string[]; rowText: string[]; absentIsOff?: boolean }
  | { key: SnsFrontMatterKey; label: string; labelEn?: string; kind: "checklist"; trigger: string[]; dialog: string[]; done: { selectors: string[]; text: string[] } }
  | { key: SnsFrontMatterKey; label: string; labelEn?: string; kind: "image"; selectors: string[] }
  | { key: SnsFrontMatterKey; label: string; labelEn?: string; kind: "language"; trigger: string[]; scope: string[] }
  | {
      key: SnsFrontMatterKey;
      label: string;
      labelEn?: string;
      kind: "poll";
      /** 投票の欄を開くボタン */
      trigger: string[];
      /** 選択肢の欄(上から順に入れる) */
      inputs: string[];
      /** 欄を 1 つ足すボタン(無いサービスは、入れると次の欄が出る) */
      addChoice?: string[];
      minChoices: number;
      maxChoices: number;
      maxLength: number;
      /** 期間。key の値(1d・2h30m など)を、日・時間・分のプルダウンに入れる */
      duration?: { key: SnsFrontMatterKey; days: string[]; hours: string[]; minutes: string[] };
    }
  | {
      key: SnsFrontMatterKey;
      label: string;
      labelEn?: string;
      kind: "menu";
      /** 選ぶ項目を出すボタン(項目が出ていなければ 1 回押す) */
      trigger: string[];
      /** 項目を探す入れ物(この中の、文字が同じボタン) */
      scope: string[];
      /** 値 → その項目のボタンの文字(日本語と英語) */
      options: Record<string, string[]>;
      aliases?: Record<string, string>;
    }
  | { key: SnsFrontMatterKey; label: string; labelEn?: string; kind: "select"; selectors: string[]; rowText: string[]; options?: Record<string, string[]>; aliases?: Record<string, string> };

/** 画像の欄に入れる画像(ポップアップが md の場所から読み、base64 にしてページに渡す) */
export type SnsImageFile = { name: string; mimeType: string; base64: string };

/** ページに渡す、設定 1 つ分の指示。invalid は md の値が choices に無いとき(ページでは何もしない) */
export type SnsSettingRequest =
  | { kind: "choice"; label: string; selectors: string[]; reveal?: string[] }
  | { kind: "tags"; label: string; selectors: string[]; tags: string[] }
  | { kind: "switch"; label: string; selectors: string[]; rowText: string[]; on: boolean; absentIsOff?: boolean }
  | { kind: "checklist"; label: string; trigger: string[]; dialog: string[]; done: { selectors: string[]; text: string[] }; names: string[] }
  /** path は md に書いた画像の場所。file はポップアップが見つけた画像(見つからなければ無い) */
  | { kind: "image"; label: string; selectors: string[]; path: string; file?: SnsImageFile }
  /**
   * texts は md で選んだ値の項目のボタンの文字(どれかと同じボタンを押す)。
   * ids は項目の test-id(YouTube の言語の一覧は、項目の test-id が言語コード)。あれば、文字より先に test-id が同じ項目を探す
   */
  | { kind: "menu"; label: string; trigger: string[]; scope: string[]; texts: string[]; ids?: string[] }
  /** texts は選ぶ項目の文字(どれかと同じ項目) */
  | { kind: "select"; label: string; selectors: string[]; rowText: string[]; texts: string[] }
  /** duration は分で数えた期間と、日・時間・分のプルダウン(md に期間が無ければ無い) */
  | {
      kind: "poll";
      label: string;
      trigger: string[];
      inputs: string[];
      addChoice?: string[];
      choices: string[];
      duration?: { minutes: number; days: string[]; hours: string[]; minuteSelectors: string[] };
    }
  /** 投票の選択肢の数・長さ、期間の書き方が合わない(ページでは何もしない) */
  | { kind: "badPoll"; label: string }
  | { kind: "invalid"; label: string };

/** 投票の期間の上限と下限(分。X は 5 分〜7 日) */
export const POLL_MIN_MINUTES = 5;
export const POLL_MAX_MINUTES = 7 * 24 * 60;

/**
 * 投票の期間(1d・2h30m・30m・1日・3時間・30分 など。組み合わせてよい)を分にする。書き方が違うか、5 分〜7 日の外なら undefined。
 * 単位の無い数は、日か時間か分からないので受けない
 */
export function parsePollDuration(value: string): number | undefined {
  const v = value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, "");
  if (!v) return undefined;
  const unit: Record<string, number> = { d: 1440, day: 1440, days: 1440, 日: 1440, h: 60, hour: 60, hours: 60, 時間: 60, m: 1, min: 1, mins: 1, minute: 1, minutes: 1, 分: 1 };
  const re = /(\d+)(days?|d|日|hours?|h|時間|minutes?|mins?|min|m|分)/gy;
  let total = 0;
  let pos = 0;
  for (let m = re.exec(v); m; m = re.exec(v)) {
    total += Number(m[1]) * unit[m[2]!]!;
    pos = re.lastIndex;
  }
  if (pos !== v.length || total < POLL_MIN_MINUTES || total > POLL_MAX_MINUTES) return undefined;
  return total;
}

/** はい・いいえの値の書き方のゆれを、choices の名前にそろえる(YAML の true/false・yes/no も受ける) */
export function normalizeChoice(value: string): string {
  const v = value.trim().normalize("NFKC").toLowerCase();
  if (["はい", "yes", "true", "y"].includes(v)) return "はい";
  if (["いいえ", "no", "false", "n"].includes(v)) return "いいえ";
  return value.trim();
}

/**
 * choices の別の書き方(aliases)を引くときの形。英語の値の大文字・小文字と、区切りの「_」「-」・空白のちがいをそろえる
 * (「Audio only」「audio_only」「audio-only」は同じ)
 */
export function choiceAliasKey(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

/** タグの値を 1 つずつに分ける(「,」「、」区切り・[a, b]・先頭の # を外す。空白は区切らない。タグに空白が入ることがあるため) */
export function splitTags(value: string): string[] {
  return splitNames(value)
    .map((t) => t.replace(/^#/, ""))
    .filter(Boolean);
}

/**
 * 名前の一覧(再生リストなど)。splitTags と同じに分けるが、先頭の # は名前の一部として残す。
 * md の front matter の配列(shared/article.ts が JSON の形で渡す)は、要素の中の「,」「、」で分けない
 */
export function splitNames(value: string): string[] {
  const t = value.trim();
  if (t.startsWith("[") && t.endsWith("]")) {
    try {
      const a: unknown = JSON.parse(t);
      if (Array.isArray(a) && a.every((x) => typeof x === "string")) return a.map((x) => x.trim()).filter(Boolean);
    } catch {
      // JSON でなければ、ふつうに分ける
    }
  }
  return value
    .trim()
    .replace(/^\[|\]$/g, "")
    .split(/[,、\n]+/)
    .map((t) => t.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1").trim())
    .filter(Boolean);
}

/**
 * md に書いた動画の言語(言語コードか、Studio に出る言語の名前。大文字・小文字・全角・半角と空白は問わない)を、一覧の言語にする。知らなければ undefined
 */
export function youtubeLanguageOf(value: string): YoutubeLanguage | undefined {
  const code = youtubeLanguageCodeOf(value);
  return code ? YOUTUBE_LANGUAGES[code] : undefined;
}

/** Studio の「動画の言語」の一覧の test-id が、一覧のコードと違う言語(2026-12-17 の実機: ヘブライ語は古いコードの iw) */
const STUDIO_LANGUAGE_IDS: Readonly<Record<string, readonly string[]>> = { he: ["iw"] };

/** youtubeLanguageOf と同じに引いた言語の、一覧のコード(ja・en-US など)。知らなければ undefined */
export function youtubeLanguageCodeOf(value: string): string | undefined {
  const v = value.normalize("NFKC").trim();
  const code = youtubeLanguageCode(v);
  if (code) return code;
  // Studio の名前は「英語 (イギリス)」、一覧は「英語（イギリス）」のように空白の有無が違うので、空白を除いて比べる
  const nameKey = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  const key = nameKey(v);
  return Object.entries(YOUTUBE_LANGUAGES).find(([, l]) => youtubeLanguageNames(l).some((n) => nameKey(n) === key))?.[0];
}

/** 入れる設定(md に値があるものだけ)。無ければ空 */
export function snsSettingRequests(
  service: SnsService,
  texts: Partial<Record<SnsFrontMatterKey, string>>,
): Array<{ setting: SnsSetting; request: SnsSettingRequest }> {
  return (service.settings ?? [])
    .filter((s) => (texts[s.key] ?? "").trim() !== "")
    .map((setting) => {
      const value = texts[setting.key]!;
      if (setting.kind === "tags") {
        return { setting, request: { kind: "tags", label: setting.label, selectors: setting.selectors, tags: splitTags(value) } };
      }
      if (setting.kind === "checklist") {
        return {
          setting,
          request: { kind: "checklist", label: setting.label, trigger: setting.trigger, dialog: setting.dialog, done: setting.done, names: splitNames(value) },
        };
      }
      if (setting.kind === "image") {
        return { setting, request: { kind: "image", label: setting.label, selectors: setting.selectors, path: value.trim() } };
      }
      if (setting.kind === "menu") {
        const v = value.trim().normalize("NFKC");
        const texts = setting.options[v] ?? setting.options[setting.aliases?.[choiceAliasKey(v)] ?? ""];
        return { setting, request: texts ? { kind: "menu", label: setting.label, trigger: setting.trigger, scope: setting.scope, texts } : { kind: "invalid", label: setting.label } };
      }
      if (setting.kind === "select") {
        const v = value.trim().normalize("NFKC");
        const texts = setting.options ? (setting.options[v] ?? setting.options[setting.aliases?.[choiceAliasKey(v)] ?? ""]) : [value.trim()];
        return { setting, request: texts ? { kind: "select", label: setting.label, selectors: setting.selectors, rowText: setting.rowText, texts } : { kind: "invalid", label: setting.label } };
      }
      if (setting.kind === "language") {
        const code = youtubeLanguageCodeOf(value);
        const lang = code ? YOUTUBE_LANGUAGES[code] : undefined;
        return {
          setting,
          request: lang
            ? { kind: "menu", label: setting.label, trigger: setting.trigger, scope: setting.scope, texts: youtubeLanguageNames(lang), ids: [code!, ...(STUDIO_LANGUAGE_IDS[code!] ?? [])] }
            : { kind: "invalid", label: setting.label },
        };
      }
      if (setting.kind === "poll") {
        const choices = splitNames(value);
        const tooLong = choices.some((c) => [...c].length > setting.maxLength);
        const durationText = setting.duration ? (texts[setting.duration.key] ?? "").trim() : "";
        const minutes = durationText ? parsePollDuration(durationText) : undefined;
        if (choices.length < setting.minChoices || choices.length > setting.maxChoices || tooLong || (durationText && minutes === undefined)) {
          return { setting, request: { kind: "badPoll", label: setting.label } };
        }
        const d = setting.duration;
        return {
          setting,
          request: {
            kind: "poll",
            label: setting.label,
            trigger: setting.trigger,
            inputs: setting.inputs,
            ...(setting.addChoice ? { addChoice: setting.addChoice } : {}),
            choices,
            ...(d && minutes !== undefined ? { duration: { minutes, days: d.days, hours: d.hours, minuteSelectors: d.minutes } } : {}),
          },
        };
      }
      if (setting.kind === "switch") {
        const v = normalizeChoice(value);
        return {
          setting,
          request:
            v === "はい" || v === "いいえ"
              ? { kind: "switch", label: setting.label, selectors: setting.selectors, rowText: setting.rowText, on: v === "はい", ...(setting.absentIsOff ? { absentIsOff: true } : {}) }
              : { kind: "invalid", label: setting.label },
        };
      }
      const v = normalizeChoice(value);
      const selectors = setting.choices[v] ?? setting.choices[setting.aliases?.[choiceAliasKey(v)] ?? ""];
      return {
        setting,
        request: selectors
          ? { kind: "choice", label: setting.label, selectors, ...(setting.reveal ? { reveal: setting.reveal } : {}) }
          : { kind: "invalid", label: setting.label },
      };
    });
}

/** 設定の知らせに出す、書ける値(choice は choices の名前、switch は はい・いいえ。tags は無し) */
export function settingChoices(setting: SnsSetting): Record<string, string[]> | undefined {
  if (setting.kind === "choice") return setting.choices;
  if (setting.kind === "switch") return { はい: [], いいえ: [] };
  if (setting.kind === "menu" || setting.kind === "select") return setting.options;
  // 言語は数が多いので、書き方の例だけを出す
  if (setting.kind === "language") return { "ja, en, pt-BR …": [] };
  return undefined;
}

/** URL がそのサービスのホストか(ページの中では何もしない。URL だけで見る) */
export function matchesService(service: Pick<SnsService, "hosts" | "pathPrefix">, url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && service.hosts.some((h) => u.hostname === h || u.hostname === `www.${h}`) && u.pathname.startsWith(service.pathPrefix ?? "/");
  } catch {
    return false;
  }
}

/**
 * 欄・設定 1 つの結果。missingItem は一覧(checklist)に md の名前の項目が無かった(ほかの名前には入れた)、
 * pressDone は一覧にチェックを入れたが「完了」で閉じられなかった(ダイアログは開いたまま)
 */
export type SnsFieldResult =
  | "filled"
  | "notFound"
  | "many"
  | "notEmpty"
  | "failed"
  | "invalid"
  | "missingItem"
  /** 1 つだけ選ぶ一覧(select)に、md の名前の項目が無かった(何も選んでいない) */
  | "noItem"
  | "pressDone"
  | "missingFile"
  | "wrongType"
  /** 投票の選択肢の数・長さ、期間の書き方が合わない */
  | "badPoll"
  /** 投票を開くボタンが押せない(X は画像・動画を付けた投稿に投票を付けられない) */
  | "pollDisabled";

/** 利用者が md・ファイル・欄を直せば済む結果か(拡張の不具合や画面の変化ではないもの) */
export function isUserFixable(result: SnsFieldResult): boolean {
  return ["notEmpty", "invalid", "missingItem", "noItem", "missingFile", "wrongType", "badPoll", "pollDisabled"].includes(result);
}

/** 入らなかったものが、どれも利用者が直せば済むものか(「不具合を報告」を出さない) */
export function onlyUserFixable(results: readonly SnsFieldResult[]): boolean {
  const bad = results.filter((r) => r !== "filled");
  return bad.length > 0 && bad.every(isUserFixable);
}

/** ページに渡す、欄 1 つ分の指示 */
export type SnsFillRequest = { selectors: string[]; text: string; replace: boolean };

/**
 * 開いている投稿画面の欄に、文字を入れる。chrome.scripting.executeScript で、関数の文字だけをページに渡して動かす
 * (外の変数・import を使わない)。クリックはしない。欄ごとに結果を返す。
 * - 欄が見つからなければ "notFound"、2 つ以上あれば(返信の欄と新しい投稿の欄など)どれか分からないので "many"。
 *   ただし、前に開いているダイアログ(aria-modal)の中の欄が 1 つだけなら、それに入れる(X の「ポストする」で開く画面の後ろに、ホームの上の欄が残るため)
 * - 欄に文字がもうあれば、replace でなければ消さずに "notEmpty"
 * - 書ける欄(contenteditable)には貼り付け(paste)で入れ、入らなければ insertText。input・textarea には値を入れて input を起こす。
 *   入ったかを確かめて "filled"、入らなければ "failed"
 */
export async function fillSnsFields(requests: SnsFillRequest[]): Promise<SnsFieldResult[]> {
  const results: SnsFieldResult[] = [];
  const norm = (s: string) => s.replace(/\s+/g, "");
  // 隠れた画面の中の欄(表示されていない・外側が透明か見えない)は、無いことにする。YouTube Studio は 1 つのページの中で画面を切り替え、
  // 「詳細」から「字幕」に移っても「詳細」の欄が隠れたまま残り、そこに入れていた(2026-12-09)。関数の外は使えないので、ここに書く
  // (extension/src/lib/sns-settings-fill.ts の hiddenPage と同じ)
  const hiddenPage = (el: Element) => {
    if (el.getClientRects().length === 0) return true;
    for (let p: Element | null = el.parentElement; p; p = p.parentElement ?? ((p.getRootNode() as ShadowRoot).host ?? null)) {
      const cs = getComputedStyle(p);
      if (cs.display === "none" || cs.opacity === "0") return true;
    }
    const v = el.parentElement ? getComputedStyle(el.parentElement).visibility : "visible";
    return v === "hidden" || v === "collapse";
  };
  for (const req of requests) {
    let target: HTMLElement | null = null;
    let many = false;
    for (const selector of req.selectors) {
      let found: Element[] = [];
      try {
        found = Array.from(document.querySelectorAll(selector));
      } catch {
        continue; // 書き方の誤ったセレクタは、当たらなかったことにする
      }
      // 当たった要素が書ける欄でなければ、その中の書ける欄
      const editors = found
        .map((el) =>
          (el as HTMLElement).isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "INPUT"
            ? el
            : el.querySelector('[contenteditable="true"], textarea, input[type="text"]'),
        )
        .filter((el, i, all): el is HTMLElement => el !== null && all.indexOf(el) === i)
        .filter((el) => !hiddenPage(el));
      // 2 つ以上あっても、前に開いているダイアログ(X の「ポストする」で開く画面など。後ろにホームの上の欄が残る)の中の欄が
      // 1 つだけなら、それに入れる。それでも決まらなければ、どれか分からないので止める
      if (editors.length > 1) {
        const inDialog = editors.filter((el) => el.closest('[aria-modal="true"], dialog[open]') !== null);
        if (inDialog.length === 1) {
          target = inDialog[0];
          break;
        }
        // 画面に出ている欄が 1 つだけなら、それに入れる。YouTube の言語の「タイトルと説明」のダイアログで、
        // 2 つ目の言語(アラビア語)を開くと、見えない欄も同じセレクタに当たって「2 つ以上」と止まっていた(2026-12-07)
        const visible = (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return false;
          const cv = (el as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility;
          return cv ? cv.call(el, { opacityProperty: true, visibilityProperty: true }) : true;
        };
        const shownEditors = editors.filter(visible);
        if (shownEditors.length === 1) {
          target = shownEditors[0];
          break;
        }
      }
      if (editors.length > 1) {
        many = true;
        break;
      }
      if (editors.length === 1) {
        target = editors[0];
        break;
      }
    }
    if (many) {
      results.push("many");
      continue;
    }
    if (!target) {
      results.push("notFound");
      continue;
    }
    const isInput = target.tagName === "TEXTAREA" || target.tagName === "INPUT";
    const read = () => (isInput ? (target as HTMLInputElement).value : (target!.textContent ?? ""));
    if (norm(read()) !== "" && !req.replace) {
      results.push("notEmpty");
      continue;
    }
    // 入ったかは文の全体で見る(先頭だけで見ると、入れ替える欄の今の文字が先頭を含むとき、入っていないのに入ったと見なす)。
    // 入れ替える欄は、欄の文字が丸ごと同じになったときだけ入ったと見なす
    const want = norm(req.text);
    const done = () => (req.replace ? norm(read()) === want : norm(read()).includes(want));
    target.focus();
    if (isInput) {
      const el = target as HTMLInputElement;
      // React などが値の変化に気づくように、元の setter で入れてから input を起こす
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, req.text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      results.push(done() ? "filled" : "failed");
      continue;
    }
    // 書ける欄: 入れ替えるときは中身を選び、そうでなければ最後にカーソルを置いて、貼り付ける
    // 選び方を変えたら、少し待ってから貼り付ける。Draft.js(TikTok など)は、選んだ範囲を selectionchange のあとで
    // 自分の中に写すので、すぐに貼り付けると前の位置(文の最後)に入り、入れ替えずに書き足してしまう
    const settle = async () => {
      document.dispatchEvent(new Event("selectionchange"));
      await new Promise((r) => setTimeout(r, 120));
    };
    // 中身を選ぶときは、欄そのもの(selectNodeContents)ではなく、最初の文字から最後の文字までを選ぶ。
    // Draft.js(TikTok)は、欄の要素を端にした選び方を自分の中の位置に写せず、前の位置(文の最後)のまま入れる。
    // 画面の文字は入れ替わって見えるのに、投稿すると先のファイル名が残っていた(2026-12-07)
    const selectContents = (collapseToEnd: boolean) => {
      const range = document.createRange();
      const walker = document.createTreeWalker(target!, NodeFilter.SHOW_TEXT);
      const texts: Text[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.length > 0) texts.push(n as Text);
      if (texts.length === 0) range.selectNodeContents(target!);
      else {
        range.setStart(texts[0], 0);
        range.setEnd(texts[texts.length - 1], texts[texts.length - 1].data.length);
      }
      if (collapseToEnd) range.collapse(false);
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(range);
      return s;
    };
    // Draft.js の欄(TikTok)を入れ替えるときは、先に Backspace・Delete のキーで中身を消して空にする。
    // Draft.js は、拡張が選んだ範囲を自分の中に写さないことがあり(実機の TikTok で、選んでも中の位置が文の最後のまま)、
    // そのまま貼り付けると、画面だけ入れ替わって中身は「ファイル名 + md の文」になり、投稿にファイル名が残った(2026-12-08)。
    // キーは Draft.js が自分で受けて、自分の中の位置から消す(消えたら画面も描き直す)ので、画面の文字が減るかで確かめられる
    if (req.replace && norm(read()) !== "" && (target.closest(".DraftEditor-root") || target.querySelector('[data-contents="true"]'))) {
      const press = (key: string, keyCode: number) => {
        // keyCode は作るときに渡す(拡張は別の世界で動くので、あとから足した値はページの側から見えない)
        target!.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true }));
      };
      // 画面の描き直しは、キーのすぐあとではなく少し遅れることがある(実機の TikTok では、1 文字消えたところで止まっていた。2026-12-08)。
      // 画面が変わるまで少し待ってから、次のキーを押す
      const changed = async (before: string) => {
        for (let t = 0; t < 25; t++) {
          await new Promise((r) => setTimeout(r, t === 0 ? 0 : 20));
          if (read() !== before) return true;
        }
        return false;
      };
      const limit = (target.textContent ?? "").length + 20;
      for (let i = 0; i < limit && norm(read()) !== ""; i++) {
        const before = read();
        press("Backspace", 8);
        if (await changed(before)) continue;
        press("Delete", 46); // 中の位置が文の頭にあるとき
        if (!(await changed(before))) break; // キーで消えない欄。下の、選んで入れ替える入れ方に任せる
      }
    }
    selectContents(!req.replace);
    await settle();
    // 待つあいだに人が書いた・ほかの呼び出しが入れたら、文字のある欄には入れない(入れ替える欄はそのまま入れ替える)
    if (!req.replace && norm(read()) !== "") {
      results.push(done() ? "filled" : "notEmpty");
      continue;
    }
    const before = norm(read());
    const dt = new DataTransfer();
    dt.setData("text/plain", req.text);
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    let ok = false;
    for (let i = 0; i < 10 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 100));
      ok = done() && norm(read()) !== before;
    }
    if (!ok && done()) ok = true; // 待つあいだに、同じ文がほかの呼び出しで入った(入れ替える欄は、もとから同じ文だったときも)
    if (!ok && !req.replace && norm(read()) !== before) {
      // 待つあいだに欄が変わった(人が書いた・続けて押した呼び出しが入れた)。重ねて入れない
      results.push("notEmpty");
      continue;
    }
    if (!ok) {
      // 貼り付けを受け取らない欄には、文字の入力として入れる(入れ替えるときは、選んだ中身ごと置き換わる)
      selectContents(!req.replace);
      await settle();
      // 待つあいだに、ほかの呼び出し(続けて押したとき)が入れていたら、重ねて入れない
      if (done() && (req.replace || norm(read()) !== before)) {
        results.push("filled");
        continue;
      }
      if (!req.replace && norm(read()) !== before) {
        results.push("notEmpty");
        continue;
      }
      // 待つあいだに、人がほかの欄を選んでいたら入れない(insertText は、今カーソルのある欄に入るため)
      const active = document.activeElement;
      const anchor = window.getSelection()?.anchorNode ?? null;
      if (!active || !(active === target || target.contains(active)) || !anchor || !target.contains(anchor)) {
        results.push("failed");
        continue;
      }
      // 入れ替える欄は、中身がまだすべて選ばれているかも見る(人が欄の中をクリックして選びが外れていたら、書き足しになるので入れない)。空の欄はカーソルだけでよい
      const sel2 = window.getSelection();
      if (req.replace && (!sel2 || (norm(read()) !== "" && (sel2.isCollapsed || norm(sel2.toString()) !== norm(read()))))) {
        results.push("failed");
        continue;
      }
      document.execCommand("insertText", false, req.text);
      for (let i = 0; i < 10 && !ok; i++) {
        await new Promise((r) => setTimeout(r, 100));
        ok = done();
      }
    }
    results.push(ok ? "filled" : "failed");
  }
  return results;
}

/** syncDraftText の結果。"synced": 中身を入れ替えた、"same": もとから同じ、"none": Draft.js の欄ではない(何もしない)、"failed": 入れ替えられない */
export type DraftSyncResult = "synced" | "same" | "none" | "failed";

/**
 * Draft.js の欄(TikTok のキャプション)の、欄が自分の中に持つ中身(editorState)を、入れたい文そのものにする。
 * ページの世界(world: "MAIN")で動かす(React の印は、拡張の世界からは見えない)。関数の文字だけを渡すので、外の変数・import を使わない。クリックはしない。
 * fillSnsFields は画面(DOM)に入れて確かめるが、実機の TikTok では、画面は md の文だけなのに、中身には先のファイル名が残り、
 * 下書き・投稿のキャプションが「ファイル名 + md の文」になった(2026-12-08。Console で中身と画面を見比べて分かった)。
 * 中身を欄の onChange で入れ替えると、画面も中身から描き直される
 */
export async function syncDraftText(requests: Array<{ selectors: string[]; text: string }>): Promise<DraftSyncResult[]> {
  // 中身の文は getPlainText で直接読めるので、文の中の空白・改行も比べる(改行の形と、最後の空白・改行だけをそろえる)
  const norm = (s: string) => s.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  type Fiber = { memoizedProps?: Record<string, unknown> | null; return?: Fiber | null; alternate?: Fiber | null; stateNode?: { current?: Fiber } | null };
  // DOM の印は、今の木(current)ではなく、前の描き直しの木(alternate)を指していることがある。
  // 根までたどり、根の current に着くほうを使う(React の findCurrentFiberUsingSlowPath と同じ考え)。分からなければそのまま
  const currentFiber = (f: Fiber): Fiber => {
    for (const c of [f, f.alternate]) {
      if (!c) continue;
      let r: Fiber = c;
      for (let i = 0; r.return && i < 10000; i++) r = r.return;
      if (r.stateNode?.current === r) return c;
    }
    return f;
  };
  type State = { getCurrentContent(): { getPlainText(): string; constructor: unknown }; constructor: unknown };
  const results: DraftSyncResult[] = [];
  for (const req of requests) {
    // 欄を探す(セレクタごとに、Draft.js の欄がちょうど 1 つ当たったものを使う。2 つ以上ならどれか分からないので触らない)
    let el: HTMLElement | null = null;
    for (const selector of req.selectors) {
      let found: Element[] = [];
      try {
        found = Array.from(document.querySelectorAll(selector));
      } catch {
        continue;
      }
      const editors = found
        .map((e) => ((e as HTMLElement).isContentEditable ? e : e.querySelector('[contenteditable="true"]')))
        .filter((e, i, all): e is HTMLElement => e !== null && all.indexOf(e) === i)
        .filter((e) => e.closest(".DraftEditor-root") !== null || e.querySelector('[data-contents="true"]') !== null);
      if (editors.length === 1) {
        el = editors[0];
        break;
      }
      if (editors.length > 1) break;
    }
    // React の印から、editorState と onChange を持つ部品(Draft.js の欄)を探す
    const editor = (): { state: State; onChange: (s: unknown) => void } | null => {
      if (!el) return null;
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
      if (!key) return null;
      const start = (el as unknown as Record<string, Fiber | undefined>)[key];
      for (let f = start ? currentFiber(start) : undefined; f; f = f.return ?? undefined) {
        const p = f.memoizedProps;
        const s = p?.editorState as State | undefined;
        if (s && typeof s.getCurrentContent === "function" && typeof p?.onChange === "function") return { state: s, onChange: p.onChange as (s: unknown) => void };
      }
      return null;
    };
    const first = editor();
    if (!first) {
      results.push("none");
      continue;
    }
    const want = norm(req.text);
    const model = () => {
      const e = editor();
      return e ? norm(e.state.getCurrentContent().getPlainText()) : null;
    };
    const put = (): boolean => {
      const e = editor();
      if (!e) return false;
      const ES = e.state.constructor as { push?: (s: unknown, c: unknown, t: string) => unknown; moveSelectionToEnd?: (s: unknown) => unknown };
      const CS = e.state.getCurrentContent().constructor as { createFromText?: (t: string) => unknown };
      if (typeof ES.push !== "function" || typeof CS.createFromText !== "function") return false;
      let next = ES.push(e.state, CS.createFromText(req.text), "insert-characters");
      if (typeof ES.moveSelectionToEnd === "function") next = ES.moveSelectionToEnd(next);
      e.onChange(next);
      return true;
    };
    // 入れ替えて、中身が md の文になるのを待つ。そのあと少し見ていて、ページがまた書き換えたら(ファイル名を足すなど)もう 1 回だけ入れ替える
    const settled = async () => {
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 100));
        if (model() === want) return true;
      }
      return false;
    };
    // もとから同じでも、ページがあとから書き換える(ファイル名を足すなど)ことがあるので、同じく少し見ている
    const same = model() === want;
    let ok = same || (put() && (await settled()));
    let changed = !same;
    if (ok) {
      await new Promise((r) => setTimeout(r, 700));
      if (model() !== want) {
        ok = put() && (await settled());
        changed = true;
      }
    }
    results.push(!ok ? "failed" : changed ? "synced" : "same");
  }
  return results;
}

/** 入れる欄(md に文があるものだけ)。無ければ空 */
export function snsRequests(service: SnsService, texts: Partial<Record<SnsFrontMatterKey, string>>): Array<{ field: SnsField; request: SnsFillRequest }> {
  return service.fields
    .filter((f) => (texts[f.key] ?? "").trim() !== "")
    .map((f) => ({ field: f, request: { selectors: f.selectors, text: texts[f.key]!, replace: f.replace === true } }));
}

/** 知らせに出す名前(欄・設定・段)。ブラウザの表示言語が日本語以外で、英語の名前があれば英語 */
export function shownLabel(x: { label: string; labelEn?: string }): string {
  return getUiLang() !== "ja" && x.labelEn ? x.labelEn : x.label;
}

/** 知らせに出す、人が押すボタンの名前 */
export function postLabelOf(service: Pick<SnsService, "postLabel" | "postLabelEn">): string {
  return getUiLang() !== "ja" && service.postLabelEn ? service.postLabelEn : service.postLabel;
}

/** 知らせに出す、開く画面の案内 */
export function openHintOf(service: Pick<SnsService, "openHint" | "openHintEn">): string {
  return getUiLang() !== "ja" && service.openHintEn ? service.openHintEn : service.openHint;
}

/** 知らせに出す、md に書ける値の並び(英語では はい・いいえ を yes・no と出す。md はどちらでも受ける) */
function choiceNames(choices: Record<string, string[]> | undefined): string {
  const en: Record<string, string> = { はい: "yes", いいえ: "no" };
  return Object.keys(choices ?? {})
    .map((k) => (getUiLang() !== "ja" ? (en[k] ?? k) : k))
    .join(listSep());
}

type ShownField = { label: string; labelEn?: string; choices?: Record<string, string[]> };

/** 入れられなかった項目の、知らせる文(「」で項目の名前を囲む) */
export function problemOf(f: ShownField, result: SnsFieldResult): string {
  const label = shownLabel(f);
  switch (result) {
    case "notFound":
      return t("sns_field_not_found", [label]);
    case "many":
      return t("sns_field_many", [label]);
    case "invalid":
      return t("sns_field_invalid", [label, choiceNames(f.choices)]);
    case "notEmpty":
      return t("sns_field_not_empty", [label]);
    case "missingItem":
      return t("sns_field_missing_item", [label]);
    case "noItem":
      return t("sns_field_no_item", [label]);
    case "missingFile":
      return t("sns_field_missing_file", [label]);
    case "wrongType":
      return t("sns_field_wrong_type", [label]);
    case "pressDone":
      return t("sns_field_press_done", [label]);
    case "badPoll":
      return t("sns_field_bad_poll", [label]);
    case "pollDisabled":
      return t("sns_field_poll_disabled", [label]);
    default:
      return t("sns_field_failed", [label]);
  }
}

/** 「詳細」に出す、項目 1 つの結果の行(✓ は入れた・⚠ は自分の操作が要る・✗ は入れられなかった) */
export function snsResultLine(f: ShownField, result: SnsFieldResult): string {
  if (result === "filled") return `✓ ${t("sns_field_filled", [shownLabel(f)])}`;
  return `${result === "pressDone" ? "⚠" : "✗"} ${problemOf(f, result)}`;
}

/** 名前を「」(英語は "")で囲んで並べる */
export function quotedList(labels: readonly string[]): string {
  return labels.map((l) => t("sns_quote", [l])).join(listSep());
}

/** fillSnsFields の結果を、ポップアップに出す文にする */
export function snsFillMessage(
  service: SnsService,
  fields: Array<Pick<SnsField, "label" | "labelEn"> & { choices?: Record<string, string[]> }>,
  results: SnsFieldResult[] | undefined,
): { text: string; error: boolean } {
  if (!results || results.length !== fields.length) {
    return { text: t("sns_fill_failed_hint", [service.name, openHintOf(service)]), error: true };
  }
  const filled = fields.filter((_, i) => results[i] === "filled").map((f) => shownLabel(f));
  const problems = fields.flatMap((f, i) => (results[i] === "filled" ? [] : [problemOf(f, results[i]!)]));
  // 「詳細」で開く、項目ごとの結果(note の知らせと同じく、✓ は入れた・⚠ は自分の操作が要る・✗ は入れられなかった)
  const lines = fields.map((f, i) => snsResultLine(f, results[i]!));
  const details = `\n\n${lines.join("\n")}`;
  if (problems.length === 0) {
    // 項目が多いと 1 行に収まらないので、数だけを出す(どれに入れたかは「詳細」で見る)
    const what = filled.length > 3 ? t("sns_items_count", [filled.length]) : quotedList(filled);
    return {
      text: `${t("sns_filled_check_post", [service.name, what, postLabelOf(service)])}${details}`,
      error: false,
    };
  }
  const head = filled.length ? t("sns_filled_some", [filled.length > 3 ? t("sns_items_count", [filled.length]) : quotedList(filled)]) : "";
  // 画面を開き直す案内は、何も入らなかったときだけ(入ったものがあれば、開いている画面は合っている)
  const hint = results.some((r) => r === "notFound") && filled.length === 0 ? openHintOf(service) : results.some((r) => r === "notEmpty") ? t("sns_empty_then_retry") : "";
  const body = problems.length > 3 ? t("sns_items_failed_count", [problems.length]) : problems.join(t("sentence_sep"));
  return { text: `${head}${body}${t("sentence_sep")}${hint}${details}`, error: true };
}
