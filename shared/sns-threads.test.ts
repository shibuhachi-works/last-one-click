// ショート動画の投稿(#258): Threads の、ページを使わない部分
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesService, snsFillMessage, snsRequests } from "./sns.js";
import { SNS_SERVICES, snsServiceForUrl } from "./sns-services.js";
import { THREADS_MAX_WEIGHT, THREADS_SERVICE } from "./sns-threads.js";

describe("Threads(#258)", () => {
  it("threads.com と threads.net(www. 付きも。https)だけ", () => {
    for (const u of ["https://www.threads.com/", "https://threads.com/", "https://www.threads.net/", "https://www.threads.com/@someone"]) {
      assert.equal(matchesService(THREADS_SERVICE, u), true, u);
      assert.equal(snsServiceForUrl(u)?.id, "threads", u);
    }
    for (const u of ["http://www.threads.com/", "https://threads.com.example.com/", "https://notthreads.com/", "https://www.instagram.com/", undefined]) {
      assert.equal(matchesService(THREADS_SERVICE, u), false, String(u));
    }
  });

  it("snsRequests: md の threads: の文だけを、dialog の中の欄に入れる。文字のある欄は入れ替えない", () => {
    assert.deepEqual(snsRequests(THREADS_SERVICE, { x: "X の文" }), []);
    const reqs = snsRequests(THREADS_SERVICE, { x: "X の文", threads: "Threads の文\n#タグ" }).map((r) => r.request);
    assert.deepEqual(reqs, [{ selectors: THREADS_SERVICE.fields[0].selectors, text: "Threads の文\n#タグ", replace: false }]);
    for (const s of THREADS_SERVICE.fields[0].selectors) assert.match(s, /^div\[role="dialog"\] /, "返信の欄(dialog の外)に当たらない");
    assert.equal(THREADS_SERVICE.maxWeight, THREADS_MAX_WEIGHT);
    assert.equal(THREADS_MAX_WEIGHT, 500);
  });

  it("知らせ: 「投稿」は自分で押すことが分かる。欄が無ければ「新しいスレッド」からの案内を出す", () => {
    const f = THREADS_SERVICE.fields;
    const ok = snsFillMessage(THREADS_SERVICE, f, ["filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /自分で「投稿」を押してください/);
    assert.match(snsFillMessage(THREADS_SERVICE, f, ["notFound"]).text, /「新しいスレッド」/);
  });

  it("入れ終えた知らせは、投稿の画面の右下の「投稿」に重なるので、たたんで出す(ほかのサービスはたたまない)", () => {
    assert.equal(THREADS_SERVICE.resultCollapsed, true);
    for (const s of SNS_SERVICES.filter((x) => x.id !== "threads")) assert.ok(!s.resultCollapsed, s.id);
  });
});
