// ショート動画の投稿(#258)の、文字の欄のほかの設定(タグ・ラジオボタン)を、開いている投稿画面に入れる。
// ポップアップが activeTab で extension/src/sns-settings.ts を入れ、そこから呼ぶ(content script と同じ ISOLATED の世界で動く)。
// - クリックは safeClick だけを通す(AGENTS.md)。押すのは、md で選んだ値のラジオボタンと、md の値と違うスイッチだけ。「公開」「シェア」「次へ」「保存」は押さない
// - タグは欄に 1 つずつ入れ、safeKey の Enter で確定する(クリックはしない)
// - もう選ばれているラジオボタン・もう入っているタグは、そのままにする(押さない・重ねない)
// - 動画の言語(menu)は、プルダウンを開くボタンと md の言語の項目だけを押す
// - 再生リスト(checklist)は、ダイアログを開くボタン・md の名前のチェックボックス・「完了」だけを押す。チェックを外すことはしない
// - 一覧から選ぶ欄(select)は、欄を Enter で開き、md の値の項目だけを押す。無ければ Escape で閉じる
// - 投票(poll)は、投票を開くボタンと「選択肢を追加」だけを押す。選択肢は欄に値を入れ、期間はプルダウンの値を変える(押さない)
import type { SnsExpand, SnsFieldResult, SnsImageFile, SnsOpenPost, SnsSettingRequest } from "../../../shared/sns";
import {
  YOUTUBE_SUBTITLE_FILE_INPUT,
  YOUTUBE_SUBTITLE_UPLOAD_BUTTON,
  YOUTUBE_SUBTITLE_UPLOAD_DIALOG,
  YOUTUBE_SUBTITLE_WITH_TIMING,
  type YoutubeSubtitleRequest,
} from "../../../shared/sns-youtube-subtitles";
import { safeClick, safeKey, withForbid } from "./safe-click";

/** 投稿画面でだけ、さらに押さない文字(部分一致)。ラジオボタンの文字はこれに当たらない */
export const SNS_FORBID = ["次へ", "保存", "公開", "シェア", "Next", "Save", "Publish", "Share"];

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");
/** 項目の名前(再生リストなど)。前後の空白と、続いた空白の数だけを揃える。中の空白は名前の一部として区別する */
const normName = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 外側の画面が隠れているか(外側のどれかが表示されていない・透明、すぐ外側が見えない)。要素そのものは見ない(ファイルの欄や、
 * 透明にして飾りの部品を重ねたチェックボックスは、それ自体が隠れていてもよい)。YouTube Studio は 1 つのページの中で画面を切り替え、
 * 「詳細」から「字幕」に移っても「詳細」の欄が隠れたまま残り、そこに入れていた(2026-12-09)。shared/sns.ts の fillSnsFields にも同じものがある
 */
function hiddenPage(el: Element): boolean {
  for (let p: Element | null = el.parentElement; p; p = p.parentElement ?? ((p.getRootNode() as ShadowRoot).host ?? null)) {
    const cs = getComputedStyle(p);
    if (cs.display === "none" || cs.opacity === "0") return true;
  }
  const v = el.parentElement ? getComputedStyle(el.parentElement).visibility : "visible";
  return v === "hidden" || v === "collapse";
}

/** 画面に出ているか(たたまれた所の中・隠れた画面の中など、表示されていない要素は押しても、サービスの値に入らないことがある) */
const shown = (el: Element) => el.getClientRects().length > 0 && !hiddenPage(el);

/** セレクタを上から試し、当たって画面に出ている要素(重ねて当たったものは 1 つに数える) */
function findAll(selectors: string[]): HTMLElement[] {
  for (const selector of selectors) {
    let found: HTMLElement[] = [];
    try {
      found = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(shown);
    } catch {
      continue;
    }
    if (found.length) return found;
  }
  return [];
}

/**
 * 投稿の画面が開いていなければ、開くボタンを 1 回押して、欄が出るまで待つ(Threads の「新しいスレッド」)。開いていれば何もしない。
 * ほかのダイアログが開いているときと、ボタンが見つからないときは押さない(このあと欄が見つからず、開き方を案内する)
 */
export function openSnsPost(spec: SnsOpenPost): Promise<boolean> {
  return withForbid(SNS_FORBID, async () => {
    const ready = () => findAll(spec.ready).length > 0;
    if (ready()) return true;
    if (findAll(spec.dialogs).length > 0) return false;
    const want = spec.text?.map(norm);
    // 同じボタンが 2 つ見えていても、開く画面は同じなので、先のものを押す
    const button = findAll(spec.buttons).find((b) => !want || want.includes(norm(b.textContent ?? "")) || want.includes(norm(b.getAttribute("aria-label") ?? "")));
    if (!button || isDisabled(button)) return false;
    try {
      safeClick(button, "投稿の画面を開くボタン");
    } catch {
      return false; // 押さない文字に当たった(押していない)
    }
    for (let i = 0; i < 50 && !ready(); i++) await wait(100);
    if (!ready()) return false;
    // 出てすぐの欄は、まだ貼り付けを受け取れないことがあるので、少し待つ
    await wait(300);
    return true;
  });
}

/** たたまれた設定(「すべて表示」など)を開く。ボタンの文字がたたまれているときのものなら 1 回だけ押し、文字が変わるまで待つ */
async function openCollapsed(expand: SnsExpand): Promise<void> {
  const [button] = findAll(expand.selectors);
  if (!button) return;
  const collapsed = () => expand.collapsedText.map(norm).some((t) => norm(button.textContent ?? "").includes(t));
  if (!collapsed()) return;
  try {
    button.scrollIntoView?.({ block: "center" });
    safeClick(button, `投稿画面の「${expand.label}」`);
  } catch {
    return; // 押さない文字に当たった(押していない)。中の設定は見つからないとして知らせる
  }
  for (let i = 0; i < 20 && collapsed(); i++) await wait(100);
  // 開いた中身が描かれるのを少し待つ
  await wait(300);
}

async function fillChoice(req: Extract<SnsSettingRequest, { kind: "choice" }>): Promise<SnsFieldResult> {
  let found = findAll(req.selectors);
  // ボタンが隠れていれば(たたまれた枠の中)、枠を開くボタンを 1 回押して、出るまで待つ
  if (found.length === 0 && req.reveal) {
    const openers = findAll(req.reveal);
    if (openers.length === 1) {
      try {
        openers[0]!.scrollIntoView?.({ block: "center" });
        safeClick(openers[0]!, `投稿画面の「${req.label}」を開くボタン`);
      } catch {
        return "failed";
      }
      for (let i = 0; i < 20 && found.length === 0; i++) {
        await wait(100);
        found = findAll(req.selectors);
      }
    }
  }
  if (found.length === 0) return "notFound";
  if (found.length > 1) return "many";
  const el = found[0]!;
  const checked = () => el.getAttribute("aria-checked") === "true";
  if (checked()) return "filled";
  try {
    el.scrollIntoView?.({ block: "center" });
    safeClick(el, `投稿画面の「${req.label}」`);
  } catch {
    return "failed"; // 押さない文字に当たった(押していない)
  }
  for (let i = 0; i < 10 && !checked(); i++) await wait(100);
  return checked() ? "filled" : "failed";
}

/** selectors で当たったスイッチのうち、同じ段(スイッチを 1 つだけ含む、いちばん外側の親)に rowText のどれかの文字があるもの */
function findSwitches(req: Extract<SnsSettingRequest, { kind: "switch" }>): HTMLElement[] {
  const all = findAll(req.selectors);
  const want = req.rowText.map(norm);
  return all.filter((sw) => {
    let row: HTMLElement = sw;
    for (let p = sw.parentElement; p && p !== document.body; p = p.parentElement) {
      if (all.filter((o) => p!.contains(o)).length > 1) break;
      row = p;
    }
    const text = norm(row.textContent ?? "");
    return want.some((w) => text.includes(w));
  });
}

async function fillSwitch(req: Extract<SnsSettingRequest, { kind: "switch" }>): Promise<SnsFieldResult> {
  // 前の設定を入れたあとに出るもの(TikTok の「投稿コンテンツを開示」をオンにすると出る「あなたのブランド」など)は、少し待つ
  let found = findSwitches(req);
  for (let i = 0; i < 10 && found.length === 0; i++) {
    await wait(100);
    found = findSwitches(req);
  }
  // 開示がオフのときの「あなたのブランド」のように、欄が無いこと自体がオフのしるしなら、いいえ は入ったことにする
  if (found.length === 0) return !req.on && req.absentIsOff ? "filled" : "notFound";
  if (found.length > 1) return "many";
  const el = found[0]!;
  // input(チェックボックス・スイッチ)は checked で見る(aria-checked は、ページが書き換えるまで古いことがある)
  const isOn = () => (el instanceof HTMLInputElement ? el.checked : el.getAttribute("aria-checked") === "true");
  if (isOn() === req.on) return "filled";
  try {
    el.scrollIntoView?.({ block: "center" });
    safeClick(el, `投稿画面の「${req.label}」`);
  } catch {
    return "failed";
  }
  for (let i = 0; i < 10 && isOn() !== req.on; i++) await wait(100);
  return isOn() === req.on ? "filled" : "failed";
}

/**
 * ファイルを選ぶ欄(隠れていてもよい)に、ポップアップから受け取った画像を入れて change を起こす。クリックはしない(ファイルを選ぶ画面は開かない)。
 * 欄の accept に合わない種類の画像は入れない(サービスが受け付けないため)
 */
/** 見えないファイルの欄に、ファイルを入れて input・change を起こす(クリックしないので、ファイルを選ぶ画面は開かない) */
function putFile(input: HTMLInputElement, file: SnsImageFile): boolean {
  try {
    const bin = atob(file.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], file.name, { type: file.mimeType }));
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

async function fillImage(req: Extract<SnsSettingRequest, { kind: "image" }>): Promise<SnsFieldResult> {
  if (!req.file) return "missingFile";
  let found: HTMLInputElement[] = [];
  for (const selector of req.selectors) {
    try {
      // ファイルの欄はそれ自体が隠れているので、外側の画面が出ているかだけを見る(隠れた「詳細」に残った欄には入れない)
      found = Array.from(document.querySelectorAll<HTMLInputElement>(selector)).filter((el) => el instanceof HTMLInputElement && el.type === "file" && !hiddenPage(el));
    } catch {
      continue;
    }
    if (found.length) break;
  }
  if (found.length === 0) return "notFound";
  if (found.length > 1) return "many";
  const input = found[0]!;
  const accept = (input.accept || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (accept.length && !accept.includes(req.file.mimeType.toLowerCase())) return "wrongType";
  return putFile(input, req.file) ? "filled" : "failed";
}

/** 選ぶ項目(scope の中の、文字が texts のどれかと同じボタン。重なったものは内側の 1 つ) */
/** アイコン(svg)の文字(<title> など)を除いた文字。Instagram の比率の項目は「9:16」のあとに svg の「縦型トリミングアイコン」が続く(2026-12-09 に実機で) */
function textWithoutIcons(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll("svg").forEach((s) => s.remove());
  return copy.textContent ?? "";
}

function findMenuOptions(req: Extract<SnsSettingRequest, { kind: "menu" }>): HTMLElement[] {
  // 項目の test-id(YouTube の言語の一覧では言語コード。2026-12-17 に保存した実機の HTML)が同じものを先に探す。
  // 画面に出る名前は Studio と一覧で表記が揺れる(「英語 (アメリカ合衆国)」と「英語（アメリカ）」)ので、コードのほうが確か
  if (req.ids?.length) {
    const ids = req.ids.map((i) => i.toLowerCase());
    const byId = [
      ...new Set(findAll(req.scope).flatMap((sc) => Array.from(sc.querySelectorAll<HTMLElement>("[test-id]")).filter((b) => shown(b) && ids.includes((b.getAttribute("test-id") ?? "").toLowerCase())))),
    ];
    if (byId.length) return byId.filter((b) => !byId.some((o) => o !== b && b.contains(o)));
  }
  const want = req.texts.map(norm);
  const hits = [
    ...new Set(
      findAll(req.scope).flatMap((sc) =>
        Array.from(sc.querySelectorAll<HTMLElement>('[role="button"], button, [role="menuitem"], [role="option"], tp-yt-paper-item')).filter(
          (b) =>
            shown(b) &&
            (want.includes(norm(b.textContent ?? "")) || want.includes(norm(textWithoutIcons(b))) || want.includes(norm(b.getAttribute("aria-label") ?? ""))),
        ),
      ),
    ),
  ];
  return hits.filter((b) => !hits.some((o) => o !== b && b.contains(o)));
}

/**
 * ボタン(trigger)で開く項目から、md の値の項目を 1 つ押す(Instagram の「切り取る」の比率)。項目が出ていなければ、先に trigger を 1 回押す。
 * trigger が svg(アイコン)なら、囲んでいるボタンを押す
 */
async function fillMenu(req: Extract<SnsSettingRequest, { kind: "menu" }>): Promise<SnsFieldResult> {
  if (findMenuOptions(req).length === 0) {
    const triggers = [
      ...new Set(
        findAll(req.trigger).map((t: Element) => (t.closest('[role="button"], button') as HTMLElement | null) ?? (t instanceof HTMLElement ? t : t.parentElement)),
      ),
    ].filter((t): t is HTMLElement => t !== null);
    if (triggers.length === 0) return "notFound";
    if (triggers.length > 1) return "many";
    try {
      safeClick(triggers[0]!, `投稿画面の「${req.label}」`);
    } catch {
      return "failed";
    }
    for (let i = 0; i < 20 && findMenuOptions(req).length === 0; i++) await wait(100);
  }
  const options = findMenuOptions(req);
  if (options.length === 0) return "notFound";
  if (options.length > 1) return "many";
  try {
    safeClick(options[0]!, `投稿画面の「${req.label}」`);
  } catch {
    return "failed";
  }
  return "filled";
}

/** label の文字が rowText のどれかと同じ段の欄。段は、ほかの欄(selectors で当たるもの)を含まない、いちばん外側の親 */
function findSelects(req: Extract<SnsSettingRequest, { kind: "select" }>): HTMLElement[] {
  const all = findAll(req.selectors);
  const want = req.rowText.map(norm);
  return all.filter((el) => {
    let row: HTMLElement = el;
    while (row.parentElement && row.parentElement !== document.body && !all.some((o) => o !== el && row.parentElement!.contains(o))) row = row.parentElement;
    return Array.from(row.querySelectorAll("label")).some((l) => shown(l) && want.includes(norm(l.textContent ?? "")));
  });
}

/**
 * 押すと一覧が開く欄(role="combobox")から、md の値の項目を 1 つ選ぶ(ニコニコのジャンル・シリーズ)。欄(MUI の Select)は click では開かず、
 * キーか mousedown で開くので、Enter のキーで開く。一覧は欄の aria-controls が指すものだけを見る(ほかの欄の一覧が閉じきらずに残ることがある)
 */
async function fillSelect(req: Extract<SnsSettingRequest, { kind: "select" }>): Promise<SnsFieldResult> {
  const found = findSelects(req);
  if (found.length === 0) {
    // 段の見出しはあるのに欄が無い(ニコニコのシリーズは、1 つも作っていないと「シリーズの新規作成」のボタンだけになる)
    const want = req.rowText.map(norm);
    return findAll(["label"]).some((l) => want.includes(norm(l.textContent ?? ""))) ? "noItem" : "notFound";
  }
  if (found.length > 1) return "many";
  const box = found[0]!;
  const want = req.texts.map(normName);
  const chosen = () => want.includes(normName(box.textContent ?? ""));
  if (chosen()) return "filled";
  if (isDisabled(box)) return "failed";
  const context = `投稿画面の「${req.label}」`;
  const isOpen = () => box.getAttribute("aria-expanded") === "true";
  const list = () => (isOpen() ? document.getElementById(box.getAttribute("aria-controls") ?? "") : null);
  const items = () => Array.from(list()?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
  const close = async () => {
    const l = list();
    if (l) safeKey((l.querySelector<HTMLElement>('[role="option"]') ?? l), context, "Escape");
    for (let i = 0; i < 20 && isOpen(); i++) await wait(100);
  };
  try {
    box.scrollIntoView?.({ block: "center" });
    if (!isOpen()) safeKey(box, context, "Enter");
    for (let i = 0; i < 20 && items().length === 0; i++) await wait(100);
    if (items().length === 0) return "failed";
    const hits = items().filter((o) => want.includes(normName(o.textContent ?? "")) && !isDisabled(o));
    if (hits.length !== 1) {
      await close();
      return "noItem"; // 無い・同じ名前が 2 つ(どちらか分からない)
    }
    try {
      safeClick(hits[0]!, context);
    } catch {
      await close(); // 押さない文字に当たった(押していない)
      return "failed";
    }
    // 選ばれて、一覧が閉じるまで待つ(開いたままだと、後ろの欄が押せない)
    for (let i = 0; i < 20 && (isOpen() || !chosen()); i++) await wait(100);
    return chosen() ? "filled" : "failed";
  } catch {
    return "failed";
  }
}

async function fillTags(req: Extract<SnsSettingRequest, { kind: "tags" }>): Promise<SnsFieldResult> {
  const found = findAll(req.selectors);
  if (found.length === 0) return "notFound";
  if (found.length > 1) return "many";
  const input = found[0] as HTMLInputElement;
  // 入ったタグは、欄の外側のチップ(ytcp-chip)1 つずつに出る。タグ単位の完全一致で見る(「開発」が「アプリ開発」に含まれても、入ったことにしない)
  const bar = (input.closest("ytcp-chip-bar, ytcp-free-text-chip-bar, ytcp-form-input-container") as HTMLElement | null) ?? input.parentElement ?? input;
  const key = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const chips = () =>
    Array.from(bar.querySelectorAll("ytcp-chip")).map((c) => key(c.querySelector("#chip-text, #text")?.textContent ?? c.textContent ?? ""));
  const has = (tag: string) => chips().includes(key(tag));
  const setValue = (v: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  let ok = true;
  for (const tag of req.tags) {
    if (has(tag)) continue;
    input.focus();
    setValue(tag);
    try {
      // タグの文字(「動画公開」など)は押さない文字の判定に入れない。欄の名前・親のボタンは見る
      safeKey(input, `投稿画面の「${req.label}」`, "Enter", { ignoreOwnValue: true });
    } catch {
      return "failed";
    }
    let done = has(tag);
    for (let i = 0; i < 10 && !done; i++) {
      await wait(100);
      done = has(tag);
    }
    if (!done) {
      setValue(""); // 確定できなかった文字を、欄に残さない
      ok = false;
    }
  }
  return ok ? "filled" : "failed";
}

/** チェックボックスの名前(aria-labelledby の要素か、囲んでいる label の文字) */
function checkboxName(box: HTMLElement): string {
  const ids = (box.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  const byId = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
  return byId.trim() ? byId : (box.closest("label")?.textContent ?? "");
}

/**
 * 一覧のダイアログ(YouTube の再生リスト)で、md の名前と同じ項目にチェックを入れ、「完了」を押す。
 * ダイアログが閉じていれば trigger を押して開く。チェックの入っている項目・md に無い項目は押さない(外さない)
 */
async function fillChecklist(req: Extract<SnsSettingRequest, { kind: "checklist" }>): Promise<SnsFieldResult> {
  const openDialogs = () => findAll(req.dialog).filter((d) => d.getAttribute("aria-hidden") !== "true");
  if (openDialogs().length === 0) {
    const triggers = findAll(req.trigger);
    if (triggers.length === 0) return "notFound";
    if (triggers.length > 1) return "many";
    try {
      triggers[0]!.scrollIntoView?.({ block: "center" });
      safeClick(triggers[0]!, `投稿画面の「${req.label}」`);
    } catch {
      return "failed";
    }
    for (let i = 0; i < 30 && openDialogs().length === 0; i++) await wait(100);
  }
  const dialogs = openDialogs();
  if (dialogs.length === 0) return "notFound";
  if (dialogs.length > 1) return "many";
  const dialog = dialogs[0]!;
  // 一覧は開いてから描かれることがあるので、チェックボックスが出るまで少し待つ
  const boxes = () => Array.from(dialog.querySelectorAll<HTMLElement>('[role="checkbox"]'));
  for (let i = 0; i < 20 && boxes().length === 0; i++) await wait(100);
  let missing = false;
  let ok = true;
  for (const name of req.names) {
    const hits = boxes().filter((b) => normName(checkboxName(b)) === normName(name));
    if (hits.length !== 1) {
      missing = true; // 無い・同じ名前が 2 つ(どちらか分からない)
      continue;
    }
    const box = hits[0]!;
    const checked = () => box.getAttribute("aria-checked") === "true";
    if (checked()) continue;
    try {
      box.scrollIntoView?.({ block: "center" });
      safeClick(box, `投稿画面の「${req.label}」`);
    } catch {
      ok = false;
      continue;
    }
    for (let i = 0; i < 10 && !checked(); i++) await wait(100);
    if (!checked()) ok = false;
  }
  if (!ok) return "failed";
  // 「完了」を押して閉じる(閉じないと YouTube の値に入らない)。ボタンの文字が完了のものだけを押す
  const done = findAll(req.done.selectors).filter((b) => dialog.contains(b) || b.contains(dialog) || b.closest("ytcp-playlist-dialog") === dialog.closest("ytcp-playlist-dialog"));
  const want = req.done.text.map(norm);
  const doneButtons = done.filter((b) => want.includes(norm(b.textContent ?? "")) || want.includes(norm(b.getAttribute("aria-label") ?? "")));
  const button = doneButtons[0];
  // 閉じられなかったら、選んだものはまだ YouTube の値に入っていないので、「完了」を押してもらう
  if (!button) return "pressDone";
  try {
    safeClick(button, `投稿画面の「${req.label}」の「完了」`);
  } catch {
    return "pressDone";
  }
  for (let i = 0; i < 20 && openDialogs().length > 0; i++) await wait(100);
  if (openDialogs().length > 0) return "pressDone";
  return missing ? "missingItem" : "filled";
}

/**
 * 入れる先の投稿画面。前に開いているダイアログ(aria-modal。重なっていれば後ろに書かれた、いちばん前のもの)があればその中だけ、
 * 無ければページ全体。X は「ポストする」で開く画面の後ろに、ホームの上の欄(と、開いた投票)が残る。前の画面に選択肢がまだ無くても、
 * 後ろの投票に入れないよう、選択肢の有無より先に決める(本文も前の画面に入る。shared/sns.ts の fillSnsFields)
 */
function pollScope(): (els: HTMLElement[]) => HTMLElement[] {
  const modals = findAll(['[aria-modal="true"]']);
  const front = modals.filter((m) => !modals.some((o) => o !== m && m.contains(o))).at(-1);
  return (els) => (front ? els.filter((e) => front.contains(e)) : els);
}

/** 押せる要素にする(当たったのがアイコン(svg)なら、囲んでいるボタン) */
function pressable(el: Element): HTMLElement | null {
  return (el.closest('[role="button"], button') as HTMLElement | null) ?? (el instanceof HTMLElement ? el : null);
}

const isDisabled = (el: HTMLElement) => el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";

/** 欄に値を入れる(input・textarea は値を入れて input を起こす。書ける欄(contenteditable)は中を選んで insertText) */
function setFieldText(el: HTMLElement, text: string): void {
  el.focus();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  document.execCommand("insertText", false, text);
}

const fieldText = (el: HTMLElement) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? ""));

/** プルダウン(select)の値を変える(押さない)。React の画面にも伝わるよう、値を入れて change を起こす */
function setSelect(selectors: string[], value: number, scope: (els: HTMLElement[]) => HTMLElement[]): boolean {
  const [sel] = scope(findAll(selectors));
  if (!(sel instanceof HTMLSelectElement)) return false;
  const v = String(value);
  if (sel.value === v) return true;
  if (!Array.from(sel.options).some((o) => o.value === v)) return false;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(sel, v);
  sel.dispatchEvent(new Event("input", { bubbles: true }));
  sel.dispatchEvent(new Event("change", { bubbles: true }));
  return sel.value === v;
}

/**
 * 投票(X の投票・Threads のアンケート)。選択肢の欄が無ければ、開くボタンを 1 回押して出るのを待つ。md の選択肢を上の欄から順に入れ、
 * 欄が足りなければ「選択肢を追加」を押す(無いサービスは、入れると次の欄が出るのを待つ)。期間はプルダウンの値を変える。
 * 開くボタンが押せない(X は画像・動画を付けた投稿に投票を付けられない)なら、押さずに "pollDisabled"
 */
async function fillPoll(req: Extract<SnsSettingRequest, { kind: "poll" }>): Promise<SnsFieldResult> {
  const scope = pollScope();
  const inputs = () => scope(findAll(req.inputs));
  if (inputs().length === 0) {
    const triggers = [...new Set(scope(findAll(req.trigger)).map(pressable))].filter((t): t is HTMLElement => t !== null);
    if (triggers.length === 0) return "notFound";
    if (triggers.length > 1) return "many";
    if (isDisabled(triggers[0]!)) return "pollDisabled";
    try {
      safeClick(triggers[0]!, `投稿画面の「${req.label}」`);
    } catch {
      return "failed";
    }
    for (let i = 0; i < 20 && inputs().length === 0; i++) await wait(100);
    if (inputs().length === 0) return "failed";
  }
  for (let n = 0; n < req.choices.length; n++) {
    let list = inputs();
    if (list.length <= n && req.addChoice) {
      const [add] = scope(findAll(req.addChoice)).map(pressable);
      if (add && !isDisabled(add)) {
        try {
          safeClick(add, `投稿画面の「${req.label}」の選択肢を追加するボタン`);
        } catch {
          return "failed";
        }
      }
    }
    for (let i = 0; i < 10 && list.length <= n; i++) {
      await wait(100);
      list = inputs();
    }
    const el = list[n];
    if (!el) return "failed";
    if (fieldText(el) !== req.choices[n]) setFieldText(el, req.choices[n]!);
    if (fieldText(el) !== req.choices[n]) return "failed";
  }
  // 前に入れた選択肢が md より多く残っていれば、空にする(3・4 個目は空でよい)
  for (const el of inputs().slice(req.choices.length)) if (fieldText(el) !== "") setFieldText(el, "");
  if (req.duration) {
    const m = req.duration.minutes;
    const ok =
      setSelect(req.duration.days, Math.floor(m / 1440), scope) &&
      setSelect(req.duration.hours, Math.floor((m % 1440) / 60), scope) &&
      setSelect(req.duration.minuteSelectors, m % 60, scope);
    if (!ok) return "failed";
  }
  return "filled";
}

/** 設定を順に入れる。設定ごとに結果を返す(SnsFieldResult)。この中でだけ、投稿画面の SNS_FORBID も押さない */
export function fillSnsSettings(requests: SnsSettingRequest[], expand?: SnsExpand): Promise<SnsFieldResult[]> {
  return withForbid(SNS_FORBID, async () => {
    if (expand && requests.some((r) => r.kind !== "invalid")) await openCollapsed(expand);
    const results: SnsFieldResult[] = [];
    for (const req of requests) {
      if (req.kind === "invalid") results.push("invalid");
      else if (req.kind === "badPoll") results.push("badPoll");
      else if (req.kind === "poll") results.push(await fillPoll(req));
      else if (req.kind === "tags") results.push(await fillTags(req));
      else if (req.kind === "switch") results.push(await fillSwitch(req));
      else if (req.kind === "checklist") results.push(await fillChecklist(req));
      else if (req.kind === "image") results.push(await fillImage(req));
      else if (req.kind === "select") results.push(await fillSelect(req));
      else if (req.kind === "menu") results.push(await fillMenu(req));
      else results.push(await fillChoice(req));
    }
    return results;
  });
}

/** 字幕の画面の「ファイルをアップロード」の文字(日本語と英語の画面) */
const SUBTITLE_UPLOAD_TEXTS = ["ファイルをアップロード", "Upload file"];

/**
 * 字幕の画面の「ファイルをアップロード」。id(#choose-upload-file)で探し、無ければ字幕の画面の中で文字が当たる押せるものを探す
 * (重なったものは外側の 1 つにまとめる)
 */
function findSubtitleUploadButtons(): HTMLElement[] {
  const byId = findAll([YOUTUBE_SUBTITLE_UPLOAD_BUTTON]);
  if (byId.length) return byId;
  const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
  const want = SUBTITLE_UPLOAD_TEXTS.map(norm);
  // 押せそうなものを一度に集めてから文字で絞る(findAll はセレクタごとに最初に当たったものしか返さないため)
  const hits = findAll([
    ["button", '[role="button"]', '[role="menuitem"]', '[role="option"]', "tp-yt-paper-item", "ytcp-button"].map((t) => `ytve-captions-editor-modal ${t}`).join(", "),
  ]).filter((el) => want.includes(norm(el.textContent ?? "")));
  const outer = (list: HTMLElement[]) => list.filter((el) => !list.some((o) => o !== el && o.contains(el)));
  if (hits.length) return outer(hits);
  // 行に「?」(ヘルプ)の説明の文字も入っていて、行全体の文字では一致しないとき: 文字が一致するいちばん内側の要素を探し、
  // その押せる祖先(無ければその要素)を押す
  const modal = "ytve-captions-editor-modal";
  const leaves = Array.from(document.querySelectorAll<HTMLElement>(`${modal} *`)).filter(
    (el) => shown(el) && want.includes(norm(el.textContent ?? "")) && !Array.from(el.children).some((c) => want.includes(norm(c.textContent ?? ""))),
  );
  const clickable = 'button, [role="button"], [role="menuitem"], [role="option"], tp-yt-paper-item, ytcp-button, ytcp-ve, [tabindex]';
  const targets = leaves.map((el) => {
    const up = el.closest<HTMLElement>(clickable);
    return up && up.closest(modal) ? up : el;
  });
  return outer(Array.from(new Set(targets)));
}

/**
 * 開いている字幕の画面(YouTube Studio)に、字幕ファイルをアップロードさせる(shared/sns-youtube-subtitles.ts)。
 * 「ファイルをアップロード」を押してダイアログを開き、「タイムコードあり」を選び、ダイアログのファイルの欄にファイルを入れる。
 * 「続行」(ファイルを選ぶ画面が開く)・「ドラフトを保存」「完了」「公開」は押さない
 */
export function fillYoutubeSubtitle(req: YoutubeSubtitleRequest): Promise<SnsFieldResult> {
  return withForbid(SNS_FORBID, async () => {
    if (!req.file) return "missingFile";
    const dialogShown = () => findAll([YOUTUBE_SUBTITLE_UPLOAD_DIALOG]).length > 0;
    if (!dialogShown()) {
      // 字幕の画面は、見出し(言語)が出てから「字幕を追加する方法」の一覧が出るまで少しかかる(アップロードの「動画の要素」から開いたときなど)。
      // 出るまで待ち、id で見つからなければ文字(「ファイルをアップロード」)で探す
      let buttons = findSubtitleUploadButtons();
      for (let i = 0; i < 50 && buttons.length === 0; i++) {
        await wait(100);
        buttons = findSubtitleUploadButtons();
      }
      if (buttons.length === 0) return "notFound";
      if (buttons.length > 1) return "many";
      safeClick(buttons[0]!, "字幕の「ファイルをアップロード」");
      for (let i = 0; i < 30 && !dialogShown(); i++) await wait(100);
      if (!dialogShown()) return "notFound";
    }
    const radios = findAll([YOUTUBE_SUBTITLE_WITH_TIMING]);
    if (radios.length > 1) return "many";
    if (radios.length === 1 && radios[0]!.getAttribute("aria-checked") !== "true") {
      safeClick(radios[0]!, "字幕のアップロードの「タイムコードあり」");
      for (let i = 0; i < 10 && radios[0]!.getAttribute("aria-checked") !== "true"; i++) await wait(50);
    }
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>(YOUTUBE_SUBTITLE_FILE_INPUT));
    if (inputs.length === 0) return "notFound";
    if (inputs.length > 1) return "many";
    return putFile(inputs[0]!, req.file) ? "filled" : "failed";
  });
}
