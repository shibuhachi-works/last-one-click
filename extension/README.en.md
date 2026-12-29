# Last One Click (Chrome extension)

English | [日本語](README.md)

**The last one click is yours.**

An extension that fills the post screens of X, Threads, YouTube, Instagram and TikTok with the captions and settings written in one Markdown file. It also builds drafts for [note](https://note.com/), a Japanese blogging site (title, body, header image, hashtags, magazine).
**It never presses the Post or Publish button.** Check the draft and press it yourself at the end.

On the Chrome Web Store and chrome://extensions, it appears as "Last One Click - Markdown to post drafts" in English, and as "Last One Click - note と SNS の投稿の下書き" in Japanese. In narrow places such as the toolbar, it is "Last One Click".

The popup, and the notices at the bottom right of note and the social media post screens, are in English when your browser's display language is not Japanese. This document uses the English names of the buttons. Some names are left in Japanese because the extension shows them in Japanese, or because they are on the service's own screen.

## Install from the store

[Get it on the Chrome Web Store](https://chromewebstore.google.com/detail/last-one-click/jomapffkhcdpnodaffobmpfofnnaihnd) (works in Chromium-based browsers such as Chrome and Edge). Use this normally. What follows is how to build the development version yourself and install it.

**Introduction page**: [shibuhachi.works/en/last-one-click/](https://shibuhachi.works/en/last-one-click/). A detailed article on how to use it (md format, how to ask an AI, loading from GitHub, and so on) is [on note](https://note.com/shibuhachi/n/n9c41926f2a3a) (Japanese).

## About sign-in

This extension **never touches note's cookies or passwords**.
The content script runs inside "the note.com tab you have open", so if that tab is already signed in, it just works.
There is no server either, so sign-in details are never sent anywhere (you can confirm this by the absence of the `cookies` permission in `manifest.json`).

To show the name and icon of the signed-in account, it sends one GET request from inside the note tab to note's endpoint that returns the signed-in user (`account.currentUserUrl` in `selectors/note.json`). If no note tab is open when the popup opens (or the tab doesn't answer), the extension's service worker sends the same request to note.com once. The browser attaches the cookies; the extension doesn't read them. The name, ID and icon URL it reads are only shown on screen: they are neither saved nor sent anywhere other than note.com. It asks only when the popup opens, when filling the draft is done, after the publish settings are entered, and during diagnostics.

## Install (development version)

```bash
cd extension
npm install
npm run build        # → creates dist/
```

1. Open `chrome://extensions` in Chrome
2. Turn on "Developer mode" at the top right
3. "Load unpacked" → choose `extension/dist/`

## How to use it (X, Threads, YouTube, Instagram, TikTok)

### Choosing where to fill

At the very top of the popup, "Fill into" shows note, X, Threads, YouTube, Instagram and TikTok in the same row (plus the additional supported site, if you allowed it). Normally it is picked from the tab you have open (that service on a social media post screen, note otherwise). Press a button to pick again. The list in ② and the button in ③ show only what goes into the chosen destination. Social services can be filled only when you open the popup from the toolbar icon on that service's post screen tab (so it fills only the current tab; no permissions were added).

### Signed-in account on social media

When you open the popup on a post screen tab of a social service (X, Threads, YouTube, Instagram, TikTok), the signed-in account is shown just above the ③ button, like "YouTube: [icon] name" (the same form as note). This is so you can make sure you don't post from the wrong account. It reads the name and icon shown on that tab's screen once, with `activeTab` (`readSnsAccount` in `shared/sns.ts`; it only reads, and doesn't press, save or send). If it can't read them, nothing is shown. Where to read is written per service in `account` in `shared/sns-<service>.ts`. For YouTube, Instagram and TikTok it was taken from saved screen HTML. For X, it reads the @username from the icon of the account button at the bottom left and the `data-testid` (`UserAvatar-Container-<username>`) of the element wrapping the icon. For Instagram, it reads from the icon on the "Create" screen; on other screens (the feed and so on), it reads the username and icon from the signed-in user's information embedded in the page (only inside `data` of `PolarisViewer` in the JSON). For TikTok, the name isn't on screen until a video preview appears, so it reads it from the signed-in user's information embedded in the page (`nickName` in `script#__Creator_Center_Context__`). For Threads, it reads from the icon on the "New thread" screen; on other screens (home and so on), it reads the username and icon from the signed-in user's information embedded in the page (only inside `viewer` in the JSON).

### X

For posting the same short video to several services, the text written in `x:` in the md's front matter can be filled into X's post field (#258).

```yaml
---
title: Notes on the video
x: |
  Caption for X
  #hashtag
---
```

1. Open X's post screen (the field at the top of Home, or the screen opened with "Post"), and press the toolbar icon on that tab. If the screen has no post field (such as Notifications), it moves the same tab to the post screen (`https://x.com/compose/post`) before filling (from v0.2.8; it presses no button, and if there is unsent text it stays and tells you)
2. Drop the md onto the popup, and "Create X draft" appears in ③ (opened on an X tab, "Fill into" at the top becomes X automatically; ② shows the md's `x:` text)
3. Press it: the popup closes and the text goes into the post field. Progress and results are shown in the notice at the bottom right of X's screen (the same form as note). If the field already has text, it stops without erasing it
4. Choose the video on X's screen yourself, check the content, and press "Post" (the extension doesn't press it)

If you write `x_poll:` in the md (2 to 4 choices as `[a, b]`, up to 25 characters each), the same button also adds a poll. It presses "Add poll" once with safeClick and fills the choice fields from the top, pressing "Add a choice" when there aren't enough fields. If you write `x_poll_duration:` (`1d`, `2h30m`, `30m` and so on, between 5 minutes and 7 days), it changes the values of the duration dropdowns (days, hours, minutes) without pressing anything. If the poll is already open, it doesn't press "Add poll", and empties any choices left over beyond the md's. X can't attach a poll to a post with images or a video, so when "Add poll" can't be pressed, it tells you instead of pressing. Threads works the same way: `threads_poll:` in the md presses "Add a poll" and fills the choices (the next field appears as you fill one; the duration is not changed). For both, the selectors were chosen from X's `data-testid` attributes and the buttons' names and fields' placeholders, and haven't been checked on the real screen yet (`shared/sns-x.ts`, `shared/sns-threads.ts`)

Each service's fields (selectors) are written in `shared/sns-<service>.ts` and listed in `shared/sns-services.ts`. The front matter keys are `x`, X's poll `x_poll` and `x_poll_duration`, `threads`, Threads' poll `threads_poll`, `bluesky` (from v0.2.8), `youtube_title`, `youtube`, `instagram`, `tiktok`, and niconico's `niconico_title`, `niconico`, `niconico_genre` and `niconico_series` (from v0.2.8); YouTube's settings `youtube_tags`, `youtube_kids`, `youtube_age_restriction`, `youtube_paid_promotion`, `youtube_ai`, `youtube_remix`, `youtube_language`, `youtube_playlists`, `youtube_thumbnail`; subtitle files `youtube_subtitles_<language code>` and `youtube_subtitles`; the related video `youtube_related`; Instagram's settings `instagram_ai_label`, `instagram_hide_likes`, `instagram_comments_off`, the ratio `instagram_ratio` and the cover `instagram_cover`; and TikTok's settings `tiktok_allow_comments`, `tiktok_allow_reuse`, `tiktok_allow_remix`, `tiktok_ai_label`, `tiktok_age_restriction`, `tiktok_disclose` and `tiktok_your_brand` (`SNS_FRONT_MATTER_KEYS` in `shared/sns.ts`).

No permissions were added for X. It fills only the tab where you pressed the toolbar icon, once, with `activeTab` (it doesn't appear in a popup opened as a window). Below the button, it shows an approximate character count, counting full-width characters as 2, half-width as 1 and URLs as 23 (it doesn't stop even past the 280 limit).

### YouTube

YouTube works the same way. Write `youtube_title:` (title) and `youtube:` (description) in the md, choose a video in YouTube Studio, and press the toolbar icon on the tab with the upload screen's "Details" open: "Create YouTube draft" appears. The title replaces the file name that Studio filled in first; for the description, if the field already has text, it stops without erasing it. It doesn't press "Publish". Filling the title and description was checked on the real screen on 2026-12-02.

On YouTube, tags and the radio buttons in "Details" (made for kids, age restriction, paid promotion, use of AI, Shorts remixing) can be filled in too (`youtube_tags:` and so on in the md). Settings written in the md are filled in with the same "Create YouTube draft". Only the radio buttons for the values chosen in the md are pressed, through safeClick ("Publish", "Next" and "Save" are not pressed). Tags are entered into the field one at a time and confirmed with Enter. Tags, paid promotion and use of AI are inside "Show more". When it was folded, pressing didn't set YouTube's values (checked on the real screen on 2026-12-02), so if it is folded, the extension presses "Show more" once to open it before filling. Fields not on screen are not pressed, and it reports "not found". The settings' selectors were taken from saved screen HTML, and the open-then-fill behaviour hasn't been checked on the real screen yet. Inside the page, `extension/src/sns-settings.ts` runs (called by the service worker after it injects it with activeTab; the order of filling is in `extension/src/lib/sns-run.ts`).

YouTube Studio's upload dialog ("Details" → "Video elements" → "Checks" → "Visibility") can be moved one step at a time with "Next" in the notice at the bottom right. When "Details" is filled, "Next" appears in the notice, and only when a person presses it does the extension press the screen's "Next" once with safeClick. In "Video elements", it searches with "Related video" for the md's `youtube_related:` (the related video's title or URL) and picks a candidate (one with the same title or the same video ID first, otherwise the first candidate), and uploads the subtitle file for "the video's language" with "Subtitles" "Add" → "Upload file" (filling the subtitle screen is the same as pressing it with the subtitle screen open). If the video's language is set, the subtitle screen opens in that language, so it picks that language's subtitles from the md (if the md has none, it doesn't fill and warns with ⚠). If not set, a dialog for choosing the language appears, and it picks the md's first language. Other languages are neither filled nor reported here; after publishing, open that language's subtitle screen under the video's "Subtitles" in Studio and fill them there. The subtitle screen's "Done" is not pressed. Results are shown line by line in the notice's details (✓, ⚠, ✗); anything not found is shown with ✗ saying what wasn't found, and it doesn't stop. In "Checks" and "Visibility" nothing is filled; in "Visibility", "Publish" and "Save" are not pressed and it tells you to press them yourself. The "Visibility" notice is shown folded from the start so it doesn't cover the screen's "Save" (press the small mark at the bottom right to open it). If the md has neither a related video nor subtitles, nothing is filled in "Video elements". The screen structure (selectors) is kept as constants in `shared/sns-youtube-steps.ts`, guessed from YouTube Studio's public structure. It hasn't been checked on the real screen yet. Inside the page, `extension/src/lib/youtube-steps.ts` runs.

On the video's "Languages" screen in YouTube Studio, the md's subtitle files can be filled in per language. Press "Create YouTube draft" on this tab, and it opens one language that has no subtitles yet and fills it. For other languages, it chooses the language with "Add language" (by the language code of the item in the language list), opens the subtitle screen with "Add" under manual subtitles in the language dialog that opened, and uploads with "Upload file" (with timing). For a language already in the list, it presses the row's language to open the dialog and fills only when there is a subtitle "Add" (if not, it assumes subtitles are in, closes the dialog and goes on to the next language). Languages without a subtitle file are not added. The video's own language (the one in the heading "Video language: …") comes last. Whether its subtitles are in can't be read from the screen (they are often added in "Video elements" at upload time), so at first it only asks you to check in the notice; press again and it fills the upload dialog opened with "Upload manually". The subtitle screen's "Publish" and "Save draft", the upload dialog's "Continue" and the language dialog's "Update" are not pressed. After a person presses "Publish", press again to fill the next language (the languages filled on this screen are remembered until the page is reloaded). One press is enough: it continues without pressing again. It waits for you to press "Update" in the language dialog or "Publish" on the subtitle screen (until the dialog or subtitle screen closes, or "Update" turns gray), then fills the next language's title and description or subtitles. It stops when nothing is left, when it asks you to check the video's language, when something couldn't be filled, when it filled the same item again because a dialog was closed without "Update", when you leave the "Languages" screen, after 30 minutes without a press, or when you press "Stop continuing" in the notice (inside the page, `extension/src/lib/youtube-subtitle-list-auto.ts`). If a dialog or the subtitle screen is still open, it presses nothing and tells you. On this screen, the "Details" fields and settings are not filled. Studio's screen language can be Japanese or English. The screen structure was taken from elements read out of the real "Languages" screen. Inside the page, `extension/src/lib/youtube-subtitle-list.ts` runs.

YouTube titles and descriptions in other languages can be filled in too. In the md's `youtube_translations:`, write `title:` and `description:` for each language name (the name shown on Studio's screen). In YouTube Studio, under the video's "Subtitles", press "Add" (or "Edit") under a language's "Title & description" to open the dialog, then press "Create YouTube draft" on that tab: it fills the translated title and description fields with the entry for the language shown at the top right of the dialog (the original-language fields on the left are not touched). A person opens the dialog and presses "Publish" (the extension presses neither). If the md doesn't have that language, nothing is filled and it tells you; if a field already has text, it stops without erasing it. When the dialog is open and the md has a translation, only the translation is filled (not the "Details" fields or settings). The selectors are in `shared/sns-youtube-translations.ts`, taken from saved screen HTML. Not checked on the real screen yet.

### Threads

Press "Create Threads draft" on a tab with the post screen opened by pressing "New thread" ("+" or "What's new?") on Threads for the web, and it fills in the md's `threads:` text. If the post screen is not open, it presses "New thread" in the left column once with safeClick to open it first (from v0.2.8; not while another dialog is open). So it doesn't go into a reply field, it fills only the field inside the opened post screen (dialog). If the field already has text, it stops without erasing it. "Post" is not pressed. The done notice is shown folded from the start so it doesn't cover "Post" at the bottom right of the post screen (press the small mark at the bottom right to open it). The character limit is 500. The field's selector was decided from the other services' structure and hasn't been checked on the real screen yet

### Bluesky (from v0.2.8)

Press "Create Bluesky draft" on a tab with the post screen opened by pressing "New post" on Bluesky for the web (`bsky.app`), and it fills in the md's `bluesky:` text. If the post screen is not open, it moves the same tab to the post screen (`https://bsky.app/intent/compose`) first (if there is unsent text, it stays and tells you). It fills only the field inside the opened post screen (dialog). The reply screen is built the same way, so open "New post", not a reply, before pressing. If the field already has text, it stops without erasing it. Add images yourself, and press "Post" yourself. The character limit is 300; the popup shows an approximate count, with an emoji as 1 and URLs in the short form shown in the post (it doesn't stop even past the limit). The field's selector was decided from Bluesky's public source code and hasn't been checked on the real screen yet (`shared/sns-bluesky.ts`)

### Instagram

On Instagram for the web, choose a video from "Create", go on to the caption screen, and press "Create Instagram draft" on that tab: it fills in the md's `instagram:` text. "Share" is not pressed. Instagram is strict about automated actions, so the extension fills the text only once, when you press. Filling the caption was checked on the real screen on 2026-12-02. If you write `instagram_ai_label:`, `instagram_hide_likes:` and `instagram_comments_off:` (`yes` or `no`) in the md, the same button presses with safeClick only those switches, among AI label, hiding like and view counts, and turning off comments, that differ from the md's values ("Share" is not pressed). Switches are told apart by the text in the same row. Pressing hasn't been checked on the real screen yet. The character limit is 2200

The "Crop" → "Edit" → caption steps are moved through with "Next" in the notice at the bottom right. After choosing a video in "Create", press "Create Instagram draft" on any step's screen, and it tells which step the current screen is by the heading ("Crop", "Edit", or the Japanese 「切り取る」「編集」) and markers, and fills that step's items. In "Crop", it picks the ratio from the md's `instagram_ratio:` (`元の比率` (original), `1:1`, `9:16`, `16:9`) (among the items that appear after pressing "Select crop", it presses the one with the same text with safeClick). In "Edit", it puts the `instagram_cover:` image into the cover file field (it doesn't open the file picker). In the caption step, it fills the caption and switches as before. When done, "Next" appears in the notice; when a person presses it, it presses the screen's "Next" (a button whose text is "Next" or 「次へ」) with safeClick and fills the next step's items. For steps not written in the md, nothing is filled and only "Next" is shown. In the caption step, "Next" isn't shown, and it tells you to check and then press "Share" ("Share" is not pressed). Anything not found is shown with ✗ in the notice's details, and it doesn't stop (if the screen's "Next" isn't found, press it yourself, then press "Continue" in the notice). How steps are told apart, "Next", the ratio and the cover selectors are in `shared/sns-instagram.ts` (`INSTAGRAM_STEPS` and so on). The ratio and cover were checked on the real screen (in Japanese) on 2026-12-09. How steps are told apart and "Next" were guessed from the public screen structure and haven't been checked on the real screen yet

### TikTok

TikTok works the same way (`tiktok:` in the md). Choose a video on TikTok Studio's upload screen ("Upload"), and after the caption field appears, press "Create TikTok draft" on that tab. TikTok fills the field with the video's file name first, so **the field's text is replaced with the md's text** (even text you wrote yourself is replaced). The extension fills the text only once, when you press the button, and doesn't press "Post". Filling the caption was checked on the real screen on 2026-12-02. Settings can be filled in too. If you write `tiktok_allow_comments:`, `tiktok_allow_reuse:`, `tiktok_allow_remix:`, `tiktok_ai_label:`, `tiktok_age_restriction:`, `tiktok_disclose:` and `tiktok_your_brand:` (`yes` or `no`) in the md, the same button presses with safeClick only those that differ from the md's values, among the allow checkboxes inside "Show more" and the AI-generated content and audience restriction switches ("Post" and "Save draft" are not pressed). If "Show more" is folded, it presses it once first to open it. Pressing hasn't been checked on the real screen yet. For disclosing post content, it sets on/off and the "Your brand" checkbox that appears when it is on (it sets disclosure first and waits a little for the checkbox to appear; "Branded content" is not set). Visibility and post timing are not filled.

### niconico (from v0.2.8)

Choose a video in "動画投稿" (post a video) in niconico garage, and after the "動画情報を入力" (video details) screen appears, press "Create niconico draft" on that tab. It puts the md's `niconico_title:` into the title and `niconico:` into the description. niconico fills the title with the video's file name first, so **the title is replaced with the md's text** (even text you wrote yourself is replaced). If the description already has text, it stops without erasing it. For the genre (`niconico_genre:`) and the series (`niconico_series:`), it opens the list on the screen and picks the item with the same name (if there is none, it picks nothing and tells you; it never creates a series). It presses no other buttons (press "下書き保存" (save draft) and "投稿内容を確認" (review the post) yourself). Tags, thumbnail and visibility can't be filled in yet. The selectors come from a screen saved on 2026-12-26; filling has not been checked on the real screen yet.

## How to use it (note)

1. Sign in to note.com as usual
2. Click the extension icon in the toolbar. The popup is laid out in the order of the steps
3. **① Add a file**: Choose the Markdown file (`.md`) generated by AI and the header image with "Choose md file" and "Choose images" (an article folder or a ZIP works too). You can also drag and drop onto the "Drop an md file and images (folders and ZIPs work too)" box in the popup (see "Handing over by drag and drop" below)
4. **② Check the contents**: The title, hashtags, magazine and price read from the front matter are shown in a short list. To change them, open "Edit" (the field values are what gets sent). The full md can be viewed with "View the loaded md". Below the list, one line of checks on the article is shown. If there are no problems, it shows "✓ Check: 2,345 characters, about 5 min, 6 headings, 3 images"; if there are things to watch, it shows "⚠ Check: to watch: 2 (…)", and opening it shows the details (no headings, a small heading before a large heading, more than 20 body images, images written in the md but not received, tables, italics, HTML, footnotes, checkboxes). You can still press the create button with ⚠. It only reads the md and sends it nowhere (for an article loaded from GitHub, missing images are not checked)
5. **③ Create the draft**: Check with "note.com: [icon] name" just above the button that this is the account you want to post from (shown even when no note tab is open), then press "Create note draft"
6. The note editor opens in a new tab, stops after the title, body and header image are filled in, and a green banner appears at the bottom right. The banner also shows "note account used: [icon] name"
7. Check the body (you can save the draft and preview here too). If it looks good, press "Enter publish settings" on the banner: the extension presses note's "公開に進む" (go to publish), fills in the hashtags and magazine, and stops
8. Check the content and **press 「投稿する」 (Publish) yourself**

"Add a 'Drafted with Last One Click' line (in Japanese) and #LastOneClick at the end of the article" is just below "Create note draft" and its switch is on by default. If you don't want it, turn the switch off (the setting is kept for next time). All the popup's on/off settings are switches.
Below that, "Article settings" (folded; what is currently on is shown next to the heading) has these two:

- "Skip the body check and go on to the publish settings": When on, it goes all the way to the publish settings without stopping at 6–7 (kept for next time)
- "Add a table of contents at the top" (on by default): Before pasting the body, it presses "+" → 「目次」 (table of contents) in note's editor and puts note's table of contents at the top of the body (turn the switch off to skip; kept for next time). note builds the table of contents from the body's headings (`##`, `###`). Articles without headings don't get one, and the banner tells you. If it can't add the table of contents, it goes on without stopping and tells you on the banner. In that case, press "+" → 「目次」 on the first line of the body on note's screen.

(The next two have no switch and always happen.) A line with only a URL is always turned into a note embed (card) by pressing Enter at the end of that line after the body is pasted. Links within sentences stay as they are. Up to 20 per article; URLs beyond that and URLs that couldn't be embedded stay as lines, and the banner tells you. In that case, press Enter at the end of that URL's line on note's screen.
Images written by file name, such as `![description](image1.png)` in the md, are always put at that position in the body. When loaded from GitHub, they are taken from the article's folder; for a local md, they are looked up by file name among the images dropped with the md (images not written in the md become the header image). Up to 20 per article, and about 6MB including the body images and the header image. For images it couldn't put in, it leaves a marker in the body (text like ［画像1・ab12: image1.png］) and tells you on the banner, so put them in at that position on note's screen. If you write a `"…"` (title) as in `![description](image1.png "caption")`, it is also put in as the caption below the image (the `description` part is not). Images written as URLs (https://…) work as before.

If you close the publish settings with "Cancel", the hashtags and magazine you entered (and for a paid article, paid, the price and the paid area line) are removed on note's side. When you save the draft and reopen it, paid, the price and the paid area line are not kept either (that's how note works). After changing the body, press "Enter again" on the banner to fill it in again (if you reloaded the page, run it again from the popup).

### Markdown format

A sample you can rewrite and use is in [templates/note/](../templates/note/) (Japanese). A sample short video post is in [templates/short-video/](../templates/short-video/) (there is also an English `post.en.md`).

```markdown
---
title: Article title
hashtags: [AI, indiedev]
magazine: Magazine name      # optional
---

## The body starts here
```

- If there is no `title`, the first `# heading` in the body is used
- `hashtags` can be `[a, b]`, `a, b`, `#a #b` or a YAML list
- Writing `price: 300` makes the article paid. When entering the publish settings, it chooses "Paid" and enters the price (yen). Only integers of 1 or more; other values are an error. If the body doesn't have the marker below, it doesn't press "paid area settings" (which appears when "Paid" is chosen), so where the paid part starts is decided on note's screen. If not written, the article type is not touched (it stays free)
- With `price`, writing a line with only `<!-- ここから有料 -->` (Japanese for "paid from here") in the body makes it stop once on the publish settings screen. Check the hashtags, magazine and price and press "Draw the paid line" on the banner: it presses "paid area settings", presses "move the line here" right below the paragraph just before that line, and stops ("投稿する" is not pressed). It finds the place by the text of the paragraph just before, not by the button's position. If there is no paragraph with the same text, or two or more, it doesn't press and tells you to draw the line by hand. Only one marker is allowed, it can't be at the very start of the body, and without `price` it is an error. The marker line doesn't go into the body (a marker inside a code block stays as text)
- Writing the ID of the note account to create the article with (the `<ID>` part of `note.com/<ID>`), as in `note_account: example`, shows "Article setting: example" in the popup and compares it with the signed-in account on the edit screen before filling starts. If different, it fills neither the title nor the body and stops, telling you on the banner that the signed-in account isn't the one set in the article (the popup also warns if it could read the signed-in account and it differs; the button can still be pressed). Case and a leading `@` are ignored. If the signed-in account can't be read, it goes on without stopping and the banner says it couldn't confirm the account. If not written, nothing is compared (as before). It only compares; nothing is saved or sent
- Writing the URL of the article to rewrite, as in `note_url: https://note.com/<account ID>/n/<article ID>`, disables "Rewrite this article" if the open edit screen isn't that article (see "Rewriting the open article" below). Not used when creating a new draft
- When you load an md file, the content to put into note (title, hashtags, magazine, price) is shown with the values read from the md file. To change them, open "Edit" (the field values are what gets sent). If the md file has no title, the field gets a red border, so enter one
- For the list of Markdown you can use in the body, see "Markdown you can use in the body" in the repository's [README.en.md](../README.en.md). note doesn't support tables, so the extension turns each table row into one bullet (the first column in bold, the remaining columns as "header: value" joined with ` / `. The number rewritten is shown in ② and on the banner as "Turned tables into lists (n)". If you uncheck "Turn tables into bullet lists" in "Article settings", tables are not rewritten and don't go in)

### Handing over by drag and drop

The md file and header image can also be handed over by dropping them onto the popup (both at once is fine). You can also drop an article folder, or a ZIP of the md and images, as is (if there are two or more md files, `article.md` or `index.md` is read as the article, and if neither exists, a box to choose the md appears; the md and images in a ZIP are limited to 60MB and 1000 files in total). For a folder or ZIP, images written in the body become body images, and the image matching the front matter's `thumbnail` becomes the header image. Drop onto the "Drop an md file and images (folders and ZIPs work too)" box in the popup. You can also press "Open in window" at the top right to make it a separate window and then drop (what you have entered so far comes along).

### Header image

Relative paths in the front matter such as `thumbnail: ./xxx.png` are used when loading from GitHub and when dropping an article folder or ZIP. When you hand over only the md, the browser can't follow the path, so drop the header image onto the drop area or choose it with "Choose images".

Make the header image **1280×670px (note's recommended size)** and the whole image is used as is. Other ratios don't break, because it saves in the initial state of note's crop screen (no zoom), but if you want to change the crop, fix the header image on note's edit screen. After uploading, it presses "Save" once the image is shown on the crop screen, and waits until the image is shown in the article (if it can't confirm, it stops there; check on the screen, then go on with "Enter publish settings" on the banner).

### Rewriting the open article

If you open the popup with the edit screen of an existing article (published or draft) (`editor.note.com/notes/<article ID>/edit`) open, it shows "Article open now: "(title)"" and the button becomes "Rewrite this article". To create a new draft instead, press "Create as a new draft" below it.

- What it rewrites: title, body (erases the current body, then fills), table of contents, body images, embeds, header image. It opens no new tab; it fills the current tab and stops
- What it doesn't rewrite: hashtags, magazine, price, paid line. These are entered on the publish settings screen, and moving to the publish settings screen may save the article, so the extension doesn't press "公開に進む" (go to publish). Whatever is written in the md is listed on the banner, so if you want to change it, enter it yourself on the publish settings screen
- "Skip the body check and go on to the publish settings" can't be used when rewriting (for the same reason)
- The extension doesn't press "公開に進む" (go to publish), "更新する" (update) or "下書き保存" (save draft). note doesn't save automatically, so to undo, close without saving and the article stays unchanged. The extension doesn't save the previous body
- The header image is replaced when the button is found. In an article that already has a header image, there is only a "削除" (delete) button next to the image, so it doesn't press "削除" and instead replaces it by sending the same event as dropping a new image onto the image frame. If not accepted, the original image stays and the banner tells you, so replace it on the screen
- When rewriting starts, the toolbar popup closes and focus returns to the article tab. note shows "+" (which opens the menu) only while the body field has focus, so with focus left in the popup, the table of contents couldn't be added
- If you write `note_url` in the md, it doesn't rewrite when a different article is open
- Reopening the popup with "Open in window" still rewrites the same article

### Loading from GitHub (for advanced users; normally hidden)

Open "Extension settings" and turn on the "Show advanced settings" switch, and "Load from GitHub", the selectors URL and the GitHub token settings appear, and the loaded content's field becomes editable (pasteable) (turning the switch off hides them; the state is remembered).
While the switch is on, the screen assumes you load from GitHub. The ① heading becomes "① Load an article", and the "Load from GitHub" field appears at the very top. Dropping files and "Paste md" are folded and appear when you press "Add from a file or by pasting" (even when folded, dropping onto the popup is accepted). When the popup opens, the cursor is in the URL field. In the URL, token and selectors URL fields, Enter presses "Load" or "Save". In the article choice, Enter presses "Load this article". In the "Paste md" field, Enter makes a new line and Ctrl+Enter (⌘+Enter on Mac) presses "Load".
Paste the URL of an article directory (`.../tree/main/posts/xxx`) into "Load from GitHub" and it fetches the md file and shows it in ②. It reads `article.md` in the folder, or `post.md` if there isn't one. If neither exists, it reads another `.md` in the folder (excluding descriptions such as `README.md`). If there are two or more `.md` files, it reads "folder name.md", and if that doesn't exist either, it asks you to enter the URL of the md file to read (the folder is listed with GitHub's API). For an md file's URL (`.../blob/main/...`), it reads that file whatever its name.
You can also paste a PR URL (`https://github.com/<owner>/<repo>/pull/123`). It reads the `article.md` or `post.md` added or changed in that PR, with the content of the PR's latest commit. For a PR with neither, it reads another changed `.md` (excluding descriptions such as `README.md`). For a PR with two or more articles, a field for choosing the article to read appears. Images and the header image given as relative paths are taken from the same folder as that md. If you add or replace images in the PR, press "Load" again to fetch them again from the latest commit. The extension's permissions don't increase (GitHub's API is open to reads from anywhere).
You can also paste a release URL (`https://github.com/<owner>/<repo>/releases/tag/<tag>`). It reads the md, images (png, jpg, gif, webp) and subtitles (srt, vtt, sbv) uploaded to that release and sorts them as when you drop a folder or ZIP (md, header image, body images, subtitles). Other files such as videos and ZIPs are not read; their names are shown in the popup (up to 20MB each and 30 files in total). Release files are handed over by GitHub's API through a redirect to another host (`release-assets.githubusercontent.com`), so the first time you press "Load" with a release URL, the extension asks for access to `api.github.com` and `release-assets.githubusercontent.com` (`optional_host_permissions`; not asked at install time). The popup closes when the permission prompt appears; when you open it again, the release URL is still there and, if you allowed access, it loads right away. The URL you loaded stays in the box until you close the browser (from v0.2.8). If the release has two or more md files, the one you chose is loaded without asking the next time you load the same URL; to choose another one, press "Load" again after it has loaded. For a private repository, add a GitHub token with `Contents: Read`.
The front matter's `thumbnail: ./thumbnail.png` is also fetched automatically from the same directory. For a private repository, enter a GitHub token (`Contents: Read` is enough; `Pull requests: Read` as well when reading from a PR URL).
Up to 10 GitHub tokens can be registered with names. When loading, choose which to use with "Token to use" below the URL. The choice is remembered per account or organization in the URL (`github.com/<account or organization>/…`), and the next time you paste a URL of that account or organization, it is selected from the start. Only the chosen token is sent; it never sends other tokens to try whether they fit. For an account or organization you have never chosen for, it selects the token if there is only one, or "None" (send nothing) if there are two or more. Text not in the form of a GitHub token (`github_pat_…`, `ghp_…` and so on) can't be registered.

## Using it on the additional supported site

Besides note, it can fill a draft into the article edit screen of an additional supported site. This adds no permission warning at install time. Press the toolbar icon on a page of that site (it doesn't have to be the editor; the article list is fine), and the popup offers "Turn on". Press it and allow (for this host only; `optional_host_permissions`), and when you open the popup on a tab with that site's article edit screen (new or a draft), the "Create note draft" button becomes 「今開いているページに下書きを入れる」 (fill the draft into the page you have open). Pressing it opens no new tab: it fills the current tab with the title, body, article settings (visibility, category, summary, estimated reading time, tags), header image and body images (png and jpg only), then stops. Check the content, then press that page's "save draft" or "go to confirmation" yourself (the extension presses neither). Ways of writing that the site's editor can't take (table of contents, embeds, and so on) are shown in the popup and in the page's notice. The selectors are in `selectors/extra-site.json` (it works with the code's defaults even without that file). You can remove the permission at any time with the switch in the popup's "Article settings". A sample md is in [templates/library](../templates/library/README.md) (Japanese).

It can also fill the md's `extra_post:` text (up to 2000 characters) into the same site's short post screen (from v0.2.8). The site's domain appears in "Fill into" only when you press the toolbar icon on its post list screen (no "enable" permission needed; it fills only the current tab with `activeTab`). If the post screen is not open, it presses the button that opens it once with safeClick. If the field already has text, it stops without erasing it. It doesn't fill reply fields, and doesn't press the post button.

## If it stops working because note's screen changed

The selectors aren't built into the extension: at startup it reads `selectors/note.json` on GitHub (cached for 1 hour; on failure, the bundled copy).

```
note's DOM changes
  → fix selectors/note.json in the repository and push
  → every user's extension uses the new selectors at its next startup (no store resubmission)
```

By default it reads `selectors/note.json` on `main` of this repository. If you fork it, change `DEFAULT_SELECTORS_URL` in `src/lib/selectors.ts`, or set the URL in the popup's "Extension settings".
While the repository is private, enter a GitHub token (`Contents: Read`) in "Extension settings" (with advanced settings shown) to fetch it (it uses the token chosen for that URL's account or organization; if there is only one token, that one). If none is entered, it falls back to the bundled copy.

Changes that swapping selectors can't cover (more steps, a different input method, and so on) need fixes to `src/content.ts` (the steps themselves are in `src/lib/content/`), a rebuild and redistribution.
Investigating what broke is easier with the Playwright version (`../tools/draft.ts`), which reads the same `selectors/note.json`.

## File layout

```
manifest.json          # MV3. Permissions are storage, clipboardWrite, activeTab, scripting, and note.com / raw.githubusercontent.com. The additional supported site, and api.github.com / release-assets.githubusercontent.com for reading GitHub releases, are in optional_host_permissions (only when allowed)
build.mjs              # bundles with esbuild → dist/
package.mjs            # zips dist/ (the file to upload to the store)
icons/                 # icon.svg (the source for all sizes) and PNGs (generated by render.mjs)
store/                 # the store listing text (listing.md), screenshots and generator scripts
src/
  popup.html/css/ts    # the input UI. Builds the article, puts it in chrome.storage and opens note (on an open article's edit screen, rewrites that tab)
  content.ts           # runs on note.com tabs. Fills the pending article into the editor and stops (the order of steps, and where messages from the popup arrive)
  background.ts        # service worker. Tells the content script its own tab ID (so it runs only on the tab the popup was opened on). Keeps the additional supported site's registration in line with the permission
  extra-site.ts        # content script for the additional supported site's pages (registered only when allowed. Returns the diagnostics report, and fills the article received from the popup into this tab)
  lib/
    article.ts         # md → ArticlePayload (GitHub fetching, base64 of the thumbnail. Front matter and so on are in ../shared/article.ts)
    selectors.ts       # loads selectors/note.json (remote → cache → bundled)
    extra-site.ts      # connects the additional supported site's permission, registration and checks to the chrome APIs (the logic is in ../shared/extra-site.ts)
    diagnose-extra-site.ts # diagnostics for the additional supported site's editor (read-only; doesn't output content, names or IDs)
    diagnose-sns.ts    # diagnostics for the social media post screens (read-only; doesn't output post text, names or IDs. Put into the current tab from src/sns-diagnose.ts)
    extra-site-fill.ts # fills an article as a draft into the additional supported site's edit screen (doesn't press "go to confirmation" or "save draft")
    types.ts           # types and storage keys
    content/           # content.ts split up by role
      dom.ts           #   small tools to find, wait for and fill the DOM
      banner.ts        #   the banner at the bottom right, and the record of step results (step, StopError)
      editor-steps.ts  #   steps inside the edit screen (title, table of contents, body, embeds, body images, erasing the body)
      eyecatch.ts      #   the header image step
      publish-settings.ts #  steps on the publish settings screen (hashtags, magazine, paid, price, paid line; "投稿する" is not pressed)
    popup/             # popup.ts split up by role (popup.ts keeps only the wiring to buttons and what happens on open)
      state.ts         #   state kept only while open (the loaded source, body images, destination and so on)
      elements.ts      #   screen elements and fixed values
      dom.ts           #   get elements by ID, show messages, the account line
      destination.ts   #   the destination (new tab, rewriting the open article, the additional supported site), and the button's text and enabled state
      account.ts       #   showing the signed-in account and the article setting (note_account)
      fields.ts        #   the fields of "② Check the contents", and showing the received files
      sns.ts           #   on a tab of a short video service, fills the md's text into the post screen's fields (#258. The filling functions are in shared/sns.ts, the list of services in shared/sns-services.ts)
      check.ts         #   shows the article checks (#225) below the list in ② (the checks themselves are in shared/article-check.ts)
      sources.ts       #   receives the article (GitHub, md file, drop, folder or ZIP)
      submit.ts        #   what the create-draft button does (build and send)
      settings.ts      #   article settings, showing advanced settings, showing the diagnostics copy
      zip.ts           #   reads a dropped ZIP
      extra-site-message.ts # the article handed to the additional supported site, and the notice about ways of writing it can't take
../shared/                  # pure logic shared with the Playwright version (front matter, URLs, safety guards and so on)
../selectors/note.json      # note's selectors (shared with the Playwright version)
```

## When it stops working

The values in `selectors/note.json` were confirmed ✓ for every step on the real screen on 2026-10-29. If note's screen changes and a step turns ✗:

1. Run the extension and check which step turned ✗ on the banner at the bottom right
2. **With that note tab still open**, press "Extension settings" → "Diagnostics (when it doesn't work)" → "Get DOM info" in the popup
3. Paste the copied report (a list of input fields, buttons and so on, and how many matches the current selectors/note.json got) and hand it to whoever will fix it
4. Fix the relevant key in `selectors/note.json` → `npm run build` → reload in `chrome://extensions` (or push to GitHub and restart the extension)

Elements of the publish settings screen can be captured by pressing "Get DOM info" again with the publish settings open.
It also works on the post screens of X, Threads, YouTube, Instagram and TikTok. On the post screen tab, open the extension from its toolbar icon and press the button: it shows with ✓ or ✗ whether each element the extension uses is found. It doesn't output your post text, account name or video IDs.
The report contains no sign-in details or article body (URL query strings are removed too).

## Publishing to the store

The steps are in [../docs/store-submission.md](../docs/store-submission.md) (Japanese); the listing text and review answers are in [store/listing.md](store/listing.md).

```bash
npm run package       # → release/last-one-click-<version>.zip (the file to upload to the store)
npm run icons         # icons/icon.svg → icon16/32/48/128.png
npm run screenshots   # store/screenshot-1–5.png (1280x800), promo-small.png (440x280), marquee.png (1400x560)
```

`icons` and `screenshots` render with the Playwright (Chromium) at the repository root, so run `npm ci && npx playwright install chromium` at the root first (it isn't in the extension's dependencies).

- State "doesn't handle sign-in details", "never presses the Publish button" and "unofficial tool" in the description (they are in listing.md)
- Don't increase `host_permissions` beyond the domains above (the more there are, the stricter the review)
- The privacy policy is [../docs/PRIVACY.md](../docs/PRIVACY.md) (the store needs a public URL)
