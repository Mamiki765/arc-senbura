# AGENTS.md

このリポジトリは、PBW「rev2」の領地システム（人類圏新拠点《A.R.C.》）用の非公式ユーザースクリプト「A.R.C. 専ブラ」と、AI向けの資料（`docs/`）を置いている。日本語で答えること。

## 読む順
1. [docs/rules.md](docs/rules.md) … ゲームのしくみ。相談でも開発でもまず読む。
2. [docs/planning-checklist.md](docs/planning-checklist.md) … 建築・雇用の案を出す前に毎回確かめる。
3. 必要に応じて:
   - 数値 → [docs/reference.md](docs/reference.md)（施設・人材・組織・地形・資源の初日の値段）
   - サポートNPC → [docs/npcs.md](docs/npcs.md)
   - 初期の地図 → [docs/terrains/](docs/terrains/README.md)
   - イベント → [docs/events.md](docs/events.md)
   - 専ブラの開発 → [docs/api.md](docs/api.md) と `arc-senbura.user.js`

## 領地の相談を受けるとき
- 今の地図・施設・人員・在庫・予算・相場・イベントは、専ブラの「…」→「まとめ」で拠点ごとの取得日時を見て、最新の実測値を使う。未取得や `null` は不明として扱う。
- まとめの「ルール」行・建築候補・配給の必要量は専ブラの計算を含む。バージョンと [現行仕様](docs/rules.md) を照合し、食い違いがあれば明記する。特に v0.9.2 以前の配給は旧式（v0.9.4 で修正）。更新後の判断には公式の「政策」→「1日の流れ（見込み）」と「配給」を優先する。
- 仕様は頻繁に変わる。docs の日付より新しいアップデートがありそうなら、そう断ってから答える。
- 案は「今日やること」を順に、費用と残り予算つきで。座標は (x, y)、左上が (0, 0)。

## 専ブラ（arc-senbura.user.js）を直すとき
- 1ファイルのユーザースクリプト。ビルドなし、依存なし。
- 直したら `// @version` を上げ、README.md の使い方も合わせる。
- `main` の `arc-senbura.user.js` は Tampermonkey の自動更新先（@updateURL）なので、壊れたまま main に置かない。
- 書き込み（建築・売買・雇用など）は、必ず内容と費用を確認ダイアログで見せて、OK のときだけ実行する。ダイアログは自前の `ask()` を使う（iPhone で confirm/prompt が出ないため）。
- データはブラウザの localStorage だけに置き、外部へ送らない。

## 置かないもの
- キャラ名・拠点名・拠点ID・キャラの今の地図や在庫などのキャラのデータ。このリポジトリは公開されている。
- ログイン情報やCookie。

## docs の作り直し
`docs/tools/` のスクリプトで作る。元データ（獲得前マスタ）はログインが要るのでリポジトリには入れていない。
- `python3 docs/tools/gen_terrains.py <獲得前マスタ.json>` → docs/terrains/、docs/data/terrains.json
- `python3 docs/tools/gen_npcs.py docs/data/facility_master_*.json <獲得前マスタ.json>` → docs/npcs.md
- docs/reference.md・rules.md・events.md・api.md は手で直す。
