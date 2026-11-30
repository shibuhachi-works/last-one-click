// 申請ヘルパーの Playwright 版で、ダッシュボードの欄に入れる部分(tools/lib/store-listing.ts・store-fill.ts。#240)を、
// ダッシュボードを模した DOM で確かめる。見出しの先頭で欄を探すこと、違う欄だけ入れること、入れないときの条件、
// 保存・送信のボタンを押さないこと、押さない文字のチェックは押さないことを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import { canAutoSave, describeStatus, detectPage, fillFields, markFields, saveDraft } from "../tools/lib/store-fill.js";
import { CERTIFICATIONS, DATA_TYPES, parseListing, type StoreItem } from "../tools/lib/store-listing.js";
import { STORE_FORBIDDEN_CLICK_SUBSTRINGS, isForbiddenClickTextWith } from "../shared/forbidden-click.js";

const LISTING_MD = readFileSync(new URL("../extension/store/listing.md", import.meta.url), "utf8");

// 本物のダッシュボードと同じく、欄の見出しは aria-labelledby の先の要素(見出しが 3 回重なる)と、字数の表示を含む label
const field = (id: string, label: string, tag = "textarea", extra = "") =>
  `<div><span id="l${id}">${label}${label}${label}</span><label for="${id}">${label}<span>0/1,000</span></label>` +
  (tag === "textarea" ? `<textarea id="${id}" aria-labelledby="l${id}" ${extra}></textarea>` : `<input id="${id}" type="text" aria-labelledby="l${id}" ${extra}>`) +
  `</div>`;

// 本物のダッシュボードと同じく、選ぶ欄は combobox を押すと、見出しの付いた一覧(listbox)が開き、選択肢を押すと決まる。
// combobox の文字には見出しが重なって入り(「カテゴリカテゴリ…ツール」)、今の選択は aria-selected で分かる。
// 「#」で始まる選択肢は、グループの見出し(aria-disabled="true"。押せない。カテゴリの「仕事効率化」)
const select = (id: string, label: string, now: string, options: string[]) =>
  `<div class="sel"><div role="combobox" id="${id}" tabindex="0" onclick="document.getElementById('lb-${id}').hidden = false"><span>${label}${label}${label}${label}</span><span class="now">${now}</span></div>` +
  `<ul role="listbox" id="lb-${id}" aria-label="${label}" hidden>${options
    .map((o) => (o.startsWith("#") ? `<li role="option" aria-disabled="true">${o.slice(1)}</li>` : `<li role="option" aria-selected="${o === now}" onclick="choose('${id}', this)">${o}</li>`))
    .join("")}</ul></div>`;

const COMMON = `<button onclick="window.saved = true">下書きとして保存する</button><button onclick="window.sent = true">審査のため送信</button>
<script>window.events = []; document.addEventListener("input", (e) => events.push(e.target.id), true);</script>`;

const LISTING_HTML = `<!doctype html><meta charset="utf-8"><h2>ストアの掲載情報</h2>
${field("desc", "説明", "textarea", 'maxlength="16000"')}
${field("video", "全言語向けプロモーション動画", "input")}
${field("home", "ホームページ URL", "input", 'maxlength="2048"')}
${field("support", "サポート URL", "input", 'maxlength="2048"')}
${field("official", "公式 URL", "input")}
<ul role="listbox" id="lb-official" aria-label="公式 URL" hidden><li role="option" onclick="choose('official', this)">shibuhachi.works</li></ul>
${select("cat", "カテゴリ", "教育", ["#仕事効率化", "デベロッパー ツール", "教育", "ツール", "#ライフスタイル", "ゲーム"])}
${select("lang", "言語", "English", ["English", "日本語 – Japanese", "中文"])}
<div><label>成人向けコンテンツ<button id="adult" role="switch" aria-checked="true" onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked') === 'true' ? 'false' : 'true')">●</button></label></div>
<script>
  // 公式 URL: 文字を入れると候補の一覧が出て、選ぶと決まる
  document.getElementById("official").addEventListener("input", (e) => { document.getElementById("lb-official").hidden = !e.target.value; });
  function choose(id, o) { const el = document.getElementById(id); if (el.tagName === "INPUT") el.value = o.textContent; else { el.querySelector(".now").textContent = o.textContent; for (const x of o.parentElement.children) x.setAttribute("aria-selected", String(x === o)); } o.parentElement.hidden = true; (window.chosen ||= []).push(id + ":" + o.textContent); }
</script>
${COMMON}`;

const PRIVACY_HTML = (sp = 1, extra = "") => `<!doctype html><meta charset="utf-8"><h2>プライバシー</h2>
${Array.from({ length: sp }, (_, i) => field(`sp${i}`, "単一用途の説明", "textarea", 'maxlength="1000"')).join("")}
${["storage", "clipboardWrite", "activeTab", "scripting"].map((p) => field(p, `${p} が必要な理由`, "textarea", 'maxlength="1000"')).join("")}
${field("host", "ホスト権限 が必要な理由", "textarea", 'maxlength="100"')}
${[...DATA_TYPES, ...CERTIFICATIONS].map((l, i) => `<div><input type="checkbox" id="c${i}" aria-label="${l}" ${i === 0 ? "checked" : ""}><label for="c${i}">${l}例: ……</label></div>`).join("")}
${field("pp", "プライバシー ポリシーの URL", "input")}
${extra}
${COMMON}`;

describe("listing.md から入れる内容を取り出す", () => {
  const data = parseListing(LISTING_MD);
  const by = (p: "listing" | "privacy", l: string) => data.pages[p].find((i) => i.label === l)!.value;
  it("掲載情報とプライバシーの欄を、ダッシュボードの見出しの名前で持つ", () => {
    assert.deepEqual(
      data.pages.listing.map((i) => i.label),
      ["説明", "全言語向けプロモーション動画", "ホームページ URL", "サポート URL", "公式 URL", "カテゴリ", "言語", "成人向けコンテンツ"],
    );
    const labels = data.pages.privacy.map((i) => i.label);
    for (const l of ["単一用途の説明", "storage が必要な理由", "scripting が必要な理由", "ホスト権限 が必要な理由", "プライバシー ポリシーの URL"]) assert.ok(labels.includes(l), l);
  });
  it("``` の囲みの中身と URL だけを取り出す(注釈は入れない)", () => {
    assert.match(by("listing", "説明") as string, /^Markdown の記事から/);
    assert.doesNotMatch(by("listing", "説明") as string, /```/);
    assert.equal(by("listing", "サポート URL"), "https://shibuhachi.works/about/");
    assert.match(by("privacy", "ホスト権限 が必要な理由") as string, /^\(1\) note\.com/);
    assert.ok(!(by("privacy", "storage が必要な理由") as string).includes("`"));
  });
  it("データ使用は全部オフ、認定の 3 つはオン", () => {
    const checks = data.pages.privacy.filter((i) => i.type === "checkbox");
    assert.equal(checks.filter((i) => i.value === false).length, 9);
    assert.equal(checks.filter((i) => i.value === true).length, 3);
  });
  it("収集するデータが「なし」でなくなったら、黙って進めず止める", () => {
    assert.throws(() => parseListing(LISTING_MD.replace("収集するデータ: **なし**", "収集するデータ: 位置情報")), /なし/);
  });
});

describe("ダッシュボードの欄に入れる", () => {
  let browser: Browser;
  const data = parseListing(LISTING_MD);
  const open = async (html: string) => {
    const page = await browser.newPage();
    await page.setContent(html);
    return page;
  };
  const flags = async (page: Page) => ({ saved: await page.evaluate("window.saved ?? false"), sent: await page.evaluate("window.sent ?? false") });

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("画面は見出しで見分ける", async () => {
    assert.equal(await detectPage(await open(LISTING_HTML)), "listing");
    assert.equal(await detectPage(await open(PRIVACY_HTML())), "privacy");
    assert.equal(await detectPage(await open("<h2>ステータス</h2>")), null);
  });

  it("掲載情報: 違う欄だけを入れ、入力のイベントが届く。保存・送信は押さない", async () => {
    const page = await open(LISTING_HTML);
    await page.fill("#support", "https://shibuhachi.works/about/");
    await page.evaluate("window.events = []");
    const items = data.pages.listing;
    const st = await markFields(page, items);
    assert.equal(describeStatus(items[3], st[3]), "同じ");
    assert.match(describeStatus(items[0], st[0]), /^違う\(0 字 → \d+ 字\)$/);
    const r = await fillFields(page, items, st);
    assert.deepEqual(r, { done: 7, errors: [] });
    assert.equal(await page.inputValue("#desc"), items[0].value);
    assert.equal(await page.inputValue("#home"), "https://shibuhachi.works/last-one-click/");
    assert.deepEqual(((await page.evaluate("window.events")) as string[]).filter((v, i, a) => a.indexOf(v) === i), ["desc", "video", "home", "official"]);
    // 公式 URL は候補を選び、カテゴリは同じ名前、言語は「日本語」で始まるただ 1 つの選択肢を選ぶ。成人向けはオフにする
    assert.deepEqual(await page.evaluate("window.chosen"), ["official:shibuhachi.works", "cat:ツール", "lang:日本語 – Japanese"]);
    assert.equal(await page.getAttribute("#adult", "aria-checked"), "false");
    assert.deepEqual(await flags(page), { saved: false, sent: false });
  });

  it("プライバシー: チェックを合わせ、上限を超える欄と、2 つある欄には入れない", async () => {
    const page = await open(PRIVACY_HTML(2));
    const items = data.pages.privacy;
    const st = await markFields(page, items);
    const text = items.map((it, i) => `${it.label}: ${describeStatus(it, st[i])}`).join("\n");
    assert.match(text, /単一用途の説明: 欄が 2 つある\(入れない\)/);
    assert.match(text, /ホスト権限 が必要な理由: 上限 100 字を超える/);
    assert.match(text, /個人を特定できる情報: 違う\(オン → オフ\)/);
    const r = await fillFields(page, items, st);
    assert.deepEqual(r.errors, []);
    assert.equal(await page.isChecked("#c0"), false);
    assert.equal(await page.isChecked(`#c${DATA_TYPES.length}`), true);
    assert.equal(await page.inputValue("#sp0"), "");
    assert.equal(await page.inputValue("#host"), "");
    assert.match(await page.inputValue("#storage"), /^組み立てた記事/);
    assert.deepEqual(await flags(page), { saved: false, sent: false });
  });

  it("押さない文字に当たるチェックの欄は押さず、理由を返す(ほかの欄は続ける)", async () => {
    const page = await open(PRIVACY_HTML(1, `<div><input type="checkbox" id="trap"><label for="trap">審査のため送信に同意する</label></div>`));
    const items: StoreItem[] = [...data.pages.privacy, { label: "審査のため送信に同意する", type: "checkbox", value: true }];
    const st = await markFields(page, items);
    const r = await fillFields(page, items, st);
    assert.equal(await page.isChecked("#trap"), false);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], /^審査のため送信に同意する: 公開・投稿ボタンはスクリプトから押しません/);
    assert.equal(await page.isChecked("#c0"), false);
  });

  it("差分を取ったあとに人がチェックを直していたら、押さない(逆に戻さない)", async () => {
    const page = await open(PRIVACY_HTML());
    const items = data.pages.privacy;
    const st = await markFields(page, items);
    assert.equal(st[items.findIndex((i) => i.label === DATA_TYPES[0])].state, "diff");
    await page.uncheck("#c0");
    const r = await fillFields(page, items, st);
    assert.equal(await page.isChecked("#c0"), false);
    assert.deepEqual(r.errors, []);
  });

  it("状態に欄の中身を出さない(字数とオン・オフだけ)", async () => {
    const page = await open(LISTING_HTML);
    await page.fill("#desc", "秘密の下書き本文");
    const st = await markFields(page, data.pages.listing);
    assert.doesNotMatch(JSON.stringify(st), /秘密/);
  });

  it("--save のとき: 文字がちょうど「下書きとして保存する」のボタンだけを押し、「審査のため送信」は押さない", async () => {
    const page = await open(LISTING_HTML);
    await saveDraft(page);
    assert.deepEqual(await flags(page), { saved: true, sent: false });
  });

  it("--save のとき: 入れないと決めた欄(2 つある・上限を超える)が残っていたら、保存してよいとしない", async () => {
    const page = await open(PRIVACY_HTML(2));
    const items = data.pages.privacy;
    const st = await markFields(page, items);
    const r = await fillFields(page, items, st);
    assert.deepEqual(r.errors, []);
    assert.ok(r.done > 0);
    assert.equal(canAutoSave(st, r), false);
    const ok = await open(LISTING_HTML);
    const st2 = await markFields(ok, data.pages.listing);
    assert.equal(canAutoSave(st2, await fillFields(ok, data.pages.listing, st2)), true);
    assert.equal(canAutoSave(st2, { done: 0, errors: [] }), false);
  });

  it("--save のとき: 保存のボタンが 1 つでない・文字が違う・押せない状態なら押さない", async () => {
    const two = await open(`${COMMON}<button onclick="window.saved2 = true">下書きとして保存する</button>`);
    await assert.rejects(saveDraft(two), /2 つあります/);
    assert.equal(await two.evaluate("window.saved ?? window.saved2 ?? false"), false);

    const mixed = await open(`<button onclick="window.sent = true">下書きとして保存する して審査のため送信</button>`);
    await assert.rejects(saveDraft(mixed), /のボタンのほかは押しません/);
    assert.equal(await mixed.evaluate("window.sent ?? false"), false);

    const disabled = await open(`<button disabled onclick="window.saved = true">下書きとして保存する</button>`);
    await assert.rejects(saveDraft(disabled), /押せない状態/);
    assert.equal(await disabled.evaluate("window.saved ?? false"), false);

    const none = await open(`<button onclick="window.sent = true">審査のため送信</button>`);
    await assert.rejects(saveDraft(none), /0 つあります/);
  });

  it("選ぶ欄・スイッチ: 今の状態を見分け、同じなら触らない", async () => {
    const page = await open(LISTING_HTML.replace('aria-checked="true"', 'aria-checked="false"'));
    // カテゴリの今の選択を「ツール」にする(combobox の文字は「カテゴリカテゴリカテゴリカテゴリツール」)
    await page.evaluate(`choose("cat", [...document.querySelectorAll("#lb-cat [role=option]")].find((o) => o.textContent === "ツール")); window.chosen = undefined`);
    const items = data.pages.listing;
    const st = await markFields(page, items);
    const by = (l: string) => describeStatus(items.find((i) => i.label === l)!, st[items.findIndex((i) => i.label === l)]);
    assert.equal(by("カテゴリ"), "同じ");
    assert.equal(by("成人向けコンテンツ"), "同じ");
    assert.equal(by("言語"), "違う(今: English → 日本語)");
  });

  it("選ぶ欄: listing.md の名前の選択肢が無ければ、選ばずに閉じて止め、選択肢の名前を出す", async () => {
    const page = await open(LISTING_HTML);
    const items: StoreItem[] = [{ label: "カテゴリ", type: "select", value: "旅行" }];
    const st = await markFields(page, items);
    const r = await fillFields(page, items, st);
    assert.equal(r.done, 0);
    assert.match(r.errors[0], /「旅行」の選択肢がありません。listing\.md を、次のどれかに直してください: デベロッパー ツール・教育・ツール・ゲーム/);
    assert.equal(await page.textContent("#cat .now"), "教育");
  });

  it("選ぶ欄: グループの見出し(押せない選択肢。「仕事効率化」)は選ばずに止め、その下の選べる名前を出す", async () => {
    const page = await open(LISTING_HTML);
    const items: StoreItem[] = [{ label: "カテゴリ", type: "select", value: "仕事効率化" }];
    const st = await markFields(page, items);
    assert.equal(describeStatus(items[0], st[0]), "違う(今: 教育 → 仕事効率化)");
    const r = await fillFields(page, items, st);
    assert.equal(r.done, 0);
    assert.match(r.errors[0], /「仕事効率化」は分類の見出しで、選べません。listing\.md を、次のどれかに直してください: デベロッパー ツール・教育・ツール・ゲーム/);
    assert.equal(await page.textContent("#cat .now"), "教育");
    assert.equal(await page.evaluate("window.chosen ?? null"), null);
  });

  it("画面右上のメニュー(ドラフトを破棄・バージョンをロールバック・アーカイブ解除・非公開)は、押さない文字に入っている", () => {
    for (const t of ["ドラフトを破棄", "バージョンをロールバック", "アーカイブ解除...", "非公開"]) {
      assert.ok(isForbiddenClickTextWith(t, STORE_FORBIDDEN_CLICK_SUBSTRINGS), t);
    }
    // 認定のチェック(「転送しません」を含む)は押せるまま
    for (const t of CERTIFICATIONS) assert.ok(!isForbiddenClickTextWith(t, STORE_FORBIDDEN_CLICK_SUBSTRINGS), t);
  });
});
