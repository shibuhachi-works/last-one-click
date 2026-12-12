// 申請ヘルパーの Playwright 版(#240): ダッシュボードの欄に掲載内容を入れる。
// - 入れるのは文字の欄・チェック・スイッチ・選ぶ欄(カテゴリ・言語)。「審査のため送信」は押さない(押すのは人)。「下書きとして保存する」は --save を付けたときだけ押す
// - 欄は、見出し(ラベル)の先頭の文字で探す。見つからない・2 つ以上ある・上限より長いときは入れない
// - 文字は locator.fill(人が打ったときと同じく input が届く)。チェックは safeClick で、押さない文字に当たれば押さない
// - 欄の中身は返さない(字数とオン・オフだけ)
import type { Locator, Page } from "playwright";
import { collectClickLabels } from "../../shared/click-labels.js";
import { STORE_FORBIDDEN_CLICK_SUBSTRINGS, assertClickAllowed } from "../../shared/forbidden-click.js";
import type { StoreItem, StorePage } from "./store-listing.js";

export const FIELD_ATTR = "data-loc-store-field";
/** 選ぶ欄の、選択肢の一覧に付ける印 */
export const LIST_ATTR = "data-loc-store-list";

export type FieldStatus =
  | { state: "missing" }
  | { state: "many"; count: number }
  | { state: "long"; max: number }
  | { state: "same" }
  | { state: "diff"; now: number | boolean | string };

/** 画面の見出し(h2)から、どの画面かを見分ける。URL の形はアカウントや画面の開き方で変わるため */
export async function detectPage(page: Page): Promise<StorePage | null> {
  const heads = await page.evaluate(() => [...document.querySelectorAll("h2, [role='heading']")].map((h) => (h.textContent ?? "").trim()));
  if (heads.includes("ストアの掲載情報")) return "listing";
  if (heads.includes("プライバシー")) return "privacy";
  return null;
}

/**
 * 欄を探して印(data-loc-store-field)を付け、欄ごとの状態を返す。読むだけ。
 * 文字の欄・チェック・スイッチは、その欄の見出し(aria-label・aria-labelledby・label)の先頭で探す。
 * 選ぶ欄は、見出しで選択肢の一覧(role=listbox)を探し、それを開く欄(role=combobox)を、aria-controls か、一覧を囲む枠の中でただ 1 つの combobox で決める
 */
export function markFields(page: Page, items: StoreItem[]): Promise<FieldStatus[]> {
  // ページ側で動く。tsx が名前付きの関数に __name を足すとページ側で動かないので、中では関数に名前を付けない
  return page.evaluate(
    ([items, attr, listAttr]) => {
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      document.querySelectorAll(`[${listAttr}]`).forEach((e) => e.removeAttribute(listAttr));
      return items.map((item, i) => {
        const sel =
          item.type === "checkbox"
            ? "input[type='checkbox']"
            : item.type === "switch"
              ? "[role='switch']"
              : item.type === "select"
                ? "[role='listbox']"
                : "textarea, input:not([type]), input[type='text'], input[type='url']";
        const key = item.label.replace(/\s+/g, "");
        const found = [...document.querySelectorAll<HTMLElement>(sel)].filter((el) => {
          const parts: (string | null | undefined)[] = [el.getAttribute("aria-label")];
          for (const id of (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) parts.push(document.getElementById(id)?.textContent);
          for (const l of (el as HTMLInputElement).labels ?? []) parts.push(l.textContent);
          if (item.type === "switch") parts.push(el.closest("label")?.textContent);
          return parts.some((p) => String(p ?? "").replace(/\s+/g, "").startsWith(key) && key !== "");
        });
        if (found.length === 0) return { state: "missing" as const };
        if (found.length > 1) return { state: "many" as const, count: found.length };
        const el = found[0];
        if (item.type === "select") {
          // 一覧を開く欄(combobox)を決める
          let box: Element | null = null;
          if (el.id) box = document.querySelector(`[role='combobox'][aria-controls~='${el.id}'], [role='combobox'][aria-owns~='${el.id}']`);
          for (let a = el.parentElement; !box && a; a = a.parentElement) {
            const boxes = a.querySelectorAll("[role='combobox']");
            if (boxes.length === 1) box = boxes[0];
            if (boxes.length > 1) break;
          }
          if (!box) return { state: "missing" as const };
          box.setAttribute(attr, String(i));
          el.setAttribute(listAttr, String(i));
          // 今の選択は、一覧の aria-selected の選択肢で見る(combobox の文字には見出しが重なって入るため)。無ければ combobox の文字
          const want = item.value.replace(/\s+/g, "");
          const sel = el.querySelector("[role='option'][aria-selected='true']");
          if (sel) {
            const now = (sel.textContent ?? "").replace(/\s+/g, " ").trim();
            const n = now.replace(/\s+/g, "");
            return n === want || n.startsWith(want) ? { state: "same" as const } : { state: "diff" as const, now };
          }
          const now = (box.textContent ?? "").replace(/\s+/g, " ").trim();
          return now.replace(/\s+/g, "").includes(want) ? { state: "same" as const } : { state: "diff" as const, now };
        }
        el.setAttribute(attr, String(i));
        if (item.type === "switch") {
          const now = el.getAttribute("aria-checked") === "true";
          return now === item.value ? { state: "same" as const } : { state: "diff" as const, now };
        }
        const input = el as HTMLInputElement | HTMLTextAreaElement;
        if (item.type === "text" && input.maxLength > 0 && item.value.length > input.maxLength) {
          el.removeAttribute(attr);
          return { state: "long" as const, max: input.maxLength };
        }
        if (item.type === "checkbox") {
          const now = (input as HTMLInputElement).checked;
          return now === item.value ? { state: "same" as const } : { state: "diff" as const, now };
        }
        const now = input.value.replace(/\r\n/g, "\n");
        return now === item.value ? { state: "same" as const } : { state: "diff" as const, now: now.length };
      });
    },
    [items, FIELD_ATTR, LIST_ATTR] as const,
  );
}

/** markFields で印を付けた i 番目の文字の欄の、今の文字。印が無ければ null(読むだけ) */
export function readMarkedText(page: Page, i: number): Promise<string | null> {
  return page.evaluate(
    ([attr, i]) => {
      const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[${attr}="${i}"]`);
      return el && "value" in el ? el.value : null;
    },
    [FIELD_ATTR, i] as const,
  );
}

/** 押してよい下書き保存のボタンの文字(完全一致)。「審査のため送信」など、ほかのボタンは押さない */
export const SAVE_DRAFT_TEXT = "下書きとして保存する";

/**
 * 押してよいのは 2 つだけ。押さない文字(shared/forbidden-click.ts と、ストアでだけ押さない文字)に当たれば止める
 * - checkbox: チェックの欄
 * - saveDraft: 文字がちょうど「下書きとして保存する」のボタン(--save を付けたときだけ)。「保存」だけを押さない文字から外し、送信・審査・公開・削除は押さない
 * - deleteImage: 画像の枠の中で印(data-loc-store-delete)を付けた、aria-label が「画像を削除」で始まるボタン(--replace を付けたときだけ)。
 *   「削除」だけを押さない文字から外し、保存・送信・審査・公開は押さない
 * - confirmDelete: 見出しが「画像を削除」の確かめのダイアログの中の、文字がちょうど「削除」のボタン
 *   (--replace で、ターミナルで人が y と答えたときだけ)。「削除」だけを押さない文字から外す
 * - combobox: 選ぶ欄(role=combobox)。一覧を開くだけ
 * - option: 一覧の選択肢(role=option)
 * - switch: スイッチ(role=switch)
 */
async function safeClick(
  locator: Locator,
  context: string,
  kind: "checkbox" | "saveDraft" | "deleteImage" | "confirmDelete" | "combobox" | "option" | "switch",
) {
  const labels = await locator.evaluate(
    (el, [kind, saveText]) => {
      if (kind === "checkbox") {
        if (!(el instanceof HTMLInputElement) || el.type !== "checkbox") throw new Error("チェックの欄のほかは押しません");
        return [...[...(el.labels ?? [])].map((l) => l.textContent), ...(el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? null)];
      }
      if (kind === "combobox" || kind === "option" || kind === "switch") {
        if (el.getAttribute("role") !== kind) throw new Error(`role=${kind} の欄のほかは押しません`);
        return [];
      }
      if (kind === "confirmDelete") {
        const dialog = el.closest("[role='dialog'], [role='alertdialog'], [aria-modal='true'], dialog");
        const title = (dialog?.querySelector("h1, h2, h3, [role='heading']")?.textContent ?? "").replace(/\s+/g, "");
        const text = (el.textContent ?? "").replace(/\s+/g, "");
        if (!dialog || title !== "画像を削除" || text !== "削除" || !(el instanceof HTMLButtonElement || el.getAttribute("role") === "button")) {
          throw new Error("見出しが「画像を削除」のダイアログの「削除」のボタンのほかは押しません");
        }
        return [];
      }
      if (kind === "deleteImage") {
        if (!el.hasAttribute("data-loc-store-delete") || !(el.getAttribute("aria-label") ?? "").startsWith("画像を削除")) throw new Error("画像の枠の「画像を削除」のボタンのほかは押しません");
        return [];
      }
      const text = (el.textContent ?? "").replace(/\s+/g, "");
      if (!(el instanceof HTMLButtonElement || el.getAttribute("role") === "button") || text !== saveText.replace(/\s+/g, "")) throw new Error(`「${saveText}」のボタンのほかは押しません`);
      if (el instanceof HTMLButtonElement && el.disabled) throw new Error(`「${saveText}」のボタンが押せない状態です`);
      return [];
    },
    [kind, SAVE_DRAFT_TEXT] as const,
  );
  const allowed = kind === "saveDraft" ? "保存" : kind === "deleteImage" || kind === "confirmDelete" ? "削除" : null;
  const extra = STORE_FORBIDDEN_CLICK_SUBSTRINGS.filter((s) => s !== allowed);
  assertClickAllowed([...labels, ...(await locator.evaluate(collectClickLabels))], context, extra);
  await locator.click();
}

/** 画像の枠の「画像を削除 …」のボタンを押す(--replace を付けたときだけ。tools/lib/store-images.ts の deleteImages から呼ぶ) */
/**
 * 隠れているボタンを、マウスを載せて出す。大きさのある親に、内側から順に外へ 6 段まで載せる(マウスを載せるのはクリックではない)。
 * 出たら true。本物のダッシュボードでは、画像の入っている枠の「画像を削除」は載せると出て、空の枠では出ない
 */
export async function revealByHover(locator: Locator): Promise<boolean> {
  if (await locator.isVisible()) return true;
  const HOVER_ATTR = "data-loc-store-hover";
  const page = locator.page();
  const clear = () => page.locator(`[${HOVER_ATTR}]`).evaluateAll((els, attr) => els.forEach((e) => e.removeAttribute(attr)), HOVER_ATTR);
  await clear();
  const levels = await locator.evaluate((el, attr) => {
    let n = 0;
    for (let a = el.parentElement; a && n < 6; a = a.parentElement) {
      const r = a.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) a.setAttribute(attr, String(n++));
    }
    return n;
  }, HOVER_ATTR);
  for (let i = 0; i < levels && !(await locator.isVisible()); i++) {
    await page.locator(`[${HOVER_ATTR}="${i}"]`).hover({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
  }
  await clear();
  return locator.isVisible();
}

export async function clickDeleteImage(locator: Locator, context: string): Promise<void> {
  // 本物のダッシュボードでは、「画像を削除」はふだん見えず、画像にマウスを載せたときに出る。押すのは、見えてからだけ
  if (!(await revealByHover(locator))) {
    throw new Error(`画像にマウスを載せても「画像を削除」のボタンが出ませんでした。調べるための情報:\n${await describeHidden(locator)}`);
  }
  await safeClick(locator, context, "deleteImage");
}

/** 見えないボタンと、その外側 4 段の表示の状態(調べるため。文字は出さない) */
async function describeHidden(locator: Locator): Promise<string> {
  return locator.evaluate((el) => {
    const lines: string[] = [];
    let e: Element | null = el;
    for (let i = 0; e && i < 5; i++, e = e.parentElement) {
      const cs = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      const cls = typeof e.className === "string" ? e.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
      lines.push(
        `  ${i === 0 ? "ボタン" : `外側 ${i}`}: ${e.tagName.toLowerCase()}${cls ? "." + cls : ""} ` +
          `visibility=${cs.visibility} display=${cs.display} opacity=${cs.opacity} pointer-events=${cs.pointerEvents} ` +
          `大きさ=${Math.round(r.width)}x${Math.round(r.height)} 位置=${Math.round(r.left)},${Math.round(r.top)}`,
      );
    }
    lines.push(`  画面の大きさ=${innerWidth}x${innerHeight} スクロール=${Math.round(scrollY)}`);
    return lines.join("\n");
  });
}

/**
 * 「画像を削除」の確かめのダイアログが出ていれば、その「削除」を押す(押したら true)。出ていなければ何もしない(false)。
 * ダイアログ・ボタンがちょうど 1 つのときだけ押す
 */
export async function confirmDeleteDialog(page: Page): Promise<boolean> {
  const buttons = page
    .locator("[role='dialog'], [role='alertdialog'], [aria-modal='true'], dialog")
    .filter({ hasText: "画像を削除" })
    .locator("button, [role='button']")
    .filter({ hasText: /^\s*削除\s*$/ });
  const visible = [];
  for (const b of await buttons.all()) if (await b.isVisible()) visible.push(b);
  if (visible.length === 0) return false;
  if (visible.length > 1) throw new Error(`確かめのダイアログの「削除」のボタンが ${visible.length} つあります(1 つのときだけ押します)`);
  await safeClick(visible[0], "画像を削除の確かめ", "confirmDelete");
  return true;
}

/** 「下書きとして保存する」を押す(--save を付けたときだけ呼ぶ)。ボタンがちょうど 1 つでなければ押さない */
export async function saveDraft(page: Page): Promise<void> {
  const buttons = page.locator("button, [role='button']").filter({ hasText: SAVE_DRAFT_TEXT });
  const count = await buttons.count();
  if (count !== 1) throw new Error(`「${SAVE_DRAFT_TEXT}」のボタンが ${count} つあります(1 つのときだけ押します)`);
  await safeClick(buttons.first(), SAVE_DRAFT_TEXT, "saveDraft");
}

/** 保存していない変更があるか。「下書きとして保存する」がちょうど 1 つあり、押せる状態なら true(保存するものがあると押せる) */
export async function hasUnsaved(page: Page): Promise<boolean> {
  const buttons = page.locator("button, [role='button']").filter({ hasText: SAVE_DRAFT_TEXT });
  if ((await buttons.count()) !== 1) return false;
  const b = buttons.first();
  return !(await b.isDisabled().catch(() => true)) && (await b.getAttribute("aria-disabled").catch(() => null)) !== "true";
}

/**
 * 「下書きとして保存する」を押したあと、保存できたかを待つ。ダッシュボードは保存できるとボタンが押せなくなる(保存するものが無い)ので、
 * ボタンが押せなくなったら true。ms のうちに押せなくならなければ false(保存に失敗したか、まだ終わっていない)。ボタンが消えたときも false
 */
export async function waitSaved(page: Page, ms: number): Promise<boolean> {
  const buttons = page.locator("button, [role='button']").filter({ hasText: SAVE_DRAFT_TEXT });
  const deadline = Date.now() + ms;
  for (;;) {
    if ((await buttons.count()) === 1) {
      const b = buttons.first();
      if ((await b.isDisabled().catch(() => false)) || (await b.getAttribute("aria-disabled").catch(() => null)) === "true") return true;
    }
    if (Date.now() > deadline) return false;
    await page.waitForTimeout(300);
  }
}

/** 違う欄だけを入れる。入れられなかった欄は理由を返す(ほかの欄は続ける) */
export async function fillFields(page: Page, items: StoreItem[], statuses: FieldStatus[]): Promise<{ done: number; errors: string[] }> {
  let done = 0;
  const errors: string[] = [];
  for (const [i, item] of items.entries()) {
    if (statuses[i].state !== "diff") continue;
    const field = page.locator(`[${FIELD_ATTR}="${i}"]`);
    try {
      if (item.type === "checkbox") {
        // Enter を待つ間に人が直していることがあるので、押す直前に今のオン・オフを確かめる
        if ((await field.isChecked({ timeout: 5000 })) === item.value) continue;
        await safeClick(field, item.label, "checkbox");
      } else if (item.type === "switch") {
        if (((await field.getAttribute("aria-checked", { timeout: 5000 })) === "true") === item.value) continue;
        await safeClick(field, item.label, "switch");
      } else if (item.type === "select") {
        await chooseOption(page, field, page.locator(`[${LIST_ATTR}="${i}"]`), item.label, item.value);
      } else {
        await field.fill(item.value, { timeout: 5000 });
        // 公式 URL のように候補の一覧が出る欄は、同じ文字の候補があれば選ぶ(無ければ、入れた文字のまま)
        if (item.pick) await pickSuggestion(page, item.label, item.value);
      }
      done++;
    } catch (e) {
      errors.push(`${item.label}: ${(e as Error).message}`);
    }
  }
  return { done, errors };
}

/** 見えている選択肢(role=option)。一覧に印があればその中、無ければ画面の中 */
async function visibleOptions(page: Page, list: Locator): Promise<Locator[]> {
  const inList = (await list.count()) ? list.locator("[role='option']") : page.locator("[role='option']");
  const out: Locator[] = [];
  for (const o of await inList.all()) if (await o.isVisible()) out.push(o);
  if (out.length || !(await list.count())) return out;
  // 一覧の外(画面の上の層)に選択肢を出す作りもあるので、見つからなければ画面全体から探す
  for (const o of await page.locator("[role='option']").all()) if (await o.isVisible()) out.push(o);
  return out;
}

/** 選ぶ欄を開き、文字がちょうど同じ(無ければ、その文字で始まるものがただ 1 つ)の選択肢を選ぶ。無ければ閉じて止め、選択肢の名前を返す */
async function chooseOption(page: Page, box: Locator, list: Locator, label: string, value: string): Promise<void> {
  const norm = (t: string | null) => String(t ?? "").replace(/\s+/g, "");
  await safeClick(box, label, "combobox");
  let options: Locator[] = [];
  for (let t = 0; t < 10 && options.length === 0; t++) {
    await page.waitForTimeout(300);
    options = await visibleOptions(page, list);
  }
  // aria-disabled の選択肢は、分類の見出し(カテゴリの「仕事効率化」など)。押せないので、選ぶ候補から外す
  const all = await Promise.all(options.map(async (o) => ({ o, text: await o.textContent(), off: (await o.getAttribute("aria-disabled")) === "true" })));
  const heading = all.some((x) => x.off && norm(x.text) === norm(value));
  options = all.filter((x) => !x.off).map((x) => x.o);
  const texts = all.filter((x) => !x.off).map((x) => x.text);
  let idx = texts.findIndex((t) => norm(t) === norm(value));
  if (idx < 0) {
    const starts = texts.map((t, j) => (norm(t).startsWith(norm(value)) ? j : -1)).filter((j) => j >= 0);
    if (starts.length === 1) idx = starts[0];
  }
  if (idx < 0) {
    await page.keyboard.press("Escape");
    const names = texts.map((t) => String(t ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 30);
    if (heading) throw new Error(`「${value}」は分類の見出しで、選べません。listing.md を、次のどれかに直してください: ${names.join("・")}`);
    throw new Error(`「${value}」の選択肢がありません。listing.md を、次のどれかに直してください: ${names.join("・") || "(選択肢が出ませんでした)"}`);
  }
  await safeClick(options[idx], label, "option");
  await page.waitForTimeout(300);
  // 選んだ選択肢に aria-selected があればそれで、無ければ combobox の文字で確かめる
  const picked = await options[idx].getAttribute("aria-selected");
  const boxText = norm(await box.textContent());
  if (picked !== null ? picked !== "true" : !boxText.includes(norm(value)) && !boxText.includes(norm(texts[idx]))) {
    throw new Error(`「${value}」を選びましたが、欄が変わりませんでした`);
  }
}

/** 文字を入れたあと、候補の一覧に同じ文字のものがあれば選ぶ */
async function pickSuggestion(page: Page, label: string, value: string): Promise<void> {
  const norm = (t: string | null) => String(t ?? "").replace(/\s+/g, "");
  await page.waitForTimeout(800);
  const hits: Locator[] = [];
  for (const o of await page.locator("[role='option']").all()) {
    if ((await o.isVisible()) && norm(await o.textContent()) === norm(value)) hits.push(o);
  }
  if (hits.length === 1) await safeClick(hits[0], label, "option");
}

/**
 * --save で保存してよいか。入れた欄が 1 つ以上あり、入れるときに止まった欄が無く、
 * 最初の見分けで入れないと決めた欄(見つからない・2 つある・上限を超える)も無いときだけ
 */
export function canAutoSave(statuses: FieldStatus[], result: { done: number; errors: string[] }): boolean {
  return result.done > 0 && result.errors.length === 0 && statuses.every((s) => s.state === "same" || s.state === "diff");
}

export function describeStatus(item: StoreItem, s: FieldStatus): string {
  switch (s.state) {
    case "missing":
      return "欄が見つからない";
    case "many":
      return `欄が ${s.count} つある(入れない)`;
    case "long":
      return `上限 ${s.max} 字を超える(${(item.value as string).length} 字。入れない)`;
    case "same":
      return "同じ";
    case "diff":
      if (item.type === "checkbox") return `違う(${s.now ? "オン" : "オフ"} → ${item.value ? "オン" : "オフ"})`;
      if (item.type === "switch") return `違う(${s.now ? "はい" : "いいえ"} → ${item.value ? "はい" : "いいえ"})`;
      // 選ぶ欄は、今の選択(カテゴリ・言語の名前。欄の中身ではない)をそのまま出す
      if (item.type === "select") return `違う(今: ${s.now || "(未選択)"} → ${item.value})`;
      return `違う(${s.now} 字 → ${item.value.length} 字)`;
  }
}
