// ページの中に出す知らせ(バナー)の共通の部品。note の編集画面(content.ts)・追加の対応先(extra-site.ts)・
// SNS の投稿画面(sns-settings.ts)は、どれもこれで出す(id・見出し・お願いの文・イメージカラーだけを変える)。
// - 右下に出す。ページの DOM を汚さないよう shadow DOM に閉じる(ページのセレクタにも当たらない)
// - 入れているあいだは、回る印と「操作せずにお待ちください」を出す。文だけを書き換えられる(updatePageBannerStatus)
// - 空行(\n\n)より前を常に出し、後ろは「詳細」で開く。詳細の行は先頭の ✓・⚠・✗(か行の中の ✓・✗)で色を分ける
// - 「たたむ」で小さなピルにし、押すと戻る。collapsed なら最初からピルで出す。入れている途中にたたんでいても、結果は大きいバナーを開いて出す。入れ終えたら「閉じる」で消せる
// - ボタン(actions)を出せる。押すとボタンを無効にして onClick を呼ぶ(失敗はエラーの知らせにする)
// - reportService を渡すと、止まった・✗ が出た知らせ(warn・error)に「不具合を報告」のリンクを出す(行き先は ./report-link.ts)
// - 中身はすべて textContent で入れる(innerHTML は使わない)。アイコンは https の URL をそのまま img で出すだけ
// - 入れている途中か・終わったか(working・ok・warn・error)を、置く要素の data-state に出す(Playwright 版がこれを見て終わるのを待つ)
import type { CurrentUser } from "../../../shared/current-user";
import { t, type MessageKey } from "./i18n";
import { bugReportUrl } from "./report-link";

export type BannerKind = "info" | "ok" | "warn" | "error";

export type BannerAction = { label: string; onClick: () => Promise<void> | void };

export type PageBannerOptions = {
  /** ページに置く要素の id(ほかの知らせと重ならないように) */
  id: string;
  /** 見出し(どのサイト向けの知らせかが分かるように、入れる先を添える) */
  title: string;
  /** 入れている途中に出す、操作を控えるお願い */
  wait: string;
  /**
   * イメージカラー(CSS の色か linear-gradient)。上の帯・たたんだときの枠・入れている途中の印に使う。
   * 書かなければ多色。結果の色(緑・赤など)は変えない
   */
  accent?: string;
  /** 出すボタン。あれば、入れている途中(回る印)にはしない */
  actions?: BannerAction[];
  /** 最初からたたんで(ピルで)出す。ページのボタンに重なるときに使う(押せば開く) */
  collapsed?: boolean;
  /** 使ったアカウント(「<見出し> [アイコン] 名前 (@ID)」で出す) */
  account?: { heading: string; user: CurrentUser };
  /** サービスの名前(note・X など)。渡したときだけ、warn・error の知らせに「不具合を報告」のリンクを出す。追加の対応先では渡さない */
  reportService?: string;
  /** 利用者が直せば済む知らせ(ログインしていない・md に書いていないなど)。「不具合を報告」を出さない */
  fixable?: boolean;
};

/** 種類ごとの色と、見出しの横に出す短いことば */
const KINDS: Record<BannerKind, { color: string; soft: string; label: MessageKey; mark: string }> = {
  info: { color: "#3b7cf6", soft: "#eaf1ff", label: "page_chip_working", mark: "i" },
  ok: { color: "#1fa56b", soft: "#e6f6ee", label: "page_chip_ok", mark: "✓" },
  warn: { color: "#e0890b", soft: "#fff3dd", label: "page_chip_warn", mark: "!" },
  error: { color: "#e0464b", soft: "#fdeaea", label: "page_chip_error", mark: "×" },
};

/** 詳細の行の色。先頭の印か、行の中の ✓・✗(note の「タイトル ✓」の形) */
const LINE_COLORS: [RegExp, string][] = [
  [/^✗|\s✗(\s|$)/, "#d6363b"],
  [/^⚠/, "#c97400"],
  [/^✓|\s✓(\s|\(|$)/, "#1fa56b"],
];

/** 上の帯の多色(赤・黄・緑・青・紫)。イメージカラーが無いときに使う */
const RAINBOW = "linear-gradient(90deg,#ff5f6d,#ffb340,#3ec97a,#3ea2ff,#9b6bff)";

/** イメージカラーがあるときの、入れている途中の印・お願いの地の色 */
const NEUTRAL_SOFT = "#f0f2f5";

const CSS = `
:host{all:initial}
@keyframes loc-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spin{animation-duration:3s}}
#box{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:min(560px,calc(100vw - 32px));max-height:70vh;display:flex;flex-direction:column;
  border-radius:14px;background:#fff;color:#1f2328;font:14px/1.6 system-ui,sans-serif;overflow:hidden;
  box-shadow:0 8px 28px rgba(20,30,60,.22),0 1px 3px rgba(20,30,60,.12)}
#box[hidden],#pill[hidden],#det[hidden]{display:none}
.stripe{height:5px;background:${RAINBOW};flex:none}
.inner{padding:12px 16px 14px;overflow:auto}
.head{display:flex;align-items:center;gap:8px}
.badge{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;
  color:#fff;font:700 13px/1 system-ui,sans-serif}
.spin{display:inline-block;width:12px;height:12px;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;
  animation:loc-spin .9s linear infinite}
.title{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.chip{flex:none;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.grow{flex:1}
.link{flex:none;white-space:nowrap;border:0;padding:0;background:none;color:#57606a;cursor:pointer;font:13px system-ui,sans-serif;text-decoration:underline;text-underline-offset:3px}
.link:hover{color:#1f2328}
.report{font-size:12px}
#wait{margin-top:8px;padding:6px 10px;border-radius:8px;font-size:13px;white-space:pre-line}
#sum{margin-top:8px;white-space:pre-wrap}
#account{margin-top:8px;display:flex;align-items:center;gap:6px;font-size:13px;color:#57606a}
#account b{color:#1f2328}
#account img{border-radius:50%;background:#f0f2f5;flex:none}
#det{margin-top:10px;padding:8px 10px;border-radius:8px;background:#f6f8fa;font-size:13px}
#det div{white-space:pre-wrap;padding:2px 0}
.foot{margin-top:12px;display:flex;align-items:center;justify-content:flex-end;gap:14px;flex-wrap:wrap}
.act{padding:7px 14px;border:0;border-radius:8px;color:#fff;font:600 13px system-ui,sans-serif;cursor:pointer}
.act:disabled{opacity:.5;cursor:default}
#pill{position:fixed;right:16px;bottom:16px;z-index:2147483647;display:inline-flex;align-items:center;gap:6px;padding:6px 14px 6px 6px;
  border-radius:999px;background:#fff;color:#1f2328;font:600 12px system-ui,sans-serif;cursor:pointer;
  box-shadow:0 6px 20px rgba(20,30,60,.22);background-image:linear-gradient(#fff,#fff),${RAINBOW};
  background-origin:border-box;background-clip:padding-box,border-box;border:2px solid transparent}
#pill .badge{width:18px;height:18px;font-size:11px}
#pill .spin{width:9px;height:9px}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** 色を、背景の画像(枠のグラデーションに重ねる形)にする */
function asImage(accent: string): string {
  return accent.includes("gradient(") ? accent : `linear-gradient(${accent},${accent})`;
}

function badge(kind: BannerKind, working: boolean, accent?: string): HTMLElement {
  const k = KINDS[kind];
  const b = el("span", { class: "badge", "aria-hidden": "true" });
  b.style.background = working && accent ? accent : k.color;
  if (working) b.append(el("span", { class: "spin" }));
  else b.textContent = k.mark;
  return b;
}

/**
 * 「<見出し> [アイコン] 名前 (@ID)」を作る。文字は textContent で入れる(HTML として読まない)。
 * アイコンは応答にある https の URL をそのまま img で出すだけ(取り込んで保存しない)
 */
export function accountNodes(heading: string, account: CurrentUser): Node[] {
  const nodes: Node[] = [document.createTextNode(heading)];
  if (account.iconUrl && /^https:\/\//i.test(account.iconUrl)) {
    const img = document.createElement("img");
    img.src = account.iconUrl;
    img.alt = "";
    img.width = 20;
    img.height = 20;
    img.referrerPolicy = "no-referrer";
    nodes.push(img);
  }
  const name = document.createElement("b");
  name.textContent = account.name;
  nodes.push(name);
  if (account.id && account.id !== account.name) nodes.push(document.createTextNode(`(@${account.id})`));
  return nodes;
}

/**
 * 知らせを出す(出ていれば中身を入れ替える)。
 * kind が info でボタンが無いときは「入れている途中」として、回る印と操作を控えるお願いを出す。途中にたたんでいたら、たたんだまま中身だけ変える。
 * 結果(途中でないもの)は、たたんでいても大きいバナーを開いて出す
 */
export function showPageBanner(text: string, kind: BannerKind, opts: PageBannerOptions) {
  const actions = opts.actions ?? [];
  let host = document.getElementById(opts.id);
  if (!host) {
    host = document.createElement("div");
    host.id = opts.id;
    document.body.append(host);
    host.attachShadow({ mode: "open" });
  }
  const root = host.shadowRoot!;
  const working = kind === "info" && actions.length === 0;
  const keepCollapsed = working && root.getElementById("box")?.hidden === true;
  const k = KINDS[kind];
  host.dataset.state = working ? "working" : kind;

  const sep = text.indexOf("\n\n");
  const summary = sep < 0 ? text : text.slice(0, sep);
  const details = sep < 0 ? [] : text.slice(sep + 2).trim().split("\n").filter((l) => l.trim());

  const box = el("div", { id: "box", role: kind === "error" ? "alert" : "status" });
  box.dataset.kind = kind;
  const inner = el("div", { class: "inner" });
  const stripe = el("div", { class: "stripe" });
  if (opts.accent) stripe.style.background = opts.accent;
  box.append(stripe, inner);

  const head = el("div", { class: "head" });
  const chip = el("span", { class: "chip", id: "chip" }, working ? t(k.label) : kind === "info" ? t("page_chip_info") : t(k.label));
  // 入れている途中の青は、イメージカラーと並ぶとぶつかるので、イメージカラーがあれば灰色にする(結果の色は変えない)
  const neutral = working && !!opts.accent;
  chip.style.background = neutral ? NEUTRAL_SOFT : k.soft;
  chip.style.color = neutral ? "#1f2328" : k.color;
  const min = el("button", { type: "button", id: "min", class: "link", "aria-label": t("page_fold_aria") }, t("page_fold"));
  head.append(badge(kind, working, opts.accent), el("span", { class: "title" }, opts.title), chip, el("span", { class: "grow" }), min);
  let close: HTMLButtonElement | null = null;
  if (!working) {
    close = el("button", { type: "button", id: "close", class: "link", "aria-label": t("page_close_aria") }, t("page_close"));
    head.append(close);
  }
  inner.append(head);

  if (working) {
    const wait = el("div", { id: "wait" }, opts.wait);
    wait.style.background = neutral ? NEUTRAL_SOFT : k.soft;
    inner.append(wait);
  }
  inner.append(el("div", { id: "sum" }, summary));
  if (opts.account) {
    const acc = el("div", { id: "account" });
    acc.append(...accountNodes(opts.account.heading, opts.account.user));
    inner.append(acc);
  }

  const foot = el("div", { class: "foot" });
  if (details.length) {
    const det = el("div", { id: "det" });
    det.hidden = true;
    details.forEach((line, i) => {
      // 行のあいだに改行の文字を残す(#det の textContent を行ごとに読めるように。Playwright 版の readBanner・failedSteps が改行で分ける)
      if (i > 0) det.append(document.createTextNode("\n"));
      const d = el("div", {}, line);
      const c = LINE_COLORS.find(([re]) => re.test(line.trim()));
      if (c) d.style.color = c[1];
      det.append(d);
    });
    const tog = el("button", { type: "button", id: "tog", class: "link", "aria-expanded": "false", "aria-controls": "det" }, t("page_details"));
    tog.onclick = () => {
      det.hidden = !det.hidden;
      tog.textContent = det.hidden ? t("page_details") : t("page_details_close");
      tog.setAttribute("aria-expanded", String(!det.hidden));
    };
    inner.append(det);
    foot.append(tog);
  }
  const buttons = actions.map((a, i) => {
    const b = el("button", { type: "button", class: "act", "data-action": String(i) }, a.label);
    b.style.background = k.color;
    b.onclick = () => {
      for (const x of buttons) x.disabled = true;
      Promise.resolve(a.onClick()).catch((e) => showPageBanner(t("page_error", [(e as Error).message]), "error", { ...opts, actions: [], fixable: false }));
    };
    return b;
  });
  if (opts.reportService && !opts.fixable && (kind === "warn" || kind === "error")) {
    foot.append(el("a", { id: "report", class: "link report", href: bugReportUrl(opts.reportService), target: "_blank", rel: "noopener noreferrer" }, t("page_report")));
  }
  foot.append(...buttons);
  if (foot.childNodes.length) inner.append(foot);

  const pill = el("button", { type: "button", id: "pill", "aria-label": t("page_open_aria", [opts.title]) });
  if (opts.accent) pill.style.backgroundImage = `linear-gradient(#fff,#fff),${asImage(opts.accent)}`;
  pill.append(badge(kind, working, opts.accent), document.createTextNode(`${opts.title} · ${chip.textContent} ▴`));

  const collapsed = keepCollapsed || !!opts.collapsed;
  box.hidden = collapsed;
  pill.hidden = !collapsed;
  min.onclick = () => {
    box.hidden = true;
    pill.hidden = false;
    pill.focus();
  };
  pill.onclick = () => {
    pill.hidden = true;
    box.hidden = false;
    min.focus();
  };
  if (close) close.onclick = () => host!.remove();

  root.replaceChildren(el("style", {}, CSS), box, pill);
}

/** 入れている途中の知らせの文だけを書き換える(作り直さないので、たたんだままにできる)。途中の知らせが出ていなければ、新しく出す */
export function updatePageBannerStatus(text: string, opts: PageBannerOptions) {
  const host = document.getElementById(opts.id);
  const sum = host?.shadowRoot?.getElementById("sum");
  if (host?.dataset.state === "working" && sum) sum.textContent = text;
  else showPageBanner(text, "info", { ...opts, actions: [] });
}
