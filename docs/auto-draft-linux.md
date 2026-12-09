# マージしたら、Linux の PC で自動で下書きを作る(見張り役)

記事のリポジトリに新しい記事をマージすると、Linux の PC(デスクトップ環境のあるもの)が 5 分以内に気づいて、note に下書きを作って保存します。
**公開はしません。** 「投稿する」は押しません(押すのは「下書き保存」と、待つモードでの「公開に進む」まで)。確かめて公開するのは、いつも人です(スマホの note からでも公開できます)。

```
記事の PR をマージ(GitHub)
   ↓ 5 分以内に、PC の見張り役(tools/watch.ts)が気づく
PC で `tools/draft.ts --save` が動き、タイトル・本文・見出し画像を入れて「下書き保存」
   ↓ デスクトップの通知「下書きが完了しました」
note の「下書き」から開いて確かめ、ハッシュタグ・マガジンを入れて、自分で公開する
```

## 2 つのモード

`.watch.env` の `LOC_WATCH_MODE` で選びます。

| モード | 動き | 公開のしかた |
|---|---|---|
| `save`(既定) | タイトル・本文・見出し画像を入れて「下書き保存」し、窓を閉じる | スマホなどの note で「下書き」を開き、ハッシュタグ・マガジンを入れて、自分で公開する |
| `hold`(待つモード) | 「下書き保存」のあと、「公開に進む」でハッシュタグ・マガジンまで入れて、**窓を開いたまま待つ** | リモートデスクトップで PC の画面につなぎ、確かめて自分で「投稿する」を押し、窓を閉じる(8.) |

どちらも、押すのは「下書き保存」と「公開に進む」までで、「投稿する」は押しません。

## 記事ごとに PR のラベルで動きを選ぶ

記事のリポジトリに次のラベルを作り、記事を追加する PR に**マージする前に**付けます。記事の本文を変える必要はありません。

| PR のラベル | 動き |
|---|---|
| なし | `.watch.env` の `LOC_WATCH_MODE` に従う |
| `auto-draft:hold` | 待つモード(`--hold`) |
| `auto-draft:save` | 保存モード(`--save`) |
| `auto-draft:skip` | 下書きを作らず処理済みにする。通知は出さず、ログに残す |

複数あれば `skip` → `hold` → `save` の順で優先します。ラベル名は固定です。拡張から自分で下書きを作る記事には `auto-draft:skip` を付けると、見張り役との二重作成を防げます。

ラベルを見るには `.watch.env` に `GITHUB_TOKEN` が要ります(公開リポジトリでも)。トークンが無いと、GitHub の API は 1 時間に 60 回までしか使えないため、ラベルは見ずに、どの記事も `LOC_WATCH_MODE` で作ります(`auto-draft:skip` も効きません)。

記事を追加したコミットに紐づくマージ済み PR のラベルを使います。PR が無い直接 push はラベルなしとして扱います。API の取得に失敗した場合は既定モードで作らず、その回を止め、位置を進めずに次の回でやり直します。マージ後のラベル変更は間に合わない場合があります。処理済みの記事はラベルを変えても作り直しません。

導入後は、見張り役を動かす PC で `auto-draft:skip` を付けた記事の PR をマージし、下書きと通知が作られず、ログに記録されることを確認してください。

## できること・できないこと

- 下書きにするのは、見張るフォルダ(例 `posts/`)の下に**新しく足された** `article.md` だけです。手直し・名前の変更・削除では作りません(足したあと、同じ区間の中で名前を変えた記事は、変えたあとの名前で作ります)。同じ記事の下書きを二度は作りません
- `save` では、**ハッシュタグとマガジンは入りません。** note の公開設定の画面は、閉じると入れたものが消えるためです。公開するときに入れてください(`hold` では入ります)
- 入れるのは Chrome 拡張と同じ工程です(見張り役は、拡張を読み込んだブラウザを動かします。#178)。本文の画像・目次・埋め込みも入ります
- 見張り役が使うのは、Playwright 版(専用のブラウザ)です。ふだん使っているブラウザとは別で、note のログイン状態はこのリポジトリの `.profile/` に保存されます(コミットされません)。ログイン状態を、GitHub など PC の外に出すことはありません

## 1. 準備(1 回だけ)

Node.js(22 以上)と git が要ります。ディストリビューションの標準の Node.js が古いときは、NodeSource などで 22 以上を入れます。

```bash
sudo apt install git libnotify-bin libsecret-tools
git clone https://github.com/shibuhachi-works/last-one-click.git ~/last-one-click
cd ~/last-one-click
npm ci
(cd extension && npm ci)   # 見張り役は、下書きを作るたびに拡張をビルドして読み込む
npx playwright install --with-deps chromium   # ブラウザと、動かすのに要るライブラリ(sudo を聞かれる)
npm run login      # 開いたブラウザで note にログインして、窓を閉じる
```

`npm run login` は、デスクトップの画面の前で(または画面共有で)行います。SSH から実行するときは、デスクトップにログインしている状態で、窓をその PC の画面に出すように指定します(GNOME の場合)。

```bash
DISPLAY=:0 XAUTHORITY=$(ls /run/user/$(id -u)/.mutter-Xwaylandauth.* | head -1) npm run login
```

`tools/linux/watch.sh` は、この指定を自動で付けます。

## 2. 記事のリポジトリが private なら、読み取り専用のトークンを入れる

GitHub の Settings → Developer settings → Fine-grained tokens で、**記事のリポジトリだけ**・**Contents: Read-only** と **Pull requests: Read-only** のトークンを作ります。
GNOME のキーリングに入れます(下のコマンドを実行すると、トークンを聞かれるので貼り付けます)。

```bash
secret-tool store --label="Last One Click watch" service last-one-click-watch
```

キーリングが使えないときは、本人だけが読めるファイルに置きます(`watch.sh` は、権限が 600 でなければ止まります)。

```bash
mkdir -p ~/.config/last-one-click
install -m 600 /dev/null ~/.config/last-one-click/github-token
nano ~/.config/last-one-click/github-token    # トークンを貼って保存
```

public のリポジトリなら、この手順はいりません。

## 3. 見張る場所を `.watch.env` に書く

リポジトリ直下に `.watch.env` を作ります(コミットされません)。

```bash
LOC_WATCH_REPO=あなた/記事のリポジトリ
LOC_WATCH_PREFIX=posts/
LOC_WATCH_BRANCH=main
# 待つモードにするときだけ
# LOC_WATCH_MODE=hold
```

設定を確かめます。`LOC_WATCH_DRY_RUN=1` のときは、選んだ記事を表示するだけで、下書きは作らず、覚えた位置も書き換えません。

```bash
LOC_WATCH_DRY_RUN=1 tools/linux/watch.sh
```

よければ、一度ふつうに動かします。1 回目は、いまの位置を覚えるだけで、過去の記事は下書きにしません。

```bash
tools/linux/watch.sh
```

## 4. 5 分おきに動かす(systemd のユーザータイマー)

```bash
mkdir -p ~/.config/systemd/user
cp tools/linux/last-one-click-watch.service tools/linux/last-one-click-watch.timer ~/.config/systemd/user/
# リポジトリを ~/last-one-click 以外に置いたときは、.service の ExecStart を書き換える(例 ~/dev/last-one-click なら %h/dev/last-one-click/tools/linux/watch.sh)
systemctl --user daemon-reload
systemctl --user enable --now last-one-click-watch.timer
```

デスクトップにログインしている間だけ動きます(ブラウザの窓を画面に出すため)。止めるときは `systemctl --user disable --now last-one-click-watch.timer`。

## 5. PC の設定

- **スリープしない**: 設定 →「電源」で「自動サスペンド」をオフにする。スリープ中は動かず、起きたときにまとめて処理します
- **自動ログイン**: 再起動したあとも見張り役が動くように、設定 →「ユーザー」で自動ログインをオンにする(GDM の場合)。画面のロックはかかっていても動きます

## 6. 外から(SSH で)見る・動かす

SSH で入った端末から直接 `npm run draft` を動かすと、ブラウザの窓が画面に出ないことがあります。systemd に「いますぐ動かして」と頼みます(デスクトップにログインしている状態で)。

```bash
systemctl --user start last-one-click-watch.service      # いますぐ 1 回動かす
journalctl --user -u last-one-click-watch -n 50           # ログを見る
systemctl --user list-timers last-one-click-watch.timer   # 次にいつ動くか
```

SSH や画面共有の入り口を、インターネットにそのまま開けないでください。外から入るときは、Tailscale などの自分専用のネットワークを使います。

## 7. 通知を Slack などにも送る(任意)

デスクトップの通知に加えて、決めた URL(Webhook)に JSON を POST できます。外出中でも、スマホの Slack などで気づけます。

- 送る中身: `{"text": "Last One Click: 下書きが完了しました\n(記事のタイトルなど)", "content": "(同じ文)"}`。`text` は Slack の Incoming Webhook、`content` は Discord の Webhook がそのまま表示します。ほかの受け手でも、この JSON を読めば使えます
- 送る場面はデスクトップの通知と同じです(下書きが完了した・ログインしていない・作れなかった)。メンテナンス中は送りません
- URL は `https://` だけを受け付けます。送れなくても、下書きの処理は止まりません(ログに残ります)

URL は合い言葉と同じです(知られると、誰でもそのチャンネルに書き込めます)。ファイルには書かず、キーリングに入れます。

```bash
secret-tool store --label="Last One Click webhook" service last-one-click-webhook
```

「下書きが完了しました」のときに送る文は、`.watch.env` の `LOC_WATCH_MESSAGE` で自分で決められます(リモートデスクトップのリンクを入れる、など)。書かないとき・空のときは、上の既定の文を送ります。

```bash
LOC_WATCH_MESSAGE='「{title}」の下書きが完了しました\nリモートデスクトップ: rdp://full%20address=s:<Tailscale での PC の名前>:3389'
```

- `{title}` は記事のタイトル(保存モードでは記事のフォルダ名)、`{default}` は既定の文、`\n` は改行に置き換わります
- `'…'`(シングルクォート)で囲みます。`.watch.env` はシェルで読み込むので、囲まないと空白や `<` `|` `$` で壊れます
- 変わるのは、保存モード・待つモードの「下書きが完了しました」の Webhook の文だけです。デスクトップの通知と、ほかの場面(ログインしていない・作れなかった)の文は変わりません
- Slack では `<rdp://…|PC につなぐ>` と書くと、文字のリンクになります。リンクを押してアプリが開くかは、Slack とリモートデスクトップのアプリしだいです。開かないときは、リモートデスクトップのアプリから PC を選んでつなぎます

Slack なら、api.slack.com/apps でアプリを作り、「Incoming Webhooks」をオンにして、通知用のチャンネル(自分だけのプライベートチャンネルで十分)の URL を発行します。

## 8. 待つモード(hold)で、リモートから公開する

1. 設定 →「システム」→「リモートデスクトップ」で「デスクトップ共有」と「リモートコントロール」をオンにし、接続用のユーザー名とパスワードを決める(GNOME の場合。RDP で接続できるようになる)
2. PC と手元の端末の両方に Tailscale などを入れて、自分専用のネットワークでつなぐ。RDP の入り口(3389 番)をインターネットにそのまま開けない
3. 手元の端末から接続する(iPhone・iPad・Mac・Windows は Microsoft の「Windows App」、Linux は Remmina)。接続先は Tailscale の PC の名前か IP
4. 通知「下書きが完了しました」が出たら接続し、本文と公開設定を確かめて、自分で「投稿する」を押す。終わったら、その窓を閉じる
5. 窓を閉じると、見張り役は次の記事に進む(2 本以上あるときは、1 本ずつ開く)

- 待っている間に時間の上限はありません。窓を閉じるまで、次の見張りは始まりません
- 公開せずに窓を閉じても構いません。下書きは保存済みなので、あとで note から公開できます(このときハッシュタグ・マガジンは消えます)
- 画面がロックされていると、接続したときにロック画面が出ます。パスワードを入れて解除してください

## 9. 結果をファイルに記録する(任意)

記事 1 本の処理が終わるたびに、結果を 1 行(1 行が 1 つの JSON)ずつ手元のファイルに足せます。あとから「何本作れて、何本止まったか」「どの工程で止まったか」を数えるためのものです。
`.watch.env` に置き場所を書いたときだけ記録します。書かなければ、何も記録しません(今までどおり)。`LOC_WATCH_DRY_RUN=1` のときも記録しません。

```bash
LOC_WATCH_RESULTS=$HOME/.local/state/last-one-click/watch-results.jsonl
```

置き場所はリポジトリの外にしてください(フォルダが無ければ作ります)。1 行の形:

```json
{"time":"2026-12-01T09:00:00.000Z","article":"2026-12-01-sample","mode":"hold","result":"stopped_after_save","steps":["マガジン"]}
```

| 項目 | 中身 |
|---|---|
| `time` | 処理が終わった時刻(ISO 8601、UTC) |
| `article` | 記事のフォルダ名(パスの最後の部分) |
| `mode` | 動き(`save`・`hold`) |
| `result` | `saved` 保存できた / `stopped_after_save` 保存のあとで止まった / `failed` 作れなかった / `not_logged_in` ログインしていない / `maintenance` note がメンテナンス中 |
| `steps` | 止まった工程(`タイトル`・`本文`・`見出し画像`・`公開設定`・`マガジン`・`下書き保存` など。一覧は `tools/lib/watch-results.ts`)。分からなければ空 |

- 記録するのは上の項目だけです。記事の本文・タイトル・URL・アカウントの名前・Cookie・トークンは書きません
- `auto-draft:skip` の記事と、前の回で下書き保存まで済んでいた記事は、下書きを作らないので記録しません
- 記録を書けなくても(フォルダの権限など)、見張り役の動きは変わりません(ログに残ります)
- 数える例: `jq -r .result ~/.local/state/last-one-click/watch-results.jsonl | sort | uniq -c`

## 困ったとき

| 通知・ログ | すること |
|---|---|
| (通知なし)ログに「note がメンテナンス中なので、この回は止めます」 | note のメンテナンス中は、通知を出さずに 5 分ごとにやり直します。明けたら自動で下書きを作るので、何もしなくてよい |
| note にログインしていません | デスクトップで `npm run login` をやり直す。次の回で、その記事から続きます |
| 下書きを作れませんでした | `journalctl --user -u last-one-click-watch` を見る。note の画面が変わったときは `selectors/note.json` を直す。直れば、次の回でその記事からやり直します |
| ブラウザが起動しない(画面が無い) | `systemctl --user show-environment` に `DISPLAY` か `WAYLAND_DISPLAY` があるか見る。無ければ、デスクトップの端末で `systemctl --user import-environment DISPLAY WAYLAND_DISPLAY XAUTHORITY` を実行する |
| タイマーが動かない | `systemctl --user status graphical-session.target` が active か見る。デスクトップによっては active にならないので、そのときは `.timer` の `WantedBy=` を `default.target` に変えて、enable し直す |
| 変更されたファイルが多すぎて… | 一度に 300 ファイル以上が変わったとき。`.watch-state.json` の `lastSha` を、記事のリポジトリの main の先頭に書き換えてやり直す(その間に足された記事は、手で下書きにする) |
| note に弾かれる(ロボットと判断される) | 見張り役は拡張を読み込むため、Playwright の Chromium でしか動きません(Google Chrome はコマンドから拡張を読み込めない)。弾かれるときは、Chrome 拡張版で下書きを作ってください |
| 拡張のビルドに失敗しました | `cd ~/last-one-click/extension && npm ci` をやり直す |
