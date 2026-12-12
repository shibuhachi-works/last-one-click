// 拡張のポップアップのスクリーンショットを撮る(画面を変える PR の、変える前と後を見比べるため)。
//
//   npm run popup-shot -- --dist extension/dist --out /tmp/after.png [--md templates/note/article.md] [--window] [--advanced] [--lang en-US]
//
// ビルドした拡張(--dist)を、まっさらなプロファイルの Chromium(画面を出さない)に読み込み、
// chrome-extension://<ID>/popup.html を開いて、ページ全体を PNG にする。
// --md を付けると、その md を読み込んだあとの状態(② が出た状態)を撮る。--window はウィンドウで開いたときの見た目。
// --advanced は、上級者向けの設定を表示している状態(拡張のストレージに入れてから開く)。
// --lang はブラウザの表示言語(省略すると ja)。en-US などにすると、英語の表示を撮れる。
// ログインの状態(.profile/)は使わない。外への通信はすべて止める(note・GitHub には出ていかない)。
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values } = parseArgs({
  options: { dist: { type: "string" }, out: { type: "string" }, md: { type: "string" }, window: { type: "boolean", default: false }, advanced: { type: "boolean", default: false }, lang: { type: "string", default: "ja" } },
});
if (!values.dist || !values.out) {
  console.error("使い方: npm run popup-shot -- --dist <拡張の dist> --out <PNG> [--md <md ファイル>] [--window] [--advanced] [--lang <表示言語>]");
  process.exit(1);
}
const dist = path.resolve(values.dist);
const userDataDir = mkdtempSync(path.join(tmpdir(), "popup-shot-"));
// 拡張の service worker が出す通信も、下の route で止められるようにする
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
// ブラウザの表示言語。Linux の Chromium は --lang だけでは変わらないことがあるので、環境変数でも渡す
const lang = values.lang || "ja";
const langEnv = lang.replace("-", "_");
const ctx = await chromium.launchPersistentContext(userDataDir, {
  // 拡張は headless shell では動かないので channel: "chromium"(shared/extension-e2e.dom.test.ts と同じ)
  ...(executablePath ? { executablePath } : { channel: "chromium" }),
  headless: true,
  locale: lang === "ja" ? "ja-JP" : lang,
  env: { ...process.env, LANGUAGE: langEnv, LANG: `${langEnv}.UTF-8` },
  args: [
    `--lang=${lang}`,
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    "--host-resolver-rules=MAP note.com 127.0.0.1, MAP editor.note.com 127.0.0.1, MAP raw.githubusercontent.com 127.0.0.1, MAP api.github.com 127.0.0.1",
  ],
});
try {
  await ctx.route(/^https?:\/\//, (route) => route.abort());
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker", { timeout: 15_000 }));
  const page = await ctx.newPage();
  // ツールバーのポップアップの幅(popup.css の body は 420px)。ウィンドウで開いたときは広め
  await page.setViewportSize(values.window ? { width: 760, height: 800 } : { width: 420, height: 600 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html${values.window ? "?window=1" : ""}`);
  if (values.advanced) {
    // 上級者向けの表示は拡張のストレージに覚えているので、入れてから開き直す
    await page.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { set: (v: object) => Promise<void> } } } }).chrome.storage.local.set({ advancedMode: true }));
    await page.reload();
  }
  await page.waitForTimeout(1_000);
  if (values.md) {
    await page.setInputFiles("#markdown-file", { name: path.basename(values.md), mimeType: "text/markdown", buffer: readFileSync(values.md) });
    await page.waitForTimeout(1_000);
  }
  await page.screenshot({ path: values.out, fullPage: true });
  if (errors.length) console.warn(`ポップアップでエラー: ${errors.join(" / ")}`);
  console.log(values.out);
} finally {
  await ctx.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
