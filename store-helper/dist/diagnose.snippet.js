// Last One Click 申請ヘルパー: ダッシュボードの診断(読むだけ。入力しない・押さない・送らない)
// 作り方: last-one-click の store-helper/build.mjs が store-helper/diagnose.mjs から作る。手で直さない
(() => {
  const diagnoseDashboard = function diagnoseDashboard() {
  const MAX_TEXT = 80;
  const MAX_ITEMS = 200;
  // アイテム ID(ストアの URL の末尾。a〜p の 32 字)は、要素の id にも入るので伏せる
  const hideIds = (t) => String(t ?? "").replace(/[a-p]{32}/g, "<id>");
  // メールアドレスを含む文字は、表示の言語によらずアカウントの表示とみなし、全体を伏せる(名前の前後の書き方は言語ごとに違うため)
  const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
  const clean = (t) => {
    const s = hideIds(t).replace(/\s+/g, " ").trim();
    if (EMAIL.test(s)) return "<アカウント(伏せました)>";
    return s.slice(0, MAX_TEXT);
  };
  // 開いている shadow DOM の中も見る
  const all = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      all.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  // 要素の文字。中にある入力欄・書き込める欄(contenteditable)の中身は除く(ラベルが欄を囲む形でも、欄の中身を出さない)
  const FIELD = "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='combobox']";
  const textOf = (el) => {
    if (!el) return "";
    // 欄そのもの・欄の中にある要素(書き込める状態を親から受け継いだ見出しなど)は、文字を出さない
    if (el.matches?.(FIELD) || el.isContentEditable || el.closest?.(FIELD)) return "";
    const copy = el.cloneNode(true);
    copy.querySelectorAll?.(FIELD).forEach((f) => f.remove());
    return copy.textContent ?? "";
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const short = (el) => {
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    return el.tagName.toLowerCase() + (el.id ? `#${hideIds(el.id)}` : "") + cls.map((c) => `.${c}`).join("");
  };
  const path = (el) => {
    const parts = [];
    for (let e = el, i = 0; e && e.nodeType === 1 && i < 4; e = e.parentElement || e.getRootNode()?.host, i++) parts.unshift(short(e));
    return parts.join(" > ");
  };
  const textOfIds = (ids, root) =>
    ids
      .split(/\s+/)
      .map((id) => textOf(root.getElementById?.(id) ?? document.getElementById(id)))
      .join(" ");
  const labelOf = (el) => {
    const root = el.getRootNode();
    const parts = [];
    if (el.getAttribute("aria-label")) parts.push(el.getAttribute("aria-label"));
    const by = el.getAttribute("aria-labelledby");
    if (by) parts.push(textOfIds(by, root));
    for (const l of el.labels ?? []) parts.push(textOf(l));
    if (!parts.join("").trim()) {
      // 近くの見出し(フォームの枠の中の label・legend など)
      const box = el.closest("fieldset, mat-form-field, [class*='form-field'], label");
      const lab = box?.querySelector("legend, label, mat-label, [class*='label']");
      if (lab && lab !== el) parts.push(textOf(lab));
    }
    if (el.getAttribute("placeholder")) parts.push(`placeholder: ${el.getAttribute("placeholder")}`);
    return clean(parts.join(" / "));
  };

  const lines = [];
  const segs = location.pathname.split("/").map((s) => (s.length >= 20 || /^\d{6,}$/.test(s) ? "<id>" : s));
  lines.push(`# ダッシュボードの診断(${new Date().toISOString().slice(0, 10)})`, "", `- ページ: ${location.host}${segs.join("/")}`);
  lines.push(`- 要素の数: ${all.length}、iframe: ${all.filter((e) => e.tagName === "IFRAME").length}、shadow DOM: ${all.filter((e) => e.shadowRoot).length}`);

  const heads = all.filter((e) => /^H[1-4]$/.test(e.tagName) || e.getAttribute("role") === "heading").filter(visible);
  lines.push("", `## 見出し (${heads.length})`);
  for (const h of heads.slice(0, MAX_ITEMS)) lines.push(`- ${h.tagName.toLowerCase()}: ${clean(textOf(h))}`);

  const fields = all.filter((e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable && e.getAttribute("contenteditable") !== null);
  lines.push("", `## 入力欄 (${fields.length})`);
  fields.slice(0, MAX_ITEMS).forEach((f, i) => {
    const type = f.tagName === "INPUT" ? f.type : f.tagName.toLowerCase();
    const attrs = [
      `type=${type}`,
      f.name ? `name=${f.name}` : "",
      f.getAttribute("formcontrolname") ? `formcontrolname=${f.getAttribute("formcontrolname")}` : "",
      f.maxLength > 0 ? `maxlength=${f.maxLength}` : "",
      f.required ? "required" : "",
      f.disabled ? "disabled" : "",
      type === "file" ? `accept=${f.accept || "(なし)"}${f.multiple ? " multiple" : ""}` : "",
      type === "checkbox" || type === "radio" ? (f.checked ? "checked" : "unchecked") : "",
      type !== "file" && type !== "checkbox" && type !== "radio" ? `value=${"value" in f ? String(f.value).length : (f.textContent ?? "").length} 字` : "",
      visible(f) ? "" : "hidden",
    ].filter(Boolean);
    lines.push(`${i + 1}. 「${labelOf(f)}」 ${attrs.join(" ")}`, `   ${path(f)}`);
  });

  const roles = all.filter((e) => /^(radio|checkbox|switch|combobox|listbox|textbox)$/.test(e.getAttribute("role") ?? "") && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName));
  lines.push("", `## role の付いた欄 (${roles.length})`);
  for (const r of roles.slice(0, MAX_ITEMS))
    // 書き込める欄(contenteditable・textbox・combobox)は、中身を出さず長さだけにする
    lines.push(`- role=${r.getAttribute("role")} 「${labelOf(r) || (r.isContentEditable || /^(textbox|combobox)$/.test(r.getAttribute("role") ?? "") ? `(${(r.textContent ?? "").length} 字)` : clean(textOf(r)))}」${r.getAttribute("aria-checked") ? ` aria-checked=${r.getAttribute("aria-checked")}` : ""} ${visible(r) ? "" : "hidden"}`.trimEnd(), `  ${path(r)}`);

  const buttons = all.filter((e) => e.tagName === "BUTTON" || e.getAttribute("role") === "button").filter(visible);
  lines.push("", `## ボタン (${buttons.length}。見えているものだけ)`);
  for (const b of buttons.slice(0, MAX_ITEMS))
    lines.push(`- 「${b.closest("a[href*='accounts.google.com'], a[href*='SignOutOptions']") ? "<アカウント(伏せました)>" : clean(b.getAttribute("aria-label") || textOf(b))}」${b.disabled || b.getAttribute("aria-disabled") === "true" ? " disabled" : ""}`, `  ${path(b)}`);

  const tags = {};
  for (const e of all) if (e.tagName.includes("-")) tags[e.tagName.toLowerCase()] = (tags[e.tagName.toLowerCase()] ?? 0) + 1;
  const top = Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 30);
  lines.push("", `## カスタム要素 (${Object.keys(tags).length} 種類。多い順に 30)`, ...top.map(([t, n]) => `- ${t}: ${n}`));
  return lines.join("\n");
};
  const text = diagnoseDashboard();
  try {
    copy(text);
    console.log("診断をコピーしました(" + text.split("\n").length + " 行)。セッションに貼ってください。");
  } catch {
    console.log(text);
    console.log("コピーできませんでした。上の文を選んでコピーしてください。");
  }
})();
