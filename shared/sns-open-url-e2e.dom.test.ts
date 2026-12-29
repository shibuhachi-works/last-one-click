// 投稿の欄がない画面(通知など)から、同じタブで投稿の画面に移って入れるところ(X・Bluesky)を、ビルドした拡張で通しで確かめる。
// サイトは模擬ページで、本物には届かせない。ツールバーのアイコンを押すと付く activeTab の権限は自動では付けられないので、
// 写した拡張の manifest にだけ、代わりの host_permissions を足す(出荷する extension/dist は変えない)
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../extension/dist");
const wrap = (body: string) => `<!doctype html><html lang="ja"><head><meta charset="utf-8"></head><body>${body}</body></html>`;
const X_BOX = `<div data-testid="tweetTextarea_0" role="textbox" contenteditable="true" style="width:300px;height:40px"></div>`;
const BS_BOX = `<div data-testid="composePostView"><div class="ProseMirror" contenteditable="true" style="width:300px;height:40px"><p><br></p></div></div>`;
/** 後ろのホームの欄が先に出て、遅れて投稿の画面(ダイアログ)が出る。投稿のボタンを押すと記録する */
const later = (behind: string, box: string) =>
  wrap(`<main>${behind}</main><script>setTimeout(() => {
    const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.id = "modal";
    d.innerHTML = ${JSON.stringify(box)} + '<button onclick="window.posted = true">ポストする</button>'; document.body.append(d);
  }, 1200)</script>`);

describe("投稿の欄がない画面から、投稿の画面に移って入れる(E2E)", () => {
  let context: BrowserContext;
  let dir: string;
  let popup: Page;

  before(async () => {
    assert.ok(existsSync(path.join(DIST, "manifest.json")), "extension/dist がありません。先に extension で npm run build をしてください");
    dir = mkdtempSync(path.join(tmpdir(), "pigeon-open-url-"));
    const ext = path.join(dir, "ext");
    cpSync(DIST, ext, { recursive: true });
    const file = path.join(ext, "manifest.json");
    const manifest = JSON.parse(readFileSync(file, "utf8")) as { host_permissions: string[] };
    manifest.host_permissions.push("https://x.com/*", "https://bsky.app/*");
    writeFileSync(file, JSON.stringify(manifest));
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
    context = await chromium.launchPersistentContext(path.join(dir, "profile"), {
      ...(executablePath ? { executablePath } : { channel: "chromium" }),
      headless: true,
      locale: "ja",
      env: { ...process.env, LANGUAGE: "ja", LANG: "ja.UTF-8" },
      args: ["--lang=ja", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--host-resolver-rules=MAP * 127.0.0.1"],
    });
    await context.route(/^https?:\/\//, (route) => {
      const url = new URL(route.request().url());
      const body =
        url.href === "https://x.com/compose/post"
          ? later(X_BOX, X_BOX)
          : url.href === "https://bsky.app/intent/compose"
            ? later("", BS_BOX)
            : url.pathname === "/notifications"
              ? wrap("<h1>通知</h1>")
              : url.pathname === "/a/status/1"
                ? wrap(`<div data-testid="tweetTextarea_0" role="textbox" contenteditable="true">書きかけ</div>`)
                : null;
      return body ? route.fulfill({ contentType: "text/html; charset=utf-8", body }) : route.abort();
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15_000 }));
    popup = await context.newPage();
    await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  });
  after(async () => {
    await context?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** url を開いたタブに、ポップアップと同じ頼みを送る */
  async function fill(url: string, serviceId: string, texts: Record<string, string>): Promise<Page> {
    const page = await context.newPage();
    await page.goto(url);
    const res = await popup.evaluate(
      async ({ url, serviceId, texts }) => {
        const c = (globalThis as unknown as { chrome: { tabs: { query: (q: object) => Promise<Array<{ id: number; url?: string }>> }; runtime: { sendMessage: (m: object) => Promise<{ ok: boolean; error?: string }> } } }).chrome;
        const tab = (await c.tabs.query({})).find((t) => t.url === url)!;
        return c.runtime.sendMessage({ type: "snsFill", plan: { tabId: tab.id, serviceId, texts, files: {} } });
      },
      { url, serviceId, texts },
    );
    assert.deepEqual(res, { ok: true });
    return page;
  }

  for (const [id, from, to, text] of [
    ["x", "https://x.com/notifications", "https://x.com/compose/post", "X の文 #tag"],
    ["bluesky", "https://bsky.app/notifications", "https://bsky.app/intent/compose", "Bluesky の文"],
  ] as const) {
    it(`${id}: 通知の画面から移り、遅れて出るダイアログの欄に 1 回だけ入れて、移った先に知らせを出す。投稿のボタンは押さない`, async () => {
      const page = await fill(from, id, { [id]: text });
      await page.waitForURL(to);
      await page.waitForFunction((t) => document.querySelector("#modal [contenteditable]")?.textContent === t, text, { timeout: 15_000 });
      await page.getByText("に入れました").first().waitFor({ timeout: 10_000 });
      assert.equal(await page.locator("#modal [contenteditable]").innerText().then((s) => s.trim()), text);
      assert.equal(await page.locator("main").innerText().then((s) => s.trim()), "", "後ろの欄には入れない");
      assert.equal(await page.evaluate(() => (window as unknown as { posted?: boolean }).posted ?? false), false);
      await page.close();
    });
  }

  it("X: 返信に書きかけの文字があれば、移らずに知らせる", async () => {
    const page = await fill("https://x.com/a/status/1", "x", { x: "X の文" });
    await page.getByText("書きかけの文字があるため").first().waitFor({ timeout: 10_000 });
    assert.equal(page.url(), "https://x.com/a/status/1");
    assert.equal(await page.locator('[data-testid="tweetTextarea_0"]').innerText(), "書きかけ");
    await page.close();
  });
});
