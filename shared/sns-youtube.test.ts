// ショート動画の投稿(#258): YouTube(YouTube Studio)の、ページを使わない部分を確かめる
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesService, snsFillMessage, snsRequests } from "./sns.js";
import { snsServiceForUrl } from "./sns-services.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

describe("ショート動画の投稿: YouTube(#258)", () => {
  it("YouTube Studio(studio.youtube.com)のときだけ。youtube.com・www.youtube.com の動画のページでは出さない", () => {
    for (const u of ["https://studio.youtube.com/channel/UCxxxx/videos/upload", "https://studio.youtube.com/"]) {
      assert.equal(matchesService(YOUTUBE_SERVICE, u), true, u);
      assert.equal(snsServiceForUrl(u)?.id, "youtube", u);
    }
    for (const u of ["https://youtube.com/", "https://www.youtube.com/watch?v=abc", "https://m.youtube.com/", "http://studio.youtube.com/", "https://studio.youtube.com.example.com/"]) {
      assert.equal(matchesService(YOUTUBE_SERVICE, u), false, u);
      assert.equal(snsServiceForUrl(u), undefined, u);
    }
  });

  it("snsRequests: タイトルは入れ替える(Studio が先にファイル名を入れるため)。説明は、文字があれば消さない", () => {
    const [title, desc] = YOUTUBE_SERVICE.fields;
    assert.deepEqual(
      snsRequests(YOUTUBE_SERVICE, { youtube_title: "動画のタイトル", youtube: "説明\n#ハッシュタグ" }).map((r) => r.request),
      [
        { selectors: title.selectors, text: "動画のタイトル", replace: true },
        { selectors: desc.selectors, text: "説明\n#ハッシュタグ", replace: false },
      ],
    );
    // md に文が無い欄は入れない。x: は YouTube には入れない
    assert.deepEqual(snsRequests(YOUTUBE_SERVICE, { youtube: "説明だけ", x: "X の文" }).map((r) => r.field.key), ["youtube"]);
    assert.deepEqual(snsRequests(YOUTUBE_SERVICE, { x: "X の文" }), []);
  });

  it("snsFillMessage: 「公開」は自分で押すことが分かる文にする。欄が無ければ「詳細」を開く案内を出す", () => {
    const f = YOUTUBE_SERVICE.fields;
    const ok = snsFillMessage(YOUTUBE_SERVICE, f, ["filled", "filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /「タイトル」・「説明」に入れました/);
    assert.match(ok.text, /自分で「公開」を押してください/);
    const nf = snsFillMessage(YOUTUBE_SERVICE, f, ["notFound", "notFound"]);
    assert.equal(nf.error, true);
    assert.match(nf.text, /「詳細」/);
  });
});
