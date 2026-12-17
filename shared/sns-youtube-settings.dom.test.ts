// ショート動画の投稿(#258): YouTube Studio の「詳細」の設定(タグ・ラジオボタン)を、extension/src/sns-settings.ts と同じ関数で入れる。
// 似せたページは、2026-12-02 にメンテナーが保存した「詳細」の画面の HTML の作り(tp-yt-paper-radio-button の name・ytcp-chip-bar の input#text-input)に合わせた。
// 押すのは md で選んだラジオボタンだけで、「公開」「次へ」は押さないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsSettingRequests, type SnsFrontMatterKey } from "./sns.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";

/** 拡張のビルドと同じく esbuild でまとめた sns-settings.js(ページに入れると globalThis.__lastOneClickSnsSettings が置かれる) */
function settingsScript(): string {
  const out = buildSync({
    entryPoints: [new URL("../extension/src/sns-settings.ts", import.meta.url).pathname],
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

const radio = (name: string, label: string, checked = false) =>
  `<tp-yt-paper-radio-button name="${name}" role="radio" aria-checked="${checked}"><div id="radioLabel">${label}</div></tp-yt-paper-radio-button>`;

// 「詳細」に似せたページ。ラジオボタンは押すと同じ組の中で 1 つだけ選ばれる。タグの欄は Enter で入っている文字をチップにする
// collapsed は「すべて表示」がたたまれた状態(中の欄は DOM にあるが表示されない)。toggle が無ければ、開くボタンも無い
const studio = (opts: { chips?: string[]; kidsChecked?: boolean; noAdvanced?: boolean; collapsed?: boolean; noToggle?: boolean; ageFolded?: boolean } = {}) => `<!doctype html><html><body>
<ytcp-uploads-dialog>
  <div id="audience">
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_MADE_FOR_KIDS_MFK", "はい、子ども向けです")}
      ${radio("VIDEO_MADE_FOR_KIDS_NOT_MFK", "いいえ、子ども向けではありません", opts.kidsChecked)}
    </tp-yt-paper-radio-group>
    ${opts.ageFolded ? '<button type="button" id="age-toggle"><h3 id="age-restriction-label">年齢制限</h3></button>' : ""}
    <tp-yt-paper-radio-group id="age-group"${opts.ageFolded ? " hidden" : ""}>
      ${radio("VIDEO_AGE_RESTRICTION_SELF", "はい、動画を 18 歳以上の視聴者のみに制限します")}
      ${radio("VIDEO_AGE_RESTRICTION_NONE", "いいえ、動画を 18 歳以上の視聴者のみに制限しません")}
    </tp-yt-paper-radio-group>
  </div>
  ${
    opts.noAdvanced
      ? ""
      : `${opts.noToggle ? "" : `<ytcp-video-metadata-editor><ytcp-button id="toggle-button">${opts.collapsed ? "すべて表示" : "折りたたむ"}</ytcp-button></ytcp-video-metadata-editor>`}
  <div id="advanced"${opts.collapsed ? " hidden" : ""}>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_PAID_PRODUCT_PLACEMENT_NOTIFY", "はい、この動画には有料プロモーションが含まれています")}
      ${radio("VIDEO_PAID_PRODUCT_PLACEMENT_NO", "いいえ、この動画には有料プロモーションは含まれていません")}
    </tp-yt-paper-radio-group>
    <tp-yt-paper-radio-group>
      ${radio("VIDEO_HAS_ALTERED_CONTENT_YES", "はい")}
      ${radio("VIDEO_HAS_ALTERED_CONTENT_NO", "いいえ")}
    </tp-yt-paper-radio-group>
    <tp-yt-paper-radio-group>
      ${radio("REMIX_SOURCE_OPTION_OPT_IN", "動画と音声のリミックスを許可", true)}
      ${radio("REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS", "音声のリミックスのみを許可")}
    </tp-yt-paper-radio-group>
    <ytcp-form-input-container id="tags-container"><div id="outer"><div id="child-input"><ytcp-free-text-chip-bar>
      <ytcp-chip-bar id="chip-bar"><div class="chip-and-bar"><span id="chips">${(opts.chips ?? []).map((c) => `<ytcp-chip>${c}</ytcp-chip>`).join("")}</span><input aria-label="タグ" id="text-input" placeholder="タグを追加"></div></ytcp-chip-bar>
    </ytcp-free-text-chip-bar></div></div></ytcp-form-input-container>
  </div>`
  }
  <button type="button" id="next" onclick="window.pressed.push('次へ')">次へ</button>
  <button type="button" id="publish" onclick="window.pressed.push('公開')">公開</button>
</ytcp-uploads-dialog>
<script>
{ // setContent は同じ window に書き直すので、ブロックで包む(const を重ねて宣言しない)
  window.pressed = [];
  window.clicks = [];
  window.toggles = 0;
  const toggle = document.getElementById("toggle-button");
  toggle?.addEventListener("click", () => {
    window.toggles++;
    // 本物と同じく、少し遅れて開く
    setTimeout(() => {
      const adv = document.getElementById("advanced");
      adv.hidden = !adv.hidden;
      toggle.textContent = adv.hidden ? "すべて表示" : "折りたたむ";
    }, 150);
  });
  for (const r of document.querySelectorAll("tp-yt-paper-radio-button")) {
    r.addEventListener("click", () => {
      window.clicks.push(r.getAttribute("name"));
      for (const s of r.parentElement.children) s.setAttribute("aria-checked", String(s === r));
    });
  }
  // 「年齢制限」の枠(実機 2026-12-09: ラジオボタンは DOM にあるが、見出しのボタンを押すまで見えない)
  document.getElementById("age-toggle")?.addEventListener("click", () => {
    window.pressed.push("年齢制限");
    setTimeout(() => { document.getElementById("age-group").hidden = false; }, 150);
  });
  const input = document.getElementById("text-input");
  input?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !input.value.trim()) return;
    const chip = document.createElement("ytcp-chip");
    chip.textContent = input.value.trim();
    document.getElementById("chips").append(chip);
    input.value = "";
  });
}
</script>
</body></html>`;

describe("fillSnsSettings: YouTube Studio の「詳細」の設定(DOM。#258)", () => {
  let browser: Browser;
  let page: Page;
  let script = "";

  before(async () => {
    script = settingsScript();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  async function run(html: string, texts: Partial<Record<SnsFrontMatterKey, string>>) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const requests = snsSettingRequests(YOUTUBE_SERVICE, texts).map((r) => r.request);
    return page.evaluate(async ({ requests, expand }) => {
      const w = window as unknown as { __lastOneClickSnsSettings: (r: unknown, e: unknown) => Promise<string[]>; pressed: string[]; clicks: string[]; toggles: number };
      const results = await w.__lastOneClickSnsSettings(requests, expand);
      const checked = Array.from(document.querySelectorAll('tp-yt-paper-radio-button[aria-checked="true"]')).map((r) => r.getAttribute("name"));
      const chips = Array.from(document.querySelectorAll("ytcp-chip")).map((c) => c.textContent);
      const input = (document.getElementById("text-input") as HTMLInputElement | null)?.value ?? null;
      return { results, checked, chips, input, pressed: w.pressed, clicks: w.clicks, toggles: w.toggles };
    }, { requests, expand: YOUTUBE_SERVICE.expand });
  }

  it("md で選んだ値のラジオボタンだけを押し、タグを 1 つずつ入れる。「公開」「次へ」は押さない", async () => {
    const r = await run(studio(), {
      youtube_tags: "見本のタグ, 個人開発",
      youtube_kids: "いいえ",
      youtube_age_restriction: "いいえ",
      youtube_paid_promotion: "いいえ",
      youtube_ai: "いいえ",
      youtube_remix: "音声のみ",
    });
    assert.deepEqual(r.results, ["filled", "filled", "filled", "filled", "filled", "filled"]);
    assert.deepEqual(r.chips, ["見本のタグ", "個人開発"]);
    assert.equal(r.input, "");
    assert.deepEqual(r.checked, [
      "VIDEO_MADE_FOR_KIDS_NOT_MFK",
      "VIDEO_AGE_RESTRICTION_NONE",
      "VIDEO_PAID_PRODUCT_PLACEMENT_NO",
      "VIDEO_HAS_ALTERED_CONTENT_NO",
      "REMIX_SOURCE_OPTION_VISUAL_OPT_OUT_AND_PERFORM_ACTIONS",
    ]);
    assert.deepEqual(r.pressed, []);
  });

  it("もう選ばれているボタンは押さない。もう入っているタグは重ねない", async () => {
    const r = await run(studio({ chips: ["見本のタグ"], kidsChecked: true }), {
      youtube_tags: "[見本のタグ, 個人開発]",
      youtube_kids: "いいえ",
      youtube_remix: "動画と音声",
    });
    assert.deepEqual(r.results, ["filled", "filled", "filled"]);
    assert.deepEqual(r.chips, ["見本のタグ", "個人開発"]);
    assert.deepEqual(r.clicks, []);
    assert.deepEqual(r.pressed, []);
  });

  it("タグはチップ 1 つずつの完全一致で見る。「動画公開」のような文字のタグも入れる(タグの文字は押さない文字の判定に入れない)", async () => {
    const r = await run(studio({ chips: ["アプリ開発"] }), { youtube_tags: "開発, 動画公開, 保存方法" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.chips, ["アプリ開発", "開発", "動画公開", "保存方法"]);
    assert.equal(r.input, "");
    assert.deepEqual(r.pressed, []);
  });

  it("「すべて表示」がたたまれていれば 1 回だけ押して開き、中の設定(有料プロモーション・AI の使用・タグ)を入れる(2026-12-02 の実機で入らなかった件)", async () => {
    const r = await run(studio({ collapsed: true }), {
      youtube_tags: "見本のタグ, 個人開発",
      youtube_kids: "いいえ",
      youtube_paid_promotion: "いいえ",
      youtube_ai: "いいえ",
    });
    assert.equal(r.toggles, 1);
    assert.deepEqual(r.results, ["filled", "filled", "filled", "filled"]);
    assert.deepEqual(r.chips, ["見本のタグ", "個人開発"]);
    assert.deepEqual(r.checked, ["VIDEO_MADE_FOR_KIDS_NOT_MFK", "VIDEO_PAID_PRODUCT_PLACEMENT_NO", "VIDEO_HAS_ALTERED_CONTENT_NO", "REMIX_SOURCE_OPTION_OPT_IN"]);
    assert.deepEqual(r.pressed, []);
  });

  it("「年齢制限」のラジオボタンがたたまれていれば、見出しのボタンを 1 回押して開いてから選ぶ(2026-12-09 の実機で見つからなかった件)", async () => {
    const r = await run(studio({ ageFolded: true }), { youtube_kids: "いいえ", youtube_age_restriction: "いいえ" });
    assert.deepEqual(r.results, ["filled", "filled"]);
    assert.deepEqual(r.checked, ["VIDEO_MADE_FOR_KIDS_NOT_MFK", "VIDEO_AGE_RESTRICTION_NONE", "REMIX_SOURCE_OPTION_OPT_IN"]);
    assert.deepEqual(r.pressed, ["年齢制限"]);
  });

  it("「すべて表示」が開いていれば押さない(閉じない)", async () => {
    const r = await run(studio(), { youtube_ai: "いいえ" });
    assert.equal(r.toggles, 0);
    assert.deepEqual(r.results, ["filled"]);
  });

  it("たたまれていて開けないとき、表示されていない欄は押さずに notFound(「入れました」と出さない)", async () => {
    const r = await run(studio({ collapsed: true, noToggle: true }), { youtube_tags: "見本のタグ", youtube_kids: "いいえ", youtube_ai: "いいえ" });
    assert.deepEqual(r.results, ["notFound", "filled", "notFound"]);
    assert.deepEqual(r.clicks, ["VIDEO_MADE_FOR_KIDS_NOT_MFK"]);
    assert.deepEqual(r.chips, []);
  });

  it("値が分からないものは何もしない(invalid)。「すべて表示」を開いていなくて欄が無ければ notFound", async () => {
    const r = await run(studio({ noAdvanced: true }), {
      youtube_tags: "見本のタグ",
      youtube_kids: "たぶん",
      youtube_age_restriction: "no",
      youtube_paid_promotion: "いいえ",
    });
    assert.deepEqual(r.results, ["notFound", "invalid", "filled", "notFound"]);
    assert.deepEqual(r.clicks, ["VIDEO_AGE_RESTRICTION_NONE"]);
    assert.deepEqual(r.pressed, []);
  });

  // 「再生リスト」の「選択」で開くダイアログ(2026-12-07 に保存した HTML の作り)。開くと aria-hidden が外れ、チェックボックスは押すと aria-checked が変わる。
  // 「完了」で閉じる。withDone が false なら「完了」が無い。doneIgnored なら「完了」を押しても閉じない
  const playlists = (names: string[], opts: { checked?: string[]; withDone?: boolean; doneIgnored?: boolean } = {}) => {
    const rows = names
      .map(
        (n, i) => `<div class="row" role="listitem"><label id="checkbox-item-${i}"><ytcp-checkbox-lit aria-labelledby="checkbox-label-${i}">
          <div id="checkbox" role="checkbox" aria-checked="${(opts.checked ?? []).includes(n)}" aria-labelledby="checkbox-label-${i}"></div></ytcp-checkbox-lit>
          <span class="checkbox-label" id="checkbox-label-${i}"><span class="label label-text">${n}</span></span></label></div>`,
      )
      .join("");
    return studio({ noAdvanced: true }).replace(
      "</ytcp-uploads-dialog>",
      `<ytcp-video-metadata-playlists><ytcp-text-dropdown-trigger><ytcp-dropdown-trigger role="button" aria-label="再生リストを選択"><span>選択</span></ytcp-dropdown-trigger></ytcp-text-dropdown-trigger></ytcp-video-metadata-playlists>
      </ytcp-uploads-dialog>
      <ytcp-playlist-dialog><tp-yt-paper-dialog id="dialog" role="dialog" aria-hidden="true" style="display:none">
        <ytcp-checkbox-group id="playlists-list"><div id="items" role="list">${rows}</div></ytcp-checkbox-group>
        <div class="action-buttons">
          <ytcp-button class="new-playlist-button"><button aria-label="新しい再生リスト" onclick="window.pressed.push('新しい再生リスト')">新しい再生リスト</button></ytcp-button>
          ${opts.withDone === false ? "" : `<ytcp-button class="done-button"><button aria-label="完了" onclick="window.closeLists()">完了</button></ytcp-button>`}
        </div>
      </tp-yt-paper-dialog></ytcp-playlist-dialog>
      <script>{
        const d = document.querySelector("ytcp-playlist-dialog #dialog");
        window.listOpens = 0;
        window.closeLists = () => { window.pressed.push("完了"); if (${opts.doneIgnored === true}) return; d.setAttribute("aria-hidden", "true"); d.style.display = "none"; };
        document.querySelector("ytcp-dropdown-trigger").addEventListener("click", () => {
          window.listOpens++;
          setTimeout(() => { d.removeAttribute("aria-hidden"); d.style.display = "block"; }, 150);
        });
        for (const b of document.querySelectorAll('[role="checkbox"]')) b.addEventListener("click", () => b.setAttribute("aria-checked", String(b.getAttribute("aria-checked") !== "true")));
      }</script>`,
    );
  };
  const listState = () =>
    page.evaluate(() => ({
      checked: Array.from(document.querySelectorAll('[role="checkbox"][aria-checked="true"]')).map((b) => document.getElementById(b.getAttribute("aria-labelledby")!)?.textContent),
      opens: (window as unknown as { listOpens: number }).listOpens,
      open: document.querySelector("ytcp-playlist-dialog #dialog")?.getAttribute("aria-hidden") !== "true",
    }));

  it("再生リスト: ダイアログを開き、md の名前と同じ再生リストにだけチェックを入れて「完了」を押す。もう入っているものは押さない・外さない", async () => {
    const r = await run(playlists(["見本の再生リスト A", "見本の再生リスト B", "見本の再生リスト C"], { checked: ["見本の再生リスト C"] }), {
      youtube_playlists: "[見本の再生リスト A, 見本の再生リスト C]",
    });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.pressed, ["完了"]);
    const s = await listState();
    assert.deepEqual(s.checked, ["見本の再生リスト A", "見本の再生リスト C"]);
    assert.equal(s.opens, 1);
    assert.equal(s.open, false);
  });

  it("再生リスト: md の名前が一覧に無ければ、ほかは入れて知らせる(missingItem)。新しい再生リストは作らない", async () => {
    const r = await run(playlists(["見本の再生リスト A"]), { youtube_playlists: "見本の再生リスト A, 無い再生リスト" });
    assert.deepEqual(r.results, ["missingItem"]);
    assert.deepEqual(r.pressed, ["完了"]);
    assert.deepEqual((await listState()).checked, ["見本の再生リスト A"]);
  });

  it("再生リスト: 「完了」が見つからなければ、チェックだけ入れてダイアログは開いたまま(pressDone)", async () => {
    const r = await run(playlists(["見本の再生リスト A"], { withDone: false }), { youtube_playlists: "見本の再生リスト A" });
    assert.deepEqual(r.results, ["pressDone"]);
    assert.deepEqual(r.pressed, []);
    const s = await listState();
    assert.deepEqual(s.checked, ["見本の再生リスト A"]);
    assert.equal(s.open, true);
  });

  it("再生リスト: 「完了」を押しても閉じなければ、まだ値に入っていないので知らせる(pressDone)", async () => {
    const r = await run(playlists(["見本の再生リスト A"], { doneIgnored: true }), { youtube_playlists: "見本の再生リスト A" });
    assert.deepEqual(r.results, ["pressDone"]);
    assert.deepEqual(r.pressed, ["完了"]);
    assert.equal((await listState()).open, true);
  });

  it("再生リスト: 名前の先頭の # と中の空白も名前の一部として、同じ名前だけを選ぶ", async () => {
    const r = await run(playlists(["#見本", "見本", "見本 の再生リスト", "見本の再生リスト"]), {
      youtube_playlists: '["#見本", "見本の再生リスト"]',
    });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual((await listState()).checked, ["#見本", "見本の再生リスト"]);
  });

  it("再生リスト: 「選択」のボタンが無ければ notFound", async () => {
    const r = await run(studio({ noAdvanced: true }), { youtube_playlists: "見本の再生リスト A" });
    assert.deepEqual(r.results, ["notFound"]);
    assert.deepEqual(r.pressed, []);
  });

  // 「言語と字幕の認定」の「動画の言語」のプルダウン。プルダウンは 2026-12-17 に保存した「詳細」の画面の HTML、
  // 開いた一覧(aria-label が「動画の言語」、tp-yt-paper-item の test-id が言語コード、名前は「英語 (イギリス)」)も同じ日に保存した HTML に合わせた。押すと少し遅れて一覧(tp-yt-paper-listbox)が出て、項目を押すと選ばれて閉じる。
  // 「字幕の認定」のプルダウンも並べ、押されないことを見る
  const language = (current = "なし") =>
    studio({ noAdvanced: true }).replace(
      "</ytcp-uploads-dialog>",
      `<ytcp-form-language-input id="language-input"><ytcp-dropdown-trigger role="button" aria-label="動画の言語"><span class="label">動画の言語</span><span id="lang-value">${current}</span></ytcp-dropdown-trigger></ytcp-form-language-input>
      <ytcp-form-select id="caption-cert"><ytcp-dropdown-trigger role="button" aria-label="字幕の認定" onclick="window.pressed.push('字幕の認定')"><span>字幕の認定</span><span>なし</span></ytcp-dropdown-trigger></ytcp-form-select>
      </ytcp-uploads-dialog>
      <ytcp-playlist-creation-dialog><ytcp-playlist-metadata-editor><ytcp-form-language-input><ytcp-dropdown-trigger role="button" onclick="window.pressed.push('再生リストの言語')"><span>タイトルと説明</span><span>日本語</span></ytcp-dropdown-trigger></ytcp-form-language-input></ytcp-playlist-metadata-editor></ytcp-playlist-creation-dialog>
      <ytcp-text-menu id="lang-menu" style="display:none"><tp-yt-paper-listbox role="listbox" aria-label="動画の言語">
        ${[["en", "英語"], ["en-GB", "英語 (イギリス)"], ["ja", "日本語"], ["pt-BR", "ポルトガル語 (ブラジル)"], ["es-419", "スペイン語（ラテンアメリカ）"], ["iw", "ヘブライ語"]]
          .map(([id, n]) => `<tp-yt-paper-item ${id === "es-419" ? "" : `test-id="${id}" `}class="selectable-item" role="option"><ytcp-ve role="none"><tp-yt-paper-item-body><div>${n}</div></tp-yt-paper-item-body></ytcp-ve></tp-yt-paper-item>`)
          .join("")}
      </tp-yt-paper-listbox></ytcp-text-menu>
      <script>{
        const menu = document.getElementById("lang-menu");
        window.langOpens = 0;
        document.querySelector("#language-input ytcp-dropdown-trigger").addEventListener("click", () => {
          window.langOpens++;
          setTimeout(() => { menu.style.display = "block"; }, 150);
        });
        for (const it of menu.querySelectorAll("tp-yt-paper-item")) it.addEventListener("click", () => {
          document.getElementById("lang-value").textContent = it.textContent.trim();
          menu.style.display = "none";
        });
      }</script>`,
    );
  const langState = () =>
    page.evaluate(() => ({
      value: document.getElementById("lang-value")?.textContent,
      opens: (window as unknown as { langOpens: number }).langOpens,
      open: (document.getElementById("lang-menu") as HTMLElement).style.display !== "none",
    }));

  it("動画の言語: プルダウンを開き、md の言語(コード)の Studio の名前の項目を押す。「字幕の認定」は押さない", async () => {
    const r = await run(language(), { youtube_language: "ja" });
    assert.deepEqual(r.results, ["filled"]);
    assert.deepEqual(r.pressed, []);
    assert.deepEqual(await langState(), { value: "日本語", opens: 1, open: false });
  });

  it("動画の言語: 項目の test-id(言語コード)で選ぶ。名前で書いても、Studio の表記が一覧と違っても(「英語 (イギリス)」)、「英語」と取り違えない", async () => {
    assert.deepEqual((await run(language(), { youtube_language: "English" })).results, ["filled"]);
    assert.equal((await langState()).value, "英語");
    assert.deepEqual((await run(language(), { youtube_language: "en-GB" })).results, ["filled"]);
    assert.equal((await langState()).value, "英語 (イギリス)");
    assert.deepEqual((await run(language(), { youtube_language: "ポルトガル語（ブラジル）" })).results, ["filled"]);
    assert.equal((await langState()).value, "ポルトガル語 (ブラジル)");
  });

  it("動画の言語: Studio の test-id が一覧のコードと違う言語(ヘブライ語の iw)も選ぶ", async () => {
    assert.deepEqual((await run(language(), { youtube_language: "he" })).results, ["filled"]);
    assert.equal((await langState()).value, "ヘブライ語");
  });

  it("動画の言語: test-id の無い項目は、名前が同じものを選ぶ", async () => {
    assert.deepEqual((await run(language(), { youtube_language: "es-419" })).results, ["filled"]);
    assert.equal((await langState()).value, "スペイン語（ラテンアメリカ）");
  });

  it("動画の言語: 一覧に無い言語は押さずに notFound、知らない値は開かずに invalid", async () => {
    const missing = await run(language(), { youtube_language: "de" });
    assert.deepEqual(missing.results, ["notFound"]);
    assert.equal((await langState()).value, "なし");
    const invalid = await run(language(), { youtube_language: "klingon" });
    assert.deepEqual(invalid.results, ["invalid"]);
    assert.equal((await langState()).opens, 0);
  });

  it("動画の言語: プルダウンが無ければ notFound", async () => {
    const r = await run(studio({ noAdvanced: true }), { youtube_language: "ja" });
    assert.deepEqual(r.results, ["notFound"]);
    assert.deepEqual(r.pressed, []);
  });
});
