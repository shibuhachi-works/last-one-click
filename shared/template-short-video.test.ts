// templates/short-video/post.md(ショート動画の投稿の見本)と、英語版の post.en.md が、そのまま読み込めて、
// キャプションと設定の項目(SNS_FRONT_MATTER_KEYS)が全部あり、それぞれのサービスで入れる指示になるかを確かめる
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { SNS_FRONT_MATTER_KEYS, snsRequests, snsSettingRequests } from "./sns.js";
import { SNS_SERVICES } from "./sns-services.js";
import { xWeight, X_MAX_WEIGHT } from "./sns-x.js";

// 自分のチャンネルにしか無いもの(再生リストの名前)は、見本のまま試すと「見つかりませんでした」になるので、コメントにしておく
const COMMENTED_OUT = ["youtube_playlists"];

const SAMPLES = [
  { file: "post.md", languages: ["英語", "アラビア語"] },
  // 英語版は、ほかの言語を言語コード(youtube_title_ja など)で書く。Studio の画面が英語でも日本語でも同じ言語に当たる
  { file: "post.en.md", languages: ["日本語", "アラビア語"] },
];

for (const { file, languages } of SAMPLES) {
  const src = readFileSync(new URL(`../templates/short-video/${file}`, import.meta.url), "utf8");

  describe(`templates/short-video/${file}(ショート動画の投稿の見本)`, () => {
    const sns = parseFrontMatter(src, parseYaml).data.sns ?? {};

    it("キャプションと設定の項目が全部ある(自分のチャンネルにしか無いものは、コメントにして書き方だけ見せる)", () => {
      assert.deepEqual(Object.keys(sns).sort(), SNS_FRONT_MATTER_KEYS.filter((k) => !COMMENTED_OUT.includes(k)).sort());
      for (const key of COMMENTED_OUT) assert.match(src, new RegExp(`^# ${key}: `, "m"), key);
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

    it(`YouTube のほかの言語のタイトルと説明(${languages.join("・")})が読め、ハッシュタグが残る`, () => {
      const t = parseFrontMatter(src, parseYaml).data.youtubeTranslations ?? {};
      assert.deepEqual(Object.keys(t).sort(), [...languages].sort());
      for (const [language, v] of Object.entries(t)) {
        assert.match(v.title ?? "", /#Shorts$/, language);
        assert.match(v.description ?? "", /\n#LastOneClick$/, language);
        assert.ok([...(v.title ?? "")].length <= 100, language);
      }
    });

    it("youtube_thumbnail の画像が、見本と同じフォルダにある", () => {
      const path = sns.youtube_thumbnail ?? "";
      assert.match(path, /\.png$/);
      assert.ok(existsSync(new URL(`../templates/short-video/${path}`, import.meta.url)), path);
    });

    it("instagram_cover の画像が、見本と同じフォルダにある(v0.2.1 から)", () => {
      const path = sns.instagram_cover ?? "";
      assert.match(path, /\.png$/);
      assert.ok(existsSync(new URL(`../templates/short-video/${path}`, import.meta.url)), path);
    });

    it("字幕ファイル(youtube_subtitles_<言語コード>)が読め、見本と同じフォルダにある", () => {
      const subs = parseFrontMatter(src, parseYaml).data.youtubeSubtitles ?? {};
      assert.ok(Object.keys(subs).length >= 2);
      for (const path of Object.values(subs)) {
        assert.match(path, /\.srt$/);
        assert.ok(existsSync(new URL(`../templates/short-video/${path}`, import.meta.url)), path);
      }
    });

    it("YouTube のクイズ(youtube_quizzes)が読め、読めないものが無い(v0.2.4 から)", () => {
      const q = parseFrontMatter(src, parseYaml).data.youtubeQuizzes;
      assert.ok(q && q.quizzes.length >= 1);
      assert.equal(q.skipped, 0);
    });

    it("X のキャプションは上限に収まる", () => {
      assert.ok(xWeight(sns.x ?? "") <= X_MAX_WEIGHT);
    });
  });
}
