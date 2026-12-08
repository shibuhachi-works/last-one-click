// ショート動画の投稿(#258): Instagram の、ページを使わない部分
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "./article.js";
import { SNS_FRONT_MATTER_KEYS, matchesService, settingChoices, snsFillMessage, snsRequests, snsSettingRequests } from "./sns.js";
import { snsServiceForUrl } from "./sns-services.js";
import { INSTAGRAM_COVER_SELECTORS, INSTAGRAM_MAX_WEIGHT, INSTAGRAM_RATIOS, INSTAGRAM_SERVICE, INSTAGRAM_STEPS } from "./sns-instagram.js";

describe("Instagram(#258)", () => {
  it("instagram.com と www.instagram.com(https)だけ", () => {
    for (const u of ["https://www.instagram.com/", "https://instagram.com/", "https://www.instagram.com/create/select/"]) {
      assert.equal(matchesService(INSTAGRAM_SERVICE, u), true, u);
      assert.equal(snsServiceForUrl(u)?.id, "instagram", u);
    }
    for (const u of ["http://www.instagram.com/", "https://instagram.com.example.com/", "https://notinstagram.com/", "https://x.com/home", "https://example.com/", undefined]) {
      assert.equal(matchesService(INSTAGRAM_SERVICE, u), false, String(u));
    }
  });

  it("snsRequests: md の instagram: の文だけを入れる。文字のある欄は入れ替えない", () => {
    assert.deepEqual(snsRequests(INSTAGRAM_SERVICE, { x: "X の文" }), []);
    assert.deepEqual(
      snsRequests(INSTAGRAM_SERVICE, { x: "X の文", instagram: "キャプション\n#タグ" }).map((r) => r.request),
      [{ selectors: INSTAGRAM_SERVICE.fields[0].selectors, text: "キャプション\n#タグ", replace: false }],
    );
    assert.equal(INSTAGRAM_SERVICE.maxWeight, INSTAGRAM_MAX_WEIGHT);
    assert.equal(INSTAGRAM_MAX_WEIGHT, 2200);
    assert.equal(INSTAGRAM_SERVICE.weight, undefined);
  });

  it("知らせ: 「シェア」は自分で押すことが分かる。欄が無ければ「作成」からの案内を出す", () => {
    const f = INSTAGRAM_SERVICE.fields;
    const ok = snsFillMessage(INSTAGRAM_SERVICE, f, ["filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /自分で「シェア」を押してください/);
    assert.match(snsFillMessage(INSTAGRAM_SERVICE, f, ["notFound"]).text, /「作成」から動画を選び/);
  });
});

describe("Instagram の設定(スイッチ。#258)", () => {
  it("snsSettingRequests: はい ならオン、いいえ ならオフ。分からない値は invalid", () => {
    const reqs = snsSettingRequests(INSTAGRAM_SERVICE, { instagram_ai_label: "いいえ", instagram_hide_likes: "true", instagram_comments_off: "たぶん", instagram: "キャプション" });
    assert.deepEqual(
      reqs.map((r) => r.request),
      [
        { kind: "switch", label: "AI ラベル", selectors: ['div[role="dialog"] input[role="switch"]'], rowText: ["AIラベルを追加", "Add AI label"], on: false },
        {
          kind: "switch",
          label: "「いいね！」数と閲覧数を隠す",
          selectors: ['div[role="dialog"] input[role="switch"]'],
          rowText: ["「いいね！」数と閲覧数を非表示にする", "Hide like and view counts"],
          on: true,
        },
        { kind: "invalid", label: "コメントをオフ" },
      ],
    );
    assert.deepEqual(settingChoices(reqs[2]!.setting), { はい: [], いいえ: [] });
  });
});

describe("Instagram の比率・カバーと、段に分かれた画面(v0.2.1 から)", () => {
  const sns = (fm: string) => parseFrontMatter(`---\n${fm}\n---\n\n本文\n`, parseYaml).data.sns ?? {};

  it("front matter の instagram_ratio・instagram_cover を読む(9:16 は引用符なしでも文字のまま。カバーは md からの相対パスのまま)", () => {
    assert.deepEqual(sns("instagram_ratio: 9:16\ninstagram_cover: ./cover.png"), { instagram_ratio: "9:16", instagram_cover: "./cover.png" });
    assert.deepEqual(sns("instagram_ratio: 1:1"), { instagram_ratio: "1:1" });
    assert.deepEqual(sns("instagram_ratio: 16:9"), { instagram_ratio: "16:9" });
    assert.deepEqual(sns('instagram_ratio: "元の比率"\ninstagram_cover: "  "'), { instagram_ratio: "元の比率" });
    assert.ok(SNS_FRONT_MATTER_KEYS.includes("instagram_ratio"));
    assert.ok(SNS_FRONT_MATTER_KEYS.includes("instagram_cover"));
  });

  it("比率は 元の比率・1:1・9:16・16:9 のどれか(original・オリジナル・全角の ９：１６ も可)。ほかは invalid", () => {
    const ratio = (v: string) => snsSettingRequests(INSTAGRAM_SERVICE, { instagram_ratio: v })[0]!.request;
    for (const [v, want] of [
      ["9:16", "9:16"],
      [" ９：１６ ", "9:16"],
      ["1:1", "1:1"],
      ["16:9", "16:9"],
      ["元の比率", "元の比率"],
      ["original", "元の比率"],
      ["Original", "元の比率"],
      ["オリジナル", "元の比率"],
    ] as const) {
      const r = ratio(v);
      assert.equal(r.kind, "menu", v);
      assert.deepEqual((r as Extract<typeof r, { kind: "menu" }>).texts, INSTAGRAM_RATIOS[want], v);
    }
    for (const v of ["4:5", "3:4", "縦長"]) assert.equal(ratio(v).kind, "invalid", v);
    assert.deepEqual(Object.keys(settingChoices(snsSettingRequests(INSTAGRAM_SERVICE, { instagram_ratio: "x" })[0]!.setting) ?? {}), ["元の比率", "1:1", "9:16", "16:9"]);
  });

  it("カバーは画像の設定の指示になる(画像はポップアップが md の場所から見つけて付ける)", () => {
    const [r] = snsSettingRequests(INSTAGRAM_SERVICE, { instagram_cover: " ./cover.png " });
    assert.deepEqual(r!.request, { kind: "image", label: "カバー", selectors: INSTAGRAM_COVER_SELECTORS, path: "./cover.png" });
  });

  it("段は「切り取る」→「編集」→ キャプションで、Instagram の項目はどれかの段に 1 回だけ入る。最後の段はキャプション", () => {
    assert.equal(INSTAGRAM_SERVICE.steps, INSTAGRAM_STEPS);
    assert.deepEqual(INSTAGRAM_STEPS.screens.map((s) => s.id), ["crop", "edit", "caption"]);
    const keys = INSTAGRAM_STEPS.screens.flatMap((s) => s.keys);
    const instagramKeys = [...INSTAGRAM_SERVICE.fields, ...(INSTAGRAM_SERVICE.settings ?? [])].map((f) => f.key);
    assert.deepEqual([...keys].sort(), [...instagramKeys].sort());
    assert.equal(new Set(keys).size, keys.length);
    assert.deepEqual(INSTAGRAM_STEPS.screens.map((s) => s.last === true), [false, false, true]);
    // 「次へ」は日本語と英語の両方。「シェア」は押さない文字に入っている
    assert.deepEqual(INSTAGRAM_STEPS.next.text, ["次へ", "Next"]);
    for (const w of ["シェア", "Share"]) assert.ok(INSTAGRAM_STEPS.forbid.includes(w), w);
    for (const w of INSTAGRAM_STEPS.next.text) assert.ok(!INSTAGRAM_STEPS.forbid.some((f) => w.includes(f)), w);
  });
});
