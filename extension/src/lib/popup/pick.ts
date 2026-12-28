// 入れる先を選ぶ(note・追加の対応先・X・YouTube・Instagram・TikTok を同じ並びで出す)。
// 普段は今のタブから自動で選ぶ(SNS の投稿画面なら そのサービス、それ以外は note か追加の対応先)。並びのボタンで選び直せる。
// SNS は、そのサービスの投稿画面のタブでポップアップを開いたときだけ入れられる(activeTab で今のタブに入れるため。権限は増やさない)
import { EXTRA_SITE_ENABLED, EXTRA_SITE_HOST } from "../../../../shared/extra-site";
import { SNS_SERVICES } from "../../../../shared/sns-services";
import type { SnsService } from "../../../../shared/sns";
import { $ } from "./dom";
import { state } from "./state";
import { t } from "../i18n";

/** 入れる先の名前。note・追加の対応先のほかは、SNS のサービスの id */
export type PickId = "note" | "extra-site" | string;

/** 選び直していなければ、今のタブから決める */
function autoPick(articleDestination: () => "note" | "extra-site"): PickId {
  return state.snsTarget?.service.id ?? articleDestination();
}

export function currentPick(articleDestination: () => "note" | "extra-site"): PickId {
  return state.picked ?? autoPick(articleDestination);
}

/** 今の入れる先が SNS ならそのサービス(note・追加の対応先なら undefined) */
export function pickedSnsService(articleDestination: () => "note" | "extra-site"): SnsService | undefined {
  const id = currentPick(articleDestination);
  return SNS_SERVICES.find((s) => s.id === id);
}

/** 並びのボタンを作り直す。押すと state.picked を変えて onChange を呼ぶ */
export function renderPicker(articleDestination: () => "note" | "extra-site", onChange: () => void) {
  const row = $("dest-picker");
  const current = currentPick(articleDestination);
  const items: Array<{ id: PickId; label: string }> = [{ id: "note", label: "note" }];
  // 追加の対応先は、許可がある人にだけ出す(note だけを使う人には何も出さない)。名前は、許可した画面と同じドメインで出す
  // 許可を確かめる前でも、引き継いだ選択が追加の対応先なら出しておく
  if (EXTRA_SITE_ENABLED && (state.extraSiteGranted || (!state.extraSiteGrantKnown && state.picked === "extra-site"))) {
    items.push({ id: "extra-site", label: EXTRA_SITE_HOST });
  }
  // unlisted のサービスは、今のタブがそのサービスのとき(か、選んだまま引き継いだとき)だけ出す
  for (const s of SNS_SERVICES) if (!s.unlisted || s.id === current || s.id === state.snsTarget?.service.id) items.push({ id: s.id, label: s.name });
  const buttons = items.map((it) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dest";
    b.dataset.dest = it.id;
    b.textContent = it.label;
    b.setAttribute("aria-pressed", String(it.id === current));
    // 下書きを組み立てて送っているあいだは選び直せない(確かめた先と、送る先が変わらないように)
    b.disabled = state.submitting;
    b.addEventListener("click", () => {
      if (state.submitting) return;
      state.picked = it.id;
      onChange();
    });
    return b;
  });
  row.replaceChildren(...buttons);
  const autoNote = $("dest-auto");
  autoNote.textContent = state.picked === undefined ? t("popup_dest_auto") : "";
}
