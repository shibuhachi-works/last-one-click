// ショート動画の投稿(#398): YouTube Studio の動画エディタの「クイズ」の画面に、md のクイズを入れる(fillYoutubeQuizzes)。
// 似せたページは、2026-12-13 にメンテナーが保存したエディタの「クイズ」の画面の HTML の作り
// (ytve-posts-editor-options-panel の「クイズを追加」、行 ytve-posts-editor-expandable-row、見出しの時刻の欄 ytcp-media-timestamp-input、
// ytve-quiz-editor の問題・回答 ytcp-post-editable-quiz-option(正解の丸・ごみ箱)・「回答を追加」・説明、上の「変更を破棄」「保存」)をまねた。
// 足した行が開いているか・回答の欄がいくつ出るかは、保存した画面(回答 4 つ)のほかに、2 つの場合も試す。実機ではまだ確かめていない
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { YoutubeQuiz } from "./sns-youtube-quiz.js";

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

/** options: 「クイズを追加」で足した行に出る回答の欄の数。collapsed: 足した行が閉じている。rows: はじめからあるクイズの数 */
const editor = (opts: { options?: number; collapsed?: boolean; rows?: number } = {}) => `<!doctype html><html lang="ja-JP"><body>
<ytve-control-bar><div id="save-buttons">
  <ytcp-button id="discard-button"><button aria-label="変更を破棄">変更を破棄</button></ytcp-button>
  <ytcp-button id="save-button"><button aria-label="保存">保存</button></ytcp-button>
</div></ytve-control-bar>
<ytve-editor><div id="panels"><div id="panel-container">
  <ytve-posts-editor-options-panel class="ytvePostsEditorOptionsPanelHost">
    <div class="ytvePostsEditorOptionsPanelPrimaryHeaderContainer">
      <ytcp-button class="ytvePostsEditorOptionsPanelAddQuizButton" icon="icons:add"><ytcp-button-shape><button aria-label="クイズを追加"><div>クイズを追加</div></button></ytcp-button-shape></ytcp-button>
    </div>
    <div class="ytvePostsEditorOptionsPanelPrimaryContentContainer" id="rows"></div>
  </ytve-posts-editor-options-panel>
</div></div>
<div id="timeline"><ytcp-media-timestamp-input><div id="container"><div id="display">00:03</div><input id="timeline-time" type="text" maxlength="5" value=""></div></ytcp-media-timestamp-input></div>
</ytve-editor>
<script>
  const OPTIONS = ${opts.options ?? 4};
  const COLLAPSED = ${!!opts.collapsed};
  window.pressed = [];
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button, ytcp-icon-button, .ytvePostsEditorExpandableRowHeader");
    if (b) window.pressed.push(b.getAttribute("aria-label") || b.textContent.trim());
  }, true);
  const rowsEl = document.getElementById("rows");
  const textarea = (cls, ph, extra = "") => '<ytve-lightweight-textarea class="' + cls + '"><div class="text-container"><div id="textarea-container"><textarea placeholder="' + ph + '"></textarea></div>' + extra + '</div></ytve-lightweight-textarea>';
  function option(n) {
    const el = document.createElement("ytcp-post-editable-quiz-option");
    el.className = "ytcpPostEditableQuizOptionHost";
    el.innerHTML =
      '<ytcp-button class="ytcpPostEditableQuizOptionIconButton" icon="yt-sys-icons:check_circle"><ytcp-button-shape><button></button></ytcp-button-shape></ytcp-button>' +
      textarea("ytcpPostEditableQuizOptionOptionText", "", '<div class="char-counter">0/80</div>') +
      '<ytcp-button class="ytcpPostEditableQuizOptionIconButton" icon="icons:delete"><ytcp-button-shape><button></button></ytcp-button-shape></ytcp-button>';
    return el;
  }
  function renumber(editor) {
    const options = [...editor.querySelectorAll("ytcp-post-editable-quiz-option")];
    options.forEach((o, i) => {
      const [mark, del] = o.querySelectorAll("ytcp-button");
      const selected = mark.classList.contains("ytcpPostEditableQuizOptionIconButtonSelected");
      const label = selected ? "回答 " + (i + 1) + " が正解" : "回答 " + (i + 1) + " を正解としてマーク";
      mark.setAttribute("aria-label", label);
      mark.querySelector("button").setAttribute("aria-label", label);
      del.setAttribute("aria-label", "回答 " + (i + 1) + " を削除");
      del.querySelector("button").setAttribute("aria-label", "回答 " + (i + 1) + " を削除");
      o.querySelector("textarea").setAttribute("placeholder", "回答 " + (i + 1));
    });
    const add = editor.querySelector(".ytveQuizEditorOptionsAddQuizOptionButton");
    if (options.length >= 4) add.setAttribute("aria-disabled", "true"); else add.removeAttribute("aria-disabled");
  }
  function addRow() {
    const n = rowsEl.children.length + 1;
    const row = document.createElement("ytve-posts-editor-expandable-row");
    row.className = "ytvePostsEditorExpandableRowHost";
    row.innerHTML =
      '<div class="ytvePostsEditorExpandableRowHeader"><p class="ytvePostsEditorExpandableRowPostTextPreview">クイズ ' + n + ': </p>' +
      '<div class="ytvePostsEditorExpandableRowTools"><ytcp-media-timestamp-input tiny=""><div id="container"><div id="display">00:00</div><input type="text" maxlength="5"></div></ytcp-media-timestamp-input>' +
      '<ytcp-icon-button role="button" aria-label="行 ' + n + ' を削除"></ytcp-icon-button></div></div>' +
      '<div class="ytvePostsEditorExpandableRowContent"' + (COLLAPSED ? ' style="display:none"' : "") + '><ytve-quiz-editor class="ytveQuizEditorOptionsHost">' +
      '<div class="ytveQuizEditorOptionsQuizTextInputContainer">' + textarea("ytveQuizEditorOptionsQuizTextInput", "視聴者へのクイズを入力...") + "</div>" +
      '<div class="ytveQuizEditorOptionsQuizOptionsContainer"></div>' +
      '<ytcp-button class="ytveQuizEditorOptionsAddQuizOptionButton"><ytcp-button-shape><button>回答を追加</button></ytcp-button-shape></ytcp-button>' +
      textarea("ytveQuizEditorOptionsQuizExplanationInput", "説明を追加（省略可）") +
      "</ytve-quiz-editor></div>";
    rowsEl.append(row);
    const ed = row.querySelector("ytve-quiz-editor");
    const box = ed.querySelector(".ytveQuizEditorOptionsQuizOptionsContainer");
    for (let i = 0; i < OPTIONS; i++) box.append(option(i + 1));
    box.querySelector("ytcp-button").classList.add("ytcpPostEditableQuizOptionIconButtonSelected");
    renumber(ed);
    row.querySelector(".ytvePostsEditorExpandableRowHeader").addEventListener("click", () => (row.querySelector(".ytvePostsEditorExpandableRowContent").style.display = ""));
    ed.querySelector(".ytveQuizEditorOptionsAddQuizOptionButton button").addEventListener("click", () => {
      if (box.children.length < 4) box.append(option(box.children.length + 1));
      renumber(ed);
    });
    box.addEventListener("click", (e) => {
      const b = e.target.closest("ytcp-button");
      if (!b) return;
      if (b.getAttribute("icon") === "icons:delete") b.closest("ytcp-post-editable-quiz-option").remove();
      else {
        for (const x of box.querySelectorAll(".ytcpPostEditableQuizOptionIconButtonSelected")) x.classList.remove("ytcpPostEditableQuizOptionIconButtonSelected");
        b.classList.add("ytcpPostEditableQuizOptionIconButtonSelected");
      }
      renumber(ed);
    });
    // 時刻の欄は、決めると(change)、出ている時刻を変える(秒:フレームの形だけ受け付ける)
    const input = row.querySelector("input");
    input.addEventListener("change", () => {
      if (/^\\d\\d:\\d\\d$/.test(input.value)) row.querySelector("#display").textContent = input.value;
    });
  }
  document.querySelector(".ytvePostsEditorOptionsPanelAddQuizButton button").addEventListener("click", () => setTimeout(addRow, 50));
  for (let i = 0; i < ${opts.rows ?? 0}; i++) addRow();
  window.quiz = (i) => {
    const row = rowsEl.children[i];
    const ed = row.querySelector("ytve-quiz-editor");
    const options = [...ed.querySelectorAll("ytcp-post-editable-quiz-option")];
    return {
      time: row.querySelector("#display").textContent,
      question: ed.querySelector(".ytveQuizEditorOptionsQuizTextInput textarea").value,
      answers: options.map((o) => o.querySelector("textarea").value),
      correct: options.findIndex((o) => o.querySelector("ytcp-button").classList.contains("ytcpPostEditableQuizOptionIconButtonSelected")) + 1,
      explanation: ed.querySelector(".ytveQuizEditorOptionsQuizExplanationInput textarea").value,
    };
  };
</script>
</body></html>`;

const QUIZZES: YoutubeQuiz[] = [
  { at: 16, question: "太陽の光が地球に届くまで、およそどれくらいかかる？", answers: ["約8分", "約8秒"], correct: 1 },
  { at: 5, question: "3 択の問題", answers: ["A", "B", "C"], correct: 3, explanation: "説明の文" },
];

type Quiz = { time: string; question: string; answers: string[]; correct: number; explanation: string };

describe("fillYoutubeQuizzes: YouTube の動画エディタの「クイズ」の画面に入れる(DOM。#398)", () => {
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

  async function open(html: string) {
    // 似せたページの変数(const)が残らないよう、テストごとに新しいページにする
    await page.close();
    page = await browser.newPage();
    await page.setContent(html);
    await page.addScriptTag({ content: script });
  }
  async function press(quizzes: YoutubeQuiz[]): Promise<{ result: Record<string, unknown>; pressed: string[] }> {
    return page.evaluate(async (quizzes) => {
      const w = window as unknown as { __lastOneClickYoutubeQuizzes: (i: unknown) => Promise<Record<string, unknown>>; pressed: string[] };
      w.pressed.length = 0;
      const result = await w.__lastOneClickYoutubeQuizzes({ quizzes });
      return { result, pressed: [...w.pressed] };
    }, quizzes);
  }
  const quiz = (i: number) => page.evaluate((i) => (window as unknown as { quiz: (i: number) => Quiz }).quiz(i), i);

  it("クイズを足して、時刻・問題・回答・正解・説明を入れる。空の回答の欄は消し、「保存」「変更を破棄」は押さない", async () => {
    await open(editor());
    const { result, pressed } = await press(QUIZZES);
    assert.equal(result.screen, true);
    const results = result.results as Array<{ added: boolean; fields: Array<{ result: string }> }>;
    assert.equal(results.length, 2);
    for (const r of results) {
      assert.equal(r.added, true);
      assert.deepEqual(r.fields.filter((f) => f.result !== "filled"), []);
    }
    assert.deepEqual(await quiz(0), { time: "16:00", question: QUIZZES[0]!.question, answers: ["約8分", "約8秒"], correct: 1, explanation: "" });
    assert.deepEqual(await quiz(1), { time: "05:00", question: "3 択の問題", answers: ["A", "B", "C"], correct: 3, explanation: "説明の文" });
    assert.ok(!pressed.some((p) => /保存|破棄/.test(p)), pressed.join(","));
    assert.equal(pressed.filter((p) => p === "クイズを追加").length, 2);
    // 動画の下のタイムラインの時刻の欄には触らない
    assert.equal(await page.evaluate(() => (document.getElementById("timeline-time") as HTMLInputElement).value), "");
  });

  it("回答の欄が 2 つしか出ないときは「回答を追加」で足す。足した行が閉じていれば、見出しを押して開く", async () => {
    await open(editor({ options: 2, collapsed: true }));
    const { result } = await press([QUIZZES[1]!]);
    const results = result.results as Array<{ fields: Array<{ result: string }> }>;
    assert.deepEqual(results[0]!.fields.filter((f) => f.result !== "filled"), []);
    assert.deepEqual((await quiz(0)).answers, ["A", "B", "C"]);
    assert.equal((await quiz(0)).correct, 3);
  });

  it("クイズがもうあれば、何も押さず、何も入れない", async () => {
    await open(editor({ rows: 1 }));
    const { result, pressed } = await press(QUIZZES);
    assert.deepEqual(result, { screen: true, existing: 1 });
    assert.deepEqual(pressed, []);
  });

  it("欄の形に入らない時刻(秒:フレームの欄に 60 秒以上)は、入れずに知らせる", async () => {
    await open(editor());
    const { result } = await press([{ ...QUIZZES[0]!, at: 75 }]);
    const fields = (result.results as Array<{ fields: Array<{ key: string; result: string }> }>)[0]!.fields;
    assert.deepEqual(fields.find((f) => f.key === "time"), { key: "time", result: "invalid" });
    assert.equal((await quiz(0)).time, "00:00");
  });

  it("「クイズ」の画面でなければ { screen: false }(何も押さない)", async () => {
    await open("<!doctype html><html><body><p>詳細</p><script>window.pressed = []</script></body></html>");
    const { result, pressed } = await press(QUIZZES);
    assert.deepEqual(result, { screen: false });
    assert.deepEqual(pressed, []);
  });
});
