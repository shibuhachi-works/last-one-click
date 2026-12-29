// ポップアップ。入力を ArticlePayload に組み立てて chrome.storage に置き、
// note のエディタを新しいタブで開く。実際の入力は content.ts が行う。
// このファイルには、ボタンなどへの登録と、開いたときに 1 回だけ行うことを、動く順番のまま置く。
// 中身の関数は lib/popup/ にある(状態は lib/popup/state.ts、画面の要素は lib/popup/elements.ts)。
// 画面の言葉(日本語・英語)は、ほかより先に入れ替える(lib/popup/localize.ts)。
import "./lib/popup/localize";
import { t } from "./lib/i18n";
import { checkSelectorsUrl } from "../../shared/selectors-url";
import { VERSION_TAPS, nextTapCount, versionTapMessage } from "../../shared/version-egg";
import { parsePullUrl } from "../../shared/github-pr";
import { RELEASE_ORIGINS, parseReleaseUrl } from "../../shared/github-release";
import { collectFolderFiles, type FsDirEntry, type FsFileEntry } from "../../shared/bundle";
import { MAX_ZIP_ENTRIES, isBundleFile } from "../../shared/zip";
import { fetchReleaseFiles, findPullArticlesOnGitHub, fileToPayload, payloadToFile } from "./lib/article";
import { EXTRA_SITE_ENABLED, disableExtraSite, enableExtraSite, shouldOfferExtraSite, syncExtraSite } from "../../shared/extra-site";
import { chromeExtraSiteApi } from "./lib/extra-site";
import { safeClick } from "./lib/safe-click";
import { STORAGE, type DiagnoseResponse, type Message, type WindowHandoff } from "./lib/types";
import { $, setStatus } from "./lib/popup/dom";
import { state } from "./lib/popup/state";
import { isZip, zipItems } from "./lib/popup/zip";
import { isWindow, HANDOFF_IMAGE_MAX_BYTES, markdownEl, titleEl, hashtagsEl, magazineEl, priceEl, thumbnailEl, githubUrlEl, markdownFileEl, markdownBoxEl, submitEl, skipReviewEl, insertTocEl, tablesAsListEl, creditLinkEl, extraSiteOfferEl, extraSiteToggleEl, submitNewEl, advancedToggle, githubPickEl, githubArticleEl, fieldsEl } from "./lib/popup/elements";
import { showArticleOptions, applyAdvanced, showCopied, setupFileSourceToggle } from "./lib/popup/settings";
import { refreshExtraSiteFillTarget, refreshRewriteTarget, checkTargetNow } from "./lib/popup/destination";
import { showExtraSiteSetting, findExtraSiteTab, findNoteTab, showAccount, readNoteAccount, renderAccountTarget } from "./lib/popup/account";
import { loadGitHubArticle, loadMarkdownFile, loadLooseFiles, loadBundle, loadPastedMarkdown } from "./lib/popup/sources";
import { forgetSource, renderFieldsSummary, fieldsEdited, fillFieldsFromMarkdown, setThumbnailFile, renderPicked } from "./lib/popup/fields";
import { submitArticle } from "./lib/popup/submit";
import { renderArticleCheck } from "./lib/popup/check";
import { chosenGitHubTokenId, rememberChosenGitHubToken, rememberChosenGitHubTokenForArticle, restoreGitHubTokenChoice, setupGitHubTokens } from "./lib/popup/github-tokens";
import { refreshSnsTarget, fillSns } from "./lib/popup/sns";
import { diagnoseSnsTab, findSnsTab } from "./lib/popup/diagnose-sns";
import { clearLastSource, restoreLastSource, saveLastSource } from "./lib/popup/last-source";
import { forgetGitHubUrl, prefillGitHubUrl, rememberGitHubUrl, rememberedMdPath } from "./lib/popup/last-github";
import { pressOnEnter } from "./lib/popup/enter-key";

// 別ウィンドウ表示(isWindow の説明は lib/popup/elements.ts)。入力途中の状態は chrome.storage.session で新しいウィンドウに引き継ぐ
if (isWindow) document.body.classList.add("window");
$("open-window").addEventListener("click", async () => {
  try {
    const handoff: WindowHandoff = {
      markdown: markdownEl.value,
      title: titleEl.value,
      hashtags: hashtagsEl.value,
      magazine: magazineEl.value,
      price: priceEl.value,
      baseUrl: state.baseUrl,
      mdName: state.pickedMdName,
      fieldsEdited: { ...fieldsEdited },
      ...(state.rewriteTarget ? { rewriteTabId: state.rewriteTarget.tabId } : {}),
      ...(state.picked !== undefined ? { picked: state.picked } : {}),
      // 「md を貼り付ける」の欄は、まだ読み込んでいない文字も引き継ぐ
      ...($<HTMLTextAreaElement>("paste-md").value ? { pasteMd: $<HTMLTextAreaElement>("paste-md").value } : {}),
      ...($<HTMLDetailsElement>("paste-fold").open ? { pasteOpen: true } : {}),
    };
    const img = thumbnailEl.files?.[0];
    if (img && img.size <= HANDOFF_IMAGE_MAX_BYTES) handoff.thumbnail = await fileToPayload(img);
    else if (img) handoff.skippedImageName = img.name; // 大きすぎる画像は渡さず、新しい側で再選択を案内する
    try {
      await chrome.storage.session.set({ [STORAGE.windowHandoff]: handoff });
    } catch {
      // 置いてある前の md とファイル(#356)と合わせて上限を超えたときは、引き継ぎを優先して、そちらを消す
      await chrome.storage.session.remove(STORAGE.lastSource);
      await chrome.storage.session.set({ [STORAGE.windowHandoff]: handoff });
    }
    // 新しいウィンドウにフォーカスが移った時点で、ツールバーのポップアップは Chrome 側が閉じる
    await chrome.windows.create({ url: chrome.runtime.getURL("popup.html?window=1"), type: "popup", width: 520, height: 760 });
    window.close();
  } catch (e) {
    setStatus((e as Error).message, { error: true, near: "window" });
  }
});

// 「ウィンドウで開く」から来た場合は、元のポップアップの入力状態を復元する(受け取ったら消す)
if (isWindow) {
  chrome.storage.session.get(STORAGE.windowHandoff).then(async (s) => {
    const h = s[STORAGE.windowHandoff] as WindowHandoff | undefined;
    if (!h) return;
    await chrome.storage.session.remove(STORAGE.windowHandoff);
    // 選び直した入れる先は、一覧・ボタンを出し直すより先に戻す
    if (h.picked !== undefined) state.picked = h.picked;
    markdownEl.value = h.markdown;
    // 「md を貼り付ける」の欄の文字と、開いていたかを戻す(読み込みはしない。押すかどうかは人が決める)
    if (h.pasteMd) $<HTMLTextAreaElement>("paste-md").value = h.pasteMd;
    if (h.pasteOpen || h.pasteMd) $<HTMLDetailsElement>("paste-fold").open = true;
    if (h.markdown) {
      markdownBoxEl.hidden = false;
      fieldsEl.hidden = false;
    }
    titleEl.value = h.title;
    hashtagsEl.value = h.hashtags;
    magazineEl.value = h.magazine;
    priceEl.value = h.price ?? "";
    renderFieldsSummary();
    state.baseUrl = h.baseUrl;
    state.pickedMdName = h.mdName ?? "";
    if (h.fieldsEdited) Object.assign(fieldsEdited, { price: false, ...h.fieldsEdited });
    if (h.thumbnail) setThumbnailFile(payloadToFile(h.thumbnail));
    renderPicked();
    // 引き継いだ md の note_account も読み直す(fillFieldsFromMarkdown は呼ばない。直した欄を上書きしないため)
    state.articleNoteAccount = readNoteAccount(h.markdown);
    renderAccountTarget();
    if (h.rewriteTabId !== undefined) void refreshRewriteTarget(h.rewriteTabId);
    if (h.skippedImageName) {
      setStatus(t("msg_thumb_not_carried", [h.skippedImageName]), { error: true, near: "drop" });
    } else if (h.markdown || h.thumbnail || h.pasteMd) {
      setStatus(t("msg_carried_over"), { near: "drop" });
    }
    // 引き継いだ md に合わせて、作成のボタン・③ の薄さを直す(target が合わなければ、引き継ぎの知らせより先にこちらを出す。#194)
    checkTargetNow();
  });
}

// 設定の読み書き
chrome.storage.local.get([STORAGE.selectorsUrl, STORAGE.advancedMode, STORAGE.skipBodyReview, STORAGE.insertToc, STORAGE.tablesAsList, STORAGE.embedUrls, STORAGE.insertImages, STORAGE.creditLink]).then((s) => {
  $<HTMLInputElement>("selectors-url").value = (s[STORAGE.selectorsUrl] as string | undefined) ?? "";
  applyAdvanced(Boolean(s[STORAGE.advancedMode]));
  // GitHub から読み込む前提なので、まだ md が無ければ URL の欄から打てるようにしておく
  if (s[STORAGE.advancedMode] && !markdownEl.value) githubUrlEl.focus();
  skipReviewEl.checked = Boolean(s[STORAGE.skipBodyReview]);
  // 目次・埋め込み・本文の画像は、一度も触っていなければ(undefined)入れる。外した人は外したまま
  insertTocEl.checked = s[STORAGE.insertToc] === undefined ? true : Boolean(s[STORAGE.insertToc]);
  // 表を箇条書きにするのも、一度も触っていなければ(undefined)書き換える。切った人は切ったまま(#227)
  tablesAsListEl.checked = s[STORAGE.tablesAsList] === undefined ? true : Boolean(s[STORAGE.tablesAsList]);
  // 最後のリンクと #LastOneClick は、既定で入れる(何が入るかはチェックの文言に書いてある)。外した人は外したまま
  creditLinkEl.checked = s[STORAGE.creditLink] === undefined ? true : Boolean(s[STORAGE.creditLink]);
  showArticleOptions();
  renderArticleCheck();
});
for (const el of [insertTocEl, tablesAsListEl, skipReviewEl]) el.addEventListener("change", showArticleOptions);
// 表を箇条書きにするかで、記事の点検(表を気をつけることに数えるか)も変わる。次回も同じにする(#227)
tablesAsListEl.addEventListener("change", () => {
  renderArticleCheck();
  void chrome.storage.local.set({ [STORAGE.tablesAsList]: tablesAsListEl.checked });
});
// 「本文の確認を飛ばして、公開設定まで進む」は次回も同じにする
skipReviewEl.addEventListener("change", () => chrome.storage.local.set({ [STORAGE.skipBodyReview]: skipReviewEl.checked }));
// 「記事の先頭に目次を入れる」も次回も同じにする
insertTocEl.addEventListener("change", () => chrome.storage.local.set({ [STORAGE.insertToc]: insertTocEl.checked }));
// 「記事の最後に『Last One Click で下書きしました』のリンクを入れる」も次回も同じにする
creditLinkEl.addEventListener("change", () => chrome.storage.local.set({ [STORAGE.creditLink]: creditLinkEl.checked }));

void refreshRewriteTarget();
// 今のタブがショート動画を投稿するサービスの画面なら、入れる先をそのサービスにし、③ に「<サービス> の下書きを作成」を出す(#258)
refreshSnsTarget();
$("sns-fill").addEventListener("click", () => void fillSns());

// 追加の対応先の入口(EXTRA_SITE_ENABLED。shared/extra-site.ts)
if (EXTRA_SITE_ENABLED) {
  chromeExtraSiteApi.hasPermission().then(showExtraSiteSetting, () => showExtraSiteSetting(false));
  // 別ウィンドウで開いたときは、今のウィンドウ = この画面なので、ページは見ない
  if (!isWindow) {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(async ([tab]) => {
        state.extraSiteOffer = await shouldOfferExtraSite(chromeExtraSiteApi, tab);
        $("extra-site-offer-editor").hidden = state.extraSiteOffer !== "editor";
        $("extra-site-offer-site").hidden = state.extraSiteOffer !== "site";
        extraSiteOfferEl.hidden = state.extraSiteOffer === null;
      })
      .catch(() => {
        extraSiteOfferEl.hidden = true;
      });
    refreshExtraSiteFillTarget();
  }
  $("extra-site-enable").addEventListener("click", () => {
    // 許可を求める呼び出しは、クリックの中で(await より前に)行う
    enableExtraSite(chromeExtraSiteApi)
      .then((granted) => {
        if (!granted) return;
        showExtraSiteSetting(true);
        refreshExtraSiteFillTarget();
        extraSiteOfferEl.hidden = true;
        setStatus(
          state.extraSiteOffer === "editor"
            ? "使えるようにしました。ページを再読み込みしてください。"
            : "使えるようにしました。新規記事のエディタを開いて、もう一度アイコンを押してください。",
          { near: "extraSiteOffer" },
        );
      })
      .catch((e) => setStatus((e as Error).message, { error: true, near: "extraSiteOffer" }));
  });
  extraSiteToggleEl.addEventListener("change", () => {
    if (extraSiteToggleEl.checked) return; // 入れ直しは、そのサイトのページで「使えるようにする」から
    disableExtraSite(chromeExtraSiteApi)
      .then((granted) => {
        showExtraSiteSetting(granted);
        refreshExtraSiteFillTarget();
        if (!granted) setStatus("許可を外しました。", { near: "extraSiteToggle" });
      })
      .catch((e) => setStatus((e as Error).message, { error: true, near: "extraSiteToggle" }));
  });
  // Chrome の画面(拡張機能の詳細・サイトへのアクセス)から許可を変えられたときも、表示と登録を合わせる
  const onExtraSitePermissionChanged = () => {
    syncExtraSite(chromeExtraSiteApi).then(showExtraSiteSetting, () => {});
    refreshExtraSiteFillTarget();
  };
  chrome.permissions.onRemoved.addListener(onExtraSitePermissionChanged);
  chrome.permissions.onAdded.addListener(onExtraSitePermissionChanged);
}

// 上級者向け(GitHub から読み込む・貼り付け・selectors の URL・GitHub トークン)は普段は隠す。表示しているときは ① を GitHub から読み込む前提にする。
// 「拡張機能の設定」のチェックで表示/非表示を切り替え、chrome.storage に覚える
advancedToggle.addEventListener("change", async () => {
  const next = advancedToggle.checked;
  await chrome.storage.local.set({ [STORAGE.advancedMode]: next });
  applyAdvanced(next);
  setStatus(next ? t("msg_shown") : t("msg_hidden"), { near: "advanced" });
});
// 上級者向けで、たたんだファイル・貼り付けを出す・たたむ
setupFileSourceToggle();
// GitHub トークンの一覧(呼び名・トークン)と、読み込むときの「使うトークン」
setupGitHubTokens();
// 欄で Enter を押すと、横のボタンを押す(貼り付けの md は改行するので Ctrl+Enter・⌘+Enter)
pressOnEnter(githubUrlEl, $<HTMLButtonElement>("github-load"), "popup.enter.githubLoad");
pressOnEnter(githubArticleEl, $<HTMLButtonElement>("github-pick-load"), "popup.enter.githubPickLoad");
pressOnEnter($("github-tokens"), $<HTMLButtonElement>("save-settings"), "popup.enter.saveSettings");
pressOnEnter($("selectors-url"), $<HTMLButtonElement>("save-selectors"), "popup.enter.saveSelectors");
pressOnEnter($("paste-md"), $<HTMLButtonElement>("paste-load"), "popup.enter.pasteLoad", { withModifier: true });
$("save-selectors").addEventListener("click", async () => {
  // 記事の URL をこの欄に入れる間違いがあったので、保存する前に確かめる(保存はしない)
  const selectorsUrlProblem = checkSelectorsUrl($<HTMLInputElement>("selectors-url").value);
  if (selectorsUrlProblem) {
    setStatus(selectorsUrlProblem, { error: true, near: "selectors" });
    return;
  }
  await chrome.storage.local.set({ [STORAGE.selectorsUrl]: $<HTMLInputElement>("selectors-url").value.trim() });
  await chrome.storage.local.remove(STORAGE.selectorsCache);
  setStatus(t("msg_saved"), { near: "selectors" });
});

// 診断:アクティブなタブ(note)の content script にレポートを作らせてコピーする。
// 今のタブが追加の対応先のページなら、そちらの content script にレポートを作らせる(#118)。
// SNS の投稿画面なら、今のタブに診断の関数を入れて作らせる(#450)
$("diagnose").addEventListener("click", async () => {
  const showReport = async (report: string) => {
    $<HTMLTextAreaElement>("diagnose-out").value = report;
    $<HTMLButtonElement>("diagnose-copy").disabled = false;
    // 取得と同時にコピーも試す(別ウィンドウ等でクリップボードが使えないことがあるので、失敗しても結果は欄に残す)
    const copied = await navigator.clipboard.writeText(report).then(() => true, () => false);
    if (copied) showCopied();
    setStatus(copied ? t("msg_copied") : t("msg_fetched_press_copy"), { near: "diagnose" });
  };
  try {
    const snsTab = await findSnsTab();
    if (snsTab) {
      await showReport(await diagnoseSnsTab(snsTab));
      return;
    }
    const extraTab = await findExtraSiteTab();
    if (extraTab && !(await chromeExtraSiteApi.hasPermission())) {
      throw new Error("このサイトは、まだ使えるようにしていません。案内の「使えるようにする」を押してください。");
    }
    const tab = extraTab ?? (await findNoteTab());
    if (!tab?.id) throw new Error(t("msg_open_note_editor_first"));
    const res = (await chrome.tabs.sendMessage(tab.id, { type: "diagnose" } satisfies Message).catch(() => null)) as
      | DiagnoseResponse
      | null;
    if (!res) {
      throw new Error(extraTab ? "今開いているページを再読み込みしてから、もう一度押してください。" : t("msg_reload_note_tab"));
    }
    if (!res.ok) throw new Error(res.error);
    await showReport(res.report);
  } catch (e) {
    setStatus((e as Error).message, { error: true, near: "diagnose" });
  }
});
$("diagnose-copy").addEventListener("click", async () => {
  const out = $<HTMLTextAreaElement>("diagnose-out");
  if (!out.value) return;
  const copied = await navigator.clipboard.writeText(out.value).then(() => true, () => false);
  if (copied) showCopied();
  else {
    out.focus();
    out.select();
  }
  setStatus(copied ? t("msg_copied") : t("msg_copy_failed"), { error: !copied, near: "diagnose" });
});

void showAccount();

/** GitHub から読み込んでいるあいだは、読み込むボタンを押せないようにする(続けて押して何度も取りに行かないように) */
async function whileLoadingGitHub(run: () => Promise<void>) {
  const buttons = [$<HTMLButtonElement>("github-load"), $<HTMLButtonElement>("github-pick-load")];
  if (buttons.some((b) => b.disabled)) return;
  for (const b of buttons) b.disabled = true;
  try {
    await run();
  } catch (e) {
    setStatus((e as Error).message, { error: true, near: "github" });
  } finally {
    for (const b of buttons) b.disabled = false;
  }
}

$("github-load").addEventListener("click", () => {
  // リリースの URL(#401)なら、押したその場で権限を求める(ボタンを押した直後でないと、Chrome が許可の画面を出さない)
  const release = parseReleaseUrl(githubUrlEl.value);
  if (release) {
    // 許可の画面が出ると、ツールバーのポップアップは閉じる。開き直したときに URL を戻して続けて読めるよう、先に覚えておく
    // 「使うトークン」の選択も一緒に覚える(覚える前に閉じても、開き直したときに同じトークンで読む)
    void chrome.storage.session.set({ [STORAGE.pendingReleaseUrl]: { url: githubUrlEl.value.trim(), token: chosenGitHubTokenId(), at: Date.now() } });
  }
  const permitted = release ? chrome.permissions.request({ origins: RELEASE_ORIGINS }) : Promise.resolve(true);
  loadFromGitHub(release, permitted);
});

/** リリースの読み込みで権限を求めたあと、開き直したポップアップで続けて読む長さ(これより前に覚えた URL は戻さない) */
const PENDING_RELEASE_MS = 10 * 60 * 1000;

/** 覚えておいたリリースの URL が、続けて読むものか(古い・形が違うものは使わない) */
function readPendingRelease(raw: unknown) {
  const p = raw as { url?: unknown; token?: unknown; at?: unknown } | undefined;
  if (!p || typeof p.url !== "string" || typeof p.at !== "number" || Date.now() - p.at > PENDING_RELEASE_MS) return null;
  const release = parseReleaseUrl(p.url);
  return release && { url: p.url, token: p.token, release };
}

// 前に読み込んだ md を戻す(#356)。下の続きの読み込みがあるときは、そちらを優先する。
// 読むのは、下の読み取りが URL を消すより先(どちらも、開いたときにすぐ頼むため)
if (!isWindow) void restoreLastSource((raw) => readPendingRelease(raw) !== null);
$("last-source-clear").addEventListener("click", () => void clearLastSource());

// 許可の画面でポップアップが閉じたあとに開き直したら、URL を戻し、許可されていれば続けて読む(URL を入れ直さなくてよいように)
void chrome.storage.session.get(STORAGE.pendingReleaseUrl).then(async (s) => {
  if (s[STORAGE.pendingReleaseUrl]) await chrome.storage.session.remove(STORAGE.pendingReleaseUrl);
  const p = readPendingRelease(s[STORAGE.pendingReleaseUrl]);
  // 続きの読み込みが無ければ、前に読み込んだ URL を欄に入れておく(読み込みは、押すまで始めない)
  if (!p) return prefillGitHubUrl();
  if (githubUrlEl.value.trim()) return;
  githubUrlEl.value = p.url;
  $<HTMLDetailsElement>("github-fold").open = true;
  // 「使うトークン」を URL のアカウントに合わせて選び直し、閉じる前に選んでいたトークンに戻す
  await restoreGitHubTokenChoice(p.token);
  if (await chrome.permissions.contains({ origins: RELEASE_ORIGINS })) loadFromGitHub(p.release, Promise.resolve(true));
});

/** GitHub の URL(記事のフォルダ・md・PR・リリース)から読み込む。permitted はリリースを読む権限(リリースでなければ true) */
function loadFromGitHub(release: ReturnType<typeof parseReleaseUrl>, permitted: Promise<boolean>) {
  void whileLoadingGitHub(async () => {
  githubPickEl.hidden = true;
  githubArticleEl.replaceChildren();
  // 選んだ「使うトークン」を URL のアカウント・組織に覚える(このあとの取得は、覚えたトークンだけを送る)
  await rememberChosenGitHubToken();
  const input = githubUrlEl.value.trim();
  if (release) {
    const ok = await permitted;
    // 閉じずに済んだ(ウィンドウで開いている)ときは、覚えた URL は要らない
    await chrome.storage.session.remove(STORAGE.pendingReleaseUrl);
    if (!ok) throw new Error(t("msg_release_permission_denied"));
    setStatus(t("msg_release_fetching", [release.tag]), { near: "github" });
    const { items, skipped } = await fetchReleaseFiles(release);
    // 読まなかったファイル(動画など)は、受け取りの知らせのあとに足す
    // 前に同じリリースで選んだ md があれば、聞かずにそれを読む。もうその md が入っているときに押したら、選び直せるように聞く
    const before = await rememberedMdPath(input);
    const mdPath = before !== state.pickedMdName && items.some((i) => i.path === before) ? before : undefined;
    await loadBundle(items, t("msg_release_label", [release.tag]), { near: "github", mdPath, onLoaded: (path) => rememberGitHubUrl(input, path), note: skipped.length ? `\n${t("msg_release_skipped", [skipped.join(", ")])}` : "" });
    return;
  }
  const pull = parsePullUrl(input);
  if (!pull) {
    setStatus(t("msg_github_fetching"), { near: "github" });
    await loadGitHubArticle(input);
    await rememberGitHubUrl(input);
    return;
  }
  setStatus(t("msg_pr_finding"), { near: "github" });
  const { articles } = await findPullArticlesOnGitHub(pull);
  // PR のブランチがフォークにあれば、記事もそこから読むので、同じトークンを使うよう覚える
  if (articles[0]) await rememberChosenGitHubTokenForArticle(articles[0].url);
  if (articles.length === 1) {
    setStatus(t("msg_github_fetching"), { near: "github" });
    await loadGitHubArticle(articles[0].url, articles[0].label);
    await rememberGitHubUrl(input);
    return;
  }
  for (const a of articles) githubArticleEl.append(new Option(a.label, a.url));
  setStatus(t("msg_pr_pick", [articles.length]), { near: "github" });
  githubPickEl.hidden = false;
  });
}

$("github-pick-load").addEventListener("click", () => void whileLoadingGitHub(async () => {
  const opt = githubArticleEl.selectedOptions[0];
  if (!opt) return;
  // 一覧を出したあとに「使うトークン」を選び直していても、今の選択で読む(フォークの記事にも同じ選択を使う)
  await rememberChosenGitHubToken();
  await rememberChosenGitHubTokenForArticle(opt.value);
  setStatus(t("msg_github_fetching"), { near: "github" });
  await loadGitHubArticle(opt.value, opt.text);
  await rememberGitHubUrl(githubUrlEl.value);
}));
// 欄を空にしたら、覚えた URL も消す(次に開いたときに戻さない)
githubUrlEl.addEventListener("input", () => {
  if (!githubUrlEl.value.trim()) void forgetGitHubUrl();
});
markdownEl.addEventListener("paste", () => {
  if (markdownEl.selectionStart === 0 && markdownEl.selectionEnd === markdownEl.value.length) forgetSource();
});
markdownEl.addEventListener("input", () => {
  if (!markdownEl.value.trim()) forgetSource();
  checkTargetNow();
});
markdownEl.addEventListener("change", () => {
  // 上級者向けの貼り付け・編集後(フォーカスが外れたとき)。ユーザーが直した欄は上書きしない
  if (markdownEl.value.trim()) fillFieldsFromMarkdown(markdownEl.value, { newSource: false });
  saveLastSource(); // 直したあとの md を置く(空にしたら消す)
});

markdownFileEl.addEventListener("change", async () => {
  const file = markdownFileEl.files?.[0];
  if (!file) return;
  try {
    if (isZip(file)) await loadBundle(await zipItems(file), file.name);
    else await loadMarkdownFile(file);
  } catch (e) {
    setStatus((e as Error).message, { error: true, near: "drop" });
  }
});
// ポップアップのどこにドロップしても md として読む(テキストのドロップは既定の挙動に任せる)
document.body.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  document.body.classList.add("dropping");
});
document.body.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) document.body.classList.remove("dropping");
});
document.body.addEventListener("drop", async (e) => {
  document.body.classList.remove("dropping");
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length === 0) return;
  e.preventDefault();
  // フォルダは webkitGetAsEntry でたどる。ドロップのイベントを抜けると読めなくなるので、await の前に取っておく
  const entries = Array.from(e.dataTransfer?.items ?? [])
    .map((i) => i.webkitGetAsEntry?.())
    .filter((x): x is FileSystemEntry => !!x);
  try {
    if (entries.some((x) => x.isDirectory)) {
      const items = await collectFolderFiles<File>(entries as unknown as Array<FsFileEntry<File> | FsDirEntry<File>>, isBundleFile, MAX_ZIP_ENTRIES);
      await loadBundle(items, t("msg_folder_label", [entries.filter((x) => x.isDirectory).map((x) => x.name).join(", ")]));
      return;
    }
    if (files.length === 1 && isZip(files[0])) {
      await loadBundle(await zipItems(files[0]), files[0].name);
      return;
    }
    await loadLooseFiles(files);
  } catch (err) {
    setStatus((err as Error).message, { error: true, near: "drop" });
  }
});

// 「md ファイルを選ぶ」「画像を選ぶ」は本物の button(キーボードでも押せる)。隠した file input を開く。
// 拡張内の file input でも、クリックは必ず safeClick() を通す(AGENTS.md)
$("pick-md").addEventListener("click", () => safeClick(markdownFileEl, "popup.pickMarkdown"));
// 「画像を選ぶ」は、ドロップと同じく振り分ける: md の本文に ![説明](ファイル名) で書いてある画像は本文の画像、それ以外の 1 枚は見出し画像(#226)。
// 貼り付けた md でも、本文の画像をここから足せるように
const pickImagesEl = $<HTMLInputElement>("pick-images");
$("pick-image").addEventListener("click", () => safeClick(pickImagesEl, "popup.pickImage"));
pickImagesEl.addEventListener("change", async () => {
  const files = Array.from(pickImagesEl.files ?? []);
  pickImagesEl.value = ""; // 同じ画像をもう一度選んでも change が出るように
  if (files.length === 0) return;
  try {
    await loadLooseFiles(files);
  } catch (e) {
    setStatus((e as Error).message, { error: true, near: "drop" });
  }
});

// ① の「md を貼り付ける」(#226)。「読み込む」を押すと、md ファイルを選んだときと同じく ② に内容が出る。
// ファイルと貼り付けの両方を入れたときは、あとから入れたほうを使う(どちらも読み込むたびに入れ替える)
$("paste-load").addEventListener("click", async () => {
  try {
    await loadPastedMarkdown($<HTMLTextAreaElement>("paste-md").value);
  } catch (e) {
    setStatus((e as Error).message, { error: true, near: "drop" });
  }
});

for (const el of [titleEl, hashtagsEl, magazineEl, priceEl]) el.addEventListener("input", renderFieldsSummary);
titleEl.addEventListener("input", () => {
  fieldsEdited.title = true;
  titleEl.classList.toggle("missing", !titleEl.value.trim());
});
hashtagsEl.addEventListener("input", () => (fieldsEdited.hashtags = true));
magazineEl.addEventListener("input", () => (fieldsEdited.magazine = true));
priceEl.addEventListener("input", () => (fieldsEdited.price = true));

thumbnailEl.addEventListener("change", renderPicked);

// 本体
submitEl.addEventListener("click", () => void submitArticle(false));
// 書き換えられる記事を開いていても、新しい下書きとして作れるように(#174)
submitNewEl.addEventListener("click", () => void submitArticle(true));

// 版はいちばん下にいつも出す。続けて押すと一言が出る(見た目の遊び。機能の解放・通信・保存はしない。#198)
{
  const versionEl = $<HTMLButtonElement>("version");
  const eggEl = $("version-egg");
  versionEl.textContent = `v${chrome.runtime.getManifest().version}`;
  let taps = { count: 0, at: 0 };
  // マウスで押したときは、ボタンにフォーカスを移さない(押したあとに枠が残るため。#209)。
  // Tab で移ったときは、今までどおり枠が出る
  versionEl.addEventListener("mousedown", (e) => e.preventDefault());
  versionEl.addEventListener("click", () => {
    const now = Date.now();
    taps = { count: nextTapCount(taps, now), at: now };
    const msg = versionTapMessage(taps.count);
    eggEl.hidden = !msg;
    eggEl.textContent = msg ?? "";
    if (taps.count >= VERSION_TAPS) taps = { count: 0, at: 0 };
  });
}
