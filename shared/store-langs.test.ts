// 言語を足したら、申請ヘルパー(npm run store)にも足す決まりを守らせる。
// 拡張の画面の言語(_locales)・ストアの掲載内容(extension/store/<言語>/)・ヘルパーの一覧(STORE_LANGS)がそろっているかを見る
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { storeImageFiles } from "../tools/lib/store-images.js";
import { STORE_LANGS, listingFile, parseListing, parseListingOther, submitPlan, type ListingLang } from "../tools/lib/store-listing.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXT = path.join(ROOT, "extension");
const langs = Object.keys(STORE_LANGS) as ListingLang[];
const dirs = (p: string) => readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const HOW = "言語を足したら、tools/lib/store-listing.ts の STORE_LANGS に足し、extension/store/<言語>/ に listing.md とスクリーンショット 5 枚を置いてください";

describe("ストアの言語が、申請ヘルパーとそろっている", () => {
  it("拡張の画面の言語(_locales)は、全部 STORE_LANGS にある", () => {
    assert.deepEqual(dirs(path.join(EXT, "_locales")).sort(), [...langs].sort(), HOW);
  });

  it("extension/store/<言語>/ の掲載内容は、全部 STORE_LANGS にある", () => {
    const store = path.join(EXT, "store");
    const found = dirs(store).filter((d) => existsSync(path.join(store, d, "listing.md")));
    assert.deepEqual(found.sort(), langs.filter((l) => l !== "ja").sort(), HOW);
  });

  for (const lang of langs) {
    it(`${lang}: 掲載内容が読め、スクリーンショットが 5 枚あり、submit で説明と画像の両方を入れる`, () => {
      const md = readFileSync(path.join(ROOT, listingFile(lang)), "utf8");
      const listing = lang === "ja" ? parseListing(md) : parseListingOther(md, lang);
      assert.ok(listing.pages.listing.some((i) => i.label === "説明" && i.value));
      assert.equal(storeImageFiles(EXT, lang).screenshot.length, 5);
      assert.deepEqual(submitPlan().filter((p) => p.lang === lang).map((p) => p.what).filter((w) => w !== "privacy").sort(), ["images", "text"]);
    });
  }

  it("全言語向けの欄に入れる言語は 1 つだけ(2 つあると、画像を消し合う)", () => {
    assert.deepEqual(langs.filter((l) => STORE_LANGS[l].images === "global"), ["en"]);
  });

  it("submit のプライバシーは 1 回だけで、いちばん最後(途中で移ると、掲載情報へ戻った直後に言語を切り替えられずに止まる)", () => {
    assert.deepEqual(submitPlan().map((p) => p.what).filter((w) => w === "privacy"), ["privacy"]);
    assert.equal(submitPlan().at(-1)?.what, "privacy");
  });

  it("submit は英語 → 日本語 → そのほかの言語の順(そのほかの言語で止まっても、英語と日本語は入れ終わっている)", () => {
    assert.deepEqual([...new Set(submitPlan().map((p) => p.lang))], ["en", "ja", ...langs.filter((l) => l !== "ja" && l !== "en")]);
  });
});
