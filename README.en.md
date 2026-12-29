# Last One Click

English | [日本語](README.md) | [한국어](README.ko.md)

**The last one click is yours.** — The extension builds the draft. The last click is made by your hand.

**A tool that puts posts and articles you wrote with AI into the post screens of X, Threads, YouTube, Instagram, TikTok and note.** It fills in the formatting, images and tags, then stops.
**It never presses the Post or Publish button.** Checking the content and making the last click is always done by a person.

![Dropping an article folder fills a note draft with the title, body, images and hashtags, and stops just before the Publish button](docs/images/demo.gif)

- **Install**: [Get it on the Chrome Web Store](https://chromewebstore.google.com/detail/last-one-click/jomapffkhcdpnodaffobmpfofnnaihnd). Works in Chromium-based browsers such as Chrome and Edge. To install by hand from a ZIP, see [extension/README.en.md](extension/README.en.md)
- **Introduction page**: [shibuhachi.works/en/last-one-click/](https://shibuhachi.works/en/last-one-click/)
- **Video and article (Japanese)**: [How-to video on YouTube](https://www.youtube.com/watch?v=gB_9mtI3LsU) (74 seconds, with audio) and [an article on note](https://note.com/shibuhachi/n/n9c41926f2a3a)

The popup, and the notices shown at the bottom right of note and the social media post screens, are in English when your browser's display language is not Japanese. When it is Korean, they are in Korean.

## How it works

```mermaid
flowchart LR
  md["md file<br/>text and settings for each social service<br/>a note article"]
  popup["Popup<br/>the destination is picked<br/>from the tab you have open"]
  md -- drop --> popup
  popup -- create the draft --> sns["X, Threads, YouTube<br/>Instagram, TikTok<br/>caption, post settings"]
  popup -- create the draft --> note["note<br/>title, body<br/>header image, tags"]
  sns -. a person presses .-> pub["Post / Publish"]
  note -. a person presses .-> pub
```

Drop one md file onto the extension's popup, and it fills the post screen you have open with a draft, then stops. A person presses the Post or Publish button.

## How to use it (X, Threads, YouTube, Instagram, TikTok)

You can fill each social service's post screen with the captions and settings written in the md. In the md, write `x:`, `threads:`, `youtube_title:`, `youtube:`, `instagram:`, `tiktok:` and so on.

1. **Open the post screen of the service you want to post to, and choose the video yourself** (the extension can't choose videos)
2. **Press the extension icon in the browser toolbar**: "Fill into" at the very top of the popup is picked from the tab you have open (press it to pick again).
3. **Press "Create (service name) draft"**: Check the signed-in account before pressing it. The popup closes, and it stops after the md's text is filled into the fields of the post screen. What was and wasn't filled in is shown in the notice at the bottom right of the post screen.
4. **Press the post button yourself** ("Post", "Share", "Publish" and so on)

To fill in the next service, press the icon again on that service's post screen. The md, thumbnail and subtitles you loaded before are still there. They are cleared after 3 hours or when you close the browser. If you loaded from GitHub, the URL stays in the box after the 3 hours too, so you only press "Load" (from v0.2.8; it is cleared when you close the browser). To switch to another video, drop its md or press "Clear".

It fills a social service only when you press the icon and open the popup on that service's post screen tab. The sites the extension can read and write (its permissions) were not increased for social media.
Each service's fields and what was checked on real screens are in [extension/README.en.md](extension/README.en.md); how to write the md is in [templates/short-video/README.md](templates/short-video/README.md) (Japanese).

## How to use it (note)

[note](https://note.com/) is a Japanese blogging site.

1. **Sign in to note.com**
2. **Press the extension icon in the toolbar and go through the popup's steps**
   - **① Add a file**: Choose an md file and images. An article folder or a ZIP works too.
     - You can also drag and drop the files onto the "Drop an md file and images (folders and ZIPs work too)" box in the popup.
     - When you don't have an md file (such as an answer in an AI chat), paste the text into "Paste md" and press "Load". Add body images with "Choose images". The extension does not save or send the pasted text anywhere (it is kept in the browser only while it is handed to the note tab, and removed once handed over).
   - **② Check the contents**: The title, hashtags, magazine and price read from the md are shown. Press "Edit" to change them.
     - Below them, one line of checks on the article (character count, estimated reading time, number of headings and images, ways of writing that note can't take, and so on) is shown. Warnings are only shown as notices; you can still create the draft.
   - **③ Create the draft**: Check the signed-in note account, then press "Create note draft".
3. **Check what was filled in**: The note editor opens in a new tab and stops after the title, body, header image and body images are filled in. Press "Enter publish settings" on the banner at the bottom right, and it stops after the hashtags and magazine (and the price for a paid article) are filled in.
4. **Press 「投稿する」 (Publish) yourself**

The popup's detailed settings (table of contents, skipping the body check, loading from GitHub, and so on) are in [extension/README.en.md](extension/README.en.md).

## Built for safety

- **By design, it never presses the Post or Publish button.** Fully automated posting risks breaking a service's terms of service or getting the account suspended (note, for example, has no official posting API).
- **It does not touch cookies or passwords.**
- **It shows the signed-in account.** When you open the popup on a social media post screen tab, it shows the icon and name of that service's account you are signed in to, so you don't post from the wrong account. For note, the popup and the banner show the note account in the same way. It is neither saved nor sent.

## Writing an article (md)

Make a folder for each article and put the md file (`post.md`, `article.md` and so on) and its images in it, and you can drop the whole folder (a ZIP works too).

- **Sample short video post**: [templates/short-video/](templates/short-video/). There is an English version, [`post.en.md`](templates/short-video/post.en.md)
- **Sample note article**: [templates/note/](templates/note/) (Japanese). It uses everything the extension can do, so you can load it as is and try it

### Front matter (social media posts. Chrome extension)

```markdown
---
title: Notes on the clip        # for your own reference
x: "Caption for X #hashtag"
threads: Text for Threads
youtube_title: Video title
youtube: Video description
instagram: Caption for Instagram
tiktok: Caption for TikTok
---
```

None of these keys go into note. Keys you don't write are not filled in, and their buttons and switches are not pressed.
The filling flow, detailed rules for values, and character limits are in [templates/short-video/README.md](templates/short-video/README.md) (Japanese).

#### Common keys and how to write values

| Key | Description |
|---|---|
| `title` | A title for your own reference. Not filled into any social service |
| Setting values | Write on/off settings as `yes` or `no` (`はい`, `いいえ`, `true` and `false` are read too) |
| Values with `#` | Wrap them in `"…"` (without quotes, everything after " #" is dropped) |

#### X

| Key | Description |
|---|---|
| `x` | The caption for X. Filled into the post field. If the screen has no post field, it opens the post screen in the same tab first (from v0.2.8) |
| `x_poll`, `x_poll_duration` | X poll. 2 to 4 choices as `[a, b]` (up to 25 characters each). It presses "Add poll" and fills the choices. The duration is like `1d`, `2h30m` or `30m`, between 5 minutes and 7 days (if omitted, X's default of 1 day). A post with images or a video can't take a poll (put it in a reply or another post) |

#### Threads

| Key | Description |
|---|---|
| `threads` | The text of the Threads post (up to 500 characters). If the field already has text, it stops without erasing it. If the post screen is not open, it presses "New thread" to open it first (from v0.2.8) |
| `threads_poll` | Threads poll. 2 to 4 choices as `[a, b]` (up to 25 characters each). It presses "Add a poll" and fills the choices |

#### Bluesky (from v0.2.8)

| Key | Description |
|---|---|
| `bluesky` | The text of the Bluesky post (up to 300 characters). If the field already has text, it stops without erasing it. If the post screen is not open, it opens it in the same tab first. Add images yourself on Bluesky's screen |

#### YouTube

| Key | Description |
|---|---|
| `youtube_title`, `youtube` | The title and description in YouTube Studio's "Details". The title replaces the file name that Studio filled in first. If the description field already has text, it stops without erasing it |
| `youtube_tags` | Tags. `[a, b]` or comma-separated. Tags already there are not added twice |
| `youtube_kids`, `youtube_age_restriction`, `youtube_paid_promotion`, `youtube_ai` | Made for kids, age restriction, paid promotion, and use of AI. Only the radio button matching `yes` or `no` is pressed |
| `youtube_remix` | Shorts remixing. `video_and_audio` or `audio_only` |
| `youtube_playlists` | Playlists, by the names shown in YouTube Studio. Names that don't exist are not created; you are told instead |
| `youtube_language` | Video language. A language code (`en`, `ja`, `pt-BR`, ...) or the name shown in YouTube Studio. Chosen in "Video language" under "Show more" in "Details" ("Caption certification" is not chosen) |
| `youtube_thumbnail` | The thumbnail image (JPG or PNG). Path relative to the md |
| `youtube_subtitles_<language code>` | Subtitle files (`.srt`, `.vtt`, `.sbv`). Path relative to the md. Files in the same folder as the md with a language code in the name (such as `clip.ar.srt`) are used even if not written. When pressed on the video's "Languages" screen in Studio, other languages are added one by one from "Add language", and the video's own language is checked last and uploaded with "Upload file" |
| `youtube_related` | The title or URL of the related video. After "Details", press "Next" in the notice at the bottom right to go on to "Video elements" and fill it in (subtitles for the video's language are also filled in here; other languages on Studio's "Subtitles" screen) |
| `youtube_translations`, `youtube_title_<code>`, `youtube_<code>` | Titles and descriptions in other languages. Filled in on the "Title & description" dialog of a language under "Subtitles" |

#### Instagram

| Key | Description |
|---|---|
| `instagram` | The Instagram caption |
| `instagram_ratio`, `instagram_cover` | The aspect ratio in "Crop" and the cover image in "Edit". Filled in while you move through the screens with "Next" in the notice at the bottom right |
| `instagram_ai_label`, `instagram_hide_likes`, `instagram_comments_off` | AI label, hiding like and view counts, and turning off comments. Only switches that differ from the current state are pressed |

#### TikTok

| Key | Description |
|---|---|
| `tiktok` | The caption in TikTok Studio. The video file name that TikTok fills in first is replaced |
| `tiktok_allow_comments`, `tiktok_allow_reuse`, `tiktok_allow_remix`, `tiktok_ai_label`, `tiktok_age_restriction`, `tiktok_disclose`, `tiktok_your_brand` | Settings under "Show more". Only the ones that differ from the current state are pressed. Write `tiktok_your_brand` together with `tiktok_disclose: yes` |

#### niconico (from v0.2.8)

| Key | Description |
|---|---|
| `niconico_title` | The video title (up to 100 characters). The video file name that is filled in first is replaced |
| `niconico` | The video description (up to 1200 characters). If the field already has text, it stops without erasing it |
| `niconico_genre` | The genre. One of `entertainment`, `radio`, `music_sound`, `dance`, `animal`, `nature`, `cooking`, `traveling_outdoor`, `vehicle`, `sports`, `society_politics_news`, `technology_craft`, `commentary_lecture`, `anime`, `game`, `other` or `r18`, or the Japanese name shown on the screen |
| `niconico_series` | The series. Write the name of a series you already made on niconico (it doesn't create one) |

Set the tags, thumbnail and visibility yourself on niconico's screen.

### Front matter (note)

```markdown
---
title: Article title
hashtags: [AI, indiedev]
magazine: Magazine name      # optional
thumbnail: ./thumbnail.png   # optional (1280x670 recommended)
---

## The body starts here
```


| Key | Required | Description |
|---|---|---|
| `title` | △ | If missing, the first `# heading` in the body is used |
| `hashtags` | - | A list, or comma-separated. `#` is optional |
| `magazine` | - | Must match the magazine name on note exactly |
| `price` | - | The price of a paid article (yen). An integer of 1 or more (such as `300`). Chooses "Paid" in the publish settings and enters the price. Where the paid area starts is decided on note's screen. If the body has a line with only `<!-- ここから有料 -->` (Japanese for "paid from here"), it stops once on the publish settings screen, and "Draw the paid line" on the banner draws the line right below the paragraph just before that line. If you don't write it, the article stays free |
| `thumbnail` | - | Path relative to the md file |
| `target` | - | The destination. If omitted or `note`, it goes to note. Any other value (such as `blog`; the value is up to you) stops without creating a note draft, so an article meant for somewhere else doesn't go into note by mistake |
| `note_account` | - | (Chrome extension) The ID of the note account to create the article with (the `<ID>` part of `note.com/<ID>`). Compared with the signed-in account before filling starts; if different, it stops without filling anything. Case and a leading `@` are ignored. If the signed-in account can't be read, it goes on and tells you on the banner |
| `note_url` | - | (Chrome extension) When rewriting the article whose edit screen is open, that article's URL (`https://note.com/<account ID>/n/<article ID>`, or the edit screen's URL). If it differs from the open article, nothing is rewritten. Not used when creating a new draft |

### Markdown you can use in the body

Markdown (GFM) is converted into a form the note editor accepts and pasted. Items checked on the real screen are marked "checked".

| Syntax | How to write | On note |
|---|---|---|
| Headings (checked) | `## ` / `### ` | Large heading / small heading. The first `# ` in the body is used as the title (when the front matter has no `title`) |
| Paragraphs and line breaks (checked) | Blank line / line break at the end of a line | A blank line makes a paragraph. A line break at the end of a line stays a line break |
| Bold (checked) | `**bold**` | Bold. Forms that include Japanese brackets or punctuation (`**「…」**`) are bold too |
| Strikethrough | `~~text~~` | Strikethrough |
| Bulleted and numbered lists (checked) | `- ` / `1. ` | Lists |
| Quotes (checked) | `> ` | Quote |
| Horizontal rule (checked) | `---` | Horizontal rule |
| Code (checked) | ```` ``` ```` / `` `code` `` | Code block / inline code |
| Links (checked) | `[text](https://…)` | Link. For anything other than http(s) and mailto, only the text is kept |
| Images (in the body) | `![description](https://…)` | URLs only. Local files can only be passed as the header image |
| Tables | `\| a \| b \|` | (Chrome extension) Each row of the table becomes one bullet (because note has no tables). Not filled in if you uncheck "Turn tables into bullet lists" in the article settings. In the Playwright version, tables are **not filled in**, so turn them into bullets in the article |
| Italics | `*text*` | note has no italics, so only the text is kept |
| Raw HTML | `<img …>` and so on | Shown as text as is (not run, for safety) |
| HTML comments | `<!-- note -->` | Removed (your own notes don't go into the body). Ones inside code are kept. `<!-- ここから有料 -->` is used for the paid line |
| Footnotes and checkboxes | `[^1]` / `- [ ]` | Kept as text |

## For developers

Apart from the first one, these documents are in Japanese.

- **Developing, building and publishing the Chrome extension to the store**: [extension/README.en.md](extension/README.en.md)
- **Playwright version** (for personal and development use; drives a browser with the extension loaded from the command line): [docs/playwright.md](docs/playwright.md)
- **Automatically create note drafts on a Linux PC when you merge into the GitHub repository holding your articles** (it does not publish): [docs/auto-draft-linux.md](docs/auto-draft-linux.md)
- **Current status and plans**: [docs/ROADMAP.md](docs/ROADMAP.md)

The Playwright version only drives a browser with the built extension loaded. The steps that fill note's screen and `selectors/note.json` (the selectors for note's screen) are shared with the extension, so features added to the extension work in the Playwright version too.

## License

[MIT License](LICENSE)
