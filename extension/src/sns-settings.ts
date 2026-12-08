// ショート動画の投稿(#258)で、文字の欄のほかの設定(タグ・ラジオボタン)を入れるときだけ、ポップアップが activeTab で今のタブに入れる。
// 入れると、同じ ISOLATED の世界から呼べるように fillSnsSettings を置くだけで、自分からは何もしない(呼ぶのはポップアップ)
import { fillSnsSettings, fillYoutubeSubtitle } from "./lib/sns-settings-fill";

(globalThis as unknown as { __lastOneClickSnsSettings?: typeof fillSnsSettings }).__lastOneClickSnsSettings = fillSnsSettings;
(globalThis as unknown as { __lastOneClickYoutubeSubtitle?: typeof fillYoutubeSubtitle }).__lastOneClickYoutubeSubtitle = fillYoutubeSubtitle;
