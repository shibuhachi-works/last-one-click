import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchArticleMarkdown } from "./article.js";
import { findFolderMarkdown, folderContentsApiUrls, isContentsApiUrl, pickFolderMarkdown } from "./github-folder.js";

const base = "https://raw.githubusercontent.com/example/sample/main/posts/my-post";

describe("folderContentsApiUrls(フォルダの中身の問い合わせ)", () => {
  it("枝とパスの分け方を短い順に並べる", () => {
    assert.deepEqual(folderContentsApiUrls(base), [
      "https://api.github.com/repos/example/sample/contents/posts/my-post?ref=main",
      "https://api.github.com/repos/example/sample/contents/my-post?ref=main%2Fposts",
      "https://api.github.com/repos/example/sample/contents?ref=main%2Fposts%2Fmy-post",
    ]);
  });
  it("リポジトリの直下・raw でない URL", () => {
    assert.deepEqual(folderContentsApiUrls("https://raw.githubusercontent.com/example/sample/main"), ["https://api.github.com/repos/example/sample/contents?ref=main"]);
    assert.deepEqual(folderContentsApiUrls("https://example.com/a/b/c"), []);
  });
  it("できる URL はみな isContentsApiUrl を通る。ほかは通さない", () => {
    for (const u of folderContentsApiUrls(base)) assert.equal(isContentsApiUrl(u), true, u);
    assert.equal(isContentsApiUrl("https://api.github.com/repos/example/sample/pulls/1"), false);
    assert.equal(isContentsApiUrl("https://evil.example/repos/example/sample/contents?ref=main"), false);
    assert.equal(isContentsApiUrl("http://api.github.com/repos/example/sample/contents?ref=main"), false);
    assert.equal(isContentsApiUrl("https://api.github.com/repos/example/sample/contents?ref=main&x=1"), false);
  });
});

describe("pickFolderMarkdown(フォルダの中の md を選ぶ)", () => {
  const f = (name: string, type = "file") => ({ name, type });
  it("README などとフォルダを除いて、1 つならそれ", () => {
    assert.equal(pickFolderMarkdown([f("README.md"), f("draft.md"), f("sub.md", "dir"), f("cover.png")], "my-post"), "draft.md");
  });
  it("いくつかあれば「フォルダの名前.md」", () => {
    assert.equal(pickFolderMarkdown([f("notes.md"), f("My-Post.md")], "my-post"), "My-Post.md");
  });
  it("決められなければ、名前を並べたエラー", () => {
    assert.throws(() => pickFolderMarkdown([f("a.md"), f("b.md")], "my-post"), /a\.md・b\.md/);
  });
  it("無ければ null", () => {
    assert.equal(pickFolderMarkdown([f("README.md"), f("cover.png")], "my-post"), null);
  });
});

describe("findFolderMarkdown", () => {
  it("枝の名前に / が入るとき、見つかる分け方まで試す", async () => {
    const asked: string[] = [];
    const url = await findFolderMarkdown("https://raw.githubusercontent.com/example/sample/feature/x/posts/my%20post", async (u) => {
      asked.push(u);
      return u.includes("ref=feature%2Fx") ? [{ name: "下書き.md", type: "file" }] : null;
    });
    assert.equal(url, "https://raw.githubusercontent.com/example/sample/feature/x/posts/my%20post/%E4%B8%8B%E6%9B%B8%E3%81%8D.md");
    assert.equal(asked.length, 2);
  });
  it("どの分け方でもフォルダが見つからなければ(すべて 404)\"missing\"", async () => {
    assert.equal(await findFolderMarkdown(base, async () => null), "missing");
  });
  it("フォルダでなければ null", async () => {
    assert.equal(await findFolderMarkdown(base, async () => ({ name: "x" })), null);
  });
});

describe("fetchArticleMarkdown(article.md・post.md が無ければフォルダの中の md)", () => {
  const notFound = (url: string) => Promise.reject(new Error(`取得失敗 404: ${url}`));
  it("article.md があればフォルダは読まない", async () => {
    let listed = false;
    const got = await fetchArticleMarkdown(`https://github.com/example/sample/tree/main/posts/my-post`, async () => ({ text: async () => "A" }), async () => {
      listed = true;
      return [];
    });
    assert.deepEqual(got, { markdown: "A", baseUrl: base });
    assert.equal(listed, false);
  });
  it("無ければフォルダの中の md を読む", async () => {
    const got = await fetchArticleMarkdown(
      `https://github.com/example/sample/tree/main/posts/my-post`,
      (url) => (url === `${base}/draft.md` ? Promise.resolve({ text: async () => "D" }) : notFound(url)),
      async () => [{ name: "draft.md", type: "file" }],
    );
    assert.deepEqual(got, { markdown: "D", baseUrl: base });
  });
  it("フォルダにも md が無ければ、もとのエラー", async () => {
    await assert.rejects(
      fetchArticleMarkdown(`https://github.com/example/sample/tree/main/posts/my-post`, notFound, async () => [{ name: "README.md", type: "file" }]),
      /このフォルダに記事\(article\.md・post\.md\)がありません/,
    );
  });
  it("フォルダの一覧も 404 なら、トークンの参照権限も確かめるよう知らせる(非公開のリポジトリを読めないトークンでも 404 になる)", async () => {
    await assert.rejects(
      fetchArticleMarkdown(`https://github.com/example/sample/tree/main/posts/my-post`, notFound, async () => null),
      (e: Error) =>
        e.message ===
        `このフォルダに記事がありません(404)。非公開リポジトリの場合、トークンの参照権限が無い場合も同様です。「使うトークン」を確かめてください。 ${base}`,
    );
  });
  it("一覧が読めなくても、もとの「ありません(404)」の文を残す", async () => {
    await assert.rejects(
      fetchArticleMarkdown(`https://github.com/example/sample/tree/main/posts/my-post`, notFound, async () => {
        throw new Error("Failed to fetch");
      }),
      /このフォルダに記事\(article\.md・post\.md\)がありません\(404\).*Failed to fetch/,
    );
  });
  it("ファイルの URL ならフォルダは読まない", async () => {
    await assert.rejects(
      fetchArticleMarkdown(`https://github.com/example/sample/blob/main/posts/my-post/x.md`, notFound, async () => {
        throw new Error("読まない");
      }),
      /取得失敗 404/,
    );
  });
});
