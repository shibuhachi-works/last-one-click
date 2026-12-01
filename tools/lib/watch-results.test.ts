// 見張り役の結果の記録(#265)。ネットワーク・実ブラウザは使わない(watch.ts を動かすテストは、fetch と spawnSync を置き換える)。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { appendResult, failedSteps, readStepFile, resultLine, writeStepFile, type WatchResultEntry } from "./watch-results.js";

const root = fileURLToPath(new URL("../../", import.meta.url));

function tmp(): string {
  return mkdtempSync(path.join(tmpdir(), "watch-results-"));
}

const entry: WatchResultEntry = { time: "2026-12-01T00:00:00.000Z", article: "2026-12-01-sample", mode: "save", result: "saved", steps: [] };

describe("resultLine", () => {
  it("決まった項目だけを、決まった順に 1 行の JSON にする", () => {
    const line = resultLine(entry);
    assert.ok(line.endsWith("\n"));
    assert.equal(line.trim().split("\n").length, 1);
    assert.deepEqual(Object.keys(JSON.parse(line)), ["time", "article", "mode", "result", "steps"]);
    assert.deepEqual(JSON.parse(line), { ...entry });
  });

  it("ほかの項目(タイトル・URL など)を渡されても書かない", () => {
    const extra = { ...entry, title: "SECRET_TITLE", url: "https://example.com/SECRET", body: "SECRET_BODY" } as WatchResultEntry;
    assert.doesNotMatch(resultLine(extra), /SECRET/);
  });

  it("一覧に無い工程の名前(エラーの文など)は書かない", () => {
    const line = resultLine({ ...entry, result: "failed", steps: ["見出し画像", "SECRET エラーの文", "見出し画像", "マガジン"] });
    assert.deepEqual(JSON.parse(line).steps, ["見出し画像", "マガジン"]);
  });

  it("結果・動きが決まった値でなければ投げる", () => {
    assert.throws(() => resultLine({ ...entry, result: "other" as WatchResultEntry["result"] }));
    assert.throws(() => resultLine({ ...entry, mode: "skip" as WatchResultEntry["mode"] }));
  });
});

describe("appendResult", () => {
  it("ファイルが決まっていなければ何も書かない", () => {
    assert.equal(appendResult(undefined, entry), false);
    assert.equal(appendResult("", entry), false);
  });

  it("1 行ずつ足す(前の行は消さない)。フォルダが無ければ作る", () => {
    const dir = tmp();
    try {
      const file = path.join(dir, "state", "watch-results.jsonl");
      assert.equal(appendResult(file, entry), true);
      appendResult(file, { ...entry, article: "second", mode: "hold", result: "stopped_after_save", steps: ["マガジン"] });
      const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
      assert.deepEqual(
        lines.map((l) => [l.article, l.mode, l.result, l.steps]),
        [
          ["2026-12-01-sample", "save", "saved", []],
          ["second", "hold", "stopped_after_save", ["マガジン"]],
        ],
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("止まった工程", () => {
  it("拡張のバナーの文から ✗ の工程の名前だけを取り出す(エラーの文は使わない)", () => {
    const text = [
      "⚠️ 一部は入れられませんでした。",
      "",
      "タイトル ✓",
      "本文 ✓(3 段落)",
      "見出し画像 ✗ SECRET ボタンが見つかりません",
      "マガジン ✗ 「SECRET のマガジン」がありません",
      "知らない工程 ✗ SECRET",
    ].join("\n");
    assert.deepEqual(failedSteps(text), ["見出し画像", "マガジン"]);
    assert.deepEqual(failedSteps("✅ 下書きを入れました。\n\nタイトル ✓\n本文 ✓"), []);
  });

  it("draft.ts → watch.ts へ小さなファイルで渡す。無いときは空、一覧に無い名前は捨てる", () => {
    const dir = tmp();
    try {
      const file = path.join(dir, "marker.step");
      assert.deepEqual(readStepFile(file), []);
      writeStepFile(undefined, ["本文"]);
      writeStepFile(file, []);
      assert.equal(existsSync(file), false);
      writeStepFile(file, ["本文", "SECRET"]);
      assert.deepEqual(readStepFile(file), ["本文"]);
      writeFileSync(file, "タグ? SECRET\n下書き保存\n");
      assert.deepEqual(readStepFile(file), ["下書き保存"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// tools/watch.ts を動かして確かめる(watch-modes.test.ts と同じく、fetch と spawnSync を置き換える)

const base = "a".repeat(40);
const head = "b".repeat(40);

/**
 * 記事ごとの draft.ts のふるまい。status は終了コード、marker は下書き保存の印を作るか、steps は渡す工程
 */
type Behavior = { status: number; marker?: boolean; steps?: string[] };

function runWatch(articles: Record<string, Behavior>, env: Record<string, string> = {}) {
  const cwd = tmp();
  try {
    writeFileSync(path.join(cwd, ".watch-state.json"), JSON.stringify({ repo: "owner/repo", branch: "main", lastSha: base, done: [] }));
    const names = Object.keys(articles);
    writeFileSync(
      path.join(cwd, "mock.mjs"),
      `
      import cp from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
      import path from 'node:path';
      const articles = ${JSON.stringify(articles)};
      const names = ${JSON.stringify(names)};
      cp.spawnSync = (cmd, args, opts) => {
        if (!args.includes('tools/draft.ts')) return {status: 0};
        const name = args.at(-1).split('/').at(-1);
        const b = articles[name];
        const env = opts.env;
        appendFileSync('calls.jsonl', JSON.stringify({name, stepFile: env.LOC_STEP_FILE ?? null}) + '\\n');
        if (b.marker) { mkdirSync(path.dirname(env.LOC_SAVED_MARKER), {recursive: true}); writeFileSync(env.LOC_SAVED_MARKER, 'x'); }
        if (b.steps && env.LOC_STEP_FILE) writeFileSync(env.LOC_STEP_FILE, b.steps.join('\\n') + '\\n');
        return {status: b.status};
      };
      syncBuiltinESMExports();
      globalThis.fetch = async (input) => {
        const url = new URL(input);
        if (url.origin !== 'https://api.github.com') throw new Error('Unexpected network request');
        const p = url.pathname;
        if (p.endsWith('/commits/main')) return Response.json({sha: '${head}'});
        if (p.includes('/compare/')) return Response.json({files: names.map(n => ({filename: 'posts/' + n + '/article.md', status: 'added'}))});
        throw new Error('Unexpected API request');
      };
    `,
    );
    const result = spawnSync(
      process.execPath,
      ["--import", path.join(cwd, "mock.mjs"), "--import", path.join(root, "node_modules/tsx/dist/loader.mjs"), path.join(root, "tools/watch.ts")],
      {
        cwd,
        encoding: "utf8",
        timeout: 30_000,
        env: { PATH: "/usr/bin:/bin", LOC_WATCH_REPO: "owner/repo", LOC_WATCH_PREFIX: "posts/", LOC_WATCH_MODE: "save", ...env },
      },
    );
    const read = (f: string) => (existsSync(path.join(cwd, f)) ? readFileSync(path.join(cwd, f), "utf8") : "");
    const jsonl = (f: string) => read(f).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const leftover = existsSync(path.join(cwd, ".watch-saved")) ? spawnSync("ls", [path.join(cwd, ".watch-saved")], { encoding: "utf8" }).stdout : "";
    return {
      result,
      calls: jsonl("calls.jsonl") as Array<{ name: string; stepFile: string | null }>,
      raw: read("results/watch.jsonl"),
      lines: jsonl("results/watch.jsonl"),
      resultsExists: existsSync(path.join(cwd, "results")),
      state: JSON.parse(read(".watch-state.json")),
      stepFilesLeft: leftover.split("\n").filter((f) => f.endsWith(".step")),
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const RESULTS_ENV = { LOC_WATCH_RESULTS: "results/watch.jsonl" };

describe("tools/watch.ts の結果の記録", () => {
  it("記事ごとに 1 行ずつ足す(保存できた・保存のあとで止まった・作れなかった)。止まった工程も入れる", () => {
    const { result, lines, raw, calls, state, stepFilesLeft } = runWatch(
      {
        ok: { status: 0 },
        after: { status: 1, marker: true, steps: ["マガジン"] },
        bad: { status: 1, steps: ["見出し画像", "SECRET"] },
        later: { status: 0 },
      },
      RESULTS_ENV,
    );
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(
      lines.map((l) => [l.article, l.mode, l.result, l.steps]),
      [
        ["ok", "save", "saved", []],
        ["after", "save", "stopped_after_save", ["マガジン"]],
        ["bad", "save", "failed", ["見出し画像"]],
      ],
    );
    for (const l of lines) {
      assert.deepEqual(Object.keys(l), ["time", "article", "mode", "result", "steps"]);
      assert.ok(!Number.isNaN(Date.parse(l.time)) && l.time === new Date(l.time).toISOString());
    }
    // リポジトリ名・URL・コミット・渡されなかった文字は書かない
    assert.doesNotMatch(raw, /owner|repo|github|SECRET|https?:|aaaa|bbbb/);
    // 作れなかった記事で止まる(今までどおり)。位置は進めず、うまくいった記事だけ覚える
    assert.deepEqual(calls.map((c) => c.name), ["ok", "after", "bad"]);
    assert.equal(state.lastSha, base);
    assert.deepEqual(state.done, ["posts/ok", "posts/after"]);
    assert.ok(calls.every((c) => c.stepFile));
    assert.deepEqual(stepFilesLeft, []);
  });

  for (const [status, expected] of [
    [2, "not_logged_in"],
    [3, "maintenance"],
  ] as const) {
    it(`終了コード ${status} は ${expected} として 1 行書く`, () => {
      const { lines, state } = runWatch({ one: { status }, two: { status: 0 } }, { ...RESULTS_ENV, LOC_WATCH_MODE: "hold" });
      assert.deepEqual(
        lines.map((l) => [l.article, l.mode, l.result, l.steps]),
        [["one", "hold", expected, []]],
      );
      assert.equal(state.lastSha, base);
    });
  }

  it("全部うまくいけば、全部の記事を 1 行ずつ書き、位置を進める", () => {
    const { result, lines, state } = runWatch({ a: { status: 0 }, b: { status: 0 } }, { ...RESULTS_ENV, LOC_WATCH_MODE: "hold" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines.map((l) => [l.article, l.mode, l.result]), [
      ["a", "hold", "saved"],
      ["b", "hold", "saved"],
    ]);
    assert.equal(state.lastSha, head);
  });

  it("LOC_WATCH_RESULTS が無ければ、ファイルを作らず、draft.ts に工程のファイルも渡さない(位置の覚え方は同じ)", () => {
    const articles = { ok: { status: 0 }, after: { status: 1, marker: true, steps: ["マガジン"] }, bad: { status: 1 } };
    const without = runWatch(articles);
    const withEnv = runWatch(articles, RESULTS_ENV);
    assert.equal(without.resultsExists, false);
    assert.ok(without.calls.every((c) => c.stepFile === null));
    assert.equal(without.result.status, withEnv.result.status);
    assert.deepEqual(without.state, withEnv.state);
  });

  it("LOC_WATCH_DRY_RUN=1 のときは書かない", () => {
    const { result, resultsExists, calls } = runWatch({ ok: { status: 0 } }, { ...RESULTS_ENV, LOC_WATCH_DRY_RUN: "1" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(resultsExists, false);
    assert.deepEqual(calls, []);
  });
});
