# Playwright 版(自分用・開発用)

コマンドから note の下書きを作る版です。ビルドした Chrome 拡張「Last One Click」(`extension/dist`)を読み込んだブラウザを Playwright で開き、拡張のポップアップに記事の URL を渡して、下書きを作るボタンを押します。note の画面に入れるのは拡張なので、**拡張に足した機能は、そのままこちらでも使えます**(目次・本文の画像・埋め込み・PR の URL からの読み込みなど。#178)。
見張り役(マージされた記事を、Linux の PC で自動で下書きにする。[auto-draft-linux.md](auto-draft-linux.md))も、これを使います。
ふだん使うのは Chrome 拡張です([../README.md](../README.md))。

**人間がやるのは2つだけ**:記事ディレクトリの URL を渡すことと、最後に公開ボタンを押すこと。

```
記事の md ファイル + サムネイル を git に push
        ↓
npm run draft -- <記事ディレクトリの GitHub URL>
        ↓
拡張を読み込んだ Chromium が開き、拡張がタイトル・本文・見出し画像・ハッシュタグ・マガジンを入れた状態で停止
        ↓
内容を確認して、自分で「公開に進む」→「投稿する」を押す
```

公開ボタンは**設計上、スクリプトからは絶対に押しません**。note には公式の投稿 API がなく、
完全自動公開は利用規約・アカウント凍結のリスクがあるためです。

## セットアップ(初回のみ)

```bash
npm install
(cd extension && npm ci)   # 拡張のビルドに使う(npm run draft が毎回ビルドする)
npx playwright install chromium
npm run login     # 開いた Chromium で note にログイン → ターミナルで Enter
```

ログイン状態は `.profile/` に保存されます(`.gitignore` 済み。Cookie を含むので絶対にコミットしない)。

Playwright 版は自動操作の検知を外す指定を入れていません。拡張を読み込むため、ブラウザは Playwright の Chromium だけです(Google Chrome はコマンドから拡張を読み込めないので、`PIGEON_BROWSER_CHANNEL=chrome` は使えなくなりました)。Chromium で note の画面がうまく開けない場合は、Chrome 拡張版を使ってください。

private リポジトリの記事を扱う場合は `.env.example` を `.env` にコピーして `GITHUB_TOKEN` を設定してください。

## 使い方

```bash
# 1. まず md ファイルが正しく読めるかだけ確認(ブラウザは開かない)
npm run preview -- https://github.com/you/last-one-click/tree/main/posts/2026-10-28-xxx
#    → .preview/index.html を開いて見た目をチェック

# 2. note の下書きを組み立てる
npm run draft -- https://github.com/you/last-one-click/tree/main/posts/2026-10-28-xxx
```

URL は `tree/`(ディレクトリ)でも `blob/.../article.md`(ファイル)でも raw URL でも、PR の URL(`.../pull/123`)でも構いません(拡張の「GitHub から読み込む」と同じ。記事が 2 本以上ある PR は、記事のフォルダの URL を渡してください)。

- 引数なし: 公開設定(ハッシュタグ・マガジン・有料と価格・有料ライン)まで入れて止まります。ブラウザで確かめて「投稿する」を自分で押し、ブラウザを閉じると終わります
- `--save`・`--hold`: 見張り役が使います([auto-draft-linux.md](auto-draft-linux.md))
- 拡張の設定(目次など)は、`.profile/` の中の拡張の設定を使います。ただし、上級者向けの表示・「本文の確認を飛ばして、公開設定まで進む」・GitHub トークンは、実行のあいだだけ変えて、終わったら戻します
- 最後のクレジット(「Last One Click で下書きしました」のリンクと `#LastOneClick`)は、`LOC_CREDIT_LINK=1` を付けたときだけ入れます(今までの Playwright 版は入れていなかったため)
- セレクタは、手元の `selectors/note.json` を使います(拡張が GitHub から読みに行くところを、手元のファイルに差し替えます。直して試すときに push しなくてよい)

## note の画面が変わって動かなくなったら

note の DOM は予告なく変わります。**これは前提**なので、壊れたときの直し方を書いておきます。

1. `npm run draft` を実行し、拡張のバナー(ターミナルにも同じ文が出る)で ✗ になった工程を確かめる
2. **その note のタブを開いたまま**、同じブラウザで拡張のポップアップ(`chrome-extension://<拡張の ID>/popup.html`)を開き、「拡張機能の設定」→「診断(動かないとき)」→「DOM 情報を取得」を押す。結果の一覧から、本来操作したかった要素を探す
3. `selectors/note.json` の該当キーを直す
4. もう一度 `npm run draft`(手元の `selectors/note.json` を使うので、push しなくても効く)

拡張の工程そのものを直すときは `extension/src/content.ts`(中身は `extension/src/lib/content/`)を直します。`npm run draft` は毎回拡張をビルドし直すので、そのまま試せます。

セレクタはすべて `selectors/note.json` に集約してあり、Chrome 拡張も同じファイルを読みます。
値は 2026-10-29 に実機で全工程 ✓ を確認済みです。note の画面が変わって ✗ になったら、この手順で合わせ直してください。

## Chrome ウェブストアのダッシュボード(申請ヘルパー。#240)

ストアのダッシュボードの「ストアの掲載情報」「プライバシー」の欄に、`extension/store/listing.md` の内容と `extension/` の画像を入れる。**「審査のため送信」は押さない**(人が中身を確かめてから押す)。「下書きとして保存する」も、`--save` を付けたときだけ押す。`fill` は、文字の欄に加えて、公式 URL(候補の一覧から選ぶ)・カテゴリ・言語(選ぶ欄)・成人向けコンテンツ(スイッチ)も `listing.md` の「基本」に合わせる。選ぶ欄で `listing.md` と同じ名前の選択肢が無ければ、選ばずに止め、選択肢の名前を出す(`listing.md` をそれに直す)。

Playwright が起動した Chrome では Google がログインを断ることがあるので、ふつうに起動した Google Chrome(専用のプロフィール `.store-profile/`・リモートデバッグを有効)に人がログインし、Playwright が後からつなぐ。

```bash
# 1. 申請ヘルパー用の Chrome を開く(初回は、その Chrome で Google にログインし、ダッシュボードを開く)
npm run store -- open
# 2. 別のターミナルで、つないでダッシュボードを読めるかを確かめる(読むだけ。数とあり・なしだけを出す)
npm run store -- check
# 3. ダッシュボードで「ストアの掲載情報」か「プライバシー」を開き、欄に入れる
#    欄ごとに「同じ」「違う(今の字数 → 入れる字数)」を出し、Enter で違う欄だけを入れる(Ctrl+C でやめる)
npm run store -- fill
# 4. 画面で中身を確かめ、自分で「下書きとして保存する」を押す。もう一方の画面を開いて 3. から繰り返す
#    慣れたら --save を付けると、全部入れられたときだけ「下書きとして保存する」も押す(npm run store -- fill --save)
#    2 つの画面をまとめて入れるときは --all --save。「ストアの掲載情報」→「プライバシー」の順に同じタブで画面を移り、
#    画面ごとに違いを出して Enter で入れ、保存できた(「下書きとして保存する」が押せなくなった)のを確かめてから次へ移る
#    (画面を移ると保存していない入力は消えるので、--save なしでは動かない)。
#    入れられない欄があれば、その画面は保存せず、次の画面にも移らずに止まる
npm run store -- fill --all --save
# 5. 画像を入れる(「ストアの掲載情報」の画面で)。欄ごとの見分け(アイコン・スクリーンショット・小さなプロモーション タイル・マーキー)と空きを出し、Enter で入れる
#    --replace を付けると、各枠の今ある画像を消してから、リポジトリの画像を全部入れ直す(リリースのときはこれで、ストアの画像をリポジトリと同じにする)
npm run store -- images --replace
# 種類を選ぶとき(icon・screenshot・promoSmall・marquee をカンマで並べる)
npm run store -- images --replace --only=icon,promoSmall,marquee
```

- 画像は `extension/icons/icon128.png`・`extension/store/screenshot-1〜5.png`・`promo-small.png`・`marquee.png`。ファイルを選ぶ欄に直接渡す(ボタンは押さない)
- 画像の欄は、まわりの文字(見出し・「画像を削除 …」のラベル)で見分ける。見分けられない・2 つある・空きが足りない枠には入れない
- 「画像を削除」のボタンはふだん見えないので、画像にマウスを載せて(内側から外へ順に)、それでも出なければボタンを focus してから押す。出なければ、ボタンと外側の表示の状態をターミナルに出して止める
- `--replace` を付けないときは、古い画像を消さない(空いている枠にだけ入れる)。付けたときは、始める前に「N 枚を消します。元に戻せません」と出し、ターミナルで `y` と答えたときだけ進める。見分けた枠の中の「画像を削除 …」のボタンを 1 つずつ押し、確かめのダイアログ(見出し「画像を削除」)の、文字がちょうど「削除」のボタンを押し、画像が減るのを確かめてから次へ進む。減らなければ止める。**消した画像は、保存せずに読み込み直しても戻らない**(ダイアログに「この操作は元に戻せません」と出る)。足りなくなった画像は `npm run store -- images` で入れ直す(`--save` を付けていても、全部入れられなければ保存しない)
- スクリーンショットは 1 枚ずつ番号順に入れ、画面の画像が増えるのを待ってから次を入れる。増えなければ止める(サイズや形式で断られたときは、画面のメッセージを見る)

- `--save`(`fill`・`images` のどちらにも付けられる): 全部入れられたときだけ、最後に文字がちょうど「下書きとして保存する」のボタンを 1 つだけ押す。入れられなかったもの(見つからない・2 つある・上限を超える欄、空きの足りない画像など、最初の見分けで入れないと決めたものも含む)が 1 つでもあれば押さない(人が確かめる)。**「審査のため送信」は、どのときも押さない**
- `fill`・`images` が動いている間、画面の右下に「入力中です。終わるまで、この画面を操作しないでください。」の帯を出す(終わったら「終わりました」、止まったら「止まりました」に変わる)。帯はお願いの表示で、マウスの操作を通す(ツールのクリックの邪魔をしない)。ページを読み込み直すと消える。帯の右上の「たたむ」で見出しの 1 行だけにでき(「ひらく」で戻す)、「閉じる」で消せる(同じ状態の間は出さず、終わった・止まったに変わるとまた出す)。この 2 つのボタンだけはマウスの操作を受け、ツールは押さない
- 欄は、見出し(ラベル)の先頭の文字で探す。見つからない・同じ名前の欄が 2 つある・上限の字数を超えるときは入れない
- 文字は人が打ったときと同じく入力のイベントが届く形で入れる。チェックは、押さない文字(`shared/forbidden-click.ts`。ストアでは「保存」「送信」「審査」「公開」「削除」も)に当たれば押さない
### 英語の掲載内容(`--lang=en`。#383)

ダッシュボードの「ストアの掲載情報」の言語の欄で **English を選んでから**(足す・選ぶのは人)、`--lang=en` を付けて入れる。英語で入れるのは、言語ごとに分かれている欄だけ。

```bash
# 説明に extension/store/en/listing.md の「詳細な説明」を入れる(慣れたら --save)
npm run store -- fill --lang=en
# スクリーンショットの枠に extension/store/en/screenshot-1〜5.png を入れる(今ある画像を入れ直すときは --replace)
npm run store -- images --lang=en --replace
```

- 入れるのは「説明」とスクリーンショットだけ。概要(manifest の説明。ダッシュボードでは直せない)・カテゴリ・URL・プライバシーの画面・アイコン・プロモタイルは言語ごとでないので、英語のときは触らない(`fill --all` と、`images --only` で `screenshot` 以外は使えない)
- 画面の説明に日本語(かな)が入っていれば、言語の切り替え忘れと見て、何も入れずに止める(日本語の説明を英語で上書きしないため)。English の欄が日本語の写しから始まっているときだけ、`--force` を付けて入れる
- `en/listing.md` の説明にかなが入っていても止める(貼り間違いを入れないため)

- `listing.md` 以外のファイルから入れるときは `npm run store -- fill <ファイル>`(書き方は `listing.md` と同じ)
- いつもの Chrome とは別のプロフィールで開く(最近の Chrome は、いつものプロフィールではリモートデバッグを有効にできない)。いつもの Chrome が開いていても使える
- Chrome が見つからないときは `CHROME_PATH` に場所を入れる。ポートは既定 9222(`STORE_DEBUG_PORT` で変えられる)
- リモートデバッグの間は、この PC の別のプログラムからもその Chrome を操作できる。使い終わったら、その Chrome を閉じる
- `check`・`fill` は Chrome を閉じない(つなぐのをやめるだけ)
- 画面が変わって欄が見つからなくなったときは、`store-helper/` の診断のスニペットで画面の作りを調べる

## ファイル構成

```
tools/
  draft.ts          # メイン。拡張をビルド → 拡張を読み込んだブラウザで記事を読み込み、下書きを作るボタンを押す → 公開手前で停止
  preview.ts        # ブラウザなしで md のパース結果を確認
  login.ts          # 初回ログイン用
  lib/
    article.ts      # GitHub から取得してサムネイルを Buffer で持つ(preview.ts が使う。残りは shared/article.ts)
    browser.ts      # 永続プロファイルで Chromium 起動
    extension.ts    # 拡張のビルド・拡張を読み込んだ Chromium の起動・ポップアップの操作・バナーの待ち受け
    selectors.ts    # selectors/note.json のうち、Playwright 版が自分で見るもの(ログインの画面・タイトル欄)
shared/             # 拡張と Playwright 版で共通の純粋ロジック(テストもここ)
  article.ts        # GitHub URL の正規化・front matter・タイトルの決定・md→HTML
  markdown-safe.ts  # 生の HTML を通さない(HTML コメントは取り除く)renderer と、DOM を使わない text/plain 化
  github-url.ts     # トークンを付けてよい送り先の判定
  forbidden-click.ts  # 「投稿する」「公開する」を押さない安全装置
  selectors-schema.ts # selectors/note.json の検査
  text-match.ts     # ボタン文言の完全一致
selectors/note.json      # note の DOM セレクタ(拡張と共有。壊れたらここだけ直す)
extension/          # Chrome 拡張版
templates/note/     # md の見本と見出し画像の見本
```

## 今後の拡張候補

- **サムネイル自動生成**:md の push をトリガーに GitHub Actions で画像生成 API を叩いて commit すれば、人間は md ファイルを push するだけになる
- **壊れ検知**:GitHub Actions で週1回、見本の記事(templates/note)に対して Playwright 版を公開設定画面まで走らせる(公開はしない)。note が変わった翌週には気づける
- **ダブルクリック起動**:ターミナルを開きたくない場合は、URL をダイアログで聞く `.command` / `.bat` を作って `npm run draft` を呼ぶ
