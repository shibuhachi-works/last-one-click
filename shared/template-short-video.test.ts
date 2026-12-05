// templates/short-video/post.md(ショート動画の投稿の見本)が、そのまま読み込めて、
// キャプションと設定の項目(SNS_FRONT_MATTER_KEYS)が全部あり、それぞれのサービスで入れる指示になるかを確かめる
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { SNS_FRONT_MATTER_KEYS, snsRequests, snsSettingRequests } from "./sns.js";
import { SNS_SERVICES } from "./sns-services.js";
import { xWeight, X_MAX_WEIGHT } from "./sns-x.js";

const src = readFileSync(new URL("../templates/short-video/post.md", import.meta.url), "utf8");

describe("templates/short-video/post.md(ショート動画の投稿の見本)", () => {
  const sns = parseFrontMatter(src, parseYaml).data.sns ?? {};

  it("キャプションと設定の項目が全部ある", () => {
    assert.deepEqual(Object.keys(sns).sort(), [...SNS_FRONT_MATTER_KEYS].sort());
  });

  it("ハッシュタグがキャプションに残る(\"…\" で囲んである)", () => {
    for (const key of ["x", "threads", "instagram", "tiktok"] as const) assert.match(sns[key] ?? "", /#LastOneClick$/, key);
    assert.match(sns.youtube_title ?? "", /#Shorts$/);
    assert.match(sns.youtube ?? "", /\n#LastOneClick/);
  });

  it("どのサービスでも、すべての項目が入れる指示になる(値の書き方の誤り・invalid が無い)", () => {
    for (const service of SNS_SERVICES) {
      for (const r of snsRequests(service, sns)) assert.ok(r.request.text.trim(), `${service.id}: ${r.field.key}`);
      for (const r of snsSettingRequests(service, sns)) assert.notEqual(r.request.kind, "invalid", `${service.id}: ${r.setting.key}`);
    }
  });

  it("YouTube のほかの言語のタイトルと説明(英語・アラビア語)が読め、ハッシュタグが残る", () => {
    const t = parseFrontMatter(src, parseYaml).data.youtubeTranslations ?? {};
    assert.deepEqual(Object.keys(t), ["英語", "アラビア語"]);
    for (const [language, v] of Object.entries(t)) {
      assert.match(v.title ?? "", /#Shorts$/, language);
      assert.match(v.description ?? "", /\n#LastOneClick$/, language);
      assert.ok([...(v.title ?? "")].length <= 100, language);
    }
  });

  it("X のキャプションは上限に収まる", () => {
    assert.ok(xWeight(sns.x ?? "") <= X_MAX_WEIGHT);
  });
});
