# GraphQL（領地）の確認済みの形

専ブラ（arc-senbura.user.js）がゲームの画面と同じ `/graphql` を直接呼んでいる。introspection はできないので、ここにあるのはサイトのJSと実際の通信から確かめた形。公式の公開APIではない。変わることがある。

- 書き込みは mutation `rev2XXX(data: Rev2XXXInput!)` の形。
- 読み取りの多くは、操作中のキャラの拠点でないと一部が null や0件になる（予算・政策・実績など）。キャラの切り替えは mutation `rev2ChangeCharacter(character_id)`。

## 読み取り
- `GetTerritoryDetail(id)`: 拠点の詳細。ログインなしでも読める部分がある。地図（セル）、施設、人材（cohorts。hungry_count thirsty_count fatigued_count weakened_count あり）、資源、イベント（x y has_location facility_id story_text help_requested can_resolve_other locks_facility）、facility_masters（拠点Lvまでの施設だけ）、cell_types（輸送費・整地コスト）。
  - `support_npc{selected candidates{production_materials} house{facility_instance_id x y} can_change change_unavailable_reason}`
  - `policy{expected_income/expense{min max} days_until_strategy_free forecast_daily_limit strategy_change_cost strategy_free_period_days strategy_change_grace_days_remaining strategies{id name is_active resource_settings} resource_masters{id name}}`（所有者のみ）
  - 配給: `policy{ration{level population food_unit_price water_unit_price items{resource_id name ration_type(FOOD|WATER) is_risky display_order recommended_rank base_price market_price buy_rate resource_amount store_amount keep_amount eat_from_resources} funds food_debt water_debt food_leftover water_leftover food_risky_leftover water_risky_leftover} expected_ration{food_short water_short food_compensated water_compensated hungry thirsty fatigue risk_persons risk_probability} expected_ration_with_events{同}}`（所有者のみ）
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

## アイテムで置く施設（市長公邸など、12/24確認）
- 建築できない施設は `facility_masters.can_buy=false`（市長公邸、NPCハウス）。アイテムを持っていても false のまま。`BulkBuild` で送ると「建築できない施設です」になる。
- 一覧: `rev2ShopGetMyList(character_id: String!, input: Rev2ShopMySearchConditionInput!, page: Int!){max_count items{id name use_type use_param unusable_reason is_item_locked master{id}}}`。消耗品ほかは `input.category="OTHERS"`（ほかの検索条件も省かずに送っている。形は専ブラの `fetchFacilityItems`）。
  - 施設のアイテムは `use_type="gain_t_facility"`、`use_param`=施設マスタid。
  - `max_count` はページ数。page は1から。最後を超えたページを頼むと、中身の一部が重なって返る。
  - 操作中のキャラの分だけ。ほかのキャラは「キャラクター選択が正しくありません。」。
- 使う: mutation `UseItem($data: Rev2UseItemInput!){rev2UseItem(data:$data)}`、`{character_id, item_id, params:[x, y]}`（x, y は文字列）→ 文字列。費用なしで即完成。アイテムは無くなる。
- 公式の画面は置く前に `rev2GetTerritoryFacilityForItemGain(character_id, item_id){id name size}` も読む。

## 画面のラベルとの対応（定期取引）
- 売: 自動売却／十分確保量 = max_unsellable／売却最低レート = limit_sell_order/1000
- 買: 自動購入／最低確保量 = max_buyable／購入最高レート = limit_buy_order/1000
