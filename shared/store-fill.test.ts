// 申請ヘルパーの Playwright 版で、ダッシュボードの欄に入れる部分(tools/lib/store-listing.ts・store-fill.ts。#240)を、
// ダッシュボードを模した DOM で確かめる。見出しの先頭で欄を探すこと、違う欄だけ入れること、入れないときの条件、
// 保存・送信のボタンを押さないこと、押さない文字のチェックは押さないことを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import { canAutoSave, describeStatus, detectPage, fillFields, markFields, saveDraft } from "../tools/lib/store-fill.js";
import { CERTIFICATIONS, DATA_TYPES, parseListing, parseListingOther, type StoreItem } from "../tools/lib/store-listing.js";
import { STORE_FORBIDDEN_CLICK_SUBSTRINGS, isForbiddenClickTextWith } from "../shared/forbidden-click.js";
import { PassThrough } from "node:stream";
import { fillAll, fillPage, finish, runSteps, switchLanguage, waitEnter } from "../tools/lib/store-run.js";

const LISTING_MD = readFileSync(new URL("../extension/store/listing.md", import.meta.url), "utf8");
const LISTING_EN_MD = readFileSync(new URL("../extension/store/en/listing.md", import.meta.url), "utf8");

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

describe("en/listing.md から、英語の掲載情報に入れる内容を取り出す(#383)", () => {
  const data = parseListingOther(LISTING_EN_MD, "en");
  it("入れるのは「ストアの掲載情報」の「説明」だけ(プライバシーの画面は言語ごとでない)", () => {
    assert.deepEqual(data.pages.listing.map((i) => i.label), ["説明"]);
    assert.deepEqual(data.pages.privacy, []);
  });
  it("説明は ``` の囲みの中身(英語)だけ", () => {
    const v = data.pages.listing[0].value as string;
    assert.match(v, /^Write once in Markdown/);
    assert.doesNotMatch(v, /```|[\u3040-\u30ff]/);
  });
  it("説明に日本語(かな)が入っていたら、黙って進めず止める", () => {
    assert.throws(() => parseListingOther(LISTING_EN_MD.replace("Write once in Markdown", "マークダウンで Write once"), "en"), /日本語/);
  });
});

describe("fill --lang=en: 英語の説明を入れる(#383)", () => {
  let browser: Browser;
  const data = parseListingOther(LISTING_EN_MD, "en");
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });
  const open = async (now: string) => {
    const page = await browser.newPage();
    await page.setContent(LISTING_HTML);
    await page.fill("#desc", now);
    return page;
  };
  const run = (logs: string[], force = false) => ({ save: false, confirm: async () => {}, log: (t: string) => logs.push(t), lang: "en" as const, force });

  it("説明が空か英語なら、英語の説明を入れる。ほかの欄には触らない", async () => {
    for (const now of ["", "Old English description."]) {
      const page = await open(now);
      const logs: string[] = [];
      assert.equal(await fillPage(page, "listing", data, "en/listing.md", run(logs)), "unsaved");
      assert.equal(await page.inputValue("#desc"), data.pages.listing[0].value);
      assert.equal(await page.inputValue("#home"), "");
      assert.equal(await page.evaluate("window.sent"), undefined);
      await page.close();
    }
  });

  it("説明が日本語のままなら、言語の切り替え忘れと見て、何も入れずに止める", async () => {
    const page = await open("Markdown の記事から、note の下書きを作ります。");
    const logs: string[] = [];
    assert.equal(await fillPage(page, "listing", data, "en/listing.md", run(logs)), "refused");
    assert.equal(await page.inputValue("#desc"), "Markdown の記事から、note の下書きを作ります。");
    assert.match(logs.join("\n"), /日本語のまま[\s\S]*英語の欄/);
    await page.close();
  });

  it("--force なら、日本語のままでも入れる(English の欄が日本語の写しから始まったとき)", async () => {
    const page = await open("Markdown の記事から、note の下書きを作ります。");
    assert.equal(await fillPage(page, "listing", data, "en/listing.md", run([], true)), "unsaved");
    assert.equal(await page.inputValue("#desc"), data.pages.listing[0].value);
    await page.close();
  });

  it("日本語のとき(lang を付けないとき)は、今の説明が日本語でも止めない", async () => {
    const page = await open("古い説明です。");
    const ja = parseListing(LISTING_MD);
    const only = { pages: { listing: ja.pages.listing.slice(0, 1), privacy: [] } };
    assert.equal(await fillPage(page, "listing", only, "listing.md", { save: false, confirm: async () => {}, log: () => {} }), "unsaved");
    assert.match(await page.inputValue("#desc"), /^Markdown の記事から/);
    await page.close();
  });
});

describe("fill --lang=ko: 韓国語の説明を入れる", () => {
  const KO_MD = readFileSync(new URL("../extension/store/ko/listing.md", import.meta.url), "utf8");
  const ko = parseListingOther(KO_MD, "ko");
  let browser: Browser;
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });
  // 「編集中の言語」を選ぶと、説明がその言語のものに変わる画面。韓国語の説明は、初めは空
  const open = async (options: string[]) => {
    const page = await browser.newPage();
    await page.setContent(
      LISTING_HTML.replace(select("lang", "言語", "English", ["English", "日本語 – Japanese", "中文"]), select("lang", "言語", "日本語 – ja", options))
        .replace('<button onclick="window.saved = true">', '<button disabled onclick="window.saved = true">')
        .replace("function choose(id, o) {", "function choose(id, o) { if (id === 'lang') document.getElementById('desc').value = o.textContent.startsWith('韓国語') ? '' : 'ブラウザの拡張'; "),
    );
    await page.evaluate("document.getElementById('desc').value = 'ブラウザの拡張'");
    return page;
  };

  it("韓国語の説明だけを取り出す。かなが入っている・ハングルが無いものは止める", () => {
    assert.deepEqual(ko.pages.listing.map((i) => i.label), ["説明"]);
    assert.deepEqual(ko.pages.privacy, []);
    assert.throws(() => parseListingOther(KO_MD.replace("Markdown으로", "マークダウン"), "ko"), /ko\/listing\.md.*日本語/);
    assert.throws(() => parseListingOther(LISTING_EN_MD, "ko"), /韓国語/);
  });

  it("編集中の言語を韓国語に切り替えてから、韓国語の説明を入れる", async () => {
    const page = await open(["日本語 – ja", "英語 – en （デフォルト）", "韓国語 – ko"]);
    const logs: string[] = [];
    const log = (t: string) => logs.push(t);
    assert.equal(await switchLanguage(page, "ko", log, 500), true);
    assert.deepEqual(await page.evaluate("window.chosen"), ["lang:韓国語 – ko"]);
    assert.equal(await fillPage(page, "listing", ko, "ko/listing.md", { save: false, confirm: async () => {}, log, lang: "ko" }), "unsaved");
    assert.equal(await page.inputValue("#desc"), ko.pages.listing[0].value);
    assert.equal(await page.evaluate("window.sent"), undefined);
    await page.close();
  });

  it("画面を開いた直後だけ保存のボタンが押せても、押せなくなるのを待って切り替える。押せるままなら切り替えずに止める", async () => {
    for (const settles of [true, false]) {
      const page = await open(["日本語 – ja", "韓国語 – ko"]);
      await page.evaluate(`{ const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "下書きとして保存する"); b.disabled = false; ${settles ? "setTimeout(() => { b.disabled = true; }, 700);" : ""} }`);
      const logs: string[] = [];
      assert.equal(await switchLanguage(page, "ko", (t) => logs.push(t), 2000), settles);
      assert.match(logs.join("\n"), settles ? /「韓国語」に切り替えました/ : /保存していない変更がある/);
      assert.equal(await page.inputValue("#desc"), settles ? "" : "ブラウザの拡張");
      await page.close();
    }
  });

  it("一覧に韓国語が無ければ、何も入れずに false。ZIP を確かめるよう知らせる", async () => {
    const page = await open(["日本語 – ja", "英語 – en （デフォルト）"]);
    const logs: string[] = [];
    assert.equal(await switchLanguage(page, "ko", (t) => logs.push(t), 500), false);
    assert.equal(await page.inputValue("#desc"), "ブラウザの拡張");
    assert.match(logs.join("\n"), /「韓国語」が一覧に無ければ[\s\S]*v0\.2\.6 から/);
    await page.close();
  });

  it("説明が日本語のままなら、切り替え忘れと見て、何も入れずに止める", async () => {
    const page = await open(["日本語 – ja", "韓国語 – ko"]);
    const logs: string[] = [];
    assert.equal(await fillPage(page, "listing", ko, "ko/listing.md", { save: false, confirm: async () => {}, log: (t) => logs.push(t), lang: "ko" }), "refused");
    assert.equal(await page.inputValue("#desc"), "ブラウザの拡張");
    assert.match(logs.join("\n"), /韓国語になっているか/);
    await page.close();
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

describe("fill --all: 掲載情報 → プライバシーの順に、同じタブで画面を移りながら入れる", () => {
  let browser: Browser;
  const data = parseListing(LISTING_MD);
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });
  // 本物の chrome.google.com はテストの Chromium で開けない環境があるので、見本の URL を使い、画面の URL の作り方を差し替える
  const BASE = "https://dashboard.test/webstore/devconsole/p/i/edit";
  const toUrl = (url: string, kind: string) => (url.startsWith(`${BASE}/`) ? `${BASE}/${kind}` : null);
  // 本物のダッシュボードの代わりに、/edit/listing・/edit/privacy の URL へ見本の画面を返す。
  // 保存のボタンを押した画面は、sessionStorage に記録する(画面を移っても残る)。送信のボタンは、押したら記録する
  const dashboard = async (listingHtml: string, privacyHtml: string, start = "listing", otherHtml = `<!doctype html><meta charset="utf-8"><h2>ステータス</h2>`) => {
    const page = await browser.newPage();
    const record = `<script>document.addEventListener("click", (e) => { const t = e.target.textContent; if (t === "下書きとして保存する") { sessionStorage.setItem("saved", (sessionStorage.getItem("saved") ?? "") + location.pathname.split("/").pop() + ";"); if (!document.querySelector("[data-save-fails]")) setTimeout(() => { e.target.disabled = true; }, 300); } if (t === "審査のため送信") sessionStorage.setItem("sent", "1"); }, true);</script>`;
    // data-save-slow の画面: 本物のダッシュボードのように、押すとすぐボタンを押せなくし、保存は少し遅れて届く通信で終わる
    const slow = `<script>document.addEventListener("click", (e) => { if (e.target.textContent !== "下書きとして保存する" || !document.querySelector("[data-save-slow]")) return; e.target.disabled = true; const k = location.pathname.split("/").pop(); fetch("${BASE}/save", { method: "POST" }).then(() => sessionStorage.setItem("committed", (sessionStorage.getItem("committed") ?? "") + k + ";")); }, true);</script>`;
    await page.route(`${BASE}/**`, async (route) => {
      const kind = new URL(route.request().url()).pathname.split("/").pop();
      if (kind === "save") {
        await new Promise((r) => setTimeout(r, 800));
        return route.fulfill({ contentType: "text/plain", body: "ok" });
      }
      route.fulfill({ contentType: "text/html; charset=utf-8", body: (kind === "privacy" ? privacyHtml : kind === "listing" ? listingHtml : otherHtml) + record + slow });
    });
    await page.goto(`${BASE}/${start}`);
    return page;
  };
  const PRIVACY_OK = PRIVACY_HTML().replace('maxlength="100"', 'maxlength="1000"');
  const run = (logs: string[]) => ({ save: true, confirm: async () => {}, log: (t: string) => logs.push(t), saveWaitMs: 2000, langWaitMs: 300 });
  // 2026-12 の画面: 「言語」は編集中の言語。選ぶと、説明がその言語のものに変わる。lang は始めの編集中の言語
  const bilingual = (lang: string) =>
    LISTING_HTML.replace(select("lang", "言語", "English", ["English", "日本語 – Japanese", "中文"]), select("lang", "言語", lang, ["日本語 – ja （デフォルト）", "英語 – en"])).replace(
      "function choose(id, o) {",
      "function choose(id, o) { if (id === 'lang') document.getElementById('desc').value = o.textContent.startsWith('英語') ? 'An extension' : 'ブラウザの拡張'; ",
    );
  // 保存していない変更が無い状態で始め、欄に入れると「下書きとして保存する」が押せるようになる
  const clean = (html: string) =>
    html.replace('<button onclick="window.saved = true">', '<button disabled onclick="window.saved = true">') +
    `<script>document.addEventListener("input", () => document.querySelectorAll("button").forEach((b) => { b.disabled = false; }), true);</script>`;
  // 編集中の言語がもう日本語の画面(切り替えずに入れる)
  const LISTING_JA = bilingual("日本語 – ja （デフォルト）");
  const LANG_JA = select("lang", "言語", "日本語 – ja （デフォルト）", ["日本語 – ja （デフォルト）", "英語 – en"]);

  it("編集中の言語が英語なら、日本語に切り替えてから入れる(英語の説明を日本語で上書きしない)", async () => {
    const page = await dashboard(clean(bilingual("英語 – en")), PRIVACY_OK);
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl), true);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), "listing;privacy;");
    assert.match(logs.join("\n"), /編集中の言語を「日本語」に切り替えました[\s\S]*画面: ストアの掲載情報/);
  });

  it("画面を 1 つだけ選べる(submit は、掲載情報を全部入れてからプライバシーに移る)", async () => {
    const page = await dashboard(clean(LISTING_JA), PRIVACY_OK);
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl, ["listing"]), true);
    assert.equal(page.url(), `${BASE}/listing`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), "listing;");
    assert.match(logs.join("\n"), /「ストアの掲載情報」の画面は、listing\.md と同じになりました/);
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl, ["privacy"]), true);
    assert.equal(page.url(), `${BASE}/privacy`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), "listing;privacy;");
  });

  it("英語のままで保存していない変更があれば、切り替えずに止め、何も入れない", async () => {
    const page = await dashboard(bilingual("英語 – en"), PRIVACY_OK);
    await page.locator("#desc").fill("An extension (edited)");
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl), false);
    assert.equal(await page.locator("#desc").inputValue(), "An extension (edited)");
    assert.equal(page.url(), `${BASE}/listing`);
    assert.match(logs.join("\n"), /保存していない変更がある[\s\S]*「プライバシー」の画面には移らずに止めました/);
  });

  it("両方の画面に入れ、それぞれ保存してから次へ移る。送信は押さない", async () => {
    const page = await dashboard(LISTING_JA, PRIVACY_OK);
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl), true);
    assert.equal(page.url(), `${BASE}/privacy`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), "listing;privacy;");
    assert.equal(await page.evaluate(`sessionStorage.getItem("sent")`), null);
    assert.equal(await page.inputValue("#pp"), "https://shibuhachi.works/last-one-click/privacy/");
    assert.match(logs.join("\n"), /画面: ストアの掲載情報[\s\S]*画面: プライバシー[\s\S]*2 つの画面とも/);
  });

  it("保存のボタンが押せなくなっても、保存の通信が終わるまで待ってから次の画面へ移る", async () => {
    // 本物のダッシュボードは、保存を送っている最中にもボタンを押せなくする。ボタンだけを見て移ると、送っている途中の保存が打ち切られる
    const page = await dashboard(LISTING_JA + "<i data-save-slow></i>", PRIVACY_OK);
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl), true);
    assert.equal(page.url(), `${BASE}/privacy`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("committed")`), "listing;");
  });

  it("掲載情報で入れられない欄があれば、保存せず、プライバシーへも移らない", async () => {
    const page = await dashboard(LISTING_JA, PRIVACY_OK);
    const listing = { pages: { ...data.pages, listing: data.pages.listing.map((it): StoreItem => (it.label === "カテゴリ" ? { label: "カテゴリ", type: "select", value: "旅行" } : it)) } };
    const logs: string[] = [];
    assert.equal(await fillAll([page], listing, "listing.md", run(logs), toUrl), false);
    assert.equal(page.url(), `${BASE}/listing`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), null);
    assert.match(logs.join("\n"), /「プライバシー」の画面には移らずに止めました/);
  });

  it("掲載情報が同じなら保存せずに移り、プライバシーだけ入れて保存する", async () => {
    // 掲載情報の画面に入れる欄が無い(全部同じ)ときの代わりに、掲載情報の欄を 0 にする
    const same = await dashboard(`<!doctype html><meta charset="utf-8"><h2>ストアの掲載情報</h2>${LANG_JA}`, PRIVACY_OK);
    const listing = { pages: { ...data.pages, listing: [] } };
    const logs: string[] = [];
    assert.equal(await fillAll([same], listing, "listing.md", run(logs), toUrl), true);
    assert.equal(await same.evaluate(`sessionStorage.getItem("saved")`), "privacy;");
    assert.match(logs.join("\n"), /入れるものはありません。[\s\S]*画面: プライバシー/);
  });

  it("保存のボタンを押しても保存できたと分からない(ボタンが押せるまま)ときは、プライバシーへ移らない", async () => {
    // 本物のダッシュボードは、保存できると「下書きとして保存する」が押せなくなる(保存するものが無い)。押せるままなら、保存に失敗したかもしれない
    const page = await dashboard(LISTING_JA + "<i data-save-fails></i>", PRIVACY_OK);
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl), false);
    assert.equal(page.url(), `${BASE}/listing`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), "listing;");
    assert.match(logs.join("\n"), /保存できたかを確かめられませんでした[\s\S]*「プライバシー」の画面には移らずに止めました/);
  });

  it("欄が全部同じでも、保存していない変更が残っていれば(保存のボタンが押せる)、保存してから移る", async () => {
    // fill(--save なし)で入れたあと保存せずに fill --all --save を実行したときなど。値が同じでも、保存したとは限らない
    const page = await dashboard(`<!doctype html><meta charset="utf-8"><h2>ストアの掲載情報</h2>${LANG_JA}${COMMON}`, PRIVACY_OK);
    const listing = { pages: { ...data.pages, listing: [] } };
    const logs: string[] = [];
    assert.equal(await fillAll([page], listing, "listing.md", run(logs), toUrl), true);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), "listing;privacy;");
    assert.match(logs.join("\n"), /保存していない変更があるので、保存します/);
  });

  it("始めのタブが別の画面で、保存していない変更があれば、移らずに止める", async () => {
    const page = await dashboard(LISTING_JA, PRIVACY_OK, "status", `<!doctype html><meta charset="utf-8"><h2>ステータス</h2>${COMMON}`);
    const logs: string[] = [];
    assert.equal(await fillAll([page], data, "listing.md", run(logs), toUrl), false);
    assert.equal(page.url(), `${BASE}/status`);
    assert.equal(await page.evaluate(`sessionStorage.getItem("saved")`), null);
    assert.match(logs.join("\n"), /今の画面に、保存していない変更があります/);
  });

  it("アイテムの画面のタブが 1 つでなければ、何もしない", async () => {
    const logs: string[] = [];
    assert.equal(await fillAll([], data, "listing.md", run(logs), toUrl), false);
    assert.match(logs[0], /開いていません/);
  });

  it("保存しないときは使えない(画面を移ると入力が消えるため)", async () => {
    await assert.rejects(fillAll([], data, "listing.md", { save: false, confirm: async () => {}, log: () => {} }, toUrl), /保存するときだけ/);
  });
  it("Enter を 2 回待てる(1 回目のあとに入力を止めても、2 回目で再び受け取る)", async () => {
    const input = new PassThrough();
    const first = waitEnter(input);
    input.write("\n");
    await first;
    const second = waitEnter(input);
    input.write("\n");
    const r = await Promise.race([second.then(() => "done"), new Promise((resolve) => setTimeout(() => resolve("timeout"), 1000))]);
    assert.equal(r, "done");
  });
});

// 2026-12 のダッシュボード: 「ストアの掲載情報」の上に「編集中の言語」(見出し「言語」の選ぶ欄)がある
describe("--lang=en: 「編集中の言語」を英語に切り替える", () => {
  let browser: Browser;
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });
  // unsaved: 「下書きとして保存する」が押せる(保存していない変更がある)か。言語を選ぶと、説明が英語のものに変わる
  const page = async (now: string, unsaved: boolean) => {
    const p = await browser.newPage();
    await p.setContent(
      LISTING_HTML.replace(select("lang", "言語", "English", ["English", "日本語 – Japanese", "中文"]), select("lang", "言語", now, ["日本語 – ja （デフォルト）", "英語 – en"]))
        .replace('<button onclick="window.saved = true">', `<button ${unsaved ? "" : "disabled"} onclick="window.saved = true">`)
        .replace("function choose(id, o) {", "function choose(id, o) { if (id === 'lang') document.getElementById('desc').value = o.textContent.startsWith('英語') ? 'An extension' : 'ブラウザの拡張'; "),
    );
    await p.locator("#desc").fill("ブラウザの拡張");
    return p;
  };

  it("日本語が選ばれていれば、英語を選んで true", async () => {
    const p = await page("日本語 – ja （デフォルト）", false);
    const logs: string[] = [];
    assert.equal(await switchLanguage(p, "en", (s) => logs.push(s), 2000), true);
    assert.deepEqual(await p.evaluate("window.chosen"), ["lang:英語 – en"]);
    assert.equal(await p.locator("#desc").inputValue(), "An extension");
    assert.match(logs.join("\n"), /「英語」に切り替えました/);
    assert.equal(await p.evaluate("window.saved ?? false"), false);
  });

  it("もう英語なら、何も押さずに true", async () => {
    const p = await page("英語 – en", true);
    assert.equal(await switchLanguage(p, "en", () => {}, 500), true);
    assert.equal(await p.evaluate("window.chosen ?? null"), null);
  });

  it("保存していない変更があれば、切り替えずに false(切り替えると消えるため)", async () => {
    const p = await page("日本語 – ja （デフォルト）", true);
    const logs: string[] = [];
    assert.equal(await switchLanguage(p, "en", (s) => logs.push(s), 500), false);
    assert.equal(await p.evaluate("window.chosen ?? null"), null);
    assert.match(logs.join("\n"), /保存していない変更がある/);
  });

  it("言語の欄が無ければ、false(人が画面で選ぶ)", async () => {
    const p = await browser.newPage();
    await p.setContent(`<h2>ストアの掲載情報</h2>`);
    const logs: string[] = [];
    assert.equal(await switchLanguage(p, "en", (s) => logs.push(s), 500), false);
    assert.match(logs.join("\n"), /見つからず/);
  });
});

describe("--save で、保存するものが無いとき(画像は入れた時点で保存される。2026-12)", () => {
  let browser: Browser;
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  it("画像(autoSaved)で「下書きとして保存する」が押せない状態なら、押さずに済ませて true", async () => {
    const p = await browser.newPage();
    await p.setContent(`<button disabled onclick="window.saved = true">下書きとして保存する</button>`);
    const logs: string[] = [];
    assert.equal(await finish(p, true, { save: true, confirm: async () => {}, log: (s) => logs.push(s) }, true), true);
    assert.equal(await p.evaluate("window.saved ?? false"), false);
    assert.match(logs.join("\n"), /保存するものが無い/);
  });

  it("文字の欄(autoSaved でない)では、押せない状態を保存済みと見なさない(保存の通信中のことがあるため)", async () => {
    const p = await browser.newPage();
    await p.setContent(`<button disabled onclick="window.saved = true">下書きとして保存する</button>`);
    const logs: string[] = [];
    assert.equal(await finish(p, true, { save: true, confirm: async () => {}, log: (s) => logs.push(s) }), false);
    assert.doesNotMatch(logs.join("\n"), /保存するものが無い/);
  });
});

describe("submit: 手順を順に進め、止まったらそこで止める", () => {
  it("全部うまくいけば、順に全部進めて true", async () => {
    const done: string[] = [];
    const logs: string[] = [];
    const step = (name: string) => ({ name, run: async () => (done.push(name), true) });
    assert.equal(await runSteps([step("英語の説明"), step("英語のスクリーンショット"), step("日本語の画像")], (s) => logs.push(s)), true);
    assert.deepEqual(done, ["英語の説明", "英語のスクリーンショット", "日本語の画像"]);
    assert.match(logs.join("\n"), /1\/3: 英語の説明[\s\S]*3\/3: 日本語の画像[\s\S]*3 つの手順が全部終わりました/);
  });

  it("どれかが false なら、残りは進めずに false。それより前の手順を伝える", async () => {
    const done: string[] = [];
    const logs: string[] = [];
    const steps = [
      { name: "英語の説明", run: async () => (done.push("a"), true) },
      { name: "英語のスクリーンショット", run: async () => (done.push("b"), false) },
      { name: "日本語の画像", run: async () => (done.push("c"), true) },
    ];
    assert.equal(await runSteps(steps, (s) => logs.push(s)), false);
    assert.deepEqual(done, ["a", "b"]);
    assert.match(logs.join("\n"), /2\/3「英語のスクリーンショット」で止まりました。それより前\(英語の説明\)は保存してあります/);
  });

  it("手順が例外を投げても、止めて false(残りは進めない)", async () => {
    const logs: string[] = [];
    let after = false;
    const steps = [
      { name: "英語の説明", run: async (): Promise<boolean> => { throw new Error("画面が閉じられた"); } },
      { name: "日本語の画像", run: async () => (after = true) },
    ];
    assert.equal(await runSteps(steps, (s) => logs.push(s)), false);
    assert.equal(after, false);
    assert.match(logs.join("\n"), /止めました\(画面が閉じられた\)[\s\S]*1\/2「英語の説明」で止まりました/);
  });
});
