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
//   英語は全言語向け(ローカライズ版の無い言語すべてに出る)に入れる。images は、先に「編集中の言語」をその言語に切り替える。
//   英語の --replace は、英語のローカライズ版に残っているスクリーンショットも消す(残っていると、英語の人にはそちらが出るため)
//   --lang=ko は、韓国語の掲載内容(extension/store/ko/)。使い方は --lang=en と同じで、スクリーンショットは韓国語のローカライズ版に入れる
//   npm run store -- submit [--replace] [--force]
//                            2 回目以降の申請で、上の fill・images をまとめて 1 回で行う。英語の説明 → 英語のスクリーンショット →
//                            日本語の画像 → 日本語の掲載情報 → 韓国語の説明 → 韓国語のスクリーンショット → プライバシーの順に、1 つずつ入れて保存してから次へ進む(編集中の言語は切り替える)。
//                            確かめは始める前の 1 回だけ(--replace は画像を消すので y と打ったときだけ)。どこかで止まれば、そこで止める
//   --save を付けると、全部入れられたときだけ、最後に「下書きとして保存する」を押す(付けなければ押さない)。
//   「審査のため送信」は、どのときも押さない
//
// Chrome は専用のプロフィール(.store-profile/)で、リモートデバッグを有効にして起動する。使い終わったら Chrome を閉じる
// (開いている間は、この PC の別のプログラムからも Chrome を操作できるため)。
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { STORE_PROFILE_DIR, chromeArgs, chromeCandidates, dashboardPage, editUrl, parsePort, readDashboard } from "./lib/store-chrome.js";
import { detectPage } from "./lib/store-fill.js";
import { BANNER_TEXT, showBanner } from "./lib/store-banner.js";
import { fillAll, fillPage, finish, moveTo, runSteps, switchLanguage, waitEnter, type RunOptions } from "./lib/store-run.js";
import { IMAGE_KIND_NAMES, deleteImages, findImageFields, planImages, storeImageFiles, targetScope, uploadImages } from "./lib/store-images.js";
import { STORE_LANGS, isListingLang, listingFile, parseListing, parseListingOther, submitPlan, type ListingLang } from "./lib/store-listing.js";

const port = parsePort(process.env.STORE_DEBUG_PORT);
const command = process.argv[2];
const rest = process.argv.slice(3);
const save = rest.includes("--save");
const replace = rest.includes("--replace");
const all = rest.includes("--all");
// --only=icon,promoSmall のように、入れる画像の種類を選ぶ(付けなければ全部)
const only = rest.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",").map((k) => k.trim()).filter(Boolean);
const positional = rest.filter((a) => !a.startsWith("--"));
// --lang=en のように、日本語でない掲載内容の言語を選ぶ(#383。使える言語は STORE_LANGS)。付けなければ日本語
const langArg = rest.find((a) => a.startsWith("--lang="))?.slice("--lang=".length) ?? "ja";
const langs = Object.keys(STORE_LANGS);
if (!isListingLang(langArg)) {
  console.error(`--lang は ${langs.join("・")} のどれかにしてください: ${langArg}`);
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
} else if (command === "check" || command === "fill" || command === "images" || command === "submit") {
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
    } else if (command === "submit") {
      await submit(dashboards);
    } else {
      const page = await listingPage(dashboards);
      if (page && !(await images(page, lang, run, true))) process.exitCode = 1;
    }
  } finally {
    // つなぐのをやめるだけ。Chrome は閉じない(人が閉じる)
    await browser.close();
  }
} else {
  console.log(
    "使い方: npm run store -- open | check | fill [listing.md] [--save] | fill --all --save [listing.md] | images [--replace] [--save] [--only=icon,screenshot,promoSmall,marquee]\n" +
      `        日本語でない掲載内容(--lang=${langs.filter((l) => l !== "ja").join("|")}): fill --lang=en [--save] [--force] | images --lang=en [--replace] [--save](編集中の言語は切り替える)\n` +
      `        まとめて入れる: submit [--replace] [--force](${submitPlan().map((p) => p.name).join(" → ")}。1 つずつ保存する)`,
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
  const listingPath = path.resolve(positional[0] ?? listingFile(lang));
  const md = readFileSync(listingPath, "utf8");
  const listing = lang === "ja" ? parseListing(md) : parseListingOther(md, lang);
  const source = path.relative(process.cwd(), listingPath);
  if (lang !== "ja" && all) {
    console.error(STORE_LANGS[lang].name + "で入れるのは「ストアの掲載情報」の説明だけなので、--all は使えません(プライバシーの画面は言語ごとではありません)。");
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
    // 英語・韓国語で入れるのは「ストアの掲載情報」だけ
    if (kind && (lang === "ja" || kind === "listing")) targets.push({ page, kind });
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

/**
 * submit: 2 回目以降の申請の入れ直しを 1 回で行う。submitPlan の順(英語 → 日本語 → そのほかの言語 → プライバシー)に、1 つずつ入れて保存してから次へ進む
 * (編集中の言語を切り替えると、保存していない入力は消えるため)。どこかで止まれば、そこで止める。
 * 始める前に 1 回だけ確かめる(--replace のときは、画像を消すので y と打ったときだけ進める)。「審査のため送信」は押さない
 */
async function submit(dashboards: import("playwright").Page[]) {
  if (lang !== "ja" || all || only || positional.length) {
    console.error("submit には --lang・--all・--only・listing.md は付けられません(全部の言語を、決まった md と画像で入れます)。");
    process.exitCode = 1;
    return;
  }
  const items = dashboards.filter((p) => editUrl(p.url(), "listing") !== null);
  if (items.length !== 1) {
    console.error(
      items.length === 0
        ? "アイテムの画面(ストアの掲載情報・プライバシーなど)が開いていません。ダッシュボードで拡張を開いてから、もう一度実行してください。"
        : "アイテムの画面のタブが 2 つ以上開いています。1 つだけを残してください。",
    );
    process.exitCode = 1;
    return;
  }
  const page = items[0];
  // 始める前に全部の言語の md を読む(どれかの形がおかしければ、画面を変える前に止まる)
  const plan = submitPlan().map((p) => {
    const md = readFileSync(path.resolve(listingFile(p.lang)), "utf8");
    return { ...p, listing: p.lang === "ja" ? parseListing(md) : parseListingOther(md, p.lang) };
  });
  const verb = replace ? "今ある画像を消してから入れ" : "空いている枠に入れ";
  console.log("次の順に、1 つずつ入れて保存します(「審査のため送信」は押しません)。");
  for (const [i, p] of plan.entries()) {
    const area = p.lang === "ja" ? "" : targetScope(p.lang) === "global" ? "全言語向けの欄に" : `${STORE_LANGS[p.lang].name}のローカライズ版の欄に`;
    console.log(`  ${i + 1}. ${p.name}(${p.what !== "images" ? listingFile(p.lang) : `${path.posix.dirname(listingFile(p.lang))}/。${area}${verb}る`})`);
  }
  console.log("編集中の言語は、ヘルパーが切り替えます。途中で止まったら、それより前の手順は保存してあります。");
  if (replace) {
    console.log("\n--replace なので、今ある画像を消します。消した画像は元に戻せません(リポジトリの画像を入れ直すことはできます)。");
    console.log("進めるときは y と打って Enter / やめるときは Enter だけ(または Ctrl+C)");
    const answer = await new Promise<string>((resolve) => process.stdin.once("data", (d) => resolve(String(d).trim())));
    process.stdin.pause();
    if (answer !== "y" && answer !== "Y") {
      console.log("やめました。画面は変えていません。");
      return;
    }
  } else {
    console.log("\nEnter で始める / Ctrl+C でやめる");
    await waitEnter(process.stdin);
  }
  // 確かめは始める前の 1 回だけ。どの手順も保存する(保存しないと、言語を切り替えたときや画面を移ったときに消える)
  const base = { save: true, confirm: async () => {}, log: (t: string) => console.log(t), force };
  const ok = await runSteps(
    plan.map((p) => {
      const stepRun: RunOptions = { ...base, lang: p.lang };
      const source = listingFile(p.lang);
      return {
        name: p.name,
        run: async () => {
          if (p.what === "images") return images(page, p.lang, stepRun, false);
          if (p.lang === "ja") return fillAll([page], p.listing, source, stepRun, editUrl, [p.what === "privacy" ? "privacy" : "listing"]);
          if (!(await moveTo(page, "listing", base)) || !(await switchLanguage(page, p.lang, base.log))) return false;
          const r = await fillPage(page, "listing", p.listing, source, stepRun);
          return r === "saved" || r === "none";
        },
      };
    }),
    base.log,
  );
  if (!ok) process.exitCode = 1;
  else console.log("動画の URL(ローカライズ版・全言語向けの 2 つの欄)は、画面で確かめてください。");
}

/** 開いている「ストアの掲載情報」の画面。ちょうど 1 つでなければ、理由を出して null */
async function listingPage(dashboards: import("playwright").Page[]) {
  const listingPages = [];
  for (const page of dashboards) if ((await detectPage(page)) === "listing") listingPages.push(page);
  if (listingPages.length !== 1) {
    console.error(
      listingPages.length === 0
        ? "「ストアの掲載情報」の画面が開いていません。開いてから、もう一度実行してください。"
        : "「ストアの掲載情報」の画面が 2 つ以上開いています。入れる画面のタブだけを残してください。",
    );
    process.exitCode = 1;
    return null;
  }
  return listingPages[0];
}

/**
 * 「ストアの掲載情報」の画面に lang の画像を入れる。止めずに終われば true(入れるものが無いときも)。
 * ask: 入れる前にターミナルで確かめる(submit は始める前にまとめて確かめるので false。このとき --replace の削除も確かめ済みとする)
 */
async function images(page: import("playwright").Page, lang: ListingLang, run: RunOptions, ask: boolean): Promise<boolean> {
  const files = storeImageFiles(path.resolve("extension"), lang);
  // スクリーンショットの区分(2026-12 の画面): 日本語・韓国語はその言語のローカライズ版、英語は全言語向け(ローカライズ版の無い言語すべてに出る)。
  // 先に「編集中の言語」をその言語に切り替える(日本語・韓国語はローカライズ版に入れるため。英語は、英語のローカライズ版の残りを見るため)
  if (!(await switchLanguage(page, lang, (s) => console.log(s)))) return false;
  const scope = targetScope(lang);
  // 英語のローカライズ版に残っているスクリーンショット(英語の人には全言語向けより先に出る)。--replace のときは一緒に消す
  const stale =
    lang === "en" ? (await findImageFields(page, "localized")).filter((f) => f.kind === "screenshot" && f.scope === "localized").reduce((n, f) => n + f.existing, 0) : 0;
  const fields = await findImageFields(page, scope);
  console.log(`画像の欄: ${fields.length} 個${fields.some((f) => f.scope) ? `(区分のある欄は、${scope === "localized" ? `${STORE_LANGS[lang].name}のローカライズ版` : "全言語向け"}アセットだけ)` : ""}`);
  for (const f of fields) {
    const area = f.scope ? ` / 区分: ${f.scope === "localized" ? "ローカライズ版" : "全言語向け"}` : "";
    console.log(`- ${f.kind ? IMAGE_KIND_NAMES[f.kind] : "見分けられない"}${area} / 今ある画像: ${f.existing} 枚 / 形式: ${f.accept || "(指定なし)"} / 手がかり: ${f.hint || "(なし)"}`);
  }
  const unknown = (only ?? []).filter((k) => !(k in IMAGE_KIND_NAMES));
  if (unknown.length) {
    console.error(`--only に分からない種類があります: ${unknown.join(", ")}(使えるのは ${Object.keys(IMAGE_KIND_NAMES).join(", ")})`);
    return false;
  }
  // 英語・韓国語で入れるのはスクリーンショットだけ(アイコン・プロモタイルは言語ごとに分けられない)
  if (lang !== "ja" && (only ?? []).some((k) => k !== "screenshot")) {
    console.error(STORE_LANGS[lang].name + "で入れられる画像はスクリーンショットだけです(--only=screenshot)。アイコン・プロモタイルは言語ごとではありません。");
    return false;
  }
  // 日本語・英語でない言語を、区分の無い画面で入れると、ほかの言語と共通の欄の画像を消してしまうので、入れない
  if (lang !== "ja" && scope === "localized" && fields.some((f) => f.kind === "screenshot" && f.scope !== "localized")) {
    console.error(STORE_LANGS[lang].name + "のローカライズ版の欄が見分けられないので、画像を入れずに止めました。画面で「ローカライズ版アセット」に入れてください。");
    return false;
  }
  const kinds = lang === "ja" ? only : ["screenshot"];
  if (lang !== "ja" && scope === "localized") console.log(`\n${STORE_LANGS[lang].name}のスクリーンショット(extension/store/${lang}/)を、${STORE_LANGS[lang].name}のローカライズ版の欄に入れます。`);
  if (lang === "en") {
    console.log("\n英語のスクリーンショット(extension/store/en/)を、全言語向けの欄に入れます(ローカライズ版の無い言語の人に出る)。");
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
    // 入れないと決めた種類(欄が見つからない・空きが足りないなど)があれば、入れられていないので止まったとする(submit が次へ進まないように)
    return plans.every((p) => !("skip" in p));
  }
  // --replace で消す画像があるときは、元に戻せないので、Enter ではなく y と打ったときだけ進める(このときだけ確かめのダイアログの「削除」も押す)
  const toDelete = replace ? fields.filter((f) => f.kind && todo.some((p) => p.kind === f.kind)).reduce((n, f) => n + f.existing, 0) + stale : 0;
  let confirmed = !ask;
  if (!ask) {
    // submit: 始める前に確かめてある
  } else if (toDelete > 0) {
    console.log(`\n今ある画像を ${toDelete} 枚消してから、${todo.length} 種類を入れます。消した画像は元に戻せません(リポジトリの画像を入れ直すことはできます)。`);
    console.log("進めるときは y と打って Enter / やめるときは Enter だけ(または Ctrl+C)");
    const answer = await new Promise<string>((resolve) => process.stdin.once("data", (d) => resolve(String(d).trim())));
    process.stdin.pause();
    if (answer !== "y" && answer !== "Y") {
      console.log("やめました。画面は変えていません。");
      return true;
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
  const allDone = !failed && plans.every((p) => !("skip" in p));
  const saved = await finish(page, allDone, run, true);
  // --save なしなら、保存は人がするので、全部入れられたら true
  return allDone && (saved || !run.save);
}
