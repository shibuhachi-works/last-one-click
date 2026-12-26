// ショート動画の投稿(#258)の、段に分かれた投稿の画面(SnsService.steps。Instagram の「切り取る」→「編集」→ キャプション)を、
// 知らせ(バナー)の「次へ」で 1 段ずつ進める(v0.2.1 から)。sns-settings.ts から呼ぶ(content script と同じ ISOLATED の世界で動く)。
// - 入れ始めると、今の画面がどの段かを見分け、その段の項目(md にあるものだけ)を入れる。md に無ければその段は何も入れない
// - 入れ終えたら、知らせに「次へ」を出す。人が知らせの「次へ」を押すと、画面の「次へ」を safeClick で押し、次の段の項目を入れる
// - 最後の段(キャプション)では「次へ」を出さず、投稿のボタン(「シェア」)は押さない。自分で押すよう知らせる
// - 見つからないものは ✗ で知らせの「詳細」に出し、止まらない(「次へ」が見つからなければ、自分で押してから「続ける」を押してもらう)
import {
  fillSnsFields,
  onlyUserFixable,
  openHintOf,
  postLabelOf,
  quotedList,
  settingChoices,
  shownLabel,
  snsRequests,
  snsResultLine,
  snsSettingRequests,
  type SnsFieldResult,
  type SnsFrontMatterKey,
  type SnsImageFile,
  type SnsScreen,
  type SnsService,
  type SnsSteps,
} from "../../../shared/sns";
import { SNS_SERVICES } from "../../../shared/sns-services";
import type { BannerAction, BannerKind } from "./page-banner";
import { safeClick, withForbid } from "./safe-click";
import { attachFiles } from "./sns-run";
import { fillSnsSettings } from "./sns-settings-fill";
import { t } from "./i18n";
import { listSep } from "../../../shared/messages";

/** service worker から受け取る、入れるもの一式(メッセージで渡せる形) */
export type SnsStepsInput = {
  serviceId: string;
  texts: Partial<Record<SnsFrontMatterKey, string>>;
  files: Record<string, SnsImageFile>;
};

/** 知らせを出す。fixable は利用者が直せば済むもの(「不具合を報告」を出さない)。actions があればボタンを出す。kind が info でボタンが無ければ「入れている途中」 */
export type StepBanner = (text: string, kind: BannerKind, actions?: BannerAction[], fixable?: boolean) => void;

/** 待ち時間(テストで短くする) */
export type StepTimings = { appearMs: number; advanceMs: number };
const TIMINGS: StepTimings = { appearMs: 1500, advanceMs: 10000 };

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFKC").replace(/\s+/g, "");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shown = (el: Element) => el.getClientRects().length > 0;

function all(selector: string, root: ParentNode = document): Element[] {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/**
 * 今の画面がどの段かを見分ける。見出しの文字で決まればそれ、決まらなければ後ろの段から、目印(selectors)が出ているものを選ぶ。
 * 目印はファイルの欄のように隠れていてもよい。どれでもなければ null
 */
export function detectSnsScreen(steps: SnsSteps): SnsScreen | null {
  const scopes = steps.scope.flatMap((s) => all(s)).filter(shown);
  const headings = new Set(scopes.flatMap((sc) => steps.headingSelectors.flatMap((h) => all(h, sc))).filter(shown).map((e) => norm(e.textContent)));
  const byHeading = steps.screens.find((s) => s.headings.some((h) => headings.has(norm(h))));
  if (byHeading) return byHeading;
  return [...steps.screens].reverse().find((s) => s.selectors.some((sel) => all(sel).length > 0)) ?? null;
}

/** 画面の「次へ」のボタン(文字か aria-label が steps.next.text のどれかと同じで、画面に出ているもの。重なったものは内側の 1 つ) */
export function findNextButtons(steps: SnsSteps): HTMLElement[] {
  const want = steps.next.text.map(norm);
  const hits = [
    ...new Set(
      steps.next.selectors
        .flatMap((s) => all(s))
        .filter((e): e is HTMLElement => e instanceof HTMLElement && shown(e))
        .filter((e) => want.includes(norm(e.textContent)) || want.includes(norm(e.getAttribute("aria-label")))),
    ),
  ];
  return hits.filter((e) => !hits.some((o) => o !== e && e.contains(o)));
}

/** その段の項目の名前(知らせに出す) */
function labelOf(service: SnsService, key: SnsFrontMatterKey): string {
  const f = [...service.fields, ...(service.settings ?? [])].find((x) => x.key === key);
  return f ? shownLabel(f) : key;
}

/**
 * ページの中の状態。このファイルは注入のたびに読み直される(IIFE)ので、ページの window に 1 つだけ置いて、注入し直しても共有する。
 * - busy: 入れている途中か(続けて押したとき、同じ段に 2 回入れないように)
 * - run: 何回目の「入れ始め」か。ポップアップから入れ始め直すと増え、前の知らせの「次へ」「続ける」は何もしなくなる(前の md の画像を入れないように)
 */
type StepsState = { busy: boolean; run: number };
const STATE_KEY = "__lastOneClickSnsStepsState";
function state(): StepsState {
  const w = globalThis as unknown as Record<string, StepsState | undefined>;
  return (w[STATE_KEY] ??= { busy: false, run: 0 });
}

/**
 * 今の段の項目を入れ、知らせを出す。after を渡すと、その段から次の段に進むのを待ってから入れる(画面の「次へ」を押したあと)。
 * 結果は知らせに出す。"busy" は、ほかの段を入れている途中。run を渡さなければ入れ始め(前の知らせのボタンは効かなくなる)。
 * run が今の入れ始めと違えば(古い知らせのボタン)、何もしない
 */
export async function runSnsStep(
  input: SnsStepsInput,
  banner: StepBanner,
  after?: SnsScreen,
  timings: StepTimings = TIMINGS,
  run?: number,
): Promise<"done" | "busy"> {
  const st = state();
  if (st.busy) return "busy";
  if (run === undefined) run = ++st.run;
  else if (run !== st.run) return "done";
  st.busy = true;
  try {
    await step(input, banner, after, timings, run);
  } catch (e) {
    banner(t("page_error", [(e as Error).message]), "error");
  } finally {
    st.busy = false;
  }
  return "done";
}

async function step(input: SnsStepsInput, banner: StepBanner, after: SnsScreen | undefined, timings: StepTimings, run: number): Promise<void> {
  const service = SNS_SERVICES.find((s) => s.id === input.serviceId);
  const steps = service?.steps;
  if (!service || !steps) {
    banner(t("sns_service_unknown"), "error");
    return;
  }
  const again: BannerAction = { label: t("sns_continue"), onClick: () => void runSnsStep(input, banner, undefined, timings, run) };
  // 画面が出るまで(「次へ」のあとは、次の段に変わるまで)少し待つ
  const limit = after ? timings.advanceMs : timings.appearMs;
  let screen = detectSnsScreen(steps);
  for (let t = 0; t < limit && (!screen || screen.id === after?.id); t += 100) {
    await wait(100);
    screen = detectSnsScreen(steps);
  }
  if (!screen) {
    const where = quotedList(steps.screens.map(shownLabel));
    banner(
      t("sns_steps_no_screen", [service.name, openHintOf(service), where, steps.screens.flatMap((s) => s.headings).join(listSep())]),
      "error",
      after ? [again] : [],
    );
    return;
  }
  if (after && screen.id === after.id) {
    banner(
      t("sns_steps_stuck", [shownLabel(after), service.name]),
      "warn",
      [again],
    );
    return;
  }
  banner(t("sns_steps_filling", [shownLabel(screen)]), "info");
  const keys = new Set(screen.keys);
  const fields = snsRequests(service, input.texts).filter((x) => keys.has(x.field.key));
  const settings = snsSettingRequests(service, input.texts).filter((x) => keys.has(x.setting.key));
  const results: SnsFieldResult[] = [
    ...(fields.length ? await fillSnsFields(fields.map((x) => x.request)) : []),
    ...(settings.length ? await fillSnsSettings(attachFiles(settings.map((x) => x.request), input.files)) : []),
  ];
  const items = [
    ...fields.map((x) => ({ label: x.field.label, labelEn: x.field.labelEn })),
    ...settings.map((x) => ({ label: x.setting.label, labelEn: x.setting.labelEn, choices: settingChoices(x.setting) })),
  ];
  const done = new Set([...fields.map((x) => x.field.key), ...settings.map((x) => x.setting.key)]);
  const skipped = screen.keys.filter((k) => !done.has(k));
  const ok = results.every((r) => r === "filled");
  const filled = items.filter((_, i) => results[i] === "filled").map(shownLabel);
  // 最後の段で md に書いていない設定(スイッチなど)は、知らせない(何も入れないときだけ知らせる)
  const lines = [
    ...items.map((f, i) => snsResultLine(f, results[i]!)),
    ...(screen.last && items.length ? [] : skipped.map((k) => t("sns_steps_skipped", [labelOf(service, k), k]))),
  ];
  const details = lines.length ? `\n\n${lines.join("\n")}` : "";
  const head =
    items.length === 0
      ? t("sns_steps_head_empty", [shownLabel(screen)])
      : ok
        ? t("sns_steps_head_ok", [shownLabel(screen), quotedList(filled)])
        : t("sns_steps_head_ng", [shownLabel(screen)]);
  if (screen.last) {
    banner(`${head}${t("sns_steps_last", [postLabelOf(service)])}${details}`, ok ? "ok" : "error", [], onlyUserFixable(results));
    return;
  }
  const from = screen;
  banner(`${head}${t("sns_steps_go_next", [service.name])}${details}`, ok ? "ok" : "warn", [
    { label: t("sns_next"), onClick: () => goNext(input, banner, service, steps, from, timings, run) },
  ], onlyUserFixable(results));
}

/** 画面の「次へ」を safeClick で押して、次の段の項目を入れる。「次へ」が 1 つに決まらなければ押さず、自分で押してもらう */
async function goNext(
  input: SnsStepsInput,
  banner: StepBanner,
  service: SnsService,
  steps: SnsSteps,
  from: SnsScreen,
  timings: StepTimings,
  run: number,
): Promise<void> {
  const st = state();
  // ポップアップから入れ始め直したあとの、古い知らせの「次へ」は何もしない
  if (run !== st.run || st.busy) return;
  const again: BannerAction = { label: t("sns_continue"), onClick: () => void runSnsStep(input, banner, undefined, timings, run) };
  // 人が画面の「次へ」で先に進めていたら、画面の「次へ」は押さず、今の段の項目を入れる(段を飛ばさないように)
  const now = detectSnsScreen(steps);
  if (now && now.id !== from.id) {
    await runSnsStep(input, banner, undefined, timings, run);
    return;
  }
  const buttons = findNextButtons(steps);
  if (buttons.length !== 1) {
    banner(
      t(buttons.length ? "sns_steps_next_many" : "sns_steps_next_missing", [shownLabel(from), service.name, steps.next.text.join(listSep())]),
      "warn",
      [again],
    );
    return;
  }
  try {
    // 「次へ」のほかは押さない。投稿のボタン(「シェア」など)は、文字が当たれば押さずに止まる
    await withForbid(steps.forbid, () => safeClick(buttons[0]!, `${service.name} の「${from.label}」の画面の「次へ」`));
  } catch (e) {
    banner(t("sns_steps_next_failed", [shownLabel(from), (e as Error).message]), "error", [again]);
    return;
  }
  await runSnsStep(input, banner, from, timings, run);
}
