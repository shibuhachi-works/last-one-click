// ビルドした拡張(extension/dist)を実際の Chromium に読み込み、ポップアップから下書きを作るまでを通しで確かめる。
// 部品ごとのテストでは分からない「拡張として読み込めるか」「依存を上げても md → HTML → note のエディタまで通るか」を見る。
//
// note のエディタは本物の代わりに、同じセレクタに当たる模擬ページを返す(note.com には出ていかない)。
// 先に extension で `npm run build` が要る(CI では build してからこのテストを動かす)。
// ブラウザは playwright の chromium(拡張は headless shell では動かないので、channel: "chromium" を使う)。
// 別の chromium を使う場合は PLAYWRIGHT_CHROMIUM_PATH に実行ファイルのパスを入れる。
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { EXTRA_POST_SERVICE } from "./sns-extra-post.js";
import { chromium, type BrowserContext, type Page, type Route, type Worker } from "playwright";
import { collectClickLabels } from "./click-labels.js";
import { makeZip } from "./zip-fixture.test.js";
import { assertClickAllowed } from "./forbidden-click.js";
import { EXTRA_SITE_HOST, EXTRA_SITE_NEW_SUBMIT_LABEL } from "./extra-site.js";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../extension/dist");

/**
 * ブラウザの表示言語を決める起動の設定。拡張の chrome.i18n.getUILanguage() は、Linux では --lang と環境変数 LANGUAGE で決まる
 * (Playwright の locale はページの navigator.language だけ)。CI の既定は英語なので、日本語の画面を確かめるときは指定する
 */
const uiLangLaunch = (lang: string) => ({ locale: lang, env: { ...process.env, LANGUAGE: lang.replace("-", "_"), LANG: `${lang.replace("-", "_")}.UTF-8` }, args: [`--lang=${lang}`] });
const JA_UI = uiLangLaunch("ja");

// note の記事編集ページを模したもの。タイトル欄と本文(ProseMirror)だけを持ち、貼り付けは text/html をそのまま入れる
const EDITOR = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>note</title></head><body>
  <textarea id="title" placeholder="記事タイトル"></textarea>
  <div id="body" class="ProseMirror" contenteditable="true"><p><br></p></div>
  <div id="spacer"></div>
  <button id="open-menu" type="button" aria-label="メニューを開く">+</button>
  <div id="menu" hidden><button id="toc-setting" type="button">目次</button></div>
  <script>
    const body = document.getElementById("body");
    // カーソルのある本文の行(body の直下の要素)
    const caretBlock = () => {
      const sel = getSelection();
      let n = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
      while (n && n.parentNode !== body) n = n.parentNode;
      return n;
    };
    // 貼り付けは、カーソルのある空の行に text/html を入れる(カーソルが無ければ最後に足す)
    body.addEventListener("paste", (e) => {
      e.preventDefault();
      // 画像のファイルを貼ると、選んでいた文字を消して、その行の後ろに画像を入れる。
      // いったん blob: の画像が入り、アップロードが終わると https の URL に変わる(2026-11-10 実機: figure.image、assets.st-note.com)
      if (e.clipboardData.files.length) {
        // 名前が fail- で始まる画像は、アップロードに失敗する(何も入らず、目印も残る)
        if (e.clipboardData.files[0].name.startsWith("fail-")) return;
        const sel = getSelection();
        const b = caretBlock();
        if (sel && sel.rangeCount && !sel.isCollapsed) sel.getRangeAt(0).deleteContents();
        const fig = document.createElement("figure");
        fig.className = "image";
        const img = document.createElement("img");
        img.src = URL.createObjectURL(e.clipboardData.files[0]);
        // 画像の下にキャプションの欄が付く(実機: figcaption。空のあいだは「キャプションを入力」)
        // ProseMirror の空の行と同じく、空の欄には <br> が入っている
        const cap = document.createElement("figcaption");
        cap.append(document.createElement("br"));
        fig.append(img, cap);
        if (b && b.tagName === "P" && b.textContent.trim() === "") b.replaceWith(fig);
        else (b ?? body.lastElementChild).after(fig);
        // 名前が late- で始まる画像は、アップロードに 31 秒かかる(拡張が待つ 30 秒を過ぎてから入る。2026-11-13 実機の gif と同じ)
        const name = e.clipboardData.files[0].name;
        // 名前が stall- で始まる画像は、貼った 1 秒後から 20 秒、ページの処理が止まり(note のダイアログを開いたままにしたときと同じ)、
        // 貼ってから 33 秒で入る(止まっていた 20 秒を数えなければ、拡張が待つ 30 秒のうちに入る)
        if (name.startsWith("stall-")) {
          setTimeout(() => {
            const until = Date.now() + 20_000;
            while (Date.now() < until);
          }, 1_000);
        }
        setTimeout(() => (img.src = "https://assets.example.com/" + name), name.startsWith("late-") ? 31_000 : name.startsWith("stall-") ? 33_000 : 300);
        return;
      }
      const t = document.createElement("template");
      t.innerHTML = e.clipboardData.getData("text/html");
      const b = caretBlock();
      if (b && b.tagName === "P" && b.textContent.trim() === "") b.replaceWith(t.content);
      else body.append(t.content);
      // 本物のエディタは、長い本文を貼ると画面が本文の最後まで動く
      document.getElementById("spacer").style.height = "5000px";
      window.scrollTo(0, document.body.scrollHeight);
      // 本物のエディタは貼り付けで画面の要素を作り直し、目次は作り(要素の種類など)も変わる(2026-11-10 実機)。
      // 拡張が貼ったあとに目次を要素や特徴で探すと、目次が残っていても「消えた」と誤って出るので、それを再現する
      for (const toc of body.querySelectorAll(".toc")) {
        const nav = document.createElement("nav");
        nav.className = "toc";
        nav.textContent = toc.textContent;
        toc.replaceWith(nav);
      }
    });
    // 本物と同じく、URL だけの行の末尾で Enter を押すと埋め込み(カード)に変わる(2026-11-10 実機)。
    // URL 以外の行での Enter は空の行を足し、空の行での Backspace はその行を消す
    body.addEventListener("keydown", (e) => {
      const b = caretBlock();
      if (!b) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const text = b.textContent.trim();
        if (b.tagName === "P" && /^https?:\\/\\/\\S+$/.test(text)) {
          const card = document.createElement("figure");
          card.className = "embed";
          card.dataset.url = text;
          b.replaceWith(card);
          return;
        }
        const p = document.createElement("p");
        p.innerHTML = "<br>";
        b.after(p);
        getSelection().collapse(p, 0);
      } else if (e.key === "Backspace" && b.tagName === "P" && b.textContent.trim() === "") {
        e.preventDefault();
        b.remove();
      }
    });
    // 本物と同じく「+」→「目次」で、カーソルのある行の次の行に目次が入る(その下に空の行ができる)
    document.getElementById("open-menu").addEventListener("click", () => (document.getElementById("menu").hidden = false));
    document.getElementById("toc-setting").addEventListener("click", () => {
      const toc = document.createElement("div");
      toc.className = "toc";
      toc.textContent = "目次";
      const p = document.createElement("p");
      p.innerHTML = "<br>";
      const b = caretBlock() ?? body.lastElementChild;
      b.after(toc, p);
      document.getElementById("menu").hidden = true;
    });
  </script>
</body></html>`;

const ARTICLE = `---
title: 起動テストの記事
hashtags: [テスト]
---

## 見出しです

本文の **太字** と

- 箇条書き 1
- 箇条書き 2

https://example.com/embed-me

文の中のリンク https://example.com/in-text はそのまま。
`;

/** 拡張の safeClick と同じ手順(禁止文字の判定 → クリック)。テストのクリックもここを通す(AGENTS.md) */
async function safeClickLike(page: Page, selector: string) {
  const labels = await page.locator(selector).evaluate(collectClickLabels);
  assertClickAllowed(labels, selector);
  // 書き換えなどでは、押すとポップアップが自分で閉じる(window.close)。押し終えた返事より先に閉じると click がエラーになるので、
  // 「performing click action」まで進んで(押す動作に入って)閉じたときだけ、押せたとみる。押せていなければ、このあとの待ちで落ちる
  await page.locator(selector).click().catch((e: Error) => {
    if (!page.isClosed() || !e.message.includes("performing click action")) throw e;
  });
}

/**
 * 読み込んだ md は、次に開いたポップアップに戻る(#356)。前に開いたポップアップの md が次に出ないように消す。
 * 戻っていると ② がはじめから出ているので、「② が出るまで待つ」が、読み込みの前に通ってしまう
 */
const forgetLastSource = (worker: Worker) =>
  worker.evaluate(() => (globalThis as unknown as { chrome: { storage: { session: { remove: (k: string[]) => Promise<void> } } } }).chrome.storage.session.remove(["lastSource", "lastGitHub"]));

describe("拡張の起動と、ポップアップから下書きを作るまで(E2E)", () => {
  let context: BrowserContext;
  let userDataDir: string;
  let extensionId: string;
  let worker: Worker;
  let selectorsFetches = 0;

  before(async () => {
    assert.ok(existsSync(path.join(DIST, "manifest.json")), "extension/dist がありません。先に extension で npm run build をしてください");
    userDataDir = mkdtempSync(path.join(tmpdir(), "pigeon-e2e-"));
    // 拡張の service worker が出す通信(セレクタの取得)も context.route で止められるようにする
    process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
    context = await chromium.launchPersistentContext(userDataDir, {
      ...(executablePath ? { executablePath } : { channel: "chromium" }),
      headless: true,
      // 拡張の画面はブラウザの表示言語で日本語・英語が変わる(extension/src/lib/i18n.ts)。このテストは日本語の画面で確かめる
      ...JA_UI,
      args: [
        ...JA_UI.args,
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        // 差し替えが間に合わなかったときの保険。note と GitHub の名前を手元に向け、本物には届かないようにする
        "--host-resolver-rules=MAP note.com 127.0.0.1, MAP editor.note.com 127.0.0.1, MAP raw.githubusercontent.com 127.0.0.1, MAP api.github.com 127.0.0.1",
      ],
    });
    // note には出ていかない。エディタは模擬ページを返す
    await context.route(/^https:\/\/(editor\.)?note\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: EDITOR }),
    );
    // セレクタは GitHub から取らせず、拡張に同梱した値(このビルドに入ったもの)を使わせる。
    // GitHub の main の状態に左右されず、同梱の値が壊れていれば気づける
    await context.route(/^https:\/\/raw\.githubusercontent\.com\//, (route) => {
      selectorsFetches++;
      return route.abort();
    });
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15_000 }));
    extensionId = new URL(worker.url()).host;
  });
  after(async () => {
    await context?.close();
    if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
  });

  beforeEach(() => forgetLastSource(worker));

  it("service worker が起動し、ポップアップがエラーなく開く", async () => {
    assert.match(extensionId, /^[a-p]{32}$/);
    const popup = await context.newPage();
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    assert.equal((await popup.locator("#submit").textContent())?.trim(), "note の下書きを作成");
    await popup.waitForTimeout(500);
    assert.deepEqual(errors, []);
    // 追加の対応先の許可が無い状態では、案内もスイッチも出ない(note だけを使う人の見た目は変わらない)
    assert.equal(await popup.locator("#extra-site-offer").isVisible(), false);
    assert.equal(await popup.locator("#extra-site-row").isVisible(), false);
    await popup.close();
  });

  /** 入れる先の並びで、押されているボタンの文字 */
  const pressedDest = (popup: Page) => popup.locator('#dest-picker button[aria-pressed="true"]').allTextContents();

  it("入れる先の並び: 今のタブが SNS の投稿画面ならそのサービスを選び、② と ③ をそのサービスの形にする。note を押すと記事の形に戻る", async () => {
    const popup = await context.newPage();
    // 今のタブを YouTube Studio のアップロードの画面に見せる(本物には出ていかない。押さないので入れる先のタブは無くてよい)
    await popup.addInitScript(() => {
      type Tab = { id?: number; url?: string };
      type Tabs = { query: (q: Record<string, unknown>) => Promise<Tab[]> };
      const tabs = (globalThis as unknown as { chrome: { tabs: Tabs } }).chrome.tabs;
      const query = tabs.query.bind(tabs);
      tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987654, url: "https://studio.youtube.com/channel/UCxxxx/videos/upload" }] : query(q));
    });
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator("#sns-fill").waitFor({ state: "visible" });
    assert.deepEqual(await pressedDest(popup), ["YouTube"]);
    assert.deepEqual(await popup.locator("#dest-picker button").allTextContents(), ["note", "X", "Threads", "Bluesky", "YouTube", "Instagram", "TikTok", "ニコニコ動画"]);
    assert.equal((await popup.locator("#sns-fill").textContent())?.trim(), "YouTube の下書きを作成");
    assert.equal(await popup.locator("#submit").isVisible(), false);
    // md を入れる前は押せない
    assert.equal(await popup.locator("#sns-fill").isDisabled(), true);
    const md = ["---", "title: テスト", 'youtube_title: "最後の1クリックは自分で #Shorts"', "youtube: 説明の文", "youtube_ai: いいえ", 'x: "X の文"', "---", "", "本文"].join("\n");
    await popup.setInputFiles("#markdown-file", { name: "post.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    const summary = (await popup.locator("#fields-summary").textContent()) ?? "";
    assert.match(summary, /最後の1クリックは自分で #Shorts/);
    assert.match(summary, /説明の文/);
    assert.doesNotMatch(summary, /X の文/);
    assert.equal(await popup.locator("#fields-edit").isVisible(), false);
    assert.equal(await popup.locator("#sns-fill").isDisabled(), false);
    // X を選ぶと、② は X の文になり、今のタブは X ではないので押せない
    await safeClickLike(popup, '#dest-picker button[data-dest="x"]');
    assert.deepEqual(await pressedDest(popup), ["X"]);
    assert.match((await popup.locator("#fields-summary").textContent()) ?? "", /X の文/);
    assert.equal(await popup.locator("#sns-fill").isDisabled(), true);
    assert.match((await popup.locator("#sns-hint").textContent()) ?? "", /X の投稿画面のタブを開いて/);
    // note を選ぶと、記事の作成の形に戻る
    await safeClickLike(popup, '#dest-picker button[data-dest="note"]');
    assert.deepEqual(await pressedDest(popup), ["note"]);
    assert.equal(await popup.locator("#sns-fill").isVisible(), false);
    assert.equal(await popup.locator("#submit").isVisible(), true);
    assert.equal((await popup.locator("#submit").textContent())?.trim(), "note の下書きを作成");
    assert.match((await popup.locator("#fields-summary").textContent()) ?? "", /タイトルテスト/);
    assert.deepEqual(errors, []);
    await popup.close();
  });

  it("入れる先の並び: 普段は出さないサービス(unlisted)は、今のタブがその投稿の画面のときだけ並ぶ。同じホストのほかの画面では note のまま", async () => {
    for (const [path, shown] of [["/tweet/all?hideReply=false", true], ["/mypage/home", false]] as const) {
      const popup = await context.newPage();
      await popup.addInitScript((url) => {
        type Tabs = { query: (q: Record<string, unknown>) => Promise<unknown[]> };
        const tabs = (globalThis as unknown as { chrome: { tabs: Tabs } }).chrome.tabs;
        const query = tabs.query.bind(tabs);
        tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987654, url }] : query(q));
      }, `https://${EXTRA_POST_SERVICE.hosts[0]}${path}`);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.locator('#dest-picker button[aria-pressed="true"]').waitFor();
      if (shown) await popup.locator("#sns-fill").waitFor({ state: "visible" });
      assert.deepEqual(await pressedDest(popup), [shown ? EXTRA_POST_SERVICE.name : "note"], path);
      assert.equal(await popup.locator('#dest-picker button[data-dest="extra-post"]').count(), shown ? 1 : 0, path);
      if (shown) {
        await popup.setInputFiles("#markdown-file", { name: "post.md", mimeType: "text/markdown", buffer: Buffer.from('---\ntitle: テスト\nextra_post: "短い投稿の文 #タグ"\n---\n\n本文') });
        await popup.waitForFunction(() => /短い投稿の文 #タグ/.test(document.getElementById("fields-summary")?.textContent ?? ""), null, { timeout: 5_000 });
        assert.equal(await popup.locator("#sns-fill").isDisabled(), false);
      }
      await popup.close();
    }
  });

  it("入れる先の並び: 選び直した先は「ウィンドウで開く」でも引き継ぐ", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator("#dest-picker button").first().waitFor();
    await safeClickLike(popup, '#dest-picker button[data-dest="tiktok"]');
    const opened = context.waitForEvent("page", { predicate: (p) => p.url().includes("popup.html?window=1") });
    await safeClickLike(popup, "#open-window");
    const win = await opened;
    await win.locator('#dest-picker button[aria-pressed="true"]').waitFor();
    assert.deepEqual(await pressedDest(win), ["TikTok"]);
    await win.close();
    if (!popup.isClosed()) await popup.close();
  });

  it("入れる先の並び: 追加の対応先を許可していれば、そのドメインの名前で並ぶ(許可が無ければ出ない)", async () => {
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      // 許可の有無だけを、許可があることにする(ページには出ていかない)
      const p = (globalThis as unknown as { chrome: { permissions: { contains: (q: unknown) => Promise<boolean> } } }).chrome.permissions;
      p.contains = async () => true;
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator('#dest-picker button[data-dest="extra-site"]').waitFor();
    assert.deepEqual(await popup.locator("#dest-picker button").allTextContents(), ["note", EXTRA_SITE_HOST, "X", "Threads", "Bluesky", "YouTube", "Instagram", "TikTok", "ニコニコ動画"]);
    await popup.close();
  });

  it("入れる先の並び: ウィンドウに引き継いだ追加の対応先は、許可を確かめ終わる前に消さない", async () => {
    // 引き継ぎのデータを置いてから、ウィンドウの画面を開く。許可の確認は、引き継ぎの復元より遅く返す
    const setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/popup.html`);
    await setup.evaluate(async () => {
      const c = (globalThis as unknown as { chrome: { storage: { session: { set: (v: unknown) => Promise<void> } } } }).chrome;
      await c.storage.session.set({ windowHandoff: { markdown: "# 記事\n\n本文", title: "記事", hashtags: "", magazine: "", picked: "extra-site" } });
    });
    await setup.close();
    const win = await context.newPage();
    await win.addInitScript(() => {
      const p = (globalThis as unknown as { chrome: { permissions: { contains: (q: unknown) => Promise<boolean> } } }).chrome.permissions;
      p.contains = () => new Promise((r) => setTimeout(() => r(true), 1_500));
    });
    await win.goto(`chrome-extension://${extensionId}/popup.html?window=1`);
    await win.waitForTimeout(500);
    assert.deepEqual(await pressedDest(win), [EXTRA_SITE_HOST]);
    // 許可を確かめ終わるまでは、作成のボタンを押せない(確かめた先と違う note に送らない)
    assert.equal(await win.locator("#submit").isDisabled(), true);
    await win.waitForTimeout(1_500);
    assert.deepEqual(await pressedDest(win), [EXTRA_SITE_HOST]);
    assert.equal(await win.locator("#submit").isDisabled(), false);
    assert.equal((await win.locator("#submit").textContent())?.trim(), EXTRA_SITE_NEW_SUBMIT_LABEL);
    await win.close();
  });

  it("SNS の投稿画面のタブでは、ログイン中のアカウントを note と同じ形で出す(読めなければ出さない)", async () => {
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      type Tab = { id?: number; url?: string };
      const c = (globalThis as unknown as {
        chrome: { tabs: { query: (q: Record<string, unknown>) => Promise<Tab[]> }; scripting: { executeScript: (i: unknown) => Promise<unknown[]> } };
      }).chrome;
      const query = c.tabs.query.bind(c.tabs);
      c.tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987654, url: "https://studio.youtube.com/channel/UCxxxx/videos/upload" }] : query(q));
      // 画面から読んだ結果だけを返す(本物のタブには入れない)
      c.scripting.executeScript = async () => [{ result: { name: "テストのチャンネル", iconUrl: "https://example.com/icon.jpg" } }];
    });
    await popup.route("https://example.com/**", (r) => r.fulfill({ status: 204 }));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator("#sns-account").waitFor({ state: "visible" });
    assert.equal((await popup.locator("#sns-account").textContent())?.replace(/\s+/g, ""), "YouTube:テストのチャンネル");
    // 別のサービスを選ぶと、今のタブのアカウントは出さない
    await safeClickLike(popup, '#dest-picker button[data-dest="x"]');
    assert.equal(await popup.locator("#sns-account").isVisible(), false);
    await popup.close();
  });

  it("SNS の「下書きを作成」は、入れるものを service worker に渡してポップアップを閉じ、途中と結果をそのタブの右下の知らせに出す(note と同じ)", async () => {
    // service worker が今のタブに入れる操作(chrome.scripting.executeScript)を差し替える。本物のタブには入れず、渡した指示を記録する。
    // 何をどの順で入れるかは shared/sns-run.test.ts で見る。ここでは、ポップアップから知らせまでのつながりを見る
    await worker.evaluate(() => {
      type Inject = { target: { tabId: number }; files?: string[]; func?: { name?: string }; args?: unknown[]; world?: string };
      const g = globalThis as unknown as {
        chrome: { scripting: { executeScript: (i: Inject) => Promise<unknown[]> } };
        __origExec?: (i: Inject) => Promise<unknown[]>;
        __snsCalls: Array<{ tabId: number; files?: string[]; world: string; args: unknown[] }>;
        __snsRefuse: boolean;
      };
      g.__origExec ??= g.chrome.scripting.executeScript.bind(g.chrome.scripting);
      g.__snsCalls = [];
      g.__snsRefuse = false;
      g.chrome.scripting.executeScript = async (i) => {
        if (g.__snsRefuse) throw new Error("Cannot access contents of the page");
        g.__snsCalls.push({ tabId: i.target.tabId, files: i.files, world: i.world ?? "ISOLATED", args: i.args ?? [] });
        const first = i.args?.[0];
        // 欄に入れる・中身をそろえる(Draft.js の欄ではない)と答える。ほか(知らせ・ファイル)は答えなし
        if (Array.isArray(first) && first.length && typeof first[0] === "object") return [{ result: first.map(() => (i.world === "MAIN" ? "none" : "filled")) }];
        return [{ result: null }];
      };
    });
    const calls = () => worker.evaluate(() => (globalThis as unknown as { __snsCalls: Array<{ tabId: number; files?: string[]; world: string; args: unknown[] }> }).__snsCalls);
    /** 知らせ(sns-settings.js の __lastOneClickSnsBanner)に渡した [文, 種類, 見出し, イメージカラー, たたんで出すか, 利用者が直せば済むか] */
    const banners = async () =>
      (await calls()).filter((c) => c.args.length === 6 && typeof c.args[0] === "string" && typeof c.args[4] === "boolean").map((c) => c.args as [string, string, string, string, boolean, boolean]);
    const openPopup = async () => {
      const popup = await context.newPage();
      await popup.addInitScript(() => {
        type Tab = { id?: number; url?: string };
        const g = globalThis as unknown as { chrome: { tabs: { query: (q: Record<string, unknown>) => Promise<Tab[]> } }; __closed: boolean };
        const query = g.chrome.tabs.query.bind(g.chrome.tabs);
        g.chrome.tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987655, url: "https://x.com/compose/post" }] : query(q));
        // 閉じたことだけを記録する(テストでは開いたままにして、中を見る)
        g.__closed = false;
        window.close = () => {
          g.__closed = true;
        };
      });
      await forgetLastSource(worker);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.locator("#sns-fill").waitFor({ state: "visible" });
      const md = ["---", "title: テスト", 'x: "X の文 #tag"', "---", ""].join("\n");
      await popup.setInputFiles("#markdown-file", { name: "post.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      await popup.locator("#fields").waitFor({ state: "visible" });
      return popup;
    };
    const closed = (popup: Page) => popup.evaluate(() => (globalThis as unknown as { __closed: boolean }).__closed);
    try {
      // 入れ始めたら閉じる。ページには sns-settings.js を置き、「入れています」→ 結果の順に知らせを出す
      const popup = await openPopup();
      assert.equal((await popup.locator("#sns-fill").textContent())?.trim(), "X の下書きを作成");
      await safeClickLike(popup, "#sns-fill");
      await popup.waitForFunction(() => (globalThis as unknown as { __closed: boolean }).__closed);
      await worker.evaluate(async () => {
        const g = globalThis as unknown as { __snsCalls: Array<{ args: unknown[] }> };
        for (let i = 0; i < 50 && !g.__snsCalls.some((c) => c.args[1] === "ok" || c.args[1] === "error"); i++) await new Promise((r) => setTimeout(r, 100));
      });
      const all = await calls();
      assert.ok(all.every((c) => c.tabId === 987655), "今のタブにだけ入れる");
      assert.deepEqual(all[0]?.files, ["sns-settings.js"]);
      const shown = await banners();
      // X は投稿のボタンが上にあり、知らせに重ならないので、入れ終えた知らせもたたまない
      assert.deepEqual(shown.map(([, kind, title, color, collapsed]) => [kind, title, color, collapsed]), [
        ["info", "Last One Click for X", "#0f1419", false],
        ["ok", "Last One Click for X", "#0f1419", false],
      ]);
      assert.match(shown[0]![0], /X の投稿画面に入れています/);
      assert.match(shown[1]![0], /X の「キャプション」に入れました/);
      const fills = all.filter((c) => c.world === "ISOLATED" && Array.isArray(c.args[0]) && typeof (c.args[0] as unknown[])[0] === "object");
      assert.deepEqual(fills.map((c) => (c.args[0] as Array<{ text: string }>).map((r) => r.text)), [["X の文 #tag"]]);
      await popup.close();

      // タブに入れられない(知らせも出せない): ポップアップは閉じずに、そのことを知らせる
      await worker.evaluate(() => {
        const g = globalThis as unknown as { __snsCalls: unknown[]; __snsRefuse: boolean };
        g.__snsCalls.length = 0;
        g.__snsRefuse = true;
      });
      const refused = await openPopup();
      await safeClickLike(refused, "#sns-fill");
      await refused.waitForFunction(() => /入れられませんでした/.test(document.getElementById("status-sns")?.textContent ?? ""));
      assert.match((await refused.locator("#status-sns").textContent()) ?? "", /X のタブに入れられませんでした\(Cannot access contents of the page\)/);
      assert.equal(await closed(refused), false);
      assert.equal(await refused.locator("#sns-fill").isDisabled(), false, "もう一度押せる");
      await refused.close();
    } finally {
      await worker.evaluate(() => {
        const g = globalThis as unknown as { chrome: { scripting: { executeScript: unknown } }; __origExec?: unknown };
        if (g.__origExec) g.chrome.scripting.executeScript = g.__origExec;
      });
    }
  });

  it("YouTube の字幕ファイルは、md に書かなくても、名前の言語コード(clip.ja.srt)で言語を決めて受け取る", async () => {
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      type Tab = { id?: number; url?: string };
      const g = globalThis as unknown as { chrome: { tabs: { query: (q: Record<string, unknown>) => Promise<Tab[]> } } };
      const query = g.chrome.tabs.query.bind(g.chrome.tabs);
      g.chrome.tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987656, url: "https://studio.youtube.com/video/abc/edit" }] : query(q));
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator("#sns-fill").waitFor({ state: "visible" });
    const md = ["---", "title: テスト", "youtube_title: 動画のタイトル", "---", ""].join("\n");
    await popup.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "clip-09.md", { type: "text/markdown" }));
      for (const code of ["ar", "en", "ja"]) dt.items.add(new File([`1\n00:00:00,000 --> 00:00:01,000\n${code}\n`], `clip-09.${code}.srt`, { type: "" }));
      dt.items.add(new File(["x"], "clip-09.srt", { type: "" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, md);
    await popup.waitForFunction(() => /字幕ファイル/.test(document.getElementById("fields-summary")?.textContent ?? ""), null, { timeout: 5_000 });
    const summary = (await popup.locator("#fields-summary").textContent()) ?? "";
    assert.match(summary, /アラビア語: \.\/clip-09\.ar\.srt・英語: \.\/clip-09\.en\.srt・日本語: \.\/clip-09\.ja\.srt/);
    const picked = (await popup.locator("#picked").textContent()) ?? "";
    assert.match(picked, /字幕: clip-09\.ar\.srt/);
    assert.doesNotMatch(picked, /字幕: clip-09\.srt/, "言語コードの無い字幕ファイルは受け取らない");
    assert.equal(await popup.locator("#sns-fill").isDisabled(), false);
    await popup.close();
  });

  describe("前に読み込んだ md を、次に開いたポップアップに戻す(#356)", () => {
    const X = "https://x.com/compose/post";
    const YOUTUBE = "https://studio.youtube.com/video/abc/edit";
    const MD = ["---", "title: テスト", "x: X の文", "youtube_title: 動画のタイトル", "youtube_thumbnail: ./thumb.png", "---", "", "本文", ""].join("\n");
    type Plan = { serviceId: string; files: Record<string, { name: string; mimeType: string; base64: string }> };
    /** 今のタブが url のポップアップを開く。SNS に入れる頼みと閉じたことは、記録だけする */
    const open = async (url: string) => {
      const popup = await context.newPage();
      await popup.addInitScript((tabUrl) => {
        const g = globalThis as unknown as {
          chrome: { tabs: { query: (q: Record<string, unknown>) => Promise<unknown[]> }; runtime: { sendMessage: (m: { type: string; plan?: unknown }) => Promise<unknown> } };
          __plans: unknown[];
          __closed: boolean;
        };
        const query = g.chrome.tabs.query.bind(g.chrome.tabs);
        g.chrome.tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987657, url: tabUrl }] : query(q));
        const send = g.chrome.runtime.sendMessage.bind(g.chrome.runtime);
        g.__plans = [];
        g.chrome.runtime.sendMessage = async (m) => (m.type === "snsFill" ? (g.__plans.push(m.plan), { ok: true }) : send(m));
        g.__closed = false;
        window.close = () => {
          g.__closed = true;
        };
      }, url);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      return popup;
    };
    const stored = (popup: Page) => popup.evaluate(async () => (await chrome.storage.session.get("lastSource")).lastSource as { markdown: string; at: number; baseUrl?: string; files: unknown[]; notCarried: string[] } | undefined);
    /** 置いたものが ok になるまで待つ(waitForFunction は、非同期の条件の結果を待たずに通すので使わない) */
    const waitFor = async (popup: Page, ok: (s: Awaited<ReturnType<typeof stored>>) => boolean) => {
      for (let i = 0; i < 100; i++) {
        if (ok(await stored(popup))) return;
        await popup.waitForTimeout(100);
      }
      assert.fail(`置いたものが、待っていた形になりません: ${JSON.stringify(await stored(popup))?.slice(0, 300)}`);
    };
    const waitStored = (popup: Page, text: string, files: number) => waitFor(popup, (s) => !!s && s.markdown.includes(text) && s.files.length === files);
    /** ファイルをまとめてドロップする。size を書いたものは、その大きさの中身にする */
    const drop = (popup: Page, files: Array<{ name: string; type: string; text?: string; size?: number }>) =>
      popup.evaluate((files) => {
        const dt = new DataTransfer();
        for (const f of files) dt.items.add(new File([f.size ? new Uint8Array(f.size) : (f.text ?? "x")], f.name, { type: f.type }));
        document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, files);
    const FILES = [
      { name: "clip.md", type: "text/markdown", text: MD },
      { name: "cover.png", type: "image/png", text: "cover" },
      { name: "thumb.png", type: "image/png", text: "thumb" },
      { name: "clip.ja.srt", type: "", text: "1\n00:00:00,000 --> 00:00:01,000\nこんにちは\n" },
    ];
    const pressFill = async (popup: Page) => {
      await popup.waitForFunction(() => !(document.getElementById("sns-fill") as HTMLButtonElement).disabled, null, { timeout: 5_000 });
      await safeClickLike(popup, "#sns-fill");
      await popup.waitForFunction(() => (globalThis as unknown as { __closed: boolean }).__closed, null, { timeout: 5_000 });
      return (await popup.evaluate(() => (globalThis as unknown as { __plans: unknown[] }).__plans)) as Plan[];
    };

    it("X に入れたあと、YouTube のタブで開くと、入れ直さずにサムネイルと字幕も入れられる。戻しただけでは入れ始めない", async () => {
      const first = await open(X);
      await drop(first, FILES);
      assert.equal(await first.locator("#last-source").isVisible(), false, "今読み込んだ md には出さない");
      assert.equal((await pressFill(first)).length, 1);
      // 閉じた時点で、もう置き終わっている
      const saved = await stored(first);
      assert.equal(saved?.files.length, 3);
      await first.close();

      const second = await open(YOUTUBE);
      await second.locator("#last-source").waitFor({ state: "visible" });
      assert.equal(await second.locator("#last-source-text").textContent(), "前の md(clip.md)を使っています");
      assert.equal(await second.locator("#last-source-missing").isVisible(), false);
      assert.match((await second.locator("#picked").textContent()) ?? "", /clip\.md.*cover\.png.*thumb\.png.*字幕: clip\.ja\.srt/);
      await second.waitForTimeout(300);
      assert.deepEqual(await second.evaluate(() => (globalThis as unknown as { __plans: unknown[] }).__plans), [], "押すまでは何も入れない");
      const [plan] = await pressFill(second);
      assert.equal(plan!.serviceId, "youtube");
      const text = (path: string) => Buffer.from(plan!.files[path]!.base64, "base64").toString("utf8");
      assert.deepEqual(Object.keys(plan!.files).sort(), ["./clip.ja.srt", "./thumb.png"]);
      assert.equal(text("./thumb.png"), "thumb");
      assert.match(text("./clip.ja.srt"), /こんにちは/);
      assert.doesNotMatch(plan!.files["./clip.ja.srt"]!.mimeType, /image/, "字幕を画像として渡さない");
      // ディスクに残る所(storage.local)には置かない
      assert.ok(!JSON.stringify(await second.evaluate(() => chrome.storage.local.get(null))).includes("X の文"));
      // 戻しただけでは、期限を延ばさない
      assert.equal((await stored(second))?.at, saved?.at);
      await second.close();
    });

    it("「消す」を押すと読み込む前に戻り、次に開いても戻らない", async () => {
      const first = await open(YOUTUBE);
      await drop(first, FILES);
      await waitStored(first, "動画のタイトル", 3);
      await first.reload();
      await first.locator("#last-source").waitFor({ state: "visible" });
      await safeClickLike(first, "#last-source-clear");
      await first.waitForFunction(() => /消しました/.test(document.getElementById("status-drop")?.textContent ?? ""));
      for (const id of ["last-source", "fields", "markdown-box", "picked"]) assert.equal(await first.locator(`#${id}`).isVisible(), false, id);
      assert.equal(await first.locator("#markdown").inputValue(), "");
      assert.equal(await first.locator("#title").inputValue(), "");
      assert.equal(await first.locator("#thumbnail").evaluate((el) => (el as HTMLInputElement).files?.length), 0);
      assert.equal(await first.locator("#sns-fill").isDisabled(), true);
      assert.equal(await stored(first), undefined);
      await first.reload();
      await first.waitForTimeout(500);
      assert.equal(await first.locator("#last-source").isVisible(), false);
      assert.equal(await first.locator("#markdown").inputValue(), "");
      await first.close();
    });

    it("3 時間たった md は、戻さずに消す", async () => {
      const popup = await open(X);
      await drop(popup, FILES);
      await waitStored(popup, "X の文", 3);
      await popup.evaluate(async () => {
        const s = (await chrome.storage.session.get("lastSource")).lastSource as { at: number };
        await chrome.storage.session.set({ lastSource: { ...s, at: Date.now() - 3 * 60 * 60 * 1000 } });
      });
      await popup.reload();
      await waitFor(popup, (s) => s === undefined);
      assert.equal(await popup.locator("#last-source").isVisible(), false);
      assert.equal(await popup.locator("#markdown").inputValue(), "");
      await popup.close();
    });

    it("画像・字幕が合わせて 6MB を超えるときは md だけ戻し、入れ直すファイルの名前を出す。入れ直すと消える", async () => {
      const popup = await open(YOUTUBE);
      const big = FILES.map((f) => (f.name === "thumb.png" ? { ...f, size: 6 * 1024 * 1024 } : f));
      await drop(popup, big);
      await popup.waitForFunction(() => /字幕: clip\.ja\.srt/.test(document.getElementById("picked")?.textContent ?? ""));
      await waitFor(popup, (s) => s?.notCarried.length === 3);
      await popup.reload();
      await popup.locator("#last-source").waitFor({ state: "visible" });
      assert.equal(await popup.locator("#markdown").inputValue(), MD);
      assert.equal(await popup.locator("#picked").textContent(), "受け取り済み: md ファイル: clip.md");
      assert.match((await popup.locator("#last-source-missing").textContent()) ?? "", /戻していません.*もう一度ドロップしてください: cover\.png \/ thumb\.png \/ clip\.ja\.srt$/);
      // 1 つ入れ直すと、残りの名前だけになる
      await drop(popup, [FILES[2]!]);
      await popup.waitForFunction(() => /: cover\.png \/ clip\.ja\.srt$/.test(document.getElementById("last-source-missing")?.textContent ?? ""));
      await waitStored(popup, "動画のタイトル", 1);
      assert.deepEqual((await stored(popup))?.notCarried, ["cover.png", "clip.ja.srt"]);
      await popup.close();
    });

    it("note の本文の画像は戻さず、入れ直すファイルとして出す", async () => {
      const popup = await open("https://example.com/");
      await drop(popup, [{ name: "article.md", type: "text/markdown", text: "# 記事\n\n![図](zu.png)\n" }, { name: "zu.png", type: "image/png" }]);
      await waitFor(popup, (s) => s?.notCarried.length === 1);
      await popup.reload();
      await popup.locator("#last-source-missing").waitFor({ state: "visible" });
      assert.match((await popup.locator("#last-source-missing").textContent()) ?? "", /: zu\.png$/);
      await popup.close();
    });

    it("本文と SNS で兼ねる画像と、別のフォルダの同じ名前の本文だけの画像があるとき、取り違えずに入れ直す名前を出す(#453)", async () => {
      const md = "---\ntitle: 同じ名前の画像\nyoutube_thumbnail: ./b/x.png\n---\n\n![A](a/x.png)\n\n![B](b/x.png)\n";
      const zip = makeZip([
        { name: "post/article.md", data: md },
        { name: "post/a/x.png", data: "a" },
        { name: "post/b/x.png", data: "b" },
      ]);
      const popup = await open("https://example.com/");
      await popup.evaluate((bytes) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], "post.zip", { type: "application/zip" }));
        document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, [...zip]);
      await waitStored(popup, "同じ名前の画像", 1);
      const check = async () => {
        await popup.reload();
        await popup.locator("#last-source-missing").waitFor({ state: "visible" });
        assert.match((await popup.locator("#last-source-missing").textContent()) ?? "", /: x\.png$/);
        const problems = (await popup.locator("#article-check-list").textContent()) ?? "";
        assert.match(problems, /a\/x\.png/, "戻していない画像は、足りないと知らせる");
        assert.doesNotMatch(problems, /b\/x\.png/);
      };
      await check();
      // md を直して置き直しても、同じように戻る
      const at = (await stored(popup))!.at;
      await popup.evaluate(() => document.getElementById("markdown")!.dispatchEvent(new Event("change")));
      await waitFor(popup, (s) => !!s && s.at > at);
      await check();
      await popup.close();
    });

    it("別の md を読み込むと、戻した md・画像を残さずに置き換える", async () => {
      const popup = await open(X);
      await drop(popup, FILES);
      await waitStored(popup, "X の文", 3);
      await popup.reload();
      await popup.locator("#last-source").waitFor({ state: "visible" });
      await drop(popup, [{ name: "other.md", type: "text/markdown", text: "---\ntitle: 別の動画\nx: 別の文\n---\n" }]);
      await waitStored(popup, "別の文", 0);
      assert.equal(await popup.locator("#last-source").isVisible(), false);
      assert.equal(await popup.locator("#picked").textContent(), "受け取り済み: md ファイル: other.md", "前の見出し画像も残さない");
      assert.deepEqual((await stored(popup))?.notCarried, []);
      await popup.close();
    });

    it("「ウィンドウで開く」の引き継ぎ・リリースの続きの読み込みがあるときは戻さず、置いたものは残す", async () => {
      const popup = await open(X);
      await drop(popup, FILES);
      await waitStored(popup, "X の文", 3);
      const url = "https://github.com/octo/repo/releases/tag/v1";
      await popup.evaluate((url) => chrome.storage.session.set({ pendingReleaseUrl: { url, at: Date.now() } }), url);
      await popup.reload();
      await popup.waitForFunction((url) => (document.getElementById("github-url") as HTMLInputElement).value === url, url, { timeout: 5_000 });
      await popup.waitForTimeout(300);
      assert.equal(await popup.locator("#markdown").inputValue(), "");
      await popup.evaluate(() => chrome.storage.session.set({ windowHandoff: { markdown: "# 引き継ぎ", title: "", hashtags: "", magazine: "" } }));
      await popup.reload();
      await popup.waitForTimeout(500);
      assert.equal(await popup.locator("#markdown").inputValue(), "");
      await popup.evaluate(() => chrome.storage.session.remove("windowHandoff"));
      // どちらも無くなれば戻る
      await popup.reload();
      await popup.locator("#last-source").waitFor({ state: "visible" });
      await popup.close();
    });

    it("前の md とファイルが大きくても、「ウィンドウで開く」は見出し画像ごと引き継ぐ", async () => {
      const popup = await open("https://example.com/");
      await drop(popup, [FILES[0]!, { name: "cover.png", type: "image/png", size: 5 * 1024 * 1024 }]);
      await waitStored(popup, "X の文", 1);
      const opened = context.waitForEvent("page", { predicate: (p) => p.url().includes("popup.html?window=1") });
      await safeClickLike(popup, "#open-window");
      const win = await opened;
      await win.waitForFunction(() => /cover\.png/.test(document.getElementById("picked")?.textContent ?? ""), null, { timeout: 10_000 });
      assert.equal(await win.locator("#markdown").inputValue(), MD);
      assert.equal(await win.locator("#last-source").isVisible(), false);
      await win.close();
      await popup.close();
    });

    it("GitHub から読んだ md は、文と場所だけを置く(画像・トークンは置かない)", async () => {
      const raw = /^https:\/\/raw\.githubusercontent\.com\/octo\/repo\//;
      await context.route(raw, (route) => route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: MD }));
      const token = `ghp_${"c".repeat(36)}`;
      const popup = await open(YOUTUBE);
      try {
        await popup.evaluate((token) => chrome.storage.local.set({ advancedMode: true, githubTokens: [{ id: "tok-c", label: "見本", token }] }), token);
        await popup.reload();
        await popup.locator("#github-url").fill("https://github.com/octo/repo/blob/main/posts/clip/post.md");
        await safeClickLike(popup, "#github-load");
        await waitStored(popup, "動画のタイトル", 0);
        const saved = await stored(popup);
        assert.equal(saved?.baseUrl, "https://raw.githubusercontent.com/octo/repo/main/posts/clip");
        assert.ok(!JSON.stringify(saved).includes(token));
        await popup.reload();
        await popup.locator("#last-source").waitFor({ state: "visible" });
        assert.equal(await popup.locator("#last-source-text").textContent(), "前の md(clip)を使っています");
        // 画像は、押したときに同じ場所から取りに行く
        const [plan] = await pressFill(popup);
        assert.deepEqual(Object.keys(plan!.files), ["./thumb.png"]);
      } finally {
        await popup.evaluate(() => chrome.storage.local.remove(["advancedMode", "githubTokens", "githubTokenChoices", "githubTokenPins"]));
        await context.unroute(raw);
        await popup.close();
      }
    });
  });

  it("リリースを読み込むと、前の md の期限が切れても URL が欄に残り、選んだ md を聞かずに読み直せる。「消す」・手元の md で URL も消える", async () => {
    const url = "https://github.com/octo/repo/releases/tag/clip-1";
    const popup = await context.newPage();
    // 権限の確認と GitHub の API は、模擬の答えにする(許可の画面は、画面を出さないブラウザでは押せない)
    await popup.addInitScript(() => {
      const g = globalThis as unknown as { chrome: { permissions: { request: () => Promise<boolean> } } };
      g.chrome.permissions.request = async () => true;
      const real = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const u = String(input instanceof Request ? input.url : input);
        if (!u.startsWith("https://api.github.com/")) return real(input, init);
        if (u.includes("/releases/tags/")) return new Response(JSON.stringify({ assets: [{ id: 1, name: "clip-1-script.md", size: 10 }, { id: 2, name: "clip-1-post.md", size: 40 }] }));
        return new Response(u.endsWith("/1") ? "台本\n" : "---\ntitle: 投稿の文\n---\n\n本文\n");
      };
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    try {
      await popup.evaluate(() => chrome.storage.local.set({ advancedMode: true }));
      await popup.reload();
      const load = () => safeClickLike(popup, "#github-load");
      const loaded = () => popup.waitForFunction(() => /title: 投稿の文/.test((document.getElementById("markdown") as HTMLTextAreaElement).value), null, { timeout: 5_000 });
      const pick = popup.locator("#status-github .status-pick select");
      const remembered = () => popup.evaluate(async () => (await chrome.storage.session.get("lastGitHub")).lastGitHub);
      await popup.locator("#github-url").fill(url);
      await load();
      await pick.waitFor({ state: "visible", timeout: 5_000 });
      await pick.selectOption("clip-1-post.md");
      await safeClickLike(popup, "#status-github .status-pick button");
      await loaded();
      assert.deepEqual(await remembered(), { url, mdPath: "clip-1-post.md" });
      assert.ok(!JSON.stringify(await popup.evaluate(() => chrome.storage.local.get(null))).includes("clip-1"), "ディスクに残る所には置かない");

      // 前の md の期限が切れたあと: URL は戻るが、押すまで読み込まない
      await popup.evaluate(() => chrome.storage.session.remove("lastSource"));
      await popup.reload();
      await popup.waitForFunction((u) => (document.getElementById("github-url") as HTMLInputElement).value === u, url, { timeout: 5_000 });
      assert.equal(await popup.locator("#markdown").inputValue(), "");
      await load();
      await loaded();
      assert.equal(await pick.count(), 0, "前に選んだ md を、聞かずに読む");
      // もう入っているときに押したら、別の md を選べる
      await load();
      await pick.waitFor({ state: "visible", timeout: 5_000 });

      // 期限の中なら md が戻り、URL の欄は選ばれた状態にならない。「消す」で URL も消える
      await popup.reload();
      await popup.locator("#last-source").waitFor({ state: "visible" });
      await popup.waitForFunction((u) => (document.getElementById("github-url") as HTMLInputElement).value === u, url, { timeout: 5_000 });
      assert.notEqual(await popup.evaluate(() => document.activeElement?.id), "github-url");
      await safeClickLike(popup, "#last-source-clear");
      await popup.waitForFunction(() => /消しました/.test(document.getElementById("status-drop")?.textContent ?? ""));
      assert.equal(await popup.locator("#github-url").inputValue(), "");
      assert.equal(await remembered(), undefined);

      // 手元の md に替えたら、前の URL は覚えておかない
      await popup.evaluate((u) => chrome.storage.session.set({ lastGitHub: { url: u } }), url);
      await popup.setInputFiles("#markdown-file", { name: "a.md", mimeType: "text/markdown", buffer: Buffer.from("# 手元\n") });
      await popup.waitForFunction(() => /手元/.test((document.getElementById("markdown") as HTMLTextAreaElement).value));
      assert.equal(await remembered(), undefined);
    } finally {
      await popup.evaluate(() => chrome.storage.local.remove("advancedMode"));
      await popup.close();
    }
  });

  it("「md を貼り付ける」の欄の、まだ読み込んでいない文字も「ウィンドウで開く」で引き継ぐ", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator("#paste-fold > summary").click();
    await popup.locator("#paste-md").fill("# 貼った見本\n\nまだ読み込んでいない本文");
    const opened = context.waitForEvent("page", { predicate: (p) => p.url().includes("popup.html?window=1") });
    await safeClickLike(popup, "#open-window");
    const win = await opened;
    await win.waitForFunction(() => (document.getElementById("paste-md") as HTMLTextAreaElement | null)?.value.includes("まだ読み込んでいない本文"), null, { timeout: 10_000 });
    assert.equal(await win.locator("#paste-fold").evaluate((d) => (d as HTMLDetailsElement).open), true);
    // 引き継いだだけで、読み込みはしない(② は出ない)
    assert.equal(await win.locator("#fields").isVisible(), false);
    await win.close();
    if (!popup.isClosed()) await popup.close();
  });

  it("上級者向けを表示しているときは、① を GitHub から読み込む前提にし、ファイル・貼り付けはボタンで出す", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    try {
      // 普段は、ファイルのドロップと貼り付けを出し、GitHub から読み込むは出さない
      assert.equal(await popup.locator("#dropzone").isVisible(), true);
      assert.equal(await popup.locator("#paste-fold").isVisible(), true);
      assert.equal(await popup.locator("#github-url").isVisible(), false);
      assert.equal((await popup.locator("#step-source").textContent())?.trim(), "① ファイルを入れる");

      await safeClickLike(popup, "details:has(#advanced-toggle) > summary");
      await safeClickLike(popup, "#advanced-toggle");
      // ① の先頭に URL の欄が出て、ファイル・貼り付けはたたむ(画面の切り替えを待ってから確かめる)
      await popup.locator("#github-url").waitFor({ state: "visible", timeout: 5_000 });
      await popup.locator("#dropzone").waitFor({ state: "hidden", timeout: 5_000 });
      await popup.locator("#paste-fold").waitFor({ state: "hidden", timeout: 5_000 });
      await popup.waitForFunction(() => document.getElementById("step-source")?.textContent?.trim() === "① 記事を読み込む", null, { timeout: 5_000 });
      assert.match((await popup.locator("#step-check-empty").textContent()) ?? "", /GitHub の URL を読み込むと/);
      const firstInStep = await popup.evaluate(() => {
        // 前の md を戻したときだけ出る行(隠れている)は飛ばす
        let el = document.getElementById("step-source")?.nextElementSibling;
        while (el instanceof HTMLElement && el.hidden) el = el.nextElementSibling;
        return el?.id;
      });
      assert.equal(firstInStep, "advanced-github");

      // ボタンで出し入れできる
      await safeClickLike(popup, "#file-source-toggle");
      await popup.locator("#dropzone").waitFor({ state: "visible", timeout: 5_000 });
      await popup.locator("#paste-fold").waitFor({ state: "visible", timeout: 5_000 });
      assert.equal(await popup.locator("#file-source-toggle").getAttribute("aria-expanded"), "true");
      await safeClickLike(popup, "#file-source-toggle");
      await popup.locator("#dropzone").waitFor({ state: "hidden", timeout: 5_000 });

      // 開き直しても、上級者向けなら URL の欄から打てる
      await popup.reload();
      await popup.waitForFunction(() => (document.getElementById("advanced-toggle") as HTMLInputElement | null)?.checked === true);
      await popup.waitForFunction(() => document.activeElement?.id === "github-url", null, { timeout: 5_000 });
      await popup.locator("#dropzone").waitFor({ state: "hidden", timeout: 5_000 });
    } finally {
      // ほかのテストのために、上級者向けを切って戻す
      await popup.evaluate(async () => {
        await (globalThis as unknown as { chrome: { storage: { local: { set: (v: object) => Promise<void> } } } }).chrome.storage.local.set({ advancedMode: false });
      });
      await popup.close();
    }
  });

  it("入れる先の並び: SNS でないタブでは note を選ぶ", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.locator("#dest-picker button").first().waitFor();
    assert.deepEqual(await pressedDest(popup), ["note"]);
    assert.equal(await popup.locator("#sns-box").isVisible(), false);
    await popup.close();
  });

  /** ポップアップで md を選び、「note の下書きを作成」を押して、本文の確認待ちのバナーが出るまで進める */
  async function draftFromPopup(
    prepare: (popup: Page) => Promise<void> = async () => {},
    markdown = ARTICLE,
    waitBanner = "下書きを入れました",
    bannerTimeout = 30_000,
    /** 拡張が進めているあいだに、エディタの画面で確かめること */
    whileRunning: (editor: Page) => Promise<void> = async () => {},
  ): Promise<{ editor: Page; errors: string[] }> {
    const popup = await context.newPage();
    // 拡張が chrome.tabs.create で開いたタブの最初の読み込みは、Playwright の差し替え(route)より先に通ることがある
    // (CI で本物の note.com に出ていった)。テストでは一度 about:blank で開き、差し替えが効いてから note の URL に移す
    await popup.addInitScript(() => {
      // ルートの tsconfig には chrome の型が無いので、使う分だけ書く
      type Props = { url?: string; active?: boolean };
      type Tabs = {
        create: (p: Props) => Promise<{ id?: number }>;
        update: (id: number, p: Props) => Promise<unknown>;
      };
      const tabs = (globalThis as unknown as { chrome: { tabs: Tabs } }).chrome.tabs;
      const create = tabs.create.bind(tabs);
      tabs.create = async (props) => {
        const tab = await create({ ...props, url: "about:blank" });
        await new Promise((r) => setTimeout(r, 1_000));
        await tabs.update(tab.id!, { url: props.url });
        return tab;
      };
    });
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await forgetLastSource(worker);
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(markdown) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    await prepare(popup);
    assert.ok((await popup.locator("#title").inputValue()).length > 0, "タイトルが読み取れていません");
    // ② の欄は、普段はたたみ、入る値を短い一覧で出す(直すときだけ「直す」で開く)
    assert.equal(await popup.locator("#fields-edit").evaluate((d) => (d as HTMLDetailsElement).open), false);
    assert.match((await popup.locator("#fields-summary").textContent()) ?? "", new RegExp(`タイトル${(await popup.locator("#title").inputValue()).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));

    // 新しいタブは about:blank で作られてから note の URL に移るので、作られたあとで URL を待つ
    const editorPromise = context.waitForEvent("page", { timeout: 15_000 });
    await safeClickLike(popup, "#submit");
    const editor: Page = await editorPromise.catch(async (e) => {
      throw new Error(`note のタブが開きませんでした。ポップアップの表示: ${await popup.locator("#status").textContent()} (${(e as Error).message})`);
    });
    const logs: string[] = [];
    editor.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
    editor.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
    await editor.waitForURL(/note\.com/, { timeout: 15_000 });
    await whileRunning(editor);

    // 本文の確認待ちのバナー(✅)が出るまで待つ。出なければ、原因を追えるようにバナーの中身とコンソールを出す
    const banner = editor.locator("#lastclick-pigeon-banner");
    await banner
      .getByText(waitBanner)
      .waitFor({ timeout: bannerTimeout })
      .catch(async (e) => {
        const text = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "(バナーなし)");
        throw new Error(`バナーが出ませんでした。URL: ${editor.url()} / バナー: ${text.replace(/\s+/g, " ").trim()} / コンソール: ${logs.join(" | ") || "(なし)"} (${(e as Error).message.split("\n")[0]})`);
      });

    return { editor, errors };
  }

  /**
   * すでにある記事の編集画面(/notes/<ID>/edit)を開き、前のタイトルと本文を入れておく(#174)。
   * ポップアップは、その編集画面が今のタブとして見えるようにして開く(テストのポップアップは自分がタブなので、chrome.tabs.query を差し替える)
   */
  async function openRewrite(key: string) {
    const editor = await context.newPage();
    await editor.goto(`https://editor.note.com/notes/${key}/edit/`);
    await editor.evaluate(() => {
      (document.getElementById("title") as HTMLTextAreaElement).value = "前のタイトル";
      document.getElementById("body")!.innerHTML = "<p>前の本文です</p><h2>前の見出し</h2><p>前の最後の行</p>";
      // 本物の編集画面と同じく、記事を保存するボタンと公開設定へ進むボタンを置き、押された回数を数える(#193)
      const w = window as unknown as { __saveClicks: Record<string, number> };
      w.__saveClicks = {};
      for (const [id, text] of [["save-draft", "下書き保存"], ["go-publish", "公開に進む"]] as const) {
        const b = document.createElement("button");
        b.id = id;
        b.type = "button";
        b.textContent = text;
        w.__saveClicks[id] = 0;
        // 押し始め(pointerdown・mousedown)やキーで動く部品でも保存されないよう、click 以外も数える
        for (const ev of ["click", "pointerdown", "mousedown", "keydown"]) b.addEventListener(ev, () => w.__saveClicks[id]!++);
        document.body.prepend(b);
      }
    });
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      type Tab = { id?: number; url?: string };
      type Tabs = { query: (q: Record<string, unknown>) => Promise<Tab[]> };
      const tabs = (globalThis as unknown as { chrome: { tabs: Tabs } }).chrome.tabs;
      const query = tabs.query.bind(tabs);
      tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? query({ url: "https://editor.note.com/notes/*" }) : query(q));
    });
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    return { editor, popup, errors };
  }
  const rewriteBanner = (page: Page) => page.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
  /** 模擬の編集画面の「下書き保存」「公開に進む」が押された回数(#193) */
  const saveClicks = (page: Page) => page.evaluate(() => (window as unknown as { __saveClicks: Record<string, number> }).__saveClicks);

  it("開いている記事の編集画面を、md の内容で書き換える。公開設定には進まず、ハッシュタグなどは並べて知らせるだけ(#174)", async () => {
    const { editor, popup, errors } = await openRewrite("n0123abcd");
    try {
      await popup.locator("#rewrite-box").waitFor({ state: "visible", timeout: 10_000 });
      assert.match((await popup.locator("#rewrite-target").textContent()) ?? "", /『前のタイトル』/);
      assert.equal((await popup.locator("#submit").textContent())?.trim(), "この記事を書き換える");
      assert.equal(await popup.locator("#submit-new").isVisible(), true);
      // 本文の確認を飛ばして公開設定まで進む、は書き換えでは使えない
      assert.equal(await popup.locator("#skip-review").isDisabled(), true);
      assert.match((await popup.locator("label:has(#skip-review)").textContent()) ?? "", /書き換えでは使えません/);

      const md = "---\ntitle: 新しいタイトル\nhashtags: [テスト, 書き換え]\nmagazine: 試しのマガジン\nnote_url: https://note.com/someone/n/n0123abcd\n---\n\n## 新しい見出し\n\n新しい本文です\n";
      await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      await popup.locator("#fields").waitFor({ state: "visible" });
      assert.equal(await popup.locator("#submit").isDisabled(), false);
      // 書き換えを始めたら、ツールバーのポップアップは閉じて、記事のタブにフォーカスを渡す(「+」の並びはフォーカスがあるときだけ出るため)
      const closed = popup.waitForEvent("close", { timeout: 10_000 });
      await safeClickLike(popup, "#submit");
      await closed;

      await editor.waitForFunction(() => /書き換えました/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 30_000 });
      assert.equal(await editor.locator("#title").inputValue(), "新しいタイトル");
      const body = await editor.locator("#body").innerText();
      assert.match(body, /新しい本文です/);
      assert.doesNotMatch(body, /前の本文|前の見出し|前の最後の行/, "前の本文は消してから入れる");
      const text = await rewriteBanner(editor);
      assert.match(text, /md のハッシュタグ: #テスト #書き換え/);
      assert.match(text, /md のマガジン: 試しのマガジン/);
      assert.match(text, /確認して問題がなければ、保存してください/);
      // 公開設定には進まない(ボタンも出さない)
      assert.doesNotMatch(text, /公開設定を入れる/);
      const buttons = await editor.evaluate(() => Array.from(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.querySelectorAll("button") ?? []).map((x) => x.textContent ?? ""));
      assert.ok(!buttons.some((t) => /公開設定|もう一度入れる/.test(t)), buttons.join(" / "));
      // 書き換えが終わるまで、「下書き保存」「公開に進む」は 1 回も押されない(#193)
      assert.match(text, /目次 ✓/);
      assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
      assert.deepEqual(errors, []);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  for (const [id, label] of [["save-draft", "下書き保存"], ["go-publish", "公開に進む"]] as const) {
    it(`書き換えの工程のセレクタが「${label}」に当たっても押さない(#193)`, async () => {
      const { editor, popup } = await openRewrite("n0123abcd");
      try {
        await popup.locator("#rewrite-box").waitFor({ state: "visible", timeout: 10_000 });
        // 目次の工程が押す「メニューを開く」のセレクタ(button[aria-label="メニューを開く"])を、わざとこのボタンに向ける
        await editor.evaluate((id) => {
          document.getElementById("open-menu")!.remove();
          document.getElementById(id)!.setAttribute("aria-label", "メニューを開く");
        }, id);
        const md = "---\ntitle: 新しいタイトル\n---\n\n## 新しい見出し\n\n新しい本文です\n";
        await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
        await popup.locator("#fields").waitFor({ state: "visible" });
        await safeClickLike(popup, "#submit");
        await editor.waitForFunction(() => /書き換えられませんでした/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 30_000 });
        const text = await rewriteBanner(editor);
        assert.match(text, new RegExp(`目次 ✗ 公開・投稿ボタンはスクリプトから押しません: 「${label}」`));
        assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
        // 目次のほかの工程は、今までどおり進む
        assert.match(text, /本文 ✓/);
        assert.match(await editor.locator("#body").innerText(), /新しい本文です/);
      } finally {
        await popup.close();
        await editor.close();
      }
    });
  }

  it("今の本文を消せなかったら(本文の欄が出ないときも)、本文は入れずに知らせる(#174)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      await popup.locator("#rewrite-box").waitFor({ state: "visible", timeout: 10_000 });
      // 本文の欄が出てこない画面にする(待っても見つからない)
      await editor.evaluate(() => document.getElementById("body")!.remove());
      const md = "---\ntitle: 新しいタイトル\n---\n\n新しい本文です\n";
      await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      await popup.locator("#fields").waitFor({ state: "visible" });
      await safeClickLike(popup, "#submit");
      await editor.waitForFunction(() => /書き換えられませんでした/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 30_000 });
      const text = await rewriteBanner(editor);
      assert.match(text, /今の本文を消す ✗/);
      assert.match(text, /本文 —\(今の本文を消せなかったので、入れていません/);
      assert.doesNotMatch(text, /本文 ✓|目次 ✓/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  // 有料記事の書き換えで、消したはずの前の本文が新しい本文の下に残った(#296)。エディタが前の本文を描き直す動きを、模擬の画面で再現する
  const OLD_LONG = "<p>これは書き換える前の本文の最初の段落で、十分に長い文です</p><h2>前の版の見出し</h2><p>これは書き換える前の本文の最後の段落で、やはり長い文です</p>";
  async function rewriteWith(editor: Page, popup: Page, restore: "none" | "once" | "always" | "after-paste" | "key-only", old = OLD_LONG) {
    await popup.locator("#rewrite-box").waitFor({ state: "visible", timeout: 10_000 });
    await editor.evaluate(
      ([old, mode]) => {
        const body = document.getElementById("body")!;
        body.innerHTML = old;
        let restored = 0;
        if (mode === "none") return;
        if (mode === "key-only") {
          // 実機の note(2026-12-18。目次・画像・埋め込みの多い有料記事): execCommand で消しても前の本文が描き直されるが、
          // 全部選んで Backspace を押すと、エディタが自分で消す(ProseMirror のキーの処理の体)
          let byEditor = false;
          body.addEventListener("keydown", (e) => {
            const sel = window.getSelection();
            if (e.key !== "Backspace" || !sel || sel.isCollapsed) return;
            e.preventDefault();
            byEditor = true;
            body.innerHTML = "<p><br></p>";
          });
          new MutationObserver(() => {
            if (byEditor || (body.innerText ?? "").trim() !== "") return;
            setTimeout(() => (body.innerHTML = old), 300);
          }).observe(body, { childList: true, subtree: true, characterData: true });
          return;
        }
        if (mode === "after-paste") {
          // 新しい本文を貼ったあとに、前の本文が下に戻る
          body.addEventListener("paste", () => setTimeout(() => body.insertAdjacentHTML("beforeend", old), 100));
          return;
        }
        new MutationObserver(() => {
          if ((body.innerText ?? "").trim() !== "" || (mode === "once" && restored)) return;
          restored++;
          setTimeout(() => (body.innerHTML = old), 300);
        }).observe(body, { childList: true, subtree: true, characterData: true });
      },
      [old, restore] as const,
    );
    const md = "---\ntitle: 新しいタイトル\n---\n\n## 新しい見出し\n\n新しい本文です\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    await safeClickLike(popup, "#submit");
    await editor.waitForFunction(() => /書き換えました|書き換えられませんでした|前の本文が残っています。保存せずに/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 40_000 });
    return { text: await rewriteBanner(editor), body: await editor.locator("#body").innerText() };
  }

  it("消した直後に前の本文が 1 回戻っても、消し直してから新しい本文を入れる(#296)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const { text, body } = await rewriteWith(editor, popup, "once");
      assert.match(text, /書き換えました/);
      assert.match(text, /今の本文を消す ✓\(消しました\(2 回目\)\)/);
      assert.match(text, /前の本文が残っていないか ✓/);
      assert.match(body, /新しい本文です/);
      assert.doesNotMatch(body, /書き換える前の本文/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("前の本文の画像のキャプション・埋め込みのカードの文字は、残っているかの比べ方に入れない(#296)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      // 前の本文に、長いキャプションの画像と、埋め込みのカード(リンク先の文字)がある。新しい本文にも同じものが入った体にする
      const old = `${OLD_LONG}<figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption>これは画像のキャプションで、十分に長い文になっています</figcaption></figure><figure><iframe></iframe><figcaption>埋め込みのカードに出るリンク先のページの題名です</figcaption></figure>`;
      await editor.evaluate((html) => {
        const body = document.getElementById("body")!;
        body.addEventListener("paste", () =>
          setTimeout(() => body.insertAdjacentHTML("beforeend", `<figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption>これは画像のキャプションで、十分に長い文になっています</figcaption></figure><figure><iframe></iframe><figcaption>埋め込みのカードに出るリンク先のページの題名です</figcaption></figure>`), 100),
        );
        void html;
      }, old);
      const { text } = await rewriteWith(editor, popup, "none", old);
      assert.match(text, /前の本文が残っていないか ✓/);
      assert.match(text, /書き換えました/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("前の本文が区切り線だけでも、消してから入れる(#296)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const { text } = await rewriteWith(editor, popup, "none", "<hr><p><br></p>");
      assert.match(text, /今の本文を消す ✓/);
      // 新しい本文の最後にも区切り線(「Last One Click で下書きしました」の上)が入るので、数ではなく、前の区切り線が先頭に残っていないかで見る
      assert.notEqual(await editor.evaluate(() => document.getElementById("body")!.firstElementChild?.tagName), "HR", "前の区切り線は残さない");
      assert.match(await editor.locator("#body").innerText(), /新しい本文です/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("execCommand で消すと前の本文が戻るエディタでも、消し直すときはキーで消して、新しい本文を入れる", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      // 前の本文に、押さないボタンの名前(「投稿する」「下書き保存」)が書いてあっても、本文を消すキーは止めない
      const old = `${OLD_LONG}<p>最後に「投稿する」を押します。途中で「下書き保存」してもかまいません</p>`;
      const { text, body } = await rewriteWith(editor, popup, "key-only", old);
      assert.match(text, /書き換えました/);
      assert.match(text, /今の本文を消す ✓\(消しました\(2 回目\)\)/);
      assert.match(body, /新しい本文です/);
      assert.doesNotMatch(body, /書き換える前の本文/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  // 有料記事の書き換え(2026-12-18 実機): 有料ラインは本文の中の 1 ブロック(<paywall-line>)なので、本文を入れ直すと消え、
  // note が記事の先頭に置き直した。保存すると記事の全部が有料になるので、知らせて、公開設定の画面で引き直せるようにする
  const PAID_OLD = "<p>無料の最後の段落です</p><paywall-line class=\"paywallLine\" contenteditable=\"false\"></paywall-line><p>前の有料の段落です</p>";
  const PAID_MD = "---\ntitle: 新しいタイトル\n---\n\n新しい本文です\n\n無料の最後の段落です\n\n新しい有料の段落です\n";
  /**
   * 書き換えを始める。新しい本文が貼られたあと、note と同じく有料ラインを置き直す(top: 本文の先頭 / kept: 前と同じ段落の下)。
   * leftover: 貼ったあとに、この文字の段落(前の本文の段落)を残す(#296 の体)
   */
  async function rewritePaid(editor: Page, popup: Page, place: "top" | "kept" | "none", opts: { old?: string; md?: string; leftover?: string } = {}) {
    await popup.locator("#rewrite-box").waitFor({ state: "visible", timeout: 10_000 });
    await editor.evaluate(
      ([old, place, leftover]) => {
        const body = document.getElementById("body")!;
        body.innerHTML = old;
        body.addEventListener("paste", () =>
          setTimeout(() => {
            const line = document.createElement("paywall-line");
            line.className = "paywallLine";
            line.setAttribute("contenteditable", "false");
            const at = Array.from(body.children).find((c) => c.textContent === "無料の最後の段落です");
            if (place === "kept" && at) at.after(line);
            else if (place !== "none") body.prepend(line);
            if (leftover) {
              const p = document.createElement("p");
              p.textContent = leftover;
              body.append(p);
            }
          }, 200),
        );
      },
      [opts.old ?? PAID_OLD, place, opts.leftover ?? ""] as const,
    );
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(opts.md ?? PAID_MD) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    await safeClickLike(popup, "#submit");
    await editor.waitForFunction(
      () => /書き換えました|書き換えられませんでした|有料ラインの位置が|前の本文が残っています/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""),
      null,
      { timeout: 40_000 },
    );
    return rewriteBanner(editor);
  }

  /**
   * 人が公開設定の画面を開いた体にする(「有料エリア設定」のボタンが出る)。押すと、有料エリア設定の画面(ラインはいま先頭)になる。
   * 「ラインをこの場所に変更」を押すと、そのすぐ上の段落の文字を window.__lineAt に足す
   */
  async function mockPublishSettings(editor: Page) {
    await editor.evaluate(() => {
      const w = window as unknown as { __lineAt: string[] };
      w.__lineAt = [];
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = "有料エリア設定";
      open.addEventListener("click", () => {
        const c = document.createElement("div");
        c.className = "ProseMirror paywall-setting";
        const texts = ["新しい本文です", "無料の最後の段落です", "新しい有料の段落です"];
        // widget は各段落の上と、最後の段落の下にある
        for (const text of texts) {
          const wdg = document.createElement("div");
          wdg.className = "ProseMirror-widget";
          c.append(wdg);
          const p = document.createElement("p");
          p.textContent = text;
          c.append(p);
        }
        const last = document.createElement("div");
        last.className = "ProseMirror-widget";
        c.append(last);
        document.body.append(c);
        // 注: 名前付きの関数を作らない(esbuild の keepNames が __name を入れ、ページ側では未定義になる)
        const wx = w as unknown as { __place: (index: number) => void };
        wx.__place = function (index: number) {
          c.querySelectorAll(".ProseMirror-widget").forEach(function (wdg, i) {
            const b = document.createElement("button");
            if (i === index) {
              b.id = "paywall-line";
              b.textContent = "このラインより先を有料にする";
            } else {
              b.textContent = "ラインをこの場所に変更";
              b.addEventListener("click", function () {
                w.__lineAt.push(texts[i - 1] ?? "(先頭)");
                wx.__place(i);
              });
            }
            wdg.replaceChildren(b);
          });
        };
        wx.__place(0);
      });
      document.body.prepend(open);
    });
  }

  /** 「有料ラインを引く」を押し、引き直せた/引き直せなかったの知らせが出るまで待つ */
  async function clickRedraw(editor: Page) {
    await editor.locator("#lastclick-pigeon-banner").getByRole("button", { name: "有料ラインを引く" }).click();
    await editor.waitForFunction(() => /有料ラインを引き直しました|有料ラインを引き直せませんでした/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 20_000 });
    return rewriteBanner(editor);
  }

  it("有料ラインが前と同じ段落の下にあれば、✓ にして、引き直すボタンは出さない", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const text = await rewritePaid(editor, popup, "kept");
      assert.match(text, /書き換えました/);
      assert.match(text, /有料ライン ✓\(「無料の最後の段落です」の下のままです\)/);
      assert.equal(await editor.locator("#lastclick-pigeon-banner").getByRole("button", { name: "有料ラインを引く" }).count(), 0);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("有料ラインが先頭に移ったら、1 行目で知らせ、公開設定の画面を人が開いたあとに、前の段落の下に引き直せる", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const text = await rewritePaid(editor, popup, "top");
      // たたんだままでも見える 1 行目に出す。md に「ここから有料」の印が無くても、前のラインの位置で知らせる。
      // ほかは全部入ったので、失敗(⚠・✗・「一部は書き換えられませんでした」)ではなく、あと 1 つの手順として出す(実機で、失敗したと受け取られた)
      assert.match(text, /✅ 本文を書き換えました。有料ラインを正しく更新するには、以下の手順が必要です。/);
      assert.match(text, /1\. note の「公開に進む」を押す\(ツール側ではボタンを押しません\)/);
      assert.match(text, /3\. ラインの位置を確かめて、「保存する」もしくは「更新する」ボタンを押す/);
      assert.match(text, /2\. このバナーの「有料ラインを引く」を押す\(「無料の最後の段落です」の下に引きます\)/);
      assert.match(text, /有料ライン → 引き直しが要ります\(記事の先頭に移り、記事の全部が有料になっています\)/);
      assert.doesNotMatch(text, /一部は書き換えられませんでした/);
      assert.doesNotMatch(text, /✗/);
      const banner = editor.locator("#lastclick-pigeon-banner");
      const line = banner.getByRole("button", { name: "有料ラインを引く" });

      // 公開設定の画面がまだ開いていなければ、引かずに、自分で「公開に進む」を押すよう知らせる
      await line.click();
      await editor.waitForFunction(() => /公開設定の画面が開いていません/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 10_000 });

      await mockPublishSettings(editor);
      const after = await clickRedraw(editor);
      assert.match(after, /✅ 有料ラインを引き直しました。\n位置を確かめてから、自分で保存してください。/);
      // 書き換えの結果も残し、「有料ライン ✗」は引き直した結果に置き換える
      assert.match(after, /今の本文を消す ✓/);
      assert.match(after, /有料エリア ✓/);
      assert.doesNotMatch(after, /有料ライン ✗/);
      assert.deepEqual(await editor.evaluate(() => (window as unknown as { __lineAt: string[] }).__lineAt), ["無料の最後の段落です"]);
      // 記事を保存するボタン・公開設定へ進むボタンは押さない
      assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("前の本文が残っていて有料ラインも動いたときは、引き直したあとも、前の本文が残っている知らせを 1 行目に残す", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const paid = "これは書き換える前の有料の段落で、十分に長い文です";
      const old = `<p>無料の最後の段落です</p><paywall-line class="paywallLine" contenteditable="false"></paywall-line><p>${paid}</p>`;
      const text = await rewritePaid(editor, popup, "top", { old, leftover: paid });
      assert.match(text, /⚠️ 前の本文が残っています。保存せずに閉じてください。/);
      assert.match(text, /有料ライン ✗ 有料ラインの位置が変わりました/);
      await mockPublishSettings(editor);
      const after = await clickRedraw(editor);
      assert.match(after, /⚠️ 前の本文が残っています。保存せずに閉じてください。/);
      assert.match(after, /✅ 有料ラインを引き直しました。/);
      assert.doesNotMatch(after, /自分で保存してください/);
      assert.match(after, /前の本文が残っていないか ✗/);
      assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("前のラインのすぐ上が文字の無いブロック(区切り線など)なら、位置を確かめられないと 1 行目で知らせ、引き直すボタンは出さない", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const old = "<p>無料の段落です</p><hr><paywall-line class=\"paywallLine\" contenteditable=\"false\"></paywall-line><p>前の有料の段落です</p>";
      const text = await rewritePaid(editor, popup, "top", { old });
      assert.match(text, /⚠️ 有料ラインの位置を確かめられませんでした。保存する前に確かめてください。/);
      assert.match(text, /有料ライン ✗ 有料ラインの位置を確かめられませんでした\(前のラインのすぐ上が、画像・区切り線など文字の無いブロックでした\)/);
      assert.equal(await editor.locator("#lastclick-pigeon-banner").getByRole("button", { name: "有料ラインを引く" }).count(), 0);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("書き換える前から有料ラインが先頭にあれば、記事の全部が有料になると 1 行目で知らせ、引き直すボタンは出さない", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const old = "<paywall-line class=\"paywallLine\" contenteditable=\"false\"></paywall-line><p>前の段落です</p><p>前の有料の段落です</p>";
      const text = await rewritePaid(editor, popup, "top", { old });
      assert.match(text, /⚠️ 有料ラインが記事の先頭にあります。このまま保存すると、記事の全部が有料になります。/);
      assert.match(text, /有料ライン ⚠️ 書き換える前から、記事の先頭にありました/);
      // 書き換えそのものは済んでいるので、失敗としては出さない
      assert.match(text, /✅ 書き換えました/);
      assert.doesNotMatch(text, /✗/);
      assert.equal(await editor.locator("#lastclick-pigeon-banner").getByRole("button", { name: "有料ラインを引く" }).count(), 0);
      assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("書き換える前の本文に有料ラインが無ければ、詳細に 1 行だけ出し、1 行目では知らせない", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const text = await rewritePaid(editor, popup, "none", { old: "<p>前の段落です</p>" });
      assert.match(text, /有料ライン —\(書き換える前の本文に見つかりませんでした。/);
      assert.doesNotMatch(text, /⚠️ 有料ライン/);
      assert.doesNotMatch(text, /✗/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("書き換える前の本文に有料ラインが無くても、md に「ここから有料」の印があれば、手順と引くボタンを出し、印の位置に引ける", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const md = PAID_MD.replace("title: 新しいタイトル\n", "title: 新しいタイトル\nprice: 100\n").replace("新しい有料の段落です", "<!-- ここから有料 -->\n\n新しい有料の段落です");
      const text = await rewritePaid(editor, popup, "none", { old: "<p>前の段落です</p>", md });
      assert.match(text, /✅ 本文を書き換えました。有料ラインを正しく更新するには、以下の手順が必要です。/);
      assert.match(text, /「無料の最後の段落です」の下に引きます/);
      assert.match(text, /有料ライン → 引き直しが要ります\(本文に見つかりませんでした\)/);
      assert.doesNotMatch(text, /✗/);
      await mockPublishSettings(editor);
      const after = await clickRedraw(editor);
      assert.match(after, /有料エリア ✓/);
      assert.deepEqual(await editor.evaluate(() => (window as unknown as { __lineAt: string[] }).__lineAt), ["無料の最後の段落です"]);
      assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("有料ラインが見つからず、ほかの工程も失敗したときは、「変わった」ではなく「見つからない」と 1 行目で知らせる", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const md = PAID_MD.replace("title: 新しいタイトル\n", "title: 新しいタイトル\nprice: 100\n").replace("新しい有料の段落です", "<!-- ここから有料 -->\n\n新しい有料の段落です");
      const old = "前の本文の段落で、書き換えたあとも残ってしまう長めの文です。";
      const text = await rewritePaid(editor, popup, "none", { old: `<p>${old}</p>`, md, leftover: old });
      assert.match(text, /有料ライン ✗ 有料ラインが本文に見つかりませんでした/);
      assert.doesNotMatch(text, /有料ラインの位置が変わりました/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("目印の段落と同じ文字の段落が 2 つ以上あれば、ラインがその下にあっても ✓ にせず、確かめられないと知らせる", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const md = "---\ntitle: 新しいタイトル\n---\n\n無料の最後の段落です\n\n新しい本文です\n\n無料の最後の段落です\n\n新しい有料の段落です\n";
      const text = await rewritePaid(editor, popup, "kept", { md });
      assert.match(text, /⚠️ 有料ラインの位置を確かめられませんでした。/);
      assert.match(text, /「無料の最後の段落です」と同じ文字の段落が 2 つあります/);
      assert.doesNotMatch(text, /有料ライン ✓/);
      assert.equal(await editor.locator("#lastclick-pigeon-banner").getByRole("button", { name: "有料ラインを引く" }).count(), 0);
    } finally {
      await popup.close();
      await editor.close();
    }
  });
  it("消しても前の本文が戻り続けるなら、本文は入れずに知らせる(#296)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const { text, body } = await rewriteWith(editor, popup, "always");
      assert.match(text, /書き換えられませんでした/);
      assert.match(text, /今の本文を消す ✗ 今の本文を消せませんでした\(消しても空にならないか、前の本文が戻りました\)。本文は入れていません。note の画面で本文を全部選んで消してから/);
      assert.match(text, /本文 —\(今の本文を消せなかったので、入れていません/);
      assert.doesNotMatch(body, /新しい本文です/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("入れ終えたあとに前の本文が残っていたら、✗ で知らせる(#296)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      const { text } = await rewriteWith(editor, popup, "after-paste");
      // たたんだままでも見える 1 行目で、保存せずに閉じるよう知らせる
      assert.match(text, /⚠️ 前の本文が残っています。保存せずに閉じてください。/);
      assert.doesNotMatch(text, /足りないものを直して、保存してください/);
      assert.match(text, /前の本文が残っていないか ✗ 前の本文が残っています/);
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  it("md の note_url が開いている記事と違えば、書き換えのボタンを押せなくする。新しい下書きとしては作れる(#174)", async () => {
    const { editor, popup } = await openRewrite("n0123abcd");
    try {
      await popup.locator("#rewrite-box").waitFor({ state: "visible", timeout: 10_000 });
      const md = "---\ntitle: 別の記事\nnote_url: https://note.com/someone/n/nffff0000\n---\n\n本文\n";
      await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      await popup.locator("#fields").waitFor({ state: "visible" });
      await popup.waitForFunction(() => (document.getElementById("submit") as HTMLButtonElement).disabled);
      assert.match((await popup.locator("#status").textContent()) ?? "", /nffff0000.*n0123abcd/s);
      assert.equal(await popup.locator("#submit-new").isDisabled(), false);
      // 開いている記事は変わっていない
      assert.equal(await editor.locator("#title").inputValue(), "前のタイトル");
    } finally {
      await popup.close();
      await editor.close();
    }
  });

  /** 開いている編集画面に md を入れて、右下の知らせに done が出るまで待つ */
  async function fillOpened(editor: Page, popup: Page, done: RegExp) {
    const md = "---\ntitle: 新しいタイトル\nhashtags: [テスト]\nmagazine: 試しのマガジン\n---\n\n## 新しい見出し\n\n新しい本文です\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    const closed = popup.waitForEvent("close", { timeout: 10_000 });
    await safeClickLike(popup, "#submit");
    await closed;
    await editor.waitForFunction(
      (re) => new RegExp(re).test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""),
      done.source,
      { timeout: 30_000 },
    );
    return rewriteBanner(editor);
  }

  // note の新規投稿は、すぐに /notes/<ID>/edit の URL になる。書き換えとして扱うと「公開設定を入れる」が出なかった(2026-12-23 実機)
  it("まだ何も書いていない新しい下書きなら、新規作成と同じく「公開設定を入れる」を出す。押すまでは公開設定に進まない", async () => {
    const { editor, popup, errors } = await openRewrite("nblank001");
    try {
      await editor.evaluate(() => {
        (document.getElementById("title") as HTMLTextAreaElement).value = "";
        document.getElementById("body")!.innerHTML = "<p><br></p>";
      });
      const text = await fillOpened(editor, popup, /下書きを入れました/);
      assert.match(text, /公開設定を入れる/);
      assert.doesNotMatch(text, /公開設定は入れていません|書き換えました/);
      assert.equal(await editor.locator("#title").inputValue(), "新しいタイトル");
      assert.match(await editor.locator("#body").innerText(), /新しい本文です/);
      assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
      // 人が「公開設定を入れる」を押したら、「公開に進む」を押す。「下書き保存」は押さない
      await safeClickLike(editor, '#lastclick-pigeon-banner button:has-text("公開設定を入れる")');
      await editor.waitForFunction(() => (window as unknown as { __saveClicks: Record<string, number> }).__saveClicks["go-publish"]! > 0, null, { timeout: 15_000 });
      assert.equal((await saveClicks(editor))["save-draft"], 0);
      assert.deepEqual(errors, []);
    } finally {
      await popup.close().catch(() => undefined);
      await editor.close();
    }
  });

  // 公開済みかもしれない記事では、公開設定に進むボタンを出さない
  for (const [name, set] of [
    ["タイトルだけある", () => { document.getElementById("body")!.innerHTML = "<p><br></p>"; }],
    ["本文だけある", () => { (document.getElementById("title") as HTMLTextAreaElement).value = ""; }],
    ["見出し画像だけある", () => {
      (document.getElementById("title") as HTMLTextAreaElement).value = "";
      document.getElementById("body")!.innerHTML = "<p><br></p>";
      const img = document.createElement("img");
      img.alt = "eyecatch";
      document.body.prepend(img);
    }],
    ["記事の中身があとから入る", () => {
      (document.getElementById("title") as HTMLTextAreaElement).value = "";
      document.getElementById("body")!.innerHTML = "<p><br></p>";
      (window as unknown as { __late: () => void }).__late = () => { document.getElementById("body")!.innerHTML = "<p>あとから入った本文</p>"; };
    }],
  ] as const) {
    it(`${name}記事は、書き換えとして扱い、「公開設定を入れる」を出さない`, async () => {
      const { editor, popup } = await openRewrite("nblank002");
      try {
        await editor.evaluate(set);
        if (name === "記事の中身があとから入る") void popup.waitForEvent("close", { timeout: 20_000 }).then(() => editor.evaluate(() => (window as unknown as { __late: () => void }).__late()));
        const text = await fillOpened(editor, popup, /書き換えました|下書きを入れました|書き換えられませんでした/);
        assert.match(text, /公開設定は入れていません/);
        assert.doesNotMatch(text, /公開設定を入れる/);
        assert.deepEqual(await saveClicks(editor), { "save-draft": 0, "go-publish": 0 });
      } finally {
        await popup.close().catch(() => undefined);
        await editor.close();
      }
    });
  }

  it("note の新規作成の画面やほかのページでは、書き換えの表示を出さない(#174)", async () => {
    const editor = await context.newPage();
    await editor.goto("https://editor.note.com/notes/new");
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForTimeout(500);
    assert.equal(await popup.locator("#rewrite-box").isVisible(), false);
    assert.equal(await popup.locator("#submit-new").isVisible(), false);
    assert.equal((await popup.locator("#submit").textContent())?.trim(), "note の下書きを作成");
    await popup.close();
    await editor.close();
  });

  it("target が note 以外の記事は、読み込んだ時点で知らせてボタンを押せなくする。target を消すと押せるようになる", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const md = "---\ntitle: 追加の対応先の記事\ntarget: library\n---\n\n本文\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    assert.equal(await popup.locator("#submit").isDisabled(), true);
    assert.match((await popup.locator("#status").textContent()) ?? "", /target: library/);
    // note に入れるときは、目次・埋め込みなどの設定は今までどおり押せる
    assert.equal(await popup.locator("#insert-toc").isDisabled(), false);
    const plain = "---\ntitle: note の記事\n---\n\n本文\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(plain) });
    await popup.waitForFunction(() => !(document.getElementById("submit") as HTMLButtonElement).disabled);
    assert.doesNotMatch((await popup.locator("#status").textContent()) ?? "", /target/);
    await popup.close();
  });

  it("記事の ZIP やファイルをまとめてドロップしたときも、受け取りの知らせのあとに target の知らせを残す", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const md = "---\ntitle: 追加の対応先の記事\ntarget: library\n---\n\n本文\n";
    const zip = makeZip([{ name: "post/article.md", data: md }]);
    await popup.evaluate(async (bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "post.zip", { type: "application/zip" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [...zip]);
    await popup.waitForFunction(() => /target: library/.test(document.getElementById("status")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.equal(await popup.locator("#submit").isDisabled(), true);
    // md と画像をばらばらにドロップしたとき(loadLooseFiles)も同じ
    await popup.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "article.md", { type: "text/markdown" }));
      dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "fig.png", { type: "image/png" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, md);
    await popup.waitForFunction(() => /target: library/.test(document.getElementById("status")?.textContent ?? "") && !/受け取りました/.test(document.getElementById("status")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.equal(await popup.locator("#submit").isDisabled(), true);
    await popup.close();
  });

  it("リリースの読み込みで権限を求めてポップアップが閉じても、開き直すとリリースの URL が戻っている(入れ直さなくてよい)", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await forgetLastSource(worker);
    const url = "https://github.com/octo/repo/releases/tag/v1";
    // トークンを 2 本入れておく(選んだことの無いアカウントでは「なし」になる)
    const tokens = [
      { id: "tok-a", label: "仕事用", token: `ghp_${"a".repeat(36)}` },
      { id: "tok-b", label: "別プロジェクト用", token: `ghp_${"b".repeat(36)}` },
    ];
    await popup.evaluate((tokens) => chrome.storage.local.set({ githubTokens: tokens }), tokens);
    // 「読み込む」を押したときに覚える内容(許可の画面でポップアップが閉じた状態)。「使うトークン」の選択も覚える
    await popup.evaluate((url) => chrome.storage.session.set({ pendingReleaseUrl: { url, token: "tok-b", at: Date.now() } }), url);
    await popup.reload();
    await popup.waitForFunction((url) => (document.getElementById("github-url") as HTMLInputElement).value === url, url, { timeout: 5_000 });
    assert.equal(await popup.locator("#github-fold").evaluate((el) => (el as HTMLDetailsElement).open), true);
    // 閉じる前に選んでいたトークンに戻っている
    await popup.waitForFunction(() => (document.getElementById("github-token-choice") as HTMLSelectElement).value === "tok-b", null, { timeout: 5_000 });
    await popup.evaluate(() => chrome.storage.local.remove(["githubTokens", "githubTokenChoices", "githubTokenPins"]));
    // 一度戻したら消す(次に開いたときには戻さない)
    assert.deepEqual(await popup.evaluate(() => chrome.storage.session.get("pendingReleaseUrl")), {});
    // 古いもの(10 分より前)は戻さない
    await popup.evaluate((url) => chrome.storage.session.set({ pendingReleaseUrl: { url, at: Date.now() - 11 * 60 * 1000 } }), url);
    await popup.reload();
    await popup.waitForTimeout(500);
    assert.equal(await popup.locator("#github-url").inputValue(), "");
    await popup.close();
  });

  it("md が 2 つ以上あって記事の md が決められないときは、選ぶ欄を出し、選んだ md を読み込む", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const zip = makeZip([
      { name: "post/script.md", data: "台本\n" },
      { name: "post/post.md", data: "---\ntitle: 選んだ記事\n---\n\n本文\n" },
    ]);
    await popup.evaluate(async (bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "post.zip", { type: "application/zip" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [...zip]);
    await popup.locator("#status-drop .status-pick select").waitFor({ state: "visible", timeout: 5_000 });
    assert.match((await popup.locator("#status-drop").textContent()) ?? "", /md ファイルが 2 個あります/);
    assert.equal(await popup.locator("#status-drop").evaluate((el) => el.classList.contains("error")), false);
    assert.deepEqual(await popup.locator("#status-drop .status-pick option").allTextContents(), ["post/script.md", "post/post.md"]);
    await popup.locator("#status-drop .status-pick select").selectOption("post/post.md");
    await safeClickLike(popup, "#status-drop .status-pick button");
    await popup.waitForFunction(() => /post\/post\.md/.test(document.getElementById("status-drop")?.textContent ?? "") && !document.querySelector("#status-drop .status-pick"), null, { timeout: 5_000 });
    assert.match(await popup.locator("#markdown").inputValue(), /title: 選んだ記事/);
    await popup.close();
  });

  it("X のタブでないときは、md に x: があっても「X の下書きを作成」を出さない(#258)", async () => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const md = "---\ntitle: 動画\nx: X 用のキャプション\n---\n\n本文\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    assert.equal(await popup.locator("#sns-box").isVisible(), false);
    // note の下書きを作るボタンは、今までどおり
    assert.equal((await popup.locator("#submit").textContent())?.trim(), "note の下書きを作成");
    await popup.close();
  });

  it("① の「md を貼り付ける」は普段たたまれている。貼って「読み込む」を押すと、同じ md をファイルで選んだときと同じ内容が ② に出る(#226)", async () => {
    const md = "---\ntitle: 貼り付けのテスト\nhashtags: [AI, 個人開発]\nmagazine: テストのマガジン\nprice: 300\n---\n\n## 見出し\n\n![図1](image1.png)\n\n本文です。\n";
    /** ② に出た内容(一覧と、直す欄の値)と、作成のボタンが押せるか */
    const shown = async (popup: Page) => ({
      summary: (await popup.locator("#fields-summary").textContent()) ?? "",
      title: await popup.locator("#title").inputValue(),
      hashtags: await popup.locator("#hashtags").inputValue(),
      magazine: await popup.locator("#magazine").inputValue(),
      price: await popup.locator("#price").inputValue(),
      check: (await popup.locator("#article-check-line").textContent()) ?? "",
      submitDisabled: await popup.locator("#submit").isDisabled(),
    });
    const byFile = await context.newPage();
    await byFile.goto(`chrome-extension://${extensionId}/popup.html`);
    await byFile.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await byFile.locator("#fields").waitFor({ state: "visible" });
    const fromFile = await shown(byFile);
    await byFile.close();

    const popup = await context.newPage();
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    const requests: string[] = [];
    popup.on("request", (r) => requests.push(r.url()));
    await forgetLastSource(worker);
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    requests.length = 0;
    // 普段はたたまれている
    assert.equal(await popup.locator("#paste-fold").evaluate((d) => (d as HTMLDetailsElement).open), false);
    assert.equal(await popup.locator("#paste-md").isVisible(), false);
    await safeClickLike(popup, "#paste-fold > summary");
    await popup.locator("#paste-md").fill(md);
    await safeClickLike(popup, "#paste-load");
    await popup.locator("#fields").waitFor({ state: "visible" });
    assert.deepEqual(await shown(popup), fromFile);
    assert.equal(fromFile.title, "貼り付けのテスト");
    assert.equal(fromFile.hashtags, "AI, 個人開発");
    assert.equal(fromFile.magazine, "テストのマガジン");
    assert.equal(fromFile.price, "300");
    assert.match((await popup.locator("#status-drop").textContent()) ?? "", /貼り付けた md を読み込みました/);
    assert.match((await popup.locator("#picked").textContent()) ?? "", /md ファイル: 貼り付けた md/);
    assert.match(fromFile.check, /気をつけること/, "画像を受け取る前は、足りない画像を知らせる");

    // 「画像を選ぶ」で足した画像は、本文のファイル名(image1.png)と結ばれ、それ以外の 1 枚は見出し画像になる
    const png = Buffer.from([137, 80, 78, 71]);
    await popup.setInputFiles("#pick-images", [
      { name: "image1.png", mimeType: "image/png", buffer: png },
      { name: "cover.png", mimeType: "image/png", buffer: png },
    ]);
    await popup.waitForFunction(() => /本文の画像: 1 枚/.test(document.getElementById("picked")?.textContent ?? ""), null, { timeout: 5_000 });
    const picked = (await popup.locator("#picked").textContent()) ?? "";
    assert.match(picked, /見出し画像: cover\.png/);
    assert.equal(await popup.locator("#article-check").isVisible(), false, "本文の画像を受け取ったので、足りない画像の知らせは消える");
    assert.equal(await popup.locator("#article-check-ok").isVisible(), true);
    // 貼った文字はどこにも送らない
    assert.deepEqual(requests.filter((u) => !u.startsWith("chrome-extension://")), []);
    assert.deepEqual(errors, []);
    await popup.close();
  });

  it("ファイルと貼り付けの両方を入れたときは、あとから入れたほうを使う(両方の順で。#226)", async () => {
    const popup = await context.newPage();
    await forgetLastSource(worker);
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const fileMd = "---\ntitle: ファイルの記事\nhashtags: [ファイル]\n---\n\n本文\n";
    const pasteMd = "---\ntitle: 貼った記事\nhashtags: [貼り付け]\n---\n\n本文\n";
    await safeClickLike(popup, "#paste-fold > summary");
    // 貼り付け → ファイル: ファイルを使う
    await popup.locator("#paste-md").fill(pasteMd);
    await safeClickLike(popup, "#paste-load");
    await popup.waitForFunction(() => (document.getElementById("title") as HTMLInputElement).value === "貼った記事");
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(fileMd) });
    await popup.waitForFunction(() => (document.getElementById("title") as HTMLInputElement).value === "ファイルの記事");
    assert.equal(await popup.locator("#hashtags").inputValue(), "ファイル");
    assert.equal(await popup.locator("#markdown").inputValue(), fileMd);
    assert.match((await popup.locator("#picked").textContent()) ?? "", /md ファイル: article\.md/);
    // ファイル → 貼り付け: 貼り付けを使う
    await safeClickLike(popup, "#paste-load");
    await popup.waitForFunction(() => (document.getElementById("title") as HTMLInputElement).value === "貼った記事");
    assert.equal(await popup.locator("#hashtags").inputValue(), "貼り付け");
    assert.equal(await popup.locator("#markdown").inputValue(), pasteMd);
    assert.match((await popup.locator("#picked").textContent()) ?? "", /md ファイル: 貼り付けた md/);
    await popup.close();
  });

  it("空のまま・front matter が読めない文字を貼ったときは、ファイルのときと同じ知らせが出て、作成のボタンも同じ条件になる(#226)", async () => {
    /** 知らせ(md の名前は除く)と、作成のボタンが押せるか */
    const result = async (popup: Page, name: string) => ({
      status: ((await popup.locator("#status-drop").textContent()) ?? "").replace(name, "<名前>"),
      statusError: await popup.locator("#status-drop").evaluate((el) => el.classList.contains("error")),
      submitDisabled: await popup.locator("#submit").isDisabled(),
      title: await popup.locator("#title").inputValue(),
    });
    for (const md of ["", "---\ntitle: [閉じていない\n---\n\n本文\n"]) {
      const byFile = await context.newPage();
      await forgetLastSource(worker);
      await byFile.goto(`chrome-extension://${extensionId}/popup.html`);
      await byFile.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      await byFile.waitForFunction(() => /読み込みました/.test(document.getElementById("status-drop")?.textContent ?? ""), null, { timeout: 5_000 });
      const fromFile = await result(byFile, "article.md");
      await byFile.close();

      const popup = await context.newPage();
      await forgetLastSource(worker);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await safeClickLike(popup, "#paste-fold > summary");
      await popup.locator("#paste-md").fill(md);
      await safeClickLike(popup, "#paste-load");
      await popup.waitForFunction(() => /読み込みました/.test(document.getElementById("status-drop")?.textContent ?? ""), null, { timeout: 5_000 });
      assert.deepEqual(await result(popup, "貼り付けた md"), fromFile, JSON.stringify(md));
      await popup.close();
    }
  });

  it("② の一覧の下に、記事の点検を 1 行出す。問題が無ければ ✓ と数、あれば ⚠ と件数で、開くと中身が出る(#225)", async () => {
    const popup = await context.newPage();
    const requests: string[] = [];
    popup.on("request", (r) => requests.push(r.url()));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    requests.length = 0;
    const ok = "---\ntitle: 点検のテスト\n---\n\n## はじめに\n\n本文です。\n\n### 小見出し\n\nおしまい。\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(ok) });
    await popup.locator("#article-check-ok").waitFor({ state: "visible" });
    assert.match((await popup.locator("#article-check-ok").textContent()) ?? "", /^✓ 点検: \d+ 字・約 1 分・見出し 2・画像 0$/);
    assert.equal(await popup.locator("#article-check").isVisible(), false);

    const warn = "---\ntitle: 点検のテスト\n---\n\n本文です。\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n![図](fig9.png)\n";
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(warn) });
    await popup.locator("#article-check").waitFor({ state: "visible" });
    assert.equal(await popup.locator("#article-check-ok").isVisible(), false);
    // 表は既定で箇条書きにするので(#227)、気をつけることに数えず、書き換える数を 1 行で出す
    assert.match((await popup.locator("#article-check-line").textContent()) ?? "", /^⚠ 点検: 気をつけること 2 件\(\d+ 字・約 1 分・見出し 0・画像 1\)$/);
    assert.equal(await popup.locator("#article-check-tables").textContent(), "✓ 表を箇条書きにしました(1 つ)");
    // 中身は、たたんだ一覧を開くと出る
    assert.equal(await popup.locator("#article-check").evaluate((d) => (d as HTMLDetailsElement).open), false);
    await safeClickLike(popup, "#article-check-line");
    assert.deepEqual(await popup.locator("#article-check-list li").allTextContents(), [
      "見出し(## と ###)が 1 つもありません",
      "md に書いたのに受け取っていない画像が 1 枚あります: fig9.png",
    ]);
    // 「表を箇条書きにして入れる」を切ると、今までどおり表を気をつけることに数える
    await safeClickLike(popup, "#article-options > summary");
    await safeClickLike(popup, "#tables-as-list");
    await popup.waitForFunction(() => /気をつけること 3 件/.test(document.getElementById("article-check-line")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.equal(await popup.locator("#article-check-tables").isVisible(), false);
    const items = await popup.locator("#article-check-list li").allTextContents();
    assert.deepEqual(items, [
      "見出し(## と ###)が 1 つもありません",
      "md に書いたのに受け取っていない画像が 1 枚あります: fig9.png",
      "表が 1 個あります(note に入りません。箇条書きにしてください)",
    ]);
    // 切ったことは覚える(次のテストに残さないよう、確かめたら戻す)
    const again = await context.newPage();
    await forgetLastSource(worker);
    await again.goto(`chrome-extension://${extensionId}/popup.html`);
    await again.waitForFunction(() => !(document.getElementById("tables-as-list") as HTMLInputElement).checked, null, { timeout: 5_000 });
    await again.close();
    await safeClickLike(popup, "#tables-as-list");
    assert.equal(await popup.locator("#tables-as-list").isChecked(), true);
    // 画像を受け取ると、足りない画像の知らせは消える
    await popup.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "article.md", { type: "text/markdown" }));
      dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "fig9.png", { type: "image/png" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, warn);
    // 「表を箇条書きにして入れる」は上で入れ直したので、表は数えない。残るのは見出しが無いことの 1 件
    await popup.waitForFunction(() => /気をつけること 1 件/.test(document.getElementById("article-check-line")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.deepEqual(await popup.locator("#article-check-list li").allTextContents(), ["見出し(## と ###)が 1 つもありません"]);
    // ⚠ があっても、作成のボタンは押せる(知らせるだけ)
    assert.equal(await popup.locator("#submit").isDisabled(), false);
    // 点検は読むだけ。ポップアップから外へ何も取りに行かない
    assert.deepEqual(requests.filter((u) => !u.startsWith("chrome-extension://")), []);
    await popup.close();
  });

  it("表のある md: 既定で表を箇条書きにして入れ、② とバナーに「表を箇条書きにしました(n つ)」を出す(#227)", async () => {
    const md = "---\ntitle: 表のある記事\n---\n\n## 料金\n\n| プラン | 料金 | 容量 |\n|---|---|---|\n| ベーシック | 無料 | 5GB |\n\n本文です。\n\n| 名前 | 値 |\n|---|---|\n| **x** | [リンク](https://example.com) |\n\n```\n| a | b |\n|---|---|\n```\n";
    const { editor, errors } = await draftFromPopup(async (popup) => {
      assert.equal(await popup.locator("#tables-as-list").isChecked(), true, "既定はオン");
      assert.equal(await popup.locator("#article-options-on").textContent(), "(目次・表を箇条書き)");
      await popup.locator("#article-check-tables").waitFor({ state: "visible" });
      assert.equal(await popup.locator("#article-check-tables").textContent(), "✓ 表を箇条書きにしました(2 つ)");
      // 表のほかに気をつけることは無い
      assert.equal(await popup.locator("#article-check-ok").isVisible(), true);
    }, md);
    const body = await editor.locator("#body").innerHTML();
    assert.doesNotMatch(body, /<table/);
    assert.match(body, /<li><strong>ベーシック<\/strong>: 料金: 無料 \/ 容量: 5GB<\/li>/);
    assert.match(body, /<li><strong>x<\/strong>: 値: <a href="https:\/\/example\.com\/?">リンク<\/a><\/li>/);
    // コードのかたまりの中の表の形の行は、そのまま
    assert.match(body, /<pre><code>\| a \| b \|/);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /表を箇条書きにしました\(2 つ\)/);
    assert.deepEqual(errors, []);
  });

  it("点検に ⚠ があっても、作成のボタンで下書きを作れる(#225)", async () => {
    const md = "---\ntitle: 点検に気をつけることがある記事\n---\n\n本文です。*斜体*\n";
    const { editor, errors } = await draftFromPopup(async (popup) => {
      await popup.locator("#article-check").waitFor({ state: "visible" });
      assert.match((await popup.locator("#article-check-line").textContent()) ?? "", /^⚠ 点検: 気をつけること 2 件/);
    }, md);
    assert.equal(await editor.locator("#title").inputValue(), "点検に気をつけることがある記事");
    assert.match(await editor.locator("#body").innerText(), /本文です。斜体/);
    assert.deepEqual(errors, []);
  });

  it("md ファイルを選んで「note の下書きを作成」を押すと、エディタにタイトルと本文が入って止まる", async () => {
    const { editor, errors } = await draftFromPopup();
    assert.equal(await editor.locator("#title").inputValue(), "起動テストの記事");
    // 作り終えたら、エディタのいちばん上に戻っている(貼り付けで最後まで動いた画面を戻す)
    assert.equal(await editor.evaluate(() => window.scrollY), 0);
    const body = await editor.locator("#body").innerHTML();
    assert.match(body, /<h2[^>]*>見出しです<\/h2>/);
    assert.match(body, /<strong>太字<\/strong>/);
    assert.match(body, /<li>箇条書き 1<\/li>/);
    // 既定で、URL だけの行は埋め込みになり、記事の先頭に目次が入る
    assert.match(body, /<figure/);
    assert.match(body, /class="toc"/);
    // 既定では、本文の最後に区切り線と「この記事は、Last One Click で下書きしました。」が入る
    assert.match(body, /<hr>\s*<p>この記事は、<a href="https:\/\/chromewebstore\.google\.com\/detail\/last-one-click\/jomapffkhcdpnodaffobmpfofnnaihnd">Last One Click<\/a> で下書きしました。<\/p>\s*$/);
    // GitHub への取得は止めたので、同梱のセレクタで最後まで通ったことになる
    assert.ok(selectorsFetches >= 1, "セレクタの取得が遮断されていません(GitHub から取っている可能性)");
    assert.equal(await editor.locator("#lastclick-pigeon-banner #report").count(), 0, "成功の知らせに「不具合を報告」が出ています");
    assert.deepEqual(errors, []);
  });
  it("「記事の先頭に目次を入れる」は既定でチェックありで、本文の先頭(本文より前)に目次が入る", async () => {
    const { editor, errors } = await draftFromPopup(async (popup) => {
      assert.equal(await popup.locator("#insert-toc").isChecked(), true, "既定はチェックあり");
    });
    const order = await editor.locator("#body").evaluate((b) => Array.from(b.children).map((c) => c.className || c.tagName));
    const toc = order.indexOf("toc");
    assert.ok(toc >= 0, `目次が入っていません: ${order.join(", ")}`);
    assert.ok(toc < order.indexOf("H2"), `目次が本文より前にありません: ${order.join(", ")}`);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /目次 ✓/);
    // チェックは次回も覚えている
    const popup = await context.newPage();
    await forgetLastSource(worker);
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForFunction(() => (document.getElementById("insert-toc") as HTMLInputElement).checked, null, { timeout: 5_000 });
    await popup.close();
    assert.deepEqual(errors, []);
  });
  it("URL だけの行は、いつも埋め込みになり、文の中のリンクはそのまま(切るチェックは無い)", async () => {
    const { editor, errors } = await draftFromPopup(async (popup) => {
      assert.equal(await popup.locator("#embed-urls").count(), 0, "埋め込みを切るチェックは外した");
    });
    const cards = await editor.locator("#body figure.embed").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.url));
    assert.deepEqual(cards, ["https://example.com/embed-me"]);
    const lines = await editor.locator("#body > p").evaluateAll((els) => els.map((e) => e.textContent?.trim()));
    assert.ok(!lines.includes("https://example.com/embed-me"), `URL の行が残っています: ${lines.join(" / ")}`);
    assert.ok(lines.some((t) => t?.includes("https://example.com/in-text")), "文の中のリンクが消えました");
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /埋め込み ✓\(1 件\)/);
    assert.deepEqual(errors, []);
  });
  it("見出しの無い記事には、目次を入れずにバナーで知らせる", async () => {
    const { editor, errors } = await draftFromPopup(
      async (popup) => assert.equal(await popup.locator("#insert-toc").isChecked(), true),
      "---\ntitle: 見出しの無い記事\n---\n\n本文だけの記事です。\n",
    );
    assert.equal(await editor.locator("#body .toc").count(), 0);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /目次 —\(見出しが無いので入れていません\)/);
    assert.deepEqual(errors, []);
  });
  /** ポップアップに、md と画像のファイルをまとめてドロップする(人がファインダーから落としたのと同じ drop イベント) */
  async function dropFiles(popup: Page, markdown: string, images: string[]) {
    await popup.evaluate(
      async ({ markdown, images }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([markdown], "article.md", { type: "text/markdown" }));
        for (const name of images) {
          const c = document.createElement("canvas");
          c.width = 8;
          c.height = 8;
          const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
          dt.items.add(new File([blob!], name, { type: "image/png" }));
        }
        document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      },
      { markdown, images },
    );
    await popup.waitForFunction(() => /本文の画像|見出し画像|md ファイル/.test(document.getElementById("status-drop")?.textContent ?? ""), null, { timeout: 5_000 });
  }

  it("md と一緒にドロップした画像を、本文の ![説明](ファイル名) の位置に入れる。md に無い画像は見出し画像になる", async () => {
    const md = "---\ntitle: 画像のテスト\n---\n\n## 見出し\n\n前の段落\n\n![図1](fig1.png \"図1 のキャプション\")\n\n後ろの段落\n";
    const { editor, errors } = await draftFromPopup(async (popup) => {
      assert.equal(await popup.locator("#insert-images").count(), 0, "本文の画像を切るチェックは外した");
      await dropFiles(popup, md, ["fig1.png", "cover.png"]);
      const picked = (await popup.locator("#picked").textContent()) ?? "";
      assert.match(picked, /見出し画像: cover\.png/);
      assert.match(picked, /本文の画像: 1 枚/);
      // 模擬のエディタには見出し画像のボタンが無いので、見出し画像は外しておく(振り分けは上で確かめた)
      await popup.evaluate(() => {
        const input = document.getElementById("thumbnail") as HTMLInputElement;
        input.files = new DataTransfer().files;
      });
    }, md);
    await editor.locator("#body figure.image img[src='https://assets.example.com/fig1.png']").waitFor({ timeout: 10_000 });
    const order = await editor.locator("#body").evaluate((b) => Array.from(b.children).map((c) => c.tagName + ":" + (c.textContent ?? "").trim()));
    const fig = order.findIndex((x) => x.startsWith("FIGURE"));
    assert.ok(fig > order.findIndex((x) => x.includes("前の段落")) && fig < order.findIndex((x) => x.includes("後ろの段落")), order.join(" | "));
    assert.doesNotMatch(await editor.locator("#body").innerText(), /［画像1/, "目印は消える");
    // md の "…"(title)は、画像のキャプションに入る(alt の「図1」は入れない)
    assert.equal((await editor.locator("#body figure.image figcaption").textContent())?.trim(), "図1 のキャプション");
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /本文の画像 ✓\(1 枚\)/);
    assert.deepEqual(errors, []);
  });

  it("記事の ZIP をドロップすると、中の md を読み、本文の画像と front matter の thumbnail を振り分ける", async () => {
    const md = "---\ntitle: ZIP のテスト\nthumbnail: ./thumbnail.png\n---\n\n## 見出し\n\n![図1](img/fig1.png)\n";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const zip = makeZip([
      { name: "post/article.md", data: md },
      { name: "post/README.md", data: "# 説明" },
      { name: "post/img/fig1.png", data: png, store: true },
      { name: "post/thumbnail.png", data: png },
      { name: "post/unused.png", data: png },
    ]);
    const { editor, errors } = await draftFromPopup(async (popup) => {
      await popup.evaluate(async (bytes) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], "post.zip", { type: "application/zip" }));
        document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, [...zip]);
      await popup.waitForFunction(() => /post\.zip から/.test(document.getElementById("status-drop")?.textContent ?? ""), null, { timeout: 5_000 });
      const status = (await popup.locator("#status-drop").textContent()) ?? "";
      assert.match(status, /md ファイル: post\/article\.md/);
      assert.match(status, /見出し画像: thumbnail\.png/);
      assert.match(status, /本文の画像: 1 枚/);
      assert.equal(await popup.locator("#title").inputValue(), "ZIP のテスト");
      // 模擬のエディタには見出し画像のボタンが無いので、見出し画像は外しておく(振り分けは上で確かめた)
      await popup.evaluate(() => {
        (document.getElementById("thumbnail") as HTMLInputElement).files = new DataTransfer().files;
      });
    }, md);
    await editor.locator("#body figure.image img[src='https://assets.example.com/fig1.png']").waitFor({ timeout: 10_000 });
      assert.deepEqual(errors, []);
    });

  /** 置き終わるのを待って、ポップアップを開き直す。本文の画像も戻り、入れ直しの案内が出ないことを確かめる(#453) */
  async function reopenWithBodyImage(popup: Page) {
    for (let i = 0; ; i++) {
      const files = await popup.evaluate(async () => ((await chrome.storage.session.get("lastSource")).lastSource as { files: unknown[] } | undefined)?.files.length);
      if (files === 1) break;
      assert.ok(i < 50, `画像が置かれません: ${files}`);
      await popup.waitForTimeout(100);
    }
    await popup.reload();
    await popup.locator("#last-source").waitFor({ state: "visible" });
    assert.match((await popup.locator("#picked").textContent()) ?? "", /本文の画像: 1 枚/);
    assert.equal(await popup.locator("#last-source-missing").isVisible(), false);
    assert.equal(await popup.locator("#article-check").isVisible(), false, "足りない画像の知らせは出ない");
  }

  it("本文と youtube_thumbnail で兼ねる画像は、開き直してから note の下書きを作っても本文に入る(#453)", async () => {
    const md = "---\ntitle: 兼ねる画像のテスト\nyoutube_thumbnail: ./shared.png\n---\n\n## 見出し\n\n![図](shared.png)\n";
    const { editor, errors } = await draftFromPopup(async (popup) => {
      await dropFiles(popup, md, ["shared.png"]);
      await reopenWithBodyImage(popup);
    }, md);
    await editor.locator("#body figure.image img[src='https://assets.example.com/shared.png']").waitFor({ timeout: 10_000 });
    assert.doesNotMatch(await editor.locator("#body").innerText(), /［画像1/, "目印は消える");
    assert.deepEqual(errors, []);
  });

  it("本文と見出し画像で兼ねる画像も、開き直してから note の下書きを作ると本文に入る(#453)", async () => {
    const md = "---\ntitle: 見出し画像と兼ねるテスト\nthumbnail: ./img/shared.png\n---\n\n## 見出し\n\n![図](img/shared.png)\n";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const zip = makeZip([{ name: "post/article.md", data: md }, { name: "post/img/shared.png", data: png }]);
    const { editor, errors } = await draftFromPopup(async (popup) => {
      await popup.evaluate((bytes) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], "post.zip", { type: "application/zip" }));
        document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, [...zip]);
      await reopenWithBodyImage(popup);
      assert.match((await popup.locator("#picked").textContent()) ?? "", /見出し画像: shared\.png/);
      // 模擬のエディタには見出し画像のボタンが無いので、見出し画像は外しておく
      await popup.evaluate(() => {
        (document.getElementById("thumbnail") as HTMLInputElement).files = new DataTransfer().files;
      });
    }, md);
    await editor.locator("#body figure.image img[src='https://assets.example.com/shared.png']").waitFor({ timeout: 10_000 });
    assert.deepEqual(errors, []);
  });

  it("同じ画像を 2 回使っても、それぞれのキャプションに入る", async () => {
    const md = "---\ntitle: キャプションのテスト\n---\n\n## 見出し\n\n![a](fig1.png \"1 つ目\")\n\n間の段落\n\n![b](fig1.png \"2 つ目\")\n";
    const { editor, errors } = await draftFromPopup(async (popup) => {
      await dropFiles(popup, md, ["fig1.png"]);
    }, md);
    await editor.locator("#body figure.image").nth(1).waitFor({ timeout: 10_000 });
    const caps = await editor.locator("#body figure.image figcaption").allTextContents();
    assert.deepEqual(caps.map((c) => c.trim()), ["1 つ目", "2 つ目"]);
    assert.deepEqual(errors, []);
  });

  it("アップロードに 30 秒より長くかかって遅れて入った画像も、最後に確かめて目印を消し、キャプションを入れる", async () => {
    const md = "---\ntitle: 遅い画像のテスト\n---\n\n## 見出し\n\n![動き](late-demo.png \"遅れて入る画像\")\n";
    const { editor, errors } = await draftFromPopup(
      async (popup) => {
        await dropFiles(popup, md, ["late-demo.png"]);
      },
      md,
      "下書きを入れました",
      70_000,
      async (editor) => {
        // 待っているあいだは、何をしているかと経過した秒数を出し、回る印で動いていることを見せる
        const shadow = () => editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.getElementById("sum")?.textContent ?? "");
        const seconds = async () => Number(/枚目\)… (\d+) 秒/.exec(await shadow())?.[1] ?? -1);
        await editor.waitForFunction(
          () => /1\/1 枚目\)… \d+ 秒/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.getElementById("sum")?.textContent ?? ""),
          null,
          { timeout: 20_000 },
        );
        const banner = editor.locator("#lastclick-pigeon-banner");
        assert.equal(await banner.locator(".spin").count(), 2, "回る印が出ていません");
        assert.match((await banner.locator(".title").textContent()) ?? "", /Last One Click for note$/, "バナーの見出しに入れる先が出ていません");
        // 進めているあいだは、操作を控えてもらうお願いを出す
        assert.match((await banner.locator("#wait").textContent()) ?? "", /^処理中です。編集画面は操作せずにお待ちください。\nダイアログが出たら「OK」を押してください。$/);
        // たたんでも、秒数が進むあいだ、たたんだままになっている(バナーを作り直さない)
        await banner.getByRole("button", { name: "知らせをたたむ" }).click();
        const first = await seconds();
        await editor.waitForTimeout(2_500);
        assert.ok((await seconds()) > first, "秒数が進んでいません");
        assert.equal(await banner.locator("#pill").isVisible(), true, "たたんだバナーが開いてしまいました");
        await banner.locator("#pill").click();
        await editor.waitForFunction(
          () => /画像の挿入を待っています\(1 枚\)/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.getElementById("sum")?.textContent ?? ""),
          null,
          { timeout: 40_000 },
        );
      },
    );
    await editor.locator("#body figure.image img[src='https://assets.example.com/late-demo.png']").waitFor({ timeout: 5_000 });
    assert.equal(await editor.locator("#lastclick-pigeon-banner .spin").count(), 0, "終わったあとも回る印が出ています");
    assert.equal(await editor.locator("#lastclick-pigeon-banner #wait").count(), 0, "人が確かめる番になっても、操作を控えるお願いが出ています");
    assert.doesNotMatch(await editor.locator("#body").innerText(), /［画像1・/, "遅れて入った画像の目印が残っています");
    assert.deepEqual((await editor.locator("#body figure.image figcaption").allTextContents()).map((c) => c.trim()), ["遅れて入る画像"]);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /本文の画像 ✓\(1 枚\)/);
    assert.deepEqual(errors, []);
  });

  it("ダイアログなどでページが止まっていた時間は、画像のアップロードの待ち時間に数えない", async () => {
    const md = "---\ntitle: 止まるテスト\n---\n\n## 見出し\n\n![止まる](stall-demo.png \"止まったあとに入る画像\")\n";
    let sawImage = false;
    let sawLate = false;
    const { editor, errors } = await draftFromPopup(
      async (popup) => {
        await dropFiles(popup, md, ["stall-demo.png"]);
      },
      md,
      "下書きを入れました",
      70_000,
      async (editor) => {
        const sum = () => editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.getElementById("sum")?.textContent ?? "");
        const until = Date.now() + 60_000;
        while (Date.now() < until) {
          const t = await sum().catch(() => "");
          if (/本文の画像を挿入中/.test(t)) sawImage = true;
          if (/画像の挿入を待っています/.test(t)) sawLate = true;
          // 本文の画像の手順を終えたら、見るのをやめる
          if (sawImage && !t.includes("本文の画像")) break;
          await editor.waitForTimeout(500);
        }
      },
    );
    assert.ok(sawImage, "本文の画像を入れているあいだの知らせが出ていません");
    assert.ok(!sawLate, "止まっていた時間を数えてしまい、待ちきれずに最後の確かめに回りました");
    await editor.locator("#body figure.image img[src='https://assets.example.com/stall-demo.png']").waitFor({ timeout: 5_000 });
    assert.doesNotMatch(await editor.locator("#body").innerText(), /［画像1・/);
    assert.deepEqual((await editor.locator("#body figure.image figcaption").allTextContents()).map((c) => c.trim()), ["止まったあとに入る画像"]);
    assert.deepEqual(errors, []);
  });

  it("先の画像が入らず、後の画像だけが遅れて入ったときは、後の画像の分として扱い、先の画像の目印は残す", async () => {
    const md = "---\ntitle: 取り違えのテスト\n---\n\n## 見出し\n\n![先](fail-a.png \"先の画像\")\n\n本文\n\n![後](late-b.png \"後の画像\")\n";
    const { editor, errors } = await draftFromPopup(
      async (popup) => {
        await dropFiles(popup, md, ["fail-a.png", "late-b.png"]);
      },
      md,
      "一部は入れられませんでした",
      100_000,
    );
    await editor.locator("#body figure.image img[src='https://assets.example.com/late-b.png']").waitFor({ timeout: 5_000 });
    const text = await editor.locator("#body").innerText();
    assert.match(text, /［画像1・[0-9a-z]{4}: fail-a\.png］/, "入らなかった先の画像の目印が消えています");
    assert.doesNotMatch(text, /［画像2・/, "遅れて入った後の画像の目印が残っています");
    assert.deepEqual((await editor.locator("#body figure.image figcaption").allTextContents()).map((c) => c.trim()), ["後の画像"]);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /1 枚は入れました。入れられなかった画像があります\(fail-a\.png\)/);
    assert.deepEqual(errors, []);
  });

  it("本文の画像が見つからないときは、目印を残してバナーで知らせる", async () => {
    const md = "---\ntitle: 画像が無いテスト\n---\n\n## 見出し\n\n![図](missing.png)\n";
    const { editor, errors } = await draftFromPopup(async () => {}, md, "一部は入れられませんでした");
    assert.match(await editor.locator("#body").innerText(), /［画像1・[0-9a-z]{4}: missing\.png］/);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /見つからなかった画像があります\(missing\.png\)/);
    assert.doesNotMatch(banner, /0 枚は入れました/, "1 枚も入らなかったときは枚数を出さない");
    // 止まった知らせの「不具合を報告」。URL に入るのは版とサービスの名前だけ(ファイル名は入らない)
    const href = await editor.locator("#lastclick-pigeon-banner #report").getAttribute("href");
    const version = await worker.evaluate(() => (globalThis as unknown as { chrome: { runtime: { getManifest: () => { version: string } } } }).chrome.runtime.getManifest().version);
    assert.equal(href, `https://github.com/shibuhachi-works/last-one-click/issues/new?template=bug_report.yml&version=v${version}&service=note`);
    assert.deepEqual(errors, []);
  });

  it("GitHub から読み込んだ記事は、読み込んだ内容を少し直しても、本文の画像を同じフォルダから取る", async () => {
    const md = "---\ntitle: GitHub の画像のテスト\n---\n\n## 見出し\n\n![図](fig1.png)\n";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    // この記事のフォルダだけ返す(ほかの raw は、これまでどおり止める)。後から足した route が先に効く
    const handler = (route: Route) => {
      const url = route.request().url();
      if (url.endsWith("/posts/img-test/article.md")) return route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: md });
      if (url.endsWith("/posts/img-test/fig1.png")) return route.fulfill({ status: 200, contentType: "image/png", body: png });
      return route.fallback();
    };
    await context.route(/^https:\/\/raw\.githubusercontent\.com\/o\/r\/main\/posts\/img-test\//, handler);
    try {
      const { editor, errors } = await draftFromPopup(async (popup) => {
        await safeClickLike(popup, "details:has(#advanced-toggle) > summary");
        await safeClickLike(popup, "#advanced-toggle");
        await popup.locator("#github-url").fill("https://github.com/o/r/tree/main/posts/img-test");
        await safeClickLike(popup, "#github-load");
        await popup.waitForFunction(() => (document.getElementById("title") as HTMLInputElement).value === "GitHub の画像のテスト", null, { timeout: 10_000 });
        // 読み込んだ内容を一文字直す(取得元は残る)
        await popup.locator("#markdown").focus();
        await popup.keyboard.press("End");
        await popup.keyboard.type("追記");
      }, md);
      await editor.locator("#body figure.image img[src='https://assets.example.com/fig1.png']").waitFor({ timeout: 10_000 });
      assert.doesNotMatch(await editor.locator("#body").innerText(), /［画像1/);
      assert.deepEqual(errors, []);
    } finally {
      await context.unroute(/^https:\/\/raw\.githubusercontent\.com\/o\/r\/main\/posts\/img-test\//, handler);
      // 上級者向けの表示は覚えられるので、ほかのテストに残さない
      const p = await context.newPage();
      await p.goto(`chrome-extension://${extensionId}/popup.html`);
      await p.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { remove: (k: string) => Promise<void> } } } }).chrome.storage.local.remove("advancedMode"));
      await p.close();
    }
  });

  it("PR の URL から、記事を選んで読み込む(画像はそのコミットの article.md と同じフォルダから取る。#172)", async () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const md = "---\ntitle: PR の記事のテスト\n---\n\n## 見出し\n\n![図](fig1.png)\n";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    // API は権限を足さずに読む(CORS)。本物と同じく Access-Control-Allow-Origin: * を付けて返す
    const cors = { "Access-Control-Allow-Origin": "*" };
    const api = /^https:\/\/api\.github\.com\//;
    const apiAsked: string[] = [];
    const apiHandler = (route: Route) => {
      const url = route.request().url();
      apiAsked.push(url);
      if (url === "https://api.github.com/repos/o/r/pulls/7") {
        return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ head: { sha, repo: { full_name: "fork/r" } } }) });
      }
      if (url.startsWith("https://api.github.com/repos/o/r/pulls/7/files?")) {
        const files = [
          { filename: "posts/one/article.md", status: "added" },
          { filename: "posts/two/fig1.png", status: "added" },
          { filename: "posts/two/article.md", status: "modified" },
          { filename: "posts/old/article.md", status: "removed" },
        ];
        return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(files) });
      }
      return route.fulfill({ status: 404, headers: cors, body: "{}" });
    };
    const raw = new RegExp(`^https://raw\\.githubusercontent\\.com/fork/r/${sha}/posts/two/`);
    const rawHandler = (route: Route) => {
      const url = route.request().url();
      if (url.endsWith("/article.md")) return route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: md });
      if (url.endsWith("/fig1.png")) return route.fulfill({ status: 200, contentType: "image/png", body: png });
      return route.fallback();
    };
    await context.route(api, apiHandler);
    await context.route(raw, rawHandler);
    try {
      const { editor, errors } = await draftFromPopup(async (popup) => {
        await safeClickLike(popup, "details:has(#advanced-toggle) > summary");
        await safeClickLike(popup, "#advanced-toggle");
        await popup.locator("#github-url").fill("https://github.com/o/r/pull/7/files");
        await safeClickLike(popup, "#github-load");
        await popup.locator("#github-pick").waitFor({ state: "visible", timeout: 10_000 });
        assert.match((await popup.locator("#status-github").textContent()) ?? "", /記事が 2 本/);
        // 消した記事は並べない
        assert.deepEqual(await popup.locator("#github-article option").allTextContents(), ["posts/one", "posts/two"]);
        await popup.locator("#github-article").selectOption({ label: "posts/two" });
        await safeClickLike(popup, "#github-pick-load");
        await popup.waitForFunction(() => /「posts\/two」を読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
        assert.equal(await popup.locator("#title").inputValue(), "PR の記事のテスト");
      }, "---\ntitle: 最初に入れた記事\n---\n\n本文\n");
      await editor.locator("#body figure.image img[src='https://assets.example.com/fig1.png']").waitFor({ timeout: 10_000 });
      assert.doesNotMatch(await editor.locator("#body").innerText(), /［画像1/);
      assert.deepEqual(errors, []);
      assert.equal(apiAsked.length, 2);
    } finally {
      await context.unroute(api, apiHandler);
      await context.unroute(raw, rawHandler);
      const p = await context.newPage();
      await p.goto(`chrome-extension://${extensionId}/popup.html`);
      await p.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { remove: (k: string) => Promise<void> } } } }).chrome.storage.local.remove("advancedMode"));
      await p.close();
    }
  });

  it("GitHub トークンを何本か登録し、読み込むときに選んだ 1 本だけを送る。選んだものはアカウント・組織ごとに覚える", async () => {
    // テストだけの見本(本物のトークンではない)
    const tokA = `github_pat_${"A".repeat(30)}`;
    const tokB = `ghp_${"b".repeat(36)}`;
    const md = "---\ntitle: トークンのテスト\n---\n\n本文\n";
    const asked: Array<{ url: string; auth: string | undefined }> = [];
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const re = /^https:\/\/raw\.githubusercontent\.com\/(org-a|org-b)\/r\/(main|0123456789abcdef0123456789abcdef01234567)\/posts\/tok[0-9]?\//;
    const cors = { "Access-Control-Allow-Origin": "*" };
    const api = /^https:\/\/api\.github\.com\/repos\/org-a\/r\/pulls\/[23]/;
    const apiHandler = (route: Route) => {
      const url = route.request().url();
      // pulls/3 は、ブランチがフォーク(org-b/r)にある PR
      if (url === "https://api.github.com/repos/org-a/r/pulls/3") {
        return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ head: { sha, repo: { full_name: "org-b/r" } } }) });
      }
      if (url.startsWith("https://api.github.com/repos/org-a/r/pulls/3/files")) {
        return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify([{ filename: "posts/tok3/article.md", status: "added" }]) });
      }
      if (url === "https://api.github.com/repos/org-a/r/pulls/2") {
        return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ head: { sha, repo: { full_name: "org-a/r" } } }) });
      }
      const files = [{ filename: "posts/tok1/article.md", status: "added" }, { filename: "posts/tok2/article.md", status: "added" }];
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(files) });
    };
    const handler = async (route: Route) => {
      const url = route.request().url();
      asked.push({ url, auth: (await route.request().allHeaders()).authorization });
      if (url.endsWith("/article.md")) return route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: md });
      return route.fallback();
    };
    await context.route(re, handler);
    await context.route(api, apiHandler);
    const popup = await context.newPage();
    // 前の段の「…を読み込みました」が残っていると、次の読み込みが終わる前に待ちが通ってしまうので、押す前に知らせの欄を空にする
    const clickGithub = async (selector: string) => {
      await popup.evaluate(() => {
        const el = document.getElementById("status-github");
        if (el) el.textContent = "";
      });
      await safeClickLike(popup, selector);
    };
    // URL を入れると、ポップアップは保存した内容を読んでから「使うトークン」の選択肢を作り直して選ぶ。
    // 選び直しの前後で選択の文字が同じこともあるので、文字ではなく、前の選択肢(印を付けておく)が無くなったことで終わりを見分ける
    const fillUrl = async (url: string) => {
      await popup.evaluate(() => {
        for (const o of document.querySelectorAll<HTMLElement>("#github-token-choice option")) o.dataset.stale = "1";
      });
      await popup.locator("#github-url").fill(url);
      await popup.waitForFunction(() => document.querySelector("#github-token-choice option") !== null && document.querySelector("#github-token-choice option[data-stale]") === null, null, { timeout: 5_000 });
    };
    type Local = { get: (k: string) => Promise<Record<string, unknown>>; set: (v: object) => Promise<void>; remove: (k: string[]) => Promise<void> };
    try {
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await safeClickLike(popup, "details:has(#advanced-toggle) > summary");
      await safeClickLike(popup, "#advanced-toggle");
      // 設定の欄で 2 本登録する。形の違うものは保存しない
      await popup.locator("#github-tokens .token-label").first().fill("仕事用");
      await popup.locator("#github-tokens .token-value").first().fill(tokA);
      await safeClickLike(popup, "#github-token-add");
      await popup.locator("#github-tokens .token-value").nth(1).fill("適当な文字");
      await safeClickLike(popup, "#save-settings");
      assert.match((await popup.locator("#status-settings").textContent()) ?? "", /「トークン 2」は GitHub のトークンの形ではありません/);
      assert.equal((await popup.evaluate(async () => (await (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local.get("githubTokens")).githubTokens)) ?? null, null);
      await popup.locator("#github-tokens .token-label").nth(1).fill("別プロジェクト用");
      await popup.locator("#github-tokens .token-value").nth(1).fill(tokB);
      await safeClickLike(popup, "#save-settings");
      // 保存は storage に書いてから知らせるので、前の「形ではありません」が消えるまで待つ(押してすぐ読むと前の知らせが残っていることがある)
      await popup.waitForFunction(() => /保存しました/.test(document.getElementById("status-settings")?.textContent ?? ""), null, { timeout: 5_000 }).catch(() => undefined);
      assert.match((await popup.locator("#status-settings").textContent()) ?? "", /保存しました/);
      assert.deepEqual(await popup.locator("#github-token-choice option").allTextContents(), ["なし(公開のリポジトリ)", "仕事用", "別プロジェクト用"]);

      // 選んだことが無いアカウント・組織では、2 本あると「なし」で、トークンを送らない
      await fillUrl("https://github.com/org-a/r/tree/main/posts/tok");
      assert.equal(await popup.locator("#github-token-choice option:checked").textContent(), "なし(公開のリポジトリ)");
      await clickGithub("#github-load");
      await popup.waitForFunction(() => (document.getElementById("title") as HTMLInputElement).value === "トークンのテスト", null, { timeout: 10_000 });
      assert.deepEqual(asked.map((a) => a.auth), [undefined]);

      // 選ぶと、その 1 本だけを送る
      asked.length = 0;
      await popup.locator("#github-token-choice").selectOption({ label: "別プロジェクト用" });
      await clickGithub("#github-load");
      await popup.waitForFunction(() => /読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
      assert.deepEqual(asked.map((a) => a.auth), [`Bearer ${tokB}`]);

      // PR の記事を選ぶ一覧を出したあとに選び直しても、「この記事を読み込む」は今の選択で読む
      asked.length = 0;
      await fillUrl("https://github.com/org-a/r/pull/2");
      await clickGithub("#github-load");
      await popup.locator("#github-pick").waitFor({ state: "visible", timeout: 10_000 });
      await popup.locator("#github-token-choice").selectOption({ label: "仕事用" });
      await popup.locator("#github-article").selectOption({ label: "posts/tok2" });
      await clickGithub("#github-pick-load");
      await popup.waitForFunction(() => /「posts\/tok2」を読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
      assert.deepEqual(asked.map((a) => a.auth), [`Bearer ${tokA}`]);

      // 別のアカウント・組織の URL では、選び直しになる(覚えた選択を、ほかに使わない)
      await fillUrl("https://github.com/org-b/r/tree/main/posts/tok");
      assert.equal(await popup.locator("#github-token-choice option:checked").textContent(), "なし(公開のリポジトリ)");
      // 同じアカウント・組織の URL に戻すと、覚えた選択が最初から選ばれている
      await fillUrl("https://github.com/org-a/r/pull/1");
      assert.equal(await popup.locator("#github-token-choice option:checked").textContent(), "仕事用");
      assert.deepEqual(await popup.evaluate(async () => (await (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local.get("githubTokenChoices")).githubTokenChoices), { "org-a": (await popup.evaluate(async () => ((await (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local.get("githubTokens")).githubTokens as Array<{ id: string; label: string }>).find((t) => t.label === "仕事用")?.id)) });

      // フォークの PR を読んでも、フォーク側のアカウント・組織で覚えた選択は書き換えない(その PR の記事にだけ使う)
      await fillUrl("https://github.com/org-b/r/tree/main/posts/tok");
      await popup.locator("#github-token-choice").selectOption({ label: "別プロジェクト用" });
      await clickGithub("#github-load");
      await popup.waitForFunction(() => /読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
      asked.length = 0;
      await fillUrl("https://github.com/org-a/r/pull/3");
      await popup.locator("#github-token-choice").selectOption({ label: "なし(公開のリポジトリ)" });
      await clickGithub("#github-load");
      await popup.waitForFunction(() => /「posts\/tok3」を読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
      assert.deepEqual(asked.map((a) => [a.url, a.auth]), [[`https://raw.githubusercontent.com/org-b/r/${sha}/posts/tok3/article.md`, undefined]]);
      await fillUrl("https://github.com/org-b/r/tree/main/posts/tok");
      assert.equal(await popup.locator("#github-token-choice option:checked").textContent(), "別プロジェクト用");
      asked.length = 0;
      await clickGithub("#github-load");
      await popup.waitForFunction(() => /読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
      assert.deepEqual(asked.map((a) => a.auth), [`Bearer ${tokB}`]);
      // PR で読んだ commit の記事の URL を直接読むときは、PR のときの選択を持ち越さず、今の選択で読む
      asked.length = 0;
      await fillUrl(`https://github.com/org-b/r/blob/${sha}/posts/tok3/article.md`);
      assert.equal(await popup.locator("#github-token-choice option:checked").textContent(), "別プロジェクト用");
      await clickGithub("#github-load");
      await popup.waitForFunction(() => /読み込みました/.test(document.getElementById("status-github")?.textContent ?? ""), null, { timeout: 10_000 });
      assert.deepEqual(asked.map((a) => [a.url, a.auth]), [[`https://raw.githubusercontent.com/org-b/r/${sha}/posts/tok3/article.md`, `Bearer ${tokB}`]]);
    } finally {
      await context.unroute(re, handler);
      await context.unroute(api, apiHandler);
      await popup.evaluate(async () => (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local.remove(["advancedMode", "githubTokens", "githubTokenChoices", "githubTokenPins", "githubToken"]));
      await popup.close();
    }
  });

  it("URL だけの行が上限(20 件)を超えたら、超えた件数をバナーで知らせる", async () => {
    const many = Array.from({ length: 21 }, (_, i) => `https://example.com/many-${i + 1}`).join("\n\n");
    const { editor, errors } = await draftFromPopup(
      async () => {},
      `---\ntitle: 上限のテスト\n---\n\n## 見出し\n\n${many}\n`,
      "一部は入れられませんでした",
    );
    assert.equal(await editor.locator("#body figure.embed").count(), 20);
    const banner = await editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? "");
    assert.match(banner, /上限の 20 件を超えた 1 件は埋め込みにしていません/);
    assert.deepEqual(errors, []);
  });
  it("「記事の最後に…リンクと #LastOneClick を入れる」は外に出ていて既定はチェックあり。本文の最後にリンク、ハッシュタグに LastOneClick が入る。外すと入らず、チェックを覚える", async () => {
    let first: Page | undefined;
    const { editor, errors } = await draftFromPopup(async (popup) => {
      first = popup;
      // 作成を押したときに保存される記事(ハッシュタグ)を、あとで読めるように控えておく
      await popup.evaluate(() => {
        type Change = Record<string, { newValue?: { hashtags?: string[] } }>;
        const c = (globalThis as unknown as { chrome: { storage: { onChanged: { addListener: (f: (ch: Change) => void) => void } } } }).chrome;
        c.storage.onChanged.addListener((ch) => {
          const tags = ch.pendingArticle?.newValue?.hashtags;
          if (tags) (globalThis as unknown as { __tags: string[] }).__tags = tags;
        });
      });
      const credit = popup.locator("#credit-link");
      assert.equal(await credit.isChecked(), true, "既定はチェックあり");
      // 「記事の設定」の中ではなく、たたまれていない所にあり、文言にリンクとハッシュタグの両方が書いてある
      assert.equal(await popup.locator("#article-options #credit-link").count(), 0);
      assert.ok(await credit.isVisible());
      assert.match((await popup.locator("label:has(#credit-link)").textContent()) ?? "", /記事の最後に「Last One Click で下書きしました」と #LastOneClick を入れる/);
      // 「記事の設定」の見出しの横には、リンクは出ない
      assert.equal(await popup.locator("#article-options-on").textContent(), "(目次・表を箇条書き)");
    });
    const body = await editor.locator("#body").innerHTML();
    assert.match(body, /<hr>\s*<p>この記事は、<a href="https:\/\/chromewebstore\.google\.com\/detail\/last-one-click\/jomapffkhcdpnodaffobmpfofnnaihnd">Last One Click<\/a> で下書きしました。<\/p>\s*$/);
    // 公開設定で入れるハッシュタグに LastOneClick が足されている(md のハッシュタグはテスト)
    const tags = await first!.evaluate(() => (globalThis as unknown as { __tags?: string[] }).__tags);
    assert.deepEqual(tags, ["テスト", "LastOneClick"]);
    assert.deepEqual(errors, []);

    // チェックを外すと、リンクもハッシュタグも入らない。外したことを覚える
    const second = await draftFromPopup(async (popup) => {
      await safeClickLike(popup, "#credit-link");
      assert.equal(await popup.locator("#credit-link").isChecked(), false);
    });
    assert.doesNotMatch(await second.editor.locator("#body").innerHTML(), /下書きしました/);
    const popup = await context.newPage();
    await forgetLastSource(worker);
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForFunction(() => !(document.getElementById("credit-link") as HTMLInputElement).checked, null, { timeout: 5_000 });
    // 後のテストに残さないよう、チェックを戻しておく
    await safeClickLike(popup, "#credit-link");
    await popup.close();
    assert.deepEqual(second.errors, []);
  });

  // ログイン中のアカウント(#106)。本物の note には出ていかない。応答は見本の JSON(実機の形は人が確かめる)
  const CURRENT_USER = "https://note.com/api/v2/current_user";
  // requests は「GET <URL>」。service worker(拡張)からの問い合わせは、後ろに「(service worker)」を付ける(#127)
  async function withCurrentUser<T>(fulfill: Parameters<Route["fulfill"]>[0], fn: (requests: string[]) => Promise<T>): Promise<T> {
    const requests: string[] = [];
    const handler = (route: Route) => {
      const fromWorker = route.request().serviceWorker() ? " (service worker)" : "";
      requests.push(`${route.request().method()} ${route.request().url()}${fromWorker}`);
      return route.fulfill(fulfill);
    };
    await context.route(CURRENT_USER, handler);
    try {
      return await fn(requests);
    } finally {
      await context.unroute(CURRENT_USER, handler);
    }
  }
  const accountIn = (page: Page, from: "banner" | "popup") =>
    page.evaluate((where) => {
      const root = where === "banner" ? document.getElementById("lastclick-pigeon-banner")?.shadowRoot : document;
      const el = root?.getElementById("account");
      if (!el || (el as HTMLElement).hidden) return null;
      return { text: el.textContent?.replace(/\s+/g, "") ?? "", icon: el.querySelector("img")?.getAttribute("src") ?? null };
    }, from);

  it("ログイン中のアカウントの名前とアイコンを、編集画面のバナーとポップアップに出す。保存はしない(#106)", async () => {
    const sample = { data: { id: 1234, nickname: "見本の書き手", urlname: "sample_writer", profile_image_path: "https://note.com/e2e-icon.png" } };
    await withCurrentUser({ status: 200, contentType: "application/json", body: JSON.stringify(sample) }, async (requests) => {
      const { editor, errors } = await draftFromPopup();
      assert.deepEqual(await accountIn(editor, "banner"), { text: "作成に使ったnoteのアカウント:見本の書き手(@sample_writer)", icon: "https://note.com/e2e-icon.png" });
      // ポップアップを開くと、開いている note のタブから読んで「note の下書きを作成」の上に出す
      const popup = await context.newPage();
      await forgetLastSource(worker);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.locator("#account").waitFor({ state: "visible", timeout: 10_000 });
      assert.deepEqual(await accountIn(popup, "popup"), { text: "note.com:見本の書き手(@sample_writer)", icon: "https://note.com/e2e-icon.png" });
      // 名前・ID・アイコンの URL は chrome.storage に残さない
      const stored = await popup.evaluate(async () => {
        const c = (globalThis as unknown as { chrome: { storage: Record<"local" | "session", { get: (k: null) => Promise<unknown> }> } }).chrome;
        return JSON.stringify([await c.storage.local.get(null), await c.storage.session.get(null)]);
      });
      for (const s of ["見本の書き手", "sample_writer", "e2e-icon"]) assert.ok(!stored.includes(s), `${s} が chrome.storage に残っています`);
      await popup.close();
      // 問い合わせは GET だけ(下書きを入れ終えたとき・ポップアップを開いたとき。前のテストで開いた note のタブにも聞くことがある)。
      // note のタブがあるので、拡張(service worker)からは問い合わせない(#127)
      assert.ok(requests.length >= 2, requests.join("\n"));
      for (const r of requests) assert.equal(r, `GET ${CURRENT_USER}`);
      assert.deepEqual(errors, []);
      await editor.close();
    });
  });

  // note のタブが 1 つも無いときに、ポップアップを開く(#127)
  async function openPopupWithoutNoteTabs(): Promise<Page> {
    for (const p of context.pages()) if (/^https:\/\/(editor\.)?note\.com\//.test(p.url())) await p.close();
    const popup = await context.newPage();
    await forgetLastSource(worker);
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    return popup;
  }

  it("診断の「DOM 情報を取得」を押したときの知らせは、診断のボタンのすぐ下に出る。ほかの場所の知らせは消える(#141)", async () => {
    /** 知らせが出ている欄(出ていなければ空)。同時に出るのは 1 か所だけ */
    const shown = (popup: Page) =>
      popup.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>("p.status"))
          .filter((el) => !el.hidden)
          .map((el) => ({ id: el.id, role: el.getAttribute("role"), text: el.textContent ?? "" })),
      );
    // note のタブが無いときは、エラーを診断のボタンのすぐ下に出す(role="alert")
    const popup = await openPopupWithoutNoteTabs();
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(ARTICLE) });
    await popup.locator("#status-drop").waitFor({ state: "visible" });
    await popup.evaluate(() => {
      for (const d of document.querySelectorAll("details")) d.open = true;
    });
    await safeClickLike(popup, "#diagnose");
    await popup.locator("#status-diagnose").waitFor({ state: "visible", timeout: 5_000 });
    const [err, ...rest] = await shown(popup);
    assert.deepEqual(rest, [], "知らせは 1 か所だけ");
    assert.equal(err.id, "status-diagnose");
    assert.equal(err.role, "alert");
    assert.match(err.text, /note のエディタを開いてから押してください/);
    // 診断のボタンの並び(.row)のすぐ下にある
    assert.equal(await popup.locator("#status-diagnose").evaluate((el) => el.previousElementSibling?.querySelector("#diagnose") !== null), true);

    // note のタブがあれば、取得できたことを同じ場所に出す(role="status")
    const editor = await context.newPage();
    await editor.goto("https://editor.note.com/notes/e2e-diagnose/edit/");
    await editor.waitForTimeout(1_000);
    await safeClickLike(popup, "#diagnose");
    await popup.waitForFunction(() => /コピーしました|取得しました/.test(document.getElementById("status-diagnose")?.textContent ?? ""), null, { timeout: 10_000 });
    const [ok, ...rest2] = await shown(popup);
    assert.deepEqual(rest2, []);
    assert.equal(ok.id, "status-diagnose");
    assert.equal(ok.role, "status");
    assert.equal(await popup.locator("#status").isVisible(), false, "「note の下書きを作成」の下には出さない");
    assert.deepEqual(errors, []);
    await editor.close();
    await popup.close();
  });

  it("診断は、今のタブが SNS の投稿画面なら、そのタブに診断のファイルを入れてレポートを出す。ウィンドウの画面では開き方を知らせる(#450)", async () => {
    const open = async (query: string) => {
      const popup = await context.newPage();
      await popup.addInitScript(() => {
        type Tab = { id?: number; url?: string };
        type Inject = { target: { tabId: number }; files?: string[]; args?: unknown[] };
        const g = globalThis as unknown as {
          chrome: { tabs: { query: (q: Record<string, unknown>) => Promise<Tab[]> }; scripting: { executeScript: (i: Inject) => Promise<unknown[]> } };
          __calls: Inject[];
          __refuse: boolean;
        };
        const query = g.chrome.tabs.query.bind(g.chrome.tabs);
        g.chrome.tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987656, url: "https://x.com/compose/post" }] : query(q));
        g.__calls = [];
        g.__refuse = false;
        // 本物のタブには入れない。診断の関数(サービスの id と版を渡す)にだけ、レポートを返す
        g.chrome.scripting.executeScript = async (i) => {
          if (g.__refuse) throw new Error("Cannot access contents of the page");
          if (i.files || typeof i.args?.[0] === "string") g.__calls.push({ target: i.target, files: i.files, args: i.args });
          return [{ result: i.args?.[0] === "x" ? "# 見本のレポート" : null }];
        };
      });
      await forgetLastSource(worker);
      await popup.goto(`chrome-extension://${extensionId}/popup.html${query}`);
      await popup.evaluate(() => {
        for (const d of document.querySelectorAll("details")) d.open = true;
      });
      return popup;
    };
    const status = (popup: Page) => popup.locator("#status-diagnose").textContent();
    const popup = await open("");
    await safeClickLike(popup, "#diagnose");
    await popup.waitForFunction(() => /コピーしました|取得しました/.test(document.getElementById("status-diagnose")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.equal(await popup.locator("#diagnose-out").inputValue(), "# 見本のレポート");
    const version = await popup.evaluate(() => (globalThis as unknown as { chrome: { runtime: { getManifest: () => { version: string } } } }).chrome.runtime.getManifest().version);
    assert.deepEqual(await popup.evaluate(() => (globalThis as unknown as { __calls: unknown[] }).__calls), [
      { target: { tabId: 987656 }, files: ["sns-diagnose.js"], args: undefined },
      { target: { tabId: 987656 }, files: undefined, args: ["x", version] },
    ]);
    assert.ok(existsSync(path.join(DIST, "sns-diagnose.js")), "ビルドに診断のファイルが入っている");
    // タブに入れられないとき
    await popup.evaluate(() => ((globalThis as unknown as { __refuse: boolean }).__refuse = true));
    await safeClickLike(popup, "#diagnose");
    await popup.waitForFunction(() => /調べられませんでした/.test(document.getElementById("status-diagnose")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.match((await status(popup)) ?? "", /X の画面を調べられませんでした/);
    await popup.close();

    // 「ウィンドウで開く」の画面: 今のタブを読めないので、読みに行かずに知らせる
    const win = await open("?window=1");
    await safeClickLike(win, '#dest-picker button[data-dest="x"]');
    await safeClickLike(win, "#diagnose");
    await win.waitForFunction(() => /ツールバー/.test(document.getElementById("status-diagnose")?.textContent ?? ""), null, { timeout: 5_000 });
    assert.deepEqual(await win.evaluate(() => (globalThis as unknown as { __calls: unknown[] }).__calls), []);
    await win.close();
  });

  it("note のタブが無くても、ポップアップを開くと拡張から 1 回だけ問い合わせて出す。保存はしない(#127)", async () => {
    const sample = { data: { id: 1234, nickname: "タブ無しの書き手", urlname: "no_tab_writer", profile_image_path: "https://note.com/e2e-icon2.png" } };
    await withCurrentUser({ status: 200, contentType: "application/json", body: JSON.stringify(sample) }, async (requests) => {
      const popup = await openPopupWithoutNoteTabs();
      await popup.locator("#account").waitFor({ state: "visible", timeout: 10_000 });
      assert.deepEqual(await accountIn(popup, "popup"), { text: "note.com:タブ無しの書き手(@no_tab_writer)", icon: "https://note.com/e2e-icon2.png" });
      const stored = await popup.evaluate(async () => {
        const c = (globalThis as unknown as { chrome: { storage: Record<"local" | "session", { get: (k: null) => Promise<unknown> }> } }).chrome;
        return JSON.stringify([await c.storage.local.get(null), await c.storage.session.get(null)]);
      });
      for (const s of ["タブ無しの書き手", "no_tab_writer", "e2e-icon2"]) assert.ok(!stored.includes(s), `${s} が chrome.storage に残っています`);
      // 開いたままでも、定期的には問い合わせない
      await popup.waitForTimeout(1_500);
      assert.deepEqual(requests, [`GET ${CURRENT_USER} (service worker)`]);
      await popup.close();
    });
  });

  it("note のタブが無く、ログイン中のアカウントが読めない(401)ときは、ポップアップに何も出さない(#127)", async () => {
    await withCurrentUser({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { message: "login required" } }) }, async (requests) => {
      const popup = await openPopupWithoutNoteTabs();
      await popup.waitForTimeout(1_500);
      assert.equal(await accountIn(popup, "popup"), null);
      assert.deepEqual(requests, [`GET ${CURRENT_USER} (service worker)`]);
      await popup.close();
    });
  });

  it("ログイン中のアカウントが読めない(401)ときは何も出さず、下書きの作成は最後まで進む(#106)", async () => {
    await withCurrentUser({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { message: "login required" } }) }, async () => {
      const { editor, errors } = await draftFromPopup();
      assert.equal(await editor.locator("#title").inputValue(), "起動テストの記事");
      assert.equal(await accountIn(editor, "banner"), null);
      const popup = await context.newPage();
      await forgetLastSource(worker);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.waitForTimeout(1_000);
      assert.equal(await accountIn(popup, "popup"), null);
      await popup.close();
      assert.deepEqual(errors, []);
      await editor.close();
    });
  });

  // 記事の note_account と、ログイン中のアカウントを比べる(#102)
  const SAMPLE_USER = { data: { id: 1234, nickname: "見本の書き手", urlname: "sample_writer", profile_image_path: "https://note.com/e2e-icon.png" } };
  const withAccount = (account: string) => ARTICLE.replace("hashtags: [テスト]\n", `hashtags: [テスト]\nnote_account: ${account}\n`);
  const bannerText = (editor: Page) =>
    editor.evaluate(() => document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.getElementById("sum")?.textContent ?? "");

  it("記事の note_account がログイン中のアカウントと同じなら、今までどおり最後まで進む(大文字と小文字は区別しない)(#102)", async () => {
    await withCurrentUser({ status: 200, contentType: "application/json", body: JSON.stringify(SAMPLE_USER) }, async () => {
      const { editor, errors } = await draftFromPopup(async () => {}, withAccount("Sample_Writer"));
      assert.equal(await editor.locator("#title").inputValue(), "起動テストの記事");
      assert.match(await editor.locator("#body").innerHTML(), /<h2[^>]*>見出しです<\/h2>/);
      assert.doesNotMatch(await bannerText(editor), /アカウント/);
      assert.deepEqual(await accountIn(editor, "banner"), { text: "作成に使ったnoteのアカウント:見本の書き手(@sample_writer)", icon: "https://note.com/e2e-icon.png" });
      assert.deepEqual(errors, []);
      await editor.close();
    });
  });

  it("記事の note_account がログイン中のアカウントと違えば、タイトルも本文も入れずに、バナーで違うと知らせる。ポップアップにも注意を出す(#102)", async () => {
    await withCurrentUser({ status: 200, contentType: "application/json", body: JSON.stringify(SAMPLE_USER) }, async () => {
      const md = withAccount("other_writer");
      const { editor, errors } = await draftFromPopup(async () => {}, md, "記事の設定(other_writer)と違います");
      assert.equal(
        (await bannerText(editor)).split("\n")[0],
        "⚠️ ログイン中のアカウント(sample_writer)が、記事の設定(other_writer)と違います。",
      );
      assert.equal(await editor.locator("#lastclick-pigeon-banner #report").count(), 0, "利用者が直せば済む知らせに「不具合を報告」が出ています");
      // 工程は始めていない(少し待っても、タイトルも本文も入らない)
      await editor.waitForTimeout(1_000);
      assert.equal(await editor.locator("#title").inputValue(), "");
      assert.equal(await editor.locator("#body").textContent(), "");
      assert.deepEqual(errors, []);

      // ポップアップで同じ記事を読むと、「note の下書きを作成」の近くに注意が出る(ボタンは押せるまま)
      const popup = await context.newPage();
      await forgetLastSource(worker);
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.locator("#account").waitFor({ state: "visible", timeout: 10_000 });
      await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      const target = popup.locator("#account-target");
      await target.waitFor({ state: "visible" });
      assert.equal(await target.textContent(), "⚠️ ログイン中のアカウント(sample_writer)が、記事の設定(other_writer)と違います。");
      assert.equal(await target.evaluate((el) => el.classList.contains("mismatch")), true);
      assert.equal(await popup.locator("#submit").isDisabled(), false);
      // 同じアカウントの記事を読み直すと、「記事の指定」だけに戻る
      await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(withAccount("sample_writer")) });
      await popup.waitForFunction(() => document.getElementById("account-target")?.textContent === "記事の設定: sample_writer", null, { timeout: 5_000 });
      assert.equal(await target.evaluate((el) => el.classList.contains("mismatch")), false);
      // note_account の無い記事では出さない
      await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(ARTICLE) });
      await target.waitFor({ state: "hidden" });
      await popup.close();
      await editor.close();
    });
  });

  it("「ウィンドウで開く」で引き継いだ記事でも、note_account の「記事の指定」・違うときの注意を出す(#102)", async () => {
    await withCurrentUser({ status: 200, contentType: "application/json", body: JSON.stringify(SAMPLE_USER) }, async () => {
      const opener = await context.newPage();
      await opener.goto(`chrome-extension://${extensionId}/popup.html`);
      const md = withAccount("other_writer");
      await opener.evaluate(
        (markdown) => chrome.storage.session.set({ windowHandoff: { markdown, title: "起動テストの記事", hashtags: "テスト", magazine: "" } }),
        md,
      );
      await opener.close();
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extensionId}/popup.html?window=1`);
      const target = popup.locator("#account-target");
      await target.waitFor({ state: "visible", timeout: 10_000 });
      await popup.waitForFunction(() => document.getElementById("account-target")?.classList.contains("mismatch"), null, { timeout: 10_000 });
      assert.equal(await target.textContent(), "⚠️ ログイン中のアカウント(sample_writer)が、記事の設定(other_writer)と違います。");
      // 引き継いだ md があれば、作成のボタンは押せる(md を入れる前は押せない。#194)
      await popup.waitForFunction(() => !(document.getElementById("submit") as HTMLButtonElement).disabled, null, { timeout: 5_000 });
      assert.equal(await popup.evaluate(() => document.body.classList.contains("no-md")), false);
      await popup.close();
    });
  });

  it("記事の note_account があり、ログイン中のアカウントが読めない(401)ときは、止めずに進み、バナーで注意する(#102)", async () => {
    await withCurrentUser({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { message: "login required" } }) }, async () => {
      const { editor, errors } = await draftFromPopup(async () => {}, withAccount("sample_writer"));
      assert.equal(await editor.locator("#title").inputValue(), "起動テストの記事");
      assert.match(await editor.locator("#body").innerHTML(), /<h2[^>]*>見出しです<\/h2>/);
      assert.match((await bannerText(editor)).split("\n")[0], /^⚠️ アカウントを確認できませんでした\(記事の設定: sample_writer\)/);
      assert.deepEqual(errors, []);
      await editor.close();
    });
  });
});

// ブラウザの表示言語が英語なら、ポップアップの言葉が英語になる(manifest の名前・説明も英語の messages.json から)。
// 日本語の画面の通しの確かめは上のテスト。ここでは、英語で開いて言葉が入れ替わり、エラーが出ないことだけを見る
describe("ブラウザの表示言語が英語のとき、ポップアップと note の知らせが英語で出る(E2E)", () => {
  let context: BrowserContext;
  let userDataDir: string;
  let extensionId: string;
  let worker: Worker;

  before(async () => {
    assert.ok(existsSync(path.join(DIST, "manifest.json")), "extension/dist がありません。先に extension で npm run build をしてください");
    userDataDir = mkdtempSync(path.join(tmpdir(), "pigeon-e2e-en-"));
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
    const en = uiLangLaunch("en-US");
    context = await chromium.launchPersistentContext(userDataDir, {
      ...(executablePath ? { executablePath } : { channel: "chromium" }),
      headless: true,
      ...en,
      args: [
        ...en.args,
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        "--host-resolver-rules=MAP note.com 127.0.0.1, MAP editor.note.com 127.0.0.1, MAP raw.githubusercontent.com 127.0.0.1, MAP api.github.com 127.0.0.1",
      ],
    });
    await context.route(/^https?:\/\//, (route) => route.abort());
    // note のエディタだけは模擬ページを返す(あとから足した route が先に効く)
    await context.route(/^https:\/\/(editor\.)?note\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: EDITOR }),
    );
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15_000 }));
    extensionId = new URL(worker.url()).host;
  });
  after(async () => {
    await context?.close();
    if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
  });

  beforeEach(() => forgetLastSource(worker));

  it("ボタン・見出し・案内が英語になり、日本語が残らない(md を入れる前の画面)", async () => {
    const popup = await context.newPage();
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForTimeout(500);
    assert.equal(await popup.evaluate(() => document.documentElement.lang), "en");
    assert.equal((await popup.locator("#submit").textContent())?.trim(), "Create note draft");
    assert.equal((await popup.locator("#step-source").textContent())?.trim(), "① Add a file");
    assert.equal((await popup.locator("#pick-md").textContent())?.trim(), "Choose md file");
    assert.equal(await popup.locator("#paste-md").getAttribute("placeholder"), "---\ntitle: Post title\nhashtags: [AI, indiedev]\n---\n\n## The body starts here");
    // 見えている文字に、日本語(ひらがな・カタカナ・漢字)が残っていない。
    // 追加の対応先(日本語のサイト)の欄と、ステータスの欄(次の PR で英語にする)は、この確かめから外す
    const leftover = await popup.evaluate(() => {
      // 関数を名前つきで置くと、tsx が入れる __name がページに無くて落ちるので、条件はその場に書く
      const SKIP = "#extra-site-offer, #extra-site-row, .status";
      const out: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest(SKIP) || el.closest("script, style")) continue;
        if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(n.textContent ?? "")) out.push(n.textContent!.trim());
      }
      for (const el of document.querySelectorAll("[title], [placeholder], [aria-label]")) {
        if (el.closest(SKIP)) continue;
        for (const attr of ["title", "placeholder", "aria-label"]) {
          const v = el.getAttribute(attr) ?? "";
          if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(v)) out.push(`${attr}=${v}`);
        }
      }
      return out;
    });
    // 「Drafted with Last One Click」の説明には、記事に入る日本語の一文をそのまま見せている(note の記事に入るのは日本語のため)
    assert.deepEqual(leftover.filter((x) => !x.includes("この記事は、Last One Click で下書きしました。")), []);
    assert.deepEqual(errors, []);
    await popup.close();
  });

  it("md を読み込んだあとの知らせ・点検・一覧も英語になる", async () => {
    const popup = await context.newPage();
    const errors: string[] = [];
    popup.on("pageerror", (e) => errors.push(e.message));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForTimeout(500);
    // 表を箇条書きにするのを外しておき、表を気をつけることに数えさせる
    // (たたんだ「記事の設定」の中にあるので、押す代わりに値を変えて change を出す)
    await popup.locator("#tables-as-list").evaluate((el) => {
      (el as HTMLInputElement).checked = false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const md = "---\ntitle: Hello\nthumbnail: ./cover.png\n---\n\n### Sub first\n\n## Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nSome *italic* text.\n";
    await popup.setInputFiles("#markdown-file", { name: "post.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
    await popup.waitForTimeout(500);
    assert.equal((await popup.locator("#status-drop").textContent())?.trim(), "Loaded post.md. Please choose the header image too.");
    assert.match((await popup.locator("#article-check-line").textContent()) ?? "", /^⚠ Check: to watch: 3 \(/);
    const problems = await popup.locator("#article-check-list li").allTextContents();
    assert.deepEqual(problems, [
      "There is a subheading (###) before the first heading (##)",
      "Tables: 1 (note has no tables; turn them into lists)",
      "Italics (*text*): 1 (note has no italics, so only the text stays)",
    ]);
    assert.match((await popup.locator("#picked").textContent()) ?? "", /md file: post\.md/);
    assert.equal((await popup.locator("#article-options-on").textContent())?.trim(), "(contents)");
    // 知らせ・点検・②の一覧に、日本語(ひらがな・カタカナ・漢字)が残っていない
    const texts = await popup.locator(".status, #article-check, #article-check-ok, #fields-summary, #picked").allTextContents();
    assert.deepEqual(texts.filter((x) => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(x)), []);
    assert.deepEqual(errors, []);
    await popup.close();
  });

  it("note の編集画面の右下の知らせ(進み具合・結果・ボタン)も英語になる", async () => {
    const popup = await context.newPage();
    // 拡張が開いたタブの最初の読み込みが route より先に通らないよう、一度 about:blank で開いてから note に移す(上の E2E と同じ)
    await popup.addInitScript(() => {
      type Props = { url?: string; active?: boolean };
      type Tabs = { create: (p: Props) => Promise<{ id?: number }>; update: (id: number, p: Props) => Promise<unknown> };
      const tabs = (globalThis as unknown as { chrome: { tabs: Tabs } }).chrome.tabs;
      const create = tabs.create.bind(tabs);
      tabs.create = async (props) => {
        const tab = await create({ ...props, url: "about:blank" });
        await new Promise((r) => setTimeout(r, 1_000));
        await tabs.update(tab.id!, { url: props.url });
        return tab;
      };
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.setInputFiles("#markdown-file", { name: "article.md", mimeType: "text/markdown", buffer: Buffer.from(ARTICLE) });
    await popup.locator("#fields").waitFor({ state: "visible" });
    const editorPromise = context.waitForEvent("page", { timeout: 15_000 });
    await safeClickLike(popup, "#submit");
    const editor = await editorPromise;
    await editor.waitForURL(/note\.com/, { timeout: 15_000 });
    const root = () => editor.evaluate(() => {
      const r = document.getElementById("lastclick-pigeon-banner")?.shadowRoot;
      return {
        state: r?.host instanceof HTMLElement ? r.host.dataset.state : undefined,
        chip: r?.getElementById("chip")?.textContent ?? "",
        sum: r?.getElementById("sum")?.textContent ?? "",
        det: r?.getElementById("det")?.textContent ?? "",
        buttons: Array.from(r?.querySelectorAll("button") ?? []).map((b) => b.textContent ?? ""),
        all: r?.textContent ?? "",
      };
    });
    await editor.waitForFunction(() => /The draft is in/.test(document.getElementById("lastclick-pigeon-banner")?.shadowRoot?.textContent ?? ""), null, { timeout: 30_000 });
    const b = await root();
    assert.equal(b.state, "ok");
    assert.equal(b.chip, "Done");
    assert.equal(b.sum, "✅ The draft is in.\nCheck it, then press \"Enter publish settings\".");
    assert.deepEqual(b.buttons, ["Minimize", "Close", "Details", "Enter publish settings", "✓Last One Click for note · Done ▴"]);
    const lines = b.det.split("\n");
    assert.ok(lines.includes("Title ✓"), b.det);
    assert.ok(lines.includes("Table of contents ✓(top of the body)"), b.det);
    assert.ok(lines.includes("Body ✓"), b.det);
    assert.ok(lines.includes("Embeds ✓(1)"), b.det);
    assert.ok(lines.includes("Header image ✓(none)"), b.det);
    // 知らせの文字に、日本語(ひらがな・カタカナ・漢字)が残っていない(記事の中身は入れていない)
    assert.deepEqual(b.all.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]+/gu) ?? [], []);
    await editor.close();
    await popup.close();
  });
  it("SNS の投稿画面の右下の知らせ(入れています・結果)も英語になる", async () => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15_000 }));
    // 上の日本語の E2E と同じく、タブに入れる操作を差し替えて、知らせに渡した文だけを見る
    await worker.evaluate(() => {
      type Inject = { target: { tabId: number }; files?: string[]; args?: unknown[]; world?: string };
      const g = globalThis as unknown as {
        chrome: { scripting: { executeScript: (i: Inject) => Promise<unknown[]> } };
        __origExec?: (i: Inject) => Promise<unknown[]>;
        __snsCalls: Array<{ args: unknown[] }>;
      };
      g.__origExec ??= g.chrome.scripting.executeScript.bind(g.chrome.scripting);
      g.__snsCalls = [];
      g.chrome.scripting.executeScript = async (i) => {
        g.__snsCalls.push({ args: i.args ?? [] });
        const first = i.args?.[0];
        if (Array.isArray(first) && first.length && typeof first[0] === "object") return [{ result: first.map(() => (i.world === "MAIN" ? "none" : "filled")) }];
        return [{ result: null }];
      };
    });
    try {
      const popup = await context.newPage();
      await popup.addInitScript(() => {
        type Tab = { id?: number; url?: string };
        const g = globalThis as unknown as { chrome: { tabs: { query: (q: Record<string, unknown>) => Promise<Tab[]> } }; __closed: boolean };
        const query = g.chrome.tabs.query.bind(g.chrome.tabs);
        g.chrome.tabs.query = async (q) => (q.active && q.currentWindow && !q.url ? [{ id: 987656, url: "https://x.com/compose/post" }] : query(q));
        g.__closed = false;
        window.close = () => {
          g.__closed = true;
        };
      });
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.locator("#sns-fill").waitFor({ state: "visible" });
      const md = ["---", "title: test", 'x: "Post for X #tag"', "---", ""].join("\n");
      await popup.setInputFiles("#markdown-file", { name: "post.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      await popup.locator("#fields").waitFor({ state: "visible" });
      await safeClickLike(popup, "#sns-fill");
      await popup.waitForFunction(() => (globalThis as unknown as { __closed: boolean }).__closed);
      await worker.evaluate(async () => {
        const g = globalThis as unknown as { __snsCalls: Array<{ args: unknown[] }> };
        for (let i = 0; i < 50 && !g.__snsCalls.some((c) => c.args[1] === "ok" || c.args[1] === "error"); i++) await new Promise((r) => setTimeout(r, 100));
      });
      const shown = (await worker.evaluate(() => (globalThis as unknown as { __snsCalls: Array<{ args: unknown[] }> }).__snsCalls))
        .filter((c) => c.args.length === 6 && typeof c.args[0] === "string" && typeof c.args[4] === "boolean")
        .map((c) => c.args as [string, string]);
      assert.deepEqual(shown.map(([, kind]) => kind), ["info", "ok"]);
      assert.match(shown[0]![0], /^Filling the X post screen/);
      assert.match(shown[1]![0], /^Filled "Post text" on X\./);
      for (const [text] of shown) assert.deepEqual(text.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]+/gu) ?? [], [], text);
      await popup.close();
    } finally {
      await worker.evaluate(() => {
        const g = globalThis as unknown as { chrome: { scripting: { executeScript: unknown } }; __origExec?: unknown };
        if (g.__origExec) g.chrome.scripting.executeScript = g.__origExec;
      });
    }
  });
});
