# プライバシーポリシー / Privacy Policy — Last One Click

最終更新: 2026-12-23

## 日本語

**Last One Click**(以下「本拡張」)は、ユーザーが貼り付けた Markdown の記事を note.com のエディタ(と、ユーザーが許可した追加の対応先の記事の編集画面)に下書きとして入力する Chrome 拡張です。

### 収集するデータ

本拡張は、個人情報を含むいかなるデータも収集・送信・販売しません。サーバーを持たず、利用状況の計測(アナリティクス)も行いません。

### 拡張の中で扱うデータ

- **記事の内容**(タイトル・本文・見出し画像・本文の画像・ハッシュタグ・マガジン名): ポップアップから note のタブへ渡すため、Chrome の拡張用ストレージ(`chrome.storage.local`)に一時的に保存します。note.com(と、ユーザーが許可した追加の対応先のタブ)以外には送りません。また、続けてほかのサービスの投稿画面に入れるときに入れ直さなくてよいよう、読み込んだ Markdown と、一緒に読み込んだ見出し画像・SNS 用の画像・字幕のファイル、GitHub から読み込んだときはその URL と選んだ Markdown のファイル名を、Chrome の拡張用の一時的なストレージ(`chrome.storage.session`)に置きます。Markdown とファイルを使うのは読み込んでから最大 3 時間で、過ぎたものは次に拡張のウィンドウを開いたときに使わずに消します。URL とファイル名は、ブラウザを閉じるまで置きます。「消す」を押すか、ブラウザを閉じても消えます。ディスクには残らず、置いたものをどこにも送りません(下書きに入れるのは、ユーザーがボタンを押したときだけです)。
- **GitHub トークン**(任意): private リポジトリの記事を読むときだけユーザーが設定します(何本か登録でき、読む URL のアカウント・組織ごとに、ユーザーが選んだ 1 本だけを使います。選んだ組み合わせもこの拡張の中にだけ保存します)。拡張のストレージにのみ保存し、`raw.githubusercontent.com` と、PR の URL から記事を読むときの `api.github.com`(その PR の情報と変わったファイルの一覧の問い合わせだけ)と、リリースの URL から読むときの `api.github.com`(そのリリースの情報とファイルの問い合わせだけ)以外には送りません。
- **設定**(セレクタ定義の URL など): 拡張のストレージにのみ保存します。
- **ログイン中の note アカウントの名前・ID・アイコンの画像の URL**: 違うアカウントで投稿しないよう、拡張のウィンドウと note の編集画面のバナーに出すためだけに読みます。画面に出すだけで、保存しません(拡張のストレージにも入れません)。note.com 以外には送りません。アイコンは、note の応答にある画像の URL をそのまま表示します。
- **追加の対応先のログイン中のアカウントの名前・アイコンの画像の URL**: 追加の対応先に入れるとき、拡張のウィンドウに出すためだけに、そのサイトのページに出ている名前とアイコンを読みます。画面に出すだけで、保存しません。そのサイト以外には送りません。
- **SNS(X・Threads・Bluesky・YouTube・Instagram・TikTok・ニコニコ動画)のログイン中のアカウントの名前・アイコンの画像の URL**: そのサービスの投稿画面のタブで拡張のウィンドウを開いたとき、違うアカウントで投稿しないよう、拡張のウィンドウに出すためだけに、そのタブの画面に出ている名前とアイコンを 1 回だけ読みます(Chrome の `activeTab` による、そのタブだけの読み取り)。画面に出すだけで、保存しません。どこにも送りません。

### 認証情報

本拡張は note.com の Cookie を読みません(`cookies` 権限を持ちません)。パスワードにも触れません。ユーザーがログイン済みの note のタブの中で動くだけです。

ただし、ログイン中のアカウントの名前とアイコンを表示するため、ユーザーの note のタブの中から note.com に、ログイン中のユーザーの情報を返す問い合わせ(GET。書き込みはしません)を 1 回行います。拡張のウィンドウを開いたときに note のタブが無ければ(またはタブから返事が無ければ)、拡張(バックグラウンド)から note.com に同じ問い合わせを 1 回行います。このとき、ログインの状態(Cookie)はブラウザが note.com に付けて送るだけで、本拡張はその中身を読みません。結果は画面に出すだけで、保存も、note.com 以外への送信もしません。問い合わせるのは、拡張のウィンドウを開いたとき・下書きを入れ終えたとき・公開設定を入れたあと・診断のときだけです。定期的には問い合わせません。

### 追加の対応先

本拡張は、note のほかに、もう 1 つのサイト(追加の対応先。ホストは拡張の manifest の `optional_host_permissions` にある、GitHub のもの以外の 1 つだけ)の記事の編集画面にも下書きを入れられます。このサイトへの権限は、入れるときには求めません。ユーザーがそのサイトのページで拡張のウィンドウを開き、「使えるようにする」を押して許可したときだけ動きます。許可は「記事の設定」のスイッチでいつでも外せます。そのサイトの Cookie は読みません。ログイン中のアカウントの名前が開いているページに無いとき(編集画面など)だけ、同じサイトのマイページを 1 回読みます(GET。書き込みはしません)。拡張は、そのサイトの「下書き保存」「確認画面へ」を押しません。

同じサイトの短い投稿の画面にも、md の `extra_post:` の文を入れられます。その画面のタブで拡張のウィンドウを開き、下書きを作るボタンを押したときだけ、そのタブの投稿の欄に入れます(Chrome の `activeTab`。権限は増えません)。違うアカウントで投稿しないよう、そのタブの画面に出ている名前とアイコンを 1 回だけ読んで、拡張のウィンドウに出します(保存も送信もしません)。投稿の画面が開いていなければ開きます。投稿のボタンは押しません。

GitHub のリリースの URL から記事を読むときだけ、`api.github.com` と `release-assets.githubusercontent.com`(リリースのファイルの転送先)への接続の許可を求めます(`optional_host_permissions`。入れるときには求めません)。そのリリースの情報と、md・画像・字幕のファイルを読むだけで、何も書き込みません。読んだファイルは記事を組み立てるのに使うだけで、ほかへは送りません。

### X の投稿画面(キャプションだけ)

ユーザーが X(`x.com`)のタブで拡張のウィンドウを開き、「X の下書きを作成」を押したときだけ、Markdown の front matter の `x:` に書いた文を、そのタブの投稿の欄に入れます(Chrome の `activeTab` による、そのタブへの 1 回だけの入力)。X への常時の権限は持たず、X のページを読み取って送ることもしません(ログイン中のアカウントの名前とアイコンを、拡張のウィンドウに出すためだけに画面から読みます。送りません)。動画はユーザーが X の画面で選びます。拡張は「ポストする」を押しません。

### 外部との通信

- `note.com` / `editor.note.com`: ユーザーのタブ内で下書きを入力するため(content script)。また、ログイン中のアカウントの名前とアイコンを表示するため、ユーザーのタブの中から(拡張のウィンドウを開いたときに note のタブが無ければ拡張から)note.com のログイン中のユーザーの情報を 1 回読むため
- `raw.githubusercontent.com`: ユーザーが指定した Markdown・画像と、note の画面構成に追従するためのセレクタ定義(JSON)を読むため
- `api.github.com`: ユーザーが GitHub の PR の URL を指定したときだけ、その PR の最新のコミットと変わったファイルの一覧を読み、読む記事を決めるため。リリースの URL を指定したとき(許可したときだけ)は、そのリリースの情報と、md・画像・字幕のファイルを読むため
- `release-assets.githubusercontent.com`(許可したときだけ): リリースのファイルを `api.github.com` から転送されて受け取るため
- 追加の対応先(ユーザーが許可したときだけ): ユーザーのタブ内で下書きを入力するため(content script)と、ログイン中のアカウントの名前を出すため
- `x.com`(ユーザーが X のタブで「X の下書きを作成」を押したときだけ): そのタブの投稿の欄にキャプションを入れるため(投稿の欄がなければ、そのタブを X の投稿の画面に移してから入れます。md の文は URL に付けません)。本拡張から X に通信はしません(入れた文は、ユーザーが「ポストする」を押したときに X が送ります)
- `studio.youtube.com`(ユーザーが YouTube Studio のタブで「YouTube の下書きを作成」を押したときだけ): そのタブのアップロードの画面のタイトルと説明の欄に、md の `youtube_title:`・`youtube:` の文を入れ、md にあればタグを入れて、md で選んだ値の設定(子ども向けか・年齢制限・有料プロモーション・AI の使用・ショート リミックス)のラジオボタンを押すため(たたまれていれば「すべて表示」を開いてから)。また、ユーザーが「字幕」の「タイトルと説明」のダイアログを開いているときは、md に書いたその言語のタイトルと説明を、ダイアログの欄に入れるため(`activeTab` による 1 回だけの操作。「公開」は押しません)。本拡張から YouTube に通信はしません(入れた文は、ユーザーが「公開」を押したときに YouTube が送ります)
- `threads.com` / `threads.net`(ユーザーが Threads のタブで「Threads の下書きを作成」を押したときだけ): そのタブの「新規スレッド」の画面の投稿の欄に、md の `threads:` の文を入れるため(画面が開いていなければ「新しいスレッド」を押して開きます。「投稿」は押しません)。本拡張から Threads に通信はしません(入れた文は、ユーザーが「投稿」を押したときに Threads が送ります)
- `bsky.app`(ユーザーが Bluesky のタブで「Bluesky の下書きを作成」を押したときだけ): そのタブの「新しい投稿」の画面の投稿の欄に、md の `bluesky:` の文を入れるため(画面が開いていなければ、そのタブを Bluesky の投稿の画面に移してから入れます。md の文は URL に付けません。「投稿」は押しません)。本拡張から Bluesky に通信はしません(入れた文は、Bluesky の画面がふだんの入力と同じように扱います)
- `instagram.com`(ユーザーが Instagram のタブで「Instagram の下書きを作成」を押したときだけ): そのタブの「作成」の画面のキャプションの欄に、md の `instagram:` の文を入れ、md にあれば、AI ラベル・「いいね！」数と閲覧数を隠す・コメントをオフにするのスイッチを md の値に合わせて押すため(「シェア」は押しません)。本拡張から Instagram に通信はしません(入れた文は、ユーザーが「シェア」を押したときに Instagram が送ります)
- `tiktok.com`(ユーザーが TikTok のタブで「TikTok の下書きを作成」を押したときだけ): そのタブのキャプションの欄に md の `tiktok:` の文を入れ、md にあれば、コメント・コンテンツの再利用・リミックスの許可、AI 生成コンテンツ、視聴者制限のチェックボックス・スイッチを md の値に合わせて押すため(たたまれていれば「さらに表示」を開いてから。「投稿」「下書きを保存」は押しません)。本拡張から TikTok に通信はしません(入れた文は、ユーザーが「投稿」を押したときに TikTok が送ります)
- `garage.nicovideo.jp`(ユーザーがニコニコ動画の投稿画面のタブで「ニコニコ動画 の下書きを作成」を押したときだけ): そのタブの動画タイトルと動画説明文の欄に、md の `niconico_title:`・`niconico:` の文を入れ、ジャンルとシリーズの一覧から `niconico_genre:`・`niconico_series:` の項目を選ぶため(保存・投稿のボタンは押しません)。本拡張からニコニコ動画に通信はしません(入れた文は、ニコニコ動画の画面がふだんの入力と同じように扱います)

### 公開ボタン

本拡張は、投稿・公開ボタンを押しません。公開はユーザー自身の操作で行います。

### 変更

このポリシーを変更する場合は、このページを更新します。

### 連絡先

https://shibuhachi.works/about/ のお問い合わせ先、または Chrome ウェブストアの掲載ページに表示される開発者の連絡先

## English

**Last One Click** is a Chrome extension that fills a note.com draft (title, body, header image, hashtags, magazine) from Markdown you paste. It can also fill a draft on one additional site (the single non-GitHub host in the manifest's `optional_host_permissions`), only after you allow it.

- **No data collection.** The extension does not collect, transmit, or sell any data, has no server, and runs no analytics.
- **Data handled locally.** The article you paste (including its images) is stored temporarily in `chrome.storage.local` to hand it from the popup to the note.com tab, and is sent nowhere except note.com (and the additional site's tab, if you allowed it). So that you don't have to load it again for the next service's post screen, the Markdown you loaded, and the header image, social media images and subtitle files loaded with it (and, when you load from GitHub, the URL and the name of the Markdown file you chose), are also kept in Chrome's temporary extension storage (`chrome.storage.session`). The Markdown and files are used for at most 3 hours after loading; anything older is deleted, unused, the next time you open the popup. The URL and file name are kept until you close the browser. All of them are also deleted when you press "Clear" or close the browser. They are not written to disk and are sent nowhere from there (they go into a draft only when you press the button). An optional GitHub token (for private repositories) is stored only in the extension's storage and sent only to `raw.githubusercontent.com` and, when you load an article from a pull request URL, to `api.github.com` (only the requests for that pull request and its changed files, or, when you load from a release URL, for that release and its files). Only when you load from a GitHub release URL, the extension asks for access to `api.github.com` and `release-assets.githubusercontent.com` (where release files are redirected to), as optional host permissions; it only reads that release's information and its md, image and subtitle files.
- **No credentials.** The extension never reads note.com cookies (it has no `cookies` permission) and never touches your password. It works inside the note.com tab you are already logged into.
- **Logged-in account.** To help you avoid posting from the wrong account, the extension shows the name and icon of the note account you are logged into, in its popup and in the banner on the note editor. To get them, it makes one read-only (GET) request from your note.com tab to note.com's "current user" endpoint (when you open the popup and no note.com tab is open, or the tab does not answer, the extension's background makes that same single request to note.com instead); your browser attaches its own login state (cookies) to that request, and the extension does not read them. The name, ID and icon URL are only shown on screen: they are not stored (not even in the extension's storage) and are sent nowhere except note.com. The icon is displayed directly from the image URL in note's response. The request is made only when you open the popup, when a draft has been filled in, after the publish settings have been filled in, and when you run the diagnostics. It never polls.
- **Network.** `note.com` / `editor.note.com` (filling the draft in your tab, and reading the logged-in account once, from your tab or, when no note.com tab is open, from the extension), `raw.githubusercontent.com` (reading the Markdown/images you point to, and a selector definition JSON), and `api.github.com` (only when you give a pull request URL: reading that pull request's latest commit and changed files to find the article; or, only after you allow it, when you give a release URL: reading that release and its md, image and subtitle files, which are redirected to `release-assets.githubusercontent.com`).
- **Additional site.** The extension asks for access to the additional site only when you press "使えるようにする" (enable) in the popup on that site; it is not requested at install time, and you can turn it off at any time in the popup's settings. On that site it fills the draft in your tab, and reads the logged-in account's name and icon from the page (fetching the same site's account page once with GET only when the open page does not show the name). It never reads that site's cookies, stores nothing, and never clicks its save or confirm buttons. On the same site's short post screen, when you press the button in the popup, it puts the `extra_post:` text from your Markdown into the post field of that tab only (with `activeTab`, no extra permission), opening the post screen if it is not open, and shows the logged-in account's name and icon read once from that page. It never presses the post button.
- **Social media upload screens.** When you open the popup on an X, Threads, Bluesky, YouTube Studio, Instagram, TikTok or niconico garage tab, the extension reads the logged-in account's name and icon from that page once to show them in the popup (through Chrome's `activeTab`; not stored, sent nowhere). Only when you press the button to fill the draft does it put the caption from your Markdown into that tab's post fields (on YouTube Studio, also the title and description of an open translation dialog), and set the tags, radio buttons, checkboxes and switches you wrote in the Markdown. On Threads, it opens the new thread screen first if it is not open. On X and Bluesky, if the post screen is not open, it moves the same tab to that site's post screen first (your text is not put in the URL). It has no standing access to these sites, makes no requests to them itself, and never clicks Post, Publish, Share or Save.
- **It never clicks Publish.** Publishing is always your own click.

Contact: https://shibuhachi.works/about/ or the developer contact shown on the Chrome Web Store listing.
