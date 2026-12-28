---
# ショート動画を X・Threads・YouTube・Instagram・TikTok に投稿するときの md の見本。
# 書き方は同じフォルダの README.md。動画は各サービスの画面で自分で選び、投稿のボタンも自分で押す
# 「#…」を含む文は "…" で囲む(囲まないと「 #」から後ろが消える)。使わない SNS は、その SNS のまとまりごと消してよい

# ===== 共通 =====
title: ショート動画の投稿の見本          # 管理用の題(SNS には入れない)

# ===== X =====
x: "X に投稿するときのキャプション #LastOneClick"
# ↓ X の投票。選択肢は 2〜4 個、1 個 25 文字まで。拡張が投票を開いて選択肢を入れる(投稿のボタンは押さない)。
#   X は画像・動画を付けた投稿に投票を付けられないので、動画を付けるなら投票は返信などの別の投稿にする
x_poll: [はい, いいえ]
x_poll_duration: 1d                     # X の投票の期間。1d・2h30m・30m のように、5 分〜7 日(書かなければ X の初期値の 1 日)

# ===== Threads =====
threads: "Threads に投稿するときの文 #LastOneClick"
# ↓ Threads のアンケート。選択肢は 2〜4 個、1 個 25 文字まで(投稿のボタンは押さない)
threads_poll: [はい, いいえ]

# ===== Bluesky(v0.2.8 から) =====
bluesky: "Bluesky に投稿するときの文 #LastOneClick"   # 300 字まで

# ===== 追加の対応先の短い投稿(使える人だけ。v0.2.8 から) =====
# 追加の対応先と同じサイトの、短い投稿の画面に入れる文。使うときは、書き換えて先頭の「# 」を外す
# extra_post: "短い投稿の文 #LastOneClick"     # 2000 字まで

# ===== YouTube =====
youtube_title: "YouTube のタイトル #Shorts"
youtube: |
  YouTube の説明です。複数行は「youtube: |」の次の行から字下げして書きます。
  #LastOneClick

# ↓ YouTube の設定(「詳細」。タグ・有料プロモーションなどは「すべて表示」の中)。書いた分だけ入れる
youtube_tags: [LastOneClick, 個人開発]
youtube_kids: no                        # 子ども向けか。yes か no(はい・いいえ も可)
youtube_age_restriction: no             # 18 歳以上に制限するか
youtube_paid_promotion: no              # 有料プロモーションを含むか
youtube_ai: no                          # AI の使用(実在の人物や出来事を作り変えたか)
youtube_language: ja                    # 動画の言語。言語コード(ja・en・pt-BR など)か、Studio に出る言語の名前(「言語と字幕の認定」の「動画の言語」で選ぶ)
youtube_remix: video_and_audio          # ショート リミックス。video_and_audio(動画と音声)か audio_only(音声のみ)。日本語の 動画と音声・音声のみ も可
# youtube_playlists: [見本の再生リスト]   # 再生リスト。YouTube Studio に出る名前と同じに書く(無い名前は作らない)。自分のチャンネルにある名前に書き換えて、先頭の「# 」を外す
youtube_thumbnail: ./youtube-thumbnail.png  # サムネイル。md と同じフォルダの画像(JPG か PNG。ショートは 9:16)。フォルダ・ZIP ごとか、md と一緒にドロップする

# ↓ YouTube の字幕ファイル。youtube_subtitles_<言語コード> に、md と同じフォルダの字幕ファイル(.srt・.vtt・.sbv)を書く。
#   Studio で言語の字幕の画面を開いて押すと、その言語のファイルを「ファイルをアップロード」(タイムコードあり)で入れる(「公開」は自分で押す)。
#   コードで書けない言語は youtube_subtitles: に、画面に出る名前で書く。
#   書かなくても、md と同じフォルダの字幕ファイルの名前に言語コードがあれば(youtube-subtitles.en.srt の en)、その言語のファイルとして使う
#   アップロードの「動画の要素」では「動画の言語」のものを入れる(動画の言語が決まっていなければ、いちばん上の言語)。動画の言語(この見本は日本語)の行も書いておく
youtube_subtitles_ja: ./youtube-subtitles.ja.srt
youtube_subtitles_en: ./youtube-subtitles.en.srt
youtube_subtitles_ar: ./youtube-subtitles.ar.srt

# ↓ YouTube の関連動画。動画のタイトルか URL を書く。アップロードの「詳細」に入れ終えたあと、知らせの「次へ」を押すと
#   「動画の要素」に進み、「関連動画」でこれを検索して選ぶ(タイトルが同じ候補を先に。無ければ最初の候補)。字幕ファイルも言語ごとにここで入れる
youtube_related: 見本の関連動画

# ↓ YouTube の、ほかの言語のタイトルと説明。言語の名前は、YouTube Studio の画面に出る名前で書く。
#   「字幕」で、言語の「タイトルと説明」の「追加」を押して開いたダイアログに、その言語のものを入れる(「公開」は自分で押す)
youtube_translations:
  英語:
    title: "YouTube title in English #Shorts"
    description: |
      YouTube description in English.
      #LastOneClick
  アラビア語:
    title: "عنوان يوتيوب باللغة العربية #Shorts"
    description: |
      وصف يوتيوب باللغة العربية.
      #LastOneClick

# ===== TikTok =====
tiktok: "TikTok のキャプション #LastOneClick"

# ↓ TikTok の設定(「さらに表示」の中)。yes でオン、no でオフ(はい・いいえ も可)(今と違えば押す)
tiktok_allow_comments: yes               # コメントを許可
tiktok_allow_reuse: yes                  # コンテンツの再利用を許可
tiktok_allow_remix: yes                  # リミックスを許可
tiktok_ai_label: no                     # AI 生成コンテンツ
tiktok_age_restriction: no              # 視聴者制限(18 歳以上)
tiktok_disclose: no                     # 投稿コンテンツを開示(ブランド・商品・サービスの宣伝)
tiktok_your_brand: no                   # 開示をオンにすると出る「あなたのブランド」(tiktok_disclose: yes と一緒に書く)

# ===== ニコニコ動画(v0.2.8 から) =====
niconico_title: "ニコニコ動画のタイトル"     # 100 字まで
niconico: |
  ニコニコ動画の説明文。1200 字まで。
  #LastOneClick
niconico_genre: その他     # 画面の一覧と同じ名前(ゲーム・アニメ・料理・動物 など)
# niconico_series: シリーズの名前     # ニコニコで作ってあるシリーズの名前

# ===== Instagram =====
instagram: "Instagram のキャプション #LastOneClick"

# ↓ Instagram の設定(スイッチ)。yes でオン、no でオフ(はい・いいえ も可)(今と違えば押す)
instagram_ai_label: no                  # AI ラベル
instagram_hide_likes: no                # 「いいね！」数と閲覧数を隠す
instagram_comments_off: no              # コメントをオフにする

# ↓ Instagram の「切り取る」→「編集」の段。入れ始めると今の画面の段の項目を入れ、知らせ(右下)の「次へ」で次の段に進める(「シェア」は押さない)
instagram_ratio: "9:16"                  # 「切り取る」の比率。元の比率・1:1・9:16・16:9 のどれか
instagram_cover: ./instagram-cover.png   # 「編集」のカバー(サムネイル)。md と同じフォルダの画像
---

ショート動画の投稿では、本文は使いません(note の記事にはしない見本です)。
