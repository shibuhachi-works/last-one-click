// SNS(X・Threads・Bluesky・YouTube・Instagram・TikTok)の投稿には、拡張から #LastOneClick や
// 「Last One Click で下書きしました」の一文を足さない(AGENTS.md「機能を足すとき」、#413)。
// 足すのは note の記事だけ(shared/credit.ts)。ここでは、SNS の入力のコードがクレジットを使わないことと、
// md に書いた SNS の文がそのまま入る(足されも消されもしない)ことを確かめる。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { snsRequests } from "./sns.js";
import { SNS_SERVICES } from "./sns-services.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// SNS の投稿画面に文を入れるコードを、ファイル名の形で集める(SNS のファイルが増えても自動で対象になる)
const TARGETS: Array<{ dir: string; pattern: RegExp }> = [
  { dir: "shared", pattern: /^(sns|youtube)(-.*)?\.ts$/ },
  { dir: "extension/src", pattern: /^sns(-.*)?\.ts$/ },
  { dir: "extension/src/lib", pattern: /^(sns|youtube)(-.*)?\.ts$/ },
  { dir: "extension/src/lib/popup", pattern: /^sns(-.*)?\.ts$/ },
];

function snsSourceFiles(): string[] {
  return TARGETS.flatMap(({ dir, pattern }) =>
    readdirSync(join(ROOT, dir))
      .filter((name) => pattern.test(name) && !name.endsWith(".test.ts"))
      .map((name) => join(ROOT, dir, name)),
  );
}

/** クレジットを使っている形があれば、その説明を返す(無ければ空) */
function creditUses(source: string): string[] {
  const found: string[] = [];
  // shared/credit を import している(静的・動的・型だけのものも)
  if (/(?:from|import)\s*\(?\s*["'][^"']*\/credit(?:\.[jt]s)?["']/.test(source)) found.push("shared/credit を import している");
  if (source.includes("CREDIT_")) found.push("CREDIT_ を含む");
  // 文字列の LastOneClick(大文字・小文字は問わない)。ページに置く関数の名前(__lastOneClickSnsSteps など)の一部は、
  // 投稿の文に入るものではないので数えない(前後が識別子の文字のものは除く)
  if (/(?<![A-Za-z0-9_$])lastoneclick(?![A-Za-z0-9_$])/i.test(source)) found.push("LastOneClick を含む");
  if (source.includes("で下書きしました")) found.push("「で下書きしました」を含む");
  return found;
}

describe("SNS の投稿にクレジットを足さない(#413)", () => {
  it("見分け方の確かめ: クレジットを使う形は見つけ、ページに置く関数の名前は見逃す", () => {
    assert.ok(creditUses('import { withCreditHashtag } from "../../shared/credit";').length > 0);
    assert.ok(creditUses('import { withCreditHashtag } from "./credit.js";').length > 0);
    assert.ok(creditUses('const m = await import("./credit.js");').length > 0);
    assert.ok(creditUses("const t = CREDIT_HASHTAG;").length > 0);
    assert.ok(creditUses('const t = text + " #LastOneClick";').length > 0);
    assert.ok(creditUses('const t = "lastoneclick";').length > 0);
    assert.ok(creditUses('const t = "この投稿は、Last One Click で下書きしました。";').length > 0);
    assert.deepEqual(creditUses("g.__lastOneClickSnsSteps = stopping(snsSteps);"), []);
    assert.deepEqual(creditUses('const STATE_KEY = "__lastOneClickSnsStepsState";'), []);
    assert.deepEqual(creditUses('import { snsRequests } from "./sns.js";'), []);
  });

  it("SNS の入力のコードは、クレジット(shared/credit・CREDIT_・LastOneClick)を使わない", () => {
    const files = snsSourceFiles();
    // 一覧の取り違えで空振りしないように、対象が 0 本なら落とす。各置き場から 1 本以上あること
    assert.ok(files.length > 0, "SNS の入力のファイルが 1 本も見つからない");
    for (const { dir } of TARGETS) {
      assert.ok(
        files.some((f) => dirname(f) === join(ROOT, dir)),
        `${dir} に SNS の入力のファイルが見つからない(ファイル名の形を見直す)`,
      );
    }
    for (const file of files) {
      assert.deepEqual(creditUses(readFileSync(file, "utf8")), [], relative(ROOT, file));
    }
  });

  // サービスごとに、文を入れる欄の項目(x・threads・youtube_title・youtube・instagram・tiktok など)を集める
  const textKeys = [...new Set(SNS_SERVICES.flatMap((s) => s.fields.map((f) => f.key)))];

  function textsOf(md: string) {
    const { data } = parseFrontMatter(md, parseYaml);
    return data.sns ?? {};
  }

  function frontMatter(valueOf: (key: string) => string): string {
    const lines = textKeys.map((key) => `${key}: |\n  ${valueOf(key).split("\n").join("\n  ")}`);
    return `---\ntitle: 動画\n${lines.join("\n")}\n---\n\n本文\n`;
  }

  it("md に #LastOneClick を書かなければ、どのサービスの文にも LastOneClick や「で下書きしました」は入らない。md の文はそのまま", () => {
    assert.ok(textKeys.length > 0);
    assert.ok(textKeys.includes("bluesky"));
    const valueOf = (key: string) => `${key} の 1 行目\n#ショート #動画`;
    const texts = textsOf(frontMatter(valueOf));
    for (const service of SNS_SERVICES) {
      const reqs = snsRequests(service, texts);
      assert.equal(reqs.length, service.fields.length, service.id);
      for (const { field, request } of reqs) {
        assert.equal(request.text, valueOf(field.key), `${service.id}: ${field.key}`);
        assert.doesNotMatch(request.text, /lastoneclick/i, `${service.id}: ${field.key}`);
        assert.doesNotMatch(request.text, /で下書きしました/, `${service.id}: ${field.key}`);
      }
    }
  });

  it("md に #LastOneClick を自分で書いたときは、拡張は消さずにそのまま入れる", () => {
    const valueOf = (key: string) => `${key} の本文\n#LastOneClick #ショート`;
    const texts = textsOf(frontMatter(valueOf));
    for (const service of SNS_SERVICES) {
      for (const { field, request } of snsRequests(service, texts)) {
        assert.equal(request.text, valueOf(field.key), `${service.id}: ${field.key}`);
      }
    }
  });
});
