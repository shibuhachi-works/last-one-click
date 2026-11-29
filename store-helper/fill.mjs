// ストアのダッシュボードの欄に、掲載内容を入れるパネル(#215)。DevTools のスニペットとして動かす。
// - 入れるのは、文字の欄とチェックだけ。「下書きとして保存する」「審査のため送信」などのボタンは押さない(押すのは人)
// - クリックは safeClick だけで行う。押さない文字(shared/forbidden-click.ts の一覧。build.mjs が guard に埋める)に当たれば押さない
// - 欄は、見出し(ラベル)の先頭の文字で探す。見つからない・2 つ以上ある・上限より長いときは入れない
// - パネルに出すのは、欄の名前と字数・同じかどうかだけ(欄の中身は出さない)
// - build.mjs が関数を文字にしてスニペットに埋めるので、この関数の外の変数・関数を使わない
export function fillDashboard(data, guard) {
  const PANEL = "loc-store-helper-panel";
  // shared/forbidden-click.ts の normalizeLabel と同じ正規化
  const normalizeLabel = (t) =>
    String(t ?? "")
      .normalize("NFKC")
      .replace(/[\s　]+/g, "")
      .replace(/[!！?？.。…→›»]+$/g, "")
      .toLowerCase();
  const forbidden = (t) => {
    const n = normalizeLabel(t);
    if (!n) return false;
    if (guard.texts.some((x) => normalizeLabel(x) === n)) return true;
    return guard.substrings.some((x) => n.includes(normalizeLabel(x)));
  };
  // 押してよいのは、押さない文字に当たらないチェックの欄だけ
  const safeClick = (target) => {
    if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") throw new Error("チェックの欄のほかは押しません");
    const labels = [target.getAttribute("aria-label"), target.value, target.closest("label, button, [role='button']")?.textContent];
    for (const id of (target.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) labels.push(target.getRootNode().getElementById?.(id)?.textContent);
    for (const l of target.labels ?? []) labels.push(l.textContent);
    const hit = labels.find(forbidden);
    if (hit) throw new Error(`押さない文字の欄なので押しません: 「${String(hit).trim().slice(0, 40)}」`);
    target.click();
  };
  document.getElementById(PANEL)?.remove();
  const norm = (t) => String(t ?? "").replace(/\s+/g, "");
  const page = Object.keys(data.pages).find((p) => location.pathname.includes(`/edit/${p}`));
  const items = page ? data.pages[page] : [];

  const labelsOf = (el) => {
    const parts = [el.getAttribute("aria-label")];
    for (const id of (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) parts.push(el.getRootNode().getElementById?.(id)?.textContent);
    for (const l of el.labels ?? []) parts.push(l.textContent);
    return parts.map(norm).filter(Boolean);
  };
  const fieldsFor = (item) => {
    const sel = item.type === "checkbox" ? "input[type='checkbox']" : "textarea, input:not([type]), input[type='text'], input[type='url']";
    const key = norm(item.label);
    return [...document.querySelectorAll(sel)].filter((el) => !el.closest(`#${PANEL}`) && labelsOf(el).some((p) => p.startsWith(key)));
  };
  const current = (el, item) => (item.type === "checkbox" ? el.checked : String(el.value).replace(/\r\n/g, "\n"));
  const status = (item) => {
    const found = fieldsFor(item);
    if (found.length === 0) return { state: "missing", text: "欄が見つからない" };
    if (found.length > 1) return { state: "many", text: `欄が ${found.length} つある(入れない)` };
    const el = found[0];
    if (item.type === "text" && el.maxLength > 0 && item.value.length > el.maxLength) return { state: "long", text: `上限 ${el.maxLength} 字を超える(${item.value.length} 字。入れない)` };
    const now = current(el, item);
    if (now === item.value) return { state: "same", el, text: "同じ" };
    if (item.type === "checkbox") return { state: "diff", el, text: `違う(${now ? "オン" : "オフ"} → ${item.value ? "オン" : "オフ"})` };
    return { state: "diff", el, text: `違う(${now.length} 字 → ${item.value.length} 字)` };
  };
  const put = (el, item) => {
    if (item.type === "checkbox") {
      // チェックの欄そのものだけを、safeClick で押す(ボタンは押さない)
      if (el.checked !== item.value) safeClick(el);
      return;
    }
    // ページの作り(フレームワーク)が入力に気づくように、人が打ったときと同じ順で知らせる
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, item.value);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  };

  const panel = document.createElement("div");
  panel.id = PANEL;
  panel.setAttribute("style", "position:fixed;top:12px;right:12px;z-index:2147483647;width:min(460px,90vw);max-height:80vh;overflow:auto;background:#fff;color:#202124;border:1px solid #888;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.25);padding:12px;font:13px/1.5 sans-serif");
  const el = (tag, text, style) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (style) e.setAttribute("style", style);
    return e;
  };
  const render = (note) => {
    panel.replaceChildren();
    panel.append(el("div", "申請ヘルパー: 掲載内容を入れる", "font-weight:bold;margin-bottom:6px"));
    if (!page) {
      panel.append(el("div", `この画面では動きません。ダッシュボードの「ストアの掲載情報」か「プライバシー」の画面で動かしてください(${Object.keys(data.pages).map((p) => `/edit/${p}`).join("・")})。`));
    } else {
      const rows = items.map((item) => ({ item, s: status(item) }));
      const list = el("ul", null, "margin:0 0 8px;padding-left:18px");
      for (const { item, s } of rows) {
        const color = { same: "#188038", diff: "#b06000" }[s.state] ?? "#d93025";
        const li = el("li", `${item.label}: `);
        li.append(el("span", s.text, `color:${color}`));
        list.append(li);
      }
      panel.append(list);
      const diffs = rows.filter((r) => r.s.state === "diff");
      const go = el("button", diffs.length ? `違う ${diffs.length} 件を入れる` : "入れるものはありません", "margin-right:8px");
      go.disabled = diffs.length === 0;
      go.addEventListener("click", () => {
        const errors = [];
        let done = 0;
        for (const { item, s } of diffs) {
          try {
            put(s.el, item);
            done++;
          } catch (e) {
            errors.push(`${item.label}: ${e.message}`);
          }
        }
        render(
          `${done} 件を入れました。画面で確かめてから、自分で「下書きとして保存する」を押してください(審査のため送信も、自分で)。` +
            (errors.length ? ` 入れなかった欄: ${errors.join(" / ")}` : ""),
        );
      });
      panel.append(go);
    }
    const close = el("button", "閉じる");
    close.addEventListener("click", () => panel.remove());
    panel.append(close);
    if (note) panel.append(el("div", note, "margin-top:8px;color:#1a73e8"));
    panel.append(el("div", "このパネルは保存・送信のボタンを押しません。", "margin-top:8px;color:#5f6368;font-size:12px"));
  };
  render();
  document.body.append(panel);
  return page ?? null;
}
