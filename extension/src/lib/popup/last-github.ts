// 最後に読み込んだ GitHub の URL を覚え、次に開いたポップアップの「GitHub から読み込む」の欄に入れておく。
// 同じリリースをいくつものサービスに続けて入れるとき、URL を貼り直したり、md を選び直したりしなくてよいように。
// 入れておくだけで、読み込みは始めない(押すのは人)。md とファイルそのものは last-source.ts が覚える(期限がある)。
// 置くのは chrome.storage.session だけ(ディスクに残らず、ブラウザを閉じると消える)
import { readLastGitHub, rememberableGitHubUrl, type LastGitHub } from "../../../../shared/last-source";
import { STORAGE } from "../types";
import { githubUrlEl } from "./elements";
import { refreshGitHubTokenChoice } from "./github-tokens";

async function load(): Promise<LastGitHub | null> {
  return readLastGitHub((await chrome.storage.session.get(STORAGE.lastGitHub))[STORAGE.lastGitHub]);
}

/** 読み込めた URL を覚える。覚えられない URL(?token= 付きなど)なら、前のものを消す */
export async function rememberGitHubUrl(input: string, mdPath?: string): Promise<void> {
  const url = rememberableGitHubUrl(input);
  if (!url) return forgetGitHubUrl();
  await chrome.storage.session.set({ [STORAGE.lastGitHub]: { url, ...(mdPath ? { mdPath } : {}) } satisfies LastGitHub });
}

export async function forgetGitHubUrl(): Promise<void> {
  await chrome.storage.session.remove(STORAGE.lastGitHub);
}

/** 同じ URL を前に読んだときに選んだ md の名前 */
export async function rememberedMdPath(input: string): Promise<string | undefined> {
  const last = await load();
  return last && last.url === input.trim() ? last.mdPath : undefined;
}

/** 欄が空なら、覚えた URL を入れる。「使うトークン」も URL のアカウントに合わせる */
export async function prefillGitHubUrl(): Promise<void> {
  const last = await load();
  if (!last || githubUrlEl.value.trim()) return;
  githubUrlEl.value = last.url;
  await refreshGitHubTokenChoice();
}
