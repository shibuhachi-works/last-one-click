// 申請ヘルパーの Playwright 版(#240): ツールがダッシュボードを動かしている間、画面の右下に帯を出す。
// - お願いの表示。人の操作は止められない(止めるとツールのクリックも止まる)
// - 帯はマウスの操作を通す(pointer-events: none)。ツールがボタンを押す・画像にマウスを載せる邪魔をしない
// - 帯の文には、欄の見分けに使う言葉(画像の種類の名前・「画像を削除」・欄の見出し)を入れない
// - ページを読み込み直すと消えるので、出すたびに作り直す
import type { Page } from "playwright";

export const BANNER_ID = "loc-store-banner";

export type BannerState = "working" | "done" | "stopped";

const COLORS: Record<BannerState, string> = { working: "#1a73e8", done: "#188038", stopped: "#d93025" };

/** 帯を出す(無ければ作り、あれば文と色を変える)。出せなくても、ツールの動きは止めない */
export async function showBanner(page: Page, state: BannerState, text: string): Promise<void> {
  await page
    .evaluate(
      ([id, color, text]) => {
        let el = document.getElementById(id);
        if (!el) {
          el = document.createElement("div");
          el.id = id;
          el.setAttribute("role", "status");
          document.documentElement.append(el);
        }
        el.setAttribute(
          "style",
          [
            "position:fixed",
            "right:16px",
            "bottom:16px",
            "z-index:2147483647",
            "max-width:min(420px,90vw)",
            "padding:12px 16px",
            "border-radius:8px",
            "box-shadow:0 4px 16px rgba(0,0,0,.25)",
            "font:14px/1.5 sans-serif",
            "color:#fff",
            `background:${color}`,
            "pointer-events:none",
            "white-space:pre-line",
          ].join(";"),
        );
        el.textContent = `Last One Click 申請ヘルパー\n${text}`;
      },
      [BANNER_ID, COLORS[state], text] as const,
    )
    .catch(() => {});
}

/** 帯を消す */
export async function hideBanner(page: Page): Promise<void> {
  await page.evaluate((id) => document.getElementById(id)?.remove(), BANNER_ID).catch(() => {});
}

export const BANNER_TEXT = {
  working: (step: string) => `入力中です。終わるまで、この画面を操作しないでください。\n${step}`,
  done: "終わりました。中身を確かめて、自分で「下書きとして保存する」を押してください。",
  saved: "終わりました。「下書きとして保存する」を押しました。画面で確かめてください。",
  stopped: "止まりました(入れられなかったものがあります)。ターミナルを見てください。",
} as const;
