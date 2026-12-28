---
# Sample md for posting a short video to X, Threads, YouTube, Instagram and TikTok.
# This is the English version of post.md in the same folder. Choose the video on each site yourself,
# and press the post / publish button yourself. The extension never presses it.
# Wrap any text that contains "#" in "..." (otherwise everything after " #" is dropped as a YAML comment).
# You can delete the whole block of any site you don't use

# ===== Common =====
title: Sample short video post             # For your own reference (not posted anywhere)

# ===== X =====
x: "Caption for X #LastOneClick"
# X poll. 2 to 4 choices, up to 25 characters each. The extension opens the poll and fills the choices (it doesn't press Post).
# X can't attach a poll to a post with images or a video, so if you attach a video, put the poll in another post (such as a reply)
x_poll: [Yes, No]
x_poll_duration: 1d                       # X poll duration: like 1d, 2h30m or 30m, between 5 minutes and 7 days (if omitted, X's default of 1 day)

# ===== Threads =====
threads: "Text for Threads #LastOneClick"
# Threads poll. 2 to 4 choices, up to 25 characters each (the extension doesn't press Post)
threads_poll: [Yes, No]

# ===== Bluesky (from v0.2.8) =====
bluesky: "Text for Bluesky #LastOneClick"   # up to 300 characters

# ===== Short post on the additional supported site (only if you use it; from v0.2.8) =====
# Text for the short post screen on the same site as the additional supported site. To use it, rewrite it and remove the leading "# "
# extra_post: "Text for the short post #LastOneClick"   # up to 2000 characters

# ===== YouTube =====
youtube_title: "YouTube title #Shorts"
youtube: |
  YouTube description. For multiple lines, write "youtube: |" and indent the lines below it.
  #LastOneClick

# YouTube settings ("Details"; tags, paid promotion, etc. are under "Show more"). Only the keys you write are filled in
youtube_tags: [LastOneClick, indiedev]
youtube_kids: no                          # Made for kids? yes or no
youtube_age_restriction: no               # Restrict to viewers over 18?
youtube_paid_promotion: no                # Contains paid promotion?
youtube_ai: no                            # Altered or synthetic content (realistic people or events)?
youtube_language: en                      # Video language: a language code (en, ja, pt-BR, ...) or the name shown in Studio ("Video language" under "Language and captions certification")
youtube_remix: video_and_audio            # Shorts remixing: video_and_audio or audio_only
# youtube_playlists: [Sample playlist]    # Playlists, spelled exactly as shown in YouTube Studio (new ones are not created). Replace with a playlist on your channel, then remove the leading "# "
youtube_thumbnail: ./youtube-thumbnail.png  # Thumbnail image next to this md (JPG or PNG; 9:16 for Shorts). Drop it with the md, or load the folder / ZIP

# Subtitle files by language code (youtube_subtitles_<code>): .srt / .vtt / .sbv files next to this md.
# Open the subtitles editor for the language in YouTube Studio and press the button: the extension uploads that language's file
# with "Upload file" (with timing). You press "Publish" yourself.
# Without these lines, subtitle files next to this md whose names end with a language code (youtube-subtitles.ja.srt) are used for that language
# In the upload dialog ("Video elements"), the file for the video's language is used (the top one if the video language is not set). Keep a line for the video's language (English here)
youtube_subtitles_en: ./youtube-subtitles.en.srt
youtube_subtitles_ja: ./youtube-subtitles.ja.srt
youtube_subtitles_ar: ./youtube-subtitles.ar.srt

# Related video: a video title or URL. After the "Details" step is filled, press "次へ" (Next) on the notice: the extension moves to
# "Video elements", searches "Related video" for this and picks the result with the same title (or the first one). Subtitle files are added there too
youtube_related: Sample related video

# YouTube titles and descriptions in other languages, by language code (youtube_title_<code> / youtube_<code>).
# Open "Subtitles", press "Add" under "Title & description" for the language, and the extension fills in that language
# (you press "Publish" yourself)
youtube_title_ja: "日本語の YouTube のタイトル #Shorts"
youtube_ja: |
  日本語の YouTube の説明です。
  #LastOneClick
youtube_title_ar: "عنوان يوتيوب باللغة العربية #Shorts"
youtube_ar: |
  وصف يوتيوب باللغة العربية.
  #LastOneClick

# ===== TikTok =====
tiktok: "TikTok caption #LastOneClick"

# TikTok settings (under "Show more"). yes = on, no = off (pressed only if different from now)
tiktok_allow_comments: yes                # Allow comments
tiktok_allow_reuse: yes                   # Allow reuse of content
tiktok_allow_remix: yes                   # Allow remix
tiktok_ai_label: no                       # AI-generated content
tiktok_age_restriction: no                # Restrict to viewers over 18
tiktok_disclose: no                       # Disclose post content (promoting a brand, product or service)
tiktok_your_brand: no                     # "Your brand", shown when disclose is on (write it with tiktok_disclose: yes)

# ===== niconico (from v0.2.8) =====
niconico_title: "niconico video title"     # up to 100 characters
niconico: |
  niconico video description. Up to 1200 characters.
  #LastOneClick
niconico_genre: other     # game, anime, cooking, animal, music_sound ...
# niconico_series: Series name     # a series you already made on niconico

# ===== Instagram =====
instagram: "Instagram caption #LastOneClick"

# Instagram settings (switches). yes = on, no = off (pressed only if different from now)
instagram_ai_label: no                    # AI label
instagram_hide_likes: no                  # Hide like and view counts
instagram_comments_off: no                # Turn off commenting

# Instagram "Crop" -> "Edit" steps. Fills the items of the step on screen; press "次へ" (Next) on the notice (bottom right) to go to the next step ("Share" is never pressed)
instagram_ratio: "9:16"                   # Crop ratio: original, 1:1, 9:16 or 16:9
instagram_cover: ./instagram-cover.png    # Cover image on the "Edit" step, relative to this md
---

The body is not used when posting short videos (this sample is not a note article).
