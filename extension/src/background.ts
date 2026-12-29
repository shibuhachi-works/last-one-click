// service worker。役割は次のものだけ。
//   1. content script に「あなたのタブ ID」を教える(content script は chrome.tabs を使えない)
//   2. content script の代わりに selectors/note.json を読む。content script は note.com の origin で動くので、
//      同梱の selectors.json(chrome-extension://)も raw.githubusercontent.com も自分では fetch できない
//   3. 追加の対応先(library.libecity.com)の content script の登録を、許可のあるなしに合わせる
//      (起動したとき、Chrome の画面から許可を変えられたとき。ブラウザを再起動しても続けて使えるように)
//   4. ポップアップを開いたとき、note のタブが無ければ(またはタブから返事が無ければ)、ログイン中のアカウントを
//      note.com に 1 回だけ問い合わせる(#127)。GET だけ。Cookie は読まない(ブラウザが付ける)。
//      読んだ名前・ID・アイコンの URL はポップアップに返すだけで、保存しない・note.com 以外へ送らない
//   5. 追加の対応先: ポップアップに頼まれたら、新しいタブで新規記事のエディタを開き、開いたらそのタブに記事を渡す
//      (note と同じく、別のページからも作れるように。タブを開くとポップアップは閉じるので、ここで待つ)
//   6. ショート動画の投稿(#258): ポップアップに頼まれたら、SNS の投稿画面のタブ(activeTab)に md の文・設定を入れ、
//      途中と結果をそのページの右下の知らせに出す(ポップアップは頼んだら閉じる。中身は lib/sns-run.ts)
// 記事の中身には触らない。
import { t } from "./lib/i18n";
import { fetchCurrentUser } from "../../shared/current-user";
import { EXTRA_SITE_ENABLED, EXTRA_SITE_NEW_ARTICLE_URL, fillProbe, isExtraSiteUrl, syncExtraSite, waitForNewEditor } from "../../shared/extra-site";
import { isFromExtensionPage } from "../../shared/message-sender";
import { chromeExtraSiteApi } from "./lib/extra-site";
import { loadSelectors } from "./lib/selectors";
import { SNS_PAGE_SCRIPT, runSnsFill, snsPageBusyError, snsServiceById, type SnsInject, type SnsPlan } from "./lib/sns-run";
import type { AccountResponse, ExtraSiteFillResponse, Message, SelectorsResponse, SnsFillResponse, WhoAmIResponse } from "./lib/types";

/** 問い合わせ先が "/" で始まるときに付ける origin(note のタブが無いので、note.com に付ける) */
const NOTE_ORIGIN = "https://note.com";

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse: (r: WhoAmIResponse | SelectorsResponse | AccountResponse | ExtraSiteFillResponse | SnsFillResponse) => void) => {
  if (msg?.type === "whoami") {
    sendResponse({ tabId: sender.tab?.id ?? null });
    return;
  }
  if (msg?.type === "selectors") {
    loadSelectors()
      .then((r) => sendResponse({ ok: true, ...r }))
      .catch((e) => sendResponse({ ok: false, error: (e as Error).message }));
    return true; // 非同期で sendResponse する
  }
  // 拡張のページ(ポップアップ。独立したウィンドウ・タブで開いたときも)からだけ受ける。
  // content script(note のページ)からは受けない(タブの中で自分で問い合わせる)
  // 追加の対応先の新規記事を開いて入れる。ポップアップからだけ受ける。
  // タブを開いたら、すぐに返す(タブがアクティブになるとポップアップは閉じる。続きはそのページのバナーに出る)
  if (msg?.type === "extraSiteOpenAndFill" && fromExtensionPage(sender)) {
    if (!EXTRA_SITE_ENABLED) {
      sendResponse({ ok: false, error: "このビルドでは使えません。" });
      return;
    }
    sendResponse({ ok: true });
    openAndFillExtraSite(msg.article, msg.notes).catch((e) => console.warn("新規記事に入れられませんでした", e));
    return;
  }
  if (msg?.type === "snsFill") {
    // 拡張のページ(ポップアップ)以外からは入れない。黙って返事をしないと、ポップアップに理由が出ないので、断ったことを返す
    if (!fromExtensionPage(sender)) {
      console.warn("SNS の下書きの頼みを断りました(拡張のページからではありません)", sender.url);
      sendResponse({ ok: false, error: t("sns_sender_rejected") });
      return;
    }
    // どこで止まったかを、service worker の Console で追えるようにする(サービスとタブの番号だけ。md の中身は出さない)
    console.info("SNS の下書きの頼みを受け取りました", msg.plan?.serviceId, msg.plan?.tabId);
    startSnsFill(msg.plan).then(sendResponse, (e) => sendResponse({ ok: false, error: (e as Error)?.message ?? String(e) }));
    return true;
  }
  if (msg?.type === "account" && fromExtensionPage(sender)) {
    loadSelectors()
      .then(({ selectors }) => fetchCurrentUser(selectors.account, NOTE_ORIGIN))
      .catch(() => null)
      .then((account) => sendResponse({ account }));
    return true;
  }
});

/** 拡張のページ(ポップアップ)から来たメッセージか(判定の中身は shared/message-sender.ts) */
function fromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return isFromExtensionPage(sender, chrome.runtime.id, chrome.runtime.getURL(""));
}

/**
 * 新しいタブで新規記事のエディタを開き、編集画面に移って欄が出たら、そのタブに記事を渡す。
 * ログインしていないときは、ログインの画面などを経てから編集画面に移るので、途中のページでは止まらずに待つ
 * (そのページが追加の対応先なら「ログインすると、そのまま入れます」と知らせる)。
 * 待ちきれなかったときは、そのタブに知らせを出す(ポップアップは閉じているので)
 */
async function openAndFillExtraSite(article: Extract<Message, { type: "extraSiteOpenAndFill" }>["article"], notes: string[]) {
  const tab = await chrome.tabs.create({ url: EXTRA_SITE_NEW_ARTICLE_URL, active: true });
  const tabId = tab.id;
  if (tabId === undefined) return;
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  try {
    await waitForNewEditor(tabId, {
      tab: async (id) => {
        const t = await chrome.tabs.get(id).catch(() => null);
        return t ? { url: t.url, loading: t.status === "loading" } : null;
      },
      probe: (id) => chromeExtraSiteApi.probe(id, fillProbe()),
      sleep,
      now: () => Date.now(),
      // 追加の対応先のページなら、content script に知らせを出してもらう。ほかのサイト(ログインの画面など)には出せない
      onWaitingPage: (url) => {
        if (!isExtraSiteUrl(url)) return;
        void sendToTab(tabId, {
          type: "extraSiteNotice",
          text: "エディタが開くのを待っています。\nログインすると、そのまま下書きを入れます。",
          // info だと「操作せずにお待ちください」が出る。ここはログインの操作をしてもらうので warn にする
          kind: "warn",
        }, 6);
      },
    });
  } catch (e) {
    await sendToTab(tabId, { type: "extraSiteNotice", text: `エラー: ${(e as Error).message}`, kind: "error" });
    return;
  }
  // content script は読み込みが終わってから入る。返事があるまで少し待って送り直す
  const res = await sendToTab(tabId, { type: "extraSiteFill", article, notes });
  if (res && !res.ok) await sendToTab(tabId, { type: "extraSiteNotice", text: `エラー: ${res.error}`, kind: "error" });
}

/** タブの content script にメッセージを送る。返事が無ければ 0.5 秒ごとに送り直す(既定で最大 10 秒) */
async function sendToTab(tabId: number, message: Message, tries = 20): Promise<ExtraSiteFillResponse | null> {
  for (let i = 0; i < tries; i++) {
    const res = (await chrome.tabs.sendMessage(tabId, message).catch(() => null)) as ExtraSiteFillResponse | null;
    if (res) return res;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

/** SNS のタブのうち、入れている途中のもの(続けて押すと、欄に文が 2 回入ることがあるため) */
const snsFilling = new Set<number>();

/**
 * SNS の投稿画面のタブに入れ始める。ページに sns-settings.js を置いて「入れています」の知らせを出せたら返事をし
 * (ポップアップはそこで閉じる)、続きはここで入れて、結果を同じ知らせに出す。
 * 知らせを出せなければ、入れずにエラーを返す(ポップアップが閉じずに知らせる)
 */
async function startSnsFill(plan: SnsPlan): Promise<SnsFillResponse> {
  const service = snsServiceById(plan?.serviceId);
  if (!service || typeof plan.tabId !== "number") return { ok: false, error: t("sns_tab_unknown") };
  if (snsFilling.has(plan.tabId)) return { ok: false, error: t("sns_tab_busy", [service.name]) };
  const tabId = plan.tabId;
  const exec = async (i: SnsInject): Promise<unknown> => {
    const target = { tabId };
    const [r] = i.files
      ? await chrome.scripting.executeScript({ target, files: i.files })
      : await chrome.scripting.executeScript({ target, world: i.world ?? "ISOLATED", func: i.func as (...a: unknown[]) => unknown, args: i.args ?? [] });
    return r?.result;
  };
  const title = `Last One Click for ${service.name}`;
  const banner = (text: string, kind: "info" | "ok" | "error", fixable = false) =>
    exec({
      func: (t: string, k: string, ti: string, c: string, f: boolean, x: boolean) =>
        (globalThis as unknown as { __lastOneClickSnsBanner?: (t: string, k: string, ti: string, c: string, f: boolean, x: boolean) => void }).__lastOneClickSnsBanner?.(t, k, ti, c, f, x),
      // 入れ終えた知らせを、投稿のボタンに重ならないようにたたんで出すサービスがある(Threads)
      args: [text, kind, title, service.color, kind === "ok" && !!service.resultCollapsed, fixable],
    });
  try {
    // ページで入れている途中なら、知らせに触らずにポップアップで断る(知らせの「次へ」などを消さないため)
    const busy = await snsPageBusyError(service.id, exec);
    if (busy) return { ok: false, error: busy };
    await exec({ files: [SNS_PAGE_SCRIPT] });
    await banner(t("sns_filling_post", [service.name]), "info");
  } catch (e) {
    return { ok: false, error: t("msg_sns_fill_failed_why", [service.name, (e as Error).message]) };
  }
  snsFilling.add(tabId);
  // YouTube の「詳細」に入れたあとは、アップロードのダイアログなら知らせに「次へ」を付ける(押されたら、ページの中で画面を 1 段ずつ進める)
  const youtubeSteps = (text: string, kind: "ok" | "error", steps: unknown, fixable: boolean) =>
    exec({
      func: (t: string, k: string, ti: string, c: string, p: unknown, x: boolean) =>
        (globalThis as unknown as { __lastOneClickYoutubeSteps?: (t: string, k: string, ti: string, c: string, p: unknown, x: boolean) => void }).__lastOneClickYoutubeSteps?.(t, k, ti, c, p, x),
      args: [text, kind, title, service.color, steps, fixable],
    });
  // YouTube の「言語」の画面で 1 つ入れたあとは、人が「更新」「公開」を押したら、ページの中で続けて次を入れる
  const youtubeList = (text: string, kind: "ok" | "error", input: unknown) =>
    exec({
      func: (t: string, k: string, ti: string, c: string, i: unknown) =>
        (globalThis as unknown as { __lastOneClickYoutubeListAuto?: (t: string, k: string, ti: string, c: string, i: unknown) => void }).__lastOneClickYoutubeListAuto?.(t, k, ti, c, i),
      args: [text, kind, title, service.color, input],
    });
  // 投稿の画面の URL に、同じタブで移る(X・Bluesky)。前のページの知らせは消えるので、新しいページに置き直す
  const navigate = async (url: string): Promise<boolean> => {
    try {
      // 前のページにいるあいだを見分ける印
      await exec({ func: () => void ((globalThis as unknown as { __lastOneClickLeaving?: boolean }).__lastOneClickLeaving = true) });
      await chrome.tabs.update(tabId, { url });
    } catch (e) {
      console.warn("投稿の画面に移れませんでした", e);
      return false;
    }
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 300));
      try {
        const ready = await exec({ func: () => !(globalThis as unknown as { __lastOneClickLeaving?: boolean }).__lastOneClickLeaving && document.readyState !== "loading" });
        if (ready !== true) continue;
        await exec({ files: [SNS_PAGE_SCRIPT] });
        await banner(t("sns_filling_post", [service.name]), "info");
        return true;
      } catch {
        // 移っている途中は動かせないので、次の回でもう一度
      }
    }
    return false;
  };
  void runSnsFill(plan, exec, navigate)
    // null は、ページの側が知らせをもう出した(Instagram の段ごとの知らせ。「次へ」のボタン付き)
    .then((out) =>
      out
        ? out.youtubeList
          ? youtubeList(out.text, out.kind, out.youtubeList)
          : out.youtubeSteps
            ? youtubeSteps(out.text, out.kind, out.youtubeSteps, !!out.fixable)
            : banner(out.text, out.kind, !!out.fixable)
        : undefined,
    )
    .catch((e) => console.warn("SNS の知らせを出せませんでした", e))
    .finally(() => snsFilling.delete(tabId));
  return { ok: true };
}

const syncExtraSiteScript = () => {
  syncExtraSite(chromeExtraSiteApi).catch((e) => console.warn("追加の対応先の登録を合わせられませんでした", e));
};
// 追加の対応先の登録を、許可に合わせる(EXTRA_SITE_ENABLED。shared/extra-site.ts)
if (EXTRA_SITE_ENABLED) {
  syncExtraSiteScript();
  chrome.runtime.onStartup.addListener(syncExtraSiteScript);
  chrome.permissions.onAdded.addListener(syncExtraSiteScript);
  chrome.permissions.onRemoved.addListener(syncExtraSiteScript);
}
