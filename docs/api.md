# GraphQL（領地）の確認済みの形

専ブラ（arc-senbura.user.js）がゲームの画面と同じ `/graphql` を直接呼んでいる。introspection はできないので、ここにあるのはサイトのJSと実際の通信から確かめた形。公式の公開APIではない。変わることがある。

- 書き込みは mutation `rev2XXX(data: Rev2XXXInput!)` の形。
- 読み取りの多くは、操作中のキャラの拠点でないと一部が null や0件になる（予算・政策・実績など）。キャラの切り替えは mutation `rev2ChangeCharacter(character_id)`。

## 現行の公式画面と専ブラ v0.9.2 の対応（2026-12-24）

配給の必要量と残り日数は v0.9.4 で公式の係数に合わせた。下の表の v0.9.2 の注意のうち、配給の行は v0.9.4 以降には当てはまらない。

[更新115](https://rev2.reversion.jp/page/updates/115)・[更新117](https://rev2.reversion.jp/page/updates/117)と、公式の領地ページで配信される「政策」画面の表示処理・取得項目を確認した。以下は公式画面が参照する値と、[専ブラ](../arc-senbura.user.js)の計算を区別するためのメモ。ゲーム側の処理順と式は [rules.md](rules.md) にまとめた。

再確認する場合は公式の領地ページから「政策」の配信スクリプトを開き、`expected_daily_flow`、`輸送費の判定`、`portions_per_person` を検索する。[12/24確認時のファイル](https://rev2.reversion.jp/_next/static/chunks/2d2dc2-n4quu0.js) はサイトの更新で名前が変わることがある。

| 項目 | 公式画面の値 | 専ブラ v0.9.2 での注意 |
|---|---|---|
| 配給の必要量 | `policy.ration.portions_per_person` と食料・水ごとの `*_unit_price`、`*_debt` | `rationFactor(level)` は旧式の `Lv × (Lv + 1)`。募集時の増加量も同じ式 |
| 今日の配給 | `ration.items[].ration_resource_amount`・`ration.ration_funds` が配給直前の量・予算。値がない場合は `resource_amount`・`funds`。0は有効 | 配給直前の2項目は未取得。手元の在庫操作には引き続き現在の `resource_amount` を使う |
| 収支の報告 | `policy.last_forecast_at`、`expected_ration`、`expected_ration_with_events`、`expected_daily_flow` | まとめの「公式見込み」は報告時の値。日次の各段階を示す `expected_daily_flow` は未取得 |
| 施設 | `labor.operating_rate`・`labor.aptitudes`、`production_flows[].computed`、`shipping_active` | 人手・生産・輸送を別々に読む。生産は `computed` がなければ `amount` を表示 |
| 輸送 | `shipping_cost_map`、完成状態、施設の範囲、`shipping_active` | `shipCalcM` は全棟が非稼働でも代表を選ぶ場合がある。更新115では非稼働施設は起点・代表にならない |
| 定期取引 | `resources[].policy_buy_rate`・`policy_sell_rate`、使用中の `strategies[].resource_settings` | 手動は `buy_rate`・`sell_rate`。自動売買レートの一覧は在庫ありのみ。未掲載の価格は0とみなさない |

### 公式「今日の見込み」の補填計算

- 安全な資源での配給を終えてから、リスクのある分を計算する。それぞれ繰越、食料庫、所有資源の順。所有資源内は `recommended_rank` の昇順で、順位がない場合は `market_price / base_price` を使う。
- 不足が残る場合は、リスクがなく `buy_rate` と `base_price` が正の品目を比較する。1品で補う量は `ceil(残りの必要価値 / base_price)`、費用は `ceil(数量 × buy_rate / 1000)`。予算内で全量を補える候補のうち費用が最も低いものを使う。全量を補えなければ、予算内で補える価値が最も大きい候補を優先する。
- 食料の補填費を引いた残り予算で水を計算する。補填後の不足の換算値は `ceil(残りの必要価値 / 配給単価)`。この計算は公式画面の見込みに基づく。

### まとめの推計値

- `suggestions` の「手取り/日」は採取場がフル稼働した場合の産出量に立地倍率と定期売値を反映し、追加輸送費を引いた値。同種が隣接する場合は建築前後の輸送費合計の差を使う。イベント補正・雇用費・配給の増減・売却条件は含まない。
- 同じ関数の「建築」は立地補正後の基本予算と全資材を定期買値で評価した合計。手持ち資材の充当や手動での不足分購入を反映した確定額は建築画面で見る。
- `team` の「最安人員」は適性を0.25人分刻みで扱い、比較時だけ1人あたり400の重みを加える。表示額は雇用費。未配属や空き定員も含めた実行可能な最安値は別に調べる。
- `evHit` の「範囲内」は発生地点と施設の占有マスの最短距離を縦横の差の大きい方で求めた推計。実際の効果は施設の産出・公式の見込みと照合する。

## 読み取り
- `GetTerritoryDetail(id)`: 拠点の詳細。ログインなしでも読める部分がある。地図（セル）、施設、人材（cohorts。hungry_count thirsty_count fatigued_count weakened_count あり）、資源、イベント（x y has_location facility_id story_text help_requested can_resolve_other locks_facility）、facility_masters（拠点Lvまでの施設だけ）、cell_types（輸送費・整地コスト）。
  - `support_npc{selected candidates{production_materials} house{facility_instance_id x y} can_change change_unavailable_reason}`
  - `policy{expected_income/expense{min max} days_until_strategy_free forecast_daily_limit strategy_change_cost strategy_free_period_days strategy_change_grace_days_remaining strategies{id name is_active resource_settings} resource_masters{id name}}`（所有者のみ）
  - 配給（公式画面の主な項目） `policy{ration{level portions_per_person population food_unit_price water_unit_price items{resource_id name ration_type is_risky display_order recommended_rank base_price market_price buy_rate resource_amount ration_resource_amount store_amount keep_amount eat_from_resources} funds ration_funds food_debt water_debt food_leftover water_leftover food_risky_leftover water_risky_leftover} expected_ration{food_short water_short food_compensated water_compensated hungry thirsty fatigue risk_persons risk_probability} expected_ration_with_events{同}}`（所有者のみ）
  - 「1日の流れ」の一部は `policy{expected_daily_flow{resource_loss_max start{funds food water} steps{no amounts{funds food water}}}}`。試算の段階番号は [朝8時の処理順](rules.md#1日の処理順) と照合する。
  - `achievement_completion`, `pending_achievement_clears`
- `rev2GetTerritoryAchievements(territory_id, page, status: ALL|UNCLEARED|CLEARED|FAVORITE, condition_type)`: 実績。50件/ページ。操作中キャラの拠点のみ。
- `rev2GetTerritoryAcquisitionMaster(character_id, for_reset)`: 獲得前マスタ（全地形の初期マップ、組織、人材、資源）。ログインが要る。施設は今はLv1分だけ。
- `GetTerritoryEventDetail`, `GetTerritoryEventResolveImpact(mode: PAY|HELP)`: イベントの詳細と解決の差分。

## 書き込み
- `BulkBuildTerritoryFacilities{territory_id, plans[{facility_master_id, x, y, payment: FULL|RESERVED}], rates[{resource_id, buy_rate}]}`
- `DevelopTerritoryCell{territory_id, x, y, cell_type_id, rates}`（整地）
- `DestroyTerritoryFacility{facility_id}`
- `MoveTerritoryFacility{facility_id, x, y}`（戻り値はスカラー。費用は facility_masters.move_cost）
- `AssignTerritoryFacilityCohorts{facility_id, lines[{cohort_id, specialization_id, aptitude, count}]}`（その施設の配属を丸ごと置き換え）
- `TradeTerritoryCohorts{territory_id, lines[{id=未配属の行id, count=新しい人数}], costs[{cohort_id, recruit_cost, dismiss_cost}]}`（募集・退去）
- `TradeTerritoryResources{territory_id, donate, lines[{id, amount=新しい在庫}], rates[{resource_id, buy_rate, sell_rate}]}`（売買・寄付）
- `PayTerritoryEvent{event_id, payments[{type, target_id, inventory_id, amount}], rates, cohort_costs}`（解決）
- `UpdateTerritoryEventHelpRequest{event_id, help_requested, help_comment}`（救援要請）
- `ApplyTerritoryStrategy{territory_id, strategy_id("none"|"new"|既存id), name, resource_settings[全資源分。none なら []], allow_paid}` → 文字列。設定が使用中と違えば、days_until_strategy_free<=0 なら無料、そうでなければ strategy_change_cost。名前だけの変更は無料。allow_paid=false なら課金されない。
- `DeleteTerritoryStrategy{territory_id, strategy_id}`（使用中は不可）
- `ChangeTerritorySupportNpc{territory_id, facility_id(候補id、null=解除)}`（1日1回）
- `PlaceTerritorySupportNpcHouse{territory_id, x, y}`（無料）
- `AcknowledgeTerritoryAchievementClears{territory_id, ids}`, `SetTerritoryAchievementFavorite{territory_id, achievement_id, is_favorite}`
- `rev2UpdateTerritoryRationSettings(data:{territory_id, adjust_store, items[{resource_id, keep_amount, eat_from_resources}]})`（配給の設定）

## 画面のラベルとの対応（定期取引）
- 売: 自動売却／十分確保量 = max_unsellable／売却最低レート = limit_sell_order/1000
- 買: 自動購入／最低確保量 = max_buyable／購入最高レート = limit_buy_order/1000
