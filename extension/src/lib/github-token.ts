// GitHub トークンの読み書き(拡張の中の chrome.storage.local だけ)。選び方の決まりは shared/github-tokens.ts
import {
  githubAccountOf,
  githubCommitBaseOf,
  githubTokenFor,
  readGitHubTokenChoices,
  readGitHubTokenPins,
  readGitHubTokens,
  type GitHubToken,
  type GitHubTokenChoices,
} from "../../../shared/github-tokens";
import { STORAGE } from "./types";

export async function loadGitHubTokens(): Promise<{ tokens: GitHubToken[]; choices: GitHubTokenChoices }> {
  const s = await chrome.storage.local.get([STORAGE.githubTokens, STORAGE.githubToken, STORAGE.githubTokenChoices]);
  return { tokens: readGitHubTokens(s[STORAGE.githubTokens], s[STORAGE.githubToken]), choices: readGitHubTokenChoices(s[STORAGE.githubTokenChoices]) };
}

/** その URL を読むときに送るトークン(送らないなら undefined) */
export async function githubTokenForUrl(url: string): Promise<string | undefined> {
  const { tokens, choices } = await loadGitHubTokens();
  const s = await chrome.storage.local.get(STORAGE.githubTokenPins);
  return githubTokenFor(tokens, choices, url, readGitHubTokenPins(s[STORAGE.githubTokenPins]));
}

/** 一覧を保存する(前の版の 1 本だけの保存は消す) */
export async function saveGitHubTokens(tokens: GitHubToken[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE.githubTokens]: tokens });
  await chrome.storage.local.remove(STORAGE.githubToken);
}

/** URL のアカウント・組織に、選んだトークン(id か "none")を覚える。GitHub の URL でなければ何もしない */
export async function rememberGitHubTokenChoice(url: string, choice: string): Promise<void> {
  const account = githubAccountOf(url);
  if (!account) return;
  const { choices } = await loadGitHubTokens();
  await chrome.storage.local.set({ [STORAGE.githubTokenChoices]: { ...choices, [account]: choice } });
}

/**
 * フォークの PR の記事(commit を指した URL)を、その commit の下だけ、選んだトークンで読むよう覚える(前のものは消す)。
 * アカウント・組織ごとの選択は書き換えない。commit を指した URL でなければ何もしない
 */
export async function pinGitHubTokenChoice(articleUrl: string, choice: string): Promise<void> {
  const base = githubCommitBaseOf(articleUrl);
  if (!base) return;
  await chrome.storage.local.set({ [STORAGE.githubTokenPins]: { [base]: choice } });
}

/** 前の読み込みの 1 回だけの選択を消す(「読み込む」を押したときの今の選択で読むため) */
export async function clearGitHubTokenPins(): Promise<void> {
  await chrome.storage.local.remove(STORAGE.githubTokenPins);
}
