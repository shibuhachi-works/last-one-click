// ショート動画の投稿(#258): YouTube Studio のアップロードのダイアログを、知らせ(バナー)の「次へ」で 1 段ずつ進める(extension/src/lib/youtube-steps.ts)。
// 似せたページは、YouTube Studio の公開されている作り(ytcp-uploads-dialog・ytcp-stepper の #step-badge-N・#next-button・#done-button・
// ytcp-uploads-video-elements の行・ytcp-video-pick-dialog・ytve-captions-editor-modal)から推測したもの。実機の DOM はまだ確かめていない。
// 押すのは、人が知らせの「次へ」を押したときの画面の「次へ」・関連動画の「追加」と候補・字幕の「追加」と言語・「ファイルをアップロード」だけで、
// 「保存」「公開」・字幕の画面の「完了」は押さないことも見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsImageFile } from "./sns.js";
import type { YoutubeStepPlan } from "./sns-youtube-steps.js";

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

type StudioOptions = {
  relatedId?: boolean;
  noRelated?: boolean;
  noSubtitles?: boolean;
  nextBlocked?: boolean;
  /** 最初から「動画の要素」の画面 */
  startElements?: boolean;
  /** 関連動画のダイアログに、前から候補(最初の候補)が出ていて、検索の結果は遅れて入れ替わる */
  staleResults?: boolean;
  /** 関連動画のダイアログに前から出ている候補(自分の動画)。検索しても同じ候補のまま変わらない(動画が少ないチャンネルで、どれも検索の語を含む。2026-12-20 実機) */
  sameResults?: string[];
  /** 動画の言語が決まっていないので、「字幕」の「追加」が押せない(disabled・aria-disabled。2026-12-20 実機) */
  subtitlesDisabled?: boolean;
  /** 「追加」は押せない状態で出て、この時間(ms)のあとに押せるようになる(「詳細」で動画の言語を選んですぐ進んだとき。2026-12-20 実機) */
  subtitlesEnableAfter?: number;
  /** 「追加」を押してから字幕の画面が開くまでの時間(ms。1 回目は字幕の画面の読み込みで遅い) */
  captionsDelay?: number;
  /** 字幕の画面の見出しが、開いてすぐは「字幕」で、1 秒あとに動画の言語の名前に変わる(2026-12-20 実機。1 回目だけ) */
  titleFirstBare?: boolean;
  /** 字幕の画面の見出しに id が無い(2026-12-22 実機。見出しは .video-editor-captions-modal-header の中の div) */
  headerTitle?: boolean;
  /** 言語を選んだあと、ytcp-button の中の「確認」を押すと字幕の画面が開く */
  langConfirm?: boolean;
  /** 字幕の画面の見出しの言語が、画面が開いてから少し遅れて出る(late)か、出ない(none) */
  title?: "late" | "none";
  /** 「次へ」のあと、段の表示が消えてから次の段が出るまで少しかかる(そのあいだはどの段か分からない) */
  slowStep?: boolean;
  /** アップロードのダイアログに opened が付き、言語の一覧は role="listbox"(tp-yt-paper-dialog ではない) */
  listbox?: boolean;
  /** 言語の一覧の「英語」のあとに「英語（アメリカ）」もある */
  regional?: boolean;
  /** 動画の言語が決まっている(「字幕」の「追加」で言語のダイアログを出さず、字幕の画面がこの言語で開く) */
  videoLanguage?: string;
  /** 動画の言語が決まっていないのに、言語のダイアログを出さず、字幕の画面がこの見出し(「字幕」など)で開く(2026-12-15 に出た形) */
  captionsTitleOnly?: string;
  /** 関連動画を、2026-12-17 にメンテナーが保存した実機の作りにする(ytcp-shorts-content-links-picker の「追加」、type の無い input#search-yours、タイトルに id の無い候補) */
  realPick?: boolean;
};

const studio = (o: StudioOptions = {}) => `<!doctype html><html><body>
<ytcp-uploads-dialog>
  <tp-yt-paper-dialog id="dialog" role="dialog" ${o.listbox ? "opened" : ""}>
    <ytcp-stepper id="stepper">
      <button id="step-badge-0" class="step" state="active">詳細</button>
      <button id="step-badge-1" class="step">動画の要素</button>
      <button id="step-badge-2" class="step">チェック</button>
      <button id="step-badge-3" class="step">公開設定</button>
    </ytcp-stepper>
    <ytcp-uploads-details class="page"><div>タイトル(必須)</div></ytcp-uploads-details>
    <ytcp-uploads-video-elements class="page" style="display:none">
      ${o.noRelated || !o.realPick ? "" : `<ytcp-shorts-content-links-picker is-upload-layout=""><div id="upload-container"><ytcp-uploads-video-element><div><h3>関連動画</h3><span>この動画に他の動画を接続します</span></div><div slot="Actions"><ytcp-button id="shorts-content-links-add-button" type="tonal"><ytcp-button-shape><button aria-label="追加"><div>追加</div></button></ytcp-button-shape></ytcp-button></div></ytcp-uploads-video-element></div></ytcp-shorts-content-links-picker>`}
      ${o.noRelated || o.realPick ? "" : `<div class="row"><div>関連動画</div><div>視聴者を別の動画に案内します</div><ytcp-button ${o.relatedId ? 'id="related-video-button"' : ""} class="related"><button>追加</button></ytcp-button></div>`}
      ${o.noSubtitles ? "" : `<div class="row"><div>字幕を追加</div><div>字幕を追加して、より多くの視聴者に届けます</div><ytcp-button id="subtitles-button"${o.subtitlesDisabled || o.subtitlesEnableAfter ? ' disabled aria-disabled="true"' : ""}><button${o.subtitlesDisabled || o.subtitlesEnableAfter ? ' disabled aria-disabled="true"' : ""}>追加</button></ytcp-button></div>`}
      <div class="row"><div>終了画面を追加</div><ytcp-button id="endscreens-button"><button onclick="window.pressed.push('終了画面')">追加</button></ytcp-button></div>
    </ytcp-uploads-video-elements>
    <ytcp-uploads-checks class="page" style="display:none">著作権: 問題は見つかりませんでした</ytcp-uploads-checks>
    <ytcp-uploads-review class="page" style="display:none">公開範囲を選択</ytcp-uploads-review>
    <ytcp-button id="back-button"><button onclick="window.pressed.push('戻る')">戻る</button></ytcp-button>
    <ytcp-button id="next-button" ${o.nextBlocked ? 'aria-disabled="true"' : ""}><button>次へ</button></ytcp-button>
    <ytcp-button id="done-button" style="display:none"><button onclick="window.pressed.push('保存')">保存</button></ytcp-button>
  </tp-yt-paper-dialog>
</ytcp-uploads-dialog>
<ytcp-video-pick-dialog>
  <tp-yt-paper-dialog id="pick" role="dialog" style="display:none">
    ${
      o.realPick
        ? '<tp-yt-paper-tabs role="tablist"><tp-yt-paper-tab id="search-yours-tab" role="tab" aria-selected="true"><input id="search-yours" autocomplete="off" placeholder="自分の動画を検索"></tp-yt-paper-tab><tp-yt-paper-tab id="search-any-tab" role="tab" aria-selected="false"><input id="search-any" autocomplete="off" placeholder="他のチャンネルの動画を検索"></tp-yt-paper-tab></tp-yt-paper-tabs>'
        : '<input id="search-input" type="text" aria-label="動画を検索">'
    }
    <div id="results">${o.staleResults ? '<ytcp-entity-card><div id="title">前から出ている動画</div></ytcp-entity-card>' : ""}${(o.sameResults ?? []).map((t) => `<ytcp-entity-card class="same"><div id="title">${t}</div></ytcp-entity-card>`).join("")}</div>
  </tp-yt-paper-dialog>
</ytcp-video-pick-dialog>
<ytcp-language-picker>
  <${o.listbox ? 'div role="listbox"' : 'tp-yt-paper-dialog role="dialog"'} id="lang" style="display:none">
    <tp-yt-paper-item>英語</tp-yt-paper-item>
    ${o.regional ? "<tp-yt-paper-item>英語（アメリカ）</tp-yt-paper-item>" : ""}
    <tp-yt-paper-item>アラビア語</tp-yt-paper-item>
    <tp-yt-paper-item>日本語</tp-yt-paper-item>
    ${o.langConfirm ? '<ytcp-button id="lang-confirm"><button>確認</button></ytcp-button>' : ""}
  </${o.listbox ? "div" : "tp-yt-paper-dialog"}>
</ytcp-language-picker>
<ytve-captions-editor-modal style="display:none">
  <tp-yt-paper-dialog aria-modal="true">
    ${o.headerTitle ? '<div class="video-editor-captions-modal-header no-select" slot="primary-header"><yt-icon icon="yt-sys-icons:subtitles"></yt-icon><div data-title></div></div>' : '<div id="video-editor-captions-modal-title"></div>'}
    <button type="button" id="captions-done" onclick="window.pressed.push('完了')">完了</button>
    <button id="choose-upload-file"><span>ファイルをアップロード</span></button>
  </tp-yt-paper-dialog>
</ytve-captions-editor-modal>
<ytve-captions-editor-upload-dialog>
  <tp-yt-paper-dialog id="upload" role="dialog" style="display:none">
    <tp-yt-paper-radio-button name="with-timing" role="radio" aria-checked="true">タイムコードあり</tp-yt-paper-radio-button>
    <button type="button" onclick="window.pressed.push('続行')">続行</button>
  </tp-yt-paper-dialog>
  <input id="captions-file-loader" accept="" type="file" style="display:none">
</ytve-captions-editor-upload-dialog>
<script>
{
  window.pressed = [];
  window.got = [];
  let step = ${o.startElements ? 1 : 0};
  const langConfirm = ${o.langConfirm ? "true" : "false"};
  const staleDelay = ${o.staleResults ? 400 : 50};
  const titleMode = "${o.title ?? ""}";
  const slowStep = ${o.slowStep ? "true" : "false"};
  const pages = document.querySelectorAll(".page");
  const $ = (s) => document.querySelector(s);
  const show = (el, on) => { el.style.display = on ? "block" : "none"; };
  document.querySelector("#next-button button").addEventListener("click", () => {
    window.pressed.push("次へ");
    if (document.getElementById("next-button").getAttribute("aria-disabled") === "true") return;
    step++;
    const draw = () => {
      pages.forEach((p, i) => show(p, i === step));
      for (let i = 0; i < 4; i++) {
        const b = document.getElementById("step-badge-" + i);
        if (i === step) b.setAttribute("state", "active"); else b.removeAttribute("state");
      }
      if (step === 3) { show($("#next-button"), false); show($("#done-button"), true); }
    };
    if (!slowStep) return draw();
    // 段の表示を消し、どの段も active でない時間を作る
    pages.forEach((p) => show(p, false));
    for (let i = 0; i < 4; i++) document.getElementById("step-badge-" + i).removeAttribute("state");
    setTimeout(draw, 400);
  });
  const realPick = ${o.realPick ? "true" : "false"};
  const related = document.querySelector("ytcp-button.related button, #shorts-content-links-add-button button");
  related?.addEventListener("click", () => { window.pressed.push("関連動画の追加"); show($("#pick"), true); });
  $("#search-any")?.addEventListener("keydown", () => { window.pressed.push("他のチャンネルの検索"); });
  document.querySelectorAll("ytcp-entity-card.same").forEach((card) => {
    const t = card.textContent.trim();
    card.addEventListener("click", () => { window.pressed.push("候補: " + t); window.chosen = t; show($("#pick"), false); });
  });
  const sameResults = ${o.sameResults ? "true" : "false"};
  ($("#search-input") ?? $("#search-yours")).addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const q = ($("#search-input") ?? $("#search-yours")).value;
    window.searched = q;
    if (sameResults) return;
    // 実際の画面のように、検索の結果が届くまでは前の候補が残る(staleResults)
    if (staleDelay < 100) $("#results").innerHTML = "";
    for (const t of ["別の動画", "最後の1クリックは自分で"]) {
      const card = document.createElement("ytcp-entity-card");
      card.innerHTML = '<img src="https://i.ytimg.com/vi/' + (t === "別の動画" ? "aaaaaaaaaaa" : "dQw4w9WgXcQ") + '/default.jpg">' + (realPick ? '<div id="content"><div></div><div>' + t + '</div><div> </div></div>' : '<div id="title">' + t + "</div>");
      if (realPick) { card.setAttribute("role", "option"); card.setAttribute("aria-label", t + ", 未選択"); }
      card.addEventListener("click", () => { window.pressed.push("候補: " + t); window.chosen = t; show($("#pick"), false); });
      setTimeout(() => { if (t === "別の動画") $("#results").innerHTML = ""; $("#results").append(card); }, staleDelay);
    }
  });
  const captionsTitle = ${JSON.stringify(o.headerTitle ? "[data-title]" : "#video-editor-captions-modal-title")};
  const videoLanguage = ${JSON.stringify(o.videoLanguage ?? o.captionsTitleOnly ?? "")};
  $("#subtitles-button button")?.addEventListener("click", () => {
    window.pressed.push("字幕の追加");
    if (!videoLanguage) return show($("#lang"), true);
    $(captionsTitle).textContent = ${o.titleFirstBare ? '"字幕"' : "videoLanguage"};
    ${o.titleFirstBare ? 'setTimeout(() => { $(captionsTitle).textContent = videoLanguage; }, 1000);' : ""}
    setTimeout(() => show($("ytve-captions-editor-modal"), true), ${o.captionsDelay ?? 50});
  });
  const enableAfter = ${o.subtitlesEnableAfter ?? 0};
  if (enableAfter) setTimeout(() => {
    for (const el of document.querySelectorAll("#subtitles-button, #subtitles-button button")) { el.removeAttribute("disabled"); el.removeAttribute("aria-disabled"); }
  }, enableAfter);
  for (const it of document.querySelectorAll("#lang tp-yt-paper-item")) {
    it.addEventListener("click", () => {
      window.pressed.push("言語: " + it.textContent.trim());
      $(captionsTitle).textContent = it.textContent.trim();
      if (langConfirm) return;
      show($("#lang"), false);
      const name = it.textContent.trim();
      $(captionsTitle).textContent = titleMode ? "" : name;
      if (titleMode === "late") setTimeout(() => { $(captionsTitle).textContent = name; }, 400);
      setTimeout(() => show($("ytve-captions-editor-modal"), true), 50);
    });
  }
  $("#lang-confirm button")?.addEventListener("click", () => {
    window.pressed.push("確認");
    show($("#lang"), false);
    setTimeout(() => show($("ytve-captions-editor-modal"), true), 50);
  });
  if (step === 1) {
    pages.forEach((p, i) => show(p, i === 1));
    document.getElementById("step-badge-0").removeAttribute("state");
    document.getElementById("step-badge-1").setAttribute("state", "active");
  }
  $("#choose-upload-file").addEventListener("click", () => { window.pressed.push("ファイルをアップロード"); show($("#upload"), true); });
  const input = $("#captions-file-loader");
  input.addEventListener("click", () => window.pressed.push("ファイルを選ぶ画面"));
  input.addEventListener("change", () => {
    const f = input.files[0];
    window.got.push({ name: f.name, language: $(captionsTitle).textContent });
  });
  // 人が字幕の画面の「完了」を押したことにする(拡張は押さない)
  window.humanDone = () => { show($("#upload"), false); show($("ytve-captions-editor-modal"), false); };
}
</script>
</body></html>`;

/** 知らせを読む・知らせのボタンを押す(page.evaluate の中に名前付きの関数を書かないよう、ページに置く) */
const HELPERS = `
window.__banner = () => {
  const host = document.getElementById("last-one-click-sns-banner");
  const root = host && host.shadowRoot;
  if (!root) return null;
  const det = root.getElementById("det");
  return {
    state: host.dataset.state,
    sum: root.getElementById("sum").textContent,
    lines: det ? Array.from(det.querySelectorAll("div")).map((d) => d.textContent) : [],
    actions: Array.from(root.querySelectorAll("button.act")).map((b) => b.textContent),
    collapsed: root.getElementById("box").hidden && !root.getElementById("pill").hidden,
  };
};
window.__press = (label) => {
  const root = document.getElementById("last-one-click-sns-banner").shadowRoot;
  const b = Array.from(root.querySelectorAll("button.act")).find((x) => x.textContent === label);
  if (!b) throw new Error("知らせにボタンがありません: " + label);
  b.click();
};
`;

const file = (name: string): SnsImageFile => ({ name, mimeType: "application/x-subrip", base64: Buffer.from("1\n00:00:00,000 --> 00:00:01,000\nhi\n").toString("base64") });

type Banner = { state: string; sum: string; lines: string[]; actions: string[]; collapsed: boolean };

describe("YouTube のアップロードを知らせの「次へ」で進める(DOM。#258)", () => {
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

  async function open(html: string, plan: YoutubeStepPlan, text = "YouTube の「タイトル」に入れました。動画を選んで、中身を確かめてから、自分で「公開」を押してください。\n\n✓ 「タイトル」に入れました") {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    await page.addScriptTag({ content: HELPERS });
    await page.evaluate(
      ({ text, plan }) =>
        (window as unknown as { __lastOneClickYoutubeSteps: (t: string, k: string, ti: string, c: string, p: unknown) => void }).__lastOneClickYoutubeSteps(text, "ok", "Last One Click for YouTube", "#ff0000", plan),
      { text, plan },
    );
    return banner();
  }

  const banner = () => page.evaluate(() => (window as unknown as { __banner: () => Banner }).__banner());

  /** 知らせのボタンを押し、入れ終わる(回る印が消える)のを待って、知らせを読む */
  async function press(label: string): Promise<Banner> {
    await page.evaluate((label) => (window as unknown as { __press: (l: string) => void }).__press(label), label);
    await page.waitForFunction(() => {
      const b = (window as unknown as { __banner: () => Banner | null }).__banner();
      return !!b && b.state !== "working";
    });
    return banner();
  }

  const pressed = () => page.evaluate(() => (window as unknown as { pressed: string[] }).pressed);

  it("「詳細」の結果に「次へ」を付け、押すと「動画の要素」で関連動画(タイトルの同じ候補)と字幕を入れる。字幕は 1 つ目の言語だけで、ほかの言語は知らせない", async () => {
    const plan: YoutubeStepPlan = {
      related: "最後の1クリックは自分で",
      subtitles: [
        { language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") },
        { language: "英語", path: "./clip.en.srt", file: file("clip.en.srt") },
      ],
    };
    const first = await open(studio(), plan);
    assert.deepEqual(first?.actions, ["次へ"]);
    assert.match(first!.sum, /知らせの「次へ」を押すと、画面の「次へ」を押して「動画の要素」に進み、関連動画・字幕を入れます/);
    assert.deepEqual(first?.lines, ["✓ 「タイトル」に入れました"]);
    assert.deepEqual(await pressed(), [], "知らせを出しただけでは何も押さない");

    const elements = await press("次へ");
    assert.equal(elements.state, "ok");
    assert.equal(await page.evaluate(() => (window as unknown as { searched: string }).searched), "最後の1クリックは自分で");
    assert.equal(await page.evaluate(() => (window as unknown as { chosen: string }).chosen), "最後の1クリックは自分で");
    assert.deepEqual(elements.lines, [
      "✓ 「関連動画」(最後の1クリックは自分で): 「最後の1クリックは自分で」を選びました",
      "✓ 「字幕」(アラビア語): clip.ar.srt をアップロードさせました(中身とタイミングを確かめて、字幕の画面の「完了」を自分で押してください)",
    ]);
    assert.deepEqual(elements.actions, ["次へ"]);

    // 字幕の画面が開いたままなら、画面の「次へ」を押さずに知らせる
    const stillOpen = await press("次へ");
    assert.equal(stillOpen.state, "warn");
    assert.match(stillOpen.sum, /字幕の画面が開いたままです/);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), [{ name: "clip.ar.srt", language: "アラビア語" }]);

    await page.evaluate(() => (window as unknown as { humanDone: () => void }).humanDone());
    const checks = await press("次へ");
    assert.match(checks.sum, /「チェック」の画面です。拡張は何も入れません/);
    assert.deepEqual(checks.actions, ["次へ"]);

    const visibility = await press("次へ");
    assert.match(visibility.sum, /「公開設定」の画面です。拡張は何も入れず、「公開」「保存」も押しません。.*「保存」\(公開\)を押してください/);
    assert.deepEqual(visibility.actions, [], "最後の段では「次へ」を出さない");
    assert.equal(visibility.collapsed, true, "画面の「保存」に重ならないよう、最後の段の知らせは最初からたたむ");
    assert.equal(checks.collapsed, false, "ほかの段の知らせはたたまない");

    assert.deepEqual(await pressed(), [
      "次へ",
      "関連動画の追加",
      "候補: 最後の1クリックは自分で",
      "字幕の追加",
      "言語: アラビア語",
      "ファイルをアップロード",
      "次へ",
      "次へ",
    ]);
  });

  it("最初から「動画の要素」の画面なら、その画面で関連動画と字幕を入れる(「次へ」で飛ばさない)", async () => {
    const plan: YoutubeStepPlan = { related: "最後の1クリックは自分で", subtitles: [{ language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") }] };
    await open(studio({ startElements: true }), plan);
    await page.waitForFunction(() => {
      const b = (window as unknown as { __banner: () => Banner | null }).__banner();
      return !!b && b.state !== "working" && b.lines.length > 0;
    });
    const r = await banner();
    assert.equal(await page.evaluate(() => (window as unknown as { chosen: string }).chosen), "最後の1クリックは自分で");
    assert.match(r!.lines[0]!, /^✓ 「関連動画」/);
    assert.match(r!.lines[1]!, /^✓ 「字幕」\(アラビア語\)/);
    assert.ok(!(await pressed()).includes("次へ"), "画面の「次へ」は押さない");
  });

  it("関連動画のダイアログに前から候補が出ていても、検索の結果に入れ替わってから選ぶ", async () => {
    await open(studio({ staleResults: true }), { related: "最後の1クリックは自分で", subtitles: [] });
    const r = await press("次へ");
    assert.equal(await page.evaluate(() => (window as unknown as { chosen: string }).chosen), "最後の1クリックは自分で");
    assert.deepEqual(r.lines, ["✓ 「関連動画」(最後の1クリックは自分で): 「最後の1クリックは自分で」を選びました"]);
  });

  it("検索しても候補が前と同じままでも、どの候補も検索の語を含むなら、検索の結果とみなして選ぶ", async () => {
    await open(studio({ sameResults: ["【3問クイズ】ことわざ", "【3問クイズ】漢字"] }), { related: "3問クイズ", subtitles: [] });
    const r = await press("次へ");
    assert.equal(await page.evaluate(() => (window as unknown as { searched: string }).searched), "3問クイズ");
    assert.equal(await page.evaluate(() => (window as unknown as { chosen: string }).chosen), "【3問クイズ】ことわざ");
    assert.match(r.lines[0]!, /^⚠ 「関連動画」\(3問クイズ\): 「【3問クイズ】ことわざ」を選びました/);
  });

  it("検索しても候補が前と同じままで、検索の語を含まない候補があれば、選ばずに知らせる", async () => {
    await open(studio({ sameResults: ["【3問クイズ】ことわざ", "別の動画"] }), { related: "3問クイズ", subtitles: [] });
    const r = await press("次へ");
    assert.ok(!(await pressed()).some((p) => p.startsWith("候補: ")), "候補を押さない");
    assert.match(r.lines[0]!, /^✗ 「関連動画」\(3問クイズ\): 「3問クイズ」で検索しましたが、候補が検索の結果に変わりませんでした/);
  });

  it("「字幕」の「追加」が押せない(動画の言語が決まっていない)なら押さず、動画の言語を選ぶよう知らせる", async () => {
    await open(studio({ subtitlesDisabled: true }), { subtitles: [{ language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") }] });
    const r = await press("次へ");
    assert.match(r.lines[0]!, /^✗ 「字幕」\(日本語\): 「字幕」の「追加」が押せない状態です。YouTube は動画の言語を選ぶまで字幕を追加させません/);
    assert.ok(!(await pressed()).includes("字幕の追加"));
  });

  it("「追加」が少しのあいだ押せない状態でも、押せるようになるのを待って字幕を入れる(1 回目だけ入らなかった)", async () => {
    await open(studio({ subtitlesEnableAfter: 1500, videoLanguage: "日本語" }), { subtitles: [{ language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") }] });
    const r = await press("次へ");
    assert.ok((await pressed()).includes("字幕の追加"));
    assert.match(r.lines[0]!, /^✓ 「字幕」\(日本語\)/);
  });

  it("字幕の画面の見出しが、開いてすぐは「字幕」で少しあとに言語の名前に変わっても、待ってその言語の字幕を入れる(1 回目だけ止まっていた)", async () => {
    await open(studio({ titleFirstBare: true, videoLanguage: "日本語" }), { subtitles: [{ language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") }] });
    const r = await press("次へ");
    assert.match(r.lines[0]!, /^✓ 「字幕」\(日本語\)/);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: Array<{ language: string }> }).got.map((g) => g.language)), ["日本語"]);
  });

  it("字幕の画面の見出しに id が無くても(見出しの帯の中の文字)、言語を読んでその言語の字幕を入れる(2026-12-22 実機で「言語が読めなかった」)", async () => {
    await open(studio({ headerTitle: true, videoLanguage: "日本語" }), { subtitles: [{ language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") }] });
    const r = await press("次へ");
    assert.match(r.lines[0]!, /^✓ 「字幕」\(日本語\)/);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: Array<{ language: string }> }).got.map((g) => g.language)), ["日本語"]);
  });

  it("字幕の画面が開くまで時間がかかっても(1 回目の読み込み)、待って入れる", async () => {
    await open(studio({ captionsDelay: 4000, videoLanguage: "日本語" }), { subtitles: [{ language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") }] });
    const r = await press("次へ");
    assert.match(r.lines[0]!, /^✓ 「字幕」\(日本語\)/);
  });

  it("言語を選んだあとの「確認」が ytcp-button の中の button でも、1 つとして押す", async () => {
    await open(studio({ langConfirm: true }), { subtitles: [{ language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") }] });
    const r = await press("次へ");
    assert.ok((await pressed()).includes("確認"));
    assert.match(r.lines[0]!, /^✓ 「字幕」\(アラビア語\)/);
  });

  it("字幕の画面の見出しの言語が遅れて出れば待って入れ、出なければ入れない", async () => {
    const plan: YoutubeStepPlan = { subtitles: [{ language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") }] };
    await open(studio({ title: "late" }), plan);
    const late = await press("次へ");
    assert.match(late.lines[0]!, /^✓ 「字幕」\(アラビア語\)/);
    assert.equal((await page.evaluate(() => (window as unknown as { got: unknown[] }).got)).length, 1);

    await open(studio({ title: "none" }), plan);
    const none = await press("次へ");
    assert.match(none.lines[0]!, /^⚠ 「字幕」\(アラビア語\): 開いた字幕の画面の言語が読めなかったので、入れていません/);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), []);
    assert.ok(!(await pressed()).includes("ファイルをアップロード"));
  });

  it("「次へ」のあと、段の表示が入れ替わる途中(どの段か分からない)でも、「動画の要素」が出るまで待って入れる", async () => {
    await open(studio({ slowStep: true }), { related: "最後の1クリックは自分で", subtitles: [] });
    const r = await press("次へ");
    assert.deepEqual(r.lines, ["✓ 「関連動画」(最後の1クリックは自分で): 「最後の1クリックは自分で」を選びました"]);
  });

  it("知らせを出したあと人が画面の「次へ」で「動画の要素」に進めていれば、画面の「次へ」は押さずにそこで入れる", async () => {
    await open(studio(), { related: "最後の1クリックは自分で", subtitles: [] });
    await page.evaluate(() => (document.querySelector("#next-button button") as HTMLElement).click());
    const r = await press("次へ");
    assert.deepEqual(r.lines, ["✓ 「関連動画」(最後の1クリックは自分で): 「最後の1クリックは自分で」を選びました"]);
    assert.deepEqual(await pressed(), ["次へ", "関連動画の追加", "候補: 最後の1クリックは自分で"], "人の「次へ」の 1 回だけで、拡張は「次へ」を押さない");
  });

  it("動画の言語が決まっていれば、字幕の画面が開いた言語(動画の言語)の字幕ファイルを入れる(md の 1 つ目でなくても)", async () => {
    const plan: YoutubeStepPlan = {
      subtitles: [
        { language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") },
        { language: "英語", path: "./clip.en.srt", file: file("clip.en.srt") },
        { language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") },
      ],
    };
    await open(studio({ videoLanguage: "英語" }), plan);
    const elements = await press("次へ");
    assert.equal(elements.state, "ok");
    assert.deepEqual(elements.lines, ["✓ 「字幕」(英語): clip.en.srt をアップロードさせました(中身とタイミングを確かめて、字幕の画面の「完了」を自分で押してください)"]);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), [{ name: "clip.en.srt", language: "英語" }]);
    assert.deepEqual(await pressed(), ["次へ", "字幕の追加", "ファイルをアップロード"]);
  });

  it("動画の言語の字幕ファイルが md に無ければ、入れずに ⚠ で知らせる", async () => {
    const plan: YoutubeStepPlan = { subtitles: [{ language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") }] };
    await open(studio({ videoLanguage: "英語" }), plan);
    const elements = await press("次へ");
    assert.equal(elements.state, "warn");
    assert.deepEqual(elements.lines, [
      "⚠ 「字幕」: 字幕の画面が動画の言語の「英語」で開きましたが、md にその言語の字幕ファイルがないので、入れていません(md にある言語: 「日本語」)",
    ]);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), []);
  });

  it("字幕の画面が言語の名前でない見出し(「字幕」)で開いたら、どの言語にも入れず、動画の言語を選ぶよう ⚠ で知らせる", async () => {
    const plan: YoutubeStepPlan = {
      subtitles: [
        { language: "日本語", path: "./clip.ja.srt", file: file("clip.ja.srt") },
        { language: "英語", path: "./clip.en.srt", file: file("clip.en.srt") },
        { language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") },
      ],
    };
    await open(studio({ captionsTitleOnly: "字幕" }), plan);
    const elements = await press("次へ");
    assert.equal(elements.state, "warn");
    assert.deepEqual(elements.lines, [
      "⚠ 「字幕」: 字幕の画面の見出しが「字幕」で、言語の名前ではないので、どの言語にも入れていません。動画の言語が決まっていないようです。字幕の画面を閉じ、「詳細」の「言語と字幕の認定」で動画の言語を選んでから、もう一度押してください",
    ]);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), []);
    assert.deepEqual(await pressed(), ["次へ", "字幕の追加"], "「ファイルをアップロード」は押さない");
  });

  it("1 つ目の言語が一覧に無ければ ✗ を出し、2 つ目の言語は入れない", async () => {
    const plan: YoutubeStepPlan = {
      subtitles: [
        { language: "スワヒリ語", path: "./clip.sw.srt", file: file("clip.sw.srt") },
        { language: "英語", path: "./clip.en.srt", file: file("clip.en.srt") },
      ],
    };
    await open(studio(), plan);
    const first = await press("次へ");
    assert.equal(first.lines[0], "✗ 「字幕」(スワヒリ語): 言語を選ぶ一覧に「スワヒリ語」が見つかりませんでした");
    assert.equal(first.lines.length, 1);
    assert.deepEqual(first.actions, ["次へ"]);

    const still = await press("次へ");
    assert.match(still.sum, /字幕の言語を選ぶダイアログが開いたままです/);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), []);
  });

  it("アップロードのダイアログに opened が付いていても、言語の一覧(role=listbox)を見つけて選ぶ", async () => {
    await open(studio({ listbox: true }), { subtitles: [{ language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") }] });
    const r = await press("次へ");
    assert.match(r.lines[0]!, /^✓ 「字幕」\(アラビア語\): clip\.ar\.srt をアップロードさせました/);
  });

  it("入れている途中は、入れ始め直し(注入し直し)も知らせのボタンも受け付けない。前の入れ始めの知らせのボタンは何もしない", async () => {
    const plan: YoutubeStepPlan = { related: "最後の1クリックは自分で", subtitles: [] };
    await open(studio({ staleResults: true }), plan);
    await page.evaluate(() => (window as unknown as { __press: (l: string) => void }).__press("次へ"));
    await page.waitForFunction(() => (window as unknown as { pressed: string[] }).pressed.includes("関連動画の追加"));
    assert.equal(await page.evaluate(() => (globalThis as unknown as { __lastOneClickYoutubeStepsState: { busy: boolean } }).__lastOneClickYoutubeStepsState.busy), true);
    // 注入し直して入れ始め直しても、途中の知らせを残して何もしない
    await page.addScriptTag({ content: script });
    await page.evaluate((plan) => (window as unknown as { __lastOneClickYoutubeSteps: (t: string, k: string, ti: string, c: string, p: unknown) => void }).__lastOneClickYoutubeSteps("詳細", "ok", "t", "#f00", plan), plan);
    await page.waitForFunction(() => {
      const b = (window as unknown as { __banner: () => Banner | null }).__banner();
      return !!b && b.state !== "working";
    });
    assert.deepEqual((await pressed()).filter((p) => p === "関連動画の追加"), ["関連動画の追加"], "関連動画は 1 回だけ");
    assert.equal(await page.evaluate(() => (globalThis as unknown as { __lastOneClickYoutubeStepsState: { busy: boolean } }).__lastOneClickYoutubeStepsState.busy), false);
  });

  it("言語の一覧では、地域まで同じ項目を先に選ぶ。無いときだけ地域を外した項目を選ぶ", async () => {
    const plan: YoutubeStepPlan = { subtitles: [{ language: "英語（アメリカ）", path: "./clip.en-US.srt", file: file("clip.en-US.srt") }] };
    await open(studio({ regional: true }), plan);
    const exact = await press("次へ");
    assert.match(exact.lines[0]!, /^✓ 「字幕」\(英語（アメリカ）\)/);
    assert.ok((await pressed()).includes("言語: 英語（アメリカ）"));
    assert.ok(!(await pressed()).includes("言語: 英語"));
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), [{ name: "clip.en-US.srt", language: "英語（アメリカ）" }]);

    await open(studio(), plan);
    const base = await press("次へ");
    assert.match(base.lines[0]!, /^✓ 「字幕」\(英語（アメリカ）\)/);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { got: unknown[] }).got), [{ name: "clip.en-US.srt", language: "英語" }]);
  });

  it("関連動画が URL なら動画 ID で検索し、その ID の候補を選ぶ(#related-video-button でも当たる)", async () => {
    await open(studio({ relatedId: true }), { related: "https://youtu.be/dQw4w9WgXcQ", subtitles: [] });
    const r = await press("次へ");
    assert.equal(await page.evaluate(() => (window as unknown as { searched: string }).searched), "dQw4w9WgXcQ");
    assert.deepEqual(r.lines, ["✓ 「関連動画」(https://youtu.be/dQw4w9WgXcQ): 「最後の1クリックは自分で」を選びました"]);
    assert.equal(r.state, "ok");
  });

  it("関連動画: 実機の作り(2026-12-17 に保存した HTML)で、「追加」を押し、「自分の動画を検索」に入れて、タイトルの同じ候補を選ぶ", async () => {
    await open(studio({ realPick: true }), { related: "最後の1クリックは自分で", subtitles: [] });
    const r = await press("次へ");
    assert.equal(await page.evaluate(() => (window as unknown as { searched: string }).searched), "最後の1クリックは自分で");
    assert.deepEqual(r.lines, ["✓ 「関連動画」(最後の1クリックは自分で): 「最後の1クリックは自分で」を選びました"]);
    assert.ok((await pressed()).includes("関連動画の追加"));
    assert.ok(!(await pressed()).includes("他のチャンネルの検索"), "「他のチャンネルの動画を検索」には入れない");
  });

  it("タイトルの同じ候補が無ければ最初の候補を選び、⚠ で知らせる", async () => {
    await open(studio(), { related: "ない動画", subtitles: [] });
    const r = await press("次へ");
    assert.equal(r.state, "warn");
    assert.match(r.lines[0]!, /^⚠ 「関連動画」\(ない動画\): 「別の動画」を選びました\(同じものが見つからなかったので、最初の候補です/);
  });

  it("「関連動画」「字幕」の行が見つからなければ、止まらずに ✗ で何が見つからなかったかを出し、「次へ」は出したまま", async () => {
    await open(studio({ noRelated: true, noSubtitles: true }), { related: "最後の1クリックは自分で", subtitles: [{ language: "アラビア語", path: "./clip.ar.srt", file: file("clip.ar.srt") }] });
    const r = await press("次へ");
    assert.equal(r.state, "error");
    assert.match(r.lines[0]!, /^✗ 「関連動画」\(最後の1クリックは自分で\): 「関連動画」の追加のボタンが見つかりませんでした\(探したもの: /);
    assert.match(r.lines[1]!, /^✗ 「字幕」\(アラビア語\): 「字幕」の「追加」が見つかりませんでした\(探したもの: /);
    assert.deepEqual(r.actions, ["次へ"]);
    assert.ok(!(await pressed()).includes("終了画面"), "ほかの行の「追加」は押さない");
  });

  it("md に関連動画も字幕も無ければ「動画の要素」では何も入れない。字幕ファイルが見つからなければ ✗", async () => {
    const none = await open(studio(), { subtitles: [] });
    assert.match(none!.sum, /md に関連動画・字幕が無いので、「動画の要素」では何も入れません/);
    const r = await press("次へ");
    assert.match(r.sum, /「動画の要素」の画面です。md に関連動画\(youtube_related\)も字幕ファイルも無いので、ここでは何も入れません/);
    assert.deepEqual(await pressed(), ["次へ"]);

    await open(studio(), { subtitles: [{ language: "アラビア語", path: "./none.ar.srt" }] });
    const missing = await press("次へ");
    assert.deepEqual(missing.lines, ["✗ 「字幕」(アラビア語): 字幕ファイル(./none.ar.srt)が見つかりませんでした(md と一緒にドロップするか、記事のフォルダ・ZIP ごと入れてください)"]);
  });

  it("画面の「次へ」が押せない状態なら押さずに知らせ、アップロードのダイアログでなければ「次へ」を出さない", async () => {
    await open(studio({ nextBlocked: true }), { subtitles: [] });
    const r = await press("次へ");
    assert.equal(r.state, "error");
    assert.match(r.sum, /画面の「次へ」が押せない状態でした/);
    assert.deepEqual(await pressed(), []);

    const plain = await open("<!doctype html><html><body><div>動画の編集</div></body></html>", { related: "最後の1クリックは自分で", subtitles: [] });
    assert.deepEqual(plain?.actions, []);
    assert.doesNotMatch(plain!.sum, /次へ/);
  });
});
