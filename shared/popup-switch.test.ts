// ポップアップのオン・オフの設定は、checkbox のまま role="switch" を付けてスイッチの形に描く(#234)。
// id・checked の読み書きは変えないので、input[type="checkbox"] のままであることも確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const html = readFileSync(new URL("../extension/src/popup.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../extension/src/popup.css", import.meta.url), "utf8");

const SWITCHES = ["credit-link", "insert-toc", "tables-as-list", "skip-review", "extra-site-toggle", "advanced-toggle"];

/** id の input の開きタグ */
function inputTag(id: string): string | undefined {
  return html.match(new RegExp(`<input\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];
}

describe("ポップアップのオン・オフの設定(スイッチ)", () => {
  for (const id of SWITCHES) {
    it(`#${id} は checkbox のまま role="switch" が付いている`, () => {
      const tag = inputTag(id);
      assert.ok(tag, `popup.html に #${id} がありません`);
      assert.match(tag, /\btype="checkbox"/);
      assert.match(tag, /\brole="switch"/);
    });
  }

  it("オン・オフでない入力(md の選択など)には role=\"switch\" を付けない", () => {
    const tags = Array.from(html.matchAll(/<input\b[^>]*\brole="switch"[^>]*>/g), (m) => m[0]);
    assert.equal(tags.length, SWITCHES.length);
    for (const tag of tags) assert.match(tag, /\btype="checkbox"/);
  });

  it("スイッチは CSS で描き、フォーカスの枠と押せないときの見た目がある", () => {
    assert.match(css, /input\[type="checkbox"\]\[role="switch"\] \{[^}]*appearance: none/);
    assert.match(css, /input\[type="checkbox"\]\[role="switch"\]:checked \{/);
    assert.match(css, /input\[type="checkbox"\]\[role="switch"\]:focus-visible \{[^}]*outline:/);
    assert.match(css, /input\[type="checkbox"\]\[role="switch"\]:disabled \{/);
  });
});
