// ショート動画の投稿(#258)。今のタブが対応するサービス(shared/sns-services.ts)の画面で、md にそのサービスの文があれば、
// ③ に「<サービス> の投稿画面にキャプションを入れる」を出す。押すと、activeTab で今のタブに 1 回だけ関数を動かし、欄に文を入れる。
// 動画は人が選ぶ。投稿のボタンは押さない。
// タグ・ラジオボタンなどの設定(SnsService.settings)が md にあれば、続けて extension/src/sns-settings.ts を今のタブに入れて呼ぶ(safeClick を通す)
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { fillSnsFields, settingChoices, snsFillMessage, snsRequests, snsSettingRequests, type SnsFieldResult, type SnsExpand, type SnsService, type SnsSettingRequest } from "../../../../shared/sns";
import { snsServiceForUrl } from "../../../../shared/sns-services";
import { $, setStatus } from "./dom";
import { isWindow, markdownEl } from "./elements";
import { state } from "./state";

/** md のサービスごとの文(無い・読めなければ空) */
function snsTexts() {
  try {
    return parseFrontMatter(markdownEl.value, parseYaml).data.sns ?? {};
  } catch {
    return {};
  }
}

/** 今のタブが対応するサービスの画面かを見る(ツールバーのポップアップのときだけ。ウィンドウで開いたときは、今のタブに activeTab が無い) */
export function refreshSnsTarget() {
  if (isWindow) return;
  chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      const service = snsServiceForUrl(tab?.url);
      return service && tab?.id !== undefined ? { tabId: tab.id, service } : undefined;
    })
    .catch(() => undefined)
    .then((target) => {
      state.snsTarget = target;
      renderSns();
    });
}

/** サービスの画面で、md にそのサービスの文があるときだけ出す。文字数の上限があれば添える(止めない) */
export function renderSns() {
  const target = state.snsTarget;
  const texts = snsTexts();
  const reqs = target ? snsRequests(target.service, texts) : [];
  const settings = target ? snsSettingRequests(target.service, texts) : [];
  $("sns-box").hidden = reqs.length + settings.length === 0;
  if (!target || reqs.length + settings.length === 0) return;
  const s = target.service;
  $("sns-fill").textContent = settings.length ? `${s.name} の投稿画面にキャプションと設定を入れる` : `${s.name} の投稿画面にキャプションを入れる`;
  const labels = [...reqs.map((r) => r.field), ...settings.map((r) => r.setting)].map((f) => `「${f.label}」(${f.key}:)`).join("・");
  let hint = `md の${labels}を、今開いている ${s.name} の投稿画面に入れます。動画は ${s.name} の画面で選んでください。「${s.postLabel}」は押しません。`;
  if (settings.some((r) => r.setting.kind !== "tags")) hint += " 設定は、md で選んだ値のボタン・スイッチだけを押します(今と同じなら押しません)。";
  if (s.maxWeight && reqs.length) {
    const w = Math.max(...reqs.map((r) => (s.weight ?? ((t: string) => [...t].length))(r.request.text)));
    hint += ` 文字数は約 ${w}/${s.maxWeight} です。`;
    if (w > s.maxWeight) hint += "上限を超えているので、そのままでは投稿できないかもしれません。";
  }
  $("sns-hint").textContent = hint;
}

/** 「<サービス> の投稿画面にキャプションを入れる」 */
export async function fillSns() {
  const target = state.snsTarget;
  if (!target) return;
  const texts = snsTexts();
  const reqs = snsRequests(target.service, texts);
  const settings = snsSettingRequests(target.service, texts);
  if (reqs.length + settings.length === 0) return;
  const service: SnsService = target.service;
  // 入れているあいだは押せなくする(続けて押すと、欄に文が 2 回入ることがあるため)
  const button = $<HTMLButtonElement>("sns-fill");
  if (button.disabled) return;
  button.disabled = true;
  try {
    let results: SnsFieldResult[] | undefined = [];
    if (reqs.length) {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        func: fillSnsFields,
        args: [reqs.map((x) => x.request)],
      });
      const got = r?.result as SnsFieldResult[] | undefined;
      results = got && got.length === reqs.length ? got : undefined;
    }
    if (results && settings.length) {
      // 設定は、押す操作(safeClick)が要るので、関数の文字ではなくビルドしたファイルを入れてから呼ぶ(同じ ISOLATED の世界に置かれる)
      await chrome.scripting.executeScript({ target: { tabId: target.tabId }, files: ["sns-settings.js"] });
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        func: (requests: SnsSettingRequest[], expand: SnsExpand | null) =>
          (
            globalThis as unknown as { __lastOneClickSnsSettings?: (r: SnsSettingRequest[], e?: SnsExpand) => Promise<SnsFieldResult[]> }
          ).__lastOneClickSnsSettings?.(requests, expand ?? undefined),
        args: [settings.map((x) => x.request), service.expand ?? null],
      });
      const got = r?.result as SnsFieldResult[] | undefined;
      results = got && got.length === settings.length ? [...results, ...got] : undefined;
    }
    const items = [...reqs.map((x) => x.field), ...settings.map((x) => ({ label: x.setting.label, choices: settingChoices(x.setting) }))];
    const m = snsFillMessage(service, items, results);
    setStatus(m.text, { error: m.error, near: "sns" });
  } catch (e) {
    setStatus(`${service.name} のタブに入れられませんでした(${(e as Error).message})。${service.name} のタブでツールバーのアイコンを押して、ポップアップを開き直してください。`, { error: true, near: "sns" });
  } finally {
    button.disabled = false;
  }
}
