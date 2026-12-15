// 申請ヘルパーの Playwright 版(#240)。ダッシュボードの欄に掲載内容を入れる。保存・審査のため送信は押さない(人が押す)。
//
//   npm run store -- open    申請ヘルパー用の Chrome を起動する(初回は、開いた Chrome で Google にログインする)
//   npm run store -- check   その Chrome につなぎ、ダッシュボードが読めるかを確かめる(読むだけ)
//   npm run store -- fill [listing.md] [--save]
//                            開いている「ストアの掲載情報」か「プライバシー」の画面に、listing.md の内容を入れる
//                            (既定は extension/store/listing.md。入れる前に欄ごとの違いを出し、Enter で入れる)
//   npm run store -- fill --all --save [listing.md]
//                            「ストアの掲載情報」→「プライバシー」の順に、同じタブで画面を移りながら両方に入れる。
//                            画面を移ると保存していない入力は消えるので、--save と一緒のときだけ動き、
//                            入れた画面は保存してから次へ移る。どこかで入れられない欄があれば、保存せず、次の画面にも移らずに止まる
//   npm run store -- images [--replace] [--save] [--only=icon,screenshot,promoSmall,marquee]
//                            開いている「ストアの掲載情報」の画面の、空いている画像の枠に、extension/ の画像を入れる
//                            (入れる前に欄ごとの見分けと空きを出し、Enter で入れる)
//                            --replace を付けると、各枠の今ある画像を「画像を削除」で消してから入れる(付けなければ消さない)。
//                            消した画像は元に戻せないので、始める前にターミナルで y と答えたときだけ進め、確かめのダイアログの「削除」も押す
//   --lang=en を付けると、英語の掲載内容を入れる(#383)。始める前に「編集中の言語」を英語に切り替える(保存していない変更があれば止める)
//     fill --lang=en [--save] [--force]   「説明」に extension/store/en/listing.md の説明文を入れる(ほかの欄は言語ごとでないので触らない。--all は使えない)。
//                                         画面の説明が日本語(かな)のままなら、言語の切り替え忘れと見て止める(--force でそれでも入れる)
//     images --lang=en [--replace] [--save]  スクリーンショットの枠に extension/store/en/ の 5 枚を入れる(アイコン・プロモタイルは言語ごとでないので入れない)
//   スクリーンショットの欄が「ローカライズ版アセット」「全言語向けアセット」に分かれている画面(2026-12)では、日本語は日本語のローカライズ版、
//   英語は全言語向け(日本語以外の言語すべてに出る)に入れる。images は、先に「編集中の言語」をその言語に切り替える。
//   英語の --replace は、英語のローカライズ版に残っているスクリーンショットも消す(残っていると、英語の人にはそちらが出るため)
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
import { detectPage } from "./lib/store-fill.js";
import { BANNER_TEXT, showBanner } from "./lib/store-banner.js";
import { fillAll, fillPage, finish, switchLanguage, waitEnter } from "./lib/store-run.js";
import { IMAGE_KIND_NAMES, deleteImages, findImageFields, planImages, storeImageFiles, targetScope, uploadImages } from "./lib/store-images.js";
import { parseListing, parseListingEn, type ListingLang } from "./lib/store-listing.js";

const port = parsePort(process.env.STORE_DEBUG_PORT);
const command = process.argv[2];
const rest = process.argv.slice(3);
const save = rest.includes("--save");
const replace = rest.includes("--replace");
const all = rest.includes("--all");
// --only=icon,promoSmall のように、入れる画像の種類を選ぶ(付けなければ全部)
const only = rest.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",").map((k) => k.trim()).filter(Boolean);
const positional = rest.filter((a) => !a.startsWith("--"));
// --lang=en で英語の掲載内容(#383)。付けなければ日本語
const langArg = rest.find((a) => a.startsWith("--lang="))?.slice("--lang=".length) ?? "ja";
if (langArg !== "ja" && langArg !== "en") {
  console.error(`--lang は ja か en にしてください: ${langArg}`);
  process.exit(1);
}
const lang: ListingLang = langArg;
const force = rest.includes("--force");
const run = { save, confirm: () => waitEnter(process.stdin), log: (s: string) => console.log(s), lang, force };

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
  console.log(
    "使い方: npm run store -- open | check | fill [listing.md] [--save] | fill --all --save [listing.md] | images [--replace] [--save] [--only=icon,screenshot,promoSmall,marquee]\n" +
      "        英語の掲載内容: fill --lang=en [--save] [--force] | images --lang=en [--replace] [--save](編集中の言語は切り替える)",
  );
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
  const listingPath = path.resolve(positional[0] ?? (lang === "en" ? "extension/store/en/listing.md" : "extension/store/listing.md"));
  const listing = (lang === "en" ? parseListingEn : parseListing)(readFileSync(listingPath, "utf8"));
  const source = path.relative(process.cwd(), listingPath);
  if (lang === "en" && all) {
    console.error("英語で入れるのは「ストアの掲載情報」の説明だけなので、--all は使えません(プライバシーの画面は言語ごとではありません)。");
    process.exitCode = 1;
    return;
  }
  if (all) {
    if (!save) {
      console.error("--all は --save と一緒に使ってください(画面を移ると、保存していない入力は消えるため、入れた画面は保存してから移ります)。");
      process.exitCode = 1;
      return;
    }
    if (!(await fillAll(dashboards, listing, source, run))) process.exitCode = 1;
    return;
  }
  const targets = [];
  for (const page of dashboards) {
    const kind = await detectPage(page);
    // 英語で入れるのは「ストアの掲載情報」だけ
    if (kind && (lang !== "en" || kind === "listing")) targets.push({ page, kind });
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
  // 掲載情報は、「編集中の言語」をその言語に切り替えてから入れる(保存していない変更があれば止める)。
  // 日本語でも切り替える: 英語のままだと、日本語の説明が英語の欄に入る(2026-12)
  if (targets[0].kind === "listing" && !(await switchLanguage(targets[0].page, lang, (s) => console.log(s)))) {
    process.exitCode = 1;
    return;
  }
  if ((await fillPage(targets[0].page, targets[0].kind, listing, source, run)) === "refused") process.exitCode = 1;
}

async function images(dashboards: import("playwright").Page[]) {
  const files = storeImageFiles(path.resolve("extension"), lang);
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
  // スクリーンショットの区分(2026-12 の画面): 日本語は日本語のローカライズ版、英語は全言語向け(日本語以外の言語すべてに出る)。
  // 先に「編集中の言語」をその言語に切り替える(日本語はローカライズ版に入れるため。英語は、英語のローカライズ版の残りを見るため)
  if (!(await switchLanguage(page, lang, (s) => console.log(s)))) {
    process.exitCode = 1;
    return;
  }
  const scope = targetScope(lang);
  // 英語のローカライズ版に残っているスクリーンショット(英語の人には全言語向けより先に出る)。--replace のときは一緒に消す
  const stale =
    lang === "en" ? (await findImageFields(page, "localized")).filter((f) => f.kind === "screenshot" && f.scope === "localized").reduce((n, f) => n + f.existing, 0) : 0;
  const fields = await findImageFields(page, scope);
  console.log(`画像の欄: ${fields.length} 個${fields.some((f) => f.scope) ? `(区分のある欄は、${scope === "localized" ? "日本語のローカライズ版" : "全言語向け"}アセットだけ)` : ""}`);
  for (const f of fields) {
    const area = f.scope ? ` / 区分: ${f.scope === "localized" ? "ローカライズ版" : "全言語向け"}` : "";
    console.log(`- ${f.kind ? IMAGE_KIND_NAMES[f.kind] : "見分けられない"}${area} / 今ある画像: ${f.existing} 枚 / 形式: ${f.accept || "(指定なし)"} / 手がかり: ${f.hint || "(なし)"}`);
  }
  const unknown = (only ?? []).filter((k) => !(k in IMAGE_KIND_NAMES));
  if (unknown.length) {
    console.error(`--only に分からない種類があります: ${unknown.join(", ")}(使えるのは ${Object.keys(IMAGE_KIND_NAMES).join(", ")})`);
    process.exitCode = 1;
    return;
  }
  // 英語で入れるのはスクリーンショットだけ(アイコン・プロモタイルは言語ごとに分けられない)
  if (lang === "en" && (only ?? []).some((k) => k !== "screenshot")) {
    console.error("英語で入れられる画像はスクリーンショットだけです(--only=screenshot)。アイコン・プロモタイルは言語ごとではありません。");
    process.exitCode = 1;
    return;
  }
  const kinds = lang === "en" ? ["screenshot"] : only;
  if (lang === "en") {
    console.log("\n英語のスクリーンショット(extension/store/en/)を、全言語向けの欄に入れます(日本語以外の言語の人に出る)。");
    if (stale > 0 && replace) console.log(`英語のローカライズ版に残っている ${stale} 枚も消します(残っていると、英語の人にはそちらが出るため)。`);
    if (stale > 0 && !replace) console.log(`英語のローカライズ版に ${stale} 枚残っています。英語の人にはそちらが出ます。--replace を付けると一緒に消します。`);
  }
  const plans = planImages(fields, files, replace).filter((p) => !kinds || kinds.includes(p.kind));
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
  const toDelete = replace ? fields.filter((f) => f.kind && todo.some((p) => p.kind === f.kind)).reduce((n, f) => n + f.existing, 0) + stale : 0;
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
      if (replace && p.kind === "screenshot" && stale > 0) {
        const d = await deleteImages(page, "screenshot", confirmed, undefined, "localized");
        console.log(`- 英語のローカライズ版のスクリーンショット: ${d} 枚消しました`);
      }
      if (replace) {
        const d = await deleteImages(page, p.kind, confirmed, undefined, scope);
        console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: 今ある画像を ${d} 枚消しました`);
      }
      const n = await uploadImages(page, p.kind, p.files, undefined, scope);
      console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: ${n} 枚を入れました`);
    } catch (e) {
      failed = true;
      console.log(`- ${IMAGE_KIND_NAMES[p.kind]}: 止めました(${(e as Error).message})`);
    }
  }
  console.log("画像の並び順も、画面で確かめてください。");
  if (failed && replace) console.log("途中で止まったときは、消した画像は戻りません。画面を見て、足りない画像は npm run store -- images で入れ直してください。");
  // 最初の見分けで入れないと決めた種類(見つからない・空きが足りないなど)があるときも、保存は人に任せる
  await finish(page, !failed && plans.every((p) => !("skip" in p)), run, true);
}
