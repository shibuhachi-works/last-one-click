// ショート動画の投稿(#258): ニコニコ動画の、ページを使わない部分
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { getUiLang, setUiLang } from "./messages.js";
import { matchesService, snsFillMessage } from "./sns.js";
import { NICONICO_SERVICE } from "./sns-niconico.js";
import { snsServiceForUrl } from "./sns-services.js";

describe("ショート動画の投稿(#258): ニコニコ動画", () => {
  const lang = getUiLang();
  afterEach(() => setUiLang(lang));

  it("matchesService: ニコニコガレージの https だけ(動画を見るページでは使わない)", () => {
    for (const u of ["https://garage.nicovideo.jp/niconico-garage/video/videos/upload", "https://garage.nicovideo.jp/niconico-garage/video/videos/12345678"]) {
      assert.equal(snsServiceForUrl(u)?.id, "niconico", u);
    }
    for (const u of ["http://garage.nicovideo.jp/", "https://www.nicovideo.jp/watch/sm9", "https://garage.nicovideo.jp.example.com/", undefined]) {
      assert.equal(matchesService(NICONICO_SERVICE, u), false, String(u));
    }
  });

  it("サービスの名前は、日本語の表示では「ニコニコ動画」、ほかの言語では「niconico」", () => {
    setUiLang("ja");
    assert.equal(NICONICO_SERVICE.name, "ニコニコ動画");
    for (const l of ["en", "ko"] as const) {
      setUiLang(l);
      assert.equal(NICONICO_SERVICE.name, "niconico", l);
    }
  });

  it("snsFillMessage: 「投稿内容を確認」は自分で押すことが分かる文にする", () => {
    setUiLang("ja");
    const f = NICONICO_SERVICE.fields;
    const ok = snsFillMessage(NICONICO_SERVICE, f, ["filled", "filled"]);
    assert.equal(ok.error, false);
    assert.match(ok.text, /自分で「投稿内容を確認」を押してください/);
    assert.match(snsFillMessage(NICONICO_SERVICE, f, ["notFound", "notFound"]).text, /動画情報を入力/);
  });
});
