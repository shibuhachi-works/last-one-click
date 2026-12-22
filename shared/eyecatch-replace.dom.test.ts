// 書き換えで、すでに見出し画像がある記事の見出し画像を差し替える(extension/src/lib/content/eyecatch.ts)。
// 似せた画面は、2026-12-02 にメンテナーが保存した note の書き換えの画面の作り(data-dragging の枠の中の figure の img[alt="eyecatch"]、
// その横に「削除」のボタンだけ)に合わせた。枠に画像を落とし、出たトリミングの「保存」だけを押すこと、「削除」は押さないことを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

/** setThumbnail を、拡張のビルドと同じく esbuild でまとめて、ページの globalThis に置く */
function script(): string {
  const out = buildSync({
    stdin: {
      contents: `import { setThumbnail } from "./extension/src/lib/content/eyecatch"; globalThis.__setThumbnail = setThumbnail;`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    target: "chrome120",
    write: false,
  });
  return out.outputFiles[0]!.text;
}

const S = JSON.parse(readFileSync(new URL("../selectors/note.json", import.meta.url), "utf8"));
const PNG = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAHUlEQVR4nGPc+Z+BJMBEmvJRDaMaRjWMahgKGgBqTgGr6DbfCwAAAABJRU5ErkJggg==";

// acceptDrop: 枠が画像を受け取るか(受け取ると、トリミングの dialog に画像と「保存」を出す。「保存」で見出し画像を差し替える)
const page = (acceptDrop: boolean) => `<!doctype html><html><body>
<header><button type="button" onclick="window.pressed.push('下書き保存')">一時保存</button><button type="button" onclick="window.pressed.push('公開に進む')">公開に進む</button></header>
<main>
  <div data-dragging="false" id="zone"><figure><img id="old" alt="eyecatch" src="data:image/png;base64,${PNG}" width="80" height="40"></figure>
    <div><button type="button" aria-label="削除" onclick="window.pressed.push('削除')">×</button></div></div>
  <textarea placeholder="記事タイトル"></textarea>
  <div class="ProseMirror" contenteditable="true"><p>本文</p></div>
</main>
<script>
{
  window.pressed = [];
  window.dropped = [];
  const zone = document.getElementById("zone");
  zone.addEventListener("dragover", (e) => e.preventDefault());
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files[0];
    window.dropped.push(f ? f.name : "(なし)");
    if (!${acceptDrop} || !f) return;
    const d = document.createElement("div");
    d.setAttribute("role", "dialog");
    const img = document.createElement("img");
    img.src = URL.createObjectURL(f);
    const save = document.createElement("button");
    save.type = "button";
    save.textContent = "保存";
    save.addEventListener("click", () => {
      window.pressed.push("トリミングの保存");
      d.remove();
      const old = document.getElementById("old");
      const n = document.createElement("img");
      n.alt = "eyecatch";
      n.src = img.src;
      old.replaceWith(n);
    });
    d.append(img, save);
    document.body.append(d);
  });
}
</script>
</body></html>`;

// 新しく開いた下書き(見出し画像なし)。2026-12-22 に保存した画面と同じく、タイトルの上に、文字も aria-label も無いアイコンのボタンだけがある。
// 押すとメニューの「画像をアップロード」が出て、押すと画像の input が現れ、画像を入れるとトリミングの dialog に「保存」が出る
const NEW_DRAFT = `<!doctype html><html><body>
<header><button type="button" onclick="window.pressed.push('下書き保存')">下書き保存</button><button type="button" onclick="window.pressed.push('公開に進む')">公開に進む</button></header>
<main>
  <div><button type="button" data-id="ButtonIcon" id="eye" style="width:40px;height:40px"><svg width="20" height="20"></svg></button></div>
  <textarea placeholder="記事タイトル" style="display:block;width:600px"></textarea>
  <div class="ProseMirror" contenteditable="true"><p>本文</p></div>
</main>
<script>
{
  window.pressed = [];
  window.dropped = [];
  document.getElementById("eye").addEventListener("click", () => {
    if (document.getElementById("menu")) return;
    window.pressed.push("見出し画像のボタン");
    const m = document.createElement("div");
    m.id = "menu";
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = "画像を" + "アップロード"; // script の文字がメニューと間違えられないよう分ける
    item.addEventListener("click", () => {
      window.pressed.push("画像を" + "アップロード");
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.id = "note-editor-eyecatch-input";
      input.style.display = "none";
      input.addEventListener("change", () => {
        const f = input.files[0];
        const d = document.createElement("div");
        d.setAttribute("role", "dialog");
        const img = document.createElement("img");
        img.src = URL.createObjectURL(f);
        const save = document.createElement("button");
        save.type = "button";
        save.textContent = "保存";
        save.addEventListener("click", () => {
          window.pressed.push("トリミングの保存");
          d.remove();
          const n = document.createElement("img");
          n.alt = "eyecatch";
          n.src = img.src;
          document.querySelector("main").prepend(n);
        });
        d.append(img, save);
        document.body.append(d);
      });
      m.append(input);
    });
    m.append(item);
    document.body.append(m);
  });
}
</script>
</body></html>`;

describe("書き換えで、すでにある見出し画像を差し替える(DOM)", () => {
  let browser: Browser;
  let p: Page;
  let src = "";

  before(async () => {
    src = script();
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    p = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  async function run(acceptDrop: boolean, html = page(acceptDrop)) {
    await p.setContent(html);
    await p.addScriptTag({ content: src });
    return p.evaluate(
      async ({ S, PNG }) => {
        const w = window as unknown as { __setThumbnail: (S: unknown, a: unknown, o: unknown) => Promise<string>; pressed: string[]; dropped: string[] };
        let result = "";
        try {
          result = await w.__setThumbnail(S, { thumbnail: { name: "new.png", mimeType: "image/png", base64: PNG } }, { guessButton: false });
        } catch (e) {
          result = `error: ${(e as Error).message}`;
        }
        return { result, pressed: w.pressed, dropped: w.dropped, eyecatch: document.querySelectorAll('img[alt="eyecatch"]').length };
      },
      { S, PNG },
    );
  }

  it("枠に画像を落とし、出たトリミングの「保存」だけを押す。「削除」「一時保存」「公開に進む」は押さない", async () => {
    const r = await run(true);
    assert.equal(r.result, "表示されました");
    assert.deepEqual(r.dropped, ["new.png"]);
    assert.deepEqual(r.pressed, ["トリミングの保存"]);
    assert.equal(r.eyecatch, 1);
  });

  it("枠が受け取らなければ、何も押さずに、元の画像のままと知らせる", async () => {
    const r = await run(false);
    assert.match(r.result, /^error: 見出し画像を差し替えられませんでした。元の画像のままです/);
    assert.deepEqual(r.pressed, []);
  });
  it("見出し画像がまだ無い記事(新しく開いた下書き)では、タイトルの上のアイコンのボタンから入れる。ほかは押さない", async () => {
    const r = await run(true, NEW_DRAFT);
    assert.equal(r.result, "表示されました");
    assert.deepEqual(r.pressed, ["見出し画像のボタン", "画像をアップロード", "トリミングの保存"]);
    assert.equal(r.eyecatch, 1);
  });
});
