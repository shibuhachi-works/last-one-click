// templates/library/article.md(追加の対応先の見本)が読めて、追加の対応先の編集画面に入る書き方だけでできているかを確かめる。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Marked } from "marked";
import { parse as parseYaml } from "yaml";
import { renderArticle } from "./article.js";
import { extraSiteUnsupportedNotes } from "./extra-site.js";
import { SAFE_RENDERER } from "./markdown-safe.js";

const md = new Marked({ gfm: true, breaks: true, renderer: SAFE_RENDERER as never });
const convert = { markdown: (s: string) => md.parse(s) as string, yaml: parseYaml };
const dir = new URL("../templates/library/", import.meta.url);
const src = readFileSync(new URL("article.md", dir), "utf8");

describe("templates/library/article.md(追加の対応先の見本)", () => {
  it("front matter が読め、追加の対応先の項目がそろっている", async () => {
    const a = await renderArticle(src, convert);
    assert.equal(a.title, "記事のタイトル");
    assert.equal(a.target, "library");
    assert.equal(a.category, "稼ぐ > ITリテラシー");
    assert.ok(a.summary && a.summary.length <= 140, "要約は 140 字まで");
    assert.ok(a.publishScope, "外部公開が読める");
    assert.equal(a.readingTime, true);
    assert.equal(a.thumbnail, "./thumbnail.png");
    assert.deepEqual(a.hashtags, ["LastOneClick", "Markdown", "AI活用"]);
    assert.ok(a.hashtags.length <= 10);
    assert.equal(a.magazine, undefined);
    assert.equal(a.price, undefined);
  });

  it("入らない書き方を使っていない(ポップアップに知らせが出ない)", async () => {
    const { html } = await renderArticle(src, convert);
    const images = [...src.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => ({ name: m[1], mimeType: m[1].endsWith(".png") ? "image/png" : "image/jpeg" }));
    assert.ok(images.length >= 1, "本文の画像の見本がある");
    assert.deepEqual(extraSiteUnsupportedNotes({ html, images }), []);
  });

  it("本文の画像と見出し画像のファイルが同じフォルダにある", () => {
    for (const m of src.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) assert.ok(existsSync(new URL(m[1], dir)), `${m[1]} が無い`);
    assert.ok(existsSync(new URL("thumbnail.png", dir)));
  });
});
