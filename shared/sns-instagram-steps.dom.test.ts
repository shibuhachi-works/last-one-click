// ショート動画の投稿(#258): Instagram の「作成」の画面を、知らせ(バナー)の「次へ」で 1 段ずつ進める(v0.2.1 から)。
// 「切り取る」(比率)→「編集」(カバー)→ キャプション。extension/src/sns-settings.ts をビルドしたものをページに入れて、拡張と同じ関数で動かす。
// 似せたページは、公開されている Instagram の画面の作り(role="dialog"・見出し h1・「切り取りを選択」の svg・「次へ」の div[role="button"])から推測したもの。
// 実機の DOM ではまだ確かめていない。「シェア」を押さないこと、画面の「次へ」は人が知らせの「次へ」を押したときだけ押すことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { SnsFrontMatterKey, SnsImageFile } from "./sns.js";
import { INSTAGRAM_SERVICE } from "./sns-instagram.js";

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

type Lang = "ja" | "en";
const WORDS = {
  ja: { crop: "切り取る", edit: "編集", create: "新規リール動画", next: "次へ", share: "シェア", select: "切り取りを選択", original: "元の比率", cover: "カバー写真", caption: "キャプションを追加…" },
  en: { crop: "Crop", edit: "Edit", create: "New reel", next: "Next", share: "Share", select: "Select crop", original: "Original", cover: "Cover photo", caption: "Write a caption..." },
};

/**
 * 模擬の「作成」の画面。window.screen で段を持ち、画面の「次へ」で次の段に描き直す。押したもの(pressed)・選んだ比率(ratio)・
 * 入ったカバー(cover)・押す前に出ていたもの(ratioMenuOpened)を記録する。noCropButton・noNext で、その部品を出さない
 */
const instagram = (opts: { lang?: Lang; start?: string; noCropButton?: boolean; noNext?: boolean; iconTitles?: boolean } = {}) => {
  const w = WORDS[opts.lang ?? "ja"];
  return `<!doctype html><html><body>
<article><div contenteditable="true" role="textbox" aria-label="コメントを追加..." id="comment"></div></article>
<div role="dialog" aria-label="新規投稿を作成" id="dlg"></div>
<script>
{
  window.pressed = [];
  window.ratio = null;
  window.cover = [];
  window.screenName = ${JSON.stringify(opts.start ?? "crop")};
  const W = ${JSON.stringify(w)};
  const noCrop = ${opts.noCropButton ? "true" : "false"};
  const noNext = ${opts.noNext ? "true" : "false"};
  // 実機(2026-12-09)のように、比率の項目の文字のあとに、svg の <title>(「縦型トリミングアイコン」など)が続く
  const iconTitles = ${opts.iconTitles ? "true" : "false"};
  const ICONS = { [W.original]: "写真の外枠アイコン", "1:1": "正方形トリミングアイコン", "9:16": "縦型トリミングアイコン", "16:9": "横型トリミングアイコン" };
  const dlg = document.getElementById("dlg");
  const btn = (text, onclick) => {
    const b = document.createElement("div");
    b.setAttribute("role", "button");
    b.tabIndex = 0;
    b.textContent = text;
    b.addEventListener("click", onclick);
    return b;
  };
  const header = (title, right) => {
    const h = document.createElement("div");
    const h1 = document.createElement("h1");
    h1.textContent = title;
    h.append(btn("戻る", () => window.pressed.push("戻る")), h1);
    if (right) h.append(right);
    return h;
  };
  const go = (name) => {
    window.screenName = name;
    // Instagram のように、少し遅れて次の画面を描く
    setTimeout(render, 150);
  };
  const next = (to) => (noNext ? null : btn(W.next, () => { window.pressed.push("次へ"); go(to); }));
  function render() {
    dlg.replaceChildren();
    if (window.screenName === "crop") {
      dlg.append(header(W.crop, next("edit")));
      // 動画を足すファイルの欄(カバーには使わない)
      const more = document.createElement("input");
      more.type = "file";
      more.accept = "image/jpeg,image/png,image/heic,image/heif,video/mp4,video/quicktime";
      more.style.display = "none";
      more.addEventListener("change", () => window.pressed.push("動画を足す欄"));
      dlg.append(more);
      if (!noCrop) {
        const sel = btn("", () => {
          window.pressed.push("切り取りを選択");
          const menu = document.createElement("div");
          menu.id = "menu";
          for (const r of [W.original, "1:1", "9:16", "16:9"]) {
            const item = btn(r, () => { window.pressed.push(r); window.ratio = r; });
            if (iconTitles) item.insertAdjacentHTML("beforeend", '<svg width="16" height="16"><title>' + ICONS[r] + '</title><path d="M0 0h16v16H0z"></path></svg>');
            menu.append(item);
          }
          dlg.append(menu);
        });
        sel.innerHTML = '<svg aria-label="' + W.select + '" width="16" height="16"><path d="M0 0h16v16H0z"></path></svg>';
        dlg.append(sel);
      }
    } else if (window.screenName === "edit") {
      dlg.append(header(W.edit, next("caption")));
      const label = document.createElement("div");
      label.textContent = W.cover;
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/jpeg,image/png";
      input.style.display = "none";
      input.addEventListener("click", () => window.pressed.push("ファイルを選ぶ画面"));
      input.addEventListener("change", () => { const f = input.files[0]; window.cover.push(f ? f.name + ":" + f.type : null); });
      dlg.append(label, btn("パソコンから選択", () => window.pressed.push("パソコンから選択")), input);
    } else if (window.screenName === "caption") {
      dlg.append(header(W.create, btn(W.share, () => window.pressed.push("シェア"))));
      const cap = document.createElement("div");
      cap.contentEditable = "true";
      cap.setAttribute("role", "textbox");
      cap.setAttribute("aria-label", W.caption);
      cap.id = "cap";
      cap.innerHTML = "<p><br></p>";
      cap.addEventListener("paste", (e) => {
        e.preventDefault();
        if (!cap.textContent) cap.innerHTML = "";
        for (const line of e.clipboardData.getData("text/plain").split("\\n")) { const p = document.createElement("p"); p.textContent = line; cap.append(p); }
      });
      dlg.append(cap);
    } else {
      const h1 = document.createElement("h1");
      h1.textContent = "新規投稿を作成";
      dlg.append(h1, btn("コンピューターから選択", () => window.pressed.push("コンピューターから選択")));
    }
  }
  render();
}
</script>
</body></html>`;
};

// 1×1 の PNG
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";
const cover: SnsImageFile = { name: "cover.png", mimeType: "image/png", base64: PNG_BASE64 };

type State = { state: string; sum: string; det: string; actions: string[]; pressed: string[]; ratio: string | null; cover: string[]; caption: string; comment: string; screen: string };

describe("Instagram の「作成」の画面を、知らせの「次へ」で進める(DOM。v0.2.1 から)", () => {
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

  /** 知らせと模擬の画面の今のようす */
  async function read(): Promise<State> {
    return page.evaluate(() => {
      const host = document.getElementById("last-one-click-sns-banner");
      const root = host?.shadowRoot;
      const w = window as unknown as { pressed: string[]; ratio: string | null; cover: string[]; screenName: string };
      return {
        state: host?.dataset.state ?? "",
        sum: root?.getElementById("sum")?.textContent ?? "",
        det: root?.getElementById("det")?.textContent ?? "",
        actions: Array.from(root?.querySelectorAll("button.act") ?? []).map((b) => b.textContent ?? ""),
        pressed: [...w.pressed],
        ratio: w.ratio,
        cover: [...w.cover],
        caption: document.getElementById("cap")?.textContent ?? "",
        comment: document.getElementById("comment")?.textContent ?? "",
        screen: w.screenName,
      };
    });
  }

  /** 入れ始める(ポップアップから service worker が呼ぶのと同じ関数) */
  async function start(html: string, texts: Partial<Record<SnsFrontMatterKey, string>>, files: Record<string, SnsImageFile> = {}) {
    await page.setContent(html);
    await page.addScriptTag({ content: script });
    const input = { serviceId: "instagram", texts, files, title: "Last One Click for Instagram", accent: INSTAGRAM_SERVICE.color };
    const r = await page.evaluate((i) => (window as unknown as { __lastOneClickSnsSteps: (i: unknown) => Promise<string> }).__lastOneClickSnsSteps(i), input);
    assert.equal(r, "done");
    return read();
  }

  /** 知らせのボタン(「次へ」「続ける」)を押し、次の結果(途中でない知らせ)が出るまで待つ */
  async function pressBanner(label: string): Promise<State> {
    await page.evaluate((label) => {
      const root = document.getElementById("last-one-click-sns-banner")!.shadowRoot!;
      const b = Array.from(root.querySelectorAll<HTMLButtonElement>("button.act")).find((x) => x.textContent === label);
      if (!b) throw new Error(`知らせに「${label}」がありません`);
      b.click();
    }, label);
    // 押したあと、いったん途中(working)か別の結果になり、次の段の結果が出るまで待つ
    await page.waitForFunction(() => {
      const host = document.getElementById("last-one-click-sns-banner");
      const acts = host?.shadowRoot?.querySelectorAll("button.act") ?? [];
      return host?.dataset.state !== "working" && Array.from(acts).every((b) => !(b as HTMLButtonElement).disabled);
    }, undefined, { timeout: 15000 });
    return read();
  }

  const md = { instagram: "キャプション\n#タグ", instagram_ratio: "9:16", instagram_cover: "./cover.png" };

  it("「切り取る」で比率を選び、知らせの「次へ」で「編集」のカバー、もう一度でキャプションを入れる。「シェア」は押さない", async () => {
    const crop = await start(instagram(), md, { "./cover.png": cover });
    assert.equal(crop.state, "ok");
    assert.match(crop.sum, /「切り取る」の画面の「比率」に入れました/);
    assert.deepEqual(crop.actions, ["次へ"]);
    assert.equal(crop.ratio, "9:16");
    // 知らせの「次へ」を押すまでは、画面の「次へ」は押さない
    assert.deepEqual(crop.pressed, ["切り取りを選択", "9:16"]);
    assert.equal(crop.screen, "crop");

    const edit = await pressBanner("次へ");
    assert.equal(edit.screen, "edit");
    assert.equal(edit.state, "ok");
    assert.match(edit.sum, /「編集」の画面の「カバー」に入れました/);
    assert.deepEqual(edit.cover, ["cover.png:image/png"]);
    assert.deepEqual(edit.actions, ["次へ"]);

    const caption = await pressBanner("次へ");
    assert.equal(caption.screen, "caption");
    assert.equal(caption.state, "ok");
    assert.match(caption.sum, /確かめてから「シェア」を押してください/);
    assert.deepEqual(caption.actions, []);
    assert.equal(caption.caption, "キャプション#タグ");
    assert.equal(caption.comment, "");
    // 押したのは、比率を選ぶボタン・比率・画面の「次へ」2 回だけ。ファイルを選ぶ画面・動画を足す欄・「シェア」は押さない
    assert.deepEqual(caption.pressed, ["切り取りを選択", "9:16", "次へ", "次へ"]);
  });

  it("比率の項目の文字のあとにアイコンの文字(svg の title)が続いても、比率を選べる", async () => {
    const crop = await start(instagram({ iconTitles: true }), md, { "./cover.png": cover });
    assert.equal(crop.state, "ok");
    assert.equal(crop.ratio, "9:16");
    assert.deepEqual(crop.pressed, ["切り取りを選択", "9:16"]);
  });

  it("英語の画面(Crop・Select crop・Next・Original)でも進められる", async () => {
    const crop = await start(instagram({ lang: "en" }), { ...md, instagram_ratio: "original" }, { "./cover.png": cover });
    assert.equal(crop.ratio, "Original");
    assert.equal(crop.state, "ok");
    const edit = await pressBanner("次へ");
    assert.equal(edit.screen, "edit");
    assert.deepEqual(edit.cover, ["cover.png:image/png"]);
    const caption = await pressBanner("次へ");
    assert.equal(caption.caption, "キャプション#タグ");
    assert.ok(!caption.pressed.includes("シェア"));
  });

  it("md に instagram_ratio・instagram_cover が無ければ、その段は何も押さず・入れずに「次へ」だけ出す", async () => {
    const crop = await start(instagram(), { instagram: "文" });
    assert.match(crop.sum, /「切り取る」の画面です。md に入れるものが無いので、そのままにしました/);
    assert.match(crop.det, /「比率」は md\(instagram_ratio:\)に無いので、そのままにしました/);
    assert.deepEqual(crop.actions, ["次へ"]);
    assert.deepEqual(crop.pressed, []);
    const edit = await pressBanner("次へ");
    assert.match(edit.det, /「カバー」は md\(instagram_cover:\)に無い/);
    assert.deepEqual(edit.cover, []);
    const caption = await pressBanner("次へ");
    assert.equal(caption.caption, "文");
    assert.deepEqual(caption.pressed, ["次へ", "次へ"]);
  });

  it("今開いている段から始める(キャプションの画面なら、すぐキャプションを入れる。「次へ」は出さない)", async () => {
    const r = await start(instagram({ start: "caption" }), md, { "./cover.png": cover });
    assert.equal(r.caption, "キャプション#タグ");
    assert.deepEqual(r.actions, []);
    assert.deepEqual(r.pressed, []);
    assert.equal(r.ratio, null);
  });

  it("比率を選ぶボタンが見つからなければ、✗ を詳細に出して止まらず「次へ」を出す", async () => {
    const r = await start(instagram({ noCropButton: true }), md, { "./cover.png": cover });
    assert.equal(r.state, "warn");
    assert.match(r.det, /✗ 「比率」の欄が見つかりませんでした/);
    assert.deepEqual(r.actions, ["次へ"]);
    const edit = await pressBanner("次へ");
    assert.equal(edit.screen, "edit");
  });

  it("カバーの画像を受け取っていなければ ✗ で知らせ、「次へ」で続けられる", async () => {
    await start(instagram(), md);
    const edit = await pressBanner("次へ");
    assert.equal(edit.state, "warn");
    assert.match(edit.det, /✗ 「カバー」の画像が見つかりませんでした/);
    assert.deepEqual(edit.actions, ["次へ"]);
  });

  it("md の比率が分からない値なら押さずに ✗ で知らせる", async () => {
    const r = await start(instagram(), { ...md, instagram_ratio: "4:3" });
    assert.match(r.det, /✗ 「比率」の値が分かりませんでした\(元の比率・1:1・9:16・16:9 のどれかで書いてください\)/);
    assert.deepEqual(r.pressed, []);
  });

  it("画面の「次へ」が見つからなければ押さず、自分で押してから「続ける」を押すよう知らせる", async () => {
    await start(instagram({ noNext: true }), md, { "./cover.png": cover });
    const r = await pressBanner("次へ");
    assert.match(r.sum, /画面の「次へ」が見つかりませんでした/);
    assert.match(r.det, /✗ 画面の「次へ」\(次へ・Next\)が見つかりませんでした/);
    assert.deepEqual(r.actions, ["続ける"]);
    assert.equal(r.screen, "crop");
    // 人が画面で進めたことにして「続ける」を押すと、その段の項目を入れる
    await page.evaluate(() => {
      (window as unknown as { screenName: string }).screenName = "edit";
      document.getElementById("dlg")!.replaceChildren();
    });
    await page.evaluate(() => {
      // 模擬の画面の描き直し(render)はページの中の関数なので、「編集」の段を直接作る
      const dlg = document.getElementById("dlg")!;
      const h1 = document.createElement("h1");
      h1.textContent = "編集";
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/jpeg,image/png";
      input.style.display = "none";
      input.addEventListener("change", () => (window as unknown as { cover: string[] }).cover.push(input.files![0]!.name));
      dlg.append(h1, input);
    });
    const edit = await pressBanner("続ける");
    assert.match(edit.sum, /「編集」の画面の「カバー」に入れました/);
    assert.deepEqual(edit.cover, ["cover.png"]);
  });

  it("人が画面の「次へ」で先に進めていたら、知らせの「次へ」は画面の「次へ」を押さず、今の段(カバー)を入れる", async () => {
    await start(instagram(), md, { "./cover.png": cover });
    // 人が Instagram の画面の「次へ」を押して「編集」に進める
    await page.evaluate(() => {
      const b = Array.from(document.querySelectorAll<HTMLElement>("#dlg [role=button], #dlg button")).find((x) => x.textContent === "次へ")!;
      b.click();
    });
    await page.waitForFunction(() => document.querySelector("#dlg h1")?.textContent === "編集");
    const edit = await pressBanner("次へ");
    assert.equal(edit.screen, "edit");
    assert.match(edit.sum, /「編集」の画面の「カバー」に入れました/);
    assert.deepEqual(edit.cover, ["cover.png:image/png"]);
    // 画面の「次へ」は人の 1 回だけ(拡張は押していない)
    assert.deepEqual(edit.pressed, ["切り取りを選択", "9:16", "次へ"]);
    assert.deepEqual(edit.actions, ["次へ"]);
  });

  it("注入し直しても、入れている途中かどうかを共有し、入れ始め直すと前の知らせのボタンは効かなくなる", async () => {
    await start(instagram(), md, { "./cover.png": cover });
    const before = await page.evaluate(() => (window as unknown as { __lastOneClickSnsStepsState: { run: number } }).__lastOneClickSnsStepsState.run);
    // 入れている途中に、ポップアップからもう一度入れ始めた(sns-settings.js を注入し直した)
    await page.evaluate(() => ((window as unknown as { __lastOneClickSnsStepsState: { busy: boolean } }).__lastOneClickSnsStepsState.busy = true));
    await page.addScriptTag({ content: script });
    const input = { serviceId: "instagram", texts: { instagram: "別の文" }, files: {}, title: "t", accent: INSTAGRAM_SERVICE.color };
    const busy = await page.evaluate((i) => (window as unknown as { __lastOneClickSnsSteps: (i: unknown) => Promise<string> }).__lastOneClickSnsSteps(i), input);
    assert.equal(busy, "busy");
    await page.evaluate(() => ((window as unknown as { __lastOneClickSnsStepsState: { busy: boolean } }).__lastOneClickSnsStepsState.busy = false));
    // 途中でなければ入れ始め直せ、何回目かが増える
    const again = await page.evaluate((i) => (window as unknown as { __lastOneClickSnsSteps: (i: unknown) => Promise<string> }).__lastOneClickSnsSteps(i), input);
    assert.equal(again, "done");
    const after = await page.evaluate(() => (window as unknown as { __lastOneClickSnsStepsState: { run: number } }).__lastOneClickSnsStepsState.run);
    assert.equal(after, before + 1);
  });

  it("「作成」の段の画面でなければ(動画を選ぶ前)、何も押さずにエラーで知らせる", async () => {
    const r = await start(instagram({ start: "select" }), md, { "./cover.png": cover });
    assert.equal(r.state, "error");
    assert.match(r.sum, /Instagram の「作成」の画面が見つかりませんでした/);
    assert.match(r.det, /✗ 「切り取る」・「編集」・「キャプション」の画面のどれも見つかりませんでした/);
    assert.deepEqual(r.pressed, []);
  });
});
