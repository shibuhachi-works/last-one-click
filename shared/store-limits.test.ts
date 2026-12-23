// 審査に出す前に、ダッシュボードの欄と manifest の description が字数の上限に収まるかを確かめる(#329)。
// 本物の extension/store/listing.md と extension/manifest.json を読み、欄の取り出しは申請ヘルパーと同じ parseListing を使う
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { STORE_LANGS, parseListing, type StoreItem } from "../tools/lib/store-listing.js";

const LISTING_MD = readFileSync(new URL("../extension/store/listing.md", import.meta.url), "utf8");
const MANIFEST_RAW = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8")) as { description: string };
// manifest の description は「__MSG_extDescription__」で、中身は _locales の各言語にある。言語ごとに上限を確かめる
const LOCALE_DESCRIPTIONS = Object.keys(STORE_LANGS).map((lang) => {
  const messages = JSON.parse(readFileSync(new URL(`../extension/_locales/${lang}/messages.json`, import.meta.url), "utf8")) as Record<string, { message: string }>;
  const key = /^__MSG_(\w+)__$/.exec(MANIFEST_RAW.description)?.[1];
  return { lang, description: key ? messages[key]?.message ?? "" : MANIFEST_RAW.description };
});
const MANIFEST = { description: LOCALE_DESCRIPTIONS.find((d) => d.lang === "ja")!.description };

// 上限(Chrome ウェブストアのダッシュボードと manifest の決まり)
const LIMITS = {
  manifestDescription: 132,
  detailedDescription: 16000,
  singlePurpose: 1000,
  permissionReason: 1000,
};

// 字数の数え方は 2 つ。
// - ダッシュボードの欄: 入力欄の maxlength と同じく UTF-16 の単位(String#length)で数える。絵文字などサロゲートペアの文字は 2 字。
//   申請ヘルパー(tools/lib/store-fill.ts)も item.value.length で上限を見ているので、それに合わせる
// - manifest の description: 文字(コードポイント)の数で数える(サロゲートペアも 1 字)
const countDashboard = (s: string) => s.length;
const countCodePoints = (s: string) => [...s].length;

function check(name: string, value: string, limit: number, count: (s: string) => number = countDashboard): string | null {
  const n = count(value);
  return n > limit ? `「${name}」が ${n} 字で、上限 ${limit} 字を ${n - limit} 字超えています` : null;
}

function textItems(items: StoreItem[]) {
  return items.filter((i): i is Extract<StoreItem, { type: "text" }> => i.type === "text");
}

/** listing.md と manifest の description から、上限を超えた欄の一覧を返す(空なら全部収まっている) */
function overLimits(md: string, manifestDescription: string): string[] {
  const { pages } = parseListing(md);
  const out: (string | null)[] = [check("manifest の description", manifestDescription, LIMITS.manifestDescription, countCodePoints)];
  for (const item of textItems(pages.listing)) {
    if (item.label === "説明") out.push(check("詳細な説明", item.value, LIMITS.detailedDescription));
  }
  for (const item of textItems(pages.privacy)) {
    if (item.label === "単一用途の説明") out.push(check("単一の目的", item.value, LIMITS.singlePurpose));
    else if (item.label.endsWith(" が必要な理由")) out.push(check(`権限の理由: ${item.label.replace(/ が必要な理由$/, "")}`, item.value, LIMITS.permissionReason));
  }
  return out.filter((x): x is string => x !== null);
}

describe("ストアの欄と manifest の description が字数の上限に収まる", () => {
  it("今の listing.md と manifest.json で、どの欄も上限を超えない", () => {
    assert.deepEqual(overLimits(LISTING_MD, MANIFEST.description), []);
  });

  it("manifest の description(日本語・英語・韓国語)が、どれも 132 字に収まり、空でない", () => {
    for (const { lang, description } of LOCALE_DESCRIPTIONS) {
      assert.ok(description.length > 0, `${lang} の description が空です`);
      assert.equal(check(`manifest の description(${lang})`, description, LIMITS.manifestDescription, countCodePoints), null);
    }
  });

  it("確かめる欄が、詳細な説明・単一の目的・権限の理由(storage・clipboardWrite・activeTab・scripting・ホスト権限)を含む", () => {
    const { pages } = parseListing(LISTING_MD);
    const labels = [...textItems(pages.listing), ...textItems(pages.privacy)].map((i) => i.label);
    for (const l of ["説明", "単一用途の説明", "storage が必要な理由", "clipboardWrite が必要な理由", "activeTab が必要な理由", "scripting が必要な理由", "ホスト権限 が必要な理由"]) {
      assert.ok(labels.includes(l), `「${l}」を取り出せていません`);
    }
  });

  it("単一の目的が 1,000 字を超えると、欄の名前と字数を出す", () => {
    const long = "あ".repeat(1001);
    const md = LISTING_MD.replace(/(## 単一の目的[^\n]*\n[\s\S]*?```[^\n]*\n)[\s\S]*?(\n```)/, `$1${long}$2`);
    assert.notEqual(md, LISTING_MD);
    assert.deepEqual(overLimits(md, MANIFEST.description), ["「単一の目的」が 1001 字で、上限 1000 字を 1 字超えています"]);
  });

  it("単一の目的は UTF-16 の単位で数える(絵文字は 2 字。ダッシュボードの maxlength と申請ヘルパーに合わせる)", () => {
    const withPurpose = (v: string) => LISTING_MD.replace(/(## 単一の目的[^\n]*\n[\s\S]*?```[^\n]*\n)[\s\S]*?(\n```)/, `$1${v}$2`);
    assert.deepEqual(overLimits(withPurpose("😀".repeat(500)), MANIFEST.description), []);
    assert.deepEqual(overLimits(withPurpose("😀".repeat(501)), MANIFEST.description), ["「単一の目的」が 1002 字で、上限 1000 字を 2 字超えています"]);
    assert.deepEqual(overLimits(withPurpose("あ".repeat(999) + "😀"), MANIFEST.description), ["「単一の目的」が 1001 字で、上限 1000 字を 1 字超えています"]);
  });

  it("権限の理由も UTF-16 の単位で数える(絵文字は 2 字)", () => {
    const withStorage = (v: string) => LISTING_MD.replace(/^(\| `storage` \| )[^\n]*?( \|)$/m, `$1${v}$2`);
    assert.deepEqual(overLimits(withStorage("😀".repeat(500)), MANIFEST.description), []);
    assert.deepEqual(overLimits(withStorage("😀".repeat(501)), MANIFEST.description), ["「権限の理由: storage」が 1002 字で、上限 1000 字を 2 字超えています"]);
  });

  it("manifest の description が 132 字を超えると、字数を出す(絵文字も 1 字で数える)", () => {
    assert.deepEqual(overLimits(LISTING_MD, "😀".repeat(132)), []);
    assert.deepEqual(overLimits(LISTING_MD, "😀".repeat(133)), ["「manifest の description」が 133 字で、上限 132 字を 1 字超えています"]);
  });

  it("権限の理由の欄が 1,000 字を超えると、欄の名前を出す", () => {
    const md = LISTING_MD.replace(/^(\| `storage` \| )[^\n]*?( \|)$/m, `$1${"い".repeat(1001)}$2`);
    assert.notEqual(md, LISTING_MD);
    assert.deepEqual(overLimits(md, MANIFEST.description), ["「権限の理由: storage」が 1001 字で、上限 1000 字を 1 字超えています"]);
  });
});

// 英語の掲載内容(extension/store/en/listing.md)。ダッシュボードで言語に English を足して貼る詳細な説明
describe("英語の掲載内容(en/listing.md)", () => {
  const EN_MD = readFileSync(new URL("../extension/store/en/listing.md", import.meta.url), "utf8");
  const description = /## 詳細な説明[\s\S]*?```\n([\s\S]*?)\n```/.exec(EN_MD)?.[1] ?? "";

  it("詳細な説明が空でなく、16,000 字に収まり、日本語(ひらがな・カタカナ・漢字)が残らない", () => {
    assert.ok(description.length > 0, "en/listing.md の詳細な説明を取り出せません");
    assert.equal(check("英語の詳細な説明", description, LIMITS.detailedDescription), null);
    assert.deepEqual(description.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]+/gu) ?? [], []);
  });

  it("サービス名を 1 行に 3 つ以上並べない(v0.2.1 で、キーワードの詰め込みとして差し戻された)", () => {
    const names = ["note", "X", "Threads", "YouTube", "Instagram", "TikTok"];
    const lists = description.split("\n").filter((line) => names.filter((n) => new RegExp(`(^|[^\\w])${n}([^\\w]|$)`).test(line)).length >= 3);
    assert.deepEqual(lists, []);
  });
});

// 韓国語の掲載内容(extension/store/ko/listing.md)。ダッシュボードで言語に韓国語を足して貼る詳細な説明
describe("韓国語の掲載内容(ko/listing.md)", () => {
  const KO_MD = readFileSync(new URL("../extension/store/ko/listing.md", import.meta.url), "utf8");
  const description = /## 詳細な説明[\s\S]*?```\n([\s\S]*?)\n```/.exec(KO_MD)?.[1] ?? "";

  it("詳細な説明が空でなく、16,000 字に収まり、日本語(ひらがな・カタカナ・漢字)が残らない", () => {
    assert.ok(description.length > 0, "ko/listing.md の詳細な説明を取り出せません");
    assert.equal(check("韓国語の詳細な説明", description, LIMITS.detailedDescription), null);
    assert.deepEqual(description.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]+/gu) ?? [], []);
  });

  it("SNS の画面の表示言語を、英語か日本語にすることを書いている(韓国語の画面には入れられない)", () => {
    assert.match(description, /표시 언어를 영어 또는 일본어로/);
  });
});
