// ショート動画の投稿(#258)。入れる先(lib/popup/pick.ts)が SNS のサービス(shared/sns-services.ts)のとき、
// ③ に「<サービス> の下書きを作成」を出す。押すと、activeTab で今のタブに 1 回だけ関数を動かし、欄に文を入れる。
// 動画は人が選ぶ。投稿のボタンは押さない。
// タグ・ラジオボタンなどの設定(SnsService.settings)が md にあれば、続けて extension/src/sns-settings.ts を今のタブに入れて呼ぶ(safeClick を通す)
import { parse as parseYaml } from "yaml";
import { parseFrontMatter } from "../../../../shared/article";
import { fillSnsFields, readSnsAccount, settingChoices, snsFillMessage, snsRequests, snsSettingRequests, type SnsFieldResult, type SnsAccount, type SnsExpand, type SnsService, type SnsSettingRequest } from "../../../../shared/sns";
import { snsServiceForUrl } from "../../../../shared/sns-services";
import { $, accountRow, setStatus } from "./dom";
import { checkTargetNow, destination } from "./destination";
import { pickedSnsService } from "./pick";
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
      // 入れる先は今のタブで決まるので、並び・② の一覧・ボタンを出し直す
      checkTargetNow();
      if (target) void readAccount(target.tabId, target.service);
    });
}

/** 今のタブの画面に出ている、ログイン中のアカウントを 1 回だけ読む(activeTab。読むだけで、押さない・保存しない) */
async function readAccount(tabId: number, service: SnsService) {
  if (!service.account) return;
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: readSnsAccount, args: [service.account] });
    state.snsAccount = (r?.result as SnsAccount | null | undefined) ?? null;
  } catch {
    state.snsAccount = null;
  }
  renderSns();
}

/** 入れているあいだか(続けて押すと、欄に文が 2 回入ることがあるため、押せなくしておく) */
let filling = false;

/** ② に出す、そのサービスに入る文と設定(md に無ければ、何を書けばよいか) */
export function snsSummaryNodes(service: SnsService): Node[] {
  const texts = snsTexts();
  const rows: [string, string][] = [
    ...snsRequests(service, texts).map((r): [string, string] => [r.field.label, r.request.text]),
    ...snsSettingRequests(service, texts).map((r): [string, string] => [r.setting.label, texts[r.setting.key] ?? ""]),
  ];
  const nodes: Node[] = [];
  if (rows.length === 0) {
    const keys = [...service.fields, ...(service.settings ?? [])].map((f) => `${f.key}:`).join("・");
    const dt = document.createElement("dt");
    dt.textContent = service.name;
    const dd = document.createElement("dd");
    dd.className = "missing";
    dd.textContent = `md に ${service.name} の文がありません(${keys})`;
    return [dt, dd];
  }
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    nodes.push(dt, dd);
  }
  return nodes;
}

/** 入れる先が SNS のときだけ出す。押せるのは、そのサービスの投稿画面のタブで開いて、md にそのサービスの文があるときだけ */
export function renderSns() {
  const service = pickedSnsService(destination);
  $("sns-box").hidden = !service;
  if (!service) return;
  const button = $<HTMLButtonElement>("sns-fill");
  button.textContent = `${service.name} の下書きを作成`;
  const texts = snsTexts();
  const reqs = snsRequests(service, texts);
  const settings = snsSettingRequests(service, texts);
  const onTab = state.snsTarget?.service.id === service.id;
  let ready = false;
  let hint: string;
  if (isWindow) {
    hint = `${service.name} には、別ウィンドウからは入れられません。${service.name} の投稿画面のタブで、ツールバーのアイコンからポップアップを開いてください。`;
  } else if (!onTab) {
    hint = `${service.name} の投稿画面のタブを開いて、ツールバーのアイコンからポップアップを開き直してください(今のタブには入れられません)。`;
  } else if (!markdownEl.value.trim()) {
    hint = "md ファイルを入れると、押せるようになります。";
  } else if (reqs.length + settings.length === 0) {
    hint = `md に ${service.name} の文が無いので、入れるものがありません。`;
  } else {
    ready = true;
    hint = `今開いている ${service.name} の投稿画面に入れます。動画は ${service.name} の画面で選んでください。「${service.postLabel}」は押しません。`;
    if (settings.some((r) => r.setting.kind !== "tags")) hint += " 設定は、md で選んだ値のボタン・スイッチだけを押します(今と同じなら押しません)。";
    if (service.maxWeight && reqs.length) {
      const w = Math.max(...reqs.map((r) => (service.weight ?? ((t: string) => [...t].length))(r.request.text)));
      hint += ` 文字数は約 ${w}/${service.maxWeight} です。`;
      if (w > service.maxWeight) hint += "上限を超えているので、そのままでは投稿できないかもしれません。";
    }
  }
  button.disabled = !ready || filling;
  // ログイン中のアカウントは、今のタブのサービスを選んでいるときだけ「(サービス): [アイコン] 名前」で出す(note と同じ形)
  const account = onTab ? state.snsAccount : null;
  const accountEl = $("sns-account");
  accountEl.hidden = !account;
  if (account) {
    accountEl.replaceChildren(...accountRow(service.name, account.iconUrl, account.name));
    accountEl.title = `${service.name} でログイン中のアカウントです(今のタブの画面から読みました)。`;
  }
  $("sns-hint").textContent = hint;
}

/** 「<サービス> の下書きを作成」 */
export async function fillSns() {
  const target = state.snsTarget;
  if (!target || pickedSnsService(destination)?.id !== target.service.id) return;
  const texts = snsTexts();
  const reqs = snsRequests(target.service, texts);
  const settings = snsSettingRequests(target.service, texts);
  if (reqs.length + settings.length === 0) return;
  const service: SnsService = target.service;
  // 入れているあいだは押せなくする(続けて押すと、欄に文が 2 回入ることがあるため)
  const button = $<HTMLButtonElement>("sns-fill");
  if (filling) return;
  filling = true;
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
    filling = false;
    renderSns();
  }
}
