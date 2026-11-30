// 申請ヘルパーの Playwright 版(#240)。ダッシュボードの欄に掲載内容を入れる。保存・審査のため送信は押さない(人が押す)。
//
//   npm run store -- open    申請ヘルパー用の Chrome を起動する(初回は、開いた Chrome で Google にログインする)
//   npm run store -- check   その Chrome につなぎ、ダッシュボードが読めるかを確かめる(読むだけ)
//   npm run store -- fill [listing.md] [--save]
//                            開いている「ストアの掲載情報」か「プライバシー」の画面に、listing.md の内容を入れる
//                            (既定は extension/store/listing.md。入れる前に欄ごとの違いを出し、Enter で入れる)
//   npm run store -- images [--replace] [--save] [--only=icon,screenshot,promoSmall,marquee]
//                            開いている「ストアの掲載情報」の画面の、空いている画像の枠に、extension/ の画像を入れる
//                            (入れる前に欄ごとの見分けと空きを出し、Enter で入れる)
//                            --replace を付けると、各枠の今ある画像を「画像を削除」で消してから入れる(付けなければ消さない)。
//                            消した画像は元に戻せないので、始める前にターミナルで y と答えたときだけ進め、確かめのダイアログの「削除」も押す
//   --save を付けると、全部入れられたときだけ、最後に「下書きとして保存する」を押す(付けなければ押さない)。
//   「審査のため送信」は、どのときも押さない
//
// Chrome は専用のプロフィール(.store-profile/)で、リモートデバッグを有効にして起動する。使い終わったら Chrome を閉じる
// (開いている間は、この PC の別のプログラムからも Chrome を操作できるため)。
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { STORE_PROFILE_DIR, chromeArgs, chromeCandidates, dashboardPage, parsePort, readDashboard } from "./lib/store-chrome.js";
import { SAVE_DRAFT_TEXT, canAutoSave, describeStatus, detectPage, fillFields, markFields, saveDraft } from "./lib/store-fill.js";
import { BANNER_TEXT, showBanner } from "./lib/store-banner.js";
import { IMAGE_KIND_NAMES, deleteImages, findImageFields, planImages, storeImageFiles, uploadImages } from "./lib/store-images.js";
import { parseListing } from "./lib/store-listing.js";

const port = parsePort(process.env.STORE_DEBUG_PORT);
const command = process.argv[2];
const rest = process.argv.slice(3);
const save = rest.includes("--save");
const replace = rest.includes("--replace");
// --only=icon,promoSmall のように、入れる画像の種類を選ぶ(付けなければ全部)
const only = rest.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",").map((k) => k.trim()).filter(Boolean);
const positional = rest.filter((a) => !a.startsWith("--"));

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
} else if (command === "check" || command === "fill" || command === "images") {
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
    } else if (command === "fill") {
      await fill(dashboards);
    } else {
      await images(dashboards);
    }
  } finally {
    // つなぐのをやめるだけ。Chrome は閉じない(人が閉じる)
    await browser.close();
  }
} else {
  console.log("使い方: npm run store -- open | check | fill [listing.md] [--save] | images [--replace] [--save] [--only=icon,screenshot,promoSmall,marquee]");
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
  const listingPath = path.resolve(positional[0] ?? "extension/store/listing.md");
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
  await showBanner(page, "working", BANNER_TEXT.working(`欄に文字を入れています(${diffs} 件)`));
  const result = await fillFields(page, items, statuses);
  console.log(`${result.done} 件を入れました。`);
  for (const e of result.errors) console.log(`- 入れなかった欄: ${e}`);
  await finish(page, canAutoSave(statuses, result));
}

/** --save のときは、全部入れられたときだけ「下書きとして保存する」を押す。そうでなければ人に任せる */
async function finish(page: import("playwright").Page, allDone: boolean) {
  // 画面の帯: 全部入れられたら「終わりました」、そうでなければ「止まりました」
  await showBanner(page, allDone ? "done" : "stopped", allDone ? BANNER_TEXT.done : BANNER_TEXT.stopped);
  if (save && allDone) {
    try {
      await saveDraft(page);
      await page.waitForTimeout(3000);
      await showBanner(page, "done", BANNER_TEXT.saved);
      console.log(`「${SAVE_DRAFT_TEXT}」を押しました。画面で保存できたかを確かめてください(審査のため送信は、自分で)。`);
      return;
    } catch (e) {
      console.log(`「${SAVE_DRAFT_TEXT}」は押しませんでした(${(e as Error).message})。`);
    }
  } else if (save) {
    console.log(`入れられなかったもの(入れないと決めた欄も含む)があるので、「${SAVE_DRAFT_TEXT}」は押しませんでした。`);
  }
  console.log("画面で中身を確かめてから、自分で「下書きとして保存する」を押してください(審査のため送信も、自分で)。");
}

async function images(dashboards: import("playwright").Page[]) {
  const files = storeImageFiles(path.resolve("extension"));
  const listingPages = [];
  for (const page of dashboards) if ((await detectPage(page)) === "listing") listingPages.push(page);
  if (listingPages.length !== 1) {
    console.error(
      listingPages.length === 0
        ? "「ストアの掲載情報」の画面が開いていません。開いてから、もう一度実行してください。"
        : "「ストアの掲載情報」の画面が 2 つ以上開いています。入れる画面のタブだけを残してください。",
    );
    process.exitCode = 1;
    return;
  }
  const page = listingPages[0];
  const fields = await findImageFields(page);
  console.log(`画像の欄: ${fields.length} 個`);
  for (const f of fields) {
    console.log(`- ${f.kind ? IMAGE_KIND_NAMES[f.kind] : "見分けられない"} / 今ある画像: ${f.existing} 枚 / 形式: ${f.accept || "(指定なし)"} / 手がかり: ${f.hint || "(なし)"}`);
  }
  const unknown = (only ?? []).filter((k) => !(k in IMAGE_KIND_NAMES));
  if (unknown.length) {
    console.error(`--only に分からない種類があります: ${unknown.join(", ")}(使えるのは ${Object.keys(IMAGE_KIND_NAMES).join(", ")})`);
    process.exitCode = 1;
    return;
  }
  const plans = planImages(fields, files, replace).filter((p) => !only || only.includes(p.kind));
  console.log("");
  for (const p of plans) {
    const verb = replace ? "今ある画像を消してから、" : "";
    console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: ${"skip" in p ? `入れない(${p.skip})` : `${verb}${p.files.map((f) => path.basename(f)).join("・")} を入れる`}`);
  }
  const todo = plans.filter((p) => !("skip" in p));
  if (todo.length === 0) {
    console.log("入れるものはありません。");
    return;
  }
  // --replace で消す画像があるときは、元に戻せないので、Enter ではなく y と打ったときだけ進める(このときだけ確かめのダイアログの「削除」も押す)
  const toDelete = replace ? fields.filter((f) => f.kind && todo.some((p) => p.kind === f.kind)).reduce((n, f) => n + f.existing, 0) : 0;
  let confirmed = false;
  if (toDelete > 0) {
    console.log(`\n今ある画像を ${toDelete} 枚消してから、${todo.length} 種類を入れます。消した画像は元に戻せません(リポジトリの画像を入れ直すことはできます)。`);
    console.log("進めるときは y と打って Enter / やめるときは Enter だけ(または Ctrl+C)");
    const answer = await new Promise<string>((resolve) => process.stdin.once("data", (d) => resolve(String(d).trim())));
    process.stdin.pause();
    if (answer !== "y" && answer !== "Y") {
      console.log("やめました。画面は変えていません。");
      return;
    }
    confirmed = true;
  } else {
    console.log(`\n${todo.length} 種類を入れます。Enter で入れる / Ctrl+C でやめる`);
    await new Promise<void>((resolve) => process.stdin.once("data", () => resolve()));
    process.stdin.pause();
  }
  let failed = false;
  for (const [i, p] of todo.entries()) {
    if ("skip" in p) continue;
    // 帯には種類の名前を書かない(欄の見分けに使う言葉なので)。何種類目かだけを出す
    await showBanner(page, "working", BANNER_TEXT.working(`画像を入れています(${i + 1}/${todo.length} 種類目)`));
    try {
      if (replace) {
        const d = await deleteImages(page, p.kind, confirmed);
        console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: 今ある画像を ${d} 枚消しました`);
      }
      const n = await uploadImages(page, p.kind, p.files);
      console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: ${n} 枚を入れました`);
    } catch (e) {
      failed = true;
      console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: 止めました(${(e as Error).message})`);
    }
  }
  console.log("画像の並び順も、画面で確かめてください。");
  if (failed && replace) console.log("途中で止まったときは、消した画像は戻りません。画面を見て、足りない画像は npm run store -- images で入れ直してください。");
  // 最初の見分けで入れないと決めた種類(見つからない・空きが足りないなど)があるときも、保存は人に任せる
  await finish(page, !failed && plans.every((p) => !("skip" in p)));
}
