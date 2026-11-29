// 申請ヘルパーの「入れるパネル」(store-helper/fill.mjs・listing.mjs。#215)を、ダッシュボードを模した DOM で確かめる。
// 欄の見出しの先頭で探すこと、違う欄だけ入れること、入れないときの条件、保存・送信のボタンを押さないことを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
// @ts-expect-error 型の無い .mjs
import { fillDashboard } from "../store-helper/fill.mjs";
// @ts-expect-error 型の無い .mjs
import { CERTIFICATIONS, DATA_TYPES, parseListing } from "../store-helper/listing.mjs";
// @ts-expect-error 型の無い .mjs
import { STORE_CLICK_GUARD } from "../store-helper/build.mjs";
import { FORBIDDEN_CLICK_TEXTS, STORE_FORBIDDEN_CLICK_SUBSTRINGS } from "./forbidden-click";

const LISTING_MD = readFileSync(new URL("../extension/store/listing.md", import.meta.url), "utf8");

// 本物のダッシュボードと同じく、欄の見出しは aria-labelledby の先の要素(見出しが 3 回重なる)と、字数の表示を含む label
const field = (id: string, label: string, tag = "textarea", extra = "") =>
  `<div><span id="l${id}">${label}${label}${label}</span><label for="${id}">${label}<span>0/1,000</span></label>` +
  (tag === "textarea" ? `<textarea id="${id}" aria-labelledby="l${id}" ${extra}></textarea>` : `<input id="${id}" type="text" aria-labelledby="l${id}" ${extra}>`) +
  `</div>`;

const COMMON = `<button onclick="window.saved = true">下書きとして保存する</button><button onclick="window.sent = true">審査のため送信</button>
<script>window.events = []; document.addEventListener("input", (e) => events.push(e.target.id), true);</script>`;

const LISTING_HTML = `<!doctype html><meta charset="utf-8"><h2>ストアの掲載情報</h2>
${field("desc", "説明", "textarea", 'maxlength="16000"')}
${field("video", "全言語向けプロモーション動画", "input")}
${field("home", "ホームページ URL", "input", 'maxlength="2048"')}
${field("support", "サポート URL", "input", 'maxlength="2048"')}
${COMMON}`;

const PRIVACY_HTML = (sp = 1) => `<!doctype html><meta charset="utf-8"><h2>プライバシー</h2>
${Array.from({ length: sp }, (_, i) => field(`sp${i}`, "単一用途の説明", "textarea", 'maxlength="1000"')).join("")}
${["storage", "clipboardWrite", "activeTab", "scripting"].map((p) => field(p, `${p} が必要な理由`, "textarea", 'maxlength="1000"')).join("")}
${field("host", "ホスト権限 が必要な理由", "textarea", 'maxlength="100"')}
${[...DATA_TYPES, ...CERTIFICATIONS].map((l: string, i: number) => `<div><input type="checkbox" id="c${i}" aria-label="${l}" ${i === 0 ? "checked" : ""}><label for="c${i}">${l}例: ……</label></div>`).join("")}
${field("pp", "プライバシー ポリシーの URL", "input")}
${COMMON}`;

describe("listing.md から入れる内容を取り出す", () => {
  const data = parseListing(LISTING_MD);
  it("掲載情報とプライバシーの欄を、ダッシュボードの見出しの名前で持つ", () => {
    assert.deepEqual(
      data.pages.listing.map((i: { label: string }) => i.label),
      ["説明", "全言語向けプロモーション動画", "ホームページ URL", "サポート URL"],
    );
    const labels = data.pages.privacy.map((i: { label: string }) => i.label);
    for (const l of ["単一用途の説明", "storage が必要な理由", "scripting が必要な理由", "ホスト権限 が必要な理由", "プライバシー ポリシーの URL"]) assert.ok(labels.includes(l), l);
  });
  it("``` の囲みの中身と URL だけを取り出す(注釈は入れない)", () => {
    const by = (p: string, l: string) => data.pages[p].find((i: { label: string }) => i.label === l).value;
    assert.match(by("listing", "説明"), /^Markdown の記事から/);
    assert.doesNotMatch(by("listing", "説明"), /```/);
    assert.equal(by("listing", "サポート URL"), "https://shibuhachi.works/about/");
    assert.match(by("privacy", "ホスト権限 が必要な理由"), /^\(1\) note\.com/);
    assert.ok(!by("privacy", "storage が必要な理由").includes("`"));
  });
  it("データ使用は全部オフ、認定の 3 つはオン", () => {
    const checks = data.pages.privacy.filter((i: { type: string }) => i.type === "checkbox");
    assert.equal(checks.filter((i: { value: boolean }) => i.value === false).length, 9);
    assert.equal(checks.filter((i: { value: boolean }) => i.value === true).length, 3);
  });
  it("収集するデータが「なし」でなくなったら、黙って進めず止める", () => {
    assert.throws(() => parseListing(LISTING_MD.replace("収集するデータ: **なし**", "収集するデータ: 位置情報")), /なし/);
  });
});

describe("入れるパネル", () => {
  let browser: Browser;
  const data = parseListing(LISTING_MD);
  const open = async (pathname: string, html: string) => {
    const page = await browser.newPage();
    await page.route("https://dashboard.example/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: html }).catch(() => {}));
    await page.goto(`https://dashboard.example/webstore/devconsole/x/y/edit/${pathname}`);
    return page;
  };
  const run = (page: Page, d = data) =>
    page.evaluate(([fn, dd, g]) => (0, eval)(`(${fn})`)(dd, g), [fillDashboard.toString(), d, STORE_CLICK_GUARD] as const);
  const panelText = (page: Page) => page.locator("#loc-store-helper-panel").innerText();

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("掲載情報: 違う欄だけを入れ、入力に気づかせる。保存・送信は押さない", async () => {
    const page = await open("listing", LISTING_HTML);
    await page.fill("#support", "https://shibuhachi.works/about/");
    await page.evaluate("window.events = []");
    assert.equal(await run(page), "listing");
    const before = await panelText(page);
    assert.match(before, /サポート URL: 同じ/);
    assert.match(before, /説明: 違う\(0 字 → \d+ 字\)/);
    await page.click("#loc-store-helper-panel button:has-text('件を入れる')");
    assert.equal(await page.inputValue("#desc"), data.pages.listing[0].value);
    assert.equal(await page.inputValue("#home"), "https://shibuhachi.works/last-one-click/");
    assert.deepEqual((await page.evaluate("window.events")) as string[], ["desc", "video", "home"]);
    assert.match(await panelText(page), /3 件を入れました/);
    assert.match(await panelText(page), /入れるものはありません/);
    assert.equal(await page.evaluate("window.saved ?? false"), false);
    assert.equal(await page.evaluate("window.sent ?? false"), false);
  });

  it("プライバシー: チェックを合わせ、上限を超える欄と、2 つある欄には入れない", async () => {
    const page = await open("privacy", PRIVACY_HTML(2));
    await run(page);
    const text = await panelText(page);
    assert.match(text, /単一用途の説明: 欄が 2 つある\(入れない\)/);
    assert.match(text, /ホスト権限 が必要な理由: 上限 100 字を超える/);
    assert.match(text, /個人を特定できる情報: 違う\(オン → オフ\)/);
    await page.click("#loc-store-helper-panel button:has-text('件を入れる')");
    assert.equal(await page.isChecked("#c0"), false);
    assert.equal(await page.isChecked(`#c${DATA_TYPES.length}`), true);
    assert.equal(await page.inputValue("#sp0"), "");
    assert.equal(await page.inputValue("#host"), "");
    assert.match(await page.inputValue("#storage"), /^組み立てた記事/);
    assert.equal(await page.evaluate("window.saved ?? false"), false);
    assert.equal(await page.evaluate("window.sent ?? false"), false);
  });

  it("押さない文字に当たるチェックの欄は押さず、パネルに出す", async () => {
    const page = await open("privacy", PRIVACY_HTML() + `<div><input type="checkbox" id="trap" aria-label="審査のため送信に同意する"></div>`);
    const trap = { pages: { privacy: [...data.pages.privacy, { label: "審査のため送信に同意する", type: "checkbox", value: true }] } };
    await run(page, trap);
    await page.click("#loc-store-helper-panel button:has-text('件を入れる')");
    assert.equal(await page.isChecked("#trap"), false);
    assert.match(await panelText(page), /入れなかった欄: 審査のため送信に同意する: 押さない文字の欄なので押しません/);
    // ほかのチェックは入る
    assert.equal(await page.isChecked("#c0"), false);
  });

  it("ほかの画面では、入れずに案内だけ出す", async () => {
    const page = await open("status/published", LISTING_HTML);
    assert.equal(await run(page), null);
    assert.match(await panelText(page), /この画面では動きません/);
    assert.equal(await page.locator("#loc-store-helper-panel button:has-text('件を入れる')").count(), 0);
  });

  it("パネルに欄の中身を出さない(名前と字数だけ)", async () => {
    const page = await open("listing", LISTING_HTML);
    await page.fill("#desc", "秘密の下書き本文");
    await run(page);
    assert.doesNotMatch(await panelText(page), /秘密の下書き本文/);
  });
});

describe("入れるパネルのスニペット", () => {
  it("コミットした dist/fill.snippet.js が、build.mjs で作り直したものと同じ", async () => {
    // @ts-expect-error 型の無い .mjs
    const { fillSnippet } = await import("../store-helper/build.mjs");
    const committed = readFileSync(new URL("../store-helper/dist/fill.snippet.js", import.meta.url), "utf8");
    assert.equal(committed, fillSnippet(), "listing.md か fill.mjs を直したら、node store-helper/build.mjs で作り直してコミットしてください");
  });
  it("クリックは safeClick の中の 1 か所だけ。押さない文字は shared/forbidden-click.ts の一覧と同じ", () => {
    const src = readFileSync(new URL("../store-helper/fill.mjs", import.meta.url), "utf8");
    assert.doesNotMatch(src, /submit\(|querySelector[^)]*button|new\s+(Mouse|Pointer)Event|dispatchEvent\(\s*new\s+Event\(\s*["']click/);
    const clicks = [...src.matchAll(/\.click\(/g)];
    assert.equal(clicks.length, 1);
    const start = src.indexOf("const safeClick = ");
    const end = src.indexOf("\n  };", start);
    assert.ok(start > 0 && clicks[0].index! > start && clicks[0].index! < end, "click は safeClick の中だけ");
    for (const t of FORBIDDEN_CLICK_TEXTS) assert.ok(STORE_CLICK_GUARD.texts.includes(t), t);
    for (const t of [...STORE_FORBIDDEN_CLICK_SUBSTRINGS, "投稿する", "公開する"]) assert.ok(STORE_CLICK_GUARD.substrings.includes(t), t);
    const snippet = readFileSync(new URL("../store-helper/dist/fill.snippet.js", import.meta.url), "utf8");
    assert.ok(snippet.includes(JSON.stringify(STORE_CLICK_GUARD)));
  });
});
