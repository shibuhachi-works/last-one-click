// スマホで開く試作ページ。md を貼る → SNS ごとの文に分ける → 投稿画面を開く(X・Threads)か、文をコピーする(ほか)
import { parse as parseYaml } from "yaml";
import { composeUrl, postLength, readMobilePosts, type MobilePost } from "../../shared/mobile-post.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const md = $<HTMLTextAreaElement>("md");
const file = $<HTMLInputElement>("file");
const KEY = "loc-mobile-md";

const PROMPT = `次の内容で、SNS に投稿する文を作ってください。
答えは、下の形の md を 1 つのコードブロックで出してください。

---
x: "X の文(全角 140 字まで)#タグ"
threads: |
  Threads の文(500 字まで)
instagram: |
  Instagram の文 #タグ
---

・「#」を含む 1 行の文は "…" で囲む
・複数行の文は「|」の次の行から字下げする
・使わない SNS の行は書かない

内容:
`;
const SAMPLE = `---
x: "15 分で作り置き 3 品。週末にまとめて作ると、平日が少し楽になります。 #料理 #作り置き"
threads: |
  週末の作り置き、15 分で 3 品。

  平日の夕方が少し楽になります。
instagram: |
  週末の作り置き 3 品
  #料理 #作り置き
---`;

function say(text: string, error = false) {
  $("msg").textContent = text;
  $("msg").className = error ? "msg err" : "msg";
}

async function copy(text: string, button: HTMLButtonElement) {
  const label = (button.dataset.label ??= button.textContent ?? "");
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "コピーしました ✓";
  } catch {
    button.textContent = "コピーできませんでした";
  }
  setTimeout(() => (button.textContent = label), 2000);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

function card(post: MobilePost): HTMLElement {
  const box = el("div", "card");
  const head = el("h3", "", post.name);
  const count = el("span", "count");
  head.append(count);
  const text = el("textarea");
  text.value = post.text;
  text.setAttribute("aria-label", `${post.name} の文`);
  const row = el("div", "row");
  const open = composeUrl(post.key, post.text) ? el("a", "btn primary", `${post.name} で開く`) : null;
  if (open) {
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    row.append(open);
  }
  const copyButton = el("button", open ? "" : "primary", "文をコピー");
  copyButton.type = "button";
  copyButton.addEventListener("click", () => void copy(text.value, copyButton));
  row.append(copyButton);
  const update = () => {
    if (open) open.href = composeUrl(post.key, text.value)!;
    const n = postLength(post.key, text.value);
    if (!n) return;
    const over = n.count > n.max;
    count.textContent = `${n.count} / ${n.max}${over ? " 上限を超えています" : ""}`;
    count.className = over ? "count over" : "count";
  };
  text.addEventListener("input", update);
  update();
  box.append(head, text);
  if (post.poll) box.append(el("p", "sub", `投票は渡せません。投稿画面で足してください: ${post.poll.join(" / ")}`));
  box.append(row);
  return box;
}

function render() {
  try {
    // 投稿のアプリから戻ったときにページが読み直されても、続きから使えるようにする(タブを閉じると消える)
    sessionStorage.setItem(KEY, md.value);
  } catch {
    // 使えないブラウザでは、覚えないだけ
  }
  let posts: MobilePost[] = [];
  if (!md.value.trim()) say("");
  else {
    try {
      posts = readMobilePosts(md.value, parseYaml);
      if (posts.length) say(`${posts.length} つの文を読みました。`);
      else say("SNS の文が見つかりません。「AI への頼み方・見本」の形で作ってもらってください。", true);
    } catch (e) {
      say((e as Error).message, true);
    }
  }
  $("cards").replaceChildren(...posts.map(card));
  $("posts").hidden = posts.length === 0;
}

function load(text: string) {
  md.value = text;
  render();
}

md.addEventListener("input", render);
$("paste").addEventListener("click", async () => {
  try {
    load(await navigator.clipboard.readText());
  } catch {
    md.focus();
    say("自動で貼り付けられませんでした。欄を長押しして貼り付けてください。", true);
  }
});
$("pick").addEventListener("click", () => file.click());
file.addEventListener("change", async () => {
  const f = file.files?.[0];
  file.value = "";
  if (f) load(await f.text());
});
$("clear").addEventListener("click", () => load(""));
$("sample").addEventListener("click", () => load(SAMPLE));
$("prompt").textContent = PROMPT;
$("copy-prompt").addEventListener("click", (e) => void copy(PROMPT, e.currentTarget as HTMLButtonElement));

// 共有メニューから受け取るための Service Worker(sw.js)と、ホーム画面への追加
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
type InstallEvent = Event & { prompt(): Promise<unknown> };
let installEvent: InstallEvent | null = null;
const showInstall = (e: InstallEvent | null) => {
  installEvent = e;
  $("install").hidden = !e;
  $("install-hint").hidden = !!e;
};
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  showInstall(e as InstallEvent);
});
$("install").addEventListener("click", () => {
  void installEvent?.prompt();
  showInstall(null);
});
if (matchMedia("(display-mode: standalone)").matches) $("share-help").hidden = true;

/** 共有で届いた文を取り出して消す。無ければ null */
async function takeShared(): Promise<string | null> {
  if (!new URLSearchParams(location.search).has("shared")) return null;
  history.replaceState(null, "", location.pathname);
  try {
    const cache = await caches.open("loc-share");
    const hit = await cache.match("shared-text");
    await cache.delete("shared-text");
    return hit ? await hit.text() : "";
  } catch {
    return "";
  }
}

try {
  md.value = sessionStorage.getItem(KEY) ?? "";
} catch {
  // 使えないブラウザでは、空から始める
}
render();
void takeShared().then((text) => {
  if (text === null) return;
  if (!text.trim()) return say("共有された文を受け取れませんでした。コピーして貼り付けてください。", true);
  load(text);
  if (!$("posts").hidden) $("posts").scrollIntoView();
});
