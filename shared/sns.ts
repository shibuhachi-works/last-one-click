// ショート動画の投稿(#258)。md に書いた、サービスごとのキャプションを、開いている投稿画面の欄に入れる。
// - 動画は人が各サービスの画面で選ぶ。拡張は文字だけを入れる(2026-11-30 の決定。動画は大きく、今の渡し方では渡せないため)
// - 「ポストする」「投稿」「公開」は押さない。欄に入れる関数(fillSnsFields)はクリックをしない
// - ツールバーのアイコンを押したタブにだけ、activeTab で 1 回動かす(ホストの権限は増やさない)
// - サービスごとの欄(セレクタ)は shared/sns-<サービス>.ts に書き、shared/sns-services.ts で並べる

/** md の front matter で、サービスのキャプションに使う項目の名前(note には入れない) */
export const SNS_FRONT_MATTER_KEYS = ["x", "youtube_title", "youtube", "instagram", "tiktok"] as const;
export type SnsFrontMatterKey = (typeof SNS_FRONT_MATTER_KEYS)[number];

/** 投稿画面の欄 1 つ */
export type SnsField = {
  /** front matter の項目の名前 */
  key: SnsFrontMatterKey;
  /** ポップアップの知らせに出す、欄の名前(「キャプション」「タイトル」など) */
  label: string;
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

/** 対応するサービス 1 つ */
export type SnsService = {
  id: string;
  /** ボタン・知らせに出す名前 */
  name: string;
  /** 投稿画面になりうるホスト(https だけ。www. 付きも同じに扱う) */
  hosts: string[];
  fields: SnsField[];
  /** 人が押すボタンの名前(知らせに出す。拡張は押さない) */
  postLabel: string;
  /** 欄が見つからないときに、開く画面を案内する文 */
  openHint: string;
  /** 文字数の上限(あれば、ポップアップに「約 N/上限」を出す。超えても止めない) */
  maxWeight?: number;
  /** 文字数の数え方(maxWeight があるとき)。書かなければ 1 文字 1 */
  weight?: (text: string) => number;
};

/** URL がそのサービスのホストか(ページの中では何もしない。URL だけで見る) */
export function matchesService(service: Pick<SnsService, "hosts">, url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && service.hosts.some((h) => u.hostname === h || u.hostname === `www.${h}`);
  } catch {
    return false;
  }
}

export type SnsFieldResult = "filled" | "notFound" | "many" | "notEmpty" | "failed";

/** ページに渡す、欄 1 つ分の指示 */
export type SnsFillRequest = { selectors: string[]; text: string; replace: boolean };

/**
 * 開いている投稿画面の欄に、文字を入れる。chrome.scripting.executeScript で、関数の文字だけをページに渡して動かす
 * (外の変数・import を使わない)。クリックはしない。欄ごとに結果を返す。
 * - 欄が見つからなければ "notFound"、2 つ以上あれば(返信の欄と新しい投稿の欄など)どれか分からないので "many"
 * - 欄に文字がもうあれば、replace でなければ消さずに "notEmpty"
 * - 書ける欄(contenteditable)には貼り付け(paste)で入れ、入らなければ insertText。input・textarea には値を入れて input を起こす。
 *   入ったかを確かめて "filled"、入らなければ "failed"
 */
export async function fillSnsFields(requests: SnsFillRequest[]): Promise<SnsFieldResult[]> {
  const results: SnsFieldResult[] = [];
  const norm = (s: string) => s.replace(/\s+/g, "");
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
        .filter((el, i, all): el is HTMLElement => el !== null && all.indexOf(el) === i);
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
    const range = document.createRange();
    range.selectNodeContents(target);
    if (!req.replace) range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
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
      const range2 = document.createRange();
      range2.selectNodeContents(target);
      if (!req.replace) range2.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range2);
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

/** 入れる欄(md に文があるものだけ)。無ければ空 */
export function snsRequests(service: SnsService, texts: Partial<Record<SnsFrontMatterKey, string>>): Array<{ field: SnsField; request: SnsFillRequest }> {
  return service.fields
    .filter((f) => (texts[f.key] ?? "").trim() !== "")
    .map((f) => ({ field: f, request: { selectors: f.selectors, text: texts[f.key]!, replace: f.replace === true } }));
}

/** fillSnsFields の結果を、ポップアップに出す文にする */
export function snsFillMessage(service: SnsService, fields: SnsField[], results: SnsFieldResult[] | undefined): { text: string; error: boolean } {
  if (!results || results.length !== fields.length) {
    return { text: `${service.name} の投稿画面に入れられませんでした。${service.openHint}`, error: true };
  }
  const filled = fields.filter((_, i) => results[i] === "filled").map((f) => f.label);
  const problems = fields
    .map((f, i) => {
      switch (results[i]) {
        case "filled":
          return null;
        case "notFound":
          return `「${f.label}」の欄が見つかりませんでした`;
        case "many":
          return `「${f.label}」の欄が 2 つ以上あり、どれに入れるか分かりませんでした`;
        case "notEmpty":
          return `「${f.label}」の欄にもう文字があるので、消さずに止めました`;
        default:
          return `「${f.label}」の欄に入れられませんでした`;
      }
    })
    .filter((p): p is string => p !== null);
  if (problems.length === 0) {
    return {
      text: `${service.name} の${filled.map((l) => `「${l}」`).join("・")}に入れました。動画を選んで、中身を確かめてから、自分で「${service.postLabel}」を押してください。`,
      error: false,
    };
  }
  const head = filled.length ? `${filled.map((l) => `「${l}」`).join("・")}には入れました。` : "";
  const hint = results.some((r) => r === "notFound") ? service.openHint : results.some((r) => r === "notEmpty") ? "欄を空にしてから、もう一度押してください。" : "";
  return { text: `${head}${problems.join("。")}。${hint}`, error: true };
}
