# スーパーキング — Claude Code 向けメモ

近所のスーパーで、同じ商品がどこで一番安いかをひと目で比べるページ。
使うのはオーナー（このリポジトリの持ち主）と彼女の2人。**機能はほぼ完成していて、頼まれたときだけ直す**運用。

- 公開URL：https://msk0906.github.io/super-king/ （GitHub Pages、main ブランチの直下）
- 詳しい仕様：`docs/spec.md`／一から作り直す手順：`docs/setup-guide.md`

## ファイル
| パス | 中身 |
|---|---|
| `index.html` | ページ本体（HTML・CSS・JS を1ファイルに）。GitHub Pages がそのまま配信する |
| `apps-script/Code.gs` | Google Apps Script（データ保存・写真保存・Gemini 呼び出し）。**GitHub からは自動で反映されない** |
| `tools/dev-server.js` | ローカル確認用サーバー。Code.gs をニセの Google/Gemini で動かして index.html を配信する |
| `docs/` | 仕様と設定手順 |

## しくみ
```
スマホのブラウザ ─ index.html（GitHub Pages）
        │ fetch POST（Content-Type: text/plain、JSON本文）
        ▼
Apps Script ウェブアプリ（apps-script/Code.gs、実行=オーナー、アクセス=全員）
   ├ スプレッドシート：シート stores / items / prices / photos（列 = id, json, updatedAt）
   ├ Googleドライブ「スーパーキング写真」フォルダ：写真（JPEG）
   └ Gemini API（キーはスクリプトプロパティ GEMINI_API_KEY）
```
- API の action：`load`（全データ）／`set`・`del`・`get`（c=コレクション, id）／`ai`（prompt, images[{mime,data}] → JSON）
- 価格のid は `itemId__storeId`。価格の中身 `{itemId, storeId, price(税込・整数), date(YYYY-MM-DD), photoId?}`
- 商品 `{name, maker, category, createdAt}`、店 `{name, order}`、写真 `{fileId, date}`（ページ側には `{data: dataURL, date}` で返す）
- index.html の中では `backend.set/del/get` と `sampleFn.json(prompt, {images, signal})` を通して上の API を呼ぶ（もともと Claude のアーティファクトだった名残で、名前はそのまま）
- 相手の入力は 60 秒ごとの再読み込みと「全体更新」ボタンで取り込む
- 合言葉なし：URL を知っていれば誰でも読み書きできる（オーナーが選んだ運用）

## 反映のしかた
- **index.html**：main に push → GitHub Pages に 1〜2 分で反映。
  - `const API_URL='https://script.google.com/macros/s/…/exec';` の行は**絶対に変えない・消さない**。
- **apps-script/Code.gs**：push しても反映されない。変えたら、オーナーに次の手順を毎回案内する：
  1. Apps Script の「コード.gs」を全部消して、新しい中身を全部貼る（メモ帳で Ctrl+A → Ctrl+C）→ 💾保存
  2. 「デプロイ」→「デプロイを管理」→ ✏️ → バージョン「新バージョン」→「デプロイ」（URL は変わらない）
- 変更のあとは、何をすればいいか（push だけで済むのか、Apps Script の作業がいるのか）を最後に必ず日本語で伝える。

## 確認のしかた
```bash
node tools/dev-server.js            # http://localhost:8765/ （SAMPLE=0 で空データ）
node -e "new Function(require('fs').readFileSync('apps-script/Code.gs','utf8'))"   # Code.gs の構文チェック
```
- 画面の確認はスマホ幅（390px）を基本に、パソコン幅（1100px）も見る。
- Gemini の返事は dev-server のニセモノなので、本番の読み取り精度は確かめられない。そのことはオーナーに正直に伝える。

## 守ること
- **シンプル優先**。商品の情報は「商品・メーカー・値段・ジャンル」だけ。ボタンを増やすより、今ある画面にまとめる。
- 画面の文言は日本語。価格はすべて**税込**。写真入力が主役、手入力は控えめ。
- オーナーはプログラミング初心者。説明は専門用語を避け、手順は画面の日本語表示に合わせて1つずつ。
- **公開リポジトリ**：APIキー・個人情報・実際の値段データをコミットしない（キーはスクリプトプロパティにある）。
- Code.gs に極端に長い1行を作らない（貼り付けで切れたことがある）。最後の行の目印コメントは残す。
- 配布用のファイル名は英語に（Windows の zip 解凍で日本語名が文字化けした）。
- Apps Script の無料枠（実行時間など）を意識し、ポーリング間隔を短くしすぎない。
