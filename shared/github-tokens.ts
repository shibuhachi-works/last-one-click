// GitHub トークンを何本か登録し、読む URL ごとに使うトークンを選ぶ(通信しない判断だけ)。
//
// - トークンは呼び名を付けて並べて登録する(10 本まで)。アカウント・組織の名前は登録しない
// - 「GitHub から読み込む」で、URL の下の「使うトークン」で選ぶ。選んだものを、その URL のアカウント・組織
//   (github.com/<アカウント・組織>/…)に覚え、次からは最初から選んでおく
// - 送るのは、覚えた(選んだ)トークン 1 本だけ。合うか試すために、ほかのトークンを送ることはしない
// - 選んだことが無いアカウント・組織では、トークンが 1 本だけならそれを、2 本以上なら「なし」(送らない)にする
//   (ほかの用途のトークンを、知らないうちに送らないため)

/** 登録できるトークンの数の上限 */
export const MAX_GITHUB_TOKENS = 10;

/** 「なし」(トークンを送らない)を表す選択 */
export const NO_TOKEN = "none";

export type GitHubToken = { id: string; label: string; token: string };

/** アカウント・組織(小文字)→ 選んだトークンの id か NO_TOKEN */
export type GitHubTokenChoices = Record<string, string>;

/** GitHub のトークンの形か(fine-grained の github_pat_…、classic などの gh?_…) */
export function isGitHubTokenFormat(token: string): boolean {
  return /^(github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,})$/.test(token);
}

/** 欄に出す呼び名(空なら「トークン 1」のように番号で) */
export function githubTokenLabel(t: GitHubToken, index: number): string {
  return t.label.trim() || `トークン ${index + 1}`;
}

/**
 * 保存してある値からトークンの一覧を作る。前の版の 1 本だけの保存(githubToken)も読む(id は "t1")。
 * 形の崩れた項目は捨てる
 */
export function readGitHubTokens(list: unknown, legacy: unknown): GitHubToken[] {
  if (Array.isArray(list)) {
    const out: GitHubToken[] = [];
    for (const v of list) {
      if (!v || typeof v !== "object") continue;
      const { id, label, token } = v as Record<string, unknown>;
      if (typeof id !== "string" || !id || typeof token !== "string" || !token) continue;
      if (out.some((t) => t.id === id)) continue;
      out.push({ id, label: typeof label === "string" ? label : "", token });
      if (out.length >= MAX_GITHUB_TOKENS) break;
    }
    return out;
  }
  if (typeof legacy === "string" && legacy.trim()) return [{ id: "t1", label: "", token: legacy.trim() }];
  return [];
}

/** 保存してある選択を読む(形の崩れたものは捨てる) */
export function readGitHubTokenChoices(v: unknown): GitHubTokenChoices {
  const out: GitHubTokenChoices = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) {
    if (typeof c === "string" && /^[a-z0-9_.-]+$/.test(k)) out[k] = c;
  }
  return out;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * GitHub の URL のアカウント・組織(小文字)。github.com/<名前>/…、raw.githubusercontent.com/<名前>/…、
 * api.github.com/repos/<名前>/… のどれか。GitHub の URL でなければ null
 */
export function githubAccountOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  let name: string | undefined;
  if (u.hostname === "github.com" || u.hostname === "raw.githubusercontent.com") name = parts[0];
  else if (u.hostname === "api.github.com" && parts[0] === "repos") name = parts[1];
  if (!name || !NAME.test(name) || name === "." || name === "..") return null;
  return name.toLowerCase();
}

/** そのアカウント・組織で選ぶトークン(id か NO_TOKEN)。覚えたものが消えていれば、覚えていないのと同じ */
export function chooseGitHubToken(tokens: readonly GitHubToken[], choices: GitHubTokenChoices, account: string | null): string {
  const remembered = account ? choices[account] : undefined;
  if (remembered === NO_TOKEN) return NO_TOKEN;
  if (remembered && tokens.some((t) => t.id === remembered)) return remembered;
  return tokens.length === 1 ? tokens[0].id : NO_TOKEN;
}

/** その URL を読むときに送るトークン(送らないなら undefined) */
export function githubTokenFor(tokens: readonly GitHubToken[], choices: GitHubTokenChoices, url: string): string | undefined {
  const id = chooseGitHubToken(tokens, choices, githubAccountOf(url));
  return tokens.find((t) => t.id === id)?.token;
}

/**
 * 設定の欄に入れた行を確かめて、保存する一覧にする。トークンが空の行は捨てる。
 * 形が GitHub のトークンでない・数が多すぎるときはエラーの文を返す
 */
export function normalizeGitHubTokens(rows: readonly GitHubToken[]): { tokens: GitHubToken[] } | { error: string } {
  const tokens = rows
    .map((r) => ({ id: r.id, label: r.label.trim(), token: r.token.trim() }))
    .filter((r) => r.token !== "");
  if (tokens.length > MAX_GITHUB_TOKENS) return { error: `トークンは ${MAX_GITHUB_TOKENS} 本までです。` };
  for (const [i, t] of tokens.entries()) {
    if (!isGitHubTokenFormat(t.token)) {
      return { error: `「${githubTokenLabel(t, i)}」は GitHub のトークンの形ではありません(github_pat_… か ghp_… で始まるもの)。` };
    }
  }
  return { tokens };
}
