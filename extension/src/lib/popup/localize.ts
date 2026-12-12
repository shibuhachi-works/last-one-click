// popup.html の言葉を、ブラウザの表示言語(日本語・英語)に合わせる。
// popup.ts のいちばん最初に import する(ほかのファイルが、読み込んだ時点のボタンの文字などを覚えるので、その前に入れ替える)。
import { localizePage } from "../i18n";

localizePage();
