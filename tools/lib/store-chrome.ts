// 申請ヘルパーの Playwright 版(#240)で使う、Chrome の起動とつなぎ方。
//
// Playwright が起動した Chrome では Google がログインを断ることがあるため、
// ふつうに起動した Chrome(専用のプロフィール・リモートデバッグを有効)に人がログインし、Playwright が後からつなぐ。
// 自動操作の検知を外す指定は入れない(tools/lib/browser.ts と同じ方針)。
import path from "node:path";
import type { Page } from "playwright";

/** 申請ヘルパー用の Chrome のプロフィール。Google のログインを含むので .gitignore 済み。いつものプロフィールとは別 */
export const STORE_PROFILE_DIR = path.resolve(process.cwd(), ".store-profile");

/** リモートデバッグのポート。Chrome は 127.0.0.1 だけで待ち受ける */
export const DEFAULT_STORE_PORT = 9222;

export const DASHBOARD_URL = "https://chrome.google.com/webstore/devconsole";

/** Google Chrome の場所の候補(CHROME_PATH があればそれだけ) */
export function chromeCandidates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (env.CHROME_PATH) return [env.CHROME_PATH];
  if (platform === "darwin") return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  if (platform === "win32") {
    return [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA]
      .filter((d): d is string => Boolean(d))
      .map((d) => path.win32.join(d, "Google", "Chrome", "Application", "chrome.exe"));
  }
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"];
}

/** 申請ヘルパー用の Chrome を起動する引数 */
export function chromeArgs(profileDir: string, port: number, url = DASHBOARD_URL): string[] {
  return [`--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`, "--no-first-run", "--no-default-browser-check", url];
}

export function parsePort(value: string | undefined): number {
  if (value === undefined || value === "") return DEFAULT_STORE_PORT;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error(`STORE_DEBUG_PORT は 1024〜65535 の整数にしてください: ${value}`);
  return n;
}

/** ダッシュボードのどの画面か(/edit/listing → listing)。ダッシュボードでなければ null */
export function dashboardPage(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname !== "chrome.google.com" || !u.pathname.includes("/webstore/devconsole")) return null;
  const m = u.pathname.match(/\/edit\/([a-z-]+)/);
  return m ? m[1] : "other";
}

/**
 * 同じアイテムの、別の画面(/edit/listing・/edit/privacy)の URL。アイテムの画面でなければ null。
 * 「/u/1/」のようなアカウントの番号は残し、検索の部分(?…)は外す
 */
export function editUrl(url: string, kind: "listing" | "privacy"): string | null {
  if (dashboardPage(url) === null) return null;
  const u = new URL(url);
  const m = u.pathname.match(/^(.*\/webstore\/devconsole\/[^/]+\/[^/]+)\/edit(?:\/.*)?$/);
  return m ? `${u.origin}${m[1]}/edit/${kind}` : null;
}

export type DashboardInfo = { title: boolean; textareas: number; inputs: number; saveButton: boolean; webdriver: boolean };

/** ダッシュボードの画面を読むだけ。欄の中身・アカウントの名前は返さない(数とあり・なしだけ) */
export function readDashboard(page: Page): Promise<DashboardInfo> {
  return page.evaluate(() => ({
    title: document.querySelector("h1") !== null,
    textareas: document.querySelectorAll("textarea").length,
    inputs: document.querySelectorAll("input").length,
    saveButton: [...document.querySelectorAll("button")].some((b) => (b.textContent ?? "").includes("下書きとして保存")),
    webdriver: navigator.webdriver,
  }));
}
