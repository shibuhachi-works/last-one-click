# ストア画像

- `../icons/icon.svg`: 文字なしのアイコン原稿。全サイズ(16/32/48/128)で同じ 1 原稿。鳩を枠いっぱいに置き、くちばしに紙片。16px でも潰れないようカーソルは入れない(紙片の線は 3.5px)。`npm run icons` で PNG に書き出す。
- `promo-small.svg`: 440×280 の文字なし素材。鳩を従来比約15%拡大し、紙と合わせて左1/3の上下中央に配置。紙はくちばし側に置き、体と重ねない。右2/3は文言用の余白。
- `marquee.svg`: 1400×560 の文字なし素材。ブラウザ内は見出し1本と箇条書き3本。小さな手は右下から入り、ボタンは全体を見せる。カーソルはボタン上方に間隔を空けて置く。右半分は文言用の余白。
- `promo-small.png` / `marquee.png`: 今回指定された掲載文を重ねた完成画像。SVG に文字は含めず、文言は `screenshots.mjs` で管理する。
- `screenshot-1.png` 〜 `screenshot-5.png`: ストアのスクリーンショット(1280×800、アルファなしの PNG、最大 5 枚)。Shazam のストア掲載のように「大きな見出し + 画面」で魅力を伝える。1: ポップアップ(入力例つき)、2: 1 つの md から、5 つの SNS の投稿画面へ(md の見本と、X・Threads・YouTube・Instagram・TikTok の投稿画面を模したカード。本物の画面・ロゴは使わず、色は知らせ(バナー)と同じ。見本の文は中立な題材の「週末の料理の動画」)、3: 最後のワンクリックは、あなたの手で(マーキーの素材を背景なしで使い、本物のバナーを重ねる)、4: しくみの図(今までの手作業と、3 つの手順)、5: 触るもの・触らないものの図。4・5 は、紹介ページの図と同じ中身を、文字入りの SVG(`diagram-how.svg`・`diagram-safe.svg`)から作る(言葉を直すときは、SVG の中の文字を直して作り直す)。note・SNS の画面そのものは撮れないので、拡張の実際の部品と文字なしの素材で組む。v0.2.1 で、SNS の投稿画面に入れる機能を見せる 2 を足し、前の 3(ドラッグ＆ドロップ)は外した(ドロップの欄は 1 に写っている)。

3素材の鳩は同じパスを使用する。背景のグラデーションは従来どおり。小さなプロモタイルの3行目は不透明度0.9で描画する。

生成時の比率指定よりもストアの提出寸法を優先し、完成画像はそれぞれ 440×280、1400×560 にしている。文言内の空白と句読点は指定どおりで、長い見出しと説明は読みやすい位置で折り返す。

リポジトリ直下で `npm ci && npx playwright install chromium`、続けて `extension/` で `npm ci && npm run icons && npm run build && npm run screenshots`。既存の Chromium を使う場合は `PLAYWRIGHT_CHROMIUM_PATH` に実行ファイルのパスを指定できる。日本語の描画には Noto Sans CJK JP を推奨する。

`npm run screenshots` は、画像の元のファイル(`screenshot-inputs.mjs` の一覧)の指紋を `screenshots.lock` に残す。`npm run check-screenshots` はそれを今の指紋と比べ、ポップアップや素材を変えたのに画像を作り直していなければ知らせる(リリースの workflow では止まり、ふだんの CI では注意が出る)。画像に写る部品を足したら、`screenshot-inputs.mjs` の一覧にも足す。

英語の掲載用は `en/` にある。`en/listing.md`(英語の掲載文)、`en/screenshot-1.png` 〜 `en/screenshot-5.png`(`npm run screenshots:en` で `screenshots-lang.mjs` から作る)、`en/diagram-*.svg`(4・5 の図の英語版。言葉を直すときは、この SVG の中の文字を直して作り直す)。英語の画像は `screenshots.lock` の指紋には入れていない(日本語の画像の確かめを変えないため)。ポップアップや素材を変えたら、英語の画像も作り直す。小さなプロモタイル・マーキーは、ストアで言語ごとに分けられず全言語で同じ画像が出るので、英語版は作らない。

韓国語の掲載用は `ko/` にあり、英語と同じ作り(`ko/listing.md`・`ko/screenshot-1.png` 〜 `ko/screenshot-5.png`・`ko/diagram-*.svg`)。`npm run screenshots:ko` で、英語と同じ `screenshots-lang.mjs` から作る。画像に入れる言葉は、このスクリプトの `TEXTS` に言語ごとに書く。韓国語の描画には Noto Sans CJK KR を使う。SNS の画面は日本語か英語の表示のときだけ入れられるので、画像の投稿のボタンの名前は英語のままにする。韓国語の画像も `screenshots.lock` の指紋には入れていないので、ポップアップや素材を変えたら作り直す。
