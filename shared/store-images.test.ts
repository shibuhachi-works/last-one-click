// 申請ヘルパーの Playwright 版で、画像の欄に画像を入れる部分(tools/lib/store-images.ts。#240)を、ダッシュボードを模した DOM で確かめる。
// 欄のまわりの文字で種類を見分けること、空きの無い枠には入れないこと、1 枚ずつ順に入れること、ボタンを押さないことを見る
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser } from "playwright";
import { acceptsFile, deleteImages, findImageFields, planImages, storeImageFiles, targetScope, uploadImages } from "../tools/lib/store-images.js";
import { clickDeleteImage } from "../tools/lib/store-fill.js";

const EXT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "extension");

// 本物と同じく、枠ごとに見出し・今ある画像の「画像を削除 …」ボタン・隠れたファイルの欄がある。
// ファイルを渡すと、画像を 1 枚足して欄を作り直す(本物の画面が入れるたびに欄を作り直す場合を模す)
const block = (title: string, cls: string, existing: string[]) => `
<div class="block ${cls}"><div class="title">${title}</div>
  <div class="images">${existing.map((n) => `<div class="img"><div role="button" aria-label="画像を削除 ${n}" onclick="(window.deleted ||= []).push(this.getAttribute('aria-label')); this.closest('.img').remove()">×</div></div>`).join("")}</div>
  <div class="slot"><input type="file" accept=".png,.jpg,.jpeg"></div>
</div>`;

const HTML = (shots: number) => `<!doctype html><meta charset="utf-8"><h2>ストアの掲載情報</h2>
${block("ストアアイコン", "icon", ["ショップ アイコン"])}
${block("スクリーンショット", "shots", Array.from({ length: shots }, (_, i) => `スクリーンショット ${i + 1}`))}
${block("小さなプロモーション タイル", "small", [])}
${block("マーキー プロモーション タイル", "marquee", ["マーキー プロモーション タイル"])}
<button onclick="window.saved = true">下書きとして保存する</button>
<script>
  window.uploaded = [];
  document.addEventListener("change", (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
    const blockEl = input.closest(".block");
    const name = input.files[0].name;
    window.uploaded.push(blockEl.classList[1] + ":" + name);
    setTimeout(() => {
      const img = document.createElement("div");
      img.className = "img";
      img.innerHTML = '<div role="button" aria-label="画像を削除 ' + name + '">×</div>';
      blockEl.querySelector(".images").append(img);
      const fresh = document.createElement("input");
      fresh.type = "file";
      fresh.accept = input.accept;
      input.replaceWith(fresh);
    }, 100);
  });
</script>`;

// 2026-12 のダッシュボード: スクリーンショットの欄が「ローカライズ版アセット」と「全言語向けアセット」に 1 つずつある
const HTML_SCOPED = (local: number, global: number) =>
  HTML(0).replace(
    block("スクリーンショット", "shots", []),
    `<section><h3>ローカライズ版アセット</h3><div>ローカライズ版プロモーション動画 YouTube 動画の URL</div>
${block("スクリーンショット", "local", Array.from({ length: local }, (_, i) => `スクリーンショット ${i + 1}`))}</section>
<section><h3>全言語向けアセット</h3><div>全言語向けプロモーション動画 YouTube 動画の URL</div>
${block("スクリーンショット", "global", Array.from({ length: global }, (_, i) => `スクリーンショット ${i + 1}`))}</section>`,
  );

describe("画像の欄に画像を入れる", () => {
  let browser: Browser;
  const files = storeImageFiles(EXT);
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("入れる画像は extension/ のアイコン・スクリーンショット 5 枚・プロモタイル 2 つ", () => {
    assert.equal(files.screenshot.length, 5);
    assert.match(files.icon[0], /icons[\\/]icon128\.png$/);
    assert.match(files.promoSmall[0], /promo-small\.png$/);
    assert.match(files.marquee[0], /marquee\.png$/);
  });

  it("英語(lang = en)のときは、スクリーンショットだけが extension/store/en/ のものになる(#383)", () => {
    const en = storeImageFiles(EXT, "en");
    assert.deepEqual(en.screenshot.map((f) => path.relative(EXT, f).replace(/\\/g, "/")), [1, 2, 3, 4, 5].map((n) => `store/en/screenshot-${n}.png`));
    assert.deepEqual(en.icon, files.icon);
    assert.deepEqual(en.promoSmall, files.promoSmall);
    assert.deepEqual(en.marquee, files.marquee);
  });

  it("accept は拡張子・MIME 型・image/* のどれで書かれていても判定する", () => {
    for (const a of [".png,.jpg,.jpeg", "image/png", "image/*", "IMAGE/PNG, .jpg", ""]) assert.equal(acceptsFile(a, "/x/screenshot-1.png"), true, a);
    for (const a of [".jpg,.jpeg", "image/jpeg", "video/*"]) assert.equal(acceptsFile(a, "/x/screenshot-1.png"), false, a);
    assert.equal(acceptsFile("image/jpeg", "/x/a.JPG"), true);
  });

  it("accept が MIME 型の欄にも入れる", async () => {
    const page = await browser.newPage();
    await page.setContent(block("小さなプロモーション タイル", "small", []).replace('accept=".png,.jpg,.jpeg"', 'accept="image/png"'));
    const plan = planImages(await findImageFields(page), files).find((p) => p.kind === "promoSmall")!;
    assert.ok(!("skip" in plan), JSON.stringify(plan));
  });

  it("欄のまわりの文字で種類を見分け、今ある画像の数を数える", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(2));
    const fields = await findImageFields(page);
    assert.deepEqual(
      fields.map((f) => [f.kind, f.existing]),
      [["icon", 1], ["screenshot", 2], ["promoSmall", 0], ["marquee", 1]],
    );
  });

  it("欄のすぐそばに種類の言葉がある枠(「ここにアイコンをドロップ」)でも、外側にある今ある画像を数える", async () => {
    const page = await browser.newPage();
    // 本物のアイコンの枠: 欄のそばの「ここにアイコンをドロップ」と、外側の今ある画像・「画像を削除 ショップ アイコン」
    await page.setContent(`<div class="section">
      <div class="block"><div class="images"><div role="button" aria-label="画像を削除 ショップ アイコン">×</div></div>
        <div class="drop"><div>ここにアイコンをドロップ</div><input type="file" accept=".png"></div></div>
      ${block("スクリーンショット", "shots", ["スクリーンショット 1"])}
    </div>`);
    const fields = await findImageFields(page);
    assert.deepEqual(fields.map((f) => [f.kind, f.existing]), [["icon", 1], ["screenshot", 1]]);
    const icon = planImages(fields, files).find((p) => p.kind === "icon")!;
    assert.ok("skip" in icon && /空きが 0 枠/.test(icon.skip), JSON.stringify(icon));
  });

  it("空きの無い枠には入れない(古い画像を消すのは人)", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(2));
    const plans = planImages(await findImageFields(page), files);
    const by = Object.fromEntries(plans.map((p) => [p.kind, "skip" in p ? p.skip : "入れる"]));
    assert.match(by.icon, /今 1 枚あり、空きが 0 枠/);
    assert.match(by.screenshot, /今 2 枚あり、空きが 3 枠/);
    assert.equal(by.promoSmall, "入れる");
    assert.match(by.marquee, /空きが 0 枠/);
  });

  it("見分けられない欄・2 つある欄には入れない", async () => {
    const page = await browser.newPage();
    await page.setContent(`<div>スクリーンショット と マーキー<input type="file"></div>${block("小さなプロモーション タイル", "a", [])}${block("小さなプロモーション タイル", "b", [])}`);
    const fields = await findImageFields(page);
    assert.equal(fields[0].kind, null);
    const by = Object.fromEntries(planImages(fields, files).map((p) => [p.kind, "skip" in p ? p.skip : "入れる"]));
    assert.equal(by.screenshot, "欄が見つからない");
    assert.match(by.promoSmall, /欄が 2 つある/);
  });

  it("空いていれば 1 枚ずつ順に入れ、作り直された欄も探し直す。ボタンは押さない", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(0));
    const n = await uploadImages(page, "screenshot", files.screenshot, 10_000);
    assert.equal(n, 5);
    assert.deepEqual(await page.evaluate("window.uploaded"), [1, 2, 3, 4, 5].map((i) => `shots:screenshot-${i}.png`));
    assert.equal((await findImageFields(page)).find((f) => f.kind === "screenshot")!.existing, 5);
    assert.equal(await page.evaluate("window.saved ?? false"), false);
  });

  it("入れる直前に空きが足りなくなっていたら、入れずに止める", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(1));
    await assert.rejects(uploadImages(page, "screenshot", files.screenshot, 1000), /今 1 枚あり、空きが 4 枠で、残りの 5 枚が入りません/);
    await assert.rejects(uploadImages(page, "icon", files.icon, 1000), /空きが 0 枠/);
    assert.deepEqual(await page.evaluate("window.uploaded"), []);
  });

  it("入れても画像が増えなければ、止めて理由を返す", async () => {
    const page = await browser.newPage();
    await page.setContent(`${block("小さなプロモーション タイル", "small", [])}`);
    await assert.rejects(uploadImages(page, "promoSmall", files.promoSmall, 1000), /画面の画像が増えませんでした/);
  });

  it("--replace: 空きが無くても、消してから入れる計画にする", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(5));
    const plans = planImages(await findImageFields(page), files, true);
    assert.ok(plans.every((p) => !("skip" in p)), JSON.stringify(plans));
  });

  it("--replace: 枠の中の「画像を削除」だけを 1 つずつ押して全部消し、そのあと 5 枚を入れる。ほかの削除・保存は押さない", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(5) + `<div class="other"><div role="button" aria-label="画像を削除 ほかの場所" onclick="window.otherDeleted = true">×</div></div>`);
    assert.equal(await deleteImages(page, "screenshot", false, 2000), 5);
    assert.equal(((await page.evaluate("window.deleted")) as string[]).length, 5);
    assert.equal(await page.evaluate("window.otherDeleted ?? false"), false);
    assert.equal(await uploadImages(page, "screenshot", files.screenshot, 10_000), 5);
    assert.equal((await findImageFields(page)).find((f) => f.kind === "screenshot")!.existing, 5);
    // ほかの枠は消していない
    assert.equal((await findImageFields(page)).find((f) => f.kind === "icon")!.existing, 1);
    assert.equal(await page.evaluate("window.saved ?? false"), false);
  });

  it("--replace: 「画像を削除」を押しても画像が減らなければ(確かめの画面など)、止める", async () => {
    const page = await browser.newPage();
    await page.setContent(block("小さなプロモーション タイル", "small", ["プロモーション タイル（小）"]).replace(/onclick="[^"]*"/, 'onclick="window.asked = true"'));
    await assert.rejects(deleteImages(page, "promoSmall", true, 1000), /画面の画像が減りませんでした/);
    assert.equal(await page.evaluate("window.asked ?? false"), true);
  });

  it("印の無い削除のボタンや、ほかのボタンは、削除として押さない", async () => {
    const page = await browser.newPage();
    await page.setContent(`<div role="button" aria-label="画像を削除 なにか" onclick="window.x = true">×</div><button data-loc-store-delete="0" onclick="window.y = true">審査のため送信</button>`);
    await assert.rejects(clickDeleteImage(page.locator("[role=button]"), "t"), /のほかは押しません/);
    await assert.rejects(clickDeleteImage(page.locator("button"), "t"), /のほかは押しません/);
    assert.equal(await page.evaluate("(window.x ?? false) || (window.y ?? false)"), false);
  });

  // 本物と同じく、「画像を削除 …」を押すと、見出し「画像を削除」・「キャンセル」「削除」のダイアログが出て、「削除」で消える
  const DIALOG_HTML = (title = "画像を削除") => `${block("スクリーンショット", "shots", ["スクリーンショット 1", "スクリーンショット 2"]).replace(
    /onclick="[^"]*"/g,
    `onclick="window.pending = this.closest('.img'); document.getElementById('dlg').hidden = false"`,
  )}
  <div id="dlg" role="dialog" aria-modal="true" hidden><h2>${title}</h2><p>この画像を削除してもよろしいですか？この操作は元に戻せません。</p>
    <button onclick="document.getElementById('dlg').hidden = true; window.cancelled = true">キャンセル</button>
    <button onclick="window.pending.remove(); document.getElementById('dlg').hidden = true; (window.confirms ||= 0); window.confirms++">削除</button></div>
  <button onclick="window.saved = true">下書きとして保存する</button>`;

  it("確かめのダイアログ: y と答えたとき(confirmed)だけ「削除」を押し、全部消す", async () => {
    const page = await browser.newPage();
    await page.setContent(DIALOG_HTML());
    assert.equal(await deleteImages(page, "screenshot", true, 3000), 2);
    assert.equal(await page.evaluate("window.confirms"), 2);
    assert.equal(await page.evaluate("window.cancelled ?? false"), false);
    assert.equal(await page.evaluate("window.saved ?? false"), false);
  });

  it("確かめのダイアログ: 答えが無いとき(confirmed でない)は「削除」を押さずに止める", async () => {
    const page = await browser.newPage();
    await page.setContent(DIALOG_HTML());
    await assert.rejects(deleteImages(page, "screenshot", false, 3000), /押さずに止めます/);
    assert.equal(await page.evaluate("window.confirms ?? 0"), 0);
    assert.equal((await findImageFields(page)).find((f) => f.kind === "screenshot")!.existing, 2);
  });

  it("確かめのダイアログ: 見出しが「画像を削除」でなければ押さない", async () => {
    const page = await browser.newPage();
    await page.setContent(DIALOG_HTML("アイテムを削除"));
    await assert.rejects(deleteImages(page, "screenshot", true, 2000), /のダイアログの「削除」のボタンのほかは押しません/);
    assert.equal(await page.evaluate("window.confirms ?? 0"), 0);
  });

  it("「画像を削除」が画像にマウスを載せたときだけ出る画面でも、マウスを載せてから押す", async () => {
    const page = await browser.newPage();
    // 本物と同じく、削除のボタンは画像の上にマウスがあるときだけ見える
    await page.setContent(`<style>.img [role=button]{display:none}.img:hover [role=button]{display:block}.img{width:100px;height:60px}</style>${block("小さなプロモーション タイル", "small", ["プロモーション タイル（小）"])}`);
    // 画像が入っていれば、マウスを載せるとボタンが出るので、今ある画像に数えて消す
    assert.equal((await findImageFields(page)).find((f) => f.kind === "promoSmall")!.existing, 1);
    assert.equal(await deleteImages(page, "promoSmall", false, 3000), 1);
    assert.deepEqual(await page.evaluate("window.deleted"), ["画像を削除 プロモーション タイル（小）"]);
    assert.equal(await page.locator("[data-loc-store-hover]").count(), 0);
  });

  it("画像の無い枠に見えない形で残った「画像を削除」(マウスを載せても出ない)は、今ある画像に数えない(消さずにそのまま入れる)", async () => {
    const page = await browser.newPage();
    // 本物のダッシュボードと同じく、空の枠にも「画像を削除」が visibility:hidden で残っている
    await page.setContent(`<style>.empty [role=button]{visibility:hidden}</style>${block("マーキー プロモーション タイル", "marquee empty", ["マーキー プロモーション タイル"])}`);
    const fields = await findImageFields(page);
    assert.equal(fields[0].existing, 0);
    assert.equal(await page.locator("[data-loc-store-delete]").count(), 0);
    assert.equal(await deleteImages(page, "marquee", true, 1000), 0);
    const plan = planImages(fields, files, true).find((p) => p.kind === "marquee")!;
    assert.ok(!("skip" in plan), JSON.stringify(plan));
  });

  it("どうしても出ないときは、押さずに、表示の状態を出して止める", async () => {
    const page = await browser.newPage();
    await page.setContent(`<style>.img [role=button]{visibility:hidden}.img{width:100px;height:60px}</style>${block("小さなプロモーション タイル", "small", ["プロモーション タイル（小）"])}`);
    await page.locator(".img [role=button]").evaluate((e) => e.setAttribute("data-loc-store-delete", "0"));
    await assert.rejects(clickDeleteImage(page.locator(".img [role=button]"), "t"), /ボタンが出ませんでした。調べるための情報:[^]*visibility=hidden/);
    assert.equal(await page.evaluate("window.deleted ?? null"), null);
  });

  it("マウスを載せたときだけ出る「画像を削除」と、背後をふさぐ確かめのダイアログが重なっても、「削除」を押してから数え直す", async () => {
    const page = await browser.newPage();
    // 削除のボタンは画像に載せたときだけ出る。押すと、画面全体を覆うダイアログが出て、背後にマウスを載せられなくなる
    await page.setContent(`<style>.img [role=button]{visibility:hidden}.img:hover [role=button]{visibility:visible}.img{width:100px;height:60px}
      #veil{position:fixed;inset:0;background:rgba(0,0,0,.3)} body.modal .img [role=button]{visibility:hidden !important}</style>
      ${block("小さなプロモーション タイル", "small", ["プロモーション タイル（小）"]).replace(/onclick="[^"]*"/, `onclick="window.pending = this.closest('.img'); document.getElementById('veil').hidden = false; document.body.classList.add('modal')"`)}
      <div id="veil" hidden><div role="dialog" aria-modal="true"><h2>画像を削除</h2><p>この操作は元に戻せません。</p>
        <button onclick="document.getElementById('veil').hidden = true; document.body.classList.remove('modal')">キャンセル</button>
        <button onclick="window.pending.remove(); document.getElementById('veil').hidden = true; document.body.classList.remove('modal'); window.confirms = (window.confirms ?? 0) + 1">削除</button></div></div>`);
    assert.equal(await deleteImages(page, "promoSmall", true, 5000), 1);
    assert.equal(await page.evaluate("window.confirms ?? 0"), 1);
    assert.equal(await page.locator(".small .img").count(), 0);
  });

  it("同じ種類の欄が 2 つあり、枠に隠れた「画像を削除」があっても、見分けで止まらず、その種類は入れない", async () => {
    const page = await browser.newPage();
    await page.setContent(`<style>[role=button]{visibility:hidden}</style>
      <div class="block"><div class="title">小さなプロモーション タイル</div>
        <div class="img"><div role="button" aria-label="画像を削除 プロモーション タイル（小）">×</div></div>
        <input type="file" accept=".png"><input type="file" accept=".png"></div>`);
    const started = Date.now();
    const fields = await findImageFields(page);
    assert.ok(Date.now() - started < 5000);
    const plan = planImages(fields, files).find((p) => p.kind === "promoSmall")!;
    assert.ok("skip" in plan && /2 つある/.test(plan.skip), JSON.stringify(plan));
  });
});

describe("スクリーンショットの欄が、ローカライズ版と全言語向けに分かれている画面(2026-12)", () => {
  let browser: Browser;
  const ja = storeImageFiles(EXT);
  const en = storeImageFiles(EXT, "en");
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("入れる区分は、日本語が日本語のローカライズ版、英語が全言語向け(日本語以外の言語の人に英語が出る)", () => {
    assert.equal(targetScope("ja"), "localized");
    assert.equal(targetScope("en"), "global");
  });

  it("韓国語は、韓国語の 5 枚をローカライズ版の欄にだけ入れる(全言語向けの英語の画像は消さない)", async () => {
    const ko = storeImageFiles(EXT, "ko");
    assert.deepEqual(ko.screenshot.map((f) => path.relative(EXT, f).replace(/\\/g, "/")), [1, 2, 3, 4, 5].map((n) => `store/ko/screenshot-${n}.png`));
    assert.equal(targetScope("ko"), "localized");
    const page = await browser.newPage();
    await page.setContent(HTML_SCOPED(0, 5));
    assert.equal(await uploadImages(page, "screenshot", ko.screenshot, 10_000, targetScope("ko")), 5);
    assert.deepEqual(await page.evaluate("window.uploaded"), [1, 2, 3, 4, 5].map((i) => `local:screenshot-${i}.png`));
    assert.equal((await findImageFields(page, "global")).find((f) => f.kind === "screenshot")!.existing, 5);
    await page.close();
  });

  it("日本語はローカライズ版の欄だけを見て、入れる(全言語向けの画像は消さない)", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML_SCOPED(2, 5));
    const shots = (await findImageFields(page, "localized")).filter((f) => f.kind === "screenshot");
    assert.deepEqual(shots.map((f) => [f.scope, f.existing]), [["localized", 2]]);
    const plan = planImages(await findImageFields(page, "localized"), ja, true).find((p) => p.kind === "screenshot")!;
    assert.ok(!("skip" in plan), JSON.stringify(plan));
    assert.equal(await deleteImages(page, "screenshot", false, 2000, "localized"), 2);
    assert.equal(await uploadImages(page, "screenshot", ja.screenshot, 10_000, "localized"), 5);
    assert.deepEqual(await page.evaluate("window.uploaded"), [1, 2, 3, 4, 5].map((i) => `local:screenshot-${i}.png`));
    assert.equal((await findImageFields(page, "global")).find((f) => f.kind === "screenshot")!.existing, 5);
  });

  it("英語は全言語向けの欄だけを見て、入れる(ローカライズ版の欄には入れない)", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML_SCOPED(0, 5));
    const shots = (await findImageFields(page, "global")).filter((f) => f.kind === "screenshot");
    assert.deepEqual(shots.map((f) => [f.scope, f.existing]), [["global", 5]]);
    assert.ok(planImages(await findImageFields(page, "global"), en, true).find((p) => p.kind === "screenshot" && !("skip" in p)));
    assert.equal(await deleteImages(page, "screenshot", false, 2000, "global"), 5);
    assert.equal(await uploadImages(page, "screenshot", en.screenshot, 10_000, "global"), 5);
    assert.deepEqual(await page.evaluate("window.uploaded"), [1, 2, 3, 4, 5].map((i) => `global:screenshot-${i}.png`));
  });

  it("区分のある画面で、入れる区分の欄が無ければ、もう一方の区分には入れない", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML_SCOPED(0, 5).replace(/<section><h3>ローカライズ版アセット[^]*?<\/section>/, ""));
    const plan = planImages(await findImageFields(page, "localized"), ja).find((p) => p.kind === "screenshot")!;
    assert.deepEqual(plan, { kind: "screenshot", skip: "欄が見つからない" });
  });

  it("区分の見出しが無い画面(前の画面)では、言語によらず 1 つの欄に入れる", async () => {
    const page = await browser.newPage();
    await page.setContent(HTML(0));
    const shots = (await findImageFields(page, "localized")).filter((f) => f.kind === "screenshot");
    assert.deepEqual(shots.map((f) => f.scope), [null]);
  });
});
