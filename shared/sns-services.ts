// ショート動画の投稿(#258)で対応するサービスの一覧。サービスを足すときは、shared/sns-<サービス>.ts を作り、ここに 1 行足す
import { matchesService, type SnsService } from "./sns.js";
import { X_SERVICE } from "./sns-x.js";
import { YOUTUBE_SERVICE } from "./sns-youtube.js";
import { INSTAGRAM_SERVICE } from "./sns-instagram.js";
import { TIKTOK_SERVICE } from "./sns-tiktok.js";
import { NICONICO_SERVICE } from "./sns-niconico.js";
import { THREADS_SERVICE } from "./sns-threads.js";
import { EXTRA_POST_SERVICE } from "./sns-extra-post.js";
import { BLUESKY_SERVICE } from "./sns-bluesky.js";

export const SNS_SERVICES: SnsService[] = [X_SERVICE, THREADS_SERVICE, BLUESKY_SERVICE, YOUTUBE_SERVICE, INSTAGRAM_SERVICE, TIKTOK_SERVICE, NICONICO_SERVICE, EXTRA_POST_SERVICE];

/** 今のタブの URL が、どのサービスの画面か(無ければ undefined) */
export function snsServiceForUrl(url: string | undefined): SnsService | undefined {
  return SNS_SERVICES.find((s) => matchesService(s, url));
}
