# docs（AI向けの資料）

rev2 の領地（A.R.C.）について、AI（Claude・Codex・ChatGPT など）に相談するときの前提資料。キャラや拠点ごとのデータは置かない。今の相場や今の地図は、相談のたびにプレイヤーが専ブラの「まとめ」で渡す。

| ファイル | 中身 |
|-|-|
| [rules.md](rules.md) | ゲームのしくみ（輸送費・コンバイン・稼働率・売買・イベント・配給など）。まずこれ |
| [planning-checklist.md](planning-checklist.md) | 建築・雇用の案を出す前の確認 |
| [reference.md](reference.md) | 数値の早見表: 人材の適性と雇用費、組織の倍率、全施設（Lv2含む）、地形の輸送費と整地コスト、資源の初日の値段 |
| [npcs.md](npcs.md) | サポートNPCの一覧と生産・消費 |
| [terrains/](terrains/README.md) | 全25地形の初期マップ（文字の地図） |
| [events.md](events.md) | 見たことのあるイベント |
| [api.md](api.md) | GraphQL の確認済みの形（専ブラの開発用） |
| data/ | 機械で読む用: `terrains.json`（初期マップ）、`facility_master_2026-12-13.json`（施設とNPCの生データ。資源は resource_id） |
| tools/ | 上の生成スクリプト（元データはログインが要るので、リポジトリには入れていない） |

このフォルダは `.gitattributes` の `export-ignore` で、GitHub の「Download ZIP」に入らない。
