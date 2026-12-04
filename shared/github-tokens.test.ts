import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_GITHUB_TOKENS,
  NO_TOKEN,
  chooseGitHubToken,
  githubAccountOf,
  githubTokenFor,
  githubTokenLabel,
  isGitHubTokenFormat,
  normalizeGitHubTokens,
  readGitHubTokenChoices,
  readGitHubTokens,
  type GitHubToken,
} from "./github-tokens.js";

// テストだけの見本(本物のトークンではない)
const PAT_A = `github_pat_${"A".repeat(30)}`;
const PAT_B = `ghp_${"b".repeat(36)}`;
const A: GitHubToken = { id: "a", label: "仕事用", token: PAT_A };
const B: GitHubToken = { id: "b", label: "", token: PAT_B };

describe("githubAccountOf(URL のアカウント・組織)", () => {
  it("github.com・raw・API の PR の URL から、小文字で取る", () => {
    assert.equal(githubAccountOf("https://github.com/Org-A/repo/tree/main/x"), "org-a");
    assert.equal(githubAccountOf("https://github.com/org-a/repo/pull/12"), "org-a");
    assert.equal(githubAccountOf("https://raw.githubusercontent.com/org-a/repo/abc/x/post.md"), "org-a");
    assert.equal(githubAccountOf("https://api.github.com/repos/org-a/repo/pulls/12/files?page=1"), "org-a");
    assert.equal(githubAccountOf("  https://github.com/org-a/repo  "), "org-a");
  });
  it("GitHub の URL でなければ null", () => {
    for (const url of ["", "not a url", "http://github.com/org-a/repo", "https://example.com/org-a/repo", "https://github.com/", "https://api.github.com/user", "https://raw.githubusercontent.com.example.com/org-a/x"]) {
      assert.equal(githubAccountOf(url), null, url);
    }
  });
});

describe("chooseGitHubToken・githubTokenFor(送るのは選んだ 1 本だけ)", () => {
  it("覚えた選択があれば、それを使う(「なし」も覚える)", () => {
    const choices = { "org-a": "a", "org-b": "b", "org-c": NO_TOKEN };
    assert.equal(githubTokenFor([A, B], choices, "https://github.com/org-a/r/pull/1"), PAT_A);
    assert.equal(githubTokenFor([A, B], choices, "https://raw.githubusercontent.com/Org-B/r/main/x/post.md"), PAT_B);
    assert.equal(githubTokenFor([A, B], choices, "https://github.com/org-c/r"), undefined);
    // 1 本だけでも、「なし」を選んだアカウント・組織には送らない
    assert.equal(githubTokenFor([A], { "org-c": NO_TOKEN }, "https://github.com/org-c/r"), undefined);
  });
  it("選んだことが無いアカウント・組織では、1 本だけならそれ、2 本以上なら送らない", () => {
    assert.equal(chooseGitHubToken([A], {}, "org-x"), "a");
    assert.equal(chooseGitHubToken([A, B], {}, "org-x"), NO_TOKEN);
    assert.equal(chooseGitHubToken([], {}, "org-x"), NO_TOKEN);
    assert.equal(githubTokenFor([A, B], { "org-a": "a" }, "https://github.com/org-x/r"), undefined);
  });
  it("覚えたトークンが消されていれば、覚えていないのと同じ", () => {
    assert.equal(chooseGitHubToken([B], { "org-a": "a" }, "org-a"), "b");
    assert.equal(chooseGitHubToken([A, B], { "org-a": "gone" }, "org-a"), NO_TOKEN);
  });
  it("GitHub の URL でなければ、覚えた選択は使わない", () => {
    assert.equal(githubTokenFor([A, B], { "org-a": "a" }, "https://example.com/org-a/r"), undefined);
  });
});

describe("readGitHubTokens(保存した値を読む)", () => {
  it("前の版の 1 本だけの保存を、トークン 1 として読む", () => {
    assert.deepEqual(readGitHubTokens(undefined, ` ${PAT_A} `), [{ id: "t1", label: "", token: PAT_A }]);
    assert.deepEqual(readGitHubTokens(undefined, ""), []);
    assert.deepEqual(readGitHubTokens(undefined, undefined), []);
  });
  it("一覧があれば、前の版の保存は使わない。崩れた項目・重なった id は捨て、上限で切る", () => {
    assert.deepEqual(readGitHubTokens([A, { id: "a", label: "", token: PAT_B }, { id: "", token: PAT_B }, null, "x", { id: "c", token: PAT_B }], PAT_B), [A, { id: "c", label: "", token: PAT_B }]);
    const many = Array.from({ length: MAX_GITHUB_TOKENS + 3 }, (_, i) => ({ id: `t${i}`, label: "", token: PAT_A }));
    assert.equal(readGitHubTokens(many, undefined).length, MAX_GITHUB_TOKENS);
  });
  it("選択は、名前と値が文字のものだけ読む", () => {
    assert.deepEqual(readGitHubTokenChoices({ "org-a": "a", "Bad Name": "b", "org-c": 3 }), { "org-a": "a" });
    assert.deepEqual(readGitHubTokenChoices(["a"]), {});
    assert.deepEqual(readGitHubTokenChoices(undefined), {});
  });
});

describe("normalizeGitHubTokens・isGitHubTokenFormat(登録するとき)", () => {
  it("GitHub のトークンの形だけを受け付ける", () => {
    assert.equal(isGitHubTokenFormat(PAT_A), true);
    assert.equal(isGitHubTokenFormat(PAT_B), true);
    for (const s of ["", "abc", "github_pat_short", `ghx_${"b".repeat(36)}`, `${PAT_A} `, `ghp_${"b".repeat(30)}!`]) {
      assert.equal(isGitHubTokenFormat(s), false, s);
    }
  });
  it("空の行は捨て、前後の空白を外す", () => {
    assert.deepEqual(normalizeGitHubTokens([{ id: "a", label: " 仕事用 ", token: ` ${PAT_A} ` }, { id: "x", label: "空", token: "  " }]), { tokens: [A] });
  });
  it("形の違うものがあれば、呼び名を出して止める", () => {
    const r = normalizeGitHubTokens([A, { id: "x", label: "", token: "適当な文字" }]);
    assert.ok("error" in r && /「トークン 2」は GitHub のトークンの形ではありません/.test(r.error));
  });
  it(`${MAX_GITHUB_TOKENS} 本を超えると止める`, () => {
    const rows = Array.from({ length: MAX_GITHUB_TOKENS + 1 }, (_, i) => ({ id: `t${i}`, label: "", token: PAT_A }));
    assert.ok("error" in normalizeGitHubTokens(rows));
    assert.ok("tokens" in normalizeGitHubTokens(rows.slice(0, MAX_GITHUB_TOKENS)));
  });
  it("呼び名が空なら番号で出す", () => {
    assert.equal(githubTokenLabel(A, 0), "仕事用");
    assert.equal(githubTokenLabel(B, 1), "トークン 2");
  });
});
