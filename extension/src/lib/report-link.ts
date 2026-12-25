// 止まった・✗ が出た知らせに置く「不具合を報告」のリンクの行き先(GitHub の、版とサービスの名前だけを入れた報告の画面)。
// 送るのは利用者。知らせの文は URL に入れない(ファイル名・アカウントの名前・URL が混ざることがあり、Issue は誰でも読めるため)。
// version・service は .github/ISSUE_TEMPLATE/bug_report.yml の欄の id
const NEW_ISSUE_URL = "https://github.com/shibuhachi-works/last-one-click/issues/new";

/** 拡張の版(v0.0.0 の形)。chrome.* が無いとき(テスト)は空 */
function extensionVersion(): string {
  try {
    const v = globalThis.chrome?.runtime?.getManifest?.().version;
    return v ? `v${v}` : "";
  } catch {
    return "";
  }
}

/** 報告の画面の URL。service はサービスの名前(note・X など) */
export function bugReportUrl(service: string, version = extensionVersion()): string {
  const q = new URLSearchParams({ template: "bug_report.yml" });
  if (version) q.set("version", version);
  q.set("service", service);
  return `${NEW_ISSUE_URL}?${q}`;
}
