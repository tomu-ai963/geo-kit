# Claude Code に渡す組み込みプロンプト

このリポジトリに `geo/` フォルダ（GEO Kit）を置いた状態で、以下をそのまま貼り付けてください。
`<プロダクト名>` の部分だけ書き換えます。

---

```
/goal このリポジトリに GEO Kit（geo/ フォルダ）を組み込み、AI検索にプロダクトが正しく読み取られる状態にする。

## 前提
- geo/README.md を最初に読み、構成と組み込み方を把握すること
- 対象プロダクト: <プロダクト名>

## 手順
1. リポジトリの構成を調べ、静的サイト（GitHub Pages）か Cloudflare Workers かを判定する
   - このリポジトリがドメイン直下を配信しているか確認する（README「置き場所の前提」）。直下でなければ止めて報告する
2. 既存の README・LP・画面の文言から、geo/geo.config.json を実際の内容で埋める
   - siteUrl / name / tagline / description / pages / features / faq / ogImage（運営者の屋号があれば publisher）
   - description が 160 字を超えるなら、検索結果用の短い版を metaDescription に書く
   - FAQ を画面に表示しているページを確認し、トップ以外なら pages[].faq で指定する
   - faq は実際のユーザーが聞きそうな質問を3〜6個
   - JS なしで中身が読めないページは pages に入れず、disallowPaths に入れる
   - 既存の robots.txt / sitemap.xml / llms.txt があれば、その内容（Disallow など）を config に移す
3. 判定に応じて組み込む
   - 静的サイト: `node geo/geo-build.mjs geo/geo.config.json <公開ディレクトリ> --inject`
     （HTML が公開ディレクトリの外なら `--html-root=`、Cloudflare の静的アセットで配るなら `--headers=<公開ディレクトリ>/_headers`。
     生成物をコミットするなら `--check` をテストに入れる。README「オプション」参照）
     （既存ファイルを移し終えたら --force を付けて上書きする）
   - Workers: 既存の fetch を withGeo() でラップ（既存ルーティングは壊さない）
     静的アセットを使っている場合は wrangler 設定の assets.run_worker_first に pages のパスを入れる
4. 既存の <title> / description / OGP が GEO のタグに置き換わった差分（git diff）を確認し、
   元の文言の方が良いものがあれば config 側に反映して再生成する
5. トップページが JS 無効状態でも主要な説明文を含むか確認し、含まなければ改善案を提示する

## 完了条件
- node geo/geo-build.mjs を実行して ✖ も ⚠ も出ない
- robots.txt / llms.txt / sitemap.xml が生成（または Worker から返る）ことをローカルで確認
- Workers の場合は wrangler dev で /robots.txt /llms.txt /sitemap.xml と、トップの JSON-LD 注入を確認
  （`curl -s http://localhost:8787/ | grep ld+json`。入っていなければ run_worker_first を疑う）
- 既存のテストがすべて通る
- 変更内容のサマリーと、手動で確認すべき項目（Cloudflare の AI クローラー設定など）を報告する

※ 本番デプロイ・Cloudflare KV への書き込みは行わないこと
```
