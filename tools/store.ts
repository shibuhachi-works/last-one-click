// 申請ヘルパーの Playwright 版(#240)。いまは、つないでダッシュボードを読むところまで(入力しない・押さない)。
//
//   npm run store -- open    申請ヘルパー用の Chrome を起動する(初回は、開いた Chrome で Google にログインする)
//   npm run store -- check   その Chrome につなぎ、ダッシュボードが読めるかを確かめる
//
// Chrome は専用のプロフィール(.store-profile/)で、リモートデバッグを有効にして起動する。使い終わったら Chrome を閉じる
// (開いている間は、この PC の別のプログラムからも Chrome を操作できるため)。
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { STORE_PROFILE_DIR, chromeArgs, chromeCandidates, dashboardPage, parsePort, readDashboard } from "./lib/store-chrome.js";

const port = parsePort(process.env.STORE_DEBUG_PORT);
const command = process.argv[2];

if (command === "open") {
  const chrome = chromeCandidates(process.platform, process.env).find((p) => existsSync(p));
  if (!chrome) {
    console.error("Google Chrome が見つかりません。CHROME_PATH に Chrome の場所を入れて、もう一度実行してください。");
    process.exit(1);
  }
  mkdirSync(STORE_PROFILE_DIR, { recursive: true });
  const child = spawn(chrome, chromeArgs(STORE_PROFILE_DIR, port), { detached: true, stdio: "ignore" });
  child.unref();
  console.log("申請ヘルパー用の Chrome を開きました(いつもの Chrome とは別のプロフィールです)。");
  console.log("初めてのときは、その Chrome で Google にログインして、ダッシュボードを開いてください。");
  console.log("開けたら、別のターミナルで npm run store -- check を実行してください。");
  console.log("使い終わったら、その Chrome は閉じてください。");
} else if (command === "check") {
  let browser;
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  } catch {
    console.error(`申請ヘルパー用の Chrome につなげませんでした(ポート ${port})。先に npm run store -- open を実行してください。`);
    console.error("いつもの Chrome が開いたままだと、新しい Chrome がリモートデバッグなしで開くことがあります。");
    process.exit(1);
  }
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    const dashboards = pages.filter((p) => dashboardPage(p.url()) !== null);
    console.log(`つながりました。タブ ${pages.length} 個のうち、ダッシュボードは ${dashboards.length} 個です。`);
    if (dashboards.length === 0) {
      console.log("ダッシュボードのタブがありません。ログインできたかを確かめ、ダッシュボードを開いてから、もう一度実行してください。");
      process.exitCode = 1;
    }
    for (const page of dashboards) {
      const info = await readDashboard(page);
      console.log(
        `- 画面: ${dashboardPage(page.url())} / 見出し: ${info.title ? "あり" : "なし"} / 文字の欄: ${info.textareas} / input: ${info.inputs} / ` +
          `「下書きとして保存する」: ${info.saveButton ? "あり" : "なし"} / navigator.webdriver: ${info.webdriver}`,
      );
    }
  } finally {
    // つなぐのをやめるだけ。Chrome は閉じない(人が閉じる)
    await browser.close();
  }
} else {
  console.log("使い方: npm run store -- open | check");
  process.exitCode = command ? 1 : 0;
}
