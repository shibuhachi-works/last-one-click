// 申請ヘルパーの Playwright 版(#240): ダッシュボードの欄に掲載内容を入れる。
// - 入れるのは文字の欄とチェックだけ。「下書きとして保存する」「審査のため送信」は押さない(押すのは人)
// - 欄は、見出し(ラベル)の先頭の文字で探す。見つからない・2 つ以上ある・上限より長いときは入れない
// - 文字は locator.fill(人が打ったときと同じく input が届く)。チェックは safeClick で、押さない文字に当たれば押さない
// - 欄の中身は返さない(字数とオン・オフだけ)
import type { Locator, Page } from "playwright";
import { collectClickLabels } from "../../shared/click-labels.js";
import { STORE_FORBIDDEN_CLICK_SUBSTRINGS, assertClickAllowed } from "../../shared/forbidden-click.js";
import type { StoreItem, StorePage } from "./store-listing.js";

export const FIELD_ATTR = "data-loc-store-field";

export type FieldStatus =
  | { state: "missing" }
  | { state: "many"; count: number }
  | { state: "long"; max: number }
  | { state: "same" }
  | { state: "diff"; now: number | boolean };

/** 画面の見出し(h2)から、どの画面かを見分ける。URL の形はアカウントや画面の開き方で変わるため */
export async function detectPage(page: Page): Promise<StorePage | null> {
  const heads = await page.evaluate(() => [...document.querySelectorAll("h2, [role='heading']")].map((h) => (h.textContent ?? "").trim()));
  if (heads.includes("ストアの掲載情報")) return "listing";
  if (heads.includes("プライバシー")) return "privacy";
  return null;
}

/** 欄を探して印(data-loc-store-field)を付け、欄ごとの状態を返す。読むだけ */
export function markFields(page: Page, items: StoreItem[]): Promise<FieldStatus[]> {
  // ページ側で動く。tsx が名前付きの関数に __name を足すとページ側で動かないので、中では関数に名前を付けない
  return page.evaluate(
    ([items, attr]) => {
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      return items.map((item, i) => {
        const sel = item.type === "checkbox" ? "input[type='checkbox']" : "textarea, input:not([type]), input[type='text'], input[type='url']";
        const key = item.label.replace(/\s+/g, "");
        const found = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(sel)].filter((el) => {
          const parts: (string | null | undefined)[] = [el.getAttribute("aria-label")];
          for (const id of (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) parts.push(document.getElementById(id)?.textContent);
          for (const l of el.labels ?? []) parts.push(l.textContent);
          return parts.some((p) => String(p ?? "").replace(/\s+/g, "").startsWith(key) && key !== "");
        });
        if (found.length === 0) return { state: "missing" as const };
        if (found.length > 1) return { state: "many" as const, count: found.length };
        const el = found[0];
        if (item.type === "text" && el.maxLength > 0 && item.value.length > el.maxLength) return { state: "long" as const, max: el.maxLength };
        el.setAttribute(attr, String(i));
        if (item.type === "checkbox") {
          const now = (el as HTMLInputElement).checked;
          return now === item.value ? { state: "same" as const } : { state: "diff" as const, now };
        }
        const now = el.value.replace(/\r\n/g, "\n");
        return now === item.value ? { state: "same" as const } : { state: "diff" as const, now: now.length };
      });
    },
    [items, FIELD_ATTR] as const,
  );
}

/** チェックの欄だけを押す。押さない文字(shared/forbidden-click.ts と、ストアでだけ押さない文字)に当たれば止める */
async function safeClick(locator: Locator, context: string) {
  const labels = await locator.evaluate((el) => {
    if (!(el instanceof HTMLInputElement) || el.type !== "checkbox") throw new Error("チェックの欄のほかは押しません");
    return [...[...(el.labels ?? [])].map((l) => l.textContent), ...(el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? null)];
  });
  assertClickAllowed([...labels, ...(await locator.evaluate(collectClickLabels))], context, STORE_FORBIDDEN_CLICK_SUBSTRINGS);
  await locator.click();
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
        await safeClick(field, item.label);
      } else {
        await field.fill(item.value, { timeout: 5000 });
      }
      done++;
    } catch (e) {
      errors.push(`${item.label}: ${(e as Error).message}`);
    }
  }
  return { done, errors };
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
      return item.type === "checkbox"
        ? `違う(${s.now ? "オン" : "オフ"} → ${item.value ? "オン" : "オフ"})`
        : `違う(${s.now} 字 → ${item.value.length} 字)`;
  }
}
