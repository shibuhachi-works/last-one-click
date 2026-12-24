import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LAST_SOURCE_TTL_MS, filesFit, lastSourceName, readLastSource, type LastSource } from "./last-source.js";

const AT = 1_800_000_000_000;
const SAVED: LastSource = {
  markdown: "---\ntitle: テスト\n---\n",
  mdName: "post.md",
  files: [{ name: "a.png", mimeType: "image/png", base64: "eA==", paths: ["./a.png"], thumbnail: true }],
  notCarried: ["big.png"],
  at: AT,
};

describe("前に読み込んだ md を戻すかの判定(#356)", () => {
  it("3 時間のあいだは、置いたまま戻す", () => {
    assert.equal(LAST_SOURCE_TTL_MS, 3 * 60 * 60 * 1000);
    assert.deepEqual(readLastSource(SAVED, AT), SAVED);
    assert.deepEqual(readLastSource(SAVED, AT + LAST_SOURCE_TTL_MS - 1), SAVED);
  });

  it("3 時間たったもの・時刻が先のものは戻さない", () => {
    assert.equal(readLastSource(SAVED, AT + LAST_SOURCE_TTL_MS), null);
    assert.equal(readLastSource(SAVED, AT - 1), null);
  });

  it("無い・md が空・形が違うものは戻さない", () => {
    for (const raw of [undefined, null, "x", {}, { ...SAVED, markdown: " \n" }, { ...SAVED, at: "1" }, { ...SAVED, baseUrl: 1 }, { ...SAVED, files: undefined }, { ...SAVED, files: [{ name: "a.png" }] }, { ...SAVED, files: [{ ...SAVED.files[0], body: "a.png" }] }, { ...SAVED, files: [{ ...SAVED.files[0], body: [1] }] }, { ...SAVED, notCarried: [1] }]) {
      assert.equal(readLastSource(raw, AT), null, JSON.stringify(raw));
    }
  });

  it("本文の画像を兼ねるファイルは、本文に書いた参照先ごと戻す(#453)", () => {
    for (const body of [[], ["./a.png", "img/a.png"]]) {
      const saved: LastSource = { ...SAVED, files: [{ ...SAVED.files[0]!, body }] };
      assert.deepEqual(readLastSource(saved, AT), saved);
    }
  });

  it("ファイルは、合わせて上限ちょうどまで置ける", () => {
    assert.equal(filesFit([], 10), true);
    assert.equal(filesFit([4, 6], 10), true);
    assert.equal(filesFit([4, 7], 10), false);
  });

  it("画面に出す名前: 受け取ったファイル名。GitHub の md は記事のフォルダの名前", () => {
    assert.equal(lastSourceName({ mdName: "clip/post.md" }), "clip/post.md");
    assert.equal(lastSourceName({ mdName: "", baseUrl: "https://raw.githubusercontent.com/o/r/main/posts/%E8%A6%8B%E6%9C%AC" }), "見本");
    assert.equal(lastSourceName({ mdName: "", baseUrl: "https://raw.githubusercontent.com/o/r/main/%E0" }), "%E0");
    assert.equal(lastSourceName({ mdName: "" }), "md");
  });
});
