# スマホ版の試作

AI が作った md をスマホで貼ると、SNS ごとの文に分けて投稿画面まで運ぶ、1 枚の Web ページ。使えるかを試すためのもので、まだ公開していない。拡張の ZIP には入らない。

- X・Threads: 文を入れた状態で投稿画面を開く(各サービスの公式の Web Intent)
- YouTube・Instagram・TikTok: 文をコピーする
- 渡せないもの: 画像・動画、投票、タグなどの設定
- 投稿のボタンは押さない。書いた文は、ページからどこにも送らない(CSP で通信を止めている)

作り方: `extension/` で `npm run build:mobile` → `dist-mobile/index.html`。md の読み取りは拡張と同じ `shared/`(`shared/mobile-post.ts`)。
