import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_RELEASE_FILES,
  MAX_RELEASE_FILE_BYTES,
  RELEASE_ORIGINS,
  isReleaseApiUrl,
  parseReleaseUrl,
  pickReleaseAssets,
  readReleaseAssets,
  releaseApiUrl,
  releaseAssetApiUrl,
  releaseAssetType,
} from "./github-release.js";

describe("リリースの URL を読む(#401)", () => {
  it("github.com のリリースのページなら、リポジトリとタグを返す", () => {
    assert.deepEqual(parseReleaseUrl("https://github.com/owner/repo/releases/tag/v1.0.0"), { repo: "owner/repo", tag: "v1.0.0" });
    assert.deepEqual(parseReleaseUrl("  https://github.com/o-1/r.x/releases/tag/v2/  "), { repo: "o-1/r.x", tag: "v2" });
    // タグの中の / や日本語は、URL のエンコードを戻す
    assert.deepEqual(parseReleaseUrl("https://github.com/o/r/releases/tag/post%2F2026-12"), { repo: "o/r", tag: "post/2026-12" });
    assert.deepEqual(parseReleaseUrl("https://github.com/o/r/releases/tag/%E8%A8%98%E4%BA%8B"), { repo: "o/r", tag: "記事" });
  });

  it("リリースのページでないもの・ほかのサイトは読まない", () => {
    for (const url of [
      "https://github.com/o/r/releases",
      "https://github.com/o/r/releases/latest",
      "https://github.com/o/r/releases/download/v1/a.md",
      "https://github.com/o/r/pull/1",
      "http://github.com/o/r/releases/tag/v1",
      "https://example.com/o/r/releases/tag/v1",
      "https://github.com/../r/releases/tag/v1",
      "https://github.com/o/r/releases/tag/%E0%A4%A",
      "記事",
    ]) {
      assert.equal(parseReleaseUrl(url), null, url);
    }
  });

  it("API の問い合わせの URL を作り、その形の URL だけを送り先として認める", () => {
    const api = releaseApiUrl({ repo: "o/r", tag: "post/2026-12" });
    assert.equal(api, "https://api.github.com/repos/o/r/releases/tags/post%2F2026-12");
    assert.equal(isReleaseApiUrl(api), true);
    assert.equal(isReleaseApiUrl(releaseAssetApiUrl("o/r", 123)), true);
    for (const url of [
      "https://api.github.com/repos/o/r/pulls/1",
      "https://api.github.com/repos/o/r/releases/assets/abc",
      "https://api.github.com/user",
      "https://release-assets.githubusercontent.com/repos/o/r/releases/assets/1",
      "http://api.github.com/repos/o/r/releases/tags/v1",
      "not a url",
    ]) {
      assert.equal(isReleaseApiUrl(url), false, url);
    }
  });

  it("求める権限は api.github.com と、ファイルの転送先の 2 つだけ", () => {
    assert.deepEqual(RELEASE_ORIGINS, ["https://api.github.com/*", "https://release-assets.githubusercontent.com/*"]);
  });
});

describe("リリースのファイルを選ぶ", () => {
  it("答えからファイルの一覧を取り出し、形の崩れたものは捨てる", () => {
    assert.deepEqual(
      readReleaseAssets({ assets: [{ id: 1, name: "a.md", size: 10, url: "x" }, { id: "2", name: "b.png", size: 1 }, null, { id: 3, name: "c.png" }] }),
      [{ id: 1, name: "a.md", size: 10 }],
    );
    assert.deepEqual(readReleaseAssets({}), []);
    assert.deepEqual(readReleaseAssets(null), []);
  });

  it("md・画像・字幕だけを読み、動画や ZIP は読まない", () => {
    const assets = [
      { id: 1, name: "movie.mp4", size: 100 },
      { id: 2, name: "thumbnail.png", size: 10 },
      { id: 3, name: "article.md", size: 10 },
      { id: 4, name: "body.JPG", size: 10 },
      { id: 5, name: "captions.srt", size: 10 },
      { id: 6, name: "source.zip", size: 10 },
    ];
    const { read, skipped } = pickReleaseAssets(assets);
    assert.deepEqual(read.map((a) => a.name), ["article.md", "thumbnail.png", "body.JPG", "captions.srt"]);
    assert.deepEqual(skipped, ["movie.mp4", "source.zip"]);
  });

  it("大きすぎるファイルと、数の上限を超えた分は読まない(md は先に数える)", () => {
    const images = Array.from({ length: MAX_RELEASE_FILES }, (_, i) => ({ id: i + 10, name: `img${i}.png`, size: 1 }));
    const { read, skipped } = pickReleaseAssets([...images, { id: 1, name: "big.png", size: MAX_RELEASE_FILE_BYTES + 1 }, { id: 2, name: "article.md", size: 1 }]);
    assert.equal(read.length, MAX_RELEASE_FILES);
    assert.equal(read[0]!.name, "article.md");
    assert.ok(skipped.includes("big.png"));
    assert.ok(skipped.includes(`img${MAX_RELEASE_FILES - 1}.png`));
  });

  it("ファイルの種類を名前から決める", () => {
    assert.equal(releaseAssetType("a.JPEG"), "image/jpeg");
    assert.equal(releaseAssetType("a.png"), "image/png");
    assert.equal(releaseAssetType("a.gif"), "image/gif");
    assert.equal(releaseAssetType("a.webp"), "image/webp");
    assert.equal(releaseAssetType("a.md"), "text/markdown");
    assert.equal(releaseAssetType("a.srt"), "application/octet-stream");
  });
});
