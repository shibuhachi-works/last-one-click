// 拡張が GitHub から読む関数(extension/src/lib/article.ts)が、実際にどの URL へ、どのヘッダーで fetch するかを確かめる(#422)。
// 送り先を絞る決まりだけのテストは github-url.test.ts・github-folder.test.ts・github-pr.test.ts・github-release.test.ts。
// fetch と chrome.storage.local は差し替え、実際の GitHub には通信しない。
// CI と同じく extension の npm ci で入る Chrome API の型を使う。
/// <reference path="../extension/node_modules/@types/chrome/index.d.ts" />
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { fetchGitHub, fetchMarkdownFromGitHub, fetchReleaseFiles, findPullArticlesOnGitHub } from "../extension/src/lib/article.js";
import { STORAGE } from "../extension/src/lib/types.js";

// 見本の文字(本物のトークンではない)
const MAIN = { id: "main", label: "", token: "sample-token-main" };
const OTHER = { id: "other", label: "", token: "sample-token-other" };

const RAW = "https://raw.githubusercontent.com/owner/repo/main/posts/example";
const API = "https://api.github.com/repos/owner/repo";
const SHA = "a".repeat(40);

/** fetch に渡されたもの。トークンは値ではなく id で持つ(失敗の文に値を出さないため) */
type Call = { url: string; authorization: string; credentials: string };

/** トークンの保存のしかたと、owner のリポジトリを読むときに付くはずのトークン */
const TOKEN_CASES: { name: string; stored: Record<string, unknown>; expected: string }[] = [
  { name: "1 本だけ登録", stored: { [STORAGE.githubTokens]: [MAIN] }, expected: "main" },
  {
    name: "2 本から選んだ",
    stored: { [STORAGE.githubTokens]: [OTHER, MAIN], [STORAGE.githubTokenChoices]: { owner: "main" } },
    expected: "main",
  },
  { name: "登録なし", stored: {}, expected: "なし" },
  {
    name: "「なし」を選んだ",
    stored: { [STORAGE.githubTokens]: [MAIN], [STORAGE.githubTokenChoices]: { owner: "none" } },
    expected: "なし",
  },
  { name: "2 本以上で選んでいない", stored: { [STORAGE.githubTokens]: [MAIN, OTHER] }, expected: "なし" },
];

describe("拡張が GitHub へ送る URL とヘッダー", { concurrency: false }, () => {
  let stored: Record<string, unknown>;
  let calls: Call[];
  let replies: Map<string, () => Response>;
  let originalChrome: PropertyDescriptor | undefined;

  const json = (data: unknown) => () => new Response(JSON.stringify(data), { status: 200 });
  const text = (body: string) => () => new Response(body, { status: 200 });
  const notFound = () => new Response("", { status: 404 });

  beforeEach(() => {
    stored = {};
    calls = [];
    replies = new Map();
    originalChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {
        storage: {
          local: {
            get: async (keys: string | string[]) => Object.fromEntries([keys].flat().map((k) => [k, structuredClone(stored[k])])),
            set: async (values: Record<string, unknown>) => void Object.assign(stored, structuredClone(values)),
            remove: async (keys: string | string[]) => [keys].flat().forEach((k) => delete stored[k]),
          },
        },
      },
    });
    mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const value = request.headers.get("Authorization");
      const known = [MAIN, OTHER].find((t) => value === `Bearer ${t.token}`);
      calls.push({
        url: request.url,
        authorization: value === null ? "なし" : (known?.id ?? "見本にない値"),
        credentials: init?.credentials ?? "指定なし",
      });
      // 想定外の URL も 404 で返し、あとの checkCalls で関数と URL を出して落とす
      return (replies.get(request.url) ?? notFound)();
    });
  });

  afterEach(() => {
    mock.restoreAll();
    if (originalChrome) Object.defineProperty(globalThis, "chrome", originalChrome);
    else Reflect.deleteProperty(globalThis, "chrome");
  });

  /** 送ったものが、順番も含めて expected と同じか。違えば、関数・URL・付いていたヘッダーを出す(トークンの値は出さない) */
  function checkCalls(fn: string, expected: Call[]) {
    const show = (list: Call[]) => list.map((c) => `  ${c.url}\n    Authorization: ${c.authorization} / credentials: ${c.credentials}`).join("\n") || "  (送っていない)";
    assert.ok(
      JSON.stringify(calls) === JSON.stringify(expected),
      `${fn} の送り先かヘッダーが違います(Authorization はトークンの id)\n実際:\n${show(calls)}\n期待:\n${show(expected)}`,
    );
  }

  /** 呼び出しの失敗は後回しにし、先に送ったものを確かめる(送り先がずれたとき、関数と URL が出るように) */
  async function run<T>(fn: string, call: () => Promise<T>, expected: Call[]): Promise<T> {
    const result = await call().then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    checkCalls(fn, expected);
    if (!result.ok) throw result.error;
    return result.value;
  }

  for (const c of TOKEN_CASES) {
    describe(`トークン: ${c.name}`, () => {
      beforeEach(() => {
        stored = structuredClone(c.stored);
      });

      const raw = (url: string): Call => ({ url, authorization: c.expected, credentials: "指定なし" });
      const api = (url: string): Call => ({ url, authorization: c.expected, credentials: "omit" });

      it("fetchGitHub: 記事の md と、同じ owner/repo の raw の URL", async () => {
        for (const [url, base] of [
          [`${RAW}/article.md`, undefined],
          [`${RAW}/cover.png`, RAW],
          ["https://raw.githubusercontent.com/owner/repo/images/cover.png", RAW],
        ] as const) {
          calls = [];
          replies.set(url, text("x"));
          await run("fetchGitHub", () => fetchGitHub(url, base), [raw(url)]);
        }
      });

      it("getFolderContents: フォルダの問い合わせにだけ送る", async () => {
        const list = `${API}/contents/posts/example?ref=main`;
        // download_url は使わない(md は raw の URL を組み立てて読む)
        replies.set(list, json([{ name: "draft.md", type: "file", download_url: "https://example.com/draft.md" }]));
        replies.set(`${RAW}/draft.md`, text("# 本文"));
        const got = await run(
          "getFolderContents(fetchMarkdownFromGitHub)",
          () => fetchMarkdownFromGitHub("https://github.com/owner/repo/tree/main/posts/example"),
          [raw(`${RAW}/article.md`), raw(`${RAW}/post.md`), api(list), raw(`${RAW}/draft.md`)],
        );
        assert.deepEqual(got, { markdown: "# 本文", baseUrl: RAW });
      });

      it("findPullArticlesOnGitHub: PR の問い合わせにだけ送る", async () => {
        const pull = `${API}/pulls/12`;
        const files = `${pull}/files?per_page=100&page=1`;
        // ブランチが別の owner(フォーク)でも、答えの中の URL には送らない
        replies.set(pull, json({ head: { sha: SHA, repo: { full_name: "fork/repo", url: "https://api.github.com/repos/fork/repo" } } }));
        replies.set(files, json([{ filename: "posts/example/article.md", status: "added", raw_url: "https://example.com/article.md" }]));
        const got = await run("findPullArticlesOnGitHub", () => findPullArticlesOnGitHub({ repo: "owner/repo", number: 12 }), [api(pull), api(files)]);
        assert.deepEqual(got.articles.map((a) => a.url), [`https://github.com/fork/repo/blob/${SHA}/posts/example/article.md`]);
      });

      it("fetchReleaseFiles: リリースの問い合わせにだけ送り、動画は読まない", async () => {
        const release = `${API}/releases/tags/v1.0`;
        const asset = (id: number) => `${API}/releases/assets/${id}`;
        const names = ["movie.mp4", "article.md", "cover.png", "ja.srt"];
        // browser_download_url は使わない(ファイルも API の問い合わせで読む)
        replies.set(release, json({ assets: names.map((name, i) => ({ id: i + 1, name, size: 10, browser_download_url: `https://example.com/${name}` })) }));
        for (const [i, name] of names.entries()) replies.set(asset(i + 1), text(name));
        const got = await run("fetchReleaseFiles", () => fetchReleaseFiles({ repo: "owner/repo", tag: "v1.0" }), [
          api(release),
          api(asset(2)),
          api(asset(3)),
          api(asset(4)),
        ]);
        assert.deepEqual(got.items.map((i) => i.path), ["article.md", "cover.png", "ja.srt"]);
        assert.deepEqual(got.skipped, ["movie.mp4"]);
      });
    });
  }

  it("fetchGitHub: 記事と違う owner/repo には、選んだトークンがあっても付けない", async () => {
    stored = { [STORAGE.githubTokens]: [MAIN], [STORAGE.githubTokenChoices]: { owner: "main", other: "main" } };
    for (const url of ["https://raw.githubusercontent.com/other/repo/main/cover.png", "https://raw.githubusercontent.com/owner/other/main/cover.png"]) {
      calls = [];
      replies.set(url, text("x"));
      await run("fetchGitHub", () => fetchGitHub(url, RAW), [{ url, authorization: "なし", credentials: "指定なし" }]);
    }
  });

  it("fetchGitHub: raw.githubusercontent.com 以外は、fetch を呼ぶ前に止まる", async () => {
    stored = { [STORAGE.githubTokens]: [MAIN] };
    for (const url of [
      "https://example.com/owner/repo/main/cover.png",
      "https://raw.githubusercontent.com.example.com/owner/repo/main/cover.png",
      "http://raw.githubusercontent.com/owner/repo/main/cover.png",
      "https://github.com/owner/repo/raw/main/cover.png",
      `${API}/contents/cover.png?ref=main`,
    ]) {
      for (const base of [RAW, undefined]) {
        await assert.rejects(run("fetchGitHub", () => fetchGitHub(url, base), []), /取りに行きません/, url);
      }
    }
  });
});
