// 申請ヘルパーの Playwright 版(#240)。ダッシュボードの欄に掲載内容を入れる。保存・審査のため送信は押さない(人が押す)。
//
//   npm run store -- open    申請ヘルパー用の Chrome を起動する(初回は、開いた Chrome で Google にログインする)
//   npm run store -- check   その Chrome につなぎ、ダッシュボードが読めるかを確かめる(読むだけ)
//   npm run store -- fill [listing.md]
//                            開いている「ストアの掲載情報」か「プライバシー」の画面に、listing.md の内容を入れる
//                            (既定は extension/store/listing.md。入れる前に欄ごとの違いを出し、Enter で入れる)
//
// Chrome は専用のプロフィール(.store-profile/)で、リモートデバッグを有効にして起動する。使い終わったら Chrome を閉じる
// (開いている間は、この PC の別のプログラムからも Chrome を操作できるため)。
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { STORE_PROFILE_DIR, chromeArgs, chromeCandidates, dashboardPage, parsePort, readDashboard } from "./lib/store-chrome.js";
import { describeStatus, detectPage, fillFields, markFields } from "./lib/store-fill.js";
import { parseListing } from "./lib/store-listing.js";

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
} else if (command === "check" || command === "fill") {
  const browser = await connect();
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    const dashboards = pages.filter((p) => dashboardPage(p.url()) !== null);
    if (command === "check") {
      console.log(`つながりました。タブ ${pages.length} 個のうち、ダッシュボードは ${dashboards.length} 個です。`);
      if (dashboards.length === 0) {
        console.log("ダッシュボードのタブがありません。ログインできたかを確かめ、ダッシュボードを開いてから、もう一度実行してください。");
        process.exitCode = 1;
      }
      for (const page of dashboards) {
        const info = await readDashboard(page);
        console.log(
          `- 画面: ${(await detectPage(page)) ?? "そのほか"} / 見出し: ${info.title ? "あり" : "なし"} / 文字の欄: ${info.textareas} / input: ${info.inputs} / ` +
            `「下書きとして保存する」: ${info.saveButton ? "あり" : "なし"} / navigator.webdriver: ${info.webdriver}`,
        );
      }
    } else {
      await fill(dashboards);
    }
  } finally {
    // つなぐのをやめるだけ。Chrome は閉じない(人が閉じる)
    await browser.close();
  }
} else {
  console.log("使い方: npm run store -- open | check | fill [listing.md]");
  process.exitCode = command ? 1 : 0;
}

async function connect(): Promise<Browser> {
  try {
    return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  } catch {
    console.error(`申請ヘルパー用の Chrome につなげませんでした(ポート ${port})。先に npm run store -- open を実行してください。`);
    process.exit(1);
  }
}

async function fill(dashboards: import("playwright").Page[]) {
  const listingPath = path.resolve(process.argv[3] ?? "extension/store/listing.md");
  const listing = parseListing(readFileSync(listingPath, "utf8"));
  const targets = [];
  for (const page of dashboards) {
    const kind = await detectPage(page);
    if (kind) targets.push({ page, kind });
  }
  if (targets.length !== 1) {
    console.error(
      targets.length === 0
        ? "「ストアの掲載情報」か「プライバシー」の画面が開いていません。ダッシュボードでどちらかを開いてから、もう一度実行してください。"
        : "「ストアの掲載情報」か「プライバシー」の画面が 2 つ以上開いています。入れる画面のタブだけを残してください。",
    );
    process.exitCode = 1;
    return;
  }
  const { page, kind } = targets[0];
  const items = listing.pages[kind];
  const statuses = await markFields(page, items);
  console.log(`画面: ${kind === "listing" ? "ストアの掲載情報" : "プライバシー"}(${path.relative(process.cwd(), listingPath)} から)`);
  items.forEach((item, i) => console.log(`- ${item.label}: ${describeStatus(item, statuses[i])}`));
  const diffs = statuses.filter((s) => s.state === "diff").length;
  if (diffs === 0) {
    console.log("入れるものはありません。");
    return;
  }
  console.log(`\n違う ${diffs} 件を入れます。Enter で入れる / Ctrl+C でやめる`);
  await new Promise<void>((resolve) => process.stdin.once("data", () => resolve()));
  process.stdin.pause();
  const { done, errors } = await fillFields(page, items, statuses);
  console.log(`${done} 件を入れました。`);
  for (const e of errors) console.log(`- 入れなかった欄: ${e}`);
  console.log("画面で中身を確かめてから、自分で「下書きとして保存する」を押してください(審査のため送信も、自分で)。");
}
