// 申請用ツールの DevTools スニペットを作る(#215)。
// ストアのダッシュボードは、Chrome がどの拡張にも読み書きさせないため、拡張ではなく DevTools のスニペットとして動かす。
// 使い方: node store-helper/build.mjs  → store-helper/dist/diagnose.snippet.js を書き出す
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diagnoseDashboard } from "./diagnose.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.join(HERE, "dist"), { recursive: true });
  writeFileSync(path.join(HERE, "dist", "diagnose.snippet.js"), diagnoseSnippet());
  console.log("store-helper/dist/diagnose.snippet.js を書き出しました");
}
