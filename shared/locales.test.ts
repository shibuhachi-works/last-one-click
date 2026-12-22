// 拡張の言葉の表(extension/_locales/ja・en・ko)の抜けや食い違いを確かめる。
// - 日本語と英語で、同じ名前と同じ差し込み($NAME$)がそろっている
// - 英語の言葉に日本語が混ざっていない(訳し忘れ)
// - ポップアップの HTML の data-i18n* と、コードの t("…") が、表にある名前だけを使う
// - HTML にじかに書いた日本語が、表の日本語と同じ(どちらかだけ直して、ずれないように)
// - manifest の __MSG_…__ が表にある
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import type { Messages } from "./i18n.js";

const ROOT = fileURLToPath(new URL("../extension/", import.meta.url));
const readJson = <T>(path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")) as T;
const JA = readJson<Messages>("_locales/ja/messages.json");
const EN = readJson<Messages>("_locales/en/messages.json");
const KO = readJson<Messages>("_locales/ko/messages.json");
const MANIFEST = readJson<Record<string, unknown>>("manifest.json");
const POPUP_HTML = readFileSync(join(ROOT, "src/popup.html"), "utf8");

const JAPANESE = /[぀-ヿ㐀-鿿！-｠]/;
// 英語の言葉の中でも、日本語のまま見せる理由があるもの(note に入る日本語のクレジットの 1 行を、そのまま示す)
const EN_ALLOWED_JAPANESE = new Set(["popup_credit_title"]);
/**
 * note の画面のボタン・メニューの名前は、note の画面が日本語なので、英語の文でも「」に入れて日本語のまま書く(「投稿する」 (Publish) の形)。
 * 本文の目印(［画像1・…］)・有料の印(ここから有料)も、ページや md に書く文字なので日本語のまま
 */
const withoutNoteLabels = (s: string) => s.replace(/「[^」]*」/g, "").replace(/［[^］]*］/g, "");

const placeholderNames = (m: Messages[string]) => Object.keys(m.placeholders ?? {}).map((n) => n.toLowerCase()).sort();
const usedNames = (s: string) => [...s.matchAll(/\$([A-Za-z0-9_@]+)\$/g)].map((x) => x[1].toLowerCase()).sort();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.ts$/.test(name) ? [p] : [];
  });
}

describe("拡張の言葉の表(_locales)", () => {
  it("日本語と英語で、同じ名前がそろっている", () => {
    assert.deepEqual(Object.keys(EN).sort(), Object.keys(JA).sort());
  });

  it("どの言葉も空でなく、差し込み($NAME$)が日本語と英語で同じ", () => {
    for (const [key, ja] of Object.entries(JA)) {
      const en = EN[key];
      assert.ok(ja.message.trim() && en.message.trim(), `${key} が空です`);
      assert.deepEqual(placeholderNames(en), placeholderNames(ja), `${key} の placeholders が食い違っています`);
      // 言葉の中の $…$ は placeholders にあるものだけ(英語では、日本語のボタン名などを出さないために使わないものもある)
      for (const [lang, m] of [["ja", ja], ["en", en]] as const) {
        const unknown = usedNames(m.message).filter((n) => !placeholderNames(m).includes(n));
        assert.deepEqual(unknown, [], `${key}(${lang})に placeholders に無い $…$ があります`);
      }
      assert.deepEqual([...new Set(usedNames(ja.message))], placeholderNames(ja), `${key}(ja)で使っていない placeholders があります`);
    }
  });

  it("英語の言葉に日本語が残っていない", () => {
    const left = Object.entries(EN).filter(([key, m]) => !EN_ALLOWED_JAPANESE.has(key) && JAPANESE.test(withoutNoteLabels(m.message))).map(([key]) => key);
    assert.deepEqual(left, []);
  });

  it("manifest の名前と説明は表から引き、名前は 75 字・説明は 132 字に収まる", () => {
    // 日本語でも英語でもない言語の人に、ストアの名前・概要・説明を英語で出すため(#391)
    assert.equal(MANIFEST.default_locale, "en");
    for (const field of ["name", "description"] as const) {
      const key = /^__MSG_(\w+)__$/.exec(String(MANIFEST[field]))?.[1];
      assert.ok(key && JA[key] && EN[key] && KO[key], `manifest の ${field} が表の名前を指していません`);
      for (const m of [JA[key], EN[key], KO[key]]) assert.ok([...m.message].length <= (field === "name" ? 75 : 132), `${field}: ${m.message}`);
    }
  });
});

describe("韓国語の言葉の表(ko、#423)", () => {
  it("英語と同じ名前がそろっている", () => {
    assert.deepEqual(Object.keys(KO).sort(), Object.keys(EN).sort());
  });

  it("どの言葉も空でなく、差し込み($NAME$)と改行の数が英語と同じ", () => {
    for (const [key, en] of Object.entries(EN)) {
      const ko = KO[key];
      assert.ok(ko.message.trim(), `${key} が空です`);
      assert.deepEqual(placeholderNames(ko), placeholderNames(en), `${key} の placeholders が食い違っています`);
      assert.deepEqual([...new Set(usedNames(ko.message))].sort(), [...new Set(usedNames(en.message))].sort(), `${key} の $…$ が英語と食い違っています`);
      assert.equal(ko.message.split("\n").length, en.message.split("\n").length, `${key} の改行の数が英語と違います`);
    }
  });

  it("note の画面の名前(「」)と本文の目印(［］)は、英語と同じく日本語のまま", () => {
    const labels = (s: string) => [...s.matchAll(/「[^」]*」|［[^］]*］/g)].map((m) => m[0]).sort();
    const diff = Object.entries(EN).filter(([key, en]) => JSON.stringify(labels(KO[key].message)) !== JSON.stringify(labels(en.message))).map(([key]) => key);
    assert.deepEqual(diff, []);
  });

  it("「」・［］の外に日本語が残っていない", () => {
    const left = Object.entries(KO).filter(([key, m]) => !EN_ALLOWED_JAPANESE.has(key) && JAPANESE.test(withoutNoteLabels(m.message))).map(([key]) => key);
    assert.deepEqual(left, []);
  });

  it("「使い方」は英語の紹介ページへ行く(韓国語の紹介ページは無い)", () => {
    assert.equal(KO.popup_usage_url.message, EN.popup_usage_url.message);
  });
});

describe("ポップアップが使う言葉の名前", () => {
  it("HTML の data-i18n* の名前が、どれも表にある", () => {
    const keys = [...POPUP_HTML.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(keys.length > 50, "data-i18n が見つかりません");
    assert.deepEqual(keys.filter((k) => !JA[k]), []);
  });

  it("HTML にじかに書いた日本語(文字・title・placeholder・aria-label)が、表の日本語と同じ", () => {
    const norm = (s: string) => s.replace(/<br\s*\/?>/g, "\n").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/[ \t]*\n[ \t]*/g, "\n").trim();
    const diffs: string[] = [];
    // 文字: <tag ... data-i18n="key" ...>中身</tag>(中身に別のタグを含まないもの)
    for (const m of POPUP_HTML.matchAll(/<([a-z0-9]+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>([^<]*(?:<br\s*\/?>[^<]*)*)<\/\1>/g)) {
      const [, , key, text] = m;
      if (JA[key] && norm(text) !== norm(JA[key].message)) diffs.push(`${key}: 「${norm(text)}」と「${JA[key].message}」`);
    }
    // 属性: data-i18n-title="key" と同じタグの title="…" など
    for (const tag of POPUP_HTML.matchAll(/<[a-z0-9]+\b[^>]*>/g)) {
      for (const attr of ["title", "placeholder", "aria-label", "href"]) {
        const key = new RegExp(`data-i18n-${attr}="([^"]+)"`).exec(tag[0])?.[1];
        if (!key) continue;
        const value = new RegExp(`\\s${attr}="([^"]*)"`).exec(tag[0])?.[1];
        if (value === undefined) diffs.push(`${key}: ${attr} がありません`);
        else if (norm(value) !== norm(JA[key]?.message ?? "")) diffs.push(`${key}: 「${norm(value)}」と「${JA[key]?.message}」`);
      }
    }
    assert.deepEqual(diffs, []);
  });

  it("「使い方」のリンクは、言語ごとの紹介ページへ行く", () => {
    assert.match(POPUP_HTML, /<a id="usage-link"[^>]*\sdata-i18n-href="popup_usage_url"/);
    assert.equal(JA.popup_usage_url.message, "https://shibuhachi.works/last-one-click/");
    assert.equal(EN.popup_usage_url.message, "https://shibuhachi.works/en/last-one-click/");
  });

  it("コードの t(\"…\")・msg(\"…\") の名前が、どれも表にある(拡張と shared)", () => {
    const missing: string[] = [];
    const shared = sourceFiles(fileURLToPath(new URL(".", import.meta.url))).filter((f) => !/\.test\.ts$/.test(f));
    for (const file of [...sourceFiles(join(ROOT, "src")), ...shared]) {
      for (const m of readFileSync(file, "utf8").matchAll(/\b(?:t|msg)\(\s*"([a-z0-9_]+)"/g)) if (!JA[m[1]]) missing.push(`${file}: ${m[1]}`);
    }
    assert.deepEqual(missing, []);
  });
});
