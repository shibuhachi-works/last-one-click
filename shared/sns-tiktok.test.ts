// ショート動画の投稿(#258): TikTok の、ページを使わない部分
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesService, snsFillMessage, snsRequests } from "./sns.js";
import { snsServiceForUrl } from "./sns-services.js";
import { TIKTOK_MAX_WEIGHT, TIKTOK_SERVICE } from "./sns-tiktok.js";

describe("ショート動画の投稿(#258): TikTok", () => {
  it("matchesService: tiktok.com と www.tiktok.com の https だけ", () => {
    for (const u of ["https://www.tiktok.com/tiktokstudio/upload", "https://tiktok.com/upload"]) {
      assert.equal(matchesService(TIKTOK_SERVICE, u), true, u);
      assert.equal(snsServiceForUrl(u)?.id, "tiktok", u);
    }
    for (const u of ["http://www.tiktok.com/upload", "https://tiktok.com.example.com/", "https://nottiktok.com/", "https://x.com/home", undefined]) {
      assert.equal(matchesService(TIKTOK_SERVICE, u), false, String(u));
    }
  });

  it("snsRequests: md の tiktok: を、入れ替える(replace)指示にする。無ければ入れない", () => {
    assert.deepEqual(snsRequests(TIKTOK_SERVICE, { x: "X の文" }), []);
    assert.deepEqual(
      snsRequests(TIKTOK_SERVICE, { tiktok: "キャプション #tag" }).map((r) => r.request),
      [{ selectors: TIKTOK_SERVICE.fields[0].selectors, text: "キャプション #tag", replace: true }],
    );
    assert.equal(TIKTOK_SERVICE.maxWeight, TIKTOK_MAX_WEIGHT);
    assert.equal(TIKTOK_SERVICE.weight, undefined);
  });

  it("snsFillMessage: 「投稿」は自分で押すことが分かる文にする", () => {
    const f = TIKTOK_SERVICE.fields;
    const ok = snsFillMessage(TIKTOK_SERVICE, f, ["filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /^TikTok の「キャプション」に入れました。.*自分で「投稿」を押してください/);
    assert.match(snsFillMessage(TIKTOK_SERVICE, f, ["notFound"]).text, /アップロード/);
  });
});
