// SNS の投稿画面の診断(#450)で、ポップアップが activeTab で今のタブに入れる。
// 入れると、同じ ISOLATED の世界から呼べるように関数を置くだけで、自分からは何もしない(呼ぶのは lib/popup/diagnose-sns.ts)。
// 下書きを入れる sns-settings.js とは分ける(診断のために、入れている途中の流れを止めたり、押す関数を置いたりしないため)
import { buildSnsReport } from "./lib/diagnose-sns";

(globalThis as unknown as { __lastOneClickSnsDiagnose?: typeof buildSnsReport }).__lastOneClickSnsDiagnose = buildSnsReport;
