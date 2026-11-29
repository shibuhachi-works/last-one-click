// 申請用ツールの DevTools スニペットを作る(#215)。
// ストアのダッシュボードは、Chrome がどの拡張にも読み書きさせないため、拡張ではなく DevTools のスニペットとして動かす。
// 使い方: node store-helper/build.mjs  → store-helper/dist/diagnose.snippet.js・fill.snippet.js を書き出す
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diagnoseDashboard } from "./diagnose.mjs";
import { FORBIDDEN_CLICK_SUBSTRINGS, FORBIDDEN_CLICK_TEXTS, STORE_FORBIDDEN_CLICK_SUBSTRINGS } from "../shared/forbidden-click.ts";
import { fillDashboard } from "./fill.mjs";
import { parseListing } from "./listing.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LISTING = path.join(HERE, "..", "extension", "store", "listing.md");

/** スニペットの中身。読むだけの診断を動かし、結果をコピーする(コピーできなければコンソールに出す) */
export function diagnoseSnippet() {
  return `// Last One Click 申請ヘルパー: ダッシュボードの診断(読むだけ。入力しない・押さない・送らない)
// 作り方: last-one-click の store-helper/build.mjs が store-helper/diagnose.mjs から作る。手で直さない
(() => {
  const diagnoseDashboard = ${diagnoseDashboard.toString()};
  const text = diagnoseDashboard();
  try {
    copy(text);
    console.log("診断をコピーしました(" + text.split("\\n").length + " 行)。セッションに貼ってください。");
  } catch {
    console.log(text);
    console.log("コピーできませんでした。上の文を選んでコピーしてください。");
  }
})();
`;
}

/** パネルが押さない文字。shared/forbidden-click.ts の一覧と、ストアのダッシュボードでだけ押さない文字 */
export const STORE_CLICK_GUARD = {
  texts: [...FORBIDDEN_CLICK_TEXTS],
  substrings: [...FORBIDDEN_CLICK_SUBSTRINGS, ...STORE_FORBIDDEN_CLICK_SUBSTRINGS],
};

/** 入れるパネルのスニペット。extension/store/listing.md の内容を埋める(listing.md を直したら作り直す) */
export function fillSnippet(md = readFileSync(LISTING, "utf8")) {
  const data = parseListing(md);
  return `// Last One Click 申請ヘルパー: ダッシュボードに掲載内容を入れるパネル(保存・審査のため送信は押さない)
// 作り方: last-one-click の store-helper/build.mjs が store-helper/fill.mjs と extension/store/listing.md から作る。手で直さない
(() => {
  const fillDashboard = ${fillDashboard.toString()};
  const page = fillDashboard(${JSON.stringify(data, null, 2)}, ${JSON.stringify(STORE_CLICK_GUARD)});
  console.log(page ? "パネルを出しました(/edit/" + page + ")。" : "この画面では動きません。");
})();
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.join(HERE, "dist"), { recursive: true });
  writeFileSync(path.join(HERE, "dist", "diagnose.snippet.js"), diagnoseSnippet());
  writeFileSync(path.join(HERE, "dist", "fill.snippet.js"), fillSnippet());
  console.log("store-helper/dist/diagnose.snippet.js・fill.snippet.js を書き出しました");
}
