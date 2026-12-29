// ショート動画の投稿(#258): X。投稿の欄に、md の x: の文を入れる。x_poll: があれば投票を付けて選択肢を入れる(「ポストする」は押さない)
import type { SnsService } from "./sns.js";

/** X の 1 つの投稿の上限(半角の文字数で数えた重み。全角は 2、URL は 23。X の有料プランでは長く書ける) */
export const X_MAX_WEIGHT = 280;

/**
 * X の文字数の重み(おおよそ)。全角(日本語など)は 2、半角は 1、URL(http(s)://…)は 23 で数える。
 * ポップアップで上限に近いかを知らせるだけに使う(止めない)
 */
export function xWeight(text: string): number {
  let w = 0;
  const rest = text.replace(/https?:\/\/\S+/g, () => {
    w += 23;
    return "";
  });
  for (const ch of rest) {
    const c = ch.codePointAt(0)!;
    w += c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037) ? 1 : 2;
  }
  return w;
}

export const X_SERVICE: SnsService = {
  id: "x",
  name: "X",
  color: "#0f1419",
  hosts: ["x.com", "twitter.com"],
  fields: [
    {
      key: "x",
      label: "キャプション",
      labelEn: "Post text",
      // Draft.js の欄。タイムラインの上の欄と、「ポストする」で開く画面のどちらにもある
      selectors: ['[data-testid="tweetTextarea_0"]', 'div[role="textbox"][contenteditable="true"]'],
    },
  ],
  // ログイン中のアカウント(左下のアカウントのボタン)。アイコンは 2026-12-03 に実機で出た。名前は、ボタンの中の文字が空の span に当たって出なかったので、
  // アイコンを包む要素の data-testid(UserAvatar-Container-<ユーザー名>)から @ユーザー名を読む(実機でまだ確かめていない)
  account: {
    icon: ['[data-testid="SideNav_AccountSwitcher_Button"] img'],
    nameFromAttr: {
      selector: '[data-testid="SideNav_AccountSwitcher_Button"] [data-testid^="UserAvatar-Container-"]',
      attr: "data-testid",
      stripPrefix: "UserAvatar-Container-",
    },
    namePrefix: "@",
  },
  settings: [
    {
      // 投票(#…)。セレクタは、実機で保存した画面の HTML で確かめた(2026-12-20): createPollButton(aria-label「投票を追加」)・input name=Choice1〜・
      // addPollChoice(aria-label「回答を追加」)・selectPollDays/Hours/Minutes(値は数字)。
      // 当たらなかったら、実機で保存した画面の HTML から足す(古いものは消さない)。X は画像・動画を付けた投稿に投票を付けられない
      key: "x_poll",
      label: "投票",
      labelEn: "Poll",
      kind: "poll",
      trigger: ['[data-testid="createPollButton"]', 'button[aria-label="投票を追加"]', 'button[aria-label="Add poll"]'],
      inputs: ['input[name^="Choice"]', 'input[placeholder^="選択肢"]', 'input[placeholder^="Choice"]'],
      addChoice: ['[data-testid="addPollChoice"]', '[aria-label="回答を追加"]', '[aria-label="選択肢を追加"]', '[aria-label="Add a choice"]'],
      minChoices: 2,
      maxChoices: 4,
      maxLength: 25,
      duration: {
        key: "x_poll_duration",
        days: ['[data-testid="selectPollDays"]', 'select[id*="Days" i]'],
        hours: ['[data-testid="selectPollHours"]', 'select[id*="Hours" i]'],
        minutes: ['[data-testid="selectPollMinutes"]', 'select[id*="Minutes" i]'],
      },
    },
  ],
  // 左の「ポストする」で開く画面の URL。ボタンは投稿するボタンと同じ文字なので押さない。公式の説明には無い URL で、実機ではまだ確かめていない
  openUrl: { url: "https://x.com/compose/post", ready: ['[data-testid="tweetTextarea_0"]'], replyPath: "/status/" },
  postLabel: "ポストする",
  postLabelEn: "Post",
  openHint: "投稿の画面(ホームの上の欄か「ポストする」で開く画面)だけを開いてから、もう一度押してください。",
  openHintEn: "Open only the post screen (the box at the top of Home, or the screen that \"Post\" opens), then try again.",
  maxWeight: X_MAX_WEIGHT,
  weight: xWeight,
};
