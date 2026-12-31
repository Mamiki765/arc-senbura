# docs（AI向けの資料）

rev2 の領地（A.R.C.）について、AI（Claude・Codex・ChatGPT など）に相談するときの前提資料。キャラや拠点ごとのデータは置かない。今の相場や今の地図は、相談のたびにプレイヤーが専ブラの「まとめ」で渡す。

**[現行仕様と確認元（2026-12-31）](rules.md)** から読む。ゲームの変更と専ブラの対応には時差がある。特に v0.9.2 以前の配給計算（v0.9.4 で修正）と、非稼働施設を含むコンバインの見積もりには注意する。

| ファイル | 中身 |
|-|-|
| [rules.md](rules.md) | ゲームのしくみ（輸送費・コンバイン・稼働率・売買・イベント・配給など）。まずこれ |
| [planning-checklist.md](planning-checklist.md) | 建築・雇用の案を出す前の確認 |
| [reference.md](reference.md) | 人材・組織・施設・地形・資源の数値。取得日以降の変更と未確認箇所も記載 |
| [npcs.md](npcs.md) | サポートNPCの一覧と生産・消費 |
| [terrains/](terrains/README.md) | 全25地形の初期マップ（文字の地図） |
| [events.md](events.md) | 見たことのあるイベント |
| [api.md](api.md) | GraphQL の確認済みの形（専ブラの開発用） |
| data/ | 取得時点の記録。`terrains.json` の初期予算、`facility_master_2026-12-13.json` の司令部や橋などには変更前の値が含まれる |
| tools/ | 上の生成スクリプト（元データはログインが要るので、リポジトリには入れていない） |

このフォルダは `.gitattributes` の `export-ignore` で、GitHub の「Download ZIP」に入らない。
