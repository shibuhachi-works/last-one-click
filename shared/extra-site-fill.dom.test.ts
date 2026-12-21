// 追加の対応先の編集画面への入力(extension/src/lib/extra-site-fill.ts。#120)を、#119 の診断の作りをまねた見本の DOM で確かめる。
// タイトル・本文・本文の画像・見出し画像・タグが入ること、「確認画面へ」「下書き保存」は押さないこと、gif は入れずに知らせること
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

/**
 * 見本の編集画面。本文の欄は、貼り付けの text/html を自分で入れ直す(Lexical のまね)。
 * 本文の画像の欄・見出し画像の欄は、change で <img> を足す。タグの欄は Enter でタグを足して空になる。
 * 記事の設定は、開くボタンを押すまでたたまれている
 */
const PAGE = `<!doctype html><html><body>
  <form id="form" onsubmit="window.__submitted++; return false">
    <input type="text" id="title" name="title" placeholder="タイトル">
    <div class="toolbar"><button type="button" class="item menu_quote fa-fw">引用</button></div>
    <div class="ContentEditable__root" data-lexical-editor="true" contenteditable="true"><p><br></p></div>
    <input type="file" id="fileInputForEditor" accept=".png,.jpg,.jpeg" style="display:none">
    <div id="article_setting_menu">
      <div class="article_setting_menu_index" role="button">記事の設定</div>
      <div id="setting_body" style="display:none">
        <input type="file" id="fileInput" class="js_dragDropFileInput" accept="image/*" style="display:none">
        <div id="eyecatch_preview"></div>
        <div class="article_setting_item article_category">
          <input type="hidden" name="category" value="">
          <button type="button" class="btn_selectCategory">カテゴリを選択</button>
        </div>
        <textarea id="summary" maxlength="140"></textarea>
        <div class="article_setting_item article_tag_input">
          <div class="article_tag_inputArea" id="tags"><input type="text" placeholder="タグを追加してください"></div>
          <div class="article_tag_suggest"><ul><li><button type="button" class="article_tag_suggest_item">#一つめ</button></li></ul><div id="typing"></div></div>
        </div>
        <label><input type="radio" id="publishScope_limited" name="setting_publishScope">冒頭のみ公開 投稿者名とアイコンは匿名表示</label>
        <label><input type="radio" id="publishScope_public" name="setting_publishScope">全文公開 投稿者名もアイコンもすべて表示</label>
        <label class="switch"><input type="checkbox" id="setting_estimatedReadingTime" style="display:none">読了目安時間を表示する</label>
      </div>
    </div>
    <button type="button" id="save">下書き保存</button>
    <button type="button" id="confirm">確認画面へ</button>
  </form>
  <!-- カテゴリを選ぶ画面(実機の作り: #selectCategory の中の li.main_cat_item に .cat_name と button.sub_cat_inner > .sub_cat_name) -->
  <div id="selectCategory" style="display:none">
    <div class="modal-header"><p>カテゴリを選択</p><button type="button" class="close" aria-label="Close">×</button></div>
    <ul class="category_lists">
      <li class="main_cat_item is_open"><div class="main_cat_inner"><span class="cat_name">貯める</span></div>
        <div class="sub_cat_wrap"><ul class="sub_cat">
          <li class="sub_cat_item"><button type="button" class="sub_cat_inner"><span class="sub_cat_name">家計管理の準備</span></button></li>
          <li class="sub_cat_item"><button type="button" class="sub_cat_inner"><span class="sub_cat_name">その他</span></button></li>
        </ul></div></li>
      <li class="main_cat_item"><div class="main_cat_inner"><span class="cat_name">稼ぐ</span></div>
        <div class="sub_cat_wrap" style="display:none"><ul class="sub_cat">
          <li class="sub_cat_item"><button type="button" class="sub_cat_inner"><span class="sub_cat_name">ITリテラシー</span></button></li>
          <li class="sub_cat_item"><button type="button" class="sub_cat_inner"><span class="sub_cat_name">その他</span></button></li>
        </ul></div></li>
    </ul>
  </div>
  <script>
    window.__clicks = [];
    window.__submitted = 0;
    document.addEventListener("click", (e) => {
      const b = e.target.closest("button, [role=button]");
      if (b) window.__clicks.push(b.id || b.className);
    }, true);
    // カテゴリ: 開くボタンで画面を出す。大きなカテゴリの名前を押すと開閉する。小さなカテゴリを押すと選んで閉じる
    const catDialog = document.getElementById("selectCategory");
    document.querySelector(".btn_selectCategory").addEventListener("click", () => { catDialog.style.display = "block"; });
    catDialog.querySelector(".close").addEventListener("click", () => { catDialog.style.display = "none"; });
    catDialog.querySelectorAll(".main_cat_inner").forEach((m) => m.addEventListener("click", () => {
      const w = m.nextElementSibling;
      w.style.display = w.style.display === "none" ? "" : "none";
    }));
    catDialog.querySelectorAll(".sub_cat_inner").forEach((b) => b.addEventListener("click", () => {
      const main = b.closest(".main_cat_item").querySelector(".cat_name").textContent;
      document.querySelector('input[name="category"]').value = main + "/" + b.textContent;
      document.querySelector(".btn_selectCategory").textContent = main + " > " + b.textContent;
      if (!window.__catStayOpen) catDialog.style.display = "none";
    }));
    document.querySelector(".article_setting_menu_index").addEventListener("click", () => {
      document.getElementById("setting_body").style.display = "block";
    });
    const body = document.querySelector("[data-lexical-editor]");
    body.addEventListener("paste", (e) => {
      e.preventDefault();
      const html = e.clipboardData.getData("text/html");
      const doc = new DOMParser().parseFromString(html, "text/html");
      // 実機のエディタは、貼り付けた引用を中身ごと捨てる
      doc.querySelectorAll("blockquote").forEach((b) => b.remove());
      body.replaceChildren(...Array.from(doc.body.childNodes));
    });
    // 実機のエディタ(Lexical)は、execCommand で目印の段落の文を丸ごと消すと元に戻す(目印が残った)。ここでは消さないことでまねる。
    // 消す入力(beforeinput の deleteContentBackward)は、エディタが自分で消す。window.__deafDeletes の回数だけ受け取らない
    const exec = document.execCommand.bind(document);
    document.execCommand = (cmd, ui, value) => {
      if (cmd === "delete" && String(window.getSelection()).includes("［引用")) return false;
      return exec(cmd, ui, value);
    };
    body.addEventListener("beforeinput", (e) => {
      if (e.isTrusted || e.inputType !== "deleteContentBackward") return;
      if (window.__deafDeletes > 0) {
        window.__deafDeletes--;
        return;
      }
      e.preventDefault();
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      if (!r.collapsed) {
        r.deleteContents();
        return;
      }
      // 空の段落の頭で消すと、段落ごと消えて前の段落の終わりにカーソルが移る
      const node = r.startContainer;
      const p = (node.nodeType === 1 ? node : node.parentElement).closest("[data-lexical-editor] > p");
      if (p && !p.textContent.trim() && p.previousElementSibling) {
        const prev = p.previousElementSibling;
        p.remove();
        const c = document.createRange();
        c.selectNodeContents(prev);
        c.collapse(false);
        sel.removeAllRanges();
        sel.addRange(c);
      }
    });
    // 「引用」ボタン: カーソルのある段落のあとに、空の引用(実機の作り)を足す。window.__noQuote なら何もしない
    document.querySelector(".menu_quote").addEventListener("click", () => {
      if (window.__noQuote) return;
      const sel = window.getSelection();
      const node = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
      const el = node ? (node.nodeType === 1 ? node : node.parentElement) : null;
      const para = el && el.closest ? el.closest("[data-lexical-editor] > *") : null;
      const wrap = document.createElement("div");
      wrap.innerHTML = '<blockquote class="article_quote"><br></blockquote><p class="article_quote_reference is_edit"><br></p>';
      if (para) para.after(wrap); else body.append(wrap);
    });
    // ページの自動保存のまね(window.__autosave のときだけ): 画像を上げると少しあとで保存を送り、
    // 返事が来たら、送ったときの中身(タグ・カテゴリの値)に描き直す(実機の save_draft のあとで消えたときのまね。#207)
    function scheduleSave() {
      if (!window.__autosave) return;
      // 画像ごとに保存を送る(見出し画像と本文の画像で、保存が続けて送られるときのまね)
      setTimeout(async () => {
        const sent = Array.from(document.querySelectorAll("#tags .tagItems"), (c) => c.textContent);
        const cat = document.querySelector('input[name="category"]').value;
        window.__sent = (window.__sent || 0) + 1;
        await fetch("/api/internal/v1/articles/save_draft", { method: "POST" });
        document.querySelectorAll("#tags .tagItems").forEach((c) => { if (!sent.includes(c.textContent)) c.remove(); });
        document.querySelector('input[name="category"]').value = cat;
        window.__saved = (window.__saved || 0) + 1;
      }, 200);
    }
    document.getElementById("fileInputForEditor").addEventListener("change", scheduleSave);
    document.getElementById("fileInput").addEventListener("change", scheduleSave);
    document.getElementById("fileInputForEditor").addEventListener("change", (e) => {
      const f = e.target.files[0];
      const sel = getSelection();
      const img = document.createElement("img");
      img.src = "https://example.com/uploaded/" + f.name;
      img.dataset.name = f.name;
      const r = sel.getRangeAt(0).cloneRange();
      r.collapse(false);
      // 名前が slow で始まる画像は、遅れて入る(アップロードに時間がかかったときのまね)
      if (f.name.startsWith("slow")) setTimeout(() => r.insertNode(img), 1500);
      else r.insertNode(img);
    });
    document.getElementById("fileInput").addEventListener("change", (e) => {
      const img = document.createElement("img");
      img.dataset.name = e.target.files[0].name;
      document.getElementById("eyecatch_preview").append(img);
    });
    let tag = document.querySelector('input[placeholder="タグを追加してください"]');
    // 足したタグは、実機と同じく入力欄の前の button.tagItems(「#タグ」と × の印)
    function addChip(text) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tagItems";
      b.textContent = "#" + text;
      const x = document.createElement("i");
      x.className = "fa-solid fa-xmark";
      b.append(x);
      tag.before(b);
    }
    // ページが記事の設定を作り直したときのまね: 足したタグと、候補の選ばれた印を消す。__tagRebuild なら入力欄も作り直す
    function vanish() {
      document.querySelectorAll("#tags .tagItems").forEach((c) => c.remove());
      document.querySelectorAll(".article_tag_suggest_item.is_selected").forEach((b) => b.classList.remove("is_selected"));
      // __catReset なら、カテゴリのボタンの文字は残したまま、送る値だけを空にする(実機で「確認画面へ」で止まったときのまね)
      if (window.__catReset) document.querySelector('input[name="category"]').value = "";
      if (window.__tagRebuild) {
        const fresh = tag.cloneNode(true);
        window.__tagRebuild = false;
        tag.replaceWith(fresh);
        tag = fresh;
        listen();
      }
    }
    // 公認タグの候補を押すと、そのタグが足される(実機の「クリックするとタグが追加されます」のまね)
    document.querySelectorAll(".article_tag_suggest_item").forEach((b) => b.addEventListener("click", () => {
      if (b.classList.contains("is_selected")) return;
      b.classList.add("is_selected");
      addChip(b.textContent.replace(/^#/, ""));
    }));
    function listen() {
      // 打っている途中は、候補の並びに打った文字を出す(入ったと取り違えないかを見るため)
      tag.addEventListener("input", () => { document.getElementById("typing").textContent = tag.value; });
      // keyCode で Enter を見る(KeyboardEvent の初期値の keyCode は 0)。window.__tagBroken なら Enter で欄を空にするだけ
      tag.addEventListener("keydown", (e) => {
        if (e.keyCode !== 13 || !tag.value) return;
        if (window.__tagBroken) { tag.value = ""; return; }
        // window.__tagVanish なら、足したタグを少しあとで消す(実機で、いったん入ったタグが消えたときのまね)
        // window.__tagVanishAlways なら、入れるたびに消す。window.__tagRebuild なら、一度だけタグの欄ごと作り直す
        if ((window.__tagVanish || window.__tagRebuild) && !window.__vanishSet) { window.__vanishSet = true; setTimeout(vanish, 1800); }
        if (window.__tagVanishAlways) setTimeout(vanish, 1800);
        addChip(tag.value);
        tag.value = "";
      });
      // 手で Enter を押したときに来ない keypress・change が来たら、足したタグを外す
      // (実機で、拡張が入れたタグだけが消えたときのまね。拡張は keydown と input だけを送ること)
      tag.addEventListener("keypress", (e) => { if (e.keyCode === 13) document.querySelector("#tags .tagItems:last-of-type")?.remove(); });
      tag.addEventListener("change", () => { document.querySelectorAll("#tags .tagItems").forEach((c) => c.remove()); });
    }
    listen();
  </script>
</body></html>`;

/** 拡張の入力を、ページで動く 1 つの関数にまとめる */
function bundle(): string {
  const out = buildSync({
    stdin: {
      contents: `import { fillExtraSite, resultMessage } from "./extension/src/lib/extra-site-fill"; globalThis.__fill = fillExtraSite; globalThis.__result = resultMessage;`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

/** 1×1 の画像の中身(中身は見ないので何でもよい) */
const B64 = Buffer.from("not really an image").toString("base64");

const ARTICLE = {
  title: "見本のタイトル",
  hashtags: ["#一つめ", "二つめ"],
  html: `<h2>見出し</h2><p>前の段落</p><p>［画像1・ab12: a.png］</p><p>［画像2・ab12: b.gif］</p><p>後の段落</p>`,
  thumbnail: { name: "eyecatch.png", mimeType: "image/png", base64: B64 },
  images: [
    { marker: "［画像1・ab12: a.png］", name: "a.png", mimeType: "image/png", base64: B64 },
    { marker: "［画像2・ab12: b.gif］", name: "b.gif", mimeType: "image/gif", base64: B64 },
  ],
};

type Run = {
  result: { ok: boolean; lines: string[] } | null;
  error: string | null;
  title: string;
  body: string;
  bodyImages: string[];
  eyecatch: string[];
  tags: string[];
  clicks: string[];
  submitted: number;
  summary: string;
  scope: string;
  readingTime: boolean;
  category: string;
  categoryOpen: boolean;
};

describe("追加の対応先の編集画面に入れる (DOM)", () => {
  let browser: Browser;
  let page: Page;
  const src = bundle();

  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });
  beforeEach(async () => {
    await page.goto("about:blank");
    await page.setContent(PAGE);
    await page.addScriptTag({ content: src });
  });

  async function run(article: unknown, opts: Record<string, unknown> = {}): Promise<Run> {
    return page.evaluate(
      async ({ article, opts }) => {
        let result = null;
        let error = null;
        try {
          result = await (globalThis as any).__fill(article, ["見本の知らせ"], { imageWaitMs: 1000, fieldWaitMs: 1000, settleQuietMs: 100, settleMaxMs: 1000, saveWaitMs: 300, ...opts });
        } catch (e) {
          error = (e as Error).message;
        }
        const body = document.querySelector("[data-lexical-editor]")!;
        return {
          result,
          error,
          title: (document.getElementById("title") as HTMLInputElement).value,
          body: body.textContent ?? "",
          bodyImages: Array.from(body.querySelectorAll("img"), (i) => (i as HTMLElement).dataset.name ?? ""),
          eyecatch: Array.from(document.querySelectorAll("#eyecatch_preview img"), (i) => (i as HTMLElement).dataset.name ?? ""),
          tags: Array.from(document.querySelectorAll("#tags .tagItems"), (s) => (s.textContent ?? "").replace(/^#/, "")),
          clicks: (window as any).__clicks,
          submitted: (window as any).__submitted,
          summary: (document.getElementById("summary") as HTMLTextAreaElement).value,
          scope: Array.from(document.querySelectorAll<HTMLInputElement>('input[name="setting_publishScope"]')).find((r) => r.checked)?.id ?? "",
          readingTime: (document.getElementById("setting_estimatedReadingTime") as HTMLInputElement).checked,
          category: (document.querySelector('input[name="category"]') as HTMLInputElement).value,
          categoryOpen: (document.getElementById("selectCategory") as HTMLElement).style.display !== "none",
        };
      },
      { article, opts },
    );
  }

  it("引用は、目印で貼ってから「引用」ボタンで作り、中に文を入れる(貼り付けの引用は実機で消えるため)", async () => {
    const r = await run({
      ...ARTICLE,
      images: [],
      thumbnail: undefined,
      hashtags: [],
      html: `<p>前の段落</p>\n<blockquote>\n<p>引用の1行目<br>引用の2行目</p>\n</blockquote>\n<p>後の段落</p>`,
    });
    assert.equal(r.error, null);
    const q = await page.evaluate(() => Array.from(document.querySelectorAll("blockquote.article_quote"), (b) => (b as HTMLElement).innerText.trim()));
    assert.deepEqual(q, ["引用の1行目\n引用の2行目"]);
    assert.match(r.body, /前の段落/);
    assert.match(r.body, /後の段落/);
    assert.doesNotMatch(r.body, /［引用1・/, "目印は残さない");
    assert.ok(r.result?.lines.some((l) => l === "✓ 引用: 1 つ"), JSON.stringify(r.result?.lines));
    assert.ok(r.clicks.some((c) => c.includes("menu_quote")));
    assert.ok(!r.clicks.includes("save") && !r.clicks.includes("confirm"));
  });

  it("目印は、エディタに消す入力を送って消す。1 回目に効かなくてもやり直し、目印と空の段落を残さない(実機で目印が残った)", async () => {
    await page.evaluate(() => { (window as any).__deafDeletes = 1; });
    const r = await run({ ...ARTICLE, images: [], thumbnail: undefined, hashtags: [], html: `<p>前の段落</p><blockquote><p>引用の文</p></blockquote><p>後の段落</p>` });
    assert.equal(r.error, null);
    assert.doesNotMatch(r.body, /［引用1・/, "目印は残さない");
    const shape = await page.evaluate(() =>
      Array.from(document.querySelector("[data-lexical-editor]")!.children, (c) => (c.querySelector("blockquote") ? "引用:" : "") + (c as HTMLElement).innerText.trim()),
    );
    assert.deepEqual(shape.slice(0, 2), ["前の段落", "引用:引用の文"], JSON.stringify(shape));
    assert.ok(r.result?.lines.some((l) => l === "✓ 引用: 1 つ"), JSON.stringify(r.result?.lines));
  });

  it("目印がどうしても消せないときは、消してもらうよう知らせる", async () => {
    await page.evaluate(() => { (window as any).__deafDeletes = 99; });
    const r = await run({ ...ARTICLE, images: [], thumbnail: undefined, hashtags: [], html: `<p>前</p><blockquote><p>引用の文</p></blockquote><p>後</p>` });
    assert.equal(r.error, null);
    const q = await page.evaluate(() => Array.from(document.querySelectorAll("blockquote.article_quote"), (b) => (b as HTMLElement).innerText.trim()));
    assert.deepEqual(q, ["引用の文"]);
    assert.ok(r.result?.lines.some((l) => l.startsWith("⚠ 引用:") && l.includes("目印")), JSON.stringify(r.result?.lines));
  });

  it("引用ができないときは、文をふつうの段落で入れて知らせる(文は消さない)", async () => {
    await page.evaluate(() => { (window as any).__noQuote = true; });
    const r = await run({ ...ARTICLE, images: [], thumbnail: undefined, hashtags: [], html: `<p>前</p><blockquote><p><strong>太字</strong>の引用</p></blockquote><p>後</p>` }, { fieldWaitMs: 300 });
    assert.equal(r.error, null);
    assert.match(r.body, /太字の引用/);
    assert.doesNotMatch(r.body, /［引用1・/);
    assert.ok(r.result?.lines.some((l) => l.startsWith("⚠ 引用:") && l.includes("ふつうの段落")), JSON.stringify(r.result?.lines));
  });

  it("タイトル・本文・本文の画像・見出し画像・タグを入れる", async () => {
    const r = await run(ARTICLE);
    assert.equal(r.error, null);
    assert.equal(r.title, "見本のタイトル");
    assert.match(r.body, /見出し前の段落/);
    assert.match(r.body, /後の段落/);
    assert.deepEqual(r.bodyImages, ["a.png"]);
    assert.doesNotMatch(r.body, /画像1・ab12/, "入れた画像の目印は消す");
    assert.deepEqual(r.eyecatch, ["eyecatch.png"]);
    assert.deepEqual(r.tags, ["一つめ", "二つめ"]);
    assert.equal(r.result!.ok, true);
    assert.ok(r.result!.lines.some((l) => l === "✓ タグ: 2 個"), r.result!.lines.join("\n"));
    assert.ok(r.result!.lines.includes("⚠ 入らない書き方: 見本の知らせ"));
  });

  it("gif は入れずに目印を残し、知らせる", async () => {
    const r = await run(ARTICLE);
    assert.match(r.body, /［画像2・ab12: b\.gif］/);
    assert.ok(!r.bodyImages.includes("b.gif"));
    const line = r.result!.lines.find((l) => l.includes("本文の画像"));
    assert.match(line ?? "", /^⚠ 本文の画像: 1 枚は入れました。png・jpg ではないので入れていません\(b\.gif\)/);
  });

  it("押すのは記事の設定を開くボタンだけ。「確認画面へ」「下書き保存」は押さず、フォームも送らない", async () => {
    const r = await run(ARTICLE);
    // 公認タグの候補(#一つめ)は、候補のボタンを押して入れる
    assert.deepEqual(r.clicks, ["article_setting_menu_index", "article_tag_suggest_item"]);
    assert.equal(r.submitted, 0);
  });

  it("要約が無ければ要約の欄に触らない。公開範囲には触らない。結果に、入れていない欄を出す", async () => {
    const r = await run(ARTICLE);
    assert.equal(r.summary, "");
    assert.equal(r.scope, "");
    assert.match(await page.evaluate((res) => (globalThis as any).__result(res).text, r.result), /要約・カテゴリ・外部公開の範囲は入れていません/);
  });

  it("front matter の summary を要約の欄に入れる。結果に、入れていない欄として出さない", async () => {
    const r = await run({ ...ARTICLE, summary: "見本の要約です。" });
    assert.equal(r.summary, "見本の要約です。");
    assert.ok(r.result!.lines.includes("✓ 要約: 8 字"), r.result!.lines.join("\n"));
    assert.equal(r.scope, "");
    const text = await page.evaluate((res) => (globalThis as any).__result(res).text, r.result);
    assert.match(text, /カテゴリ・外部公開の範囲は入れていません/);
    assert.doesNotMatch(text, /要約・カテゴリ/);
  });

  it("カテゴリを「大 > 小」で選ぶ。たたまれた大きなカテゴリは開き、選んだら画面は閉じたまま", async () => {
    const r = await run({ ...ARTICLE, category: "稼ぐ > ITリテラシー" });
    assert.equal(r.category, "稼ぐ/ITリテラシー");
    assert.equal(r.categoryOpen, false);
    assert.ok(r.result!.lines.includes("✓ カテゴリ: 稼ぐ > ITリテラシー"), r.result!.lines.join("\n"));
    assert.deepEqual(r.clicks.filter((c) => /cat|Category/i.test(c)), ["btn_selectCategory", "sub_cat_inner"]);
    const text = await page.evaluate((res) => (globalThis as any).__result(res).text, r.result);
    assert.doesNotMatch(text, /カテゴリ・|・カテゴリ/);
    // 小さなカテゴリだけでも、1 つに決まれば選ぶ。全角の ＞ でもよい
    const r2 = await run({ ...ARTICLE, category: "家計管理の準備" });
    assert.equal(r2.category, "貯める/家計管理の準備");
    const r3 = await run({ ...ARTICLE, category: "稼ぐ＞ITリテラシー" });
    assert.equal(r3.category, "稼ぐ/ITリテラシー");
  });

  it("選んでも画面が開いたままなら、閉じるボタンで閉じる", async () => {
    await page.evaluate(() => ((window as any).__catStayOpen = true));
    const r = await run({ ...ARTICLE, category: "稼ぐ > ITリテラシー" });
    assert.equal(r.category, "稼ぐ/ITリテラシー");
    assert.equal(r.categoryOpen, false);
  });

  it("同じ名前のカテゴリが 2 つある・見つからないときは、選ばずに画面を閉じて ✗ で知らせる", async () => {
    const r = await run({ ...ARTICLE, category: "その他" });
    assert.equal(r.category, "");
    assert.equal(r.categoryOpen, false);
    assert.ok(r.result!.lines.some((l) => l.startsWith("✗ カテゴリ: 「その他」が 2 つあります。「大カテゴリ > その他」の形で書いてください")), r.result!.lines.join("\n"));
    const r2 = await run({ ...ARTICLE, category: "見本のカテゴリ" });
    assert.equal(r2.category, "");
    assert.equal(r2.categoryOpen, false);
    assert.ok(r2.result!.lines.some((l) => l.startsWith("✗ カテゴリ: 「見本のカテゴリ」が見つかりません")), r2.result!.lines.join("\n"));
    const r3 = await run({ ...ARTICLE, category: "増やす > ITリテラシー" });
    assert.ok(r3.result!.lines.some((l) => l.startsWith("✗ カテゴリ: 「増やす」が見つかりません")), r3.result!.lines.join("\n"));
  });

  it("すでに同じカテゴリが選ばれていれば、押さない", async () => {
    await page.evaluate(() => {
      (document.querySelector('input[name="category"]') as HTMLInputElement).value = "稼ぐ/ITリテラシー";
      document.querySelector(".btn_selectCategory")!.textContent = "稼ぐ > ITリテラシー";
    });
    const r = await run({ ...ARTICLE, category: "稼ぐ > ITリテラシー" });
    assert.ok(r.result!.lines.includes("✓ カテゴリ: 稼ぐ > ITリテラシー(前から)"), r.result!.lines.join("\n"));
    assert.ok(!r.clicks.includes("btn_selectCategory"));
  });

  it("選ばれているカテゴリと名前の一部だけ合うときは、選ばれているとみない", async () => {
    await page.evaluate(() => {
      (document.querySelector('input[name="category"]') as HTMLInputElement).value = "貯める/家計管理の準備";
      document.querySelector(".btn_selectCategory")!.textContent = "貯める > 家計管理の準備";
    });
    const r = await run({ ...ARTICLE, category: "準備" });
    assert.ok(r.result!.lines.some((l) => l.startsWith("✗ カテゴリ: 「準備」が見つかりません")), r.result!.lines.join("\n"));
    assert.equal(r.categoryOpen, false);
  });

  it("外部公開の範囲・読了目安時間を、front matter のとおりに合わせる。結果に、入れていない欄として出さない", async () => {
    const r = await run({ ...ARTICLE, publishScope: "public", readingTime: true });
    assert.equal(r.scope, "publishScope_public");
    assert.equal(r.readingTime, true);
    assert.ok(r.result!.lines.includes("✓ 外部公開の範囲: 全文公開"), r.result!.lines.join("\n"));
    assert.ok(r.result!.lines.includes("✓ 読了目安時間: 表示する"), r.result!.lines.join("\n"));
    const text = await page.evaluate((res) => (globalThis as any).__result(res).text, r.result);
    assert.match(text, /要約・カテゴリは入れていません/);
    // 合っていれば押さない(冒頭のみ公開に合わせ直し、読了目安時間は表示しないのまま)
    const r2 = await run({ ...ARTICLE, publishScope: "limited", readingTime: true });
    assert.equal(r2.scope, "publishScope_limited");
    assert.equal(r2.readingTime, true, "合っているのに切り替えてしまいました");
    const r3 = await run({ ...ARTICLE, readingTime: false });
    assert.equal(r3.readingTime, false);
    assert.equal(r3.scope, "publishScope_limited", "外部公開が無いのに触りました");
  });

  it("要約が欄の上限より長ければ、入れずに ✗ を出す", async () => {
    const r = await run({ ...ARTICLE, summary: "あ".repeat(141) });
    assert.equal(r.summary, "");
    assert.ok(r.result!.lines.some((l) => l.startsWith("✗ 要約: 上限(140 字)を超えています")), r.result!.lines.join("\n"));
  });

  it("絵文字を含む要約は、欄の上限と同じ数え方(UTF-16)で比べる", async () => {
    const r = await run({ ...ARTICLE, summary: "あ".repeat(130) + "😀".repeat(6) });
    assert.equal(r.summary, "");
    assert.ok(r.result!.lines.some((l) => l.startsWith("✗ 要約: 上限(140 字)を超えています")), r.result!.lines.join("\n"));
  });

  it("記事の設定が作り直されてカテゴリの値だけが空になったら、最後に選び直す", async () => {
    await page.evaluate(() => {
      (window as any).__tagVanish = true;
      (window as any).__catReset = true;
    });
    const r = await run({ ...ARTICLE, category: "稼ぐ > ITリテラシー" });
    assert.equal(r.category, "稼ぐ/ITリテラシー");
    assert.equal(r.categoryOpen, false);
    assert.ok(r.result!.lines.includes("✓ カテゴリ: 稼ぐ > ITリテラシー(選び直し)"), r.result!.lines.join("\n"));
  });

  it("いったん入ったタグが一度だけ消えたら、入れ直して ✓ で数だけ出す", async () => {
    await page.evaluate(() => ((window as any).__tagVanish = true));
    const r = await run(ARTICLE);
    assert.deepEqual(r.tags, ["一つめ", "二つめ"]);
    assert.ok(
      r.result!.lines.includes("✓ タグ: 2 個"),
      r.result!.lines.join("\n"),
    );
  });

  it("前から入っているタグは入れ直さず、二重にも入れない", async () => {
    await page.evaluate(() => {
      const b = document.querySelector<HTMLElement>(".article_tag_suggest_item")!;
      b.click(); // 公認タグ(一つめ)が前から入っている下書き
      b.classList.add("is_selected");
    });
    const r = await run(ARTICLE);
    assert.deepEqual(r.tags, ["一つめ", "二つめ"]);
    assert.ok(r.result!.lines.includes("✓ タグ: 2 個"), r.result!.lines.join("\n"));
  });

  it("タグの欄ごと作り直されたときも入れ直し、消え方を知らせる", async () => {
    await page.evaluate(() => ((window as any).__tagRebuild = true));
    const r = await run(ARTICLE);
    assert.deepEqual(r.tags, ["一つめ", "二つめ"]);
    assert.ok(r.result!.lines.includes("✓ タグ: 2 個"), r.result!.lines.join("\n"));
  });

  it("記事の設定とタグを画像より先に入れ、画像のあとの自動保存の返事を待つ。返事で描き直されても消えない", async () => {
    // 自動保存の通信が Performance に載るよう、http のページで開く。保存の返事は遅れて来る
    await page.route("https://library.test/**", async (route) => {
      if (route.request().url().includes("/save_draft")) {
        await new Promise((r) => setTimeout(r, 1500));
        // ページを離れたあとに返ることがあっても、テストを落とさない
        return route.fulfill({ contentType: "application/json", body: "{}" }).catch(() => {});
      }
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: PAGE });
    });
    const warns: string[] = [];
    const onConsole = (m: { type(): string; text(): string }) => {
      if (m.type() === "warning") warns.push(m.text());
    };
    page.on("console", onConsole);
    try {
      await page.goto("https://library.test/articles/1/edit");
      await page.addScriptTag({ content: src });
      await page.evaluate(() => ((window as any).__autosave = true));
      const r = await run({ ...ARTICLE, category: "稼ぐ > ITリテラシー" }, { saveWaitMs: 5000 });
      // 見出し画像と本文の画像で保存が続けて送られても、送った保存の返事をすべて待ってから終える
      const { sent, saved } = await page.evaluate(() => ({ sent: (window as any).__sent, saved: (window as any).__saved }));
      assert.ok(sent >= 1);
      assert.equal(saved, sent, "最後の保存の返事まで待ってから終える");
      assert.deepEqual(r.tags, ["一つめ", "二つめ"], JSON.stringify({ lines: r.result?.lines, error: r.error }));
      assert.equal(r.category, "稼ぐ/ITリテラシー");
      assert.ok(r.result!.lines.includes("✓ タグ: 2 個"), r.result!.lines.join("\n"));
      assert.ok(r.result!.lines.includes("✓ カテゴリ: 稼ぐ > ITリテラシー"), r.result!.lines.join("\n"));
      assert.deepEqual(warns.filter((w) => w.includes("[lastclick-pigeon] タグ")), [], "入れ直していない");
      // タグは画像より前
      const lines = r.result!.lines;
      assert.ok(lines.findIndex((l) => l.startsWith("✓ タグ")) < lines.findIndex((l) => l.includes("見出し画像")), lines.join("\n"));
    } finally {
      page.off("console", onConsole);
      await page.unroute("https://library.test/**");
    }
  });

  it("入れ直しても消えるなら ✗ で知らせる。タグは画像より先に入れる", async () => {
    await page.evaluate(() => ((window as any).__tagVanishAlways = true));
    const r = await run(ARTICLE);
    assert.deepEqual(r.tags, []);
    const tagLine = r.result!.lines.findIndex((l) => l.startsWith("✗ タグ:"));
    assert.ok(
      r.result!.lines[tagLine]?.startsWith("✗ タグ: 0 個。消えたタグ(一つめ, 二つめ)"),
      r.result!.lines.join("\n"),
    );
    // タグのあとは画像だけ(記事の設定はタグより前)
    assert.ok(
      r.result!.lines.slice(tagLine + 1).every((l) => !/^[✓✗] /.test(l) || /^. (見出し画像|本文の画像)/.test(l)),
      r.result!.lines.join("\n"),
    );
  });

  it("タグが入らなかったら、候補の並びに同じ文字があっても、入ったとは数えない", async () => {
    await page.evaluate(() => ((window as any).__tagBroken = true));
    const r = await run(ARTICLE);
    // 公認タグ(一つめ)は候補のボタンで入る。打って入れる二つめは、Enter で欄が空になるだけで入らない
    assert.deepEqual(r.tags, ["一つめ"]);
    assert.ok(r.result!.lines.some((l) => l.startsWith("✗ タグ: 1 個。確認できなかったタグ(二つめ)")), r.result!.lines.join("\n"));
  });

  it("開くボタンのセレクタが「下書き保存」「確認画面へ」に当たっても押さない", async () => {
    for (const sel of ["#save", "#confirm"]) {
      await page.setContent(PAGE);
      await page.addScriptTag({ content: src });
      const r = await run(
        { ...ARTICLE, images: [] },
        {
          selectors: {
            title: ["#title"],
            body: ["[data-lexical-editor]"],
            bodyImageInput: ["#fileInputForEditor"],
            settingsMenu: ["#article_setting_menu"],
            settingsMenuOpenButton: [sel],
            eyecatchInput: ["#fileInput"],
            tagInput: ['input[placeholder*="タグ"]'],
            tagSuggest: [".article_tag_suggest"],
            tagSuggestItem: [".article_tag_suggest_item"],
            tagItem: [".article_tag_inputArea .tagItems"],
            summary: ["#summary"],
          },
        },
      );
      assert.deepEqual(r.clicks, [], sel);
      assert.equal(r.result!.ok, false);
      assert.ok(r.result!.lines.some((l) => l.startsWith("✗ 記事の設定を開く") && l.includes("押しません")), r.result!.lines.join("\n"));
    }
  });

  it("キャプションは入れず、入れていないことを知らせる", async () => {
    const r = await run({
      ...ARTICLE,
      images: [{ ...ARTICLE.images[0], caption: "見本のキャプション" }],
      html: `<p>［画像1・ab12: a.png］</p>`,
    });
    assert.deepEqual(r.bodyImages, ["a.png"]);
    const line = r.result!.lines.find((l) => l.includes("本文の画像"));
    assert.match(line ?? "", /^⚠ 本文の画像: 1 枚は入れました。キャプションは入れていません\(a\.png/);
  });

  it("アップロードを待ちきれなかったら、それより後の画像は入れず、後の画像の目印も消さない", async () => {
    const r = await run({
      ...ARTICLE,
      html: `<p>［画像1・ab12: slow.png］</p><p>［画像2・ab12: c.png］</p>`,
      images: [
        { marker: "［画像1・ab12: slow.png］", name: "slow.png", mimeType: "image/png", base64: B64 },
        { marker: "［画像2・ab12: c.png］", name: "c.png", mimeType: "image/png", base64: B64 },
      ],
    });
    const line = r.result!.lines.find((l) => l.includes("本文の画像"));
    assert.match(line ?? "", /^✗ 本文の画像: 待ちきれなかった画像より後は入れていません。入れられなかった画像があります\(slow\.png, c\.png\)/);
    assert.match(r.body, /［画像2・ab12: c\.png］/);
    assert.ok(!r.bodyImages.includes("c.png"));
    // 遅れて入った画像があっても、後の画像の目印は残る
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => document.querySelector("[data-lexical-editor]")!.textContent);
    assert.match(after ?? "", /［画像2・ab12: c\.png］/);
  });

  it("本文の欄が無ければ、本文の画像は入れずに ✗ を出す", async () => {
    await page.setContent(`<!doctype html><html><body><input id="title"></body></html>`);
    await page.addScriptTag({ content: src });
    const r = await page.evaluate(async (article) => {
      return (globalThis as any).__fill(article, [], { fieldWaitMs: 200, imageWaitMs: 200 });
    }, { ...ARTICLE, thumbnail: undefined, hashtags: [] });
    assert.equal(r.ok, false);
    assert.ok(r.lines.some((l: string) => l.startsWith("✗ 本文")));
    assert.ok(!r.lines.some((l: string) => l.includes("本文の画像")));
  });
});
