// 診断の相手が SNS の投稿画面のとき(#450)。今のタブに sns-diagnose.js を入れて、レポートを作らせる(activeTab。権限は増やさない)。
// 読むだけで、押さない・入力しない・外へ送らない
import { snsServiceForUrl } from "../../../../shared/sns-services";
import type { SnsService } from "../../../../shared/sns";
import { t } from "../i18n";
import { destination } from "./destination";
import { isWindow } from "./elements";
import { pickedSnsService } from "./pick";

/** ページに置く診断のファイル(sns-diagnose.ts をビルドしたもの) */
const SNS_DIAGNOSE_SCRIPT = "sns-diagnose.js";

/**
 * 診断の相手にする SNS のタブ。ツールバーのポップアップの今のタブが、対応するサービスの画面のときだけ。
 * ウィンドウで開いた画面には activeTab が無くて読めないので、入れる先に SNS を選んでいれば、開き方を知らせて止める
 */
export async function findSnsTab(): Promise<{ tabId: number; service: SnsService } | undefined> {
  if (isWindow) {
    const picked = pickedSnsService(destination);
    if (picked) throw new Error(t("msg_sns_diagnose_window", [picked.name]));
    return undefined;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const service = snsServiceForUrl(tab?.url);
  return service && tab?.id !== undefined ? { tabId: tab.id, service } : undefined;
}

/** 今のタブにレポートを作らせる */
export async function diagnoseSnsTab({ tabId, service }: { tabId: number; service: SnsService }): Promise<string> {
  let report: unknown;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [SNS_DIAGNOSE_SCRIPT] });
    const [r] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (id: string, version: string) =>
        (globalThis as unknown as { __lastOneClickSnsDiagnose?: (id: string, version: string) => string }).__lastOneClickSnsDiagnose?.(id, version),
      args: [service.id, chrome.runtime.getManifest().version],
    });
    report = r?.result;
  } catch (e) {
    console.warn("SNS の投稿画面の診断ができませんでした", e);
  }
  if (typeof report !== "string" || !report) throw new Error(t("msg_sns_diagnose_failed", [service.name]));
  return report;
}
