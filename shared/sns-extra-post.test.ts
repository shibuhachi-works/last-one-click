// 追加の対応先と同じサイトの、短い投稿の画面(shared/sns-extra-post.ts)。使う画面の見分けと、サービス名を公開の場所に出さないことを見る
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isExtraSiteUrl } from "./extra-site.js";
import { isForbiddenClickText } from "./forbidden-click.js";
import { EXTRA_POST_SERVICE } from "./sns-extra-post.js";
import { snsServiceForUrl } from "./sns-services.js";

const ROOT = new URL("..", import.meta.url).pathname;
const HOST = EXTRA_POST_SERVICE.hosts[0]!;

describe("追加の対応先と同じサイトの、短い投稿の画面", () => {
  it("投稿の一覧の画面だけを見分ける。同じホストのほかの画面と、記事の編集画面のホストは別", () => {
    assert.equal(snsServiceForUrl(`https://${HOST}/tweet/all?hideReply=false`)?.id, "extra-post");
    for (const u of [`https://${HOST}/`, `https://${HOST}/mypage/home`, `https://library.${HOST}/articles/new`, `http://${HOST}/tweet/all`]) assert.equal(snsServiceForUrl(u), undefined, u);
    assert.equal(isExtraSiteUrl(`https://${HOST}/tweet/all`), false);
  });

  it("投稿のボタンは押さない文字の一覧にある", () => {
    assert.ok(isForbiddenClickText(EXTRA_POST_SERVICE.postLabel));
  });

  it("README・docs・見本に、このサイトの名前(ドメイン)を書いていない", () => {
    const files = (dir: string): string[] =>
      readdirSync(join(ROOT, dir)).flatMap((n) => {
        const p = join(dir, n);
        return n === "node_modules" ? [] : statSync(join(ROOT, p)).isDirectory() ? files(p) : /\.md$/.test(n) ? [p] : [];
      });
    const targets = ["README.md", "README.en.md", "README.ko.md", "extension/README.md", "extension/README.en.md", ...files("docs"), ...files("templates")];
    for (const f of targets) assert.ok(!readFileSync(join(ROOT, f), "utf8").includes(HOST), f);
  });
});
