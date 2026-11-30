// ショート動画の投稿(#258): Instagram の、ページを使わない部分
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesService, snsFillMessage, snsRequests } from "./sns.js";
import { snsServiceForUrl } from "./sns-services.js";
import { INSTAGRAM_MAX_WEIGHT, INSTAGRAM_SERVICE } from "./sns-instagram.js";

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
