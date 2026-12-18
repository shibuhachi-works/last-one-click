// 拡張の裏側(extension/src/background.ts)が、頼みを拡張のページ(ポップアップ。独立したウィンドウ・タブで開いたときも)
// から来たときだけ受けるための判定。chrome に頼らない形にして、テストで確かめられるようにする(#406)。
// SNS の下書き・追加の対応先を開いて入れる頼み・アカウントの問い合わせの入口なので、web のページ(content script)や
// 別の拡張からは動かせないようにする。

/** 判定に使う送り手の情報(chrome.runtime.MessageSender のうち、見るところだけ) */
export interface MessageSenderLike {
  id?: string;
  url?: string;
}

/**
 * 拡張のページから来たメッセージか。
 * 送り手の id が自分と同じで、かつ url が拡張のページ(`chrome.runtime.getURL("")`。`chrome-extension://<id>/`)で始まるときだけ受ける。
 * @param runtimeId 自分の拡張の id(`chrome.runtime.id`)
 * @param extensionPageOrigin 自分の拡張のページの頭(`chrome.runtime.getURL("")`)
 */
export function isFromExtensionPage(sender: MessageSenderLike, runtimeId: string, extensionPageOrigin: string): boolean {
  return sender.id === runtimeId && !!sender.url?.startsWith(extensionPageOrigin);
}
