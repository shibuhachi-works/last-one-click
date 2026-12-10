// ポップアップの欄で Enter を押すと横のボタンを押す(extension/src/lib/popup/enter-key.ts)。
// 日本語の変換の確定・複数行の欄・押せないボタンでは押さないことを、ブラウザで確かめる
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

function bundle(): string {
  const out = buildSync({
    stdin: {
      contents: `import { pressOnEnter } from "./extension/src/lib/popup/enter-key";
        Object.assign(globalThis, { __pressOnEnter: pressOnEnter });`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

const HTML = `<!doctype html><html><body>
  <input id="url"><button id="load" type="button">読み込む</button>
  <div id="tokens"><div class="row"><input class="label"><input class="value" type="password"><button id="del" type="button">削除</button></div></div>
  <button id="save" type="button">保存</button>
  <textarea id="paste"></textarea><button id="paste-load" type="button">読み込む</button>
  <input id="off"><button id="off-btn" type="button" disabled>読み込む</button>
  <input id="publish"><button id="publish-btn" type="button">公開する</button>
</body></html>`;

describe("ポップアップの欄の Enter (DOM)", () => {
  let browser: Browser;
  let page: Page;
  const src = bundle();

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });
  beforeEach(async () => {
    await page.goto("about:blank");
    await page.setContent(HTML);
    await page.addScriptTag({ content: src });
    await page.evaluate(() => {
      const g = globalThis as any;
      g.__pressed = [];
      for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => g.__pressed.push(b.id));
      const d = document;
      g.__pressOnEnter(d.getElementById("url"), d.getElementById("load"), "test.load");
      g.__pressOnEnter(d.getElementById("tokens"), d.getElementById("save"), "test.save");
      g.__pressOnEnter(d.getElementById("paste"), d.getElementById("paste-load"), "test.paste", { withModifier: true });
      g.__pressOnEnter(d.getElementById("off"), d.getElementById("off-btn"), "test.off");
      g.__pressOnEnter(d.getElementById("publish"), d.getElementById("publish-btn"), "test.publish");
    });
  });
  const pressed = () => page.evaluate(() => (globalThis as any).__pressed as string[]);

  it("URL の欄で Enter を押すと「読み込む」を押す", async () => {
    await page.focus("#url");
    await page.keyboard.press("Enter");
    assert.deepEqual(await pressed(), ["load"]);
  });

  it("あとから足した行も含め、トークンの欄のどれで Enter を押しても「保存」を押す", async () => {
    await page.evaluate(() => {
      const row = document.querySelector("#tokens .row")!.cloneNode(true) as HTMLElement;
      row.querySelector("button")!.id = "del2";
      document.getElementById("tokens")!.append(row);
    });
    await page.focus("#tokens .row:first-child .label");
    await page.keyboard.press("Enter");
    await page.focus("#tokens .row:last-child .value");
    await page.keyboard.press("Enter");
    assert.deepEqual(await pressed(), ["save", "save"]);
  });

  it("トークンの行の「削除」で Enter を押しても「保存」は押さない", async () => {
    await page.focus("#del");
    await page.keyboard.press("Enter");
    assert.deepEqual(await pressed(), ["del"]);
  });

  it("日本語の変換を確定する Enter では押さない", async () => {
    await page.evaluate(() => {
      const el = document.getElementById("url")!;
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true }));
    });
    assert.deepEqual(await pressed(), []);
  });

  it("Shift+Enter では押さない", async () => {
    await page.focus("#url");
    await page.keyboard.press("Shift+Enter");
    assert.deepEqual(await pressed(), []);
  });

  it("貼り付けの欄は Enter で改行し、Ctrl+Enter・⌘+Enter で「読み込む」を押す", async () => {
    await page.focus("#paste");
    await page.keyboard.type("a");
    await page.keyboard.press("Enter");
    await page.keyboard.type("b");
    assert.equal(await page.inputValue("#paste"), "a\nb");
    assert.deepEqual(await pressed(), []);
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Meta+Enter");
    assert.deepEqual(await pressed(), ["paste-load", "paste-load"]);
  });

  it("押せないボタン(disabled・隠れている)は押さない", async () => {
    await page.focus("#off");
    await page.keyboard.press("Enter");
    await page.evaluate(() => {
      const b = document.getElementById("load") as HTMLButtonElement;
      b.hidden = true;
    });
    await page.focus("#url");
    await page.keyboard.press("Enter");
    assert.deepEqual(await pressed(), []);
  });

  it("押さない文字のボタンは safeClick が止める", async () => {
    await page.focus("#publish");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.keyboard.press("Enter");
    await page.waitForTimeout(50);
    assert.deepEqual(await pressed(), []);
    assert.equal(errors.length, 1);
  });
});

describe("ポップアップで Enter を付ける欄", () => {
  const ts = readFileSync(new URL("../extension/src/popup.ts", import.meta.url), "utf8");
  for (const [field, button] of [
    ["githubUrlEl", "github-load"],
    ["githubArticleEl", "github-pick-load"],
    ['$("github-tokens")', "save-settings"],
    ['$("selectors-url")', "save-selectors"],
    ['$("paste-md")', "paste-load"],
  ]) {
    it(`${field} → #${button}`, () => {
      assert.ok(ts.includes(`pressOnEnter(${field}, $<HTMLButtonElement>("${button}")`), `popup.ts に ${field} の Enter がありません`);
    });
  }
});
