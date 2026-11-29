// Last One Click 申請ヘルパー: ダッシュボードに掲載内容を入れるパネル(保存・審査のため送信は押さない)
// 作り方: last-one-click の store-helper/build.mjs が store-helper/fill.mjs と extension/store/listing.md から作る。手で直さない
(() => {
  const fillDashboard = function fillDashboard(data, guard) {
  const PANEL = "loc-store-helper-panel";
  // shared/forbidden-click.ts の normalizeLabel と同じ正規化
  const normalizeLabel = (t) =>
    String(t ?? "")
      .normalize("NFKC")
      .replace(/[\s　]+/g, "")
      .replace(/[!！?？.。…→›»]+$/g, "")
      .toLowerCase();
  const forbidden = (t) => {
    const n = normalizeLabel(t);
    if (!n) return false;
    if (guard.texts.some((x) => normalizeLabel(x) === n)) return true;
    return guard.substrings.some((x) => n.includes(normalizeLabel(x)));
  };
  // 押してよいのは、押さない文字に当たらないチェックの欄だけ
  const safeClick = (target) => {
    if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") throw new Error("チェックの欄のほかは押しません");
    const labels = [target.getAttribute("aria-label"), target.value, target.closest("label, button, [role='button']")?.textContent];
    for (const id of (target.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) labels.push(target.getRootNode().getElementById?.(id)?.textContent);
    for (const l of target.labels ?? []) labels.push(l.textContent);
    const hit = labels.find(forbidden);
    if (hit) throw new Error(`押さない文字の欄なので押しません: 「${String(hit).trim().slice(0, 40)}」`);
    target.click();
  };
  document.getElementById(PANEL)?.remove();
  const norm = (t) => String(t ?? "").replace(/\s+/g, "");
  const page = Object.keys(data.pages).find((p) => location.pathname.includes(`/edit/${p}`));
  const items = page ? data.pages[page] : [];

  const labelsOf = (el) => {
    const parts = [el.getAttribute("aria-label")];
    for (const id of (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean)) parts.push(el.getRootNode().getElementById?.(id)?.textContent);
    for (const l of el.labels ?? []) parts.push(l.textContent);
    return parts.map(norm).filter(Boolean);
  };
  const fieldsFor = (item) => {
    const sel = item.type === "checkbox" ? "input[type='checkbox']" : "textarea, input:not([type]), input[type='text'], input[type='url']";
    const key = norm(item.label);
    return [...document.querySelectorAll(sel)].filter((el) => !el.closest(`#${PANEL}`) && labelsOf(el).some((p) => p.startsWith(key)));
  };
  const current = (el, item) => (item.type === "checkbox" ? el.checked : String(el.value).replace(/\r\n/g, "\n"));
  const status = (item) => {
    const found = fieldsFor(item);
    if (found.length === 0) return { state: "missing", text: "欄が見つからない" };
    if (found.length > 1) return { state: "many", text: `欄が ${found.length} つある(入れない)` };
    const el = found[0];
    if (item.type === "text" && el.maxLength > 0 && item.value.length > el.maxLength) return { state: "long", text: `上限 ${el.maxLength} 字を超える(${item.value.length} 字。入れない)` };
    const now = current(el, item);
    if (now === item.value) return { state: "same", el, text: "同じ" };
    if (item.type === "checkbox") return { state: "diff", el, text: `違う(${now ? "オン" : "オフ"} → ${item.value ? "オン" : "オフ"})` };
    return { state: "diff", el, text: `違う(${now.length} 字 → ${item.value.length} 字)` };
  };
  const put = (el, item) => {
    if (item.type === "checkbox") {
      // チェックの欄そのものだけを、safeClick で押す(ボタンは押さない)
      if (el.checked !== item.value) safeClick(el);
      return;
    }
    // ページの作り(フレームワーク)が入力に気づくように、人が打ったときと同じ順で知らせる
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, item.value);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  };

  const panel = document.createElement("div");
  panel.id = PANEL;
  panel.setAttribute("style", "position:fixed;top:12px;right:12px;z-index:2147483647;width:min(460px,90vw);max-height:80vh;overflow:auto;background:#fff;color:#202124;border:1px solid #888;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.25);padding:12px;font:13px/1.5 sans-serif");
  const el = (tag, text, style) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (style) e.setAttribute("style", style);
    return e;
  };
  const render = (note) => {
    panel.replaceChildren();
    panel.append(el("div", "申請ヘルパー: 掲載内容を入れる", "font-weight:bold;margin-bottom:6px"));
    if (!page) {
      panel.append(el("div", `この画面では動きません。ダッシュボードの「ストアの掲載情報」か「プライバシー」の画面で動かしてください(${Object.keys(data.pages).map((p) => `/edit/${p}`).join("・")})。`));
    } else {
      const rows = items.map((item) => ({ item, s: status(item) }));
      const list = el("ul", null, "margin:0 0 8px;padding-left:18px");
      for (const { item, s } of rows) {
        const color = { same: "#188038", diff: "#b06000" }[s.state] ?? "#d93025";
        const li = el("li", `${item.label}: `);
        li.append(el("span", s.text, `color:${color}`));
        list.append(li);
      }
      panel.append(list);
      const diffs = rows.filter((r) => r.s.state === "diff");
      const go = el("button", diffs.length ? `違う ${diffs.length} 件を入れる` : "入れるものはありません", "margin-right:8px");
      go.disabled = diffs.length === 0;
      go.addEventListener("click", () => {
        const errors = [];
        let done = 0;
        for (const { item, s } of diffs) {
          try {
            put(s.el, item);
            done++;
          } catch (e) {
            errors.push(`${item.label}: ${e.message}`);
          }
        }
        render(
          `${done} 件を入れました。画面で確かめてから、自分で「下書きとして保存する」を押してください(審査のため送信も、自分で)。` +
            (errors.length ? ` 入れなかった欄: ${errors.join(" / ")}` : ""),
        );
      });
      panel.append(go);
    }
    const close = el("button", "閉じる");
    close.addEventListener("click", () => panel.remove());
    panel.append(close);
    if (note) panel.append(el("div", note, "margin-top:8px;color:#1a73e8"));
    panel.append(el("div", "このパネルは保存・送信のボタンを押しません。", "margin-top:8px;color:#5f6368;font-size:12px"));
  };
  render();
  document.body.append(panel);
  return page ?? null;
};
  const page = fillDashboard({
  "pages": {
    "listing": [
      {
        "label": "説明",
        "type": "text",
        "value": "Markdown の記事から、note の「下書き」をまるごと作る Chrome 拡張です。\n本文を貼るだけではありません。タイトル・本文・見出し画像・本文の画像・目次・ハッシュタグ・マガジン、有料記事の価格まで入れて、「投稿する」の手前で止まります。\nmd ファイル(記事のフォルダや ZIP でも可)を選んで 1 回押すだけ。最後のワンクリックは、あなたの手で。公開ボタンは押しません。\n\n■ コピー＆ペーストとの違い\n・画像も入ります: 見出し画像のアップロードとトリミングの保存、本文の画像(gif も)を、書いた位置に入れます。画像の URL を 1 枚ずつ貼り直す必要はありません\n・本文の外も入ります: タイトル、ハッシュタグ、マガジン、有料記事の価格と有料ライン、目次、URL の埋め込み(カード)\n・ハッシュタグも記事と一緒に: AI に記事を書かせるときに、ハッシュタグも記事ファイルの先頭に書いてもらえば、そのまま入ります\n・書き換えにも使えます: 公開済みの記事を、md の内容で書き換えられます(「更新する」は押しません)\n・アカウントを確かめられます: ログイン中の note アカウントを表示し、記事に書いたアカウントと違えば止まります\n\nnote のほかに、もう 1 つのサイト(追加の対応先)の記事の編集画面にも下書きを入れられます。そのサイトで「使えるようにする」を押して許可したときだけ使えます。\n\n■ 省ける手間\nこれまで手でやっていた、この作業がまとめてなくなります。\n・タイトルを入れ直す\n・本文を貼ってから、見出し・太字・箇条書きを整え直す\n・見出し画像をアップロードして、トリミングを保存する\n・本文の画像を、1 枚ずつ貼る\n・ハッシュタグを 1 つずつ打つ\n・マガジンに追加する\n記事ごとに繰り返していた作業が、ファイルを選ぶ 1 回で済みます。\n\n■ 使い方\n拡張のウィンドウは、手順の順に並んでいます。\n1. ファイルを入れる: md ファイルと見出し画像をドラッグ＆ドロップ(記事のフォルダや ZIP でも、ボタンから選んでも可)\n2. 入れる内容を確かめる: 記事ファイルの先頭から読んだタイトル・ハッシュタグ・マガジンが出ます。直すこともできます\n3. 下書きを作る: 「note の下書きを作成」を押すと、note のエディタが新しいタブで開き、タイトル・本文・画像が入ったところで止まります\n4. 本文を確かめて、右下のバナーの「公開設定を入れる」を押すと、ハッシュタグとマガジンが入ったところで止まります\n5. 内容を確かめて、自分で「投稿する」を押します\n\n■ 自動で入るもの\n・本文の見出し・太字・箇条書き・引用・コード・リンク\n・![説明](image1.png) のようにファイル名で書いた画像を、本文のその位置に(md と一緒にドロップした画像、または GitHub の同じフォルダの画像。1 記事 20 枚まで)。![説明](image1.png \"キャプション\") と書くと、画像の下のキャプションにも入ります。動く画像(gif)も入ります(横幅 620px 以下)\n・URL だけを書いた行は、note の埋め込み(カード)に\n・記事の先頭に note の目次(見出しの無い記事には入れません。ウィンドウの「記事の設定」で外せます)\n本文の確認を飛ばして公開設定まで一気に進む設定も、「記事の設定」にあります。\n\n■ リンクとハッシュタグ(チェックを外せば入りません)\n記事の最後に「この記事は、Last One Click で下書きしました。」のリンクを入れ、ハッシュタグに #LastOneClick を足します。ウィンドウの「note の下書きを作成」のすぐ下のチェックで、入れるかどうかを選べます(最初はチェックあり)。\n\nLast One Click を使って書かれた記事の中から、note のマガジン「Last One Click で書かれた記事」で、内容を見て紹介することがあります。リンクやハッシュタグを入れているかどうかは、紹介の条件にしません。\n\n■ 公開済みの記事を書き換える\nすでにある記事の編集画面でウィンドウを開くと、「この記事を書き換える」で、その記事のタイトル・本文・画像を md の内容に置き換えられます。\n拡張は「更新する」「下書き保存」を押しません。確認して問題がなければ、自分で保存してください。保存せずに閉じれば、記事は変わりません。\n\n■ 有料記事\n有料記事にしたいときだけ、記事ファイルの先頭に price: 300 のように書くと、公開設定で記事タイプの「有料」を選び、価格を入れます。\n本文に <!-- ここから有料 --> だけの行を書いておくと、公開設定の画面でいったん止まります。ハッシュタグ・マガジン・価格を確かめてから、画面右下のバナーの「有料ラインを引く」を押すと、その位置にラインを引いて止まります。\n「有料で公開する」は押しません。セールの設定には触れません。\n\n■ 公開ボタンは押しません\nこの拡張は、設計上、投稿・公開ボタンを一切押しません。\n下書きのまま止まるので、公開前に必ず自分の目で確かめられます。\n最後の 1 クリックはあなたが行います。\n\n■ 安心して使えるように\n・note のパスワードや Cookie には触れません\n　ログイン済みの note のタブの中で動くだけです\n・ログイン中のアカウントの名前とアイコンを、ウィンドウとバナーに出します\n　違うアカウントで投稿しないためです。note のタブの中から note に 1 回問い合わせて読みます\n　ウィンドウを開いたときに note のタブが無ければ、拡張から note に 1 回問い合わせます\n　読んだ名前とアイコンは画面に出すだけで、保存も、note 以外への送信もしません\n・サーバーを持ちません\n　記事はあなたの Chrome の中に一時的に置かれ、note(と、許可した追加の対応先)以外には送られません\n・追加の対応先は、そのサイトで「使えるようにする」を押して許可したときだけ動きます\n　許可は、ウィンドウの「記事の設定」のスイッチでいつでも外せます\n・GitHub のトークンは、上級者向けの設定で任意で入れられます\n　入れた場合は、GitHub(raw.githubusercontent.com)から記事やセレクタ定義を読むときと、PR の URL から記事を探すとき(api.github.com)に付けて送ります\n　GitHub 以外には送りません\n\n■ 記事ファイル(md)の書き方\nファイルの先頭に、次のように書いておくと、タイトル・ハッシュタグ・マガジンが自動で入ります。どれも省略できます。\n---\ntitle: 記事のタイトル\nhashtags: [AI活用, 個人開発]\nmagazine: マガジン名\n---\n## 大見出し\n本文です。空行で段落が分かれます。\n![画像の説明](image1.png \"キャプション\")\n・hashtags は [A, B] でも、カンマ区切りでも書けます。「#」は付けても付けなくても構いません\n・magazine は、note のマガジン名と完全に同じ名前にしてください\n・見出し画像は、拡張のウィンドウに別のファイルとして入れます。記事のフォルダや ZIP をドロップするときは、先頭に thumbnail: ./thumbnail.png と書いておけば、その画像が見出し画像になります\n・表は note 側が対応していないため、箇条書きに書き換えてください\n・見出し画像は 1280×670px(note の推奨サイズ)にしておくと、そのまま全体が使われます\n\n■ 注意\n・note の運営元とは関係のない、非公式のツールです\n・note の画面構成が変わると動かなくなることがあります\n　その場合はサポート URL のお問い合わせから、拡張の「拡張機能の設定」の「診断」で取れるレポートを添えてご連絡ください\n・ソースコードは GitHub で公開しています(MIT ライセンス)\n　https://github.com/shibuhachi-works/last-one-click\n\n▼ 使い方の記事(note)\nhttps://note.com/shibuhachi/n/n9c41926f2a3a"
      },
      {
        "label": "全言語向けプロモーション動画",
        "type": "text",
        "value": "https://www.youtube.com/watch?v=gB_9mtI3LsU"
      },
      {
        "label": "ホームページ URL",
        "type": "text",
        "value": "https://shibuhachi.works/last-one-click/"
      },
      {
        "label": "サポート URL",
        "type": "text",
        "value": "https://shibuhachi.works/about/"
      }
    ],
    "privacy": [
      {
        "label": "単一用途の説明",
        "type": "text",
        "value": "note.com のエディタ(と、ユーザーが許可した追加の対応先の記事の編集画面)に、ユーザーが選んだ Markdown ファイルの記事を下書きとして入力すること。公開・保存のボタンは押さない。"
      },
      {
        "label": "storage が必要な理由",
        "type": "text",
        "value": "組み立てた記事(タイトル・本文 HTML・画像)を、ポップアップから note のタブへ渡すために一時的に保存する。任意の GitHub トークンと設定もここに保存する。外部には送らない"
      },
      {
        "label": "clipboardWrite が必要な理由",
        "type": "text",
        "value": "「診断」ボタンで、note の画面の入力欄・ボタンの一覧(認証情報や本文を含まない)をクリップボードにコピーし、不具合の報告に使えるようにする"
      },
      {
        "label": "activeTab が必要な理由",
        "type": "text",
        "value": "追加の対応先のページのタブでツールバーのアイコンを押したときだけ、そのタブが記事の編集画面かどうかを、読むだけの関数を 1 回動かして確かめるため(案内の文とボタンを変えるため)。ほかのサイトのタブでは何も動かさない"
      },
      {
        "label": "scripting が必要な理由",
        "type": "text",
        "value": "ユーザーが「使えるようにする」で追加の対応先を許可したときだけ、そのサイトの content script を登録する(許可を外せば登録も外す)。上の確かめにも使う"
      },
      {
        "label": "ホスト権限 が必要な理由",
        "type": "text",
        "value": "(1) note.com / editor.note.com: note のエディタのページで content script を動かし、タイトル・本文・画像・ハッシュタグ・マガジンを入力するため。また、ログイン中のアカウントの名前とアイコンを表示するため、ユーザーの note のタブの中から、ログイン中のユーザーの情報を返す note の問い合わせ(GET)に 1 回だけ問い合わせる。ポップアップを開いたときに note のタブが無ければ(またはタブから返事が無ければ)、拡張の service worker から同じ問い合わせを 1 回だけ行う(Cookie は読まない。cookies 権限は持たない。定期的には問い合わせない)。結果は画面に出すだけで、保存も、note.com 以外への送信もしない。\n(2) raw.githubusercontent.com: 記事の Markdown・見出し画像・本文の画像を GitHub から読む(ユーザーが URL を渡したときだけ)のと、note の画面構成の変更に追従するためのセレクタ定義(JSON。コードではない)を読むため。\n(3) optional_host_permissions の 1 ホスト(追加の対応先): その記事の編集画面に、ユーザーが選んだ記事を下書きとして入れるため。インストール時には求めず、ユーザーがポップアップの「使えるようにする」を押したときだけ求める。ログイン中のアカウントの名前とアイコンを出すため、ページに名前が無いときだけ、同じサイトのマイページを 1 回 GET で読む(Cookie は読まない)。読んだものは画面に出すだけで、保存も、そのサイト以外への送信もしない。"
      },
      {
        "label": "個人を特定できる情報",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "健康に関する情報",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "財務状況や支払いに関する情報",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "認証に関する情報",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "個人的コミュニケーション",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "位置情報",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "ウェブ履歴",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "ユーザーのアクティビティ",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "ウェブサイトのコンテンツ",
        "type": "checkbox",
        "value": false
      },
      {
        "label": "私は、承認されている以外の用途で第三者にユーザーデータを販売、転送しません",
        "type": "checkbox",
        "value": true
      },
      {
        "label": "私はアイテムの唯一の目的と関係のない目的でユーザーデータを使用または転送しません",
        "type": "checkbox",
        "value": true
      },
      {
        "label": "私は信用力を判断する目的または融資目的でユーザーデータを使用または転送しません",
        "type": "checkbox",
        "value": true
      },
      {
        "label": "プライバシー ポリシーの URL",
        "type": "text",
        "value": "https://shibuhachi.works/last-one-click/privacy/"
      }
    ]
  }
}, {"texts":["投稿する","公開する","投稿","公開","有料で公開する","予約投稿","予約投稿する","今すぐ公開","今すぐ公開する","記事を公開","記事を公開する","更新する","確認画面へ","Publish","Post","Tweet","Share"],"substrings":["投稿する","公開する","保存","送信","審査","公開","削除"]});
  console.log(page ? "パネルを出しました(/edit/" + page + ")。" : "この画面では動きません。");
})();
