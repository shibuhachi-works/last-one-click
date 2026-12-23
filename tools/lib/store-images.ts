// 申請ヘルパーの Playwright 版(#240): ダッシュボードの「ストアの掲載情報」の画像の欄に、画像を入れる。
// - ファイルを選ぶ欄(input[type=file])に、ファイルを直接渡す(setInputFiles)。ボタンは押さない
// - どの欄がどの画像かは、欄のまわりの文字(見出し・「画像を削除 …」のラベル)で見分ける。見分けられない欄には入れない
// - 空いている枠にだけ入れる。古い画像を消すのは人(「削除」は押さない)
import { existsSync } from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { clickDeleteImage, confirmDeleteDialog, revealByHover } from "./store-fill.js";
import { STORE_LANGS, type ListingLang } from "./store-listing.js";

export const IMAGE_ATTR = "data-loc-store-image";
/** 枠の中の「画像を削除 …」のボタンに付ける印(--replace のときに押してよいのは、この印の付いたボタンだけ) */
export const DELETE_ATTR = "data-loc-store-delete";
/** 枠の中の、隠れている「画像を削除 …」に付ける印(マウスを載せて出るかを確かめる) */
const HIDDEN_ATTR = "data-loc-store-hidden-delete";

export type ImageKind = "icon" | "screenshot" | "promoSmall" | "marquee";

export const IMAGE_KIND_NAMES: Record<ImageKind, string> = {
  icon: "アイコン",
  screenshot: "スクリーンショット",
  promoSmall: "小さなプロモーション タイル",
  marquee: "マーキー プロモーション タイル",
};

/** 枠の数(ストアの決まり) */
export const IMAGE_SLOTS: Record<ImageKind, number> = { icon: 1, screenshot: 5, promoSmall: 1, marquee: 1 };

/**
 * 入れる画像。リポジトリの extension/ を基準にする(listing.md の「画像」と ASSETS.md のとおり)。
 * lang が "en"・"ko" のときは、スクリーンショットを extension/store/<言語>/ のものにする(#383)。
 * アイコン・プロモタイルは言語ごとに分けられないので、どの言語でも同じ(英語・韓国語のときは入れない。tools/store.ts の images --lang)
 */
export function storeImageFiles(extensionDir: string, lang: ListingLang = "ja"): Record<ImageKind, string[]> {
  const store = path.join(extensionDir, "store");
  const shots = lang === "ja" ? store : path.join(store, lang);
  const files: Record<ImageKind, string[]> = {
    icon: [path.join(extensionDir, "icons", "icon128.png")],
    screenshot: [1, 2, 3, 4, 5].map((n) => path.join(shots, `screenshot-${n}.png`)),
    promoSmall: [path.join(store, "promo-small.png")],
    marquee: [path.join(store, "marquee.png")],
  };
  for (const list of Object.values(files)) for (const f of list) if (!existsSync(f)) throw new Error(`画像がありません: ${f}`);
  return files;
}

/**
 * スクリーンショットの欄の区分(2026-12 のダッシュボード)。「ローカライズ版アセット」(選んでいる言語だけ)と
 * 「全言語向けアセット」(ローカライズ版が無い言語すべて)に、同じ種類の欄が 1 つずつある。区分の見出しが無い画面では null
 */
export type ImageScope = "localized" | "global";

/**
 * 入れる区分: 日本語・韓国語はその言語のローカライズ版(編集中の言語をその言語にした画面)、英語は全言語向け。
 * 全言語向けは、ローカライズ版の無い言語すべてに出るので、日本語・英語・韓国語以外の言語の人にも英語の画像が出る
 */
export function targetScope(lang: ListingLang): ImageScope {
  return STORE_LANGS[lang].images;
}

/**
 * 同じ種類の欄が区分ごとにあるときは、入れる区分の欄だけを残す。区分の見出しが無い種類(前の画面)は、そのまま残す。
 * 区分のある種類で、入れる区分の欄が無ければ、その種類は残さない(別の区分に入れないため。planImages で「欄が見つからない」になる)
 */
export function selectScope<T extends { kind: ImageKind | null; scope: ImageScope | null }>(fields: T[], want: ImageScope): T[] {
  const scoped = new Set(fields.filter((f) => f.scope !== null).map((f) => f.kind));
  return fields.filter((f) => !f.kind || !scoped.has(f.kind) || f.scope === want);
}

export type ImageField = {
  /** 欄の印(data-loc-store-image)の値 */
  mark: string;
  kind: ImageKind | null;
  /** 区分(ローカライズ版・全言語向け)。見出しが無ければ null */
  scope: ImageScope | null;
  /** 見分けた手がかり(まわりの文字の先頭。見分けられなかったときの調べ物用) */
  hint: string;
  accept: string;
  multiple: boolean;
  /** 同じ枠の中に今ある画像の数(「画像を削除 …」のボタンの数) */
  existing: number;
};

/**
 * 画像の欄を探して印を付け、どの画像の欄かを見分ける。読むだけ。
 * 欄から親をたどり、まわりの文字に種類の言葉が 1 種類だけ出る親のうち、いちばん外の親(別の種類の言葉が混ざる手前)を、その欄の枠とする
 */
export async function findImageFields(page: Page, scope: ImageScope = "global"): Promise<ImageField[]> {
  // 区分ごとに同じ種類の欄があるときは、入れる区分の欄だけを見る(もう一方の区分は数えず、押す印も付けない)
  const scanned = selectScope(await scanImageFields(page), scope);
  // 隠れている「画像を削除」は、マウスを載せて出れば画像が入っている(数えて、押してよい印を付ける)。出なければ空の枠
  // 同じ種類の欄が 2 つ以上あると、枠を共有して印が上書きされることがある。その種類はどのみち入れない(planImages)ので確かめない
  const kindCount = new Map<ImageKind | null, number>();
  for (const f of scanned) kindCount.set(f.kind, (kindCount.get(f.kind) ?? 0) + 1);
  for (const f of scanned) {
    if (!f.kind || (kindCount.get(f.kind) ?? 0) > 1) continue;
    const buttons = page.locator(`[${HIDDEN_ATTR}="${f.mark}"]`);
    const count = Math.min(f.hidden, await buttons.count());
    for (let j = 0; j < count; j++) {
      const button = buttons.nth(j);
      if (await revealByHover(button)) {
        await button.evaluate((e, [attr, mark]) => e.setAttribute(attr, mark), [DELETE_ATTR, f.mark] as const);
        f.existing++;
      }
    }
  }
  return scanned.map(({ hidden: _hidden, ...f }) => f);
}

function scanImageFields(page: Page): Promise<(ImageField & { hidden: number })[]> {
  // ページ側で動く。tsx が名前付きの関数に __name を足すとページ側で動かないので、中では関数に名前を付けない
  return page.evaluate(([attr, deleteAttr, hiddenAttr]) => {
    const kinds: [string, RegExp][] = [
      ["marquee", /マーキー/],
      ["promoSmall", /(小さ[いな]|[（(]小[)）]).{0,20}タイル|タイル.{0,4}[（(]小[)）]/],
      ["screenshot", /スクリーンショット/],
      ["icon", /アイコン/],
    ];
    document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
    document.querySelectorAll(`[${deleteAttr}]`).forEach((e) => e.removeAttribute(deleteAttr));
    document.querySelectorAll(`[${hiddenAttr}]`).forEach((e) => e.removeAttribute(hiddenAttr));
    return [...document.querySelectorAll<HTMLInputElement>("input[type='file']")].map((input, i) => {
      input.setAttribute(attr, String(i));
      let kind: string | null = null;
      let hint = "";
      let existing = 0;
      let hidden = 0;
      let block: Element | null = null;
      // 種類の言葉が 1 種類だけ出るうちは、さらに外の親までたどる(「ここにアイコンをドロップ」のように、欄のすぐそばに
      // 種類の言葉があっても、今ある画像と「画像を削除 …」は外側にあるため)。別の種類の言葉が混ざる手前の親を枠とする
      for (let el = input.parentElement, depth = 0; el && depth < 10; el = el.parentElement, depth++) {
        const labels = [...el.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label") ?? "");
        const text = `${el.textContent ?? ""} ${labels.join(" ")}`.replace(/\s+/g, " ").trim();
        // マーキーの文字には「プロモーション タイル」も入るので、マーキーを先に見て、小さなタイルとは別に数える
        const hits = kinds.filter(([k, re]) => (k === "promoSmall" ? re.test(text.replace(/マーキー[^]{0,20}タイル/g, "")) : re.test(text)));
        if (hits.length === 0) continue;
        if (hits.length > 1 || (kind !== null && hits[0][0] !== kind)) {
          if (kind === null) hint = text.slice(0, 60);
          break;
        }
        kind = hits[0][0];
        hint = text.slice(0, 60);
        block = el;
      }
      // 画像の無い枠にも「画像を削除」が見えない形で残っている(本物のダッシュボード)。見えているものは数えて印を付け、
      // 隠れているものは別の印を付けて、あとでマウスを載せて出るかを確かめる
      if (kind && block) {
        block.querySelectorAll("[aria-label]").forEach((e) => {
          if (!(e.getAttribute("aria-label") ?? "").startsWith("画像を削除")) return;
          const cs = getComputedStyle(e);
          const r = e.getBoundingClientRect();
          if (cs.visibility !== "hidden" && cs.display !== "none" && r.width > 0 && r.height > 0) {
            e.setAttribute(deleteAttr, String(i));
            existing++;
          } else {
            e.setAttribute(hiddenAttr, String(i));
            hidden++;
          }
        });
      }
      // 区分: 枠から外へたどり、「ローカライズ版」「全言語向け」のどちらか一方だけが出る、いちばん近い親で決める(両方が出たら決めない)
      let scope: string | null = null;
      for (let el: Element | null = block, depth = 0; kind && el && depth < 10; el = el.parentElement, depth++) {
        const text = el.textContent ?? "";
        const local = /ローカライズ版/.test(text);
        const global = /全言語向け/.test(text);
        if (local && global) break;
        if (local || global) {
          scope = local ? "localized" : "global";
          break;
        }
      }
      return { mark: String(i), kind: kind as ImageField["kind"], scope: scope as ImageField["scope"], hint, accept: input.accept, multiple: input.multiple, existing, hidden };
    });
  }, [IMAGE_ATTR, DELETE_ATTR, HIDDEN_ATTR] as const);
}

const MIME_BY_EXT: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

/** ファイルの欄の accept(拡張子「.png」・MIME 型「image/png」・「image/*」の並び)が、このファイルを受け付けるか。指定が無ければ受け付ける */
export function acceptsFile(accept: string, file: string): boolean {
  const tokens = accept.split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 0) return true;
  const ext = path.extname(file).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  return tokens.some((t) => (t.startsWith(".") ? t === ext : t.endsWith("/*") ? Boolean(mime?.startsWith(t.slice(0, -1))) : t === mime));
}

export type ImagePlan = { kind: ImageKind; mark: string; files: string[] } | { kind: ImageKind; skip: string };

/** 種類ごとに、入れるか・入れない理由を決める */
export function planImages(fields: ImageField[], files: Record<ImageKind, string[]>, replace = false): ImagePlan[] {
  return (Object.keys(IMAGE_KIND_NAMES) as ImageKind[]).map((kind) => {
    const found = fields.filter((f) => f.kind === kind);
    if (found.length === 0) return { kind, skip: "欄が見つからない" };
    if (found.length > 1) return { kind, skip: `欄が ${found.length} つある(入れない)` };
    const f = found[0];
    const want = files[kind];
    const bad = want.find((p) => !acceptsFile(f.accept, p));
    if (bad) return { kind, skip: `欄が受け付けない形式(${f.accept})` };
    // --replace のときは、今ある画像を消してから入れるので、空きは枠の数そのもの
    const free = IMAGE_SLOTS[kind] - (replace ? 0 : f.existing);
    if (free < want.length) {
      return { kind, skip: `今 ${f.existing} 枚あり、空きが ${Math.max(free, 0)} 枠(${want.length} 枚入れるには、先に古い画像を画面で削除する)` };
    }
    return { kind, mark: f.mark, files: want };
  });
}

/**
 * 1 枚ずつ入れ、枠の画像が増えるのを待つ(順番を保つため。入れるたびに欄が作り直されることがあるので、毎回探し直す)。
 * 増えなければ止める
 */
export async function uploadImages(page: Page, kind: ImageKind, files: string[], timeoutMs = 60_000, scope: ImageScope = "global"): Promise<number> {
  let done = 0;
  for (const file of files) {
    const before = (await findImageFields(page, scope)).filter((f) => f.kind === kind);
    if (before.length !== 1) throw new Error(`${IMAGE_KIND_NAMES[kind]}の欄が見つからなくなりました`);
    // Enter を待つ間に人が画像を足していることがあるので、入れる直前にも空きを確かめる(空いている枠にだけ入れる)
    const free = IMAGE_SLOTS[kind] - before[0].existing;
    const left = files.length - done;
    if (free < left) throw new Error(`今 ${before[0].existing} 枚あり、空きが ${Math.max(free, 0)} 枠で、残りの ${left} 枚が入りません(先に古い画像を画面で削除する)`);
    await page.locator(`[${IMAGE_ATTR}="${before[0].mark}"]`).setInputFiles(file, { timeout: 5000 });
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const now = (await findImageFields(page, scope)).filter((f) => f.kind === kind);
      if (now.length === 1 && now[0].existing > before[0].existing) break;
      if (Date.now() > deadline) throw new Error(`${path.basename(file)} を入れたあと、画面の画像が増えませんでした(サイズや形式で断られた可能性があります。画面のメッセージを見てください)`);
      await page.waitForTimeout(500);
    }
    done++;
  }
  return done;
}

/** 「画像を削除」の確かめのダイアログが見えているか */
async function deleteDialogOpen(page: Page): Promise<boolean> {
  const dialogs = page.locator("[role='dialog'], [role='alertdialog'], [aria-modal='true'], dialog").filter({ hasText: "画像を削除" });
  for (const d of await dialogs.all()) if (await d.isVisible()) return true;
  return false;
}

/**
 * --replace のとき: その種類の枠の、今ある画像を全部消す。「画像を削除 …」のボタンを 1 つずつ押し、画像が減るのを待つ。
 * 確かめのダイアログ(見出し「画像を削除」)が出たら、confirmed(人がターミナルで y と答えた)のときだけ、その「削除」を押す。
 * confirmed でないとき・画像が減らないときは止める。押すのは store-fill.ts の safeClick だけ。
 * 消した画像は元に戻せない(ダイアログに「この操作は元に戻せません」と出る)
 */
export async function deleteImages(page: Page, kind: ImageKind, confirmed: boolean, timeoutMs = 30_000, scope: ImageScope = "global"): Promise<number> {
  let deleted = 0;
  for (let guard = 0; guard < IMAGE_SLOTS[kind] + 1; guard++) {
    const before = (await findImageFields(page, scope)).filter((f) => f.kind === kind);
    if (before.length !== 1) throw new Error(`${IMAGE_KIND_NAMES[kind]}の欄が見つからなくなりました`);
    if (before[0].existing === 0) return deleted;
    await clickDeleteImage(page.locator(`[${DELETE_ATTR}="${before[0].mark}"]`).first(), IMAGE_KIND_NAMES[kind]);
    const deadline = Date.now() + timeoutMs;
    let answered = false;
    for (;;) {
      if (Date.now() > deadline) throw new Error("「画像を削除」を押したあと、画面の画像が減りませんでした(画面を見てください)");
      // 確かめのダイアログが出ている間は、背後の画面にマウスを載せられず、数え直すと画像が無いように見える。
      // 先にダイアログを片付け(答えが y のときだけ「削除」を押す)、閉じてから数え直す
      if (await deleteDialogOpen(page)) {
        if (!confirmed) throw new Error("確かめのダイアログが出ました。消してよいとの答え(y)が無いので、押さずに止めます(画面で「キャンセル」を押してください)");
        if (!answered) answered = await confirmDeleteDialog(page);
        await page.waitForTimeout(500);
        continue;
      }
      const now = (await findImageFields(page, scope)).filter((f) => f.kind === kind);
      if (now.length === 1 && now[0].existing < before[0].existing) break;
      await page.waitForTimeout(500);
    }
    deleted++;
  }
  throw new Error(`${IMAGE_KIND_NAMES[kind]}の画像が、枠の数より多く残っています`);
}
