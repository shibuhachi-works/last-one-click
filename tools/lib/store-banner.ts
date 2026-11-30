// 申請ヘルパーの Playwright 版(#240): ツールがダッシュボードを動かしている間、画面の右下に帯を出す。
// - お願いの表示。人の操作は止められない(止めるとツールのクリックも止まる)
// - 帯はマウスの操作を通す(pointer-events: none)。ツールがボタンを押す・画像にマウスを載せる邪魔をしない
//   (人が押す「たたむ」「閉じる」の小さなボタンだけは、マウスの操作を受ける)
// - 帯の文には、欄の見分けに使う言葉(画像の種類の名前・「画像を削除」・欄の見出し)を入れない
// - ページを読み込み直すと消えるので、出すたびに作り直す
import type { Page } from "playwright";

export const BANNER_ID = "loc-store-banner";

export type BannerState = "working" | "done" | "stopped";

const COLORS: Record<BannerState, string> = { working: "#1a73e8", done: "#188038", stopped: "#d93025" };

/**
 * 帯を出す(無ければ作り、あれば文と色を変える)。出せなくても、ツールの動きは止めない。
 * 帯の右上に、人が押す「たたむ」「閉じる」を置く(このボタンだけマウスの操作を受ける。ツールは押さない)
 * - たたむ: 見出しの 1 行だけにする(「ひらく」で戻す)。たたんだままで、文と色は変わる
 * - 閉じる: 帯を消す。同じ状態(入力中・終わった・止まった)の間は出さず、状態が変わるとまた出す(止まったことを見逃さないため)
 */
export async function showBanner(page: Page, state: BannerState, text: string): Promise<void> {
  await page
    .evaluate(
      ([id, state, color, text]) => {
        const root = document.documentElement;
        if (root.dataset.locBannerClosed === state) {
          document.getElementById(id)?.remove();
          return;
        }
        delete root.dataset.locBannerClosed;
        let el = document.getElementById(id);
        if (!el) {
          el = document.createElement("div");
          el.id = id;
          el.setAttribute("role", "status");
          const head = document.createElement("div");
          head.setAttribute("style", "display:flex;align-items:center;gap:8px");
          const title = document.createElement("span");
          title.textContent = "Last One Click 申請ヘルパー";
          title.setAttribute("style", "flex:1");
          head.append(title);
          for (const [name, label] of [["fold", "帯をたたむ"], ["close", "帯を閉じる"]]) {
            const b = document.createElement("button");
            b.type = "button";
            b.dataset.locBanner = name;
            b.setAttribute("aria-label", label);
            b.setAttribute(
              "style",
              "pointer-events:auto;cursor:pointer;border:1px solid rgba(255,255,255,.7);border-radius:4px;background:transparent;color:#fff;font:12px/1.4 sans-serif;padding:1px 8px",
            );
            head.append(b);
          }
          const body = document.createElement("div");
          body.dataset.locBanner = "body";
          el.append(head, body);
          el.addEventListener("click", (e) => {
            const name = (e.target as HTMLElement).dataset?.locBanner;
            if (name === "close") {
              root.dataset.locBannerClosed = el!.dataset.state ?? "";
              el!.remove();
            } else if (name === "fold") {
              if (root.dataset.locBannerFolded) delete root.dataset.locBannerFolded;
              else root.dataset.locBannerFolded = "1";
              const folded = Boolean(root.dataset.locBannerFolded);
              (el!.querySelector("[data-loc-banner='body']") as HTMLElement).hidden = folded;
              (el!.querySelector("[data-loc-banner='fold']") as HTMLElement).textContent = folded ? "ひらく" : "たたむ";
            }
          });
          root.append(el);
        }
        el.dataset.state = state;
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
        const folded = Boolean(root.dataset.locBannerFolded);
        const body = el.querySelector("[data-loc-banner='body']") as HTMLElement;
        body.textContent = text;
        body.hidden = folded;
        (el.querySelector("[data-loc-banner='fold']") as HTMLElement).textContent = folded ? "ひらく" : "たたむ";
        (el.querySelector("[data-loc-banner='close']") as HTMLElement).textContent = "閉じる";
      },
      [BANNER_ID, state, COLORS[state], text] as const,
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
