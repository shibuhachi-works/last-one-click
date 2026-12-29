# Chrome ウェブストアの英語の掲載内容(コピーして貼る用)

ストアのダッシュボードの「ストアの掲載情報」で、言語に「English」を足し、その欄に貼る文面。
日本語の掲載内容は `../listing.md`。カテゴリ・URL・権限の理由・データの使用など、言語ごとでない欄は日本語の掲載内容のまま。

## 基本

| 項目 | 値 |
|---|---|
| 名前 | Last One Click - Markdown to post drafts(英語の `_locales/en/messages.json` の `extName`。ブラウザが日本語以外のときに出る) |
| 概要 | ZIP の `_locales/en/messages.json` の `extDescription` が出る(ダッシュボードでは直せない)。今は「Turn one Markdown file into drafts for social posts and note, a Japanese blog site. It never presses Post. The last click is yours.」 |
| 画像 | `en/screenshot-1〜5.png`(1280x800)。`npm run screenshots:en` で作る。小さなプロモタイル・マーキーは言語ごとに分けられない(全言語で同じ画像が出る)ので、日本語の `promo-small.png`・`marquee.png` のままにする |

## 詳細な説明

日本語の掲載内容と同じく、サービス名を「X, Threads, …」のように並べない(v0.2.1 で、キーワードの詰め込みとして差し戻された)。サービスごとの説明は、「Social post screens」の節で、そこで何をするかを 1 文ずつ書く。
英語のユーザーは note を知らないことが多いので、最初に出るときに「note, a Japanese blogging platform」と短く説明し、SNS の話を先に書く。

```
Write once in Markdown, and Last One Click fills in the post screens for you. It stops before the Post button, so the last click is always yours.

Pick a Markdown (.md) file, open the post screen of the site you use, and press one button. Your caption, title, tags and post settings go into the right fields. Nothing is posted until you check it and press Post yourself.

■ Social post screens
Open the extension on the post screen of a supported site, and it fills in what your .md file says for that site. You choose the video and press Post yourself.
- YouTube Studio: fills the title and description on the upload's Details step, plus tags, "made for kids", age restriction, paid promotion, altered content and Shorts remixing, as far as your .md file says. With the "Title & description" dialog of Subtitles open, it fills titles and descriptions in other languages too.
- Instagram: fills the caption on the Create screen, and sets the AI label, hidden like counts and commenting switches.
- TikTok Studio: fills the caption (replacing the video's file name), and sets comments, reuse, remix, AI-generated content and audience controls.
- On the X and Threads post screens, it fills the post text.
- On Bluesky, it fills the text of a new post.
- niconico (a Japanese video site): fills the video title and description, and picks the genre and series your .md file names.
One .md file can hold the text for every site, so one short video can be ready to post everywhere from a single file.

The extension works only in the tab where you open it. It has no standing permission for these sites and sends nothing to them by itself. It shows the name and icon of the signed-in account, read from that tab's screen, so you can check you are on the right account (nothing is saved or sent).

■ note (a Japanese blogging platform)
For note, it builds a full article draft: title, body with headings and bold, header image, body images (gifs too), table of contents, link cards, hashtags, magazine and the price of a paid article. It stops just before note's "Publish" button.
It can also rewrite a published article from your .md file (it doesn't press "Update").

■ How to use
1. Drop your .md file into the extension window (a folder or ZIP of the article works too). You can also paste Markdown, for example an answer from an AI chat.
2. Check the title, tags and other fields it read from the top of the file. You can edit them.
3. Press "Create draft". The post screen is filled in and the extension stops.
4. Check everything, then press Post yourself.

■ Writing the .md file
Put the text for each site at the top of the file:
---
title: Weekend cooking video
x: "Three make-ahead dishes in 15 minutes. #cooking"
youtube_title: "3 make-ahead dishes in 15 minutes #Shorts"
youtube_tags: [cooking, meal prep]
---
Every key is optional. A full sample (post.en.md) is in templates/short-video on GitHub.

■ It never presses Post
By design, the extension never presses post, publish, share or save buttons. It stops at a draft, so you can always check before anything goes public.

■ Privacy
- It never reads your passwords or cookies. It works only inside the tab you are signed in to.
- It has no server. Your text stays in your Chrome and goes only to the site you fill in (and to GitHub, if you load an article from a GitHub URL).
- No data is collected.

■ Notes
- An unofficial tool, not affiliated with any of the sites it supports.
- If a site changes its screens, a step may stop working. You can send us the report from "Diagnostics" in the extension window.
- The screens of the extension follow your browser's language (English, Japanese or Korean).
- Open source (MIT license): https://github.com/shibuhachi-works/last-one-click
```
