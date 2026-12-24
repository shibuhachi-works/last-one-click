// 申請ヘルパー(#240)の fill の流れ。tools/store.ts から呼ぶ(テストで、Enter の待ちと出力を差し替えられるように分けた)
import type { Page, Request } from "playwright";
import { BANNER_TEXT, showBanner } from "./store-banner.js";
import { editUrl } from "./store-chrome.js";
import { SAVE_DRAFT_TEXT, canAutoSave, describeStatus, detectPage, fillFields, hasUnsaved, markFields, readMarkedText, saveDraft, waitSaved } from "./store-fill.js";
import { KANA, STORE_LANGS, type ListingLang, type StoreListing, type StorePage } from "./store-listing.js";

/**
 * Enter(1 行)を待つ。待ち終わったら止める(Ctrl+C でやめられる)。
 * 止めた入力は、data を待つだけでは再び流れないので、待つたびに resume する(fill --all で 2 回目の Enter を受け取るため)
 */
export function waitEnter(input: NodeJS.ReadableStream): Promise<void> {
  return new Promise<void>((resolve) => {
    input.once("data", () => resolve());
    input.resume();
  }).then(() => void input.pause());
}

/**
 * save: 全部入れられたら「下書きとして保存する」を押す。confirm: 入れる前の Enter の待ち。log: 出力。
 * saveWaitMs: 押したあと、保存できた(ボタンが押せなくなった)のを待つ長さ(既定 15 秒)
 * lang: 入れる掲載内容の言語(既定 ja)。ja でないときは、画面の文字の欄に日本語(かな)が入っていれば入れずに止める
 *   (ダッシュボードの言語を切り替え忘れて、日本語の説明をほかの言語で上書きしないため。#383)。force で、それでも入れる
 */
export type RunOptions = { save: boolean; confirm: () => Promise<void>; log: (s: string) => void; saveWaitMs?: number; lang?: ListingLang; force?: boolean; langWaitMs?: number };

export const PAGE_NAMES: Record<StorePage, string> = { listing: "ストアの掲載情報", privacy: "プライバシー" };

/**
 * 「ストアの掲載情報」の「編集中の言語」(見出し「言語」の選ぶ欄)を、lang の言語に切り替える。切り替えてよい状態なら true。
 * - もう選ばれていれば、何もしない
 * - 保存していない変更があれば、切り替えずに false(切り替えると消えるため)
 * - 欄が見つからない・2 つある・選べないときも false(人が画面で選ぶ)
 * 切り替えたあとは、「説明」の欄の中身が変わる(その言語のものになる)のを waitMs まで待つ(同じ中身のこともあるので、待ち切っても続ける)
 */
export async function switchLanguage(page: Page, lang: ListingLang, log: (s: string) => void, waitMs = 5000): Promise<boolean> {
  const name = STORE_LANGS[lang].name;
  const item = { label: "言語", type: "select" as const, value: name };
  const [status] = await markFields(page, [item]);
  if (status.state === "same") return true;
  if (status.state !== "diff") {
    log(`「編集中の言語」の欄が${status.state === "many" ? " 2 つ以上あり" : "見つからず"}、切り替えられませんでした。画面で「${name}」を選んでから、もう一度実行してください。`);
    return false;
  }
  // 画面を移った直後は、読み込みが終わるまで「下書きとして保存する」が押せることがあり、保存していない変更と見分けられない
  // (2026-12-23 実機: submit で、プライバシーから掲載情報に移った直後に止まった)。押せなくなるのを待ち、押せるままなら止める
  for (const deadline = Date.now() + waitMs; Date.now() < deadline && (await hasUnsaved(page)); ) await page.waitForTimeout(200);
  if (await hasUnsaved(page)) {
    log(`保存していない変更があるので、編集中の言語を「${name}」に切り替えずに止めました(切り替えると消えるため)。保存するか読み込み直してから、もう一度実行してください。`);
    return false;
  }
  const description = () => markFields(page, [{ label: "説明", type: "text" as const, value: "" }]).then(() => readMarkedText(page, 0));
  const before = await description();
  // 説明を読むと印が付け直されるので、言語の欄に印を付け直してから選ぶ
  const statuses = await markFields(page, [item]);
  const { errors } = await fillFields(page, [item], statuses);
  if (errors.length) {
    log(`編集中の言語を切り替えられませんでした(${errors.join("・")})。画面で「${name}」を選んでから、もう一度実行してください。`);
    log(`「${name}」が一覧に無ければ、その言語の入った版の ZIP を上げてあるかを確かめてください(一覧には、上げた ZIP の _locales にある言語が出ます。韓国語は v0.2.6 から)。`);
    return false;
  }
  log(`編集中の言語を「${name}」に切り替えました。`);
  for (const deadline = Date.now() + waitMs; Date.now() < deadline; ) {
    if ((await description()) !== before) break;
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(Math.min(1000, waitMs));
  return true;
}

/**
 * 1 つの画面に入れる。入れるものが無ければ "none"、入れて保存したら "saved"、入れたが保存していなければ "unsaved"、
 * 日本語でないときに画面の欄が日本語のままで、何も入れずに止めたら "refused"
 */
export async function fillPage(page: Page, kind: StorePage, listing: StoreListing, source: string, run: RunOptions): Promise<"none" | "saved" | "unsaved" | "refused"> {
  const items = listing.pages[kind];
  const statuses = await markFields(page, items);
  if (run.lang && run.lang !== "ja" && !run.force) {
    for (const [i, item] of items.entries()) {
      if (item.type !== "text" || statuses[i].state !== "diff") continue;
      if (KANA.test((await readMarkedText(page, i)) ?? "")) {
        run.log(`画面: ${PAGE_NAMES[kind]}(${source} から)`);
        run.log(`「${item.label}」が日本語のままなので、入れずに止めました。「編集中の言語」が${STORE_LANGS[run.lang].name}になっているかを確かめてください。`);
        run.log(`${STORE_LANGS[run.lang].name}の欄が、日本語の写しから始まっているときだけ、--force を付けてもう一度実行してください。`);
        await showBanner(page, "stopped", BANNER_TEXT.stopped);
        return "refused";
      }
    }
  }
  run.log(`画面: ${PAGE_NAMES[kind]}(${source} から)`);
  items.forEach((item, i) => run.log(`- ${item.label}: ${describeStatus(item, statuses[i])}`));
  const diffs = statuses.filter((s) => s.state === "diff").length;
  if (diffs === 0) {
    // 入れないと決めた欄(見つからない・2 つある・上限を超える)があれば、それも伝える
    if (statuses.every((s) => s.state === "same")) {
      run.log("入れるものはありません。");
      return "none";
    }
    run.log("入れられる欄はありませんが、入れないと決めた欄があります。画面で確かめてください。");
    return "unsaved";
  }
  run.log(`\n違う ${diffs} 件を入れます。Enter で入れる / Ctrl+C でやめる`);
  await run.confirm();
  await showBanner(page, "working", BANNER_TEXT.working(`欄に文字を入れています(${diffs} 件)`));
  const result = await fillFields(page, items, statuses);
  run.log(`${result.done} 件を入れました。`);
  for (const e of result.errors) run.log(`- 入れなかった欄: ${e}`);
  return (await finish(page, canAutoSave(statuses, result), run)) ? "saved" : "unsaved";
}

/**
 * 同じタブで、アイテムの kind の画面に移る。もうその画面なら何もしない。移れたら true。
 * 保存していない変更があれば、移ると消えるので移らずに false
 */
export async function moveTo(page: Page, kind: StorePage, run: Pick<RunOptions, "log">, toUrl: (url: string, kind: StorePage) => string | null = editUrl): Promise<boolean> {
  if ((await detectPage(page)) === kind) return true;
  // 画面を移ると、保存していない変更は消える。入れた画面は保存してあるので、ここで残っているのは、始める前からの変更
  if (await hasUnsaved(page)) {
    run.log("今の画面に、保存していない変更があります。画面を移ると消えるので、確かめて保存してから、もう一度実行してください。");
    return false;
  }
  const url = toUrl(page.url(), kind);
  if (!url) {
    run.log(`「${PAGE_NAMES[kind]}」の画面の場所が分かりませんでした。ダッシュボードで拡張を開いてから、もう一度実行してください。`);
    return false;
  }
  // 移れなければ(保存していない変更の確かめなど)止める
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
  for (let t = 0; t < 40; t++) {
    if ((await detectPage(page).catch(() => null)) === kind) return true;
    await page.waitForTimeout(500);
  }
  run.log(`「${PAGE_NAMES[kind]}」の画面に移れませんでした。画面を確かめてください。`);
  return false;
}

/** submit の 1 つの手順。run は、うまくいけば true(止まったら false) */
export type Step = { name: string; run: () => Promise<boolean> };

/**
 * 手順を順に進め、どれかが止まったら、そこで止める(残りは進めない)。全部終われば true。
 * 終わった手順は保存してあるので、止まったところを直してから、もう一度最初から実行してよい(同じものは入れ直さない)
 */
export async function runSteps(steps: Step[], log: (s: string) => void): Promise<boolean> {
  for (const [i, step] of steps.entries()) {
    log(`\n===== ${i + 1}/${steps.length}: ${step.name} =====`);
    let ok = false;
    try {
      ok = await step.run();
    } catch (e) {
      log(`止めました(${(e as Error).message})`);
    }
    if (!ok) {
      const done = steps.slice(0, i).map((s) => s.name);
      log(`\n${i + 1}/${steps.length}「${step.name}」で止まりました。${done.length ? `それより前(${done.join("・")})は保存してあります。` : ""}`);
      log("画面と上の表示を確かめて直してから、もう一度実行してください(同じものは入れ直しません)。");
      return false;
    }
  }
  log(`\n${steps.length} つの手順が全部終わりました(審査のため送信は、自分で)。`);
  return true;
}

/** 「ストアの掲載情報」→「プライバシー」の順に、同じタブで画面を移りながら入れる。保存できなかった画面からは移らない */
/**
 * toUrl: 同じアイテムの別の画面の URL を作る(既定は editUrl。ダッシュボードの URL でなければ null)。
 * テストでは、本物の chrome.google.com を開けない環境があるので、見本の URL に差し替える
 * kinds: 入れる画面(既定は 2 つとも。submit は 1 つずつ入れる)
 */
export async function fillAll(
  dashboards: Page[],
  listing: StoreListing,
  source: string,
  run: RunOptions,
  toUrl: (url: string, kind: StorePage) => string | null = editUrl,
  kinds: StorePage[] = ["listing", "privacy"],
): Promise<boolean> {
  // 画面を移ると保存していない入力は消えるので、保存するときだけ動く
  if (!run.save) throw new Error("fillAll は保存するときだけ使う");
  const items = dashboards.filter((p) => toUrl(p.url(), "listing") !== null);
  if (items.length !== 1) {
    run.log(
      items.length === 0
        ? "アイテムの画面(ストアの掲載情報・プライバシーなど)が開いていません。ダッシュボードで拡張を開いてから、もう一度実行してください。"
        : "アイテムの画面のタブが 2 つ以上開いています。1 つだけを残してください。",
    );
    return false;
  }
  const page = items[0];
  for (const [i, kind] of kinds.entries()) {
    if (!(await moveTo(page, kind, run, toUrl))) return false;
    if (i > 0) run.log("");
    // 「編集中の言語」がほかの言語のままだと、日本語の説明がその言語の欄に入る。掲載情報は、先に日本語に切り替えてから入れる(保存していない変更があれば止める)
    if (kind === "listing" && !(await switchLanguage(page, run.lang ?? "ja", run.log, run.langWaitMs))) {
      if (i < kinds.length - 1) run.log(`「${PAGE_NAMES[kinds[i + 1]]}」の画面には移らずに止めました。`);
      return false;
    }
    let r = await fillPage(page, kind, listing, source, run);
    // 欄が全部同じでも、保存したとは限らない(fill を --save なしで実行したあとなど)。保存していない変更が残っていれば、保存してから移る
    if (r === "none" && (await hasUnsaved(page))) {
      run.log(`欄は listing.md と同じですが、保存していない変更があるので、保存します。`);
      r = (await finish(page, true, run)) ? "saved" : "unsaved";
    }
    if (r === "unsaved" || r === "refused") {
      if (i < kinds.length - 1) run.log(`保存していないので、「${PAGE_NAMES[kinds[i + 1]]}」の画面には移らずに止めました。`);
      return false;
    }
  }
  run.log(`\n${kinds.length > 1 ? `${kinds.length} つの画面とも、` : `「${PAGE_NAMES[kinds[0]]}」の画面は、`}listing.md と同じになりました(審査のため送信は、自分で)。`);
  return true;
}

/** --save のときは、全部入れられたときだけ「下書きとして保存する」を押す。そうでなければ人に任せる。押したら true */
/** 「下書きとして保存する」がちょうど 1 つあり、押せない状態(保存するものが無い)か */
async function nothingToSave(page: Page): Promise<boolean> {
  const buttons = page.locator("button, [role='button']").filter({ hasText: SAVE_DRAFT_TEXT });
  if ((await buttons.count()) !== 1) return false;
  return !(await hasUnsaved(page));
}

/**
 * autoSaved: 入れたものをダッシュボードが入れた時点で保存する(画像。2026-12)とき true。このときだけ、ボタンが押せない状態を
 * 「保存するものが無い」と見なす。文字の欄では、保存の通信中にもボタンが押せなくなるので、この見なしをしない(保存を打ち切らないため)
 */
export async function finish(page: Page, allDone: boolean, run: RunOptions, autoSaved = false): Promise<boolean> {
  // 画面の帯: 全部入れられたら「終わりました」、そうでなければ「止まりました」
  await showBanner(page, allDone ? "done" : "stopped", allDone ? BANNER_TEXT.done : BANNER_TEXT.stopped);
  if (run.save && allDone && autoSaved && (await nothingToSave(page))) {
    // 画像は、入れた時点でダッシュボードが保存する(2026-12)。保存するものが無いとボタンは押せないので、押さずに済ませる
    await showBanner(page, "done", BANNER_TEXT.saved);
    run.log(`「${SAVE_DRAFT_TEXT}」が押せない状態(保存するものが無い)なので、押しませんでした。画像は入れた時点で保存されています。審査のため送信は、自分で。`);
    return true;
  }
  if (run.save && allDone) {
    // 押したあとに始まった通信を数える。ダッシュボードは、保存を送っている最中にもボタンを押せなくするので、
    // ボタンだけを見て画面を移ると、送っている途中の保存が打ち切られる(説明だけが前のままに戻っていた)。
    // 数えるのは、ダッシュボードと同じ場所への、読むだけではない(GET でない)通信。計測などのほかの通信で待ち続けないため
    const pending = new Set<Request>();
    const origin = new URL(page.url()).origin;
    const onRequest = (r: Request) => {
      if (r.method() !== "GET" && new URL(r.url()).origin === origin) pending.add(r);
    };
    const onDone = (r: Request) => void pending.delete(r);
    try {
      page.on("request", onRequest);
      page.on("requestfinished", onDone);
      page.on("requestfailed", onDone);
      await saveDraft(page);
      // 保存できると、ダッシュボードの「下書きとして保存する」は押せなくなる(保存するものが無い)。押せるままなら、保存できたと見なさない
      const waitMs = run.saveWaitMs ?? 15_000;
      if (!(await waitSaved(page, waitMs)) || !(await waitIdle(page, pending, waitMs))) {
        await showBanner(page, "stopped", BANNER_TEXT.stopped);
        run.log(`「${SAVE_DRAFT_TEXT}」を押しましたが、保存できたかを確かめられませんでした(ボタンが押せるままです)。画面のメッセージを見てください。`);
        run.log("画面で中身を確かめてから、自分で「下書きとして保存する」を押してください(審査のため送信も、自分で)。");
        return false;
      }
      await showBanner(page, "done", BANNER_TEXT.saved);
      run.log(`「${SAVE_DRAFT_TEXT}」を押し、保存できました(ボタンが押せなくなりました)。審査のため送信は、自分で。`);
      return true;
    } catch (e) {
      run.log(`「${SAVE_DRAFT_TEXT}」は押しませんでした(${(e as Error).message})。`);
    } finally {
      page.off("request", onRequest);
      page.off("requestfinished", onDone);
      page.off("requestfailed", onDone);
    }
  } else if (run.save) {
    run.log(`入れられなかったもの(入れないと決めた欄も含む)があるので、「${SAVE_DRAFT_TEXT}」は押しませんでした。`);
  }
  run.log("画面で中身を確かめてから、自分で「下書きとして保存する」を押してください(審査のため送信も、自分で)。");
  return false;
}


/** 押したあとに始まった通信が、すべて終わって quietMs のあいだ新しく始まらなくなるのを待つ。ms のうちにそうならなければ false */
export async function waitIdle(page: Page, pending: Set<Request>, ms: number, quietMs = 1000): Promise<boolean> {
  const deadline = Date.now() + ms;
  let quietSince = pending.size === 0 ? Date.now() : 0;
  for (;;) {
    if (pending.size > 0) quietSince = 0;
    else if (!quietSince) quietSince = Date.now();
    if (quietSince && Date.now() - quietSince >= quietMs) return true;
    if (Date.now() > deadline) return false;
    await page.waitForTimeout(100);
  }
}
