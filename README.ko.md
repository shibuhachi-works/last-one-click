# Last One Click

[English](README.en.md) | [日本語](README.md) | 한국어

**The last one click is yours.** — 초안까지는 확장 프로그램이 만듭니다. 마지막 클릭은 당신의 손으로.

**AI로 쓴 게시물과 글을 X, Threads, YouTube, Instagram, TikTok, note의 게시 화면에 넣어 주는 도구입니다.** 서식, 이미지, 태그까지 자동으로 넣고 거기서 멈춥니다.
**게시·공개 버튼은 절대 누르지 않습니다.** 내용을 확인하고 마지막 클릭을 하는 것은 언제나 사람입니다.

![글 폴더를 끌어다 놓으면 note 초안에 제목, 본문, 이미지, 해시태그가 자동으로 들어가고 공개 버튼 바로 앞에서 멈추는 모습](docs/images/demo.gif)

- **설치**: [Chrome 웹 스토어에서 받기](https://chromewebstore.google.com/detail/last-one-click/jomapffkhcdpnodaffobmpfofnnaihnd). Chrome, Edge 등 Chromium 기반 브라우저에서 사용할 수 있습니다. ZIP으로 직접 설치하는 방법은 [extension/README.en.md](extension/README.en.md)(영어)에 있습니다
- **소개 페이지**: [shibuhachi.works/ko/last-one-click/](https://shibuhachi.works/ko/last-one-click/)
- **동영상과 글(일본어)**: [YouTube 사용법 동영상](https://www.youtube.com/watch?v=gB_9mtI3LsU)(74초, 음성 있음), [note의 글](https://note.com/shibuhachi/n/n9c41926f2a3a)

브라우저의 표시 언어가 한국어이면 팝업과, note·SNS 게시 화면 오른쪽 아래의 알림이 한국어로 표시됩니다.

> **SNS 사이트의 표시 언어는 영어 또는 일본어로 설정해 주세요.** 확장 프로그램은 화면의 글자로 입력할 칸을 찾기 때문에, 사이트가 한국어로 표시되어 있으면 넣지 못할 수 있습니다. 브라우저의 표시 언어는 한국어 그대로 두어도 됩니다.

## 작동 방식

```mermaid
flowchart LR
  md["md 파일<br/>SNS별 글과 설정<br/>note의 글"]
  popup["팝업<br/>넣을 곳은 지금 열린<br/>탭에서 자동으로 선택"]
  md -- 끌어다 놓기 --> popup
  popup -- 초안 만들기 --> sns["X, Threads, YouTube<br/>Instagram, TikTok<br/>캡션, 게시 설정"]
  popup -- 초안 만들기 --> note["note<br/>제목, 본문<br/>대표 이미지, 태그"]
  sns -. 사람이 누름 .-> pub["게시 / 공개"]
  note -. 사람이 누름 .-> pub
```

md 파일 하나를 확장 프로그램의 팝업에 끌어다 놓으면, 지금 열린 게시 화면에 초안을 넣고 멈춥니다. 게시·공개 버튼은 사람이 누릅니다.

## 사용 방법(X, Threads, YouTube, Instagram, TikTok)

md에 적은 캡션과 설정을 각 SNS의 게시 화면에 넣을 수 있습니다. md에는 `x:`, `threads:`, `youtube_title:`, `youtube:`, `instagram:`, `tiktok:` 등을 적습니다.

1. **게시할 서비스의 게시 화면을 열고, 동영상을 직접 고릅니다**(확장 프로그램은 동영상을 고를 수 없습니다)
2. **브라우저 툴바의 확장 프로그램 아이콘을 누릅니다**: 팝업 맨 위의 "넣을 곳"은 지금 열린 탭에서 자동으로 선택됩니다(눌러서 바꿀 수 있습니다)
3. **"(서비스 이름) 초안 만들기"를 누릅니다**: 누르기 전에 로그인한 계정을 확인하세요. 팝업이 닫히고, md의 글이 게시 화면의 칸에 들어간 뒤 멈춥니다. 넣은 것과 넣지 못한 것은 게시 화면 오른쪽 아래의 알림에 표시됩니다
4. **게시 버튼을 직접 누릅니다**("Post", "Share", "Publish" 등)

다음 서비스에 넣으려면 그 서비스의 게시 화면에서 아이콘을 다시 누르세요. 앞에서 불러온 md, 썸네일, 자막이 남아 있습니다. 3시간이 지나거나 브라우저를 닫으면 지워집니다. GitHub에서 불러온 경우에는 3시간이 지나도 URL이 입력란에 남아 있어 "불러오기"만 누르면 됩니다(v0.2.8부터. 브라우저를 닫으면 지워집니다). 다른 동영상으로 바꾸려면 그 md를 끌어다 놓거나 "지우기"를 누르세요.

SNS에 넣는 것은, 그 서비스의 게시 화면 탭에서 아이콘을 눌러 팝업을 열었을 때뿐입니다. SNS를 위해 확장 프로그램이 읽고 쓸 수 있는 사이트(권한)를 늘리지 않았습니다.
서비스별 입력 칸과 실제 화면에서 확인한 범위는 [extension/README.en.md](extension/README.en.md)(영어), md 쓰는 법은 [templates/short-video/README.md](templates/short-video/README.md)(일본어)에 있습니다.

## 사용 방법(note)

[note](https://note.com/)는 일본의 블로그 서비스입니다.

1. **note.com에 로그인합니다**
2. **툴바의 확장 프로그램 아이콘을 누르고, 팝업의 순서대로 진행합니다**
   - **① 파일 넣기**: md 파일과 이미지를 고릅니다. 글 폴더나 ZIP도 됩니다
     - 팝업의 "md 파일과 이미지를 끌어다 놓기(폴더·ZIP도 가능)" 칸에 끌어다 놓아도 됩니다
     - md 파일이 없을 때(AI 채팅의 답변 등)는 "md 붙여 넣기"에 글을 붙여 넣고 "불러오기"를 누릅니다. 본문 이미지는 "이미지 선택"으로 추가합니다. 붙여 넣은 글을 확장 프로그램이 저장하거나 어딘가로 보내지 않습니다(note 탭에 넘기는 동안만 브라우저 안에 두고, 넘긴 뒤 지웁니다)
   - **② 내용 확인**: md에서 읽은 제목, 해시태그, 매거진, 가격이 표시됩니다. 바꾸려면 "수정"을 누릅니다
     - 그 아래에 글 점검 결과(글자 수, 예상 읽기 시간, 소제목과 이미지 수, note에 넣을 수 없는 표기 등)가 한 줄로 표시됩니다. 주의 사항은 알림일 뿐이며, 초안은 그대로 만들 수 있습니다
   - **③ 초안 만들기**: 로그인한 note 계정을 확인하고 "note 초안 만들기"를 누릅니다
3. **들어간 내용을 확인합니다**: note 편집기가 새 탭에서 열리고, 제목, 본문, 대표 이미지, 본문 이미지가 들어간 뒤 멈춥니다. 오른쪽 아래 배너의 "공개 설정 입력"을 누르면 해시태그와 매거진(유료 글이면 가격도)이 들어간 뒤 멈춥니다
4. **「投稿する」(게시하기)를 직접 누릅니다**

팝업의 자세한 설정(목차, 본문 확인 건너뛰기, GitHub에서 불러오기 등)은 [extension/README.en.md](extension/README.en.md)(영어)에 있습니다.

## 안전을 위한 설계

- **게시·공개 버튼은 절대 누르지 않도록 설계했습니다.** 완전 자동 게시는 서비스 약관을 위반하거나 계정이 정지될 위험이 있습니다(예를 들어 note에는 공식 게시 API가 없습니다)
- **쿠키와 비밀번호를 건드리지 않습니다**
- **로그인한 계정을 보여 줍니다.** SNS 게시 화면 탭에서 팝업을 열면, 그 서비스에 로그인한 계정의 아이콘과 이름이 표시되어 다른 계정으로 게시하는 실수를 막습니다. note도 마찬가지로 팝업과 배너에 계정을 표시합니다. 저장하거나 전송하지 않습니다

## 글(md) 쓰는 법

글마다 폴더를 만들고 md 파일(`post.md`, `article.md` 등)과 이미지를 넣어 두면, 폴더째 끌어다 놓을 수 있습니다(ZIP도 가능).

- **짧은 동영상 게시물 견본**: [templates/short-video/](templates/short-video/). 영어판은 [`post.en.md`](templates/short-video/post.en.md)입니다
- **note 글 견본**: [templates/note/](templates/note/)(일본어). 확장 프로그램의 기능을 모두 사용하므로, 그대로 불러와 시험해 볼 수 있습니다

### 앞머리 설정(SNS 게시물)

```markdown
---
title: 동영상 메모               # 본인 확인용
x: "X용 캡션 #해시태그"
threads: Threads용 글
youtube_title: 동영상 제목
youtube: 동영상 설명
instagram: Instagram용 캡션
tiktok: TikTok용 캡션
---
```

이 항목들은 note에는 들어가지 않습니다. 적지 않은 항목은 넣지 않으며, 그 버튼이나 스위치도 누르지 않습니다.
설정은 `yes` 또는 `no`로 적습니다. `#`이 들어간 글은 `"…"`로 감싸 주세요(감싸지 않으면 " #" 뒤가 사라집니다).

| 서비스 | 주요 항목 |
|---|---|
| X | `x`(글. 게시 입력란이 없는 화면이면 같은 탭에서 게시 화면을 연 뒤 넣습니다. v0.2.8부터), `x_poll`·`x_poll_duration`(투표. 선택지 2~4개, 각 25자까지. 이미지나 동영상이 있는 게시물에는 붙일 수 없습니다) |
| Threads | `threads`(글. 500자까지), `threads_poll`(투표. 선택지 2~4개, 각 25자까지) |
| Bluesky(v0.2.8부터) | `bluesky`(글. 300자까지. 게시 화면이 열려 있지 않으면 같은 탭에서 연 뒤 넣습니다) |
| YouTube | `youtube_title`·`youtube`(제목과 설명), `youtube_tags`, `youtube_kids`, `youtube_age_restriction`, `youtube_paid_promotion`, `youtube_ai`, `youtube_remix`, `youtube_playlists`, `youtube_language`(예: `ko`), `youtube_thumbnail`, `youtube_subtitles_<언어 코드>`, `youtube_related`, `youtube_translations` |
| Instagram | `instagram`(캡션), `instagram_ratio`, `instagram_cover`, `instagram_ai_label`, `instagram_hide_likes`, `instagram_comments_off` |
| TikTok | `tiktok`(캡션), `tiktok_allow_comments`, `tiktok_allow_reuse`, `tiktok_allow_remix`, `tiktok_ai_label`, `tiktok_age_restriction`, `tiktok_disclose`, `tiktok_your_brand` |
| niconico(v0.2.8부터) | `niconico_title`(제목. 100자까지), `niconico`(설명. 1200자까지), `niconico_genre`(장르. 화면에 표시되는 이름이나 `game`·`anime` 같은 영어 이름), `niconico_series`(이미 만든 시리즈의 이름) |

항목별 자세한 규칙은 [README.en.md](README.en.md#front-matter-social-media-posts-chrome-extension)(영어)를 봐 주세요.

### 앞머리 설정(note)

```markdown
---
title: 글 제목
hashtags: [AI, 개인개발]
magazine: 매거진 이름         # 선택
thumbnail: ./thumbnail.png   # 선택(1280x670 권장)
---

## 본문은 여기부터
```

`title`이 없으면 본문의 첫 `# 제목`을 사용합니다. `magazine`은 note의 매거진 이름과 정확히 같아야 합니다. 유료 글은 `price`(엔 단위 정수)를 적습니다. 그 밖의 항목(`target`, `note_account`, `note_url`)과 유료 라인 지정, 본문에 쓸 수 있는 Markdown은 [README.en.md](README.en.md#front-matter-note)(영어)에 있습니다.

## 문의와 개발

- **문제 신고와 제안**: [GitHub Issues](https://github.com/shibuhachi-works/last-one-click/issues)
- **확장 프로그램 개발과 빌드**: [extension/README.en.md](extension/README.en.md)(영어)
- 그 밖의 개발 문서는 [README.en.md](README.en.md#for-developers)에서 볼 수 있습니다(대부분 일본어)

## 라이선스

[MIT License](LICENSE)
