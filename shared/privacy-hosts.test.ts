import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { EXTRA_SITE_HOST, EXTRA_SITE_ORIGIN } from "./extra-site.js";

// 拡張の接続先を足したのにプライバシーポリシーへ書き忘れること、
// 追加の対応先のドメインを文書(md)に書いてしまうことを、CI で止める(#420)

const root = fileURLToPath(new URL("..", import.meta.url));

type Manifest = { host_permissions?: string[]; optional_host_permissions?: string[] };

/** `https://<host>/*` の形からホスト名を取る。ワイルドカードのホストなど、ほかの形なら落とす */
function hostOf(pattern: string): string {
  const match = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/\*$/.exec(pattern);
  assert.ok(
    match,
    `manifest の接続先「${pattern}」は https://<host>/* の形ではありません(ワイルドカードのホストは使わない)。docs/PRIVACY.md と照らせるよう、このテストも直す`,
  );
  return match[1];
}

/** 文の中にホスト名がそのまま出てくるか(「editor.note.com」の中の「note.com」は数えない) */
function mentionsHost(text: string, host: string): boolean {
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9.-])${escaped}(?![A-Za-z0-9-])`, "i").test(text);
}

describe("プライバシーポリシーに、manifest の接続先が全部書いてある", () => {
  it("hostOf は https://<host>/* だけを受け付ける", () => {
    assert.equal(hostOf("https://note.com/*"), "note.com");
    assert.throws(() => hostOf("https://*.example.com/*"));
    assert.throws(() => hostOf("<all_urls>"));
    assert.throws(() => hostOf("http://example.com/*"));
  });

  it("mentionsHost は、別のホストの一部を数えない", () => {
    assert.equal(mentionsHost("editor.note.com に送る", "note.com"), false);
    assert.equal(mentionsHost("note.com に送る", "note.com"), true);
    assert.equal(mentionsHost("(https://note.com/)", "note.com"), true);
  });

  it("追加の対応先以外の host_permissions・optional_host_permissions のホストが docs/PRIVACY.md に出てくる", () => {
    const manifest: Manifest = JSON.parse(readFileSync(`${root}extension/manifest.json`, "utf8"));
    const privacy = readFileSync(`${root}docs/PRIVACY.md`, "utf8");
    const patterns = [...(manifest.host_permissions ?? []), ...(manifest.optional_host_permissions ?? [])].filter(
      (pattern) => pattern !== EXTRA_SITE_ORIGIN,
    );
    assert.ok(patterns.length > 0, "manifest に接続先が 1 つもありません");
    const missing = patterns.map(hostOf).filter((host) => !mentionsHost(privacy, host));
    assert.deepEqual(
      missing,
      [],
      `docs/PRIVACY.md に書いていない接続先があります: ${missing.join(", ")}。接続先を足したら、プライバシーポリシーにも書く`,
    );
  });
});

describe("追加の対応先のドメインを md に書かない", () => {
  it("リポで追跡している md のどれにも、追加の対応先のホスト名が出てこない", () => {
    const files = execFileSync("git", ["ls-files", "-z", "--", "*.md"], { cwd: root, encoding: "utf8" })
      .split("\0")
      .filter((file) => file !== "" && !file.split("/").includes("node_modules"));
    assert.ok(files.length > 0, "git ls-files で md が見つかりません");
    // サブドメインや URL の一部も見つけるよう、区切りを見ずに探す。失敗の文にホスト名を出さない(ファイル名だけを出す)
    const host = EXTRA_SITE_HOST.toLowerCase();
    const found = files.filter((file) => readFileSync(`${root}${file}`, "utf8").toLowerCase().includes(host));
    assert.deepEqual(
      found,
      [],
      `追加の対応先のドメインが md に書かれています: ${found.join(", ")}。文書では「追加の対応先」と呼ぶ(AGENTS.md)`,
    );
  });
});
