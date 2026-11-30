// ショート動画の投稿(#258)。今のタブが X で、md に x: のキャプションがあれば、③ に「X の投稿画面にキャプションを入れる」を出す。
// 押すと、activeTab で今のタブに 1 回だけ関数を動かし、投稿の欄にキャプションを入れる。動画は人が選ぶ。「ポストする」は押さない
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { X_COMPOSER_SELECTORS, X_MAX_WEIGHT, fillXCaption, isXUrl, snsFillMessage, xWeight } from "../../../../shared/sns";
import { $, setStatus } from "./dom";
import { isWindow, markdownEl } from "./elements";
import { state } from "./state";

/** md の x: のキャプション(無い・読めなければ空) */
function xCaption(): string {
  try {
    return parseFrontMatter(markdownEl.value, parseYaml).data.xCaption ?? "";
  } catch {
    return "";
  }
}

/** 今のタブが X かを見る(ツールバーのポップアップのときだけ。ウィンドウで開いたときは、今のタブに activeTab が無い) */
export function refreshXTarget() {
  if (isWindow) return;
  chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => (isXUrl(tab?.url) ? tab?.id : undefined))
    .catch(() => undefined)
    .then((id) => {
      state.xTabId = id;
      renderSns();
    });
}

/** X のタブで、md に x: があるときだけ出す。文字数が上限を超えそうなら、ボタンの下に添える(止めない) */
export function renderSns() {
  const caption = xCaption();
  const on = state.xTabId !== undefined && caption !== "";
  $("sns-box").hidden = !on;
  if (!on) return;
  const w = xWeight(caption);
  $("sns-x-hint").textContent =
    `md の x: の文(約 ${w}/${X_MAX_WEIGHT})を、今開いている X の投稿の欄に入れます。動画は X の画面で選んでください。「ポストする」は押しません。` +
    (w > X_MAX_WEIGHT ? " 上限を超えているので、X の有料プランでないと投稿できないかもしれません。" : "");
}

/** 「X の投稿画面にキャプションを入れる」 */
export async function fillX() {
  const tabId = state.xTabId;
  const caption = xCaption();
  if (tabId === undefined || !caption) return;
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: fillXCaption, args: [X_COMPOSER_SELECTORS, caption] });
    const m = snsFillMessage(r?.result as Awaited<ReturnType<typeof fillXCaption>> | undefined);
    setStatus(m.text, { error: m.error, near: "sns" });
  } catch (e) {
    setStatus(`X のタブに入れられませんでした(${(e as Error).message})。X のタブでツールバーのアイコンを押して、ポップアップを開き直してください。`, { error: true, near: "sns" });
  }
}
