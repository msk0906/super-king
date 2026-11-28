# スーパーキング

近所のスーパーで、同じ商品がどこで一番安いかをひと目で比べるページです。

**ページ：** https://msk0906.github.io/super-king/

- 値札を撮るだけで、商品・メーカー・値段・ジャンルを読み取って登録
- お店ごとの値段を表で比べて、最安は緑・最高値は赤で表示
- 2人で同じデータを見て、どちらからでも登録できる

## 中身
| パス | 中身 |
|---|---|
| `index.html` | ページ本体（GitHub Pages で公開） |
| `apps-script/Code.gs` | Google Apps Script に貼るコード（データ・写真の保存と、Gemini での読み取り） |
| `docs/spec.md` | 仕様・構成のまとめ |
| `docs/setup-guide.md` | 一から設定するときの手順 |
| `tools/dev-server.js` | パソコンで動きを確かめるためのサーバー（`node tools/dev-server.js`） |
| `CLAUDE.md` | Claude Code に読ませるメモ |
