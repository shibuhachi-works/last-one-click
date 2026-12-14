// 「拡張機能の設定」の GitHub トークンの一覧と、「GitHub から読み込む」の「使うトークン」。
// 選び方の決まりは shared/github-tokens.ts。読み書きは ../github-token.ts
import {
  MAX_GITHUB_TOKENS,
  NO_TOKEN,
  chooseGitHubToken,
  githubAccountOf,
  githubTokenLabel,
  normalizeGitHubTokens,
  type GitHubToken,
} from "../../../../shared/github-tokens";
import { clearGitHubTokenPins, loadGitHubTokens, pinGitHubTokenChoice, rememberGitHubTokenChoice, saveGitHubTokens } from "../github-token";
import { $, setStatus } from "./dom";
import { githubUrlEl } from "./elements";
import { t } from "../i18n";

const listEl = () => $<HTMLDivElement>("github-tokens");
const addEl = () => $<HTMLButtonElement>("github-token-add");
const choiceEl = () => $<HTMLSelectElement>("github-token-choice");

function newId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function tokenRow(item: GitHubToken): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "row token-row";
  row.dataset.id = item.id;
  const label = document.createElement("input");
  label.className = "token-label";
  label.type = "text";
  label.placeholder = t("popup_token_name");
  label.setAttribute("aria-label", t("popup_token_name_aria"));
  label.value = item.label;
  const token = document.createElement("input");
  token.className = "token-value";
  token.type = "password";
  token.autocomplete = "off";
  token.placeholder = "github_pat_…";
  token.setAttribute("aria-label", t("popup_token_aria"));
  token.value = item.token;
  const del = document.createElement("button");
  del.type = "button";
  del.textContent = t("popup_token_delete");
  del.addEventListener("click", () => {
    row.remove();
    if (listEl().children.length === 0) listEl().append(tokenRow({ id: newId(), label: "", token: "" }));
    updateAddButton();
  });
  row.append(label, token, del);
  return row;
}

function updateAddButton() {
  addEl().disabled = listEl().children.length >= MAX_GITHUB_TOKENS;
}

/** 欄に入っている行(保存する前の値) */
function rowsInForm(): GitHubToken[] {
  return [...listEl().querySelectorAll<HTMLDivElement>(".token-row")].map((row) => ({
    id: row.dataset.id ?? newId(),
    label: row.querySelector<HTMLInputElement>(".token-label")?.value ?? "",
    token: row.querySelector<HTMLInputElement>(".token-value")?.value ?? "",
  }));
}

function renderTokenRows(tokens: readonly GitHubToken[]) {
  const rows = tokens.map(tokenRow);
  // 1 本も無ければ、空の行を 1 つ出しておく(今までの 1 つの欄と同じ見た目)
  listEl().replaceChildren(...(rows.length > 0 ? rows : [tokenRow({ id: newId(), label: "", token: "" })]));
  updateAddButton();
}

/** 「使うトークン」をどのアカウント・組織に合わせて選んだか(URL を引き継いだときなど、入力の知らせなしに URL が変わったのを見分ける) */
let choiceAccount: string | null | undefined;

/** 「使うトークン」を、今の URL のアカウント・組織に合わせて選び直す。トークンが無ければ隠す */
export async function refreshGitHubTokenChoice(): Promise<void> {
  const { tokens, choices } = await loadGitHubTokens();
  choiceAccount = githubAccountOf(githubUrlEl.value);
  const pick = $("github-token-pick");
  pick.hidden = tokens.length === 0;
  const select = choiceEl();
  const options = [new Option(t("popup_token_none"), NO_TOKEN), ...tokens.map((tk, i) => new Option(githubTokenLabel(tk, i, (n) => t("popup_token_default", [String(n)])), tk.id))];
  select.replaceChildren(...options);
  select.value = chooseGitHubToken(tokens, choices, choiceAccount);
}

/** 今「使うトークン」の欄で選んでいるもの(トークンの ID か、「なし」) */
export function chosenGitHubTokenId(): string {
  return choiceEl().value;
}

/**
 * URL が変わったあとに「使うトークン」を選び直し、id のトークンがあればそれを選ぶ
 * (リリースの許可の画面でポップアップが閉じたあと、開き直したときに、閉じる前の選択に戻す)
 */
export async function restoreGitHubTokenChoice(id: unknown): Promise<void> {
  await refreshGitHubTokenChoice();
  const select = choiceEl();
  if (typeof id === "string" && [...select.options].some((o) => o.value === id)) select.value = id;
}

/** 読み込む前に、選んだトークンを URL のアカウント・組織に覚える(以後の取得は、覚えたトークンだけを送る) */
export async function rememberChosenGitHubToken(): Promise<void> {
  // 前の PR の読み込みで、フォークの記事にだけ使った選択は持ち越さない
  await clearGitHubTokenPins();
  // 欄の選択が今の URL に合わせたものでなければ、選び直す(覚えている選択を、別の URL に合わせた選択で上書きしない)
  if (choiceAccount !== githubAccountOf(githubUrlEl.value)) await refreshGitHubTokenChoice();
  if ($("github-token-pick").hidden) return;
  await rememberGitHubTokenChoice(githubUrlEl.value, choiceEl().value);
}

export function setupGitHubTokens(): void {
  void loadGitHubTokens().then(({ tokens }) => renderTokenRows(tokens));
  void refreshGitHubTokenChoice();
  githubUrlEl.addEventListener("input", () => void refreshGitHubTokenChoice());
  addEl().addEventListener("click", () => {
    if (listEl().children.length >= MAX_GITHUB_TOKENS) return;
    listEl().append(tokenRow({ id: newId(), label: "", token: "" }));
    updateAddButton();
  });
  $("save-settings").addEventListener("click", async () => {
    const r = normalizeGitHubTokens(rowsInForm());
    if ("error" in r) {
      setStatus(r.error, { error: true, near: "settings" });
      return;
    }
    await saveGitHubTokens(r.tokens);
    renderTokenRows(r.tokens);
    await refreshGitHubTokenChoice();
    setStatus(t("msg_saved"), { near: "settings" });
  });
}

/**
 * PR のブランチが別のアカウント・組織(フォーク)にあるときは、その PR の記事と画像(フォークの、その commit の下)にだけ
 * 同じトークンを使うよう覚える。フォーク側のアカウント・組織で覚えた選択は書き換えない
 */
export async function rememberChosenGitHubTokenForArticle(articleUrl: string): Promise<void> {
  if ($("github-token-pick").hidden) return;
  if (githubAccountOf(articleUrl) === githubAccountOf(githubUrlEl.value)) return;
  await pinGitHubTokenChoice(articleUrl, choiceEl().value);
}
