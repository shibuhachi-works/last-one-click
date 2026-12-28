// 追加の対応先と同じサイトの、短い投稿の画面(DOM)。保存した画面(2026-12-28)の作りをまねた模擬ページで、
// 投稿の画面を開いてその欄にだけ入れること・返信の欄に入れないこと・投稿のボタンを押さないことを見る
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { snsRequests } from "./sns.js";
import { EXTRA_POST_SERVICE } from "./sns-extra-post.js";

const box = (id: string, placeholder: string) => `<div class="tweetInputArea"><div class="textarea_resize_wrap"><textarea class="tweetInput" id="${id}" placeholder="${placeholder}"></textarea></div>
  <button type="button" class="tweetBtn" onclick="window.posted = true" disabled> つぶやく </button></div>`;

// 一覧の中の欄(隠れている)・開くボタン・投稿の画面(閉じていれば隠れている)・返信の画面。どの欄も同じクラス
const html = (o: { open?: boolean; reply?: boolean; text?: string } = {}) => `<!doctype html><html lang="ja"><body>
  <button class="btn_mypage"><img class="user_proficon" src="https://example.com/me.webp"><span class="username">自分</span></button>
  <article><img class="user_proficon" src="https://example.com/other.webp"><a class="username">ほかの人</a></article>
  <div class="itembox" style="display:none"><article><div class="log_detail">${box("inline", "例：「予定です」")}</div></article></div>
  <button class="btn_tweetInput" style="width:40px;height:40px"><svg width="20" height="20"></svg></button>
  <div role="dialog" id="tweetInputModal" style="display:${o.open ? "block" : "none"}"><button class="btn_draftList">下書き一覧</button>${box("post", "例：「予定です」")}</div>
  <div role="dialog" id="replyTweetModal" style="display:${o.reply ? "block" : "none"}">${box("reply", "返信を書く")}</div>
  <script>{
    window.clicks = [];
    document.addEventListener("click", (e) => window.clicks.push(e.target.className), true);
    document.querySelector(".btn_tweetInput").onclick = () => setTimeout(() => (document.getElementById("tweetInputModal").style.display = "block"), 300);
    const post = document.getElementById("post");
    post.value = ${JSON.stringify(o.text ?? "")};
    post.addEventListener("input", () => (post.parentElement.nextElementSibling.disabled = !post.value));
    document.addEventListener("keydown", () => (window.keyed = true), true);
  }</script>
</body></html>`;

describe("追加の対応先と同じサイトの、短い投稿の画面に入れる(DOM)", () => {
  let browser: Browser;
  let page: Page;
  let script = "";

  before(async () => {
    script = buildSync({
      stdin: {
        contents: `import "./extension/src/sns-settings"; import { fillSnsFields, readSnsAccount } from "./shared/sns"; globalThis.__fill = fillSnsFields; globalThis.__account = readSnsAccount;`,
        resolveDir: new URL("..", import.meta.url).pathname,
        loader: "ts",
      },
      bundle: true,
      format: "iife",
      target: "chrome120",
      write: false,
    }).outputFiles[0]!.text;
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
    page = await browser.newPage();
  });
  after(async () => {
    await browser?.close();
  });

  const TEXT = "1 行目\n2 行目 #タグ";
  const run = async (source: string) => {
    await page.setContent(source);
    await page.addScriptTag({ content: script });
    return page.evaluate(
      async ({ spec, requests }) => {
        const g = globalThis as unknown as { __lastOneClickSnsOpenPost: (s: unknown) => Promise<boolean>; __fill: (r: unknown) => Promise<string[]>; clicks: string[]; posted?: boolean; keyed?: boolean };
        await g.__lastOneClickSnsOpenPost(spec);
        const results = await g.__fill(requests);
        const [inline, post, reply] = ["inline", "post", "reply"].map((id) => (document.getElementById(id) as HTMLTextAreaElement).value);
        return {
          results,
          clicks: g.clicks,
          post,
          others: `${inline}${reply}`,
          enabled: !document.querySelector<HTMLButtonElement>("#tweetInputModal .tweetBtn")!.disabled,
          posted: g.posted ?? false,
          keyed: g.keyed ?? false,
        };
      },
      { spec: EXTRA_POST_SERVICE.openPost, requests: snsRequests(EXTRA_POST_SERVICE, { extra_post: TEXT }).map((r) => r.request) },
    );
  };

  it("閉じていれば開くボタンだけを押し、投稿の画面の欄に入れる。投稿のボタンもキーも押さない", async () => {
    assert.deepEqual(await run(html()), { results: ["filled"], clicks: ["btn_tweetInput"], post: TEXT, others: "", enabled: true, posted: false, keyed: false });
  });

  it("もう開いていれば何も押さずに入れる。書きかけの文は消さない", async () => {
    assert.deepEqual(await run(html({ open: true })), { results: ["filled"], clicks: [], post: TEXT, others: "", enabled: true, posted: false, keyed: false });
    const r = await run(html({ open: true, text: "書きかけ" }));
    assert.deepEqual([r.results, r.clicks, r.post], [["notEmpty"], [], "書きかけ"]);
  });

  it("返信の画面だけが開いていれば、どこも押さず、返信の欄にも入れない", async () => {
    const r = await run(html({ reply: true }));
    assert.deepEqual([r.results, r.clicks, r.post, r.others], [["notFound"], [], "", ""]);
  });

  it("ログイン中のアカウントは、右上の自分のボタンからだけ読む", async () => {
    await page.setContent(html());
    await page.addScriptTag({ content: script });
    const a = await page.evaluate((spec) => (globalThis as unknown as { __account: (s: unknown) => unknown }).__account(spec), EXTRA_POST_SERVICE.account);
    assert.deepEqual(a, { name: "自分", iconUrl: "https://example.com/me.webp" });
  });
});
