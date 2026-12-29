// ショート動画の投稿(#258)の「<サービス> の下書きを作成」の中身(extension/src/lib/sns-run.ts)。
// service worker で動くものを、タブに入れる操作(exec)を差し替えて確かめる。何をどの順でタブに入れるかと、知らせる文を見る
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { attachFiles, runSnsFill as runSnsFillOrNull, snsPageBusyError, snsUiLanguageError, type SnsExec, type SnsInject, type SnsPlan } from "../extension/src/lib/sns-run.js";
import { fillSnsFields, onlyUserFixable, syncDraftText, type SnsImageFile } from "./sns.js";
import { YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS } from "./sns-youtube-subtitles.js";
import { readYoutubeTranslationLanguage } from "./sns-youtube-translations.js";
import { readYoutubeStepsBusy, readYoutubeUploadStep } from "./sns-youtube-steps.js";
import { readPageLang } from "./sns-ui-language.js";
import { readSnsPostState } from "./sns-open-url.js";

/** 段に分かれていないサービスは、いつも知らせる文を返す(null にならない) */
async function runSnsFill(plan: SnsPlan, exec: SnsExec) {
  const out = await runSnsFillOrNull(plan, exec);
  assert.ok(out, "知らせる文が返らなかった");
  return out;
}

type Call = { what: string; world: string; args: unknown[] };

/** 模擬のタブ。subtitleLanguage・dialogLanguage は開いている字幕の画面・「タイトルと説明」のダイアログの言語。lang はページの表示言語(html の lang) */
function fakeTab(
  opts: { lang?: string; busy?: boolean; subtitleLanguage?: unknown; dialogLanguage?: unknown; sync?: string; settings?: string; subtitle?: string; uploadStep?: string | null; subtitleList?: unknown; languageDialog?: unknown } = {},
) {
  const calls: Call[] = [];
  const exec = async (i: SnsInject): Promise<unknown> => {
    const args = i.args ?? [];
    const world = i.world ?? "ISOLATED";
    if (i.func === readYoutubeStepsBusy) return opts.busy ?? false;
    // 表示言語を読むのは毎回の最初なので、calls には残さない(ほかのテストの呼んだ順を変えないため)
    if (i.func === readPageLang) return opts.lang ?? "";
    if (i.func === readYoutubeTranslationLanguage) {
      const subtitle = args[0] === YOUTUBE_SUBTITLE_LANGUAGE_SELECTORS;
      calls.push({ what: subtitle ? "readSubtitle" : "readDialog", world, args });
      return (subtitle ? opts.subtitleLanguage : opts.dialogLanguage) ?? null;
    }
    if (i.func === readYoutubeUploadStep) {
      calls.push({ what: "readStep", world, args });
      return opts.uploadStep ?? null;
    }
    if (i.func === syncDraftText) {
      calls.push({ what: "sync", world, args });
      return (args[0] as unknown[]).map(() => opts.sync ?? "none");
    }
    if (i.func === fillSnsFields) {
      calls.push({ what: "fill", world, args });
      return (args[0] as unknown[]).map(() => "filled");
    }
    if (args.length === 1 && args[0] && typeof args[0] === "object" && "openPost" in (args[0] as object)) {
      calls.push({ what: "openPost", world, args });
      return true;
    }
    // 新しい「言語」の画面の、開いている言語のダイアログにタイトルと説明を入れる({ translations })
    if (args.length === 1 && args[0] && typeof args[0] === "object" && !Array.isArray(args[0]) && "translations" in (args[0] as object)) {
      calls.push({ what: "languageDialog", world, args });
      return opts.languageDialog ?? { open: false };
    }
    // 「字幕」の画面(言語の一覧)でまとめて入れる(字幕ファイルの指示の配列と、タイトルと説明)
    if (
      Array.isArray(args[0]) &&
      args.length === 2 &&
      (args[1] === null || (typeof args[1] === "object" && !Array.isArray(args[1]))) &&
      (args[0] as Array<{ language?: unknown }>).every((x) => typeof x?.language === "string")
    ) {
      calls.push({ what: "subtitleList", world, args });
      return opts.subtitleList ?? { page: false };
    }
    // 設定(配列と開くボタン)か、字幕ファイル(1 つの指示)
    if (Array.isArray(args[0])) {
      calls.push({ what: "settings", world, args });
      return (args[0] as unknown[]).map(() => opts.settings ?? "filled");
    }
    calls.push({ what: "subtitle", world, args });
    return opts.subtitle ?? "filled";
  };
  return { calls, exec };
}

const plan = (serviceId: string, rest: Partial<SnsPlan> = {}): SnsPlan => ({ tabId: 1, serviceId, texts: {}, files: {}, ...rest });
const srt: SnsImageFile = { name: "clip.ar.srt", mimeType: "application/x-subrip", base64: "MQ==" };

describe("投稿の画面を URL で開く(X・Bluesky)", () => {
  /** states: 投稿の画面が開いているかの答え(最後のものを続けて返す)。Error は、移っている途中で動かせないとき */
  async function run(serviceId: "x" | "bluesky", states: Array<string | Error>, { moved = true, texts }: { moved?: boolean; texts?: SnsPlan["texts"] } = {}) {
    const tab = fakeTab();
    const log: string[] = [];
    const left = [...states];
    const exec: SnsExec = async (i) => {
      if (i.func === readSnsPostState) {
        const v = left.length > 1 ? left.shift()! : left[0]!;
        log.push(`read:${i.args![1] ? "dialog" : "any"}`);
        if (v instanceof Error) throw v;
        return v;
      }
      if (i.func === fillSnsFields) log.push("fill");
      return tab.exec(i);
    };
    const out = await runSnsFillOrNull(plan(serviceId, { texts: texts ?? { x: "X の文", bluesky: "Bluesky の文" } }), exec, async (url) => (log.push(url), moved), async () => {});
    return { out, log };
  }

  it("開いていれば移らずに入れる", async () => {
    const { out, log } = await run("x", ["open"]);
    assert.deepEqual(log, ["read:any", "fill"]);
    assert.equal(out?.kind, "ok");
  });

  it("開いていなければ移り、ダイアログの欄が続けて 2 回見えてから入れる。md の文は URL に付けない", async () => {
    for (const [id, url] of [["x", "https://x.com/compose/post"], ["bluesky", "https://bsky.app/intent/compose"]] as const) {
      const { out, log } = await run(id, ["closed", new Error("Frame was removed"), "closed", "open", "closed", "open"]);
      assert.deepEqual(log, ["read:any", url, ...Array(6).fill("read:dialog"), "fill"], id);
      assert.equal(out?.kind, "ok");
    }
  });

  it("書きかけの文字があれば、移らず・何も入れずに知らせる(「不具合を報告」は出さない)", async () => {
    const { out, log } = await run("x", ["typed"]);
    assert.deepEqual(log, ["read:any"]);
    assert.equal(out?.kind, "error");
    assert.equal(out?.fixable, true);
    assert.match(out!.text, /書きかけの文字がある/);
  });

  it("別のオリジンと、md に入れるものが無いときは移らない。移れない・待っても欄が出ないときは、後ろの欄や返信の欄に入れずに止める", async () => {
    assert.deepEqual((await run("x", ["other"])).log, ["read:any", "fill"]);
    const stuck = await run("x", ["closed"], { moved: false });
    assert.deepEqual(stuck.log, ["read:any", "https://x.com/compose/post"]);
    assert.match(stuck.out!.text, /投稿の欄が出ませんでした/);
    assert.deepEqual((await run("x", ["closed"], { texts: { bluesky: "文" } })).log, []);
    const late = await run("bluesky", ["closed"]);
    assert.equal(late.log.filter((l) => l === "read:dialog").length, 30);
    assert.equal(late.log.includes("fill"), false);
    assert.equal(late.out?.kind, "error");
  });
});

describe("runSnsFill(SNS の投稿画面に入れる)", () => {
  it("Threads: 入れる前に投稿の画面を開く。文とアンケートはそのあとに入れる。開くボタンを持たない X では呼ばない", async () => {
    const tab = fakeTab();
    const out = await runSnsFill(plan("threads", { texts: { threads: "文", threads_poll: "[はい, いいえ]" } }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => [c.what, c.world]), [["openPost", "ISOLATED"], ["fill", "ISOLATED"], ["settings", "ISOLATED"]]);
    assert.equal(out.kind, "ok");
    const x = fakeTab();
    await runSnsFill(plan("x", { texts: { x: "文" } }), x.exec);
    assert.deepEqual(x.calls.map((c) => c.what), ["fill"]);
  });

  it("TikTok: キャプション(Draft.js)は先に欄の中身だけをそろえ、そろえば画面(DOM)には入れない", async () => {
    const tab = fakeTab({ sync: "synced" });
    const out = await runSnsFill(plan("tiktok", { texts: { tiktok: "md のキャプション #tag" } }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => [c.what, c.world]), [["sync", "MAIN"]]);
    assert.equal(out.kind, "ok");
    assert.match(out.text, /TikTok の「キャプション」に入れました/);
  });

  it("TikTok: そろえられなければ、画面にも入れずに知らせる。Draft.js の欄でなければ、あとから画面に入れる", async () => {
    const failed = fakeTab({ sync: "failed" });
    const out = await runSnsFill(plan("tiktok", { texts: { tiktok: "文" } }), failed.exec);
    assert.deepEqual(failed.calls.map((c) => c.what), ["sync"]);
    assert.equal(out.kind, "error");
    const none = fakeTab({ sync: "none" });
    assert.equal((await runSnsFill(plan("tiktok", { texts: { tiktok: "文" } }), none.exec)).kind, "ok");
    assert.deepEqual(none.calls.map((c) => c.what), ["sync", "fill"]);
  });

  it("YouTube: 「タイトルと説明」のダイアログが開いていれば、その言語のタイトルと説明だけを入れる(「詳細」の欄・設定には入れない)", async () => {
    const tab = fakeTab({ dialogLanguage: "アラビア語" });
    const translations = { 英語: { title: "English title" }, アラビア語: { title: "عنوان #Shorts", description: "وصف" } };
    const out = await runSnsFill(plan("youtube", { texts: { youtube_title: "日本語", youtube_ai: "いいえ" }, translations }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => c.what), ["readSubtitle", "readDialog", "fill"]);
    const fills = tab.calls[2]!.args[0] as Array<{ text: string; selectors: string[] }>;
    assert.deepEqual(fills.map((f) => f.text), ["عنوان #Shorts", "وصف"]);
    assert.ok(fills.every((f) => f.selectors.every((s) => s.includes("ytgn-metadata-editor"))));
    assert.equal(out.kind, "ok");
    assert.match(out.text, /YouTube の「アラビア語」の「タイトル」・「説明」に入れました。\s*中身を確かめてから、自分で「公開」を押してください/);
  });

  it("YouTube: ダイアログの言語が md に無い・2 つ出ている・md に訳が無いときは、どこにも入れずに知らせる", async () => {
    const translations = { 英語: { title: "English title" } };
    const korean = fakeTab({ dialogLanguage: "韓国語" });
    assert.match((await runSnsFill(plan("youtube", { translations }), korean.exec)).text, /youtube_translations に「韓国語」がありません\(書いてある言語: 英語\)/);
    const two = fakeTab({ dialogLanguage: { ambiguous: ["英語", "アラビア語"] } });
    assert.match((await runSnsFill(plan("youtube", { translations }), two.exec)).text, /ダイアログが 2 つ以上出ていて\(英語・アラビア語\)/);
    const noTr = fakeTab({ dialogLanguage: "アラビア語" });
    assert.match((await runSnsFill(plan("youtube", { texts: { youtube_title: "日本語" } }), noTr.exec)).text, /md にほかの言語のタイトルと説明がありません/);
    for (const t of [korean, two, noTr]) assert.ok(!t.calls.some((c) => c.what === "fill" || c.what === "settings"));
  });

  it("YouTube: ダイアログが開いておらず、md に訳しか無ければ、開き方を知らせる。「詳細」の文があれば「詳細」に入れる", async () => {
    const translations = { 英語: { title: "English title" } };
    const only = await runSnsFill(plan("youtube", { translations }), fakeTab().exec);
    assert.match(only.text, /「タイトルと説明」のダイアログが見つかりませんでした/);
    const tab = fakeTab();
    const out = await runSnsFill(plan("youtube", { texts: { youtube_title: "日本語 #shorts", youtube_ai: "いいえ" }, translations }), tab.exec);
    // YouTube のタイトルも Studio がファイル名を先に入れる欄(入れ替える)なので、先に中身をそろえようとする(Draft.js でなければ画面に入れる)
    // 新しい「言語」の画面の言語のダイアログ・言語の一覧でもないことを確かめてから、「詳細」に入れる
    assert.deepEqual(tab.calls.map((c) => c.what), ["readSubtitle", "readDialog", "languageDialog", "subtitleList", "sync", "fill", "settings"]);
    assert.equal(out.kind, "ok");
  });

  it("YouTube: 字幕の画面が開いていれば、その言語の字幕ファイルだけを入れる。ファイルが無ければ知らせる", async () => {
    const subtitles = { アラビア語: "./clip.ar.srt" };
    const tab = fakeTab({ subtitleLanguage: "アラビア語" });
    const out = await runSnsFill(plan("youtube", { texts: { youtube_title: "日本語" }, subtitles, files: { "./clip.ar.srt": srt } }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => c.what), ["readSubtitle", "subtitle"]);
    assert.deepEqual(tab.calls[1]!.args[0], { language: "アラビア語", path: "./clip.ar.srt", file: srt });
    assert.match(out.text, /「アラビア語」の字幕に、clip\.ar\.srt をアップロードさせました/);
    const missing = fakeTab({ subtitleLanguage: "アラビア語" });
    const m = await runSnsFill(plan("youtube", { subtitles }), missing.exec);
    assert.match(m.text, /字幕ファイル\(\.\/clip\.ar\.srt\)が見つかりませんでした/);
    assert.deepEqual(missing.calls.map((c) => c.what), ["readSubtitle"]);
  });

  it("YouTube: 「詳細」に入れたら、関連動画と字幕ファイル(見つけたファイルを付けて)を「次へ」のために渡す。ほかのサービスには付けない", async () => {
    const subtitles = { アラビア語: "./clip.ar.srt", 英語: "./clip.en.srt" };
    const out = await runSnsFill(
      plan("youtube", { texts: { youtube_title: "日本語", youtube_related: " 最後の1クリックは自分で " }, subtitles, files: { "./clip.ar.srt": srt } }),
      fakeTab().exec,
    );
    assert.deepEqual(out.youtubeSteps, {
      related: "最後の1クリックは自分で",
      subtitles: [
        { language: "アラビア語", path: "./clip.ar.srt", file: srt },
        { language: "英語", path: "./clip.en.srt" },
      ],
    });
    const none = await runSnsFill(plan("youtube", { texts: { youtube_title: "日本語" } }), fakeTab().exec);
    assert.deepEqual(none.youtubeSteps, { subtitles: [] });
    const x = await runSnsFill(plan("x", { texts: { x: "X の文" } }), fakeTab().exec);
    assert.equal(x.youtubeSteps, undefined);
  });

  it("YouTube: 「詳細」に入れるものが無く、関連動画・字幕だけなら、アップロードのダイアログのときだけ「次へ」を渡す", async () => {
    const onUpload = fakeTab({ uploadStep: "details" });
    const out = await runSnsFill(plan("youtube", { texts: { youtube_related: "最後の1クリックは自分で" } }), onUpload.exec);
    assert.equal(out.kind, "ok");
    assert.match(out.text, /「詳細」には、md に入れるものがありません/);
    assert.deepEqual(out.youtubeSteps, { related: "最後の1クリックは自分で", subtitles: [] });
    assert.deepEqual(onUpload.calls.map((c) => c.what), ["readSubtitle", "readDialog", "readStep"]);
    const elsewhere = await runSnsFill(plan("youtube", { texts: { youtube_related: "最後の1クリックは自分で" } }), fakeTab().exec);
    assert.equal(elsewhere.kind, "error");
    assert.match(elsewhere.text, /関連動画\(youtube_related\)は、YouTube Studio のアップロードのダイアログの「動画の要素」で入れます/);
    const subsOnly = await runSnsFill(plan("youtube", { subtitles: { アラビア語: "./clip.ar.srt" } }), fakeTab().exec);
    assert.match(subsOnly.text, /字幕の画面が見つかりませんでした/);

    // ページで「動画の要素」などに入れている途中なら、知らせを出す前に断る文を返す(知らせの「次へ」を消さないため、文はポップアップへ)
    const busy = fakeTab({ busy: true, uploadStep: "details" });
    assert.match((await snsPageBusyError("youtube", busy.exec)) ?? "", /YouTube の画面に入れている途中です/);
    assert.deepEqual(busy.calls, []);
    assert.equal(await snsPageBusyError("youtube", fakeTab().exec), null);
    assert.equal(await snsPageBusyError("x", busy.exec), null);

    // md に訳が併記されていても、訳のダイアログが開いていなければ、アップロードの段を確かめて「次へ」を渡す
    const translations = { 英語: { title: "English title" } };
    const withTr = fakeTab({ uploadStep: "elements" });
    const tr = await runSnsFill(plan("youtube", { texts: { youtube_related: "最後の1クリックは自分で" }, translations }), withTr.exec);
    assert.equal(tr.kind, "ok");
    assert.deepEqual(tr.youtubeSteps, { related: "最後の1クリックは自分で", subtitles: [] });
    const trElsewhere = await runSnsFill(plan("youtube", { texts: { youtube_related: "最後の1クリックは自分で" }, translations }), fakeTab().exec);
    assert.match(trElsewhere.text, /「タイトルと説明」のダイアログが見つかりませんでした/);
  });

  it("YouTube: 「言語」の画面なら、md の字幕をまとめて渡し、「詳細」の欄・設定には入れない", async () => {
    const en: SnsImageFile = { name: "clip.en.srt", mimeType: "application/x-subrip", base64: "MQ==" };
    const p = plan("youtube", {
      texts: { youtube_title: "題", youtube: "説明" },
      subtitles: { 英語: "./clip.en.srt", アラビア語: "./clip.ar.srt" },
      files: { "./clip.en.srt": en, "./clip.ar.srt": srt },
    });
    const tab = fakeTab({ subtitleList: { page: true, videoLanguage: "日本語", done: [], opened: { language: "英語", result: "filled" }, rest: [{ language: "アラビア語", subtitle: true }] } });
    const out = await runSnsFill(p, tab.exec);
    assert.equal(out.kind, "ok");
    assert.match(out.text, /「英語」の字幕の画面を開いて/);
    assert.match(out.text, /自分で「公開」/);
    assert.match(out.text, /次は「アラビア語」の字幕を入れます\(残り: 「アラビア語」の字幕\)。/);
    const list = tab.calls.find((c) => c.what === "subtitleList");
    assert.deepEqual(
      (list?.args[0] as Array<{ language: string; file?: SnsImageFile }>).map((r) => [r.language, r.file?.name]),
      [
        ["英語", "clip.en.srt"],
        ["アラビア語", "clip.ar.srt"],
      ],
    );
    assert.ok(!tab.calls.some((c) => c.what === "fill" || c.what === "settings"));

    // 動画の言語は「手動でアップロード」で入れ、「続行」は自分で押すよう知らせる
    const video = fakeTab({ subtitleList: { page: true, videoLanguage: "English", done: [], opened: { language: "英語", result: "filled", video: true }, rest: [{ language: "アラビア語", subtitle: true }] } });
    const v = await runSnsFill(p, video.exec);
    assert.equal(v.kind, "ok");
    assert.match(v.text, /動画の言語\(「英語」\)の「手動でアップロード」を開いて/);
    assert.match(v.text, /「続行」を自分で押し/);

    // 動画の言語は、もう一度押すと入れることを知らせる
    const ask = fakeTab({ subtitleList: { page: true, videoLanguage: "日本語", done: ["英語"], rest: [{ language: "日本語", subtitle: true, video: true }], askVideo: "日本語" } });
    const a = await runSnsFill(p, ask.exec);
    assert.equal(a.kind, "ok");
    assert.match(a.text, /動画の言語\(「日本語」\)です。アップロードのときに「動画の要素」で入れていれば要りません/);

    // ファイルの無い言語は知らせる
    const missing = fakeTab({ subtitleList: { page: true, done: ["英語"], rest: [], noFile: ["アラビア語"] } });
    const m = await runSnsFill(p, missing.exec);
    assert.equal(m.kind, "error");
    assert.match(m.text, /「アラビア語」は字幕ファイルが見つからず/);

    const done = fakeTab({ subtitleList: { page: true, done: ["英語", "アラビア語"], rest: [] } });
    const all = await runSnsFill(p, done.exec);
    assert.equal(all.kind, "ok");
    assert.match(all.text, /「英語」「アラビア語」\)は、どれも字幕を入れました/);

    const menu = fakeTab({ subtitleList: { page: true, done: [], stuck: { language: "クリンゴン語", at: "menu" }, rest: [{ language: "クリンゴン語", subtitle: true }] } });
    const ng = await runSnsFill(p, menu.exec);
    assert.equal(ng.kind, "error");
    assert.match(ng.text, /「クリンゴン語」を「言語を追加」の一覧で見つけられず/);

    const busy = fakeTab({ subtitleList: { page: true, done: [], busy: true, rest: [{ language: "英語", subtitle: true }] } });
    const b = await runSnsFill(p, busy.exec);
    assert.equal(b.kind, "error");
    assert.match(b.text, /ほかのダイアログか字幕の画面が開いています/);
  });

  it("YouTube: 新しい「言語」の画面で言語のダイアログが開いていれば、その言語のタイトルと説明を入れ、「更新」は自分で押すよう知らせる", async () => {
    const translations = { アラビア語: { title: "عنوان #Shorts", description: "وصف" }, 英語: { title: "English title" } };
    const filled = { open: true, language: "アラビア語", fields: [{ label: "タイトル", result: "filled" }, { label: "説明", result: "filled" }] };
    const tab = fakeTab({ languageDialog: filled });
    const out = await runSnsFill(plan("youtube", { texts: { youtube_title: "題" }, translations }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => c.what), ["readSubtitle", "readDialog", "languageDialog"]);
    assert.deepEqual(tab.calls[2]!.args, [{ translations }]);
    assert.equal(out.kind, "ok");
    assert.match(out.text, /YouTube の「アラビア語」の「タイトル」・「説明」に入れました。中身を確かめてから、自分で「更新」を押してください/);

    const missing = await runSnsFill(plan("youtube", { translations }), fakeTab({ languageDialog: { open: true, language: "韓国語", missing: true } }).exec);
    assert.equal(missing.kind, "error");
    assert.match(missing.text, /md に「韓国語」のタイトルと説明がありません\(書いてある言語: アラビア語・英語\)/);
    const noFields = await runSnsFill(plan("youtube", { translations }), fakeTab({ languageDialog: { open: true, language: "アラビア語", noFields: true } }).exec);
    assert.match(noFields.text, /「タイトル」「説明」の欄が見つかりませんでした/);
    const notEmpty = await runSnsFill(
      plan("youtube", { translations }),
      fakeTab({ languageDialog: { open: true, language: "アラビア語", fields: [{ label: "タイトル", result: "filled" }, { label: "説明", result: "notEmpty" }] } }).exec,
    );
    assert.equal(notEmpty.kind, "error");
    assert.match(notEmpty.text, /「タイトル」には入れましたが、「説明」はもう文字があるので、消さずにそのままにしました。中身を確かめてから、自分で「更新」/);
    const unread = await runSnsFill(plan("youtube", { translations }), fakeTab({ languageDialog: { open: true } }).exec);
    assert.match(unread.text, /言語のダイアログの言語が読めませんでした/);
  });

  it("YouTube: 開いている言語のダイアログにもう文字があれば、一覧の流れで閉じて次の言語へ進む。進めなければ、もう入っていると知らせる", async () => {
    const translations = { 英語: { title: "English title" }, アラビア語: { title: "عنوان" } };
    const already = { open: true, language: "英語", fields: [{ label: "タイトル", result: "notEmpty" }] };
    const tab = fakeTab({
      languageDialog: already,
      subtitleList: { page: true, done: [], rest: [], titled: ["英語"], translated: { language: "アラビア語", fields: [{ label: "タイトル", result: "filled" }] } },
    });
    const out = await runSnsFill(plan("youtube", { translations }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => c.what), ["readSubtitle", "readDialog", "languageDialog", "subtitleList"]);
    assert.equal(out.kind, "ok");
    assert.match(out.text, /「アラビア語」の言語のダイアログを開いて、「タイトル」に入れました/);

    const busy = await runSnsFill(plan("youtube", { translations }), fakeTab({ languageDialog: already, subtitleList: { page: true, done: [], rest: [{ language: "アラビア語", subtitle: true }], busy: true } }).exec);
    assert.equal(busy.kind, "ok");
    assert.match(busy.text, /YouTube の「英語」の「タイトル」には、もう文字が入っています\(消さずにそのままにしました\)。「更新」が押せるときは/);
  });

  it("YouTube: 「言語」の一覧なら、md のタイトルと説明も渡し、開いた言語のダイアログに入れたことを知らせる", async () => {
    const translations = { アラビア語: { title: "عنوان", description: "وصف" }, 英語: { title: "English title" } };
    const tab = fakeTab({
      subtitleList: {
        page: true,
        videoLanguage: "日本語",
        done: [],
        rest: [{ language: "英語", titles: true }],
        translated: { language: "アラビア語", fields: [{ label: "タイトル", result: "filled" }, { label: "説明", result: "filled" }] },
      },
    });
    const out = await runSnsFill(plan("youtube", { translations }), tab.exec);
    const list = tab.calls.find((c) => c.what === "subtitleList");
    assert.deepEqual(list?.args, [[], translations]);
    assert.equal(out.kind, "ok");
    // 人が「更新」を押したら、ページで続けて次を入れる(もう一度押さなくてよい)。ページに渡すものも付ける
    assert.match(out.text, /「アラビア語」の言語のダイアログを開いて、「タイトル」・「説明」に入れました。中身を確かめてから、自分で「更新」を押してください。「更新」を押すと、続けて入れます。次は「英語」のタイトルと説明を入れます\(残り: 「英語」のタイトルと説明\)。/);
    assert.deepEqual(out.youtubeList, { requests: [], translations, step: "titles:アラビア語" });

    // タイトルと説明を入れたばかりの言語は、字幕だけが残ることを知らせる(同じ言語を「次」に出しても、何を入れるかが分かるように。2026-12-11 の実機)
    const sameNext = await runSnsFill(
      plan("youtube", { translations }),
      fakeTab({
        subtitleList: {
          page: true,
          videoLanguage: "日本語",
          done: [],
          rest: [
            { language: "英語", subtitle: true },
            { language: "アラビア語", subtitle: true, titles: true },
            { language: "日本語", subtitle: true, video: true },
          ],
          translated: { language: "英語", fields: [{ label: "タイトル", result: "filled" }, { label: "説明", result: "filled" }] },
        },
      }).exec,
    );
    assert.equal(sameNext.kind, "ok");
    assert.match(
      sameNext.text,
      /「更新」を押すと、続けて入れます。次は「英語」の字幕を入れます\(残り: 「英語」の字幕、「アラビア語」のタイトルと説明・字幕、「日本語」の字幕\(動画の言語\)\)。/,
    );
    assert.doesNotMatch(sameNext.text, /次の「英語」に入れます/);

    const titled = await runSnsFill(plan("youtube", { translations }), fakeTab({ subtitleList: { page: true, done: [], rest: [], titled: ["アラビア語", "英語"] } }).exec);
    assert.equal(titled.kind, "ok");
    assert.match(titled.text, /タイトルと説明の言語\(「アラビア語」「英語」\)は、どれもタイトルと説明が入っています/);
    const fields = await runSnsFill(plan("youtube", { translations }), fakeTab({ subtitleList: { page: true, done: [], rest: [{ language: "アラビア語", subtitle: true }], stuck: { language: "アラビア語", at: "fields" } } }).exec);
    assert.equal(fields.kind, "error");
    assert.match(fields.text, /「アラビア語」の言語のダイアログで、「タイトルと説明」の「タイトル」「説明」の欄が見つかりませんでした/);
  });

  it("YouTube: 「言語」の画面でなければ、今までどおり「詳細」に入れる。md に字幕が無ければ、字幕の画面かは見ない", async () => {
    const p = plan("youtube", { texts: { youtube_title: "題" }, subtitles: { アラビア語: "./clip.ar.srt" }, files: { "./clip.ar.srt": srt } });
    const tab = fakeTab();
    await runSnsFill(p, tab.exec);
    assert.ok(tab.calls.some((c) => c.what === "subtitleList"));
    assert.ok(tab.calls.some((c) => c.what === "fill"));
    const none = fakeTab();
    await runSnsFill(plan("youtube", { texts: { youtube_title: "題" } }), none.exec);
    assert.ok(!none.calls.some((c) => c.what === "subtitleList"));
  });

  it("画像の設定には、ポップアップが見つけた画像を付けて渡す(見つからなければ付けない)", () => {
    const png: SnsImageFile = { name: "thumb.png", mimeType: "image/png", base64: "AA==" };
    const reqs = attachFiles(
      [
        { kind: "image", label: "サムネイル", selectors: ["#a"], path: "./thumb.png" },
        { kind: "image", label: "もう 1 つ", selectors: ["#b"], path: "./none.png" },
        { kind: "tags", label: "タグ", selectors: ["#t"], tags: ["a"] },
      ],
      { "./thumb.png": png },
    );
    assert.deepEqual(reqs.map((r) => (r.kind === "image" ? r.file?.name ?? null : r.kind)), ["thumb.png", null, "tags"]);
  });

  it("知らないサービス・タブに入れる途中の失敗は、投げずに知らせる文にする", async () => {
    assert.equal((await runSnsFill(plan("unknown"), fakeTab().exec)).kind, "error");
    const out = await runSnsFill(plan("x", { texts: { x: "X の文" } }), async () => {
      throw new Error("Cannot access contents of the page");
    });
    assert.equal(out.kind, "error");
    assert.match(out.text, /X のタブに入れられませんでした\(Cannot access contents of the page\)/);
  });
});

describe("runSnsFill: 段に分かれた投稿の画面(Instagram。v0.2.1 から)", () => {
  it("ページの __lastOneClickSnsSteps に入れるもの一式を渡すだけで、知らせはページが出す(null を返す)", async () => {
    const calls: unknown[][] = [];
    const exec: SnsExec = async (i) => {
      if (i.func === readPageLang) return "";
      calls.push(i.args ?? []);
      return "done";
    };
    const files = { "./cover.png": { name: "cover.png", mimeType: "image/png", base64: "AA==" } };
    const out = await runSnsFillOrNull(plan("instagram", { texts: { instagram: "文", instagram_ratio: "9:16", instagram_cover: "./cover.png" }, files }), exec);
    assert.equal(out, null);
    assert.equal(calls.length, 1);
    const input = calls[0]![0] as { serviceId: string; texts: unknown; files: unknown; title: string };
    assert.equal(input.serviceId, "instagram");
    assert.deepEqual(input.texts, { instagram: "文", instagram_ratio: "9:16", instagram_cover: "./cover.png" });
    assert.deepEqual(input.files, files);
    assert.equal(input.title, "Last One Click for Instagram");
  });

  it("ほかの段を入れている途中・ページの関数が無いときは、エラーの知らせを返す", async () => {
    const busy = await runSnsFillOrNull(plan("instagram", { texts: { instagram: "文" } }), async (i) => (i.func === readPageLang ? "" : "busy"));
    assert.equal(busy?.kind, "error");
    assert.match(busy!.text, /入れている途中です/);
    const none = await runSnsFillOrNull(plan("instagram", { texts: { instagram: "文" } }), async (i) => (i.func === readPageLang ? "" : undefined));
    assert.equal(none?.kind, "error");
  });
});

describe("runSnsFill: 表示言語が日本語・英語以外の画面(#351)", () => {
  const LANG_ERROR = "画面の表示言語を日本語か英語にしてから、もう一度押してください。";

  it("lang が es なら、欄に入れる・押す操作を 1 回も呼ばずに、表示言語を変えるよう知らせる", async () => {
    const tab = fakeTab({ lang: "es" });
    const out = await runSnsFill(plan("tiktok", { texts: { tiktok: "キャプション", tiktok_allow_comments: "false" } }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => c.what), []);
    assert.equal(out.kind, "error");
    assert.equal(out.text, LANG_ERROR);
  });

  it("YouTube Studio なら、表示言語を変える場所も添える。字幕の画面などを読む前に止める", async () => {
    const tab = fakeTab({ lang: "ko", subtitleLanguage: "英語" });
    const out = await runSnsFill(plan("youtube", { texts: { youtube_title: "題" } }), tab.exec);
    assert.deepEqual(tab.calls.map((c) => c.what), []);
    assert.equal(out.kind, "error");
    assert.ok(out.text.startsWith(LANG_ERROR));
    assert.match(out.text, /YouTube Studio の表示言語は、右上のアカウントのメニューの「言語」で変えられます。/);
  });

  it("段に分かれた画面(Instagram)でも、ページの関数を呼ばずに止める", async () => {
    const calls: unknown[] = [];
    const out = await runSnsFillOrNull(plan("instagram", { texts: { instagram: "文" } }), async (i) => {
      if (i.func === readPageLang) return "zh-Hant";
      calls.push(i);
      return "done";
    });
    assert.equal(calls.length, 0);
    assert.equal(out?.kind, "error");
    assert.equal(out?.text, LANG_ERROR);
  });

  for (const lang of ["ja", "ja-JP", "en-US", ""]) {
    it(`lang が「${lang}」なら、今までどおり入れる`, async () => {
      const tab = fakeTab({ lang });
      const out = await runSnsFill(plan("x", { texts: { x: "X の文" } }), tab.exec);
      assert.deepEqual(tab.calls.map((c) => c.what), ["fill"]);
      assert.equal(out.kind, "ok");
    });
  }

  it("lang を読めない(投げた・文字でない)ときは、止めずに進める", async () => {
    assert.equal(await snsUiLanguageError("x", async () => {
      throw new Error("no");
    }), null);
    assert.equal(await snsUiLanguageError("x", async () => undefined), null);
    assert.equal(await snsUiLanguageError("x", async () => "es"), LANG_ERROR);
  });
});

describe("runSnsFill: 利用者が直せば済むもの(「不具合を報告」を出さない)", () => {
  it("表示言語・md に無い言語は fixable にし、画面の要素が見つからないものはしない", async () => {
    const plan = (over: Partial<SnsPlan>): SnsPlan => ({ tabId: 1, serviceId: "youtube", texts: { youtube_title: "題" }, files: {}, ...over });
    assert.equal((await runSnsFill(plan({}), fakeTab({ lang: "es" }).exec)).fixable, true);
    assert.equal((await runSnsFill(plan({}), fakeTab({ dialogLanguage: "英語" }).exec)).fixable, true);
    const file = { name: "a.en.srt", type: "", dataUrl: "data:,x" } as unknown as SnsImageFile;
    const missing = await runSnsFill(plan({ subtitles: { 英語: "a.en.srt" }, files: { "a.en.srt": file } }), fakeTab({ subtitleLanguage: "英語", subtitle: "notFound" }).exec);
    assert.equal(missing.kind, "error");
    assert.equal(missing.fixable, undefined);
  });

  it("入らなかったものが、どれも利用者が直せば済むときだけ", () => {
    assert.equal(onlyUserFixable(["filled", "notEmpty", "missingFile"]), true);
    assert.equal(onlyUserFixable(["notEmpty", "notFound"]), false);
    assert.equal(onlyUserFixable(["filled"]), false);
  });
});
