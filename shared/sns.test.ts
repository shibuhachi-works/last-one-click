// ショート動画の投稿(#258)の、ページを使わない部分を確かめる。サービスの一覧(SNS_SERVICES)に足したものも、ここで一緒に見る
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { SNS_FRONT_MATTER_KEYS, matchesService, snsFillMessage, snsRequests } from "./sns.js";
import { SNS_SERVICES, snsServiceForUrl } from "./sns-services.js";
import { X_MAX_WEIGHT, X_SERVICE, xWeight } from "./sns-x.js";

describe("ショート動画の投稿(#258)", () => {
  it("front matter の x・youtube_title・youtube・instagram・tiktok を読む(複数行も)。無ければ sns は無い。note の項目には影響しない", () => {
    const md = "---\ntitle: 動画\nx: |\n  1 行目\n  #ハッシュタグ\nyoutube_title: タイトル\ninstagram: '  '\n---\n\n本文\n";
    const { data } = parseFrontMatter(md, parseYaml);
    assert.deepEqual(data.sns, { x: "1 行目\n#ハッシュタグ", youtube_title: "タイトル" });
    assert.equal(data.title, "動画");
    assert.equal(parseFrontMatter("---\ntitle: a\n---\n", parseYaml).data.sns, undefined);
  });

  it("matchesService: https で、ホストが同じ(www. 付きも)ときだけ", () => {
    for (const u of ["https://x.com/home", "https://x.com/compose/post", "https://twitter.com/home", "https://www.x.com/home"]) assert.equal(matchesService(X_SERVICE, u), true, u);
    for (const u of ["http://x.com/home", "https://xx.com/", "https://x.com.example.com/", "https://note.com/", "chrome-extension://abc/popup.html", "", undefined]) {
      assert.equal(matchesService(X_SERVICE, u), false, String(u));
    }
    assert.equal(snsServiceForUrl("https://x.com/home")?.id, "x");
    assert.equal(snsServiceForUrl("https://note.com/"), undefined);
  });

  it("サービスの一覧: id とホストが重ならず、欄の項目は front matter の名前、セレクタは 1 つ以上ある", () => {
    const ids = SNS_SERVICES.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    const hosts = SNS_SERVICES.flatMap((s) => s.hosts);
    assert.equal(new Set(hosts).size, hosts.length);
    for (const s of SNS_SERVICES) {
      assert.ok(s.fields.length > 0, s.id);
      for (const f of s.fields) {
        assert.ok((SNS_FRONT_MATTER_KEYS as readonly string[]).includes(f.key), `${s.id}: ${f.key}`);
        assert.ok(f.selectors.length > 0, `${s.id}: ${f.key}`);
      }
      // 投稿のボタンは、知らせに名前を出すだけ(押さない)
      assert.ok(s.postLabel.length > 0, s.id);
      // 知らせの色(イメージカラー)は、色の値かグラデーションだけ(CSS に入れるので、ほかの書き方をさせない)
      assert.match(s.color, /^(#[0-9a-f]{6}|linear-gradient\(\d+deg(,#[0-9a-f]{6})+\))$/, s.id);
    }
  });

  it("snsRequests: md に文がある欄だけを入れる", () => {
    assert.deepEqual(snsRequests(X_SERVICE, {}), []);
    assert.deepEqual(snsRequests(X_SERVICE, { x: "文" }).map((r) => r.request), [{ selectors: X_SERVICE.fields[0].selectors, text: "文", replace: false }]);
  });

  it("xWeight: 全角は 2、半角は 1、URL は 23", () => {
    assert.equal(xWeight("abc"), 3);
    assert.equal(xWeight("あいう"), 6);
    assert.equal(xWeight("見て https://example.com/very/long/path?x=1"), 2 * 2 + 1 + 23);
    assert.equal(xWeight("あ".repeat(140)), X_MAX_WEIGHT);
  });

  it("snsFillMessage: 入れたときも、止めたときも、投稿のボタンは自分で押すことが分かる文にする", () => {
    const f = X_SERVICE.fields;
    const ok = snsFillMessage(X_SERVICE, f, ["filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /自分で「ポストする」を押してください/);
    assert.match(snsFillMessage(X_SERVICE, f, ["notEmpty"]).text, /消さずに止めました。欄を空にしてから/);
    assert.match(snsFillMessage(X_SERVICE, f, ["notFound"]).text, /見つかりませんでした。投稿の画面/);
    for (const r of [["many"], ["failed"], undefined, []] as const) assert.equal(snsFillMessage(X_SERVICE, f, r as never).error, true, String(r));
  });

  it("snsFillMessage: 欄が 2 つのとき、入った欄と止めた欄を分けて出す", () => {
    const fields = [
      { key: "youtube_title" as const, label: "タイトル", selectors: ["#t"] },
      { key: "youtube" as const, label: "説明", selectors: ["#d"] },
    ];
    const s = { ...X_SERVICE, name: "見本", postLabel: "公開" };
    assert.match(snsFillMessage(s, fields, ["filled", "filled"]).text, /^見本 の「タイトル」・「説明」に入れました。/);
    const m = snsFillMessage(s, fields, ["filled", "notEmpty"]);
    assert.equal(m.error, true);
    assert.match(m.text, /^「タイトル」には入れました。「説明」の欄にもう文字がある/);
  });

  it("snsFillMessage: 項目ごとの結果を、空行のあとに ✓・✗ で並べる(知らせの「詳細」で開く)。項目が多ければ、見える部分は数だけ", () => {
    const fields = ["タイトル", "説明", "タグ", "子ども向けか", "再生リスト"].map((label) => ({ label }));
    const ok = snsFillMessage(X_SERVICE, fields, ["filled", "filled", "filled", "filled", "filled"]);
    const [sum, det] = ok.text.split("\n\n");
    assert.match(sum!, /^X の5 項目に入れました。/);
    assert.equal(det!.split("\n").length, 5);
    assert.match(det!, /^✓ 「タイトル」に入れました$/m);
    const ng = snsFillMessage(X_SERVICE, fields, ["filled", "filled", "notFound", "pressDone", "filled"]);
    assert.equal(ng.error, true);
    const lines = ng.text.split("\n\n")[1]!.split("\n");
    assert.equal(lines[2], "✗ 「タグ」の欄が見つかりませんでした");
    assert.match(lines[3]!, /^⚠ 「子ども向けか」にチェックを入れました/);
  });
});
