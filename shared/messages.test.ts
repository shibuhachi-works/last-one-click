// shared の処理が出す文が、画面の言語(setUiLang)に合わせて日本語・英語になることを確かめる
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { checkLine } from "./article-check.js";
import { checkTarget, parsePrice } from "./article.js";
import { normalizeGitHubTokens } from "./github-tokens.js";
import { getUiLang, listSep, sentences, setUiLang, t } from "./messages.js";
import { checkNoteUrl, noteUrlProblem, rewriteSkippedLines } from "./note-rewrite.js";
import { gifUploadHint } from "./upload-hint.js";
import { paywallFailureMessage } from "./paywall.js";
import { tableAsListNote } from "./table-list.js";

describe("画面の言語に合わせた文", () => {
  afterEach(() => setUiLang("ja"));

  it("決めていなければ日本語", () => {
    assert.equal(getUiLang(), "ja");
    assert.equal(t("msg_saved"), "保存しました。");
    assert.equal(listSep(), "・");
  });

  it("英語にすると、値を入れた文も英語になる", () => {
    setUiLang("en");
    assert.equal(t("msg_saved"), "Saved.");
    assert.equal(t("msg_md_loaded", ["post.md"]), "Loaded post.md.");
    assert.equal(listSep(), ", ");
  });

  it("点検の 1 行・表の書き換え・価格とタイトルと target のエラーも英語になる", () => {
    setUiLang("en");
    assert.equal(checkLine({ chars: 1200, minutes: 3, headings: 2, images: 1, problems: [] } as never), "✓ Check: 1,200 characters, about 3 min, headings: 2, images: 1");
    assert.equal(tableAsListNote(2), "Turned tables into lists (2)");
    assert.throws(() => parsePrice("abc"), /^Error: Write price as a whole number of yen/);
    assert.throws(() => checkTarget("note", "extra-site"), /^Error: This article's front matter says "target: note"/);
    const r = normalizeGitHubTokens([{ id: "a", label: "", token: "nope" }]);
    assert.deepEqual(r, { error: "\"Token 1\" isn't a GitHub token (one that starts with github_pat_… or ghp_…)." });
  });

  it("日本語では今までどおりの文", () => {
    assert.equal(checkLine({ chars: 1200, minutes: 3, headings: 2, images: 1, problems: [] } as never), "✓ 点検: 1,200 字・約 3 分・見出し 2・画像 1");
    assert.equal(tableAsListNote(2), "表を箇条書きにしました(2 つ)");
    const r = normalizeGitHubTokens([{ id: "a", label: "", token: "nope" }]);
    assert.deepEqual(r, { error: "「トークン 1」は GitHub のトークンの形ではありません(github_pat_… か ghp_… で始まるもの)。" });
  });

  it("文の並べ方: 日本語は「。」、英語は「. 」でつなぐ", () => {
    assert.equal(sentences(["a", "b"]), "a。b。");
    setUiLang("en");
    assert.equal(sentences(["a", "b"]), "a. b. ");
  });

  it("note の編集画面の知らせに使う文(note_url・書き換えで入れないもの・gif・有料ライン)も英語になる", () => {
    setUiLang("en");
    assert.equal(noteUrlProblem(checkNoteUrl("https://note.com/a/n/n2", "n1")), "The md's note_url (n2) isn't the open article (n1).\nOpen the note_url article, then try again.");
    assert.deepEqual(rewriteSkippedLines({ hashtags: ["a"], price: 300 }), ["md hashtags: #a", "md price: ¥300"]);
    assert.equal(gifUploadHint([{ name: "x.gif" }]), "Make gifs 620px wide or less");
    assert.equal(paywallFailureMessage({ status: "no-button", count: 1 }), "Couldn't find 「ラインをこの場所に変更」 (Move the line here).\nDraw the line by hand.");
  });
});
