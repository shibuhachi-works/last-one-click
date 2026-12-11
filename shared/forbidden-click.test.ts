import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS,
  FORBIDDEN_CLICK_SUBSTRINGS,
  FORBIDDEN_CLICK_TEXTS,
  ForbiddenClickError,
  NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS,
  assertClickAllowed,
  isForbiddenClickText,
  isForbiddenClickTextWith,
  normalizeLabel,
} from "./forbidden-click.js";
import { SNS_SERVICES } from "./sns-services.js";

describe("isForbiddenClickText", () => {
  const forbidden = [
    "投稿する",
    "公開する",
    "投稿",
    "公開",
    "有料で公開する",
    "有料で投稿する",
    "今すぐ公開する",
    "予約投稿",
    "記事を公開する",
    "更新する",
    "Publish",
    "POST",
    "Tweet",
    " 投稿する ",
    "投稿する！",
    "投　稿　す　る", // 全角スペース入り
    "公開する →",
    // SNS の投稿のボタン(#306)
    "ポストする",
    "ポスト",
    "すべてポスト",
    "シェア",
    " ポスト する ",
    "ポ　ス　ト", // 全角スペース入り
    "シェア！",
    "ﾎﾟｽﾄする", // 半角カナ
    "Post all",
    "POST ALL",
    "Tweet all",
    "Share",
  ];
  for (const t of forbidden) {
    it(`禁止: ${JSON.stringify(t)}`, () => assert.equal(isForbiddenClickText(t), true));
  }

  const allowed = [
    "公開に進む",
    "公開設定",
    "公開設定を保存",
    "下書き保存",
    "下書きに戻す",
    "画像を追加",
    "見出し画像",
    "保存",
    "適用",
    "マガジン",
    "マガジンA",
    "ハッシュタグを追加",
    "投稿一覧",
    "閉じる",
    "キャンセル",
    "有料エリア設定", // 有料の記事の、ラインを引く画面を開くボタン(押してよい)
    "ラインをこの場所に変更",
    "ポストを予約", // 完全一致だけで止めるので、派生は止めない(押すコードも無い)
    "シェア先",
    "",
    null,
    undefined,
  ];
  for (const t of allowed) {
    it(`許可: ${JSON.stringify(t)}`, () => assert.equal(isForbiddenClickText(t), false));
  }
});

describe("normalizeLabel", () => {
  it("全角英数を半角に、空白を除去、末尾記号を除去、小文字化", () => {
    assert.equal(normalizeLabel("Ｐｕｂｌｉｓｈ ！"), "publish");
    assert.equal(normalizeLabel("  公開 する  "), "公開する");
  });
});

describe("assertClickAllowed", () => {
  it("どのラベルも安全なら何も起きない", () => {
    assert.doesNotThrow(() => assertClickAllowed(["公開に進む", null, "next"]));
  });
  it("aria-label だけが禁止文字でも投げる", () => {
    assert.throws(() => assertClickAllowed(["", "投稿する"], "fillPublishSettings"), ForbiddenClickError);
  });
  it("エラー文に押そうとした文字と文脈が入る", () => {
    try {
      assertClickAllowed(["公開する"], "test");
      assert.fail("should throw");
    } catch (e) {
      assert.ok(e instanceof ForbiddenClickError);
      assert.match(e.message, /公開する/);
      assert.match(e.message, /test/);
    }
  });
});

describe("追加の対応先のページでだけ押さない文字", () => {
  it("「確認画面へ」は、どのページでも押さない", () => {
    assert.equal(isForbiddenClickText("確認画面へ"), true);
    assert.equal(isForbiddenClickText("確認画面へ →"), true);
  });

  it("「下書き保存」は、note の一覧には入れない(Playwright 版の --save が押す)", () => {
    assert.equal(isForbiddenClickText("下書き保存"), false);
  });

  for (const t of ["下書き保存", "下書き保存する", "確認画面へ", "確認画面へ進む", "公開", "投稿する"]) {
    it(`追加の対応先では禁止: ${t}`, () => {
      assert.equal(isForbiddenClickTextWith(t, EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS), true);
      assert.throws(() => assertClickAllowed([t], "test", EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS), ForbiddenClickError);
    });
  }

  it("記事の設定を開くボタンなどは押せる", () => {
    assert.doesNotThrow(() => assertClickAllowed(["記事の設定", "閉じる", null], "test", EXTRA_SITE_FORBIDDEN_CLICK_SUBSTRINGS));
  });
});

describe("note の書き換えのあいだだけ押さない文字(#193)", () => {
  for (const t of ["下書き保存", "下書き保存する", "公開に進む", " 公開に進む →", "下書き 保存"]) {
    it(`書き換えのあいだは禁止: ${JSON.stringify(t)}`, () => {
      assert.equal(isForbiddenClickTextWith(t, NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS), true);
      assert.throws(() => assertClickAllowed([null, t], "test", NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS), ForbiddenClickError);
    });
    it(`一覧を渡さなければ、今までどおり禁止にならない: ${JSON.stringify(t)}`, () => {
      assert.equal(isForbiddenClickText(t), false);
      assert.equal(isForbiddenClickTextWith(t, []), false);
      assert.doesNotThrow(() => assertClickAllowed([t], "test"));
    });
  }

  it("書き換えの工程が押すもの(メニューを開く・目次・画像の保存の確認)は、書き換えのあいだも押せる", () => {
    assert.doesNotThrow(() => assertClickAllowed(["メニューを開く", "目次", "画像をアップロード", "保存", "+"], "test", NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS));
  });

  it("書き換えのあいだも、全体の一覧はそのまま効く", () => {
    for (const t of ["更新する", "投稿する", "公開"]) assert.equal(isForbiddenClickTextWith(t, NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS), true);
  });

  it("全体の一覧には「下書き保存」「公開に進む」を入れない(新しい下書きの流れと Playwright 版の --save が押す)", () => {
    for (const t of NOTE_REWRITE_FORBIDDEN_CLICK_SUBSTRINGS) {
      assert.ok(!FORBIDDEN_CLICK_TEXTS.includes(t), t);
      assert.ok(!FORBIDDEN_CLICK_SUBSTRINGS.includes(t), t);
    }
  });
});

describe("SNS の投稿のボタン(#306)", () => {
  // サービスを足したときに、投稿のボタンの文字を一覧に足し忘れると落ちる
  for (const service of SNS_SERVICES) {
    it(`${service.name} の「${service.postLabel}」は押さない`, () => {
      assert.equal(isForbiddenClickText(service.postLabel), true);
      assert.throws(() => assertClickAllowed([service.postLabel], service.name), ForbiddenClickError);
    });
  }
});
