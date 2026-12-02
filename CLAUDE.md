# CLAUDE.md

このリポジトリの決まりは AGENTS.md にある。Claude Code も同じ決まりに従う。

@AGENTS.md

## 画面を変える PR には、見た目の差分を付ける

拡張の画面(`extension/src/popup.html`・`popup.css`・`popup.ts`・`extension/src/lib/popup/` など、ポップアップに出るもの)を変える PR では、変える前と後のスクリーンショットを PR の本文に付ける。ポップアップはふつうのページではない(`chrome.*` が要る)ので、拡張を読み込んだ Chromium で開いて撮る。

1. 前(PR のベース。ふつうは `origin/main`)と後(PR のブランチ)を、別々の worktree でビルドする

   ```sh
   git worktree add --detach /tmp/loc-before origin/main
   (cd /tmp/loc-before/extension && npm ci && npm run build)
   (cd extension && npm ci && npm run build)   # PR のブランチ側
   ```

2. PR のブランチ側(直下で `npm ci` 済み)から、`tools/popup-shot.ts` で両方を撮る。前と後は同じ md で撮る

   ```sh
   npm run popup-shot -- --dist /tmp/loc-before/extension/dist --out /tmp/shots/before.png --md templates/note/article.md
   npm run popup-shot -- --dist extension/dist --out /tmp/shots/after.png --md templates/note/article.md
   ```

   - 画面を出さない Chromium に、まっさらなプロファイルで拡張を読み込み、`chrome-extension://<ID>/popup.html` のページ全体を撮る。外への通信は止める
   - 変えたところが md を入れる前の状態なら `--md` を外す。ウィンドウで開いたときの見た目は `--window`
   - md は見本 `templates/note/article.md` を使う。手元の記事やログイン中のアカウント(`.profile/`)は写さない
   - Chromium が無いときは `npx playwright install chromium`(別の実行ファイルを使うときは `PLAYWRIGHT_CHROMIUM_PATH`)
   - 撮ったら画像を開いて、変えたところが写っているか確かめる

3. 画像を `pr-images` ブランチの、PR のブランチ名のフォルダに置く(決まりは `pr-images` の `README.md`)。`pr-images` は main にマージしない。force push しない

   ```sh
   git fetch origin pr-images
   git worktree add -B pr-images /tmp/loc-pr-images origin/pr-images
   cd /tmp/loc-pr-images
   mkdir -p <PR のブランチ名> && cp /tmp/shots/before.png /tmp/shots/after.png <PR のブランチ名>/
   git add <PR のブランチ名> && git commit -m "PR の画像: <PR のブランチ名>"
   git push origin pr-images   # 断られたら git pull --rebase origin pr-images のあと、もう一度(3 回まで)
   git rev-parse HEAD          # この SHA を本文の URL に使う
   ```

4. PR の本文に `## 見た目の差分` を作り、SHA 付きの URL で貼る(あとで画像を差し替えても、過去の PR の表示が変わらないように)

   ```markdown
   ## 見た目の差分

   | 前 | 後 |
   |---|---|
   | ![前](https://github.com/shibuhachi-works/last-one-click/blob/<SHA>/<PR のブランチ名>/before.png?raw=true) | ![後](https://github.com/shibuhachi-works/last-one-click/blob/<SHA>/<PR のブランチ名>/after.png?raw=true) |
   ```

   撮れないときは、その節に `撮れず: <理由>` と書く(例: note の画面に出すバナーの変更で、模擬ページでも出せない)。

5. 終わったら worktree を消す(`git worktree remove /tmp/loc-before`・`git worktree remove /tmp/loc-pr-images`)
