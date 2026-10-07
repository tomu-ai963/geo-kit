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
2. 既存の README・LP・画面の文言から、geo/geo.config.json を実際の内容で埋める
   - siteUrl / name / tagline / description / pages / features / faq
   - faq は実際のユーザーが聞きそうな質問を3〜6個
   - JS なしで中身が読めないページは pages に入れず、disallowPaths に入れる
3. 判定に応じて組み込む
   - 静的サイト: geo-build.mjs で生成し、各 HTML の <head> に該当タグを反映
   - Workers: 既存の fetch を withGeo() でラップ（既存ルーティングは壊さない）
4. 既存の <title> / description / OGP と重複・矛盾がないか確認し、整理する
5. トップページが JS 無効状態でも主要な説明文を含むか確認し、含まなければ改善案を提示する

## 完了条件
- node geo/geo-build.mjs を実行して ⚠ が出ない
- robots.txt / llms.txt / sitemap.xml が生成（または Worker から返る）ことをローカルで確認
- Workers の場合は wrangler dev で /robots.txt /llms.txt /sitemap.xml と、トップの JSON-LD 注入を確認
- 既存のテストがすべて通る
- 変更内容のサマリーと、手動で確認すべき項目（Cloudflare の AI クローラー設定など）を報告する

※ 本番デプロイ・Cloudflare KV への書き込みは行わないこと
```
