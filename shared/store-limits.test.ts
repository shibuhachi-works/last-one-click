// 審査に出す前に、ダッシュボードの欄と manifest の description が字数の上限に収まるかを確かめる(#329)。
// 本物の extension/store/listing.md と extension/manifest.json を読み、欄の取り出しは申請ヘルパーと同じ parseListing を使う
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseListing, type StoreItem } from "../tools/lib/store-listing.js";

const LISTING_MD = readFileSync(new URL("../extension/store/listing.md", import.meta.url), "utf8");
const MANIFEST = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8")) as { description: string };

// 上限(Chrome ウェブストアのダッシュボードと manifest の決まり)
const LIMITS = {
  manifestDescription: 132,
  detailedDescription: 16000,
  singlePurpose: 1000,
  permissionReason: 1000,
};

// 字数は、ダッシュボードの数え方に近い「文字(コードポイント)の数」で数える(サロゲートペアも 1 字)
const count = (s: string) => [...s].length;

function check(name: string, value: string, limit: number): string | null {
  const n = count(value);
  return n > limit ? `「${name}」が ${n} 字で、上限 ${limit} 字を ${n - limit} 字超えています` : null;
}

function textItems(items: StoreItem[]) {
  return items.filter((i): i is Extract<StoreItem, { type: "text" }> => i.type === "text");
}

/** listing.md と manifest の description から、上限を超えた欄の一覧を返す(空なら全部収まっている) */
function overLimits(md: string, manifestDescription: string): string[] {
  const { pages } = parseListing(md);
  const out: (string | null)[] = [check("manifest の description", manifestDescription, LIMITS.manifestDescription)];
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
