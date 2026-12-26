// note.com のタブで動く content script。
// chrome.storage に pending の記事があれば、エディタに入力して公開ボタンの手前で止まる。
// ログイン状態はこのタブのものをそのまま使う(拡張は Cookie に触らない)。
import { t } from "./lib/i18n";
import { buildDiagnosticReport } from "./lib/diagnose";
import { articleKey, isSameArticle, lockArticleKey, type ArticleKeyRef } from "../../shared/article-key";
import { hasTocHeadings } from "../../shared/toc";
import { diagnoseCurrentUser, fetchCurrentUser, type CurrentUser } from "../../shared/current-user";
import { checkNoteAccount, noteAccountMismatchMessage, noteAccountUnknownMessage } from "../../shared/note-account";
import { NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS } from "../../shared/forbidden-click";
import { checkNoteUrl, noteEditKey, noteUrlProblem, rewriteSkippedLines } from "../../shared/note-rewrite";
import { leftoverLines, leftoverMessage } from "../../shared/rewrite-leftover";
import { htmlToText } from "../../shared/markdown-safe";
import { tableAsListNote } from "../../shared/table-list";
import { STORAGE, type AccountResponse, type ArticlePayload, type DiagnoseResponse, type Message, type NoteArticleResponse, type NoteRewriteResponse, type Selectors, type SelectorsResponse, type WhoAmIResponse } from "./lib/types";
import { bodiesEmpty, clearBody, bodyText, scrollToTop, fillTitle, type TocRef, insertToc, pasteBody, embedUrlLines, insertBodyImages, paywallLineAnchor, checkPaywallLineKept, paywallLineUnknownNoText, PaywallLineError } from "./lib/content/editor-steps";
import { EXISTING_EYECATCH, setThumbnail } from "./lib/content/eyecatch";
import { fillPublishSettings, setPaidPrice, setPaywallLine, selectMagazine } from "./lib/content/publish-settings";
import { step, banner, StopError } from "./lib/content/banner";
import { waitFor, findByText, sleep } from "./lib/content/dom";
import { withForbid } from "./lib/safe-click";

const PENDING_TTL_MS = 10 * 60 * 1000;
/** 工程の結果に入れる、アカウントを確かめられなかったときの行の名前(#102) */
const accountStep = () => t("page_step_account");
/** ポップアップがタブを開いてから tabId を埋めるまでの猶予 */
const TAB_ID_WAIT_MS = 3_000;

// ポップアップからの診断要求。pending の有無に関係なく、note のどのページでも応える
chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse: (r: DiagnoseResponse | AccountResponse | NoteArticleResponse | NoteRewriteResponse) => void) => {
  if (msg?.type === "diagnose") {
    requestSelectors()
      .then(async ({ selectors }) => {
        // ログイン中のユーザーの問い合わせ(#106)も 1 回だけ行い、応答の有無・状態・道筋と文字数だけを出す
        const currentUser = await diagnoseCurrentUser(selectors.account, location.origin);
        sendResponse({ ok: true, report: buildDiagnosticReport(selectors, currentUser) });
      })
      .catch((e) => sendResponse({ ok: false, error: (e as Error).message }));
    return true; // 非同期で sendResponse する
  }
  if (msg?.type === "account") {
    // ポップアップを開いたときに 1 回だけ来る。読めなければ null(ポップアップには何も出さない)
    requestSelectors()
      .then(({ selectors }) => readAccount(selectors))
      .catch(() => null)
      .then((account) => sendResponse({ account }));
    return true;
  }
  if (msg?.type === "noteArticle") {
    // 書き換える前の確かめ(#174)。開いている記事の ID と、タイトルの欄の今の文字を返すだけ(書き込まない)
    requestSelectors()
      .then(({ selectors }) => readTitleText(selectors))
      .catch(() => "")
      .then((title) => sendResponse({ key: noteEditKey(location.href), title }));
    return true;
  }
  if (msg?.type === "noteRewrite") {
    // ポップアップが、このタブ向けの pending(書き換え)を置いてから送ってくる(#174)。ページは読み込み直さない
    if (running) {
      sendResponse({ ok: false, error: t("page_busy") });
      return;
    }
    sendResponse({ ok: true });
    void run();
    return;
  }
});

/** 入れている途中か(読み込み時と、書き換えの知らせで 2 回動かないように) */
let running = false;

async function run() {
  if (running) return;
  running = true;
  try {
    await main();
  } catch (e) {
    banner(t("page_error", [(e as Error).message]), "error");
  } finally {
    running = false;
  }
}

/** タイトルの欄の今の文字(#174)。読めなければ空 */
function readTitleText(S: Selectors): string {
  const el = document.querySelector<HTMLElement>(S.title);
  if (!el) return "";
  const v = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : (el.textContent ?? "");
  return v.replace(/\s+/g, " ").trim().slice(0, 120);
}

/**
 * ログイン中の note アカウント(#106)。読めなければ null。投げない。
 * 名前・ID・アイコンの URL は、バナーやポップアップに出すだけ。保存しない・外へ送らない
 */
function readAccount(S: Selectors): Promise<CurrentUser | null> {
  return fetchCurrentUser(S.account, location.origin).catch(() => null);
}

void run();

async function main() {
  const article = await getPendingForThisTab();
  if (!article) return;

  const { selectors: S, source } = await requestSelectors();

  if (new RegExp(S.loginUrlPattern).test(location.href)) {
    banner(t("page_not_logged_in"), "error", [], null, true);
    return;
  }

  // エディタ以外のページ(トップ等)で動いてしまわないよう、タイトル欄が出るまで待つ。出なければ何もしない
  const titleEl = await waitFor(S.title, 15_000).catch(() => null);
  if (!titleEl) return;

  // 二重実行防止:ここで pending を消す(失敗しても再実行はポップアップから)
  await chrome.storage.local.remove(STORAGE.pendingArticle);

  // 記事が note_account を指定していれば、工程を始める前にログイン中のアカウントと比べる(#102)。
  // 違えば何も入れずに止める。読めなければ止めずに進み、バナーで注意する。指定が無ければ比べない(今までどおり)
  const results: string[] = [];
  let checkedAccount: CurrentUser | null | undefined;
  if (article.noteAccount) {
    banner(t("page_checking_account"));
    checkedAccount = await readAccount(S);
    const check = checkNoteAccount(article.noteAccount, checkedAccount);
    if (check.kind === "mismatch") {
      banner(`⚠️ ${noteAccountMismatchMessage(check)}`, "error", [], null, true);
      return;
    }
    if (check.kind === "unknown") results.push(`${accountStep()} ⚠️ ${noteAccountUnknownMessage(check)}`);
  }

  if (article.rewriteKey && !(await isNewDraft(S, article, article.rewriteKey, titleEl))) {
    // 書き換えかどうかは、ここ 1 か所で決める。書き換えのあいだは、どの工程のクリックも「下書き保存」「公開に進む」を押せない(#193)
    await withForbid(NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS, () => rewriteArticle(S, article, titleEl, results, checkedAccount ?? null, source));
    return;
  }

  banner(t("page_entering", [source]));
  // どの記事で始めたか。バナーのボタンを押したときに別の記事が開いていれば入れない。
  // 新規作成から始めたときは、保存で id が付いた時点でその id に固定する(別の記事に移ったあとで "new" が何にでも一致しないように)
  const keyRef: ArticleKeyRef = { key: articleKey(location.pathname) };
  watchArticleKey(keyRef);

  await step(t("page_step_title"), results, () => fillTitle(titleEl, article));
  // 目次は「カーソルのある行の次の行」に入るので、本文を貼る前の空の本文で入れ、本文はその下に貼る
  const tocRef: TocRef = { node: null };
  // 見出しが無い記事に目次を入れると中身の無い目次になるので、入れずに知らせる
  if (article.insertToc && !hasTocHeadings(article.html)) results.push(t("page_toc_skipped"));
  else if (article.insertToc) await step(t("page_step_toc"), results, () => insertToc(S, tocRef));
  await step(t("page_step_body"), results, () => pasteBody(S, article, tocRef));
  if (article.tableLists) results.push(tableAsListNote(article.tableLists));
  if (article.images?.length || article.imageNotes?.length) await step(t("page_step_body_images"), results, () => insertBodyImages(S, article));
  if (article.embedUrls) await step(t("page_step_embeds"), results, () => embedUrlLines(S));
  const goOn = await step(t("page_step_thumb"), results, () => setThumbnail(S, article));
  // 本文を貼ったり見出し画像を入れたりすると、画面が本文の途中や最後まで動く。確かめやすいよう、エディタのいちばん上に戻す
  scrollToTop(titleEl);
  const proceed = { label: t("page_proceed"), onClick: () => runPublishSettings(S, article, results, keyRef) };
  // 入れ終えたので、どのアカウントで作ったかを 1 回だけ読む(#106)。読めなければ出さない。公開設定まで一気に進むときは、そちらで読む
  // 先にアカウントを確かめて読めていれば、それを使う(同じ問い合わせを 2 回しない)
  const account = article.skipBodyReview && goOn ? null : (checkedAccount ?? (await readAccount(S)));
  if (!goOn) {
    // 見出し画像のアップロードを確認できないまま公開設定へ移ると、アップロードが途中で切れる可能性があるので、ここで止める
    banner(
      accountWarning(results) +
        `${t("page_thumb_unconfirmed")}\n\n${results.join("\n")}`,
      "warn",
      [proceed],
      account,
    );
    return;
  }
  if (!article.skipBodyReview) {
    // 本文を確認してから公開設定へ。公開設定を「キャンセル」で閉じるとハッシュタグとマガジンが note 側で消えるので、
    // 本文の確認・下書き保存・プレビューを先に済ませてもらう
    // 途中の工程(タイトル・本文など)が失敗していても step() は先へ進むので、ここで ✗ を見て文言と色を変える
    const failed = results.some((r) => r.includes("✗"));
    banner(
      accountWarning(results) +
        (failed
          ? `${t("page_partial")}\n\n`
          : `${t("page_draft_done")}\n\n`) +
        results.join("\n"),
      failed ? "warn" : "ok",
      [proceed],
      account,
    );
    return;
  }
  await runPublishSettings(S, article, results, keyRef);
}

/** 空の下書きと決める前に、空のままかを見張る時間。記事の中身は、欄が出たあとから入ることがある */
const NEW_DRAFT_SETTLE_MS = 1_500;

/**
 * 開いている編集画面が、まだ何も書いていない新しい下書きか。note の新規投稿は、すぐに /notes/<id>/edit の URL になるので、
 * URL だけではすでにある記事と見分けられず、書き換えとして扱うと「公開設定を入れる」が出なかった(2026-12-23 実機)。
 * 新しい下書きなら、新規作成と同じ流れで入れる(「公開設定を入れる」を出す)。タイトルの無い記事は公開できないので、公開済みの記事は空にならない。
 * 迷うとき(note_url で記事を指定している・タイトル・本文・見出し画像のどれかがある・別の記事に移った)は false にして、書き換えとして扱う
 */
async function isNewDraft(S: Selectors, article: ArticlePayload, key: string, titleEl: HTMLElement): Promise<boolean> {
  const blank = () =>
    !article.noteUrl &&
    articleKey(location.pathname) === key &&
    titleEl.isConnected &&
    readTitleText(S) === "" &&
    bodiesEmpty(S) &&
    !paywallLineAnchor(S) &&
    !document.querySelector(EXISTING_EYECATCH);
  const until = Date.now() + NEW_DRAFT_SETTLE_MS;
  while (blank()) {
    if (Date.now() >= until) return true;
    await sleep(100);
  }
  return false;
}

/** 書き換えのあとに、前の本文が残っていないかを確かめる工程の名前(#296) */
const leftoverStep = () => t("page_step_leftover");

/**
 * 開いている記事の編集画面を、md の内容で書き換える(#174)。
 * タイトル・本文(今の本文を消してから)・目次・本文の画像・埋め込み・見出し画像を入れて止まる。
 * 公開設定の画面に移ると記事が保存される可能性があるので、「公開に進む」は押さず、公開設定(ハッシュタグ・マガジン・価格・有料ライン)は入れない。
 * 「更新する」「下書き保存」も押さない。保存せずに閉じれば、記事は変わらない。
 * 呼ぶ側が withForbid で包むので、工程が「下書き保存」「公開に進む」を押そうとしても止まる(#193)
 */
async function rewriteArticle(S: Selectors, article: ArticlePayload, titleEl: HTMLElement, results: string[], account: CurrentUser | null, source: string) {
  const open = articleKey(location.pathname);
  if (open !== article.rewriteKey) {
    banner(t("page_rw_other_article"), "error", [], null, true);
    return;
  }
  const problem = noteUrlProblem(checkNoteUrl(article.noteUrl, open));
  if (problem) {
    banner(`⚠️ ${problem}`, "error", [], null, true);
    return;
  }

  banner(t("page_rewriting", [source]));
  const keyRef: ArticleKeyRef = { key: open };
  await step(t("page_step_title"), results, () => fillTitle(titleEl, article));
  // 前の本文の文字を覚えておく。入れ終えたあとに残っていないかを確かめるため(#296)
  const before = bodyText(S);
  // 有料記事の有料ライン(本文の中の 1 ブロック)のすぐ上の段落の文字。本文を入れ直すとラインも消え、note が先頭に置き直すので、
  // 入れ終えたあとに同じ段落の下にあるかを確かめ、違えば知らせて、引き直せるようにする
  const oldLineAnchor = paywallLineAnchor(S);
  // 今の本文を消せなかったら、本文の工程(目次・本文・画像・埋め込み)は入れない(前の本文と混ざらないように)
  const cleared = await step(t("page_step_clear"), results, () => clearBody(S));
  if (cleared) {
    const tocRef: TocRef = { node: null };
    if (article.insertToc && !hasTocHeadings(article.html)) results.push(t("page_toc_skipped"));
    else if (article.insertToc) await step(t("page_step_toc"), results, () => insertToc(S, tocRef));
    await step(t("page_step_body"), results, () => pasteBody(S, article, tocRef));
    if (article.tableLists) results.push(tableAsListNote(article.tableLists));
    if (article.images?.length || article.imageNotes?.length) await step(t("page_step_body_images"), results, () => insertBodyImages(S, article));
    if (article.embedUrls) await step(t("page_step_embeds"), results, () => embedUrlLines(S));
    // 有料記事で、消したはずの前の本文が新しい本文の下に残ったことがある(#296)。残っていたら ✗ にして知らせる
    await step(leftoverStep(), results, () => {
      // 新しい本文には、md の本文と、入れる画像のキャプションを含める(キャプションは article.html に入っていない)
      const fresh = [htmlToText(article.html), ...(article.images ?? []).map((i) => i.caption ?? "")].join("\n");
      const left = leftoverLines(before, fresh, bodyText(S));
      if (left.length) throw new StopError(leftoverMessage(left));
      return t("page_leftover_none");
    });
  } else {
    results.push(t("page_body_skipped"));
  }
  // 引き直す位置: md に「ここから有料」の印があればその位置、無ければ前のラインのすぐ上の段落。
  // 前のラインが先頭にあったときは(md に印が無ければ)引く位置が分からないので、下で「先頭にある」とだけ知らせる。すぐ上が文字の無いブロック(画像・区切り線など)なら、確かめられないと知らせる
  const lineAnchor = article.paywallAnchor ?? oldLineAnchor?.text ?? "";
  // md に印があれば、前の本文にラインが見つからなくても確かめる(見つからないまま何も知らせず、引くボタンも出ないことがあった。2026-12-23 実機)
  const checkLine = cleared && (!!article.paywallAnchor || (oldLineAnchor !== undefined && !oldLineAnchor.first));
  let lineError: PaywallLineError | undefined;
  if (checkLine) {
    await step(t("page_step_rw_paywall"), results, () => {
      try {
        return lineAnchor ? checkPaywallLineKept(S, lineAnchor, oldLineAnchor !== undefined) : paywallLineUnknownNoText();
      } catch (e) {
        if (e instanceof PaywallLineError) lineError = e;
        throw e;
      }
    });
  }
  // 書き換える前からラインが先頭にあった(前の書き換えで先頭に移ったまま下書きに残っていたなど)ときは、前と比べても変わらないが、
  // 保存すると記事の全部が有料になるので知らせる。ラインが見つからないときは、無料の記事と見分けられないので、詳細に 1 行だけ出す
  let lineAtTop = false;
  if (cleared && !article.paywallAnchor) {
    if (oldLineAnchor?.first) {
      const now = paywallLineAnchor(S);
      lineAtTop = !now || now.first;
      results.push(`${t("page_step_rw_paywall")} ⚠️ ${t("page_rw_line_top")}`);
    } else if (!oldLineAnchor) {
      results.push(`${t("page_step_rw_paywall")} —(${t("page_rw_line_none")})`);
    }
  }
  // 見出し画像は、ボタンを selectors の指定か文字で見つけたときだけ入れる(位置で探すと、すでにある見出し画像の
  // 「削除」などのアイコンを押すおそれがあるため)
  await step(t("page_step_thumb"), results, () => setThumbnail(S, article, { guessButton: false }));
  scrollToTop(titleEl);
  // 入れ終えたあとで別の記事に移っていたら(keyRef と違えば)、知らせだけ変える。拡張はこのあと何も押さない
  const moved = !isSameArticle(keyRef.key, articleKey(location.pathname));

  const failed = results.some((r) => r.includes("✗"));
  // 前の本文が残っているときは、保存すると前の本文ごと公開されるので、たたんだままでも見える 1 行目で止める(#296)
  const leftover = results.some((r) => r.startsWith(`${leftoverStep()} ✗`));
  // 有料ラインが動いたとき(確かめられないときも)、保存すると有料の範囲が変わるので、たたんだままでも見える 1 行目で知らせる
  const lineHead = lineError ? t(lineError.unknown ? "page_rw_line_unknown_head" : lineError.missing ? "page_rw_line_missing_head" : "page_rw_line_head") : lineAtTop ? t("page_rw_line_top_head") : "";
  const skipped = rewriteSkippedLines(article);
  const skippedText = skipped.length ? `${t("page_rw_skipped_head")}\n${skipped.join("\n")}\n\n` : "";
  // 引き直したあとのバナーにも、ほかの工程の結果(前の本文が残っている・失敗した工程)を引き継ぐ
  const otherFailed = moved || results.some((r) => r.includes("✗") && !r.startsWith(`${t("page_step_rw_paywall")} ✗`));
  // 有料ラインが動いただけ(ほかは全部入った)なら、失敗ではなく「あと 1 つの手順」として出す。
  // 「一部は書き換えられませんでした」と ✗ では、書き換えに失敗したと受け取られた(実機)
  const lineOnly = !!(lineError?.redraw && lineAnchor && !leftover && !otherFailed);
  // 途中で別の記事に移ったときの失敗は、開き直せば済むので「不具合を報告」を出さない
  const reportable = leftover || (otherFailed && !moved);
  const prior: RewritePrior = {
    results,
    skippedText,
    leftover,
    otherFailed,
    reportable,
    lineTodo: lineOnly ? t("page_rw_line_todo", [lineError!.where]) : undefined,
  };
  const actions =
    lineError?.redraw && lineAnchor ? [{ label: t("page_line"), onClick: () => runRewritePaywallLine(S, lineAnchor, keyRef, account, prior) }] : [];
  if (lineOnly) {
    banner(
      accountWarning(results) + `${t("page_rw_line_next", [lineError!.shortAnchor])}\n\n` + skippedText + showResults(prior),
      "warn",
      actions,
      account ?? (await readAccount(S)),
      true, // 失敗ではなく、あと 1 つの手順
    );
    return;
  }
  banner(
    accountWarning(results) +
      (lineHead && !leftover ? `${lineHead}\n` : "") +
      (leftover
        ? `${t("page_rw_leftover")}\n\n`
        : moved
        ? `${t("page_rw_moved")}\n\n`
        : failed
          ? `${t("page_rw_partial")}\n\n`
          : `${t("page_rw_done")}\n\n`) +
      skippedText +
      results.join("\n"),
    leftover ? "error" : failed || moved || lineAtTop ? "warn" : "ok",
    actions,
    account ?? (await readAccount(S)),
    !reportable && !(lineError && !moved),
  );
}

/** 書き換えの結果のうち、有料ラインを引き直したあとのバナーにも残すもの */
type RewritePrior = {
  /** 書き換えの各工程の結果(「有料ライン ✗ …」を含む) */
  results: string[];
  /** 書き換えないもの(ハッシュタグなど)の一覧の文。無ければ "" */
  skippedText: string;
  /** 前の本文が残っている(保存してはいけない) */
  leftover: boolean;
  /** 有料ライン以外に失敗した工程がある、または別の記事に移った */
  otherFailed: boolean;
  /** 有料ラインのほかに、不具合かもしれない失敗がある(「不具合を報告」を出す) */
  reportable: boolean;
  /** 有料ラインが動いただけのとき、「有料ライン ✗ …」の行の代わりに出す文(失敗に見せないため)。それ以外は undefined */
  lineTodo?: string;
};

/** 書き換えの結果をバナーに出す文にする。有料ラインが動いただけのときは、その行を「あと 1 つの手順」の言い方に変える */
function showResults(prior: RewritePrior): string {
  const head = `${t("page_step_rw_paywall")} ✗`;
  return prior.results.map((r) => (prior.lineTodo && r.startsWith(head) ? `${t("page_step_rw_paywall")} → ${prior.lineTodo}` : r)).join("\n");
}

/**
 * 書き換えのバナーの「有料ラインを引く」から呼ぶ。人が自分で公開設定の画面(「公開に進む」の先)を開いたあとに、
 * 「有料エリア設定」を押して anchor の段落の下にラインを引き、止まる。「公開に進む」「更新する」「投稿する」は押さない。
 * 書き換えと同じく、押さない文字(下書き保存・公開に進む)を足して包む。
 * ラインを引いても、前の本文の残りやほかの工程の失敗は直らないので、書き換えの結果(prior)を引き継いで出す
 */
async function runRewritePaywallLine(S: Selectors, anchor: string, keyRef: ArticleKeyRef, account: CurrentUser | null, prior: RewritePrior) {
  const again = [{ label: t("page_line"), onClick: () => runRewritePaywallLine(S, anchor, keyRef, account, prior) }];
  const priorText = (head: string) => `${head}\n\n${prior.skippedText}${showResults(prior)}`;
  // 前の本文が残っているときは、何を出しても先頭で止める(#296)
  const leftoverHead = prior.leftover ? `${t("page_rw_leftover")}\n\n` : "";
  if (!isSameArticle(keyRef.key, articleKey(location.pathname))) {
    banner(t("page_other_article_back"), "warn", again, account, true);
    return;
  }
  const P = S.publishSettings;
  // 公開設定の画面(「有料エリア設定」のボタンがある)か、有料エリア設定の画面が開いているときだけ引く
  if (!document.querySelector(P.paywallContainer) && !findByText("button", P.paidAreaButtonText)) {
    banner(leftoverHead + priorText(t("page_rw_line_need_screen")), prior.leftover ? "error" : "warn", again, account, !prior.reportable);
    return;
  }
  banner(t("page_drawing_line"));
  const lineResults: string[] = [];
  await withForbid(NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS, () => step(t("page_step_paywall"), lineResults, () => setPaywallLine(S, anchor)));
  const ok = !lineResults.some((r) => r.includes(" ✗ "));
  if (ok) {
    // 書き換えの結果の「有料ライン ✗ …」を、引き直した結果に置き換える
    prior = { ...prior, results: prior.results.map((r) => (r.startsWith(`${t("page_step_rw_paywall")} ✗`) ? lineResults[0] : r)) };
    const head = prior.leftover || prior.otherFailed ? t("page_rw_line_redrawn") : t("page_rw_line_done");
    const rest = prior.leftover ? "" : prior.otherFailed ? `\n${t("page_rw_partial")}` : "";
    banner(leftoverHead + priorText(head + rest), prior.leftover ? "error" : prior.otherFailed ? "warn" : "ok", [], account, !prior.reportable);
    return;
  }
  banner(leftoverHead + priorText(`${t("page_rw_line_failed")}\n${lineResults.join("\n")}`), prior.leftover ? "error" : "warn", again, account);
}

/**
 * アカウントを確かめられなかったとき(#102)、バナーの見える部分の先頭に出す 1 行。たたんだままでも気づけるように。
 * 無ければ空
 */
function accountWarning(results: string[]): string {
  const name = accountStep();
  const line = results.find((r) => r.startsWith(`${name} ⚠️ `));
  return line ? `${line.slice(name.length + 1)}\n` : "";
}

/**
 * 新規作成から始めたときに、保存で記事の id が付くのを見張って印を固定する(note は保存時に URL を /notes/<id>/edit に変える)。
 * 固定できたら見張りをやめる
 */
function watchArticleKey(ref: ArticleKeyRef): void {
  if (ref.key !== "new") return;
  const timer = setInterval(() => {
    lockArticleKey(ref, articleKey(location.pathname));
    if (ref.key !== "new") clearInterval(timer);
  }, 500);
}

/**
 * 「公開に進む」を押してハッシュタグとマガジンを入れ、「投稿する」の手前で止まる。
 * バナーの「公開設定を入れる」「もう一度入れる」からも呼ぶ(公開設定を「キャンセル」で閉じると note 側で消えるため)。
 * 先に済んだ工程の結果(before)はそのまま残し、公開設定の結果だけを付け直す
 */
async function runPublishSettings(S: Selectors, article: ArticlePayload, before: string[], keyRef: ArticleKeyRef) {
  // 始めたときと別の記事が開いていたら入れない(別の記事の公開設定を書き換えないため)。元の記事に戻れば同じボタンで続けられる
  const now = articleKey(location.pathname);
  lockArticleKey(keyRef, now);
  if (!isSameArticle(keyRef.key, now)) {
    banner(
      `${t("page_other_article_back")}\n\n${before.join("\n")}`,
      "warn",
      [{ label: t("page_retry"), onClick: () => runPublishSettings(S, article, before, keyRef) }],
      null,
      true,
    );
    return;
  }
  banner(t("page_publish_entering"));
  const results = [...before];
  const price = article.price;
  const anchor = article.paywallAnchor;
  if (price && anchor !== undefined && document.querySelector(S.publishSettings.paywallContainer)) {
    // 有料エリア設定の画面(ラインを引く画面)で「もう一度入れる」を押したとき: この画面にはハッシュタグの欄も「公開に進む」も無いので、
    // 公開設定の工程は通らず、有料エリアの工程だけを入れ直す
    results.push(t("page_publish_paywall_screen"));
    await step(t("page_step_paywall"), results, () => setPaywallLine(S, anchor));
  } else {
    // ハッシュタグとマガジンは別の工程にする。マガジンが見つからなくても、ハッシュタグが入ったことは分かるように
    const opened = await step(t("page_step_publish"), results, () => fillPublishSettings(S, article));
    const magazine = article.magazine;
    if (opened && magazine) await step(t("page_step_magazine"), results, () => selectMagazine(S, magazine));
    // 有料・価格も別の工程にする(失敗しても、ハッシュタグとマガジンの結果は残す)
    // step() は普通のエラーでも先へ進む(true を返す)ので、入ったかどうかは記録した結果の行(✗ が無いか)で見る
    let priced = false;
    if (opened && price) {
      await step(t("page_step_price"), results, () => setPaidPrice(S, price, anchor !== undefined));
      priced = !results[results.length - 1]!.includes(" ✗ ");
    }
    // 本文に「ここから有料」の印があっても、ここでは「有料エリア設定」を押さない。「有料エリア設定」を押すと画面が移り、
    // ハッシュタグ・マガジン・価格を見られなくなるので、公開設定の画面でいったん止め、確かめてからバナーの「有料ラインを引く」で進めてもらう
    if (priced && anchor !== undefined) {
      await showPublishResults(S, article, before, keyRef, results, anchor);
      return;
    }
  }
  await showPublishResults(S, article, before, keyRef, results);
}

/**
 * 公開設定の結果をバナーに出す。anchor を渡したときは、公開設定の画面で止めたまま「有料ラインを引く」のボタンを出す
 */
async function showPublishResults(S: Selectors, article: ArticlePayload, before: string[], keyRef: ArticleKeyRef, results: string[], anchor?: string) {
  // 失敗した工程は、たたんだままでも読めるように見出しに出す(「詳細」の中だけだと気づけない)。
  // 工程名は外し、失敗の文言(複数行のこともある)をそのまま ⚠️ 付きで並べる
  const failed = results.filter((r) => r.includes(" ✗ ")).map((r) => r.slice(r.indexOf(" ✗ ") + 3));
  // 公開設定を入れたあとにも、どのアカウントかを 1 回だけ読んで出す(#106)。「投稿する」を押す前に気づけるように
  const account = await readAccount(S);
  const retry = { label: t("page_retry"), onClick: () => runPublishSettings(S, article, before, keyRef) };
  if (anchor !== undefined) {
    const line = { label: t("page_line"), onClick: () => runPaywallLine(S, article, before, keyRef, results, anchor) };
    banner(
      accountWarning(results) +
        (failed.length
          ? `${failed.map((m) => `⚠️ ${m}`).join("\n")}\n${t("page_fix_then_line")}\n\n`
          : `${t("page_publish_done_line")}\n\n`) +
        results.join("\n"),
      failed.length ? "warn" : "ok",
      [line, retry],
      account,
    );
    return;
  }
  banner(
    accountWarning(results) +
      (failed.length
        ? `${failed.map((m) => `⚠️ ${m}`).join("\n")}\n${t("page_fix_then_post")}\n\n`
        : `${t("page_publish_done")}\n\n`) +
      results.join("\n"),
    failed.length ? "warn" : "ok",
    [retry],
    account,
  );
}

/**
 * バナーの「有料ラインを引く」から呼ぶ。「有料エリア設定」を押し、本文の印の位置にラインを引いて止まる。
 * その画面の「投稿する」「キャンセル」は押さない
 */
async function runPaywallLine(S: Selectors, article: ArticlePayload, before: string[], keyRef: ArticleKeyRef, publishResults: string[], anchor: string) {
  // 公開設定を入れたときと別の記事が開いていたら引かない
  if (!isSameArticle(keyRef.key, articleKey(location.pathname))) {
    const retry = { label: t("page_retry"), onClick: () => runPublishSettings(S, article, before, keyRef) };
    banner(`${t("page_other_article_retry")}\n\n${publishResults.join("\n")}`, "warn", [retry], null, true);
    return;
  }
  banner(t("page_drawing_line"));
  const results = [...publishResults];
  await step(t("page_step_paywall"), results, () => setPaywallLine(S, anchor));
  await showPublishResults(S, article, before, keyRef, results);
}

/**
 * selectors は service worker に読んでもらう。content script は note.com の origin で動くので、
 * 同梱の selectors.json(chrome-extension://)も GitHub も自分では fetch できない("Failed to fetch" になる)
 */
async function requestSelectors(): Promise<Extract<SelectorsResponse, { ok: true }>> {
  const res = (await chrome.runtime.sendMessage({ type: "selectors" } satisfies Message).catch(() => null)) as SelectorsResponse | null;
  if (!res) throw new Error(t("page_no_response"));
  if (!res.ok) throw new Error(t("page_selectors_failed", [res.error]));
  return res;
}

/**
 * pending の記事が、このタブ(ポップアップが開いたタブ)向けのときだけ返す。
 * 別のタブ(既存の記事の編集など)では何もしない。
 */
async function getPendingForThisTab(): Promise<ArticlePayload | null> {
  const read = async () =>
    ((await chrome.storage.local.get(STORAGE.pendingArticle)) as { pendingArticle?: ArticlePayload })[STORAGE.pendingArticle] ?? null;

  let article = await read();
  if (!article) return null;
  if (Date.now() - article.createdAt > PENDING_TTL_MS) {
    await chrome.storage.local.remove(STORAGE.pendingArticle);
    return null;
  }

  // ポップアップがまだ tabId を埋めていなければ少し待つ。
  // 最初の読み取りとリスナー登録の間に書き込みが入ると取りこぼすので、リスナーを登録してから読み直す
  if (article.tabId === null) {
    article = await new Promise<ArticlePayload | null>((resolve) => {
      const done = (value: ArticlePayload | null) => {
        clearTimeout(timer);
        chrome.storage.onChanged.removeListener(onChange);
        resolve(value);
      };
      const timer = setTimeout(() => done(null), TAB_ID_WAIT_MS);
      function onChange(changes: Record<string, chrome.storage.StorageChange>, area: string) {
        const next = area === "local" ? (changes[STORAGE.pendingArticle]?.newValue as ArticlePayload | undefined) : undefined;
        if (next && next.tabId !== null) done(next);
      }
      chrome.storage.onChanged.addListener(onChange);
      void read().then((again) => {
        if (again && again.tabId !== null) done(again);
      });
    });
    if (!article) return null;
  }

  const me = (await chrome.runtime.sendMessage({ type: "whoami" } satisfies Message).catch(() => null)) as WhoAmIResponse | null;
  if (!me || me.tabId === null || me.tabId !== article.tabId) return null;
  return article;
}
