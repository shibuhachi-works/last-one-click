// 日本語以外のストア掲載用の画像を作る: npm run screenshots:en・npm run screenshots:ko(先に npm run build)。日本語の screenshots.mjs の英語・韓国語版で、store/<言語>/ に書き出す
//   screenshot-1.png  1280x800  ポップアップ(入力例つき。ポップアップの言葉は _locales/<言語>/messages.json から)
//   screenshot-2.png  1280x800  見出し + SNS の投稿画面(1 つの md から 5 つの SNS へ)
//   screenshot-3.png  1280x800  見出し + 画面(公開ボタンは押さない)
//   screenshot-4..5.png 1280x800 図(しくみ / 触るもの・触らないもの。store/<言語>/diagram-*.svg から)
// 画像に入れる言葉は、下の TEXTS に言語ごとに書く
// 小さなプロモタイル・マーキーは作らない。ストアではタイルを言語ごとに分けられず、日本語のもの(screenshots.mjs)が全言語で出る
// 日本語以外のユーザーは note を知らないことが多いので、SNS を先に見せ、note は「日本のブログのサイト」と短く添える。
// 文言にサービス名を並べない(ストアの審査でキーワードの詰め込みとみなされる。listing.md の注意)
// リポジトリ直下の Playwright を使う(先に直下で npm ci && npx playwright install chromium)。
// note の画面そのものは、実機でしか撮れない(人の作業)。
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const storeDir = path.dirname(new URL(import.meta.url).pathname);
const TEXTS = {
  en: {
    font: "Noto Sans CJK JP",
    mono: "Noto Sans Mono CJK JP",
    tag: "The last one click is yours.",
    popup: {
      side: `<h2>Pick one Markdown file.<br>Get your post drafts<br>filled in.</h2>
      <p>Captions, titles, tags and post settings go into<br>the post screens of the sites you use,<br>and into note, a Japanese blogging platform.</p>
      <p>No more copying, pasting and retyping<br>for every post.</p>
      <p><b>It never presses Post.</b><br>The last click is always yours.</p>`,
      md: "---\ntitle: How I kept writing one post a week\nhashtags: [indiedev, writing, habits]\nmagazine: Dev diary\n---\n\n## Why I automated everything up to the draft\n\nI write it, the extension lays it out, I press Post.\n\n- Pick an .md file → the draft is ready\n- Press Post yourself",
      title: "How I kept writing one post a week",
      hashtags: "indiedev, writing, habits",
      magazine: "Dev diary",
      picked: "Received: md file: 2026-10-28-weekly-post.md / Header image: thumbnail.png / Body images: 2",
    },
    sns: {
      tag: "Social posts",
      h1: "One .md file,<br>five post screens.",
      sub: "Open it on a post screen, and it fills in the caption<br>and settings (tags, visibility and more) from your .md file.<br>You choose the video and press Post.",
      screen: "post screen",
      press: "you press it",
      cards: ["Three make-ahead dishes in 15 minutes. #cooking", "Weekend meal prep: three dishes in 15 minutes", "3 make-ahead dishes in 15 minutes #Shorts", "Weekend meal prep, 3 dishes #cooking #mealprep", "3 make-ahead dishes in 15 minutes #cooking"],
      md: ["Weekend cooking video", '"Three make-ahead dishes in…"', '"Weekend meal prep: three…"', '"3 make-ahead dishes in 15…"', "[cooking, meal prep]", '"Weekend meal prep, 3 dishes…"', '"3 make-ahead dishes in 15…"'],
    },
    last: {
      h1: "The last click<br>is always yours.",
      sub: "It builds everything up to the draft.<br>By design, it never presses post or publish buttons.<br>Check it, then make the last click yourself.",
      banner: "✅ Filled in the post screen.<br>Check everything, then press Post yourself.",
      close: "Close",
    },
  },
  // SNS の画面は日本語か英語の表示のときだけ入れられるので、投稿のボタンの名前は韓国語版でも英語のままにする
  ko: {
    font: "Noto Sans CJK KR",
    mono: "Noto Sans Mono CJK KR",
    tag: "마지막 클릭은 당신의 몫입니다.",
    popup: {
      side: `<h2>Markdown 파일을 넣으면<br>게시 초안이<br>채워집니다.</h2>
      <p>본문, 제목, 태그, 게시 설정을<br>사용 중인 사이트의 게시 화면과<br>일본 블로그 서비스 note에 넣어 줍니다.</p>
      <p>게시할 때마다 복사하고 붙여 넣고<br>다시 입력할 필요가 없습니다.</p>
      <p><b>게시 버튼은 절대 누르지 않습니다.</b><br>마지막 클릭은 언제나 당신의 몫입니다.</p>`,
      md: "---\ntitle: 일주일에 한 편씩 계속 쓰는 방법\nhashtags: [개인개발, 글쓰기, 습관]\nmagazine: 개발 일기\n---\n\n## 초안까지 자동화한 이유\n\n글은 내가 쓰고, 배치는 확장이 하고, 게시는 내가 누릅니다.\n\n- md 파일을 고르면 초안 완성\n- 게시는 직접 누르기",
      title: "일주일에 한 편씩 계속 쓰는 방법",
      hashtags: "개인개발, 글쓰기, 습관",
      magazine: "개발 일기",
      picked: "받은 파일: md 파일: 2026-10-28-weekly-post.md / 대표 이미지: thumbnail.png / 본문 이미지: 2장",
    },
    sns: {
      tag: "SNS 게시물",
      h1: "md 파일 하나로<br>다섯 곳의 게시 화면에.",
      sub: "게시 화면에서 확장을 열면, md 파일에 적은<br>본문과 설정(태그, 공개 범위 등)을 넣어 줍니다.<br>동영상 선택과 게시는 직접 합니다.",
      screen: "게시 화면",
      press: "직접 누르기",
      cards: ["15분 만에 만드는 밑반찬 세 가지. #요리", "주말 밑반찬 준비: 15분에 세 가지", "15분 만에 밑반찬 3가지 #Shorts", "주말 밑반찬 3가지 #요리 #밑반찬", "15분 만에 밑반찬 3가지 #요리"],
      md: ["주말 요리 동영상", '"15분 만에 만드는 밑반찬…"', '"주말 밑반찬 준비: 15분에…"', '"15분 만에 밑반찬 3가지…"', "[요리, 밑반찬]", '"주말 밑반찬 3가지 #요리…"', '"15분 만에 밑반찬 3가지…"'],
    },
    last: {
      h1: "마지막 클릭은<br>언제나 당신의 몫.",
      sub: "초안까지는 확장이 만듭니다.<br>게시·공개 버튼은 절대 누르지 않도록 설계했습니다.<br>내용을 확인하고, 마지막 클릭은 직접 하세요.",
      banner: "✅ 게시 화면에 입력했습니다.<br>내용을 확인한 뒤 직접 게시해 주세요.",
      close: "닫기",
    },
  },
};
const lang = process.argv[2];
const T = TEXTS[lang];
if (!T) throw new Error(`言語を ${Object.keys(TEXTS).join(" か ")} で指定してください(例: node store/screenshots-lang.mjs ko)`);
const dir = path.join(storeDir, lang);
const dist = path.resolve(storeDir, "../dist");
// ポップアップのいちばん下の版(popup.js が manifest から入れる。ここでは同じ値を直接入れる)
const VERSION = JSON.parse(readFileSync(path.resolve(storeDir, "../manifest.json"), "utf8")).version;
// ポップアップの、その言語の言葉(popup.js の localizePage と同じく、data-i18n* の付いた要素に入れる)
const MESSAGES = JSON.parse(readFileSync(path.resolve(storeDir, `../_locales/${lang}/messages.json`), "utf8"));
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {});
mkdirSync(dir, { recursive: true });

// 「入れる先」の並び(popup.js が作る。ここでは同じ並びを直接入れる。note を選んだ状態。並びは shared/sns-services.ts と同じ)
const DESTS = ["note", "X", "Threads", "YouTube", "Instagram", "TikTok"];
const PICKER = '<div id="dest-picker" class="dest-picker" role="group" aria-label="入れる先" data-i18n-aria-label="popup_dest_head"></div>';
function popupHtml() {
  const html = readFileSync(path.join(dist, "popup.html"), "utf8").replace('<script src="popup.js"></script>', "").replace(">v</button>", `>v${VERSION}</button>`);
  if (!html.includes(PICKER)) throw new Error("popup.html に「入れる先」の並び(#dest-picker)が見つかりません");
  const buttons = DESTS.map((d, i) => `<button type="button" class="dest" aria-pressed="${i === 0}">${d}</button>`).join("");
  return html.replace(PICKER, PICKER.replace("></div>", `>${buttons}</div>`));
}

// 1) ポップアップ。popup.js は chrome.* が無いと動かないので読み込まず、静的な HTML に例を入れて撮る
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const html = popupHtml();
  // popup.css の body 向けの指定を .popup(模した枠)に当てる
  const popupCss = readFileSync(path.join(dist, "popup.css"), "utf8").replace(/\bbody\b/g, ".popup");
  await page.setContent(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${popupCss}</style><style>
    html,body{height:100%} body{margin:0;background:linear-gradient(135deg,#e9f8f4,#f6f7f9);display:flex;align-items:center;justify-content:center;gap:48px;padding:0}
    .popup{width:440px;background:#fff;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.15)}
    .side{max-width:520px;color:#1f2d2a} .side h2{font:700 34px/1.3 system-ui,sans-serif;margin:0 0 14px} .side p{font:17px/1.7 system-ui,sans-serif;margin:0 0 10px;color:#3a4a46}
    .side .tag{display:inline-block;background:#41c9b4;color:#fff;border-radius:999px;padding:4px 12px;font:700 13px system-ui,sans-serif;margin-bottom:14px}
  </style></head><body>
    <div class="side"><span class="tag">${T.tag}</span>${T.popup.side}</div>
    <div class="popup">${html.replace(/^[\s\S]*<body>/, "").replace(/<\/body>[\s\S]*$/, "")}</div>
  </body></html>`);
  // md ファイルを読み込んだ直後の状態を作る(textarea は確認用の readonly なので value を直接入れる)
  await page.evaluate(({ messages, text, lang }) => {
    const msg = (key) => messages[key]?.message ?? "";
    document.documentElement.lang = lang;
    for (const el of document.querySelectorAll("[data-i18n]")) {
      const lines = msg(el.getAttribute("data-i18n")).split("\n");
      el.replaceChildren(...lines.flatMap((line, i) => (i === 0 ? [line] : [document.createElement("br"), line])));
    }
    for (const [data, attr] of [["data-i18n-title", "title"], ["data-i18n-placeholder", "placeholder"], ["data-i18n-aria-label", "aria-label"]]) {
      for (const el of document.querySelectorAll(`[${data}]`)) el.setAttribute(attr, msg(el.getAttribute(data)));
    }
    document.querySelectorAll("details").forEach((d) => (d.open = false));
    // 1280x800 に収めるため、確認用の欄を低くし、ポップアップ専用の注意書きと読み込みの案内は出さない
    // md はファイルで入れた場面なので、「md を貼り付ける」(普段はたたんである)も出さない
    document.querySelector("#paste-fold").hidden = true;
    const ta = document.querySelector("#markdown");
    ta.style.minHeight = "72px";
    ta.style.height = "72px";
    ta.value = text.md;
    document.querySelector("#markdown-box").hidden = false;
    document.querySelector("#fields").hidden = false;
    document.querySelector("#title").value = text.title;
    document.querySelector("#hashtags").value = text.hashtags;
    document.querySelector("#magazine").value = text.magazine;
    // ② の短い一覧(ポップアップでは popup.js が欄の値から作る。ここでは同じ形を直接入れる)
    const summary = document.querySelector("#fields-summary");
    if (summary) {
      for (const [k, v] of [[msg("popup_field_title"), text.title], [msg("popup_field_hashtags"), text.hashtags], [msg("popup_field_magazine"), text.magazine], [msg("popup_field_price"), msg("popup_field_none")]]) {
        const dt = document.createElement("dt");
        dt.textContent = k;
        const dd = document.createElement("dd");
        dd.textContent = v;
        summary.append(dt, dd);
      }
    }
    const picked = document.querySelector("#picked");
    picked.hidden = false;
    picked.textContent = text.picked;
    const opts = document.querySelector("#article-options-on");
    if (opts) opts.textContent = `(${msg("popup_opt_toc")})`;
    // 記事の最後のリンクとハッシュタグのチェックは、既定でチェックあり
    const credit = document.querySelector("#credit-link");
    if (credit) credit.checked = true;
    document.querySelector("#status").hidden = true;
    // md を読み込んだあとなので、作成のボタンは押せる(popup.html では、md を入れる前の押せない状態で置いてある)
    document.querySelector("#submit")?.removeAttribute("disabled");
  }, { messages: MESSAGES, text: T.popup, lang });
  // ポップアップが画面の高さを超えたら、撮る前に気づけるようにする
  const h = await page.evaluate(() => document.querySelector(".popup").getBoundingClientRect().height);
  if (h > 780) throw new Error(`screenshot-1: ポップアップの高さ ${Math.round(h)}px が 1280x800 に収まりません`);
  writeFileSync(path.join(dir, "screenshot-1.png"), await page.screenshot({ type: "png" }));
  console.log(`store/${lang}/screenshot-1.png (1280x800)`);
  await page.close();
}

// 2) 3) と番号をそろえるため欠番(小さなプロモタイル・マーキーは日本語のものを全言語で使う)
// 3) 追加のスクリーンショット(1280x800、最大 5 枚)。Shazam のストア掲載のように「大きな見出し + 画面」で魅力を伝える。
//    note の画面そのものは撮れないので、拡張の実際の部品(バナー・ポップアップ)と文字なしの SVG 素材を組み合わせる。
const FONT = `"${T.font}","Hiragino Sans",system-ui,sans-serif`;
const BASE_CSS = `*{box-sizing:border-box}html,body{margin:0;width:1280px;height:800px;overflow:hidden;font-family:${FONT}}
  .teal{background:linear-gradient(135deg,#1f6f62,#2a9d8b);color:#fff}.light{background:linear-gradient(135deg,#e9f8f4,#f6f7f9);color:#1f2d2a}
  .tag{display:inline-block;border-radius:999px;padding:6px 14px;font:700 14px/1 ${FONT};letter-spacing:.02em;margin-bottom:18px}
  .teal .tag{background:rgba(255,255,255,.16);color:#fff}.light .tag{background:#41c9b4;color:#fff}
  h1{margin:0 0 16px;font-weight:800;font-size:52px;line-height:1.3;letter-spacing:-.5px}
  .sub{font-size:21px;line-height:1.75;margin:0;opacity:.92}.light .sub{color:#3a4a46}
  .banner{position:absolute;max-width:400px;padding:14px 16px;border-radius:12px;background:#1f9d7a;color:#fff;font-size:15px;line-height:1.6;box-shadow:0 10px 30px rgba(0,0,0,.28)}
  .banner b{display:block;margin-bottom:4px}.banner .x{display:block;text-align:right;margin-top:6px;opacity:.8;font-size:14px}`;
async function slide(name, cls, body, css = "", preCss = "") {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  // preCss(ポップアップの CSS など)は BASE_CSS より前に置き、見出しの指定が負けないようにする
  await page.setContent(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>${preCss}${BASE_CSS}${css}</style></head><body class="${cls}">${body}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(path.join(dir, name + ".png"), await page.screenshot({ type: "png" }));
  console.log(`store/${lang}/${name}.png (1280x800)`);
  await page.close();
}
const bannerHtml = (kind, text) =>
  `<div class="banner" style="background:${kind === "ok" ? "#1f9d7a" : "#c27c0e"}"><b>Last One Click for note</b>${text}<span class="x">${T.last.close}</span></div>`;

// screenshot-3: 最後のワンクリックは、あなたの手で(マーキーの素材を背景なしで使い、本物のバナーを重ねる)
{
  const art = readFileSync(path.join(storeDir, "marquee.svg"), "utf8")
    .replace(/<rect width="1400" height="560" rx="0" fill="url\(#bg\)"\/>/, "")
    .replace(/<circle cx="292" cy="267" r="227" fill="#fff" opacity="\.04"\/>/, "");
  await slide(
    "screenshot-3",
    "teal",
    `<div style="position:absolute;left:72px;top:64px;width:600px"><span class="tag">${T.tag}</span>
       <h1>${T.last.h1}</h1>
       <p class="sub" style="font-size:19px">${T.last.sub}</p></div>
     <div style="position:absolute;left:520px;top:220px;width:760px;height:580px;overflow:hidden">
       <div style="position:absolute;left:-160px;top:-10px;width:1150px;height:460px">${art.replace('width="1400" height="560"', 'width="1150" height="460"')}</div>
     </div>
     ${bannerHtml("ok", T.last.banner).replace("Last One Click for note", "Last One Click").replace('class="banner"', 'class="banner" style="right:56px;bottom:56px;max-width:420px;"')}`,
  );
}

// screenshot-2: 1 つの md から、5 つの SNS の投稿画面へ(md の見本 + 投稿画面を模したカード)。
//   各サービスの画面そのものは写さない(ロゴ・本物の画面は使わない)。色は知らせ(バナー)の色(shared/sns-*.ts の color)と同じ。
//   見本の文は中立な題材(週末の料理の動画)にする
{
  const SNS = [
    ["X", "#0f1419", T.sns.cards[0], "Post"],
    ["Threads", "#101010", T.sns.cards[1], "Post"],
    ["YouTube", "#ff0000", T.sns.cards[2], "Publish"],
    ["Instagram", "linear-gradient(90deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)", T.sns.cards[3], "Share"],
    ["TikTok", "linear-gradient(90deg,#25f4ee,#fe2c55)", T.sns.cards[4], "Post"],
  ];
  const md = [
    ["---", ""],
    ["title", T.sns.md[0]],
    ["x", T.sns.md[1]],
    ["threads", T.sns.md[2]],
    ["youtube_title", T.sns.md[3]],
    ["youtube_tags", T.sns.md[4]],
    ["instagram", T.sns.md[5]],
    ["tiktok", T.sns.md[6]],
    ["---", ""],
  ]
    .map(([k, v]) => (v ? `<div><span class="k">${k}:</span> ${v}</div>` : `<div class="k">${k}</div>`))
    .join("");
  // カードは高さをそろえ、線(md → 各カード)の高さをここから決める
  const [CARD_TOP, CARD_H, CARD_GAP] = [56, 112, 22];
  const CARD_Y = SNS.map((_, i) => CARD_TOP + i * (CARD_H + CARD_GAP) + CARD_H / 2);
  const cards = SNS.map(
    ([name, color, text, post]) => `<div class="card"><div class="bar" style="background:${color}"></div>
      <div class="ch"><b>${name}</b><span>${T.sns.screen}</span></div>
      <div class="field"><span class="ok">✓</span>${text}</div>
      <div class="post"><span class="btn">${post}</span><small>${T.sns.press}</small></div></div>`,
  ).join("");
  await slide(
    "screenshot-2",
    "light",
    `<div style="position:absolute;left:64px;top:56px;width:560px"><span class="tag">${T.sns.tag}</span>
       <h1 style="font-size:40px">${T.sns.h1}</h1>
       <p class="sub" style="font-size:18px">${T.sns.sub}</p></div>
     <div class="md"><div class="fname">weekend-cooking.md</div>${md}</div>
     <svg style="position:absolute;left:0;top:0" width="1280" height="800" fill="none" stroke="#41c9b4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
       <circle cx="564" cy="560" r="6" fill="#41c9b4"/><path d="M564 560 H612 M612 ${CARD_Y[0]} V${CARD_Y[4]}"/>
       ${CARD_Y.map((y) => `<path d="M612 ${y} H648 M640 ${y - 6} L648 ${y} L640 ${y + 6}"/>`).join("")}
     </svg>
     <div class="cards">${cards}</div>`,
    `.md{position:absolute;left:64px;top:410px;width:500px;background:#fff;border-radius:14px;box-shadow:0 12px 36px rgba(0,0,0,.12);padding:16px 20px 18px;font:15px/1.75 "${T.mono}","${T.font}",monospace;color:#1f2d2a;white-space:nowrap;overflow:hidden}
     .md .fname{font:700 14px/1 ${FONT};color:#5d6b67;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid #e3ece9}
     .md .k{color:#1f6f62;font-weight:700}
     .cards{position:absolute;left:656px;top:${CARD_TOP}px;width:564px;display:flex;flex-direction:column;gap:${CARD_GAP}px}
     .card{position:relative;height:${CARD_H}px;background:#fff;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.10);padding:16px 16px 12px 22px;overflow:hidden}
     .card .bar{position:absolute;left:0;top:0;bottom:0;width:8px}
     .card .ch{font-size:15px;color:#5d6b67;margin-bottom:8px}.card .ch b{font-size:18px;color:#1f2d2a;margin-right:4px}
     .card .field{border:1.5px solid #41c9b4;background:#f2fbf9;border-radius:8px;padding:9px 12px;font-size:16px;color:#1f2d2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
     .card .ok{color:#1f9d7a;font-weight:800;margin-right:8px}
     .card .post{position:absolute;right:16px;top:14px;display:flex;align-items:center;gap:8px}
     .card .btn{border:1.5px dashed #9aa8a4;color:#5d6b67;border-radius:999px;padding:4px 14px;font-size:13px;font-weight:700}
     .card .post small{font-size:12px;color:#5d6b67}`,
  );
}

// screenshot-4・5: 図(しくみ / 触るもの・触らないもの)。紹介ページの図と同じ中身を、文字入りの SVG(store/diagram-*.svg)から作る
for (const [name, file] of [
  ["screenshot-4", "diagram-how.svg"],
  ["screenshot-5", "diagram-safe.svg"],
]) {
  await slide(name, "light", readFileSync(path.join(dir, file), "utf8"), "svg{display:block}");
}

await browser.close();
