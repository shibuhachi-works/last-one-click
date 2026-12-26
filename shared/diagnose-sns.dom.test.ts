// SNS の投稿画面の診断(extension/src/lib/diagnose-sns.ts。#450)を、似せたページで確かめる。拡張と同じく sns-diagnose.ts をビルドして入れる。
// 要素があれば ✓ と数、無ければ ✗ と近くの要素が出ること、投稿の文・アカウントの名前・動画の ID が出ないこと、読むだけ(クリック・入力が起きない)であること
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { buildSync } from "esbuild";
import { chromium, type Browser } from "playwright";
import { SNS_SERVICES } from "./sns-services.js";
import { YOUTUBE_ELEMENTS } from "./sns-youtube-steps.js";

const SCRIPT = buildSync({
  entryPoints: [new URL("../extension/src/sns-diagnose.ts", import.meta.url).pathname],
  bundle: true,
  format: "iife",
  target: "chrome120",
  write: false,
}).outputFiles[0]!.text;

/** レポートに出てはいけない文字(投稿の文・名前・動画の ID・チャンネルの ID)。ページのあちこちに入れる */
const SECRETS = ["ひみつ", "himitsu", "aBcDeFgHiJk", "UCabcDEFghi0123456789xyz"];

const YT_DETAILS = `
  <ytcp-navigation-drawer><div id="entity-name">ひみつのチャンネル</div></ytcp-navigation-drawer>
  <ytcp-uploads-dialog><tp-yt-paper-dialog id="dialog">
    <ytcp-stepper><button id="step-badge-0" aria-selected="true">詳細</button><button id="step-badge-1">動画の要素</button></ytcp-stepper>
    <ytcp-uploads-details><ytcp-video-metadata-editor>
      <ytcp-social-suggestions-textbox id="title-textarea" aria-label="ひみつの題名"><div id="textbox" contenteditable="true">ひみつの題名</div></ytcp-social-suggestions-textbox>
      <ytcp-social-suggestions-textbox id="description-textarea"><div id="textbox" contenteditable="true">ひみつの説明</div></ytcp-social-suggestions-textbox>
      <div id="toggle-button">すべて表示</div>
      <a id="link-aBcDeFgHiJk" href="https://youtu.be/aBcDeFgHiJk">https://youtu.be/aBcDeFgHiJk</a>
      <div id="tags-container"><input id="text-input" value="ひみつのタグ"></div>
      <tp-yt-paper-radio-button name="VIDEO_MADE_FOR_KIDS_MFK">はい</tp-yt-paper-radio-button>
    </ytcp-video-metadata-editor></ytcp-uploads-details>
    <ytcp-button id="next-button"><button>次へ</button></ytcp-button>
  </tp-yt-paper-dialog></ytcp-uploads-dialog>`;
const YT_LANGUAGE = `
  <ytgn-video-translations-section id="section"><h2 id="default-language-title">動画の言語: 日本語</h2>
    <ytcp-button id="add-translations-button"><button>言語を追加</button></ytcp-button>
    <table><tbody><ytgn-video-translation-row><td><button>英語</button></td></ytgn-video-translation-row></tbody></table>
  </ytgn-video-translations-section>
  <ytgn-language-dialog><div style="display:none"><textarea>ひみつの訳</textarea></div></ytgn-language-dialog>`;
const YT_SUBTITLES = `${YT_LANGUAGE}
  <ytve-captions-editor-modal><tp-yt-paper-dialog><div class="video-editor-captions-modal-header"><div>英語</div></div>
    <button id="choose-upload-file">ファイルをアップロード</button><textarea>ひみつの字幕</textarea></tp-yt-paper-dialog></ytve-captions-editor-modal>`;
const YT_URL = "https://studio.youtube.com/video/aBcDeFgHiJk/translations?c=UCabcDEFghi0123456789xyz";
const YT_UPLOAD_URL = "https://studio.youtube.com/channel/UCabcDEFghi0123456789xyz/videos/upload?d=ud&udvid=aBcDeFgHiJk";

const X = `<nav><button data-testid="SideNav_AccountSwitcher_Button"><div data-testid="UserAvatar-Container-himitsu_user"><img src="https://example.com/i.png" alt="ひみつ"></div>ひみつの名前</button></nav>
  <main><div data-testid="UserAvatar-Container-himitsu_friend"></div><div data-testid="tweetTextarea_0" contenteditable="true" role="textbox">ひみつの投稿</div>
  <button data-testid="createPollButton" aria-label="投票を追加"></button><button data-testid="tweetButton">ポストする</button></main>`;
const THREADS = `<div role="dialog" id="himitsu_user-dialog"><img src="https://example.com/i.png" alt="himitsu_userのプロフィール写真"><div contenteditable="true" role="textbox">ひみつの投稿</div><div role="button">投稿</div></div>`;
const BLUESKY = `<div role="navigation"><button aria-label="アカウントを切り替える"><img src="https://example.com/i.png"></button><a href="/profile/himitsu_user" aria-label="プロフィール"></a></div>
  <div role="dialog"><div data-testid="composePostView"><button data-testid="composerPublishBtn" aria-label="投稿を公開">投稿</button><div class="ProseMirror" contenteditable="true">ひみつの投稿</div></div></div>`;
const INSTAGRAM = `<div role="dialog"><h1>新規リール動画</h1><img src="https://example.com/i.png" alt="himitsu_userのプロフィール写真">
  <div aria-label="キャプションを追加…" contenteditable="true" role="textbox">ひみつの投稿</div><div role="button">シェア</div></div>`;
const TIKTOK = `<div class="username-container"><span class="username">himitsu_user</span></div>
  <div data-e2e="caption_container"><div contenteditable="true">ひみつの投稿</div></div><div data-e2e="user_perm_container"><input type="checkbox"></div><button data-e2e="post_video_button">投稿</button>`;

describe("SNS の投稿画面の診断 (DOM)", () => {
  let browser: Browser;
  before(async () => {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  });
  after(async () => {
    await browser?.close();
  });

  /** 似せたページでレポートを作り、読むだけであることと、出してはいけない文字が無いことを、いつも確かめる */
  async function report(id: string, url: string, body: string, remove: string[] = [], lang = "ja-JP"): Promise<string> {
    const page = await browser.newPage();
    try {
      await page.route(/^https?:\/\//, (r) =>
        r.request().resourceType() === "document"
          ? r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="${lang}"><head><title>ひみつの題名</title></head><body>${body}</body></html>` })
          : r.fulfill({ status: 204 }),
      );
      await page.goto(url);
      await page.addScriptTag({ content: SCRIPT });
      const r = await page.evaluate(
        ({ id, remove }) => {
          for (const s of remove) document.querySelectorAll(s).forEach((el) => el.remove());
          const events: string[] = [];
          for (const type of ["click", "input", "change", "focusin", "keydown", "pointerdown", "submit"]) document.addEventListener(type, () => events.push(type), true);
          // 要素の click() など、イベントの聞き手に届く前に止められる操作も数える
          const click = HTMLElement.prototype.click;
          HTMLElement.prototype.click = function () {
            events.push("click()");
            click.call(this);
          };
          const html = document.documentElement.outerHTML;
          const report = (globalThis as unknown as { __lastOneClickSnsDiagnose: (id: string, v: string) => string }).__lastOneClickSnsDiagnose(id, "9.8.7");
          return { report, events, changed: document.documentElement.outerHTML !== html };
        },
        { id, remove },
      );
      assert.deepEqual(r.events, [], "読むだけ(クリック・入力が起きない)");
      assert.equal(r.changed, false, "ページを書き換えない");
      for (const s of SECRETS) assert.ok(!r.report.toLowerCase().includes(s.toLowerCase()), `「${s}」がレポートに出ています\n${r.report}`);
      return r.report;
    } finally {
      await page.close();
    }
  }

  /** 項目 1 つ分(「- ✓ 名前」と、その下の行) */
  const item = (text: string, name: string) => {
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.startsWith("- ") && l.slice(4) === name);
    assert.notEqual(at, -1, `「${name}」の項目がありません\n${text}`);
    let end = at + 1;
    while (lines[end]?.startsWith("  - ")) end++;
    return lines.slice(at, end).join("\n");
  };

  it("YouTube のアップロード: 画面の種類・表示言語・版と、セレクタごとの ✓ と数が出る。URL の動画とチャンネルの ID は伏せる", async () => {
    const r = await report("youtube", YT_UPLOAD_URL, YT_DETAILS);
    assert.match(r, /^# Last One Click 診断レポート\(SNS の投稿画面\)/);
    assert.match(r, /\nサービス: YouTube\n画面の種類: アップロード\(詳細\)\n画面の表示言語: ja-JP\n拡張の版: 9\.8\.7\nurl: https:\/\/studio\.youtube\.com\/channel\/\*\*\*\/videos\/upload\n/);
    const title = item(r, "youtube_title(タイトル)");
    assert.match(title, /^- ✓ /);
    assert.ok(title.includes("  - ✓ 1 件(見えているもの 1 件) `#title-textarea #textbox`"), title);
    assert.ok(!title.includes("近くの要素"), "見つかった項目には、近くの要素を出さない");
    assert.match(item(r, "次へ"), /^- ✓/);
    // 今の画面ではないものは、✗ でも近くの要素を出さない
    assert.match(r, /## 字幕の画面\(今の画面ではない\)/);
    assert.ok(!item(r, "字幕ファイルの欄").includes("近くの要素"));
  });

  it("YouTube: 欄が消えると ✗ と、近くの要素のタグ名・id が出る", async () => {
    const r = await report("youtube", YT_UPLOAD_URL, YT_DETAILS, ["#title-textarea #textbox"]);
    const title = item(r, "youtube_title(タイトル)");
    assert.match(title, /^- ✗ /);
    assert.ok(title.includes("  - ✗ 0 件 `#title-textarea #textbox`"), title);
    assert.match(title, /近くの要素: ytcp-social-suggestions-textbox#title-textarea/);
    // id が変わっただけなら、書いてある言葉の似た要素を手がかりに出す
    const renamed = await report("youtube", YT_UPLOAD_URL, YT_DETAILS.replace('id="toggle-button"', 'id="toggle-button-new"'));
    assert.match(item(renamed, "設定を開くボタン(すべて表示)"), /^- ✗ [\s\S]*近くの要素: .*div#toggle-button-new/);
  });

  it("YouTube の「言語」・字幕の画面を見分ける。隠れたまま残ったダイアログは数えない。分からなければ「不明」", async () => {
    const language = await report("youtube", YT_URL, YT_LANGUAGE);
    assert.match(language, /画面の種類: 言語\n/);
    assert.match(language, /url: https:\/\/studio\.youtube\.com\/video\/\*\*\*\/translations\n/);
    assert.match(language, /## 「言語」の画面\n/);
    assert.match(item(language, "言語を追加"), /^- ✓/);
    const subtitles = await report("youtube", YT_URL, YT_SUBTITLES);
    assert.match(subtitles, /画面の種類: 字幕\n/);
    assert.match(item(subtitles, "ファイルをアップロード"), /^- ✓/);
    const closed = await report("youtube", YT_URL, YT_SUBTITLES.replace("<ytve-captions-editor-modal>", '<ytve-captions-editor-modal style="display:none">'));
    assert.match(closed, /画面の種類: 言語\n/);
    const other = await report("youtube", "https://studio.youtube.com/channel/UCabcDEFghi0123456789xyz", "<p>ひみつ</p>", [], "en");
    assert.match(other, /画面の種類: 不明\n画面の表示言語: en\n/);
    assert.ok(!other.includes("(今の画面ではない)"), "分からないときは、どの画面の項目にも手がかりを出す");
  });

  it("X・Threads・Bluesky・Instagram・TikTok: 欄があれば ✓、消すと ✗ になる。名前はどこにも出ない", async () => {
    const cases: [string, string, string, string, string, string][] = [
      ["x", "https://x.com/himitsu_user/status/1234567890", X, "x(キャプション)", "投稿の画面", '[contenteditable="true"]'],
      ["threads", "https://www.threads.com/@himitsu_user", THREADS, "threads(キャプション)", "投稿の画面", '[contenteditable="true"]'],
      ["bluesky", "https://bsky.app/profile/himitsu_user", BLUESKY, "bluesky(投稿の文)", "投稿の画面", '[contenteditable="true"]'],
      ["instagram", "https://www.instagram.com/himitsu_user/", INSTAGRAM, "instagram(キャプション)", "投稿の画面(キャプション)", '[contenteditable="true"]'],
      ["tiktok", "https://www.tiktok.com/tiktokstudio/upload?from=himitsu_user", TIKTOK, "tiktok(キャプション)", "投稿の画面", '[contenteditable="true"]'],
    ];
    for (const [id, url, body, name, screen, field] of cases) {
      const ok = await report(id, url, body);
      assert.ok(ok.includes(`\n画面の種類: ${screen}\n`), ok);
      assert.match(item(ok, name), /^- ✓/);
      const ng = await report(id, url, body, [field]);
      assert.ok(ng.includes("\n画面の種類: 不明\n"), ng);
      assert.match(item(ng, name), /^- ✗ [\s\S]*近くの要素: /);
    }
  });

  it("名前の入る test-id は、名前の手前までを出す。名前や ID らしい id は伏せる", async () => {
    // 欄も前置きの似た言葉も無くし、名前の入った要素だけを手がかりにする
    const body = `<main><div role="dialog"><i id="aBcDeFgHiJk"></i><i data-testid="UserAvatar-Container-himitsu_friend"></i><i id="ひみつの id"></i></div></main>`;
    const r = await report("threads", "https://www.threads.com/", body);
    assert.match(item(r, "threads(キャプション)"), /近くの要素: div \/ i#\*\*\* \/ i\[data-testid="UserAvatar\*\*\*"\]/);
    const x = await report("x", "https://x.com/home", `<div data-testid="createPollButtons"><b data-testid="UserAvatar-Container-himitsu_friend"></b></div>`);
    assert.match(item(x, "x_poll(投票: 開くボタン)"), /近くの要素: div\[data-testid="createPollButtons"\]/);
  });

  it("コードにあるセレクタを、すべて調べる(書き写していないので、足せばレポートにも出る)", async () => {
    const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
    for (const s of SNS_SERVICES) {
      const r = await report(s.id, `https://${s.hosts[0]}/`, "<p></p>");
      const want = [...s.fields.flatMap((f) => f.selectors), ...(s.expand?.selectors ?? [])];
      for (const x of s.settings ?? []) {
        for (const k of ["selectors", "trigger", "dialog", "scope", "inputs", "addChoice", "choices", "reveal"]) want.push(...strings((x as Record<string, unknown>)[k]));
      }
      if (s.id === "youtube") {
        const { relatedLabel: _r, subtitlesLabel: _s, languageConfirm: _c, addText: _a, ...selectors } = YOUTUBE_ELEMENTS;
        want.push(...strings(selectors));
      }
      for (const sel of want) assert.ok(r.includes(`\`${sel}\``), `${s.name}: ${sel}`);
    }
  });
});
