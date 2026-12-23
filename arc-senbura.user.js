// ==UserScript==
// @name         A.R.C. 専ブラ
// @namespace    arc-senbura
// @version      0.9.3
// @description  rev2の領地を「左に正方形の地図・右に操作パネル」で操作する。書き込みは毎回確認してから。
// @match        https://rev2.reversion.jp/*
// @homepageURL  https://github.com/Mamiki765/arc-senbura
// @updateURL    https://raw.githubusercontent.com/Mamiki765/arc-senbura/main/arc-senbura.user.js
// @downloadURL  https://raw.githubusercontent.com/Mamiki765/arc-senbura/main/arc-senbura.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(function(){
'use strict';
if(window.__arcSenbura)return;window.__arcSenbura=1;

// ---------- API ----------
async function gql(op,query,variables){
  const r=await fetch('/graphql?opname='+op,{method:'POST',credentials:'include',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({operationName:op,variables,query})});
  const j=await r.json().catch(()=>null);
  if(!j)throw new Error('通信エラー '+r.status);
  if(j.errors&&j.errors.length)throw new Error(j.errors.map(e=>e.message).join(' / '));
  return j.data;
}
// 通常表示と「まとめ」で同じ配給・定期取引の項目を読む。
const RATION_FIELDS=`ration{level population food_unit_price water_unit_price items{resource_id name ration_type is_risky display_order recommended_rank base_price market_price buy_rate resource_amount store_amount keep_amount eat_from_resources} funds food_debt water_debt food_leftover water_leftover food_risky_leftover water_risky_leftover}
   expected_ration{food_short water_short food_compensated water_compensated hungry thirsty fatigue risk_persons risk_probability} expected_ration_with_events{food_short water_short food_compensated water_compensated hungry thirsty fatigue risk_persons risk_probability}`;
const STRATEGIES=`strategies{id name is_active resource_settings{resource_id auto_sell max_unsellable limit_sell_order auto_buy max_buyable limit_buy_order}}`;
const DQ=`query GetTerritoryDetail($id: ID!){rev2GetTerritoryDetail(id:$id){
 id name level exp next_level_required_exp funds contribution is_owner population housing_capacity
 character{character_id name} organization{name cohort_price_ratios{id price_ratio}}
 terrain{name map_width map_height map_cells}
 cell_types{id name color shipping_cost develop_costs{to_cell_type_id cost}}
 facility_masters{id name move_cost category_id size prerequisite_area_level max_placeable_count max_count_in_account account_placed_count can_destroy base_build_cost base_destroy_cost gain_exp base_population_capacity effect_text required_workers{aptitude label count} building_materials{resource_id amount} production_materials{resource_id amount} location_conditions{cell_type_id acceptable building_cost_ratio production_ratio} allowed_cell_type_ids remodel_target_ids can_buy}
 facility_categories{id name}
 facilities{id facility_id name x y size level is_building shipping_active days_until_removable image_url tile_id tile_source_type is_specializing
   cohorts{id cohort_id specialization_id name count facility_id aptitude aptitudes{aptitude label value}}
   required_workers{aptitude label count}
   labor{operating_rate aptitudes{aptitude label required effective percent}}
   production_flows{resource_id name amount computed}
   building_materials{resource_id name required_amount paid_amount}}
 cohorts{id cohort_id specialization_id facility_id aptitude name count hungry_count thirsty_count fatigued_count weakened_count can_recruit can_dismiss recruit_cost dismiss_cost aptitudes{aptitude label value}}
 resources{id resource_id specialization_id name amount can_buy market_price buy_rate sell_rate policy_buy_rate policy_sell_rate}
 events{id name story_text effect_text remain_turn x y has_location importance can_resolve_self can_resolve_other help_requested cost_summary locks_facility}
 shipping_cost_map max_shipping_cost
 support_npc{selected{id name description effect_text effect_range production_materials{resource_id name amount}} candidates{id name description effect_text effect_range production_materials{resource_id name amount}} house{facility_instance_id x y} can_change change_unavailable_reason next_changeable_tick}
 policy{strategy_change_cost strategy_free_tick days_until_strategy_free strategy_free_period_days strategy_change_grace_days_remaining ${STRATEGIES} resource_masters{id name current_amount}
   ${RATION_FIELDS}}
 achievement_completion{cleared total cleared_hidden} pending_achievement_clears{id achievement_id name condition_text reward_text clear_comment rank}}}`;
const remodelImpact=(facility_id,to)=>gql('GetTerritoryFacilityRemodelImpact','query GetTerritoryFacilityRemodelImpact($facility_id: ID!, $to_facility_master_id: ID!){rev2GetTerritoryFacilityRemodelImpact(facility_id:$facility_id,to_facility_master_id:$to_facility_master_id){is_special_route production_deltas{resource_id name before after delta} affect_changes{facility_id facility_name item_key item_label before after} costs{resource_id name required owned is_funds can_buy} exp_before exp_after level_before level_after population_capacity_before population_capacity_after resident_count}}',{facility_id:String(facility_id),to_facility_master_id:String(to)}).then(d=>d.rev2GetTerritoryFacilityRemodelImpact);
const fetchDetail=id=>gql('GetTerritoryDetail',DQ,{id:String(id)}).then(d=>d.rev2GetTerritoryDetail);
let charDirty=false;
const changeChar=cid=>{charDirty=true;return gql0(cid).then(r=>{addMyChar(cid);return r})};
const gql0=cid=>gql('updateLastActiveCharacter','mutation updateLastActiveCharacter($character_id: String!) {\n  rev2ChangeCharacter(character_id: $character_id)\n}',{character_id:cid});
const M={
  bulkBuild:data=>gql('Rev2BulkBuildTerritoryFacilities','mutation Rev2BulkBuildTerritoryFacilities($data: Rev2BulkBuildTerritoryFacilitiesInput!) { rev2BulkBuildTerritoryFacilities(data: $data) { message level_up_message built_count reserved_count } }',{data}).then(d=>{const r=d.rev2BulkBuildTerritoryFacilities;return [r.message,r.level_up_message].filter(Boolean).join(' ')}),
  move:data=>gql('Rev2MoveTerritoryFacility','mutation Rev2MoveTerritoryFacility($data: Rev2MoveTerritoryFacilityInput!) { rev2MoveTerritoryFacility(data: $data) }',{data}).then(d=>d.rev2MoveTerritoryFacility),
  destroy:data=>gql('Rev2DestroyTerritoryFacility','mutation Rev2DestroyTerritoryFacility($data: Rev2DestroyTerritoryFacilityInput!) { rev2DestroyTerritoryFacility(data: $data) { message level_change_message } }',{data}).then(d=>{const r=d.rev2DestroyTerritoryFacility;return [r.message,r.level_change_message].filter(Boolean).join(' ')}),
  develop:data=>gql('Rev2DevelopTerritoryCell','mutation Rev2DevelopTerritoryCell($data: Rev2DevelopTerritoryCellInput!) { rev2DevelopTerritoryCell(data: $data) }',{data}).then(d=>d.rev2DevelopTerritoryCell),
  assign:data=>gql('Rev2AssignTerritoryFacilityCohorts','mutation Rev2AssignTerritoryFacilityCohorts($data: Rev2AssignTerritoryFacilityCohortsInput!) { rev2AssignTerritoryFacilityCohorts(data: $data) }',{data}).then(d=>d.rev2AssignTerritoryFacilityCohorts),
  cohorts:data=>gql('Rev2TradeTerritoryCohorts','mutation Rev2TradeTerritoryCohorts($data: Rev2TradeTerritoryCohortsInput!) { rev2TradeTerritoryCohorts(data: $data) }',{data}).then(d=>d.rev2TradeTerritoryCohorts),
  remodel:data=>gql('Rev2RemodelTerritoryFacility','mutation Rev2RemodelTerritoryFacility($data: Rev2RemodelTerritoryFacilityInput!) { rev2RemodelTerritoryFacility(data: $data) { message level_change_message } }',{data}).then(d=>{const r=d.rev2RemodelTerritoryFacility;return [r.message,r.level_change_message].filter(Boolean).join(' ')}),
  resources:data=>gql('Rev2TradeTerritoryResources','mutation Rev2TradeTerritoryResources($data: Rev2TradeTerritoryResourcesInput!) { rev2TradeTerritoryResources(data: $data) }',{data}).then(d=>d.rev2TradeTerritoryResources),
  useItem:data=>gql('UseItem','mutation UseItem($data: Rev2UseItemInput!) { rev2UseItem(data: $data) }',{data}).then(d=>d.rev2UseItem),
};
// 施設を置くアイテム（キャラシートの「アイテム＞消耗品ほか」、使うと置ける）。操作中のキャラの分だけ読める。
// 最後のページを超えると中身が重なって返るので、max_count（ページ数）までで止める。
async function fetchFacilityItems(cid){
  const input={category:'OTHERS',rarity:[],slot:[],range:[],element:[],orders:[],is_collected:null,name:'',description:'',effect:'',is_marked:null,is_locked:null,has_use_effect:null,trade_restriction_mode:null,trade_restrictions:[],trade_restriction_include_attached:false,sell_price_min:null,sell_price_max:null};
  const q='query ShopGetMyList($character_id: String!, $input: Rev2ShopMySearchConditionInput!, $page: Int!){rev2ShopGetMyList(character_id:$character_id,input:$input,page:$page){max_count items{id name use_type use_param unusable_reason is_item_locked}}}';
  const all=new Map();
  for(let page=1,last=1;page<=last&&page<=30;page++){
    const l=(await gql('ShopGetMyList',q,{character_id:cid,input,page})).rev2ShopGetMyList;
    last=l?.max_count||1;
    for(const i of l?.items||[])if(i.use_type==='gain_t_facility')all.set(String(i.id),i);
  }
  return [...all.values()];
}

// ---------- 状態 ----------
const LS={get:(k,d)=>{try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
let ids=LS.get('arc-board-ids',[]);               // 領地ボードと共有
let names=LS.get('arc-senbura-names',{});
let active=(()=>{try{return localStorage.getItem('arc-board-active')||''}catch(e){return ''}})();
const setActive=c=>{active=c;try{localStorage.setItem('arc-board-active',c)}catch(e){}};
let autoSwitch=LS.get('arc-senbura-autoswitch',true);
// 自分のキャラ（この中のキャラの領地は開くと自動でタブに追加）。操作キャラの領地（is_owner）とキャラ切替に成功したキャラを覚える
const MYCHARS_SEED=[];
let myChars=new Set([...MYCHARS_SEED,...LS.get('arc-senbura-mychars',[])]);
const addMyChar=c=>{if(c&&!myChars.has(c)){myChars.add(c);LS.set('arc-senbura-mychars',[...myChars])}};
// 実績報酬でしか置けない施設（例：市長公邸）。実績一覧の報酬文から拾って覚える
let rewardFac=LS.get('arc-senbura-rewardfac',{'市長公邸':'住宅地建設中'});
let cur=null,d=null,sel=null,tab='cell',showShip=false,busy=false;
let imgMode=LS.get('arc-senbura-imgmode',false);const imgCache={};
function imgOf(u){if(!u)return null;let im=imgCache[u];if(!im){im=imgCache[u]=new Image();im.onload=()=>draw();im.src=u}return im.complete&&im.naturalWidth?im:null}
let view={x:0,y:0,cs:0}; // 左上のマス座標と1マスのpx
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>(n==null||isNaN(n))?'-':Math.round(n).toLocaleString('ja-JP');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// ---------- 画面 ----------
const host=document.createElement('div');document.body.appendChild(host);
const R=host.attachShadow({mode:'open'});
R.innerHTML=`<style>
:host{all:initial}
*{box-sizing:border-box;min-width:0}
#goTerr{position:fixed;right:16px;bottom:66px;z-index:2147483000;font:600 14px system-ui,sans-serif;padding:10px 14px;border-radius:999px;border:0;background:#c8442b;color:#fff;box-shadow:0 2px 10px #0005;cursor:pointer}
#open{position:fixed;right:16px;bottom:16px;z-index:2147483000;font:600 14px system-ui,sans-serif;padding:10px 14px;border-radius:999px;border:0;background:#1d3a2e;color:#fff;box-shadow:0 2px 10px #0005;cursor:pointer}
#app{position:fixed;inset:0;z-index:2147483001;display:none;grid-template-rows:auto 1fr;background:#0f1a15;color:#e6efe9;font:14px/1.5 "Zen Kaku Gothic New","Hiragino Sans","Yu Gothic UI",system-ui,sans-serif}
#app.on{display:grid}
header{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid #2a3d33;background:#13221b}
header .t{font-weight:700;margin-right:6px}
button{font:inherit;color:inherit;background:#1f3329;border:1px solid #35503f;border-radius:7px;padding:4px 10px;cursor:pointer;min-height:30px}
button:hover{background:#29443a}button:disabled{opacity:.5;cursor:default}
button.on{background:#c8442b;border-color:#c8442b;color:#fff}
button.expc{background:#3a2a4f;border-color:#6a4f8f}button.expc.on{background:#8a4fc8;border-color:#8a4fc8}
button.go{background:#2b7a4b;border-color:#2b7a4b;color:#fff}button.ng{background:#7a2b2b;border-color:#a33}
.stat{color:#9db2a7;font-size:13px;margin-left:auto;white-space:nowrap}
.stat b{color:#e6efe9}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,440px);min-height:0}
#left{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:8px;min-height:0;overflow:hidden}
#mapbox{position:relative;width:300px;height:300px}
canvas{display:block;width:100%;height:100%;border-radius:6px;cursor:crosshair;touch-action:none;background:#000}
#toast{position:fixed;right:16px;bottom:16px;z-index:2147483100;display:flex;flex-direction:column;gap:8px;max-width:360px}
#toast .t{background:#1d3a2e;border:2px solid #5fd39a;border-radius:10px;padding:10px 12px;box-shadow:0 4px 16px #000a;font-size:13px;animation:tin .25s ease-out}
#toast .t b{color:#fff}@keyframes tin{from{transform:translateY(20px);opacity:0}}
#moremenu{display:none;position:absolute;top:34px;left:0;z-index:20;min-width:260px;background:#13221b;border:1px solid #35503f;border-radius:8px;padding:6px;box-shadow:0 4px 16px #000a}
#moremenu button{display:block;width:100%;text-align:left;margin:3px 0}
#copybox{position:fixed;inset:0;z-index:2147483100;display:none;align-items:center;justify-content:center;background:#0008}
#copybox .in{background:#13221b;border:1px solid #35503f;border-radius:10px;padding:12px;width:min(720px,92vw);display:flex;flex-direction:column;gap:8px}
#copybox textarea{width:100%;height:50vh;font:12px monospace;color:inherit;background:#0f1a15;border:1px solid #35503f;border-radius:6px}
.dlgbg{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px}
.dlg{background:#16251e;border:1px solid #35503f;border-radius:10px;padding:14px;max-width:520px;width:100%;max-height:85vh;overflow:auto;color:#e8efe9;font-size:14px}
.dlgt{white-space:pre-wrap;line-height:1.5;margin-bottom:10px}
.dlgi{width:100%;box-sizing:border-box;font-size:16px;padding:8px;margin-bottom:10px;background:#0e1713;color:#fff;border:1px solid #35503f;border-radius:6px}
.dlgb{display:flex;gap:8px;justify-content:flex-end}.dlgb button{min-height:36px;padding:0 14px}
#tip{position:absolute;z-index:5;pointer-events:none;display:none;max-width:280px;background:rgba(16,28,22,.95);border:1px solid #35503f;border-radius:8px;padding:6px 8px;font-size:12px;line-height:1.45;color:#e6efe9;box-shadow:0 2px 8px #0008}
#tip b{color:#fff}#tip .sub{font-size:11px}
#hover{position:absolute;left:8px;right:8px;bottom:8px;pointer-events:none;font-size:13px;color:#fff;text-shadow:0 1px 2px #000,0 0 4px #000}
#zoom{position:absolute;right:16px;top:16px;display:flex;flex-direction:column;gap:4px}
#wbar{display:none}
@media (min-width:901px){#wipeb{display:none}}
#mapbox.wipe{position:fixed;z-index:30;background:#0f1a15;border:1px solid #35503f;border-radius:8px;box-shadow:0 4px 18px #000c;overflow:hidden}
#mapbox.wipe #wbar{display:flex;align-items:center;gap:6px;height:32px;padding:0 6px;background:#1d3a2e;touch-action:none;cursor:move;font-size:13px;user-select:none;-webkit-user-select:none}
#mapbox.wipe #wbar .wh{opacity:.8}#mapbox.wipe #wtitle{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#mapbox.wipe #wbar button{min-height:26px;padding:0 8px}
#mapbox.wipe canvas{height:calc(100% - 32px);border-radius:0}
#mapbox.wipe #zoom{top:40px;right:6px;transform:scale(.85);transform-origin:top right}
#mapbox.wipe.ws0 #zoom{display:none}
#mapbox.wipe #hover{display:none}
#zoom button{width:36px;padding:0}
aside{border-left:1px solid #2a3d33;display:grid;grid-template-rows:auto 1fr auto;min-height:0;background:#13221b}
nav{display:flex;gap:4px;padding:6px;border-bottom:1px solid #2a3d33;flex-wrap:wrap}
#pane{overflow:auto;padding:10px 12px}
#msg{padding:6px 12px;border-top:1px solid #2a3d33;font-size:13px;min-height:32px;color:#f0c27a;white-space:pre-wrap}
h3{margin:12px 0 6px;font-size:15px}h3:first-child{margin-top:0}
.sub{color:#9db2a7;font-size:12px}
table{border-collapse:collapse;width:100%;font-size:13px;color:inherit}
td,th{padding:3px 4px;border-bottom:1px solid #22362c;text-align:left;vertical-align:top}
th{color:#9db2a7;font-weight:500}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.bad{color:#ff8a72}.good{color:#5fd39a}
.card{border:1px solid #2a3d33;border-radius:8px;padding:8px;margin:6px 0;background:#16251e}
.card .row{display:flex;gap:6px;align-items:center;justify-content:space-between}
.ratList{border-block:1px solid #35503f}
.ratItem{padding:8px 0;font-size:13px}
.ratItem+.ratItem{border-top:1px solid #2a3d33}
.ratSet,.ratSave{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px}
.ratSet label{display:inline-flex;align-items:center;gap:5px;min-height:36px;cursor:pointer}
.ratSet input[type=checkbox]{width:18px;height:18px;margin:0;accent-color:#2b9960}
.ratSet input[type=number]{width:72px}
.ratSave{margin:8px 0}
input[type=number],select{font:inherit;color:inherit;background:#0f1a15;border:1px solid #35503f;border-radius:6px;padding:3px 6px;width:80px}
select{width:auto;max-width:100%}
.qty{display:inline-flex;align-items:center;gap:2px}.qty button{min-height:26px;padding:0 8px}
.chip{display:inline-block;font-size:11px;padding:0 6px;border-radius:6px;border:1px solid #35503f;margin:1px}
details summary{cursor:pointer}
@media (max-width:900px){main{grid-template-columns:1fr;grid-template-rows:auto auto;overflow:auto;-webkit-overflow-scrolling:touch}#left{height:auto}aside{border-left:0;display:block;min-height:auto}#pane{overflow:visible}}
</style>
<button id="open" title="領地の専ブラを開く（Alt+A）">専ブラ</button><button id="goTerr" style="display:none"></button>
<div id="toast"></div>
<div id="copybox"><div class="in"><b>まとめ</b><textarea readonly></textarea><div style="text-align:right"><button class="go" data-cbcopy>コピー</button> <button data-cbclose>閉じる</button></div></div></div>
<div id="app">
 <header><span class="t">A.R.C. 専ブラ</span><span id="tabs"></span>
  <label class="sub" title="拠点タブを押したとき、そのキャラを操作キャラに切り替える（予算などが正しく見えるようになります）"><input type="checkbox" id="auto"> タブでキャラも切替</label>
  <button id="reload" title="再読み込み">↻</button><button id="official" title="公式の領地ページを開く">公式</button><span style="position:relative"><button id="more" title="まとめのコピーなど">…</button><div id="moremenu"><div class="sub" style="padding:2px 8px">まとめをコピー（相談用テキスト）</div><button data-sum="brief">全拠点のまとめ（概要）</button><button data-sum="full">全拠点のまとめ（詳細）</button><button data-sum="one">この拠点だけ（詳細）</button><label class="sub" style="display:block;padding:4px 8px"><input type="checkbox" id="sumsw"> キャラを切り替えて予算・実績まで読む（最後に元のキャラへ戻す）</label><div class="sub" style="padding:2px 8px">押すと全拠点を読み直してから作ります。チェックなしなら読み取りのみで、操作キャラ以外の予算は前回値になります。</div></div></span><button id="close" title="閉じる（Esc）">✕</button>
  <span class="stat" id="stat"></span></header>
 <main>
  <section id="left"><div id="mapbox"><div id="wbar"><span class="wh">≡</span><span id="wtitle">地図</span><button id="wsize" title="大きさを切り替え">⤢</button><button id="wback" title="元の位置に戻す">↩</button></div><canvas id="map"></canvas><div id="zoom"><button data-z="1.4">＋</button><button data-z="0.7">－</button><button id="home" title="司令部へ">⌂</button><button id="ship" title="輸送コストを表示">¥</button><button id="imgm" title="施設を画像で表示（特殊化した見た目も出る）">🖼</button><button id="wipeb" title="スクロールしたら地図を小窓（ワイプ）で表示（スマホ幅のとき）">▣</button></div><div id="hover"></div><div id="tip"></div></div></section>
  <aside><nav id="nav"></nav><div id="pane"></div><div id="msg"></div></aside>
 </main>
</div>`;
const $=s=>R.querySelector(s);
const app=$('#app');
const msg=(t,err)=>{$('#msg').textContent=t||'';$('#msg').style.color=err?'#ff8a72':'#f0c27a'};

// ---------- 読み込み ----------
// 戦略名は任意。非操作キャラの空データは「自動売買なし」と区別する。
function policyReady(t){
  const p=t?.policy;
  return t?.is_owner!==false&&Array.isArray(p?.strategies)&&Array.isArray(p.resource_masters)&&p.resource_masters.length>0&&
    p.strategies.every(s=>s?.id!=null&&s.is_active!=null&&Array.isArray(s.resource_settings));
}
function strategyTitle(s){return s?(s.name?.trim()||'名前なしの戦略'):'自動売買なし'}
async function load(id,{switchChar,keepMsg}={}){
  const target=String(id),prev=$('#msg').textContent;
  const read=async()=>{
    const t=await fetchDetail(target);
    if(!t||String(t.id)!==target)throw new Error('拠点の取得結果が一致しません');
    return t;
  };
  // 通信中は前の拠点とその編集内容を組で保持し、成功したときだけ入れ替える。
  busy=true;$('#pane').inert=true;if(!keepMsg)msg('読み込み中…');
  try{
    let t=await read();
    const cid=t.character?.character_id;
    const switching=switchChar&&cid&&(cid!==active||t.is_owner===false||!t.policy);
    if(switching){
      await changeChar(cid);setActive(cid);await sleep(400);t=await read();
    }
    // 切替反映前に戦略が空で返ることを考慮し、読み取りだけを一度再試行する。
    if((switching||(tab==='pol'&&(t.is_owner===true||cid===active)))&&
       (!policyReady(t)||!t.policy.strategies.some(s=>s.is_active))){
      await sleep(450);t=await read();
    }
    if(cid&&t.character?.character_id!==cid)throw new Error('キャラが一致しません');
    if(t.is_owner===true&&cid&&policyReady(t))setActive(cid);
    if(cur!==target){moveMode=null;sel=null}
    cur=target;d=t;d.__ts=Date.now();
    names[target]={name:t.name,char:t.character?.name,cid,expc:t.contribution==null};
    LS.set('arc-senbura-names',names);setTimeout(()=>trackEvents(target,t),0);loadFacilityItems();
    if(!view.init||view.id!==target){centerHQ();view.id=target;view.init=1}
    if(keepMsg)msg(prev);else msg(isHidden()?'このキャラは操作キャラではないので、予算・人材・資源が隠れています。上の「タブでキャラも切替」をオンにするか、操作時に自動で切り替えます。':'');
    return true;
  }catch(e){
    if(!d)cur=target;
    msg('読み込み失敗: '+e.message+(d?'（前の表示を維持しています）':''),1);
    return false;
  }finally{busy=false;$('#pane').inert=false;renderAll()}
}
// 拠点を読むたびに裏で読み直す。地図の操作は待たせない。
let facItems=null;
async function loadFacilityItems(){
  const cid=d?.character?.character_id;
  if(!cid||cid!==active){facItems=null;return}
  const me=facItems={cid,list:facItems?.cid===cid?facItems.list:null,err:''};
  try{me.list=await fetchFacilityItems(cid)}catch(e){me.list=null;me.err=e.message}
  if(facItems===me&&tab==='cell'&&sel&&!occ().has(sel.y*W()+sel.x))renderSide();
}
const isHidden=()=>d&&d.character?.character_id!==active&&!(d.funds>0);
async function ensureOwner(){
  const cid=d?.character?.character_id;if(!cid||cid===active)return;
  await changeChar(cid);setActive(cid);await sleep(400);
}
// 確認・入力（スマホのユーザースクリプトでは confirm/prompt が出ないことがあるので自前の窓で）
function ask(text,opt={}){return new Promise(res=>{const bg=document.createElement('div');bg.className='dlgbg';
  const hasIn=opt.input!==undefined;
  bg.innerHTML=`<div class="dlg"><div class="dlgt"></div>${hasIn?'<input class="dlgi" type="text" inputmode="text">':''}<div class="dlgb"><button class="dlgno">キャンセル</button><button class="go dlgok">OK</button></div></div>`;
  bg.querySelector('.dlgt').textContent=text;const inp=bg.querySelector('.dlgi');if(inp)inp.value=opt.input??'';
  const done=v=>{bg.remove();res(v)};
  bg.querySelector('.dlgno').onclick=()=>done(hasIn?null:false);bg.querySelector('.dlgok').onclick=()=>done(hasIn?inp.value:true);
  bg.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')done(hasIn?null:false);if(e.key==='Enter'&&inp)done(inp.value)});
  R.appendChild(bg);setTimeout(()=>(inp||bg.querySelector('.dlgok')).focus(),30)})}
function toast(html,ms=12000){const el=document.createElement('div');el.className='t';el.innerHTML=html+'<div style="text-align:right;margin-top:6px"><button>閉じる</button></div>';el.querySelector('button').onclick=()=>el.remove();$('#toast').prepend(el);setTimeout(()=>el.remove(),ms)}
function newAchToast(before){const now=d?.pending_achievement_clears||[];const fresh=now.filter(p=>!before.has(p.id));if(!fresh.length)return;
  toast(`<b>🏆 実績を獲得しました！</b>${fresh.map(p=>`<div style="margin-top:4px"><b>${esc(p.name)}</b><div class="good">${esc(p.reward_text)}</div></div>`).join('')}<div class="sub" style="margin-top:6px">報酬はもう入っています。公式の演出は、専ブラを閉じてページを更新すると見られます（実績タブの「確認した」で既読にもできます）。</div>`)}
async function act(label,fn){
  if(busy)return;busy=true;msg(label+' 実行中…');
  try{await ensureOwner();const before=new Set((d?.pending_achievement_clears||[]).map(p=>p.id));const r=await fn();msg((r||'完了しました')+'（'+label+'）');await sleep(300);const keep={...view};await load(cur,{keepMsg:true});view=keep;draw();newAchToast(before)}
  catch(e){msg(label+'に失敗: '+e.message,1)}
  busy=false;
}

// ---------- 計算 ----------
const W=()=>d?.terrain?.map_width||64,H=()=>d?.terrain?.map_height||64;
const ctOf=id=>d.cell_types.find(c=>String(c.id)===String(id));
const cellT=(x,y)=>d.terrain.map_cells[y*W()+x];
const fmOf=id=>d.facility_masters.find(m=>String(m.id)===String(id));
const resOf=rid=>d.resources.find(r=>String(r.resource_id)===String(rid));

// ---------- 輸送費とコンバイン（公式画面と同じ計算） ----------
// 施設の輸送費 = 施設に上下左右で接するマスの shipping_cost_map の最小値（自分のマスが0なら0）。
// 同じ施設が上下左右でつながる（完成済み）と1つのコンバイン。代表（稼働中で一番安い）は塊の最安値を払い、
// 残りは高い順に k番目の値が k×15 を超える間だけ 15,30,45… を払う（超えなければ元の値）。
function baseShip(x,y,size){return d.shipping_cost_map?baseShipM(d.shipping_cost_map,W(),H(),x,y,size):null}
function baseShipM(m,w,h,x,y,size){if(x>=0&&y>=0&&x<w&&y<h&&(m[y*w+x]??0)===0)return 0;
  const s=Math.max(1,size||1),o=new Set();for(let a=0;a<s;a++)for(let b=0;b<s;b++){const X=x+b,Y=y+a;if(X<0||Y<0||X>=w||Y>=h)continue;o.add(Y*w+X)}
  let u=null;for(const c of o){const cx=c%w,cy=Math.floor(c/w);for(const[dx,dy]of[[-1,0],[1,0],[0,-1],[0,1]]){const X=cx+dx,Y=cy+dy;if(X<0||Y<0||X>=w||Y>=h)continue;const r=Y*w+X;if(o.has(r))continue;const t=m[r]??0;if(u===null||t<u)u=t}}return u??0}
function shipCalc(list){return shipCalcM(d.shipping_cost_map,W(),H(),list)}
function shipCalcM(m,w,h,list){
  // 資源の生産・消費がない施設も連結表示には残すが、輸送費は請求されない。
  // list: [{key,fid,x,y,size,built,active}]
  const n=list.length,route=list.map(f=>baseShipM(m,w,h,f.x,f.y,f.size)??0);
  const base=route.map((value,i)=>list[i].billable===false?0:value),cost=[...base],gid=new Array(n).fill(-1),groups=[];
  const cellOf=new Map(),cells=list.map((f,i)=>{const c=[];if(!f.built)return c;const s=Math.max(1,f.size||1);for(let a=0;a<s;a++)for(let b=0;b<s;b++){const X=f.x+b,Y=f.y+a;if(X<0||Y<0||X>=w||Y>=h)continue;const k=Y*w+X;c.push(k);(cellOf.get(k)||cellOf.set(k,[]).get(k)).push(i)}return c});
  const seen=new Uint8Array(n);
  for(let e=0;e<n;e++){if(!list[e].built||seen[e]||!cells[e].length)continue;const o=[e];seen[e]=1;
    for(let q=0;q<o.length;q++)for(const c of cells[o[q]]){const cx=c%w,cy=Math.floor(c/w);for(const[dx,dy]of[[-1,0],[1,0],[0,-1],[0,1]]){const X=cx+dx,Y=cy+dy;if(X<0||Y<0||X>=w||Y>=h)continue;for(const t of cellOf.get(Y*w+X)||[])if(!seen[t]&&String(list[t].fid)===String(list[e].fid)){seen[t]=1;o.push(t)}}}
    if(o.length<2)continue;
    let v=base[o[0]],b=o[0],x=null,S=null;for(const i of o){const t=base[i];if(t<v){v=t;b=i}if(list[i].active===true&&(x===null||t<S)){x=i;S=t}}
    const E=x??b;const rest=o.filter(i=>i!==E).sort((p,q)=>base[q]-base[p]);const C=[];for(let k=0;k<rest.length;k++){if(base[rest[k]]<=(k+1)*15)break;C.push(rest[k])}
    if(C.length){C.sort((p,q)=>(Number(list[q].active===true)-Number(list[p].active===true))||base[p]-base[q]);cost[E]=v;C.forEach((i,k)=>cost[i]=(k+1)*15)}
    const g=groups.length;const cs=new Set();for(const i of o){gid[i]=g;for(const c of cells[i])cs.add(c)}
    groups.push({members:o,rep:E,cells:cs,total:o.reduce((s,i)=>s+cost[i],0),before:o.reduce((s,i)=>s+base[i],0)});
  }
  return{route,base,cost,gid,groups,total:cost.reduce((s,v)=>s+v,0)};
}
const facRow=f=>({key:String(f.id),fid:String(f.facility_id),x:f.x,y:f.y,size:f.size||1,built:!f.is_building&&(f.level??1)>=1,active:f.shipping_active,billable:f.production_flows?.length!==0});
let _ship=null,_shipD=null;
function ship(){if(_shipD!==d){_shipD=d;_ship=d?.shipping_cost_map?shipCalc(d.facilities.map(facRow)):null}return _ship}
function shipOfFac(f){const S=ship();if(!S)return null;const i=d.facilities.indexOf(f);if(i<0)return null;const g=S.gid[i]>=0?S.groups[S.gid[i]]:null;return{route:S.route[i],base:S.base[i],cost:S.cost[i],group:g}}
function shipText(f){const r=shipOfFac(f);if(!r)return '輸送 -';const housing=fmOf(f.facility_id)?.base_population_capacity>0&&f.name!=='司令部';return `輸送 ${fmt(r.cost)}${housing?'・経路コスト '+fmt(r.route)+'（定員は道路・連結で補正）':''}${r.group?`（コンバイン${r.group.members.length}つ 全体${fmt(r.group.total)}${r.cost!==r.base?'・単独なら'+fmt(r.base):''}）`:''}`}
// 仮に施設を足す/変えたときの輸送費合計の差
function shipDelta(mod){const S=ship();if(!S)return null;const list=d.facilities.map(facRow);mod(list);return shipCalc(list).total-S.total}
function occ(){const m=new Map();for(const f of d.facilities)for(let dy=0;dy<(f.size||1);dy++)for(let dx=0;dx<(f.size||1);dx++)m.set((f.y+dy)*W()+f.x+dx,f);return m}
function ratio(cid){const r=d.organization?.cohort_price_ratios?.find(r=>String(r.id)===String(cid));return r?r.price_ratio:100}
function centerHQ(){const hq=d.facilities.find(f=>String(f.facility_id)==='1')||{x:W()/2,y:H()/2,size:1};const S=cv.getBoundingClientRect().width||600;const n=view.cs?S/view.cs:28;view.cs=S/n;view.x=hq.x+(hq.size||1)/2-n/2;view.y=hq.y+(hq.size||1)/2-n/2}
// 移設：f を (x,y) に動かせるか（自分のいるマスは空きとみなす）
let moveMode=null;
function moveCheck(f,x,y){const m=fmOf(f.facility_id),s=f.size||1,o=occ();let cond=null;
  if(x===f.x&&y===f.y)return {ok:false,why:'今の場所です'};
  for(let dy=0;dy<s;dy++)for(let dx=0;dx<s;dx++){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W()||Y>=H())return {ok:false,why:'地図の外です'};
    const g=o.get(Y*W()+X);if(g&&g!==f)return {ok:false,why:'ほかの施設があります'};
    const ct=String(cellT(X,Y));if(m?.allowed_cell_type_ids&&!m.allowed_cell_type_ids.map(String).includes(ct))return {ok:false,why:(ctOf(ct)?.name||'この地形')+'には置けません'};
    const lc=m?.location_conditions?.find(l=>String(l.cell_type_id)===ct);if(lc&&!lc.acceptable)return {ok:false,why:(ctOf(ct)?.name||'この地形')+'には置けません'};if(dx===0&&dy===0)cond=lc}
  return {ok:true,cond}}
function startMove(f){moveMode={id:String(f.id)};msg(`「${f.name}」(${f.x},${f.y}) の移設先を地図でクリックしてください。置ける場所は緑色です（その施設をもう一度押すか Esc でやめる）。`);draw()}
function moveClick(c){const f=d.facilities.find(g=>String(g.id)===moveMode.id);if(!f){moveMode=null;draw();return}
  if(c.x>=f.x&&c.y>=f.y&&c.x<f.x+(f.size||1)&&c.y<f.y+(f.size||1)){moveMode=null;msg('移設をやめました');draw();return}
  const r=moveCheck(f,c.x,c.y);if(!r.ok){msg(`(${c.x},${c.y}) には移せません：${r.why}（Escでやめる）`,1);return}
  const m=fmOf(f.facility_id),cost=m?.move_cost??null,old=(m?.location_conditions||[]).find(l=>String(l.cell_type_id)===String(cellT(f.x,f.y)));
  const sd=shipDelta(l=>{const z=l.find(z=>z.key===String(f.id));if(z){z.x=c.x;z.y=c.y}});
  const pr0=old?.production_ratio??100,pr1=r.cond?.production_ratio??100;
  const lines=[`(${f.x},${f.y}) ${ctOf(cellT(f.x,f.y))?.name||''} → (${c.x},${c.y}) ${ctOf(cellT(c.x,c.y))?.name||''}`,
    cost!=null?`移設費 予算 ${fmt(cost)}`:'移設費 不明',
    m?.base_population_capacity>0&&f.name!=='司令部'&&d.shipping_cost_map?`経路コスト ${fmt(baseShip(f.x,f.y,f.size))} → ${fmt(baseShip(c.x,c.y,f.size))}（道路・連結で定員が変わる場合あり）`:'',
    sd!=null?`輸送費 ${sd>=0?'+':''}${fmt(sd)}/日`:'',
    (m?.production_materials||[]).length&&pr0!==pr1?`生産倍率 ×${pr0/100} → ×${pr1/100}`:''].filter(Boolean).join('\n');
  if(!isHidden()&&cost!=null&&cost>d.funds){msg('予算が足りません（移設費 '+fmt(cost)+'）',1);return}
  ask(`${d.name}\n「${f.name}」を移設します。\n${lines}\n\nよろしいですか？`).then(ok=>{if(!ok)return;moveMode=null;sel={x:c.x,y:c.y};act('移設',async()=>{const r=await M.move({facility_id:String(f.id),x:c.x,y:c.y});return typeof r==='string'?r:'移設しました'})})}
function buildOptions(x,y){
  const o=occ(),out=[];const placed={};for(const f of d.facilities)placed[f.facility_id]=(placed[f.facility_id]||0)+1;
  for(const m of d.facility_masters){
    if(m.prerequisite_area_level>d.level)continue;if(String(m.id)==='1')continue;
    if(m.can_buy===false)continue; // アイテムで置く施設やNPCの家は建築できない
    const s=m.size||1;let ok=true,cond=null;
    for(let dy=0;dy<s&&ok;dy++)for(let dx=0;dx<s&&ok;dx++){const X=x+dx,Y=y+dy;if(X>=W()||Y>=H()||o.has(Y*W()+X)){ok=false;break}
      const ct=String(cellT(X,Y));if(m.allowed_cell_type_ids&&!m.allowed_cell_type_ids.map(String).includes(ct))ok=false;
      const lc=m.location_conditions?.find(l=>String(l.cell_type_id)===ct);if(lc&&!lc.acceptable)ok=false;if(dx===0&&dy===0)cond=lc}
    if(!ok)continue;
    const full=m.max_placeable_count>0&&(placed[m.id]||0)>=m.max_placeable_count;
    const br=cond?.building_cost_ratio??100;
    const need=[{rid:'0',name:'予算',req:Math.trunc((m.base_build_cost*br+99)/100)}].concat((m.building_materials||[]).map(b=>({rid:String(b.resource_id),name:resOf(b.resource_id)?.name||('資源'+b.resource_id),req:Math.trunc((b.amount*br+99)/100)})));
    let buy=0;for(const n of need){if(n.rid==='0'){n.have=d.funds;continue}const r=resOf(n.rid);n.have=r?.amount??0;n.short=Math.max(0,n.req-n.have);if(n.short){n.buyCost=Math.ceil(n.short*(r?.buy_rate||0)/1000);n.canBuy=!!r?.can_buy;buy+=n.buyCost}}
    out.push({m,cond,br,pr:cond?.production_ratio??100,need,buy,total:need[0].req+buy,full,cat:d.facility_categories?.find(c=>String(c.id)===String(m.category_id))?.name||''});
  }
  out.sort((a,b)=>(a.full-b.full)||String(a.m.category_id).localeCompare(String(b.m.category_id))||a.total-b.total);
  return out;
}

// ---------- 地図 ----------
const cv=$('#map');let ctx=cv.getContext('2d');
let lastW=0;
// スマホ幅：地図が画面外にスクロールしたらワイプ（小窓）にする。大きさ3段階・四隅に寄せられる
let wipe=LS.get('arc-senbura-wipe',{size:1,corner:'br',enabled:false}),wipeOn=false;
function wipeRect(){const hh=$('header').getBoundingClientRect().bottom;const k=[.5,.7,.95][wipe.size]??.7;const w=Math.floor(Math.min(innerWidth*k,(innerHeight-hh-16)*0.85,innerWidth-16));const h=w+32;
  const c=wipe.corner||'br';return{w,h,left:c[1]==='l'?8:innerWidth-w-8,top:c[0]==='t'?hh+8:innerHeight-h-8}}
function placeWipe(){const mb=$('#mapbox');if(!wipeOn){mb.classList.remove('wipe','ws0','ws1','ws2');mb.style.left=mb.style.top=mb.style.position='';return}
  const r=wipeRect();mb.classList.add('wipe');['ws0','ws1','ws2'].forEach((c,i)=>mb.classList.toggle(c,i===wipe.size));Object.assign(mb.style,{width:r.w+'px',height:r.h+'px',left:r.left+'px',top:r.top+'px'})}
function checkWipe(){const narrow=innerWidth<=900;const L=$('#left');let on=false;
  if(narrow&&wipe.enabled&&app.classList.contains('on')){const hb=$('header').getBoundingClientRect().bottom;const lr=L.getBoundingClientRect();on=lr.bottom<hb+lr.height*0.45}
  if(on!==wipeOn){wipeOn=on;fit()}}
function fit(){if(!app.classList.contains('on'))return;const hh=$('header').offsetHeight,narrow=innerWidth<=900;
  const side=Math.floor(narrow?innerWidth-16:Math.max(240,Math.min(innerHeight-hh-16,innerWidth-380-16)));
  if(!narrow)wipeOn=false;
  $('main').style.gridTemplateColumns=narrow?'1fr':(side+16)+'px minmax(360px,1fr)';
  $('#left').style.height=narrow?(side+16)+'px':'';
  if(wipeOn)placeWipe();else{placeWipe();$('#mapbox').style.width=side+'px';$('#mapbox').style.height=side+'px'}
  const r=cv.getBoundingClientRect();if(!r.width)return;const dpr=devicePixelRatio||1;cv.width=Math.round(r.width*dpr);cv.height=Math.round(r.height*dpr);
  if(!view.cs)view.cs=r.width/28;else if(lastW&&lastW!==r.width)view.cs=view.cs*r.width/lastW;lastW=r.width;draw()}
addEventListener('resize',()=>fit());new ResizeObserver(()=>fit()).observe($('header'));
function draw(){
  if(!d||!cv.width||!(view.cs>0)||!isFinite(view.cs))return;if(wipeOn){const t=sel?`地図 (${sel.x}, ${sel.y}) ${ctOf(cellT(sel.x,sel.y))?.name||''}`:'地図';if($('#wtitle').textContent!==t)$('#wtitle').textContent=t}const dpr=devicePixelRatio||1,S=cv.width/dpr,S0=S,cs=view.cs;ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.fillStyle='#000';ctx.fillRect(0,0,S,S);
  const col={};for(const c of d.cell_types)col[c.id]=c.color;
  const x0=Math.floor(view.x),y0=Math.floor(view.y),nx=Math.ceil(S/cs)+1;
  for(let y=y0;y<y0+nx;y++)for(let x=x0;x<x0+nx;x++){if(x<0||y<0||x>=W()||y>=H())continue;ctx.fillStyle=col[cellT(x,y)]||'#888';ctx.fillRect((x-view.x)*cs,(y-view.y)*cs,cs+.6,cs+.6)}
  if(cs>=8){ctx.strokeStyle='rgba(0,0,0,.18)';ctx.lineWidth=1;ctx.beginPath();for(let k=x0;k<=x0+nx;k++){const p=(k-view.x)*cs;ctx.moveTo(p,0);ctx.lineTo(p,S)}for(let k=y0;k<=y0+nx;k++){const p=(k-view.y)*cs;ctx.moveTo(0,p);ctx.lineTo(S,p)}ctx.stroke()}
  // 5マスごとの座標
  if(cs>=10){ctx.fillStyle='rgba(255,255,255,.85)';ctx.font='10px sans-serif';ctx.textBaseline='top';ctx.textAlign='left';for(let x=Math.ceil(view.x/5)*5;x<view.x+S/cs;x+=5)ctx.fillText(x,(x-view.x)*cs+2,2);for(let y=Math.ceil(view.y/5)*5;y<view.y+S/cs;y+=5)ctx.fillText(y,2,(y-view.y)*cs+2)}
  if(showShip&&cs>=20&&d.shipping_cost_map){const o=occ();ctx.font=`${Math.min(11,cs*.32)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    for(let y=y0;y<y0+nx;y++)for(let x=x0;x<x0+nx;x++){if(x<0||y<0||x>=W()||y>=H()||o.has(y*W()+x))continue;const t=d.shipping_cost_map[y*W()+x];ctx.fillStyle=t===0?'#0a5c33':'rgba(0,0,0,.75)';ctx.fillText(t,(x-view.x)*cs+cs/2,(y-view.y)*cs+cs/2)}}
  for(const f of d.facilities){const s=(f.size||1)*cs,X=(f.x-view.x)*cs,Y=(f.y-view.y)*cs;if(X+s<0||Y+s<0||X>S||Y>S)continue;
    const hq=String(f.facility_id)==='1',road=/道路|橋/.test(f.name);
    ctx.fillStyle=hq?'rgba(255,255,255,.95)':road?'rgba(60,60,60,.85)':'rgba(255,253,247,.88)';ctx.fillRect(X+1,Y+1,s-2,s-2);
    const rate=f.labor?.operating_rate;ctx.strokeStyle=f.is_building?'#f0a35a':(rate!=null&&rate<100&&(f.required_workers||[]).some(w=>w.count>0))?'#e0442b':'#1b2420';ctx.lineWidth=2;ctx.setLineDash(f.is_building?[4,3]:[]);ctx.strokeRect(X+1,Y+1,s-2,s-2);ctx.setLineDash([]);
    const im=imgMode&&!road?imgOf(f.image_url):null;
    if(im){const k=Math.min((s-4)/im.naturalWidth,(s-4)/im.naturalHeight),w=im.naturalWidth*k,h2=im.naturalHeight*k;ctx.drawImage(im,X+(s-w)/2,Y+(s-h2)/2,w,h2);
      if(cs>=24){ctx.font=`700 ${Math.min(11,s*.22)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='bottom';ctx.lineWidth=3;ctx.strokeStyle='rgba(255,255,255,.9)';const n=hq?'司令部':f.name.slice(0,s>=cs*2?8:4);ctx.strokeText(n,X+s/2,Y+s-2);ctx.fillStyle='#1b2420';ctx.fillText(n,X+s/2,Y+s-2)}}
    else if(cs>=14&&!road){ctx.fillStyle='#1b2420';ctx.font=`700 ${Math.min(14,s*.34)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(hq?'司令部':f.name.replace(/採取場|採掘場|住宅|施設/,'').slice(0,s>=cs*2?6:2),X+s/2,Y+s/2)}}
  {const S=ship();if(S&&S.groups.length){ctx.strokeStyle='#b388ff';ctx.lineWidth=Math.max(2,cs*.12);ctx.beginPath();const w=W();
    for(const g of S.groups)for(const c of g.cells){const x=c%w,y=Math.floor(c/w),X=(x-view.x)*cs,Y=(y-view.y)*cs;if(X+cs<0||Y+cs<0||X>S0||Y>S0)continue;
      if(!g.cells.has(c-w)||y===0){ctx.moveTo(X,Y);ctx.lineTo(X+cs,Y)}if(!g.cells.has(c+w)){ctx.moveTo(X,Y+cs);ctx.lineTo(X+cs,Y+cs)}if(x===0||!g.cells.has(c-1)){ctx.moveTo(X,Y);ctx.lineTo(X,Y+cs)}if(x===w-1||!g.cells.has(c+1)){ctx.moveTo(X+cs,Y);ctx.lineTo(X+cs,Y+cs)}}
    ctx.stroke()}}
  for(const e of d.events||[]){if(!e.has_location||e.x==null)continue;const X=(e.x-view.x+.5)*cs,Y=(e.y-view.y+.5)*cs;ctx.fillStyle=e.importance==='WARNING'?'#ff3b30':'#ffcc00';ctx.beginPath();ctx.moveTo(X,Y-cs*.45);ctx.lineTo(X+cs*.35,Y);ctx.lineTo(X,Y+cs*.45);ctx.lineTo(X-cs*.35,Y);ctx.fill();ctx.strokeStyle='#000';ctx.lineWidth=1;ctx.stroke()}
  if(moveMode){const f=d.facilities.find(g=>String(g.id)===moveMode.id);if(f){const n=Math.ceil(S/cs)+1,x0=Math.floor(view.x),y0=Math.floor(view.y);ctx.fillStyle='rgba(60,220,120,.38)';
    for(let y=y0;y<y0+n;y++)for(let x=x0;x<x0+n;x++){if(moveCheck(f,x,y).ok)ctx.fillRect((x-view.x)*cs,(y-view.y)*cs,cs,cs)}
    ctx.strokeStyle='#ffcc00';ctx.lineWidth=3;ctx.setLineDash([6,4]);ctx.strokeRect((f.x-view.x)*cs,(f.y-view.y)*cs,(f.size||1)*cs,(f.size||1)*cs);ctx.setLineDash([])}}
  if(sel){ctx.strokeStyle='#00e5ff';ctx.lineWidth=3;const f=occ().get(sel.y*W()+sel.x);const s=f?(f.size||1):1,x=f?f.x:sel.x,y=f?f.y:sel.y;ctx.strokeRect((x-view.x)*cs,(y-view.y)*cs,s*cs,s*cs)}
}
function cellAt(ev){const r=cv.getBoundingClientRect();return{x:Math.floor(view.x+(ev.clientX-r.left)/view.cs),y:Math.floor(view.y+(ev.clientY-r.top)/view.cs)}}
let drag=null;
// 2本指でピンチ拡大縮小（スマホ）
const pts=new Map();let pinch=null;
const pinchInfo=()=>{const [a,b]=[...pts.values()];const r=cv.getBoundingClientRect();return{dist:Math.hypot(a.x-b.x,a.y-b.y),mx:(a.x+b.x)/2-r.left,my:(a.y+b.y)/2-r.top}};
cv.addEventListener('pointerdown',e=>{pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pts.size===2){pinch=pinchInfo();drag=null;$('#tip').style.display='none';e.stopImmediatePropagation()}else if(pts.size>2)e.stopImmediatePropagation()});
cv.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pinch&&pts.size===2){const p=pinchInfo();if(pinch.dist>0&&p.dist>0)zoomAt(p.dist/pinch.dist,p.mx,p.my);view.x-=(p.mx-pinch.mx)/view.cs;view.y-=(p.my-pinch.my)/view.cs;draw();pinch=p;e.stopImmediatePropagation()}else if(pinch)e.stopImmediatePropagation()});
const ptEnd=e=>{pts.delete(e.pointerId);if(pinch){if(pts.size<2)pinch=pts.size?{done:1}:null;drag=null;e.stopImmediatePropagation()}};
cv.addEventListener('pointerup',ptEnd);cv.addEventListener('pointercancel',ptEnd);
cv.addEventListener('pointerdown',e=>{drag={sx:e.clientX,sy:e.clientY,vx:view.x,vy:view.y,moved:false};cv.setPointerCapture(e.pointerId)});
cv.addEventListener('pointermove',e=>{
  if(drag){const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;if(drag.moved){view.x=drag.vx-dx/view.cs;view.y=drag.vy-dy/view.cs;draw()}}
  if(!d)return;const c=cellAt(e);if(c.x<0||c.y<0||c.x>=W()||c.y>=H())return;const f=occ().get(c.y*W()+c.x);const ev=(d.events||[]).find(v=>v.x===c.x&&v.y===c.y&&v.has_location);
  showTip(e,c,f,ev);
  $('#hover').textContent=`(${c.x}, ${c.y}) ${ctOf(cellT(c.x,c.y))?.name||''}　${f?'　'+f.name+(f.labor?.operating_rate!=null?' '+f.labor.operating_rate+'%':'')+'　'+shipText(f):'　建てたら輸送 '+(baseShip(c.x,c.y,1)??'-')}${ev?'　◆'+ev.name:''}`});
cv.addEventListener('pointerleave',()=>{$('#tip').style.display='none'});
function showTip(e,c,f,ev){const tp=$('#tip');if(drag&&drag.moved){tp.style.display='none';return}
  const ct=ctOf(cellT(c.x,c.y));let h=`<b>(${c.x}, ${c.y}) ${esc(ct?.name||'')}</b><div class="sub">${f?esc(shipText(f)):'建てたら輸送 '+(baseShip(c.x,c.y,1)??'-')+'（単独で）'}</div>`;
  if(f){const r=f.labor?.operating_rate;const im=imgMode?null:null;h+=`<div style="margin-top:3px"><b>${esc(f.name)}</b> Lv${f.level??1}${f.is_building?' <span class="bad">建築中</span>':''}${r!=null&&(f.required_workers||[]).some(w=>w.count>0)?` 稼働<b class="${r<100?'bad':'good'}">${r}%</b>`:''}</div>`;
    const pf=(f.production_flows||[]).map(p=>esc(p.name)+(p.computed>0?'+':'')+fmt(p.computed??p.amount)).join('、');if(pf)h+=`<div>${pf}</div>`;
    const ws=(f.cohorts||[]).filter(x=>x.count>0).map(x=>esc(x.name)+'×'+x.count).join(' ');if(ws)h+=`<div class="sub">${ws}</div>`;
    const un=(f.building_materials||[]).filter(b=>b.paid_amount<b.required_amount);if(un.length)h+=`<div class="bad sub">未払い ${un.map(b=>esc(b.name)+' '+b.paid_amount+'/'+b.required_amount).join('、')}</div>`}
  else{const lc=(d.facility_masters||[]).length;h+=`<div class="sub">空き地</div>`}
  if(ev)h+=`<div style="margin-top:3px">${ev.importance==='WARNING'?'⚠':'◆'} <b>${esc(ev.name)}</b> 残り${ev.remain_turn}日<div class="sub">${esc(ev.cost_summary||'')}</div></div>`;
  tp.innerHTML=h;tp.style.display='block';const box=$('#mapbox').getBoundingClientRect();let x=e.clientX-box.left+14,y=e.clientY-box.top+14;const w=tp.offsetWidth,hh=tp.offsetHeight;if(x+w>box.width)x=e.clientX-box.left-w-10;if(y+hh>box.height)y=e.clientY-box.top-hh-10;tp.style.left=Math.max(0,x)+'px';tp.style.top=Math.max(0,y)+'px'}
cv.addEventListener('pointerup',e=>{if(drag&&!drag.moved&&d){const c=cellAt(e);if(moveMode){moveClick(c);drag=null;return}if(c.x>=0&&c.y>=0&&c.x<W()&&c.y<H()){sel=c;tab='cell';renderSide();draw()}}drag=null});
cv.addEventListener('wheel',e=>{e.preventDefault();const r=cv.getBoundingClientRect(),px=(e.clientX-r.left),py=(e.clientY-r.top);const k=e.deltaY<0?1.15:1/1.15;zoomAt(k,px,py)},{passive:false});
function zoomAt(k,px,py){const S=cv.getBoundingClientRect().width;const mx=view.x+px/view.cs,my=view.y+py/view.cs;view.cs=Math.max(S/W(),Math.min(80,view.cs*k));view.x=mx-px/view.cs;view.y=my-py/view.cs;draw()}
R.querySelectorAll('[data-z]').forEach(b=>b.onclick=()=>{const S=cv.getBoundingClientRect().width;zoomAt(+b.dataset.z,S/2,S/2)});
$('#home').onclick=()=>{if(!d)return;centerHQ();draw()};
R.addEventListener('scroll',()=>checkWipe(),{capture:true,passive:true});addEventListener('scroll',()=>checkWipe(),{passive:true});R.addEventListener('touchmove',()=>checkWipe(),{passive:true});addEventListener('resize',()=>checkWipe());
$('#wipeb').classList.toggle('on',!!wipe.enabled);$('#wipeb').onclick=()=>{wipe.enabled=!wipe.enabled;LS.set('arc-senbura-wipe',wipe);$('#wipeb').classList.toggle('on',wipe.enabled);msg(wipe.enabled?'ワイプ表示オン：下にスクロールすると地図が小窓になります（≡で隅へ移動、⤢で大きさ、↩で戻る）':'ワイプ表示オフ');checkWipe()};
$('#wsize').onclick=e=>{e.stopPropagation();wipe.size=(wipe.size+1)%3;LS.set('arc-senbura-wipe',wipe);fit()};
$('#wback').onclick=e=>{e.stopPropagation();$('main').scrollTo({top:0,behavior:'smooth'});$('#left').scrollIntoView({block:'start',behavior:'smooth'})};
{let wd=null;const bar=$('#wbar');
  bar.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const mb=$('#mapbox').getBoundingClientRect();wd={dx:e.clientX-mb.left,dy:e.clientY-mb.top};bar.setPointerCapture(e.pointerId)});
  bar.addEventListener('pointermove',e=>{if(!wd)return;const mb=$('#mapbox');mb.style.left=(e.clientX-wd.dx)+'px';mb.style.top=(e.clientY-wd.dy)+'px'});
  const end=e=>{if(!wd)return;wd=null;const r=$('#mapbox').getBoundingClientRect();const cx=r.left+r.width/2,cy=r.top+r.height/2;wipe.corner=(cy<innerHeight/2?'t':'b')+(cx<innerWidth/2?'l':'r');LS.set('arc-senbura-wipe',wipe);placeWipe()};
  bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end)}
$('#imgm').classList.toggle('on',imgMode);$('#imgm').onclick=()=>{imgMode=!imgMode;LS.set('arc-senbura-imgmode',imgMode);$('#imgm').classList.toggle('on',imgMode);draw()};
$('#ship').onclick=()=>{showShip=!showShip;$('#ship').classList.toggle('on',showShip);draw()};

// ---------- ヘッダ ----------
function renderTabs(){
  const bd=LS.get('arc-board-v1',{});const tn=LS.get('arc-senbura-tabnames',{});
  if(d&&String(d.id)===cur){if(d.is_owner)addMyChar(d.character?.character_id);if(myChars.has(d.character?.character_id)&&!ids.includes(cur)){ids.push(cur);LS.set('arc-board-ids',ids)}}
  const tmp=cur&&!ids.includes(cur)?` <button class="on" title="タブに登録していない拠点（見ているだけ）">${esc(d&&String(d.id)===cur?d.name:'#'+cur)}（未登録）</button> <button id="tmpAdd">＋タブに追加</button>`:'';
  $('#tabs').innerHTML=ids.map(i=>{const n=names[i];const expc=n?.expc??(bd[i]?bd[i].contrib==null:false);return `<button data-tab="${esc(i)}" class="${i===cur?'on':''}${expc?' expc':''}" title="${esc((n?.char||'')+(expc?'（EXPC）':'')+'／右クリックで名前を変更')}">${esc(tn[i]||n?.char?.trim().split(/[・\s　]+/).pop()||n?.name||('#'+i))}${n?.cid&&n.cid===active?' ●':''}</button>`}).join(' ')+tmp+` <button id="addTab" title="拠点番号を追加">＋</button>`;
  const rename=i=>{const tn=LS.get('arc-senbura-tabnames',{});ask('タブの名前（空にすると元に戻ります）',{input:tn[i]||''}).then(v=>{if(v===null)return;if(v.trim())tn[i]=v.trim().slice(0,20);else delete tn[i];LS.set('arc-senbura-tabnames',tn);renderTabs()})};
  // スマホは長押しで名前変更
  R.querySelectorAll('[data-tab]').forEach(b=>{let t=null;b.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')return;t=setTimeout(()=>{t=null;b.__lp=1;rename(b.dataset.tab)},600)});const cl=()=>{if(t){clearTimeout(t);t=null}};b.addEventListener('pointerup',cl);b.addEventListener('pointercancel',cl);b.addEventListener('pointerleave',cl);b.addEventListener('contextmenu',cl);b.style.webkitTouchCallout='none';b.style.userSelect='none'});
R.querySelectorAll('[data-tab]').forEach(b=>b.oncontextmenu=e=>{e.preventDefault();const i=b.dataset.tab;const tn=LS.get('arc-senbura-tabnames',{});ask('タブの名前（空にすると元に戻ります）',{input:tn[i]||''}).then(async v=>{if(v===null)return;if(v.trim())tn[i]=v.trim().slice(0,20);else delete tn[i];LS.set('arc-senbura-tabnames',tn);renderTabs()});});
  R.querySelectorAll('[data-tab]').forEach(b=>b.onclick=async()=>{if(b.__lp){b.__lp=0;return}if(busy)return;if(await load(b.dataset.tab,{switchChar:autoSwitch}))followPage()});
  const ta=R.querySelector('#tmpAdd');if(ta)ta.onclick=()=>{if(cur&&!ids.includes(cur)){ids.push(cur);LS.set('arc-board-ids',ids)}renderTabs()};
  $('#addTab').onclick=()=>{ask('拠点番号（/territory/○○ の数字。いくつか入れるときは空白やカンマで区切る）',{input:''}).then(v=>{const ns=(String(v||'').match(/\d+/g)||[]).map(n=>String(+n));let add=0;for(const n of ns)if(!ids.includes(n)){ids.push(n);add++}if(add){LS.set('arc-board-ids',ids);renderTabs()}});};
  if(d){$('#stat').innerHTML=`${esc(d.name)}（${esc(d.character?.name)}）　Lv<b>${d.level}</b> ${fmt(d.exp)}/${fmt(d.next_level_required_exp)}　予算 <b class="${isHidden()?'bad':''}">${isHidden()?'非表示':fmt(d.funds)}</b>　住民 <b>${fmt(d.population)}/${fmt(d.housing_capacity)}</b>${d.pending_achievement_clears?.length?`　<button id="achNew" class="go" style="min-height:24px;padding:0 8px">★未読実績 ${d.pending_achievement_clears.length}</button>`:''}`;const an=R.querySelector('#achNew');if(an)an.onclick=()=>{tab='ach';renderSide()}
    const hqEffect=fmOf('1')?.effect_text;
    if(hqEffect)$('#stat').insertAdjacentHTML('beforeend',`　<span class="sub">司令部 ${esc(hqEffect)}</span>`);
    const rs=rationSum();if(rs){const b=(k,ic)=>{const x=rs[k];if(!x)return '';const cls=x.days!=null&&x.days<3?'bad':x.days!=null&&x.days<7?'':'good';return `<span class="${cls}" title="${k==='WATER'?'水':'食料'}：在庫${fmt(x.stock)}人分・1日 必要${fmt(x.need)}/生産${fmt(x.supply)}人分">${ic}${x.days==null?'∞':x.days.toFixed(1)+'日'}</span>`};
      $('#stat').insertAdjacentHTML('beforeend',`　<button id="ratBadge" style="min-height:24px;padding:0 8px">${b('WATER','💧')} ${b('FOOD','🍞')}</button>`);R.querySelector('#ratBadge').onclick=()=>{tab='ration';renderSide()}}
    const en=LS.get(ENDK,0);if(en){$('#stat').insertAdjacentHTML('beforeend',`　<button id="evEnd" class="go" style="min-height:24px;padding:0 8px">📜終わったイベント ${en}</button>`);R.querySelector('#evEnd').onclick=()=>{LS.set(ENDK,0);tab='ev';showLog=1;renderAll()}}}
}
$('#auto').checked=autoSwitch;$('#auto').onchange=e=>{autoSwitch=e.target.checked;LS.set('arc-senbura-autoswitch',autoSwitch)};
$('#reload').onclick=()=>cur&&!busy&&load(cur,{switchChar:autoSwitch});
$('#official').onclick=()=>cur&&window.open('/territory/'+cur,'_blank');
$('#close').onclick=()=>{app.classList.remove('on');document.documentElement.style.overflow='';
  // 専ブラで操作キャラを切り替えた場合、公式ページは古いキャラのままなので読み直す
  if(charDirty){charDirty=false;const url=cur?'/territory/'+cur:location.pathname;if(location.pathname===url)location.reload();else location.assign(url)}};
$('#open').onclick=openApp;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&moveMode){moveMode=null;msg('移設をやめました');draw();return}if(e.key==='Escape'&&app.classList.contains('on'))$('#close').click();if(e.altKey&&(e.key==='a'||e.key==='A'))openApp()});
// 後ろの公式ページも同じ拠点へ（SPA遷移。できなければ再読込して専ブラを開き直す）
let followTimer;
function followPage(){
  clearTimeout(followTimer);
  const id=cur,url='/territory/'+id;
  if(!id||location.pathname===url)return;
  const fallback=()=>{
    if(cur===id&&!busy&&app.classList.contains('on')&&location.pathname!==url)
      location.assign(url+(tab==='pol'?'#senbura-pol':'#senbura'));
  };
  const r=window.next&&window.next.router;
  if(r&&typeof r.push==='function'){try{r.push(url);followTimer=setTimeout(fallback,2500);return}catch(e){}}
  fallback();
}
function openApp(){app.classList.add('on');document.documentElement.style.overflow='hidden';
  const here=(location.pathname.match(/territory\/(\d+)/)||[])[1];
  // 開いたページの拠点は、操作キャラの領地なら自動でタブに追加。他人の領地は見るだけ（「＋タブに追加」で登録）
  const first=cur||here||ids[0];renderTabs();fit();
  if(first&&!d&&!busy)load(first,{switchChar:false});else if(!first)msg('右上の「＋」で拠点番号を追加してください。');}


// ---------- 領地ボードのまとめ（コピペ用）。arc-board.user.js から移植、データは同じ localStorage(arc-board-v1) を共有 ----------
const BRD=(()=>{
const $=()=>({});const render=()=>{};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Math.round(n).toLocaleString('ja-JP');
const KEY='arc-board-v1';
let bases={},sel=null,zoom=24,overlay='ship';
try{bases=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){bases={}}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(bases))}catch(e){$('#msg').textContent='保存できませんでした（容量不足）。表示はできます。'}};

function slim(t){
  const pick=(o,ks)=>Object.fromEntries(ks.map(k=>[k,o[k]]));
  return {id:t.id,name:t.name,char:t.character?.name,cid:t.character?.character_id,level:t.level,exp:t.exp,next:t.next_level_required_exp,funds:t.funds,contrib:t.contribution,pop:t.population,cap:t.housing_capacity,
    org:t.organization?.name,ratios:Object.fromEntries((t.organization?.cohort_price_ratios||[]).map(r=>[r.id,r.price_ratio])),
    terrain:t.terrain?.name,cells:t.terrain.map_cells,ship:t.shipping_cost_map,
    ct:t.cell_types.map(c=>pick(c,['id','name','color','shipping_cost'])),
    fm:t.facility_masters.map(f=>pick(f,['id','name','category_id','size','max_placeable_count','gain_exp','base_build_cost','building_materials','production_materials','location_conditions','required_workers','prerequisite_area_level','base_population_capacity'])),
    fac:t.facilities.map(f=>({id:f.id,fid:f.facility_id,name:f.name,x:f.x,y:f.y,size:f.size,level:f.level,building:f.is_building,act:f.shipping_active,rate:f.labor?.operating_rate,req:f.required_workers,lab:f.labor?.aptitudes,flows:(f.production_flows||[]).map(p=>({name:p.name,v:p.computed??p.amount}))})),
    coh:t.cohorts.map(c=>({cid:c.cohort_id,fid:c.facility_id,name:c.name,count:c.count,cost:c.recruit_cost,can:c.can_recruit,apt:Object.fromEntries((c.aptitudes||[]).map(a=>[a.aptitude,a.value]))})),
    res:t.resources.map(r=>({id:r.resource_id,name:r.name,amt:r.amount,sell:r.sell_rate,buy:r.buy_rate,psell:r.policy_sell_rate,pbuy:r.policy_buy_rate})),
    ev:(t.events||[]).map(e=>({name:e.name,eff:e.effect_text,left:e.remain_turn,imp:e.importance,self:e.can_resolve_self,cost:e.cost_summary,x:e.x,y:e.y,loc:e.has_location,other:e.can_resolve_other,req:e.help_requested,lock:e.locks_facility})),
    hqEffect:t.facility_masters.find(f=>String(f.id)==='1')?.effect_text,
    npcEffect:t.support_npc?.selected?.effect_text,
    ration:t.policy?.ration,expected:t.policy?.expected_ration,expectedEvents:t.policy?.expected_ration_with_events,
    orders:t.policy?.strategies?.find(s=>s.is_active)?.resource_settings?.filter(r=>r.auto_buy||r.auto_sell)??(Array.isArray(t.policy?.strategies)?[]:null),
    pol:t.policy?{inc:t.policy.expected_income,exp:t.policy.expected_expense,incE:t.policy.expected_income_with_events,expE:t.policy.expected_expense_with_events,last:t.policy.last_forecast_at,lim:t.policy.forecast_daily_limit,avail:t.policy.available_forecasts_today,fcost:t.policy.forecast_cost,ct:t.policy.days_until_strategy_free}:null,
    ach:(t.achievements||[]).filter(a=>!a.is_cleared&&!a.is_hidden).map(a=>({name:a.name,cond:a.condition_text,rew:a.reward_text,cur:a.progress_current,tgt:a.progress_target,rank:a.rank})),
    at:new Date().toLocaleString('ja-JP')};
}
function ingest(text){
  let o;try{o=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1))}catch(e){return 'JSONとして読めませんでした。レスポンス全体をコピーしてください。'}
  const t=o?.data?.rev2GetTerritoryDetail||o?.rev2GetTerritoryDetail||o;
  if(!t?.terrain?.map_cells)return 'GetTerritoryDetail のデータではないようです。';
  const b=slim(t);const prev=bases[b.id];
  // 操作中でないキャラの拠点は予算・実績・人材が取れない（0や空で返る）→前回値を残す
  const hidden=!(t.achievements&&t.achievements.length)&&!b.funds;
  if(!hidden&&b.cid){try{localStorage.setItem('arc-board-active',b.cid)}catch(e){}}
  if(hidden){b.stale=true;if(prev){b.funds=prev.funds;b.fundsAt=prev.stale?prev.fundsAt:prev.at;b.ach=prev.ach;
    const empty=v=>v==null||v===0||(Array.isArray(v)&&!v.length)||(typeof v==='object'&&!Array.isArray(v)&&!Object.keys(v).length);
    for(const k of ['coh','ship','ev','ratios'])if(empty(b[k])&&!empty(prev[k]))b[k]=prev[k];
    // 価格や輸送費が隠れていたら前回の値で補う
    if(prev.res){const pr=Object.fromEntries(prev.res.map(r=>[r.id,r]));b.res=b.res.map(r=>{const q=pr[r.id];return q?{...r,sell:r.sell||q.sell,buy:r.buy||q.buy,psell:r.psell??q.psell,pbuy:r.pbuy??q.pbuy}:r});if(!b.res.length)b.res=prev.res}
  }}
  if(prev){const ps=prev.snap;const pt=prev.ts||Date.parse(prev.at)||0;
    // 30分以上前のデータを「前回」として残す（頻繁な更新で前回が消えないように）
    const gday=t=>Math.floor((t-8*3600000+9*3600000)/86400000);if(pt&&gday(Date.now())!==gday(pt)){b.snap={funds:prev.funds,stale:prev.stale,res:Object.fromEntries((prev.res||[]).map(r=>[r.name,[r.amt,r.sell,r.buy]])),at:prev.at}}else b.snap=ps}
  b.ts=Date.now();
  bases[b.id]=b;sel=b.id;save();render();return '「'+b.name+'」を読み込みました。';
}
// ---- 計算 ----
const W=64;
const roles={p:'肉体労働',c:'対人・接客',e:'技術・開発',r:'調査・研究',a:'芸術・芸能',m:'管理・監督',h:'医療・福祉',s:'軍事・戦闘',t:'教育・啓蒙',i:'非合法'};
function occ(b){const s=new Map();for(const f of b.fac)for(let dy=0;dy<f.size;dy++)for(let dx=0;dx<f.size;dx++)s.set((f.y+dy)*W+f.x+dx,f);return s}
function price(b,name,k){const r=b.res.find(r=>r.name===name);return r?r[k]/1000:0}
function priceId(b,id,k){const r=b.res.find(r=>r.id===id);return r?r[k]/1000:0}
function transport(b,o,x,y){let m=Infinity;for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=W)continue;m=Math.min(m,b.ship[Y*W+X])}return m}
const brdRow=f=>({key:String(f.id),fid:String(f.fid),x:f.x,y:f.y,size:f.size||1,built:!f.building&&(f.level??1)>=1,active:f.act,billable:f.flows?.length!==0});
const shCache=new WeakMap();function shipB(b){if(!b.ship||!b.ship.length)return null;let r=shCache.get(b);if(!r){r=shipCalcM(b.ship,W,W,b.fac.map(brdRow));shCache.set(b,r)}return r}
function suggestions(b){
  const o=occ(b),out=[];
  for(const m of b.fm.filter(m=>m.category_id==='5'&&m.prerequisite_area_level<=b.level)){
    const placed=b.fac.filter(f=>f.fid===m.id).length;if(placed>=m.max_placeable_count)continue;
    const lc=Object.fromEntries(m.location_conditions.filter(l=>l.acceptable).map(l=>[+l.cell_type_id,l]));
    for(let i=0;i<W*W;i++){
      if(o.has(i))continue;const l=lc[b.cells[i]];if(!l)continue;
      const x=i%W,y=(i/W)|0;let tr=transport(b,o,x,y);if(tr>200)continue;
      // コンバイン込みの輸送費増（同種が隣にあるときだけ計算し直す）
      const S0=shipB(b);if(S0&&b.fac.some(f=>String(f.fid)===String(m.id)&&!f.building&&Math.abs(f.x-x)+Math.abs(f.y-y)===1)){const L2=b.fac.map(brdRow);L2.push({key:'n',fid:String(m.id),x,y,size:1,built:true,active:true});tr=shipCalcM(b.ship,W,W,L2).total-S0.total}
      let val=0,out1=[];for(const p of m.production_materials){const a=p.amount*l.production_ratio/100;val+=a*priceId(b,p.resource_id,'psell');out1.push(Math.round(a))}
      const cost=m.base_build_cost*l.building_cost_ratio/100+m.building_materials.reduce((s,r)=>s+r.amount*l.building_cost_ratio/100*priceId(b,r.resource_id,'pbuy'),0);
      out.push({m,x,y,cell:b.ct.find(c=>+c.id===b.cells[i])?.name,amt:out1.join('/'),ratio:l.production_ratio,bratio:l.building_cost_ratio,tr,net:val-tr,cost,left:m.max_placeable_count-placed});
    }
  }
  out.sort((a,b2)=>b2.net-a.net);
  const seen=new Map(),res=[];for(const s of out){const n=seen.get(s.m.id)||0;if(n<s.left&&n<2){seen.set(s.m.id,n+1);res.push(s)}if(res.length>=8)break}
  return res;
}
function team(b,m){ // 職種ごとに最安の組み合わせ（0.25人分単位のDP）
  const pool=b.coh.filter(c=>c.can&&c.cost>0).reduce((a,c)=>{a[c.cid]=a[c.cid]||c;return a},{});
  const HEAD=400; // 1人増えるごとの住居負担（定員超過20/日×20日を目安にした仮の重み）
  const list=Object.values(pool).map(c=>({...c,eff:Math.round(c.cost*(b.ratios[c.cid]??100)/100)}));
  let total=0,heads=0,parts=[];
  for(const w of m.required_workers.filter(w=>w.count>0)){
    const need=w.count*4,dp=Array(need+1).fill(null);dp[0]={c:0,h:0,u:[]};
    for(let v=0;v<=need;v++){if(!dp[v])continue;for(const c of list){const g=Math.floor((c.apt[w.aptitude]||0)/25);if(!g)continue;const nv=Math.min(need,v+g),cand={c:dp[v].c+c.eff,h:dp[v].h+1,u:[...dp[v].u,c.name]};if(!dp[nv]||cand.c+cand.h*HEAD<dp[nv].c+dp[nv].h*HEAD)dp[nv]=cand}}
    const r=dp[need];if(!r)return null;total+=r.c;heads+=r.h;
    const cnt={};r.u.forEach(n=>cnt[n]=(cnt[n]||0)+1);parts.push((w.label||roles[w.aptitude]||w.aptitude).replace(/職$/,'')+'：'+Object.entries(cnt).map(([n,k])=>n+'×'+k).join('＋'));
  }
  return {total,heads,parts};
}
function evHit(b,e){if(!e.loc||e.x==null)return '';const m=(e.eff||'').match(/周囲(\d+)マス/);const r=m?+m[1]:0;const hit=(b.fac||[]).filter(f=>{const s=f.size||1;const dx=Math.max(0,f.x-e.x,e.x-(f.x+s-1)),dy=Math.max(0,f.y-e.y,e.y-(f.y+s-1));return Math.max(dx,dy)<=r});return `・発生地点(${e.x},${e.y})`+(m?(hit.length?`・範囲内: ${hit.map(f=>f.name+'('+f.x+','+f.y+')').join('、')}`:'・範囲内の施設なし'):'')}
function evText(b){return (b.ev||[]).map(e=>`${e.name}（残り${e.left}日${evHit(b,e)}${e.imp?'・重要度'+e.imp:''}${e.eff?'・'+e.eff:''}${e.self?'・自力解決可':''}${e.other?'・救援可':''}${e.req?'・救援要請中':''}${e.lock?'・施設停止あり':''}${e.cost?'・対処:'+e.cost:''}）`).join(' / ')}
function fundsText(b){return b.stale?(b.fundsAt?b.funds+'（'+b.fundsAt+'時点）':'不明'):String(b.funds)}
function diffText(b){const s=b.snap;if(!s)return '';const out=[];
  if(!b.stale&&!s.stale&&s.funds!=null)out.push('予算'+(b.funds-s.funds>=0?'+':'')+(b.funds-s.funds));
  const ch=[];for(const r of b.res){const q=s.res?.[r.name];const d=r.amt-(q?q[0]:0);if(d)ch.push(r.name+(d>0?'+':'')+d)}
  if(ch.length)out.push('在庫 '+ch.join('、'));return out.length?`前回（${s.at}）比: `+out.join(' ／ '):''}
function rationText(b){
  const r=b.ration;
  if(!r||b.stale)return '配給: 未取得（操作キャラで再取得）';
  const parts=['配給: 必要量（換算） 食料'+rationNeed(r,'FOOD')+'・水'+rationNeed(r,'WATER')+' / 1人あたり各'+rationFactor(r.level)];
  const forecast=(e,label)=>label+' 水不足'+e.water_short+'・補填'+e.water_compensated+' 食料不足'+e.food_short+'・補填'+e.food_compensated+
    ' 空腹'+e.hungry+'・渇き'+e.thirsty+'・疲弊'+e.fatigue+' リスク'+e.risk_persons+'人分（病気'+(e.risk_probability==null?'不明':Math.round(e.risk_probability*100)+'%')+'）';
  if(b.expected)parts.push(forecast(b.expected,'公式見込み'));
  if(b.expectedEvents&&JSON.stringify(b.expectedEvents)!==JSON.stringify(b.expected))parts.push(forecast(b.expectedEvents,'イベント込み'));
  const items=[...(r.items||[])].sort((a,b)=>a.display_order-b.display_order);
  parts.push('食料庫（在庫/維持、*は所有資源からも消費、!はリスクあり）: '+items.map(i=>i.name+(i.is_risky?'!':'')+(i.eat_from_resources?'*':'')+i.store_amount+'/'+i.keep_amount).join('、'));
  return parts.join(' / ');
}
function orderText(b){
  if(!b.orders||b.stale)return '定期取引: 未取得';
  const lines=b.orders.map(r=>{
    const name=b.res.find(i=>String(i.id)===String(r.resource_id))?.name||'資源#'+r.resource_id;
    return name+(r.auto_buy?' 買'+r.max_buyable+'未満@'+r.limit_buy_order+'以下':'')+(r.auto_sell?' 売'+r.max_unsellable+'超@'+r.limit_sell_order+'以上':'');
  });
  return '定期取引（使用中・@は1000個あたり）: '+(lines.join('、')||'なし');
}
// docs/terrains と同じ地形記号。司令部の周囲4マスまでに絞る。
function localMap(b){
  const h=b.fac.find(f=>f.name==='司令部');
  if(!h||b.cells?.length!==W*W)return '周辺地図: 未取得';
  const chars={1:'.',2:'_',3:'m',4:'~',5:'w',6:'x',7:'W',8:'#',9:'X',10:'M',11:'t',12:',',13:'f',14:'k',15:'T'};
  const o=occ(b),n=h.size||4,x0=Math.max(0,h.x-4),x1=Math.min(W,h.x+n+4),rows=[],under=[];
  for(let y=Math.max(0,h.y-4);y<Math.min(W,h.y+n+4);y++){
    let line='';
    for(let x=x0;x<x1;x++){
      const i=y*W+x,f=o.get(i);
      const tile=chars[b.cells[i]]||'?';
      if(f&&f!==h)under.push(tile);
      line+=f?(f===h?'H':'@'):tile;
    }
    rows.push(y+' '+line);
  }
  if(under.length)rows.push('@の下の地形（各行左から、上の行から順に）: '+under.join(''));
  return '司令部周辺（左端x='+x0+'、右端x='+(x1-1)+'、各行はyと地形）\n'+rows.join('\n');
}
function aiText(mode,only){
  const brief=mode==='brief';const L=['# A.R.C. 領地まとめ【'+(brief?'概要':'詳細')+'】'+(only&&bases[only]?'「'+bases[only].name+'」':'')+'（'+new Date().toLocaleString('ja-JP')+'）'];
  if(!brief)L.push('ルール: 稼働率=職種ごとの充足率の最小値。輸送費=施設の隣接マスまでの最安輸送コスト（毎日予算から）。コンバイン=同種の完成施設が上下左右でつながった塊、代表が塊の最安値、他は高い順にk番目の元値がk×15を超えれば15,30,45…。建築候補の手取りはコンバイン込み。資源価格は表示値/1000が1個あたり。資源を生産・消費しない住居は輸送費0。定員は経路コスト100増ごとに半減（道路・連結の補正あり）。定員超過1人20/日。');
  if(!brief)L.push('地図: H司令部 @他施設 .整地 ,農地 _廃墟 #都市型廃墟 t森林 T深森 m山岳 M高度山岳 k鉱山 ~淡水 w海水 W深海 f漁場 x汚染 X高度汚染 ?不明（左上0,0・右が+x・下が+y）');
  const all=only&&bases[only]?[bases[only]]:Object.values(bases);
  if(brief){
    L.push('拠点 | 予算 | 住民 | 発展度 | 未配属 | 稼働100%未満 | イベント');
    for(const b of all){const idle=b.coh.filter(c=>c.fid==='0'&&c.count>0).map(c=>c.name+c.count).join('・')||'-';
      const low=b.fac.filter(f=>f.rate!=null&&f.rate<100&&!/住宅|長屋|ハウス|公邸|司令部/.test(f.name)).map(f=>`${f.name}(${f.x},${f.y})${f.rate}%`).join('・')||'-';
      L.push(`${b.name}（${b.char}） | ${fundsText(b)} | ${b.pop}/${b.cap} | ${b.exp}/${b.next} | ${idle} | ${low} | ${(b.ev||[]).length?b.ev.map(e=>e.name+'残'+e.left).join('・'):'-'}`)}
    for(const b of all){const d=diffText(b);const ev=evText(b);if(d||ev)L.push('','## '+b.name,...(d?[d]:[]),...(ev?['イベント詳細: '+ev]:[]))}
    // 価格（全拠点共通の想定。最初の拠点の値）
    const r0=all.find(b=>!b.stale)||all[0];if(r0){const pr=r0.res.filter(r=>r.sell||r.buy).map(r=>{const q=r0.snap?.res?.[r.name];const mv=q&&q[1]?((r.sell-q[1])>0?'↑':(r.sell-q[1])<0?'↓':''):'';return `${r.name}${r.sell}/${r.buy}${mv}`});L.push('','相場（売/買・1000個あたり、↑↓は前日比）: '+pr.join('、'))}
    return L.join('\n');
  }
  for(const b of all){
    L.push('','## '+b.name+'（'+b.char+'／'+b.terrain+'／'+b.org+'）',`Lv${b.level} 発展度${b.exp}/${b.next} 予算${fundsText(b)} 貢献度${b.contrib} 住民${b.pop}/${b.cap} データ取得${b.at}`);
    const d=diffText(b);if(d)L.push(d);
    if(b.ship?.length){
      const homes=b.fac.flatMap((f,i)=>f.name!=='司令部'&&b.fm.some(m=>String(m.id)===String(f.fid)&&m.base_population_capacity>0)?['('+f.x+','+f.y+')='+shipB(b).route[i]]:[]);
      if(homes.length)L.push('住居の経路コスト（定員補正前）: '+homes.join('、'));
    }
    {const S=shipB(b);if(S){const base=S.base.reduce((x,v)=>x+v,0);L.push(`輸送費: 合計${S.total}/日${base!==S.total?`（コンバインなしなら${base}）`:''}${S.groups.length?' / コンバイン: '+S.groups.map(g=>g.members.map(i=>b.fac[i]).map(f=>`${f.name}(${f.x},${f.y})`).join('+')+` 計${g.total}`+(g.before!==g.total?`（なしなら${g.before}）`:'')).join(' / '):''}`)}}
    L.push('施設: '+b.fac.map((f,fi)=>`${f.name}(${f.x},${f.y}) 稼働${f.rate??'-'}%${shipB(b)?.cost[fi]?' 輸送'+shipB(b).cost[fi]:''} [${f.flows.map(p=>p.name+(p.v>0?'+':'')+p.v).join(' ')}]`+(f.rate!=null&&f.rate<100?`〈人員 ${b.coh.filter(c=>c.fid===f.id&&c.count>0).map(c=>c.name+c.count).join('・')||'なし'}／充足 ${(f.lab||[]).map(a=>a.label+(a.percent??Math.round(100*a.effective/(a.required||1)))+'%').join('・')}〉`:'')).join(' / '));
    const idle=b.coh.filter(c=>c.fid==='0'&&c.count>0);L.push('未配属: '+(idle.map(c=>c.name+'×'+c.count).join('、')||'なし'));
    L.push('在庫: '+(b.res.filter(r=>r.amt>0).map(r=>r.name+r.amt).join('、')||'なし'));
    if(b.pol){const P=b.pol,r=v=>v?`${v.min}〜${v.max}`:'?';L.push(`政策: 戦略変更の無料まで${P.ct??'?'}日`+(P.inc||P.exp?` / 収支見込み（${P.last?new Date(typeof P.last==='number'&&P.last<1e12?P.last*1000:(/^\d+$/.test(P.last)?+P.last*(+P.last<1e12?1000:1):P.last)).toLocaleString('ja-JP'):'時刻不明'}の試算） 収入${r(P.inc)}・支出${r(P.exp)}`+(P.incE||P.expE?`、イベント込み 収入${r(P.incE)}・支出${r(P.expE)}`:''):'')+(P.lim!=null?` / 予想収支 今日あと${P.avail??'?'}/${P.lim}回無料${P.fcost?'（超過'+P.fcost+'）':''}`:''))}
    if(b.hqEffect)L.push('司令部の効果: '+b.hqEffect);
    if(b.npcEffect)L.push('選択中NPCの効果（稼働条件は別途確認）: '+b.npcEffect);
    L.push(rationText(b),orderText(b),localMap(b));
    L.push('自動売買レート（在庫ありのみ）: '+(b.res.filter(r=>r.amt>0&&(r.psell||r.pbuy)).map(r=>`${r.name}${r.psell?' 売'+r.psell:''}${r.pbuy?' 買'+r.pbuy:''}`).join('、')||'なし'));
    if((b.ev||[]).length)L.push('イベント: '+evText(b));
    L.push('建築候補(手取り/日順): '+suggestions(b).map(s=>`${s.m.name}(${s.x},${s.y})${s.cell}(生産${s.ratio}%・建築費${s.bratio}%) 手取り${Math.round(s.net)} 建築${Math.round(s.cost)}`).join(' / '));
    L.push('最安人員: '+b.fm.filter(m=>m.category_id==='5'&&m.prerequisite_area_level<=b.level).map(m=>{const t=team(b,m);return t?`${m.name}=${t.parts.join('・')}（${t.heads}人 ${t.total}）`:''}).join(' / '));
    L.push('近い実績: '+b.ach.slice().sort((a,c)=>a.rank-c.rank).slice(0,8).map(a=>`${a.name}[${a.cond} ${a.cur}/${a.tgt}]→${a.rew}`).join(' / '));
  }
  const r0=all.find(b=>!b.stale)||all[0];if(r0)L.push('','相場（売/買・1000個あたり、↑↓は前日比）: '+r0.res.filter(r=>r.sell||r.buy).map(r=>{const q=r0.snap?.res?.[r.name];const mv=q&&q[1]?((r.sell-q[1])>0?'↑':(r.sell-q[1])<0?'↓':''):'';return `${r.name}${r.sell}/${r.buy}${mv}${q&&q[1]&&r.sell!==q[1]?'(前'+q[1]+')':''}`}).join('、'));
  return L.join('\n');
}
const Q=`query GetTerritoryDetail($id: ID!){rev2GetTerritoryDetail(id:$id){id name level exp next_level_required_exp funds contribution population housing_capacity shipping_cost_map character{name character_id} organization{name cohort_price_ratios{id price_ratio}} terrain{name map_cells} cell_types{id name color shipping_cost} facility_masters{id name effect_text category_id size max_placeable_count gain_exp base_build_cost prerequisite_area_level base_population_capacity required_workers{aptitude label count} building_materials{resource_id amount} production_materials{resource_id amount} location_conditions{cell_type_id acceptable building_cost_ratio production_ratio}} facilities{id facility_id name x y size level is_building shipping_active required_workers{aptitude count} labor{operating_rate aptitudes{aptitude label required effective percent}} production_flows{name amount computed}} cohorts{cohort_id facility_id name count recruit_cost can_recruit aptitudes{aptitude value}} resources{resource_id name amount sell_rate buy_rate policy_sell_rate policy_buy_rate} events{name effect_text remain_turn importance can_resolve_self cost_summary x y has_location can_resolve_other help_requested locks_facility} support_npc{selected{effect_text}} policy{expected_income{min max} expected_expense{min max} expected_income_with_events{min max} expected_expense_with_events{min max} last_forecast_at forecast_daily_limit available_forecasts_today forecast_cost days_until_strategy_free ${RATION_FIELDS} ${STRATEGIES}}}}`;
const AQ='query GetTerritoryAchievements($territoryId: ID!, $page: Int, $status: Rev2TerritoryAchievementStatusFilter){rev2GetTerritoryAchievements(territory_id:$territoryId,page:$page,status:$status){totalCount items{name condition_text reward_text progress_current progress_target is_cleared is_hidden rank}}}';
async function fetchAch(id){const all=[];for(let p=1;p<=5;p++){const r=await fetch('/graphql?opname=GetTerritoryAchievements',{method:'POST',credentials:'include',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({operationName:'GetTerritoryAchievements',variables:{territoryId:id,page:p,status:'UNCLEARED'},query:AQ})});const it=(await r.json())?.data?.rev2GetTerritoryAchievements?.items||[];all.push(...it);if(it.length<50)break}return all}
// 実績は2026-12-07のAPI変更で別クエリに分離→取得して従来どおり achievements に差し込む
async function fetchOne(id){const r=await fetch('/graphql?opname=GetTerritoryDetail',{method:'POST',credentials:'include',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({operationName:'GetTerritoryDetail',variables:{id},query:Q})});const txt=await r.text();try{const o=JSON.parse(txt);const t=o?.data?.rev2GetTerritoryDetail;if(t){t.achievements=await fetchAch(id).catch(()=>[]);return JSON.stringify(o)}}catch(e){}return txt}
async function refreshAll(list,onStep,sw){try{bases=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){bases={}}const errs=[];const sl=ms=>new Promise(r=>setTimeout(r,ms));
  const parseT=txt=>{try{return JSON.parse(txt)?.data?.rev2GetTerritoryDetail}catch(e){return null}};const start=sw&&sw.get();let moved=false;
  try{for(const [k,id] of list.entries()){onStep&&onStep(k+1,list.length);
    try{let txt=await fetchOne(id);const t=parseT(txt);
      if(sw&&t&&!t.achievements?.length&&!(t.funds>0)&&t.character?.character_id){await sw.change(t.character.character_id);moved=true;await sl(700);txt=await fetchOne(id)}
      const m=ingest(txt);if(!/読み込みました/.test(m))errs.push(id+': '+m)}catch(e){errs.push(id+': '+e.message)}await sl(600)}}
  finally{if(sw&&moved&&start){try{await sw.change(start)}catch(e){errs.push('元のキャラに戻せませんでした')}}}
  return errs}
return {refreshAll,aiText,has:id=>!!bases[id]};
})();

// 「…」メニュー
function copyOut(t,label){const done=()=>msg(label+'をコピーしました（'+t.length.toLocaleString()+'文字）');
  return Promise.race([navigator.clipboard.writeText(t),new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),2000))]).then(done,()=>{const m=$('#copybox');m.style.display='flex';const ta=m.querySelector('textarea');ta.value=t;ta.focus();ta.select();msg('自動コピーできなかったので、出てきた欄からコピーしてください')})}
async function runSummary(mode,onlyCur){if(busy)return;busy=true;const list=onlyCur?[cur]:ids.slice();
  try{const sw=LS.get('arc-senbura-sumswitch',false)?{get:()=>active,change:async c=>{await changeChar(c);setActive(c)}}:null;
    const errs=await BRD.refreshAll(list,(k,n)=>msg(`まとめ用に読み込み中 ${k}/${n}…${sw?'（キャラを切り替えて読み、最後に戻します）':'（読み取りのみ）'}`),sw);renderTabs();
    const warning=errs.length?'注意: 一部の再取得に失敗。各拠点のデータ取得日時を確認してください。\n':'';
    await copyOut(warning+BRD.aiText(mode,onlyCur?cur:undefined),onlyCur?'この拠点のまとめ（詳細）':mode==='brief'?'全拠点のまとめ（概要）':'全拠点のまとめ（詳細）');
    if(errs.length)msg('一部読めませんでした: '+errs.join(' / '),1)}
  catch(e){msg('まとめ作成に失敗: '+e.message,1)}busy=false}
$('#sumsw').checked=LS.get('arc-senbura-sumswitch',false);$('#sumsw').onchange=e=>LS.set('arc-senbura-sumswitch',e.target.checked);
$('#more').onclick=e=>{e.stopPropagation();const m=$('#moremenu');m.style.display=m.style.display==='block'?'none':'block'};
R.addEventListener('click',e=>{if(!e.target.closest('#moremenu')&&e.target.id!=='more'&&e.target.id!=='sumsw')$('#moremenu').style.display='none'});
R.querySelectorAll('[data-sum]').forEach(b=>b.onclick=()=>{$('#moremenu').style.display='none';const v=b.dataset.sum;if(v==='one'&&!cur)return msg('拠点を選んでください',1);runSummary(v==='brief'?'brief':'full',v==='one')});
$('#copybox').querySelector('[data-cbclose]').onclick=()=>{$('#copybox').style.display='none'};
$('#copybox').querySelector('[data-cbcopy]').onclick=async e=>{const b=e.currentTarget,ta=$('#copybox textarea');let ok=false;try{await navigator.clipboard.writeText(ta.value);ok=true}catch(err){ta.focus();ta.select();try{ok=document.execCommand('copy')}catch(e2){}}
  b.textContent=ok?'コピーしました':'Ctrl+Cでコピーしてください';if(ok)msg('まとめをコピーしました（'+ta.value.length.toLocaleString()+'文字）');setTimeout(()=>b.textContent='コピー',2000)};

// ---------- 右パネル ----------
const TABS=[['cell','マス'],['people','人材'],['res','資源'],['ev','イベント'],['ration','配給'],['pol','自動売買'],['npc','NPC'],['ach','実績'],['list','施設一覧']];
function renderAll(){renderTabs();renderSide();draw()}
function renderSide(){
  $('#nav').innerHTML=TABS.map(([k,l])=>`<button data-nav="${k}" class="${tab===k?'on':''}">${l}${k==='ev'&&d?.events?.length?' '+d.events.length:''}${k==='ach'&&d?.pending_achievement_clears?.length?' <b class="good">★'+d.pending_achievement_clears.length+'</b>':''}</button>`).join('');
  R.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>{tab=b.dataset.nav;renderSide()});
  const p=$('#pane');if(!d){p.innerHTML='<p class="sub">拠点を選んでください。</p>';return}
  p.innerHTML=({cell:paneCell,people:panePeople,res:paneRes,ev:paneEv,ration:paneRation,pol:panePol,npc:paneNpc,ach:paneAch,list:paneList}[tab])();
  bindPane();
}
const binds=[];function on(sel,fn){binds.push([sel,fn])}
function bindPane(){for(const [s,fn] of binds.splice(0)){R.querySelectorAll(s).forEach(fn)}}

// 施設の編集で同じ人を複数の職種に使わない。現職から外した人は保存後に再利用できる。
function poolLeft(c,st,asg){
  const prefix=c.cohort_id+':'+c.specialization_id+':';
  return c.count-Object.keys(st).filter(k=>k.startsWith(prefix)).reduce((n,k)=>n+Math.max(0,st[k]-(asg[k]||0)),0);
}
// 1職種を満たす組合せ。人数ごとに同じ充足量で最安の案を残し、割高で人数も多い案を除く。
function hirePlans(need,room,choices){
  if(!(need>0&&room>0))return [];
  choices=choices.filter(c=>c.value>0&&c.cost>0&&Number.isFinite(c.cost));
  if(!choices.length)return [];
  const limit=Math.min(room,Math.ceil(need/Math.min(...choices.map(c=>c.value))));
  let row=new Map([[0,{cost:0}]]),best=Infinity;
  const out=[];
  for(let n=1;n<=limit&&row.size;n++){
    const next=new Map();
    for(const [v,prev] of row)for(const c of choices){
      const k=Math.min(need,v+c.value),cost=prev.cost+c.cost;
      if(cost>=best||cost>=(next.get(k)?.cost??Infinity))continue;
      next.set(k,{cost,prev,c});
    }
    const full=next.get(need);
    if(full){
      const counts=new Map();
      for(let x=full;x.c;x=x.prev)counts.set(x.c,(counts.get(x.c)||0)+1);
      best=full.cost;out.push({heads:n,cost:best,counts});next.delete(need);
    }
    row=next;
  }
  return out.reverse();
}
function hiringSection(w,need,pool,st,asg,changed){
  if(need<=0||isHidden())return '';
  const label=esc(w.label||w.aptitude);
  const people=pool.map(c=>({c,value:Number(c.aptitudes?.find(a=>a.aptitude===w.aptitude)?.value)||0,
    cost:Math.round(c.recruit_cost*ratio(c.cohort_id)/100)}));
  let left=need;
  const idle=[];
  for(const {c,value} of people.filter(p=>p.value>0).sort((a,b)=>b.value-a.value)){
    const count=Math.min(poolLeft(c,st,asg),Math.ceil(left/value));
    if(count>0){idle.push([c,count]);left-=value*count}
    if(left<=0)break;
  }
  const room=d.housing_capacity-d.population;
  let h=`<div class="sub">不足 ${need/100}人分 ・ 住居の空き ${Math.max(0,room)}人</div>`;
  if(idle.length){
    h+=`<button data-idle="${esc(w.aptitude)}">未配属の${idle.map(([c,n])=>esc(c.name)+'×'+n).join('・')}を配置案に追加</button>`;
    on('[data-idle]',b=>{if(b.dataset.idle===w.aptitude)b.onclick=()=>{
      for(const [c,n] of idle){const k=c.cohort_id+':'+c.specialization_id+':'+w.aptitude;st[k]=(st[k]||0)+n}
      renderSide();
    }});
  }
  if(left<=0)return h;
  const plans=hirePlans(left,room,people.filter(p=>p.c.can_recruit));
  if(!plans.length)return h+'<p class="sub">現在の空きと募集できる人材では、この職種の不足を埋められません。</p>';
  const pending=Object.values(d.__hire||{}).some(Boolean);
  const locked=pending||changed||idle.length>0;
  h+=`<div class="sub">${label}の募集案（${idle.length?'未配属を使った後・':''}費用順、組織補正込み）</div>`;
  const options=plans.length>3?[plans[0],plans[1],plans.at(-1)]:plans;
  options.forEach((p,i)=>{
    const key=w.aptitude+':'+i;
    const names=[...p.counts].map(([a,n])=>esc(a.c.name)+'×'+n).join('・');
    const extra=p.heads*rationFactor(d.level);
    h+=`<div class="row"><span>${names}（${p.heads}人）<br>約${fmt(p.cost)} ・ ${p.cost>d.funds?'予算不足':'残り約'+fmt(d.funds-p.cost)}
      <br><span class="sub">食料・水 各+${extra}人分/日</span></span>
      <button data-recruit-plan="${esc(key)}" ${locked||p.cost>d.funds?'disabled':''}>募集欄へ</button></div>`;
    on('[data-recruit-plan]',b=>{if(b.dataset.recruitPlan===key)b.onclick=()=>{
      if(locked||p.cost>d.funds||Object.values(d.__hire||{}).some(Boolean))return;
      d.__hire=Object.fromEntries([...p.counts].map(([a,n])=>[a.c.id,n]));
      tab='people';renderSide();
    }});
  });
  const note=pending?'人材タブに編集中の募集・退去があります。':changed||idle.length?'先に未配属の人を配置して保存してください。':'募集後はこの施設に戻って配置を保存してください。';
  return h+'<div class="sub">'+note+'</div>';
}
// 持っているアイテムで施設を置く（市長公邸など）
function itemSection(x,y){
  const own=facItems&&facItems.cid===d.character?.character_id?facItems:null;
  const placed=id=>d.facilities.filter(f=>String(f.facility_id)===String(id)).length;
  const isFull=m=>m.max_placeable_count>0&&placed(m.id)>=m.max_placeable_count;
  const groups=new Map();
  for(const i of own?.list||[]){const k=String(i.use_param);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(i)}
  const cards=[...groups].map(([id,items])=>{
    const it=items.find(i=>!i.unusable_reason)||items[0],m=fmOf(id);
    const chk=m?moveCheck({facility_id:id,size:m.size||1},x,y):null;
    const why=it.unusable_reason||(!m?'この拠点では置く条件が分かりません。公式の画面で使ってください':
      m.prerequisite_area_level>d.level?`拠点Lv${m.prerequisite_area_level}が必要です`:isFull(m)?'この拠点ではもう上限まで置いています':chk.ok?'':chk.why);
    const sd=m&&!why?shipDelta(l=>l.push({key:'new',fid:id,x,y,size:m.size||1,built:true,active:true,billable:m.production_materials?.length!==0})):null;
    const info=[m?.gain_exp?'発展+'+m.gain_exp:'',m?.base_population_capacity?'基本定員+'+m.base_population_capacity+'（経路・連結で変動）':'',sd!=null?'輸送費 '+(sd>=0?'+':'')+fmt(sd)+'/日':''].filter(Boolean).join('・');
    if(!why)on('[data-useitem]',b=>{if(b.dataset.useitem===String(it.id))b.onclick=()=>{
      const cid=own.cid;
      ask(`${d.name}\n(${x},${y}) に「${it.name}」をアイテムで置きます。\n${info?info+'\n':''}費用 予算・資材ともなし\n所持品「${it.name}」を1個使います（元に戻せません）。\n\nよろしいですか？`).then(ok=>{if(!ok)return;
        act('アイテムで置く',()=>M.useItem({character_id:cid,item_id:String(it.id),params:[String(x),String(y)]}))})}});
    return `<div class="card"><div class="row"><b>${esc(it.name)}</b><span class="sub">所持 ${items.length}個${it.is_item_locked?'・ロック中':''}</span></div>${info?`<div class="sub">${esc(info)}</div>`:''}
    ${m?.effect_text?`<details><summary class="sub">効果</summary><div class="sub">${esc(m.effect_text)}</div></details>`:''}
    <div class="row"><span>${why?`<span class="bad">${esc(why)}</span>`:'費用なし・アイテムを1個使用'}</span><button class="go" data-useitem="${esc(it.id)}" ${why?'disabled':''}>置く</button></div></div>`});
  // 持っていない（または確かめられない）報酬施設は、手に入れ方だけ知らせる
  const rest=d.facility_masters.filter(m=>m.can_buy===false&&rewardFac[m.name]&&!groups.has(String(m.id))&&!isFull(m));
  const state=!own?'持っているかは、操作キャラに切り替えると分かります':own.err?'所持品を読めませんでした（'+own.err+'）。↻ で読み直せます':!own.list?'所持品を確認中…':'未所持';
  const notes=rest.map(m=>`<div class="sub">${esc(m.name)}：実績「${esc(rewardFac[m.name])}」の報酬アイテムで置きます（${esc(state)}）</div>`);
  return cards.length||notes.length?`<h3>アイテムで置く</h3>${cards.join('')}${notes.join('')}`:'';
}
function paneCell(){
  if(!sel)return '<p class="sub">地図のマスをクリックすると、ここに建築・整地・人員配置が出ます。<br>ホイールで拡大縮小、ドラッグで移動、⌂で司令部へ。</p>';
  const {x,y}=sel,ct=ctOf(cellT(x,y)),f=occ().get(y*W()+x);
  let h=`<h3>(${x}, ${y}) ${esc(ct?.name)}</h3><div class="sub">${f?esc(shipText(f)):'ここに建てたときの輸送費（単独） '+(baseShip(x,y,1)??'-')+'/日'}</div>`;
  const evs=(d.events||[]).filter(e=>e.has_location&&e.x===x&&e.y===y);if(evs.length)h+=evs.map(e=>`<div class="card">◆ <b>${esc(e.name)}</b> 残り${e.remain_turn}日<br><span class="sub">${esc(e.cost_summary)}</span>${e.effect_text?`<div class="sub" style="white-space:pre-wrap">${esc(e.effect_text)}</div>`:''}<div class="sub">話・解決はイベントタブで</div></div>`).join('');
  if(f)return h+paneFacility(f);
  const sn=d.support_npc;
  if(sn?.selected){h+=`<div class="card"><div class="row"><span>サポートNPC「${esc(sn.selected.name)}」の家${sn.house?` 現在(${sn.house.x}, ${sn.house.y})`:'（未設置）'}</span><button data-npchere>ここへ${sn.house?'移す':'置く'}</button></div><div class="sub">効果範囲 周囲${sn.selected.effect_range??'-'}マス・設置/移動は無料</div></div>`;
    on('[data-npchere]',b=>b.onclick=()=>{ask(`${d.name}\nサポートNPC「${sn.selected.name}」の家を (${x},${y}) に${sn.house?'移します（現在 '+sn.house.x+','+sn.house.y+'）':'置きます'}。\n必要予算 無料\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
      act('NPCハウス',()=>M.npcHouse({territory_id:cur,x,y}))});})}
  h+=itemSection(x,y);
  // 建築
  const opts=buildOptions(x,y);
  h+=`<h3>建てる（${opts.filter(o=>!o.full).length}件）</h3>`;
  h+=opts.map((o,i)=>{const m=o.m;const prod=(m.production_materials||[]).map(p=>(resOf(p.resource_id)?.name||'')+Math.round(p.amount*o.pr/100)).join('・');const need=o.need.map(n=>`${esc(n.name)} ${fmt(n.req)}${n.short?`<span class="bad">（不足${fmt(n.short)}→購入${fmt(n.buyCost)}${n.canBuy?'':'・購入不可'}）</span>`:''}`).join('、');
    const cannot=o.full||o.need.some(n=>n.short&&!n.canBuy)||(!isHidden()&&o.total>d.funds);
    const sd=shipDelta(l=>l.push({key:'new',fid:String(m.id),x,y,size:m.size||1,built:true,active:true,billable:m.production_materials?.length!==0}));
    return `<div class="card"><div class="row"><b>${esc(m.name)}</b><span class="sub">${esc(o.cat)}${m.size>1?' '+m.size+'×'+m.size:''}</span></div>
    <div class="sub">${prod?'生産/日 '+esc(prod)+'（×'+o.pr/100+'）・':''}建築費×${o.br/100}${m.gain_exp?'・発展+'+m.gain_exp:''}${m.base_population_capacity?'・基本定員+'+m.base_population_capacity+'（経路・連結で変動）':''}${sd!=null?'・輸送費 +'+fmt(sd)+'/日（完成後）':''}${(m.required_workers||[]).filter(w=>w.count>0).length?'・人員 '+m.required_workers.filter(w=>w.count>0).map(w=>esc(w.label)+w.count).join(' '):''}</div>
    <div>${need}</div>${m.effect_text?`<details><summary class="sub">効果</summary><div class="sub">${esc(m.effect_text)}</div></details>`:''}
    <div class="row"><span>合計 約<b>${fmt(o.total)}</b>${o.full?' <span class="bad">上限</span>':''}</span><button class="go" data-build="${i}" ${cannot?'disabled':''}>建てる</button></div></div>`}).join('')||'<p class="sub">このマスに建てられる施設はありません（整地すると変わります）。</p>';
  on('[data-build]',b=>b.onclick=()=>{const o=opts[+b.dataset.build];
    const lines=o.need.map(n=>`・${n.name} ${fmt(n.req)}${n.short?`（不足${fmt(n.short)}を約${fmt(n.buyCost)}で購入）`:''}`).join('\n');
    ask(`${d.name}\n(${x},${y}) に「${o.m.name}」を建てます。\n${lines}\n合計 約${fmt(o.total)}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    const rates=o.need.filter(n=>n.rid!=='0').map(n=>({resource_id:n.rid,buy_rate:resOf(n.rid)?.buy_rate??0}));
    act('建築',()=>M.bulkBuild({territory_id:cur,plans:[{facility_master_id:String(o.m.id),x,y,payment:'FULL'}],rates}))});});
  // 整地
  const dev=(ct?.develop_costs||[]).map(c=>({...c,ct:ctOf(c.to_cell_type_id)})).filter(c=>c.ct).sort((a,b)=>((b.ct.name==='整地')-(a.ct.name==='整地'))||((/汚染/.test(a.ct.name))-(/汚染/.test(b.ct.name)))||a.cost-b.cost);
  if(dev.length){h+=`<h3>整地</h3><div class="row" style="display:flex;gap:6px"><select id="devTo">${dev.map(c=>`<option value="${esc(c.to_cell_type_id)}" ${c.ct.name==='整地'?'selected':''}>${/汚染/.test(c.ct.name)?'⚠ ':''}${esc(c.ct.name)}（${fmt(c.cost)}）</option>`).join('')}</select><button id="devGo">整地する</button></div>`;
    on('#devGo',b=>b.onclick=()=>{const to=$('#devTo').value,c=dev.find(c=>String(c.to_cell_type_id)===to);ask(`${d.name}\n(${x},${y}) を「${ct.name}」→「${c.ct.name}」に整地します。費用 ${fmt(c.cost)}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
      act('整地',()=>M.develop({territory_id:cur,x,y,cell_type_id:String(to),rates:[]}))});})}
  return h;
}
function paneFacility(f){
  const fm=fmOf(f.facility_id)||{};const rate=f.labor?.operating_rate;
  let h=`<div class="card"><div class="row"><b>${esc(f.name)}</b><span class="sub">Lv${f.level??1}${f.is_building?' <span class="bad">建築中</span>':''}${f.is_specializing?' <span class="chip">特殊化申請中</span>':''}${f.tile_source_type&&f.tile_source_type!=='NONE'?' <span class="chip">見た目:'+esc(f.tile_source_type)+'</span>':''}</span></div>${f.image_url?`<img src="${esc(f.image_url)}" alt="" style="max-width:96px;max-height:96px;display:block;margin:4px 0">`:''}
  <div>稼働率 <b class="${rate!=null&&rate<100?'bad':'good'}">${rate??'-'}%</b>　${(f.production_flows||[]).map(p=>esc(p.name)+' '+(p.computed>0?'+':'')+fmt(p.computed??p.amount)).join('、')}</div>
  ${fm.effect_text?`<div style="white-space:pre-wrap">効果　${esc(fm.effect_text)}</div>`:''}
  ${(f.building_materials||[]).filter(b=>b.paid_amount<b.required_amount).length?`<div class="bad">未払い資材: ${f.building_materials.filter(b=>b.paid_amount<b.required_amount).map(b=>esc(b.name)+' '+b.paid_amount+'/'+b.required_amount).join('、')}（支払いは公式画面で）</div>`:''}</div>`;
  const req=(f.required_workers||fm.required_workers||[]).filter(w=>w.count>0);
  if(req.length){
    // 現在の配置（編集用）
    const asg={};for(const c of f.cohorts||[])if(c.count>0){const k=c.cohort_id+':'+c.specialization_id+':'+c.aptitude;asg[k]=(asg[k]||0)+c.count}
    const pool=d.cohorts.filter(c=>String(c.facility_id)==='0');
    const avail=k=>{const [cid,sp]=k.split(':');return pool.filter(c=>String(c.cohort_id)===cid&&String(c.specialization_id)===sp).reduce((s,c)=>s+poolLeft(c,st,asg),0)};
    const apt=(cid,a,sp)=>{const c=d.cohorts.find(c=>String(c.cohort_id)===String(cid)&&String(c.specialization_id)===String(sp));return c?.aptitudes?.find(x=>x.aptitude===a)?.value??0};
    const st=f.__edit||(f.__edit={...asg});
    const changed=JSON.stringify(Object.entries(st).filter(([,v])=>v>0).sort())!==JSON.stringify(Object.entries(asg).sort());
    const lab=Object.fromEntries((f.labor?.aptitudes||[]).map(a=>[a.aptitude,a]));
    h+=`<h3>人員</h3>`;
    for(const w of req){
      const keys=Object.keys(st).filter(k=>k.split(':')[2]===w.aptitude);
      const sum=keys.reduce((s,k)=>s+st[k]*apt(k.split(':')[0],w.aptitude,k.split(':')[1]),0)/100;
      h+=`<div class="card"><div class="row"><b>${esc(w.label)}</b><span>必要 ${w.count}・現在 ${lab[w.aptitude]?.effective??'-'} → 編集後 <b class="${sum<w.count?'bad':'good'}">${+sum.toFixed(2)}</b></span></div><table>
      ${keys.map(k=>{const [cid]=k.split(':');const nm=d.cohorts.find(c=>String(c.cohort_id)===cid)?.name;return `<tr><td>${esc(nm)} <span class="sub">適性${apt(cid,w.aptitude,k.split(':')[1])}</span></td><td class="n"><span class="qty"><button data-ad="${esc(k)}" data-v="-1">−</button><b>${st[k]}</b><button data-ad="${esc(k)}" data-v="1" ${avail(k)<=0&&st[k]>=(asg[k]||0)?'disabled':''}>＋</button></span></td></tr>`}).join('')}
      </table><select data-addapt="${esc(w.aptitude)}"><option value="">＋ 未配属から追加…</option>${pool.filter(c=>c.count>0).map(c=>{const k=c.cohort_id+':'+c.specialization_id+':'+w.aptitude;const left=poolLeft(c,st,asg);return left>0?`<option value="${esc(k)}">${esc(c.name)}（適性${apt(c.cohort_id,w.aptitude,c.specialization_id)}・残${left}）</option>`:''}).join('')}</select>${hiringSection(w,Math.round((w.count-sum)*100),pool,st,asg,changed)}</div>`}
    h+=`<div class="row" style="display:flex;gap:6px;justify-content:flex-end"><button data-reset ${changed?'':'disabled'}>元に戻す</button><button class="go" data-save ${changed?'':'disabled'}>配置を保存</button></div>
    <p class="sub">募集案は職種ごとの目安です。「募集欄へ」ではまだ募集されません。</p>`;
    on('[data-ad]',b=>b.onclick=()=>{const k=b.dataset.ad;st[k]=Math.max(0,(st[k]||0)+ +b.dataset.v);renderSide()});
    on('[data-addapt]',s=>s.onchange=()=>{if(s.value){st[s.value]=(st[s.value]||0)+1;renderSide()}});
    on('[data-reset]',b=>b.onclick=()=>{f.__edit=null;renderSide()});
    on('[data-save]',b=>b.onclick=()=>{const lines=Object.entries(st).filter(([,v])=>v>0).map(([k,v])=>{const [cohort_id,specialization_id,aptitude]=k.split(':');return{cohort_id,specialization_id,aptitude,count:v}});
      const txt=lines.map(l=>`・${d.cohorts.find(c=>String(c.cohort_id)===l.cohort_id)?.name}×${l.count}（${req.find(w=>w.aptitude===l.aptitude)?.label||l.aptitude}）`).join('\n')||'（全員外す）';
      ask(`${d.name}\n${f.name}(${f.x},${f.y}) の人員をこうします:\n${txt}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
      act('人員配置',()=>M.assign({facility_id:String(f.id),lines}))});});
  }
  if(String(f.facility_id)!=='1')h+=remodelSection(f,fm);
  h+=`<h3>移設</h3><button data-move>地図で移設先を選ぶ${fm.move_cost!=null?'（予算 '+fmt(fm.move_cost)+'）':''}</button>${String(f.facility_id)==='1'?' <span class="bad sub">司令部を動かすと全施設の輸送費が変わります</span>':''}`;
  on('[data-move]',b=>b.onclick=()=>startMove(f));
  if(fm.can_destroy!==false&&String(f.facility_id)!=='1'){
    const wait=f.days_until_removable>0;
    h+=`<h3>撤去</h3><button class="ng" data-destroy ${wait?'disabled':''}>撤去する${fm.base_destroy_cost?'（'+fmt(fm.base_destroy_cost)+'）':''}</button>${wait?` <span class="sub">あと${f.days_until_removable}日は撤去できません</span>`:''}`;
    on('[data-destroy]',b=>b.onclick=()=>{ask(`${d.name}\n${f.name}(${f.x},${f.y}) を撤去します。元に戻せません。\n配属中の人員は未配属に戻ります（と思われます）。\n\n本当に撤去しますか？`).then(async ok=>{if(!ok)return;act('撤去',()=>M.destroy({facility_id:String(f.id)}))});});
  }
  return h;
}

// ---------- 改築 ----------
function remodelOptions(f,fm){
  const sz=f.size||1,special=new Set((fm.remodel_target_ids||[]).map(String)),placed={};for(const g of d.facilities)placed[g.facility_id]=(placed[g.facility_id]||0)+1;
  const out=[];
  for(const m of d.facility_masters){if(String(m.id)===String(f.facility_id)||String(m.id)==='1'||(m.size||1)!==sz||m.can_buy===false)continue;
    if(m.prerequisite_area_level>d.level)continue;
    let ok=true,pr=100,br=100;for(let dy=0;dy<sz;dy++)for(let dx=0;dx<sz;dx++){const ct=String(cellT(f.x+dx,f.y+dy));if(m.allowed_cell_type_ids&&!m.allowed_cell_type_ids.map(String).includes(ct))ok=false;const lc=m.location_conditions?.find(l=>String(l.cell_type_id)===ct);if(lc&&!lc.acceptable)ok=false;if(dx===0&&dy===0&&lc){pr=lc.production_ratio??100;br=lc.building_cost_ratio??100}}
    if(!ok)continue;const full=m.max_placeable_count>0&&(placed[m.id]||0)>=m.max_placeable_count;
    const sd=shipDelta(l=>{const r=l.find(z=>z.key===String(f.id));if(r){r.fid=String(m.id);r.billable=m.production_materials?.length!==0}});
    out.push({m,pr,br,full,special:special.has(String(m.id)),sd});}
  out.sort((a,b)=>(b.special-a.special)||(a.full-b.full)||String(a.m.category_id).localeCompare(String(b.m.category_id))||a.m.base_build_cost-b.m.base_build_cost);
  return out;
}
function remodelSection(f,fm){
  if(f.is_building)return '';
  const opts=remodelOptions(f,fm);if(!opts.length)return `<h3>改築</h3><p class="sub">同じ広さで、この地形に建てられる別の施設がありません。</p>`;
  const st=f.__rm||(f.__rm={to:'',imp:null,err:null,loading:false});
  let h=`<h3>改築</h3><div class="sub">壊さずに同じ広さの別の施設へ建て替え。道路・橋の上位への差し替えは差額だけ。</div><div class="row" style="display:flex;gap:6px"><select id="rmTo"><option value="">建て替え先を選ぶ…</option>${opts.map(o=>`<option value="${esc(o.m.id)}" ${String(o.m.id)===st.to?'selected':''} ${o.full?'disabled':''}>${o.special?'★ ':''}${esc(o.m.name)}${o.full?'（上限）':''}${o.sd?`（輸送${o.sd>0?'+':''}${fmt(o.sd)}）`:''}</option>`).join('')}</select><button id="rmEst" ${st.to?'':'disabled'}>見積もり</button></div>`;
  const o=opts.find(o=>String(o.m.id)===st.to);
  if(o){const prod=(o.m.production_materials||[]).map(p=>(resOf(p.resource_id)?.name||'')+Math.round(p.amount*o.pr/100)).join('・');
    h+=`<div class="sub">${prod?'生産/日 '+esc(prod)+'（×'+o.pr/100+'）・':''}輸送費 ${o.sd>0?'+':''}${fmt(o.sd??0)}/日（コンバイン込み）${(o.m.required_workers||[]).filter(w=>w.count>0).length?'・人員 '+o.m.required_workers.filter(w=>w.count>0).map(w=>esc(w.label)+w.count).join(' '):''}</div>`}
  if(st.loading)h+='<p class="sub">見積もり中…</p>';
  if(st.err)h+=`<p class="bad">${esc(st.err)}</p>`;
  const I=st.imp;
  if(I&&o){let funds=0,buy=0;const rates=[],lines=[],errs=[];
    for(const c of I.costs||[]){if(c.is_funds){funds+=c.required;continue}if(c.required<=0)continue;const short=Math.max(0,c.required-c.owned);
      if(!short){lines.push(`${esc(c.name)} ${fmt(c.required)}（所持${fmt(c.owned)}）`);continue}
      const r=resOf(c.resource_id);if(c.can_buy!==true||!r||!(r.buy_rate>0)){errs.push(`「${c.name}」が不足しています。`);lines.push(`<span class="bad">${esc(c.name)} ${fmt(c.required)}（不足${fmt(short)}・購入不可）</span>`);continue}
      const bc=Math.ceil(short*r.buy_rate/1000);buy+=bc;rates.push({resource_id:String(c.resource_id),buy_rate:r.buy_rate});lines.push(`${esc(c.name)} ${fmt(c.required)}<span class="bad">（不足${fmt(short)}→購入約${fmt(bc)}）</span>`)}
    const total=funds+buy;if(!isHidden()&&total>d.funds)errs.push('予算が足りません。');
    const popLess=I.population_capacity_after<I.resident_count;if(popLess)errs.push('住居が足りなくなります（住人'+I.resident_count+'人）。');
    const pd=(I.production_deltas||[]).filter(p=>p.delta).map(p=>`${esc(p.name)} ${p.delta>0?'+':''}${fmt(p.delta)}`).join('、');
    const af=(I.affect_changes||[]).map(a=>`${esc(a.facility_name)}の${esc(a.item_label)} ${esc(a.before)}→${esc(a.after)}`).join('、');
    h+=`<div class="card">${I.is_special_route?'<div class="good">差額だけの建て替え</div>':''}<div>予算 ${fmt(funds)}${buy?` ＋購入 約${fmt(buy)}`:''} → 合計 約<b>${fmt(total)}</b></div>${lines.length?`<div class="sub">${lines.join('、')}</div>`:''}
      ${pd?`<div class="sub">生産の変化/日: ${pd}</div>`:''}${af?`<div class="sub">周りへの影響: ${af}</div>`:''}
      <div class="sub">定員 ${I.population_capacity_before}→${I.population_capacity_after}・発展 ${I.exp_before}→${I.exp_after}${I.level_after!==I.level_before?`・<span class="bad">Lv${I.level_before}→${I.level_after}</span>`:''}</div>
      ${errs.length?`<div class="bad">${errs.map(esc).join('<br>')}</div>`:''}
      <div class="row" style="text-align:right"><span></span><button class="go" id="rmGo" ${errs.length?'disabled':''}>改築する</button></div></div>`;
    on('#rmGo',b=>b.onclick=()=>{ask(`${d.name}\n${f.name}(${f.x},${f.y}) を「${o.m.name}」に改築します。\n合計 約${fmt(total)}（予算${fmt(funds)}${buy?'＋購入約'+fmt(buy):''}）\n輸送費 ${o.sd>0?'+':''}${fmt(o.sd??0)}/日\n配属中の人員がどうなるかは公式の挙動しだいです。\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
      act('改築',()=>M.remodel({facility_id:String(f.id),to_facility_master_id:String(o.m.id),rates}))});});
  }
  on('#rmTo',s=>s.onchange=()=>{st.to=s.value;st.imp=null;st.err=null;renderSide()});
  on('#rmEst',b=>b.onclick=async()=>{if(!st.to)return;st.loading=true;st.err=null;st.imp=null;renderSide();
    try{await ensureOwner();st.imp=await remodelImpact(f.id,st.to)}catch(e){st.err='見積もりに失敗: '+e.message}st.loading=false;renderSide()});
  return h;
}
function panePeople(){
  if(isHidden())return '<p class="bad">操作キャラではないので人材が見えません。↻（タブでキャラも切替をオン）で読み直してください。</p>';
  const pool=d.cohorts.filter(c=>String(c.facility_id)==='0');
  const assigned=cid=>d.cohorts.filter(c=>String(c.cohort_id)===String(cid)&&String(c.facility_id)!=='0').reduce((s,c)=>s+c.count,0);
  const st=d.__hire||(d.__hire={});
  let cost=0,heads=0;for(const c of pool){const v=st[c.id]||0;if(v>0){cost+=Math.round(c.recruit_cost*ratio(c.cohort_id)/100)*v;heads+=v}else if(v<0)cost+=c.dismiss_cost*-v,heads+=v}
  let h=`<h3>人材（住民 ${fmt(d.population)}/${fmt(d.housing_capacity)}・空き ${fmt(d.housing_capacity-d.population)}）</h3><table><tr><th>職種</th><th class="n">価格</th><th class="n">配属</th><th class="n">未配属</th><th class="n">増減</th></tr>
  ${pool.filter(c=>c.can_recruit||c.count>0).map(c=>{const p=Math.round(c.recruit_cost*ratio(c.cohort_id)/100);const top=(c.aptitudes||[]).filter(a=>a.value>=100).map(a=>a.label.replace(/・.*/,'')+a.value).join(' ');
    return `<tr><td>${esc(c.name)}<div class="sub">${esc(top)}</div></td><td class="n">${c.can_recruit?fmt(p):'-'}</td><td class="n">${assigned(c.cohort_id)}</td><td class="n">${c.count}</td><td class="n"><span class="qty"><button data-h="${c.id}" data-v="-1" ${(c.count+(st[c.id]||0))<=0||!c.can_dismiss&&(st[c.id]||0)<=0?'disabled':''}>−</button><b class="${st[c.id]>0?'good':st[c.id]<0?'bad':''}">${st[c.id]>0?'+':''}${st[c.id]||0}</b><button data-h="${c.id}" data-v="1" ${c.can_recruit?'':'disabled'}>＋</button></span></td></tr>`}).join('')}</table>
  <div class="row" style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span>${heads?`人数 ${heads>0?'+':''}${heads}・費用 約${fmt(cost)}`:''}</span><span><button data-hr>クリア</button> <button class="go" data-hgo ${Object.values(st).some(v=>v)?'':'disabled'}>募集・退去する</button></span></div>
  ${heads>0&&d.population+heads>d.housing_capacity?'<p class="bad">定員を超えます（住居が足りないと募集できません）。</p>':''}
  <p class="sub">退去は未配属の人だけが対象です。価格は組織の倍率込みの目安です。</p>`;
  on('[data-h]',b=>b.onclick=()=>{st[b.dataset.h]=(st[b.dataset.h]||0)+ +b.dataset.v;renderSide()});
  on('[data-hr]',b=>b.onclick=()=>{d.__hire={};renderSide()});
  on('[data-hgo]',b=>b.onclick=()=>{const ch=pool.filter(c=>st[c.id]);const txt=ch.map(c=>`・${c.name} ${st[c.id]>0?'募集 +':'退去 '}${st[c.id]}`).join('\n');
    ask(`${d.name}\n${txt}\n費用 約${fmt(cost)}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    act('募集・退去',async()=>{const r=await M.cohorts({territory_id:cur,lines:ch.map(c=>({id:String(c.id),count:c.count+st[c.id]})),costs:ch.map(c=>({cohort_id:String(c.cohort_id),recruit_cost:c.recruit_cost,dismiss_cost:c.dismiss_cost}))});d.__hire={};return r})});});
  return h;
}
function paneRes(){
  if(isHidden())return '<p class="bad">操作キャラではないので資源が見えません。↻（タブでキャラも切替をオン）で読み直してください。</p>';
  const st=d.__trade||(d.__trade={});
  const rows=d.resources.filter(r=>r.amount>0||r.can_buy);
  let total=0;for(const r of rows){const v=st[r.id]||0;if(v>0)total-=v*r.buy_rate/1000;else if(v<0)total+=-v*r.sell_rate/1000}
  let h=`<h3>資源（手動売買）</h3><table><tr><th>資源</th><th class="n">在庫</th><th class="n">売/個</th><th class="n">買/個</th><th class="n">＋買う／−売る</th></tr>
  ${rows.map(r=>`<tr><td>${esc(r.name)}</td><td class="n">${fmt(r.amount)}</td><td class="n">${(r.sell_rate/1000).toFixed(2)}</td><td class="n">${r.can_buy?(r.buy_rate/1000).toFixed(2):'-'}</td><td class="n"><input type="number" step="10" data-tr="${r.id}" value="${st[r.id]||''}" placeholder="0"></td></tr>`).join('')}</table>
  <div class="row" style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span id="trsum">予算 ${total>=0?'+':''}${fmt(total)}</span><button class="go" data-trgo>売買する</button></div>
  <p class="sub">手動売買は自動売買より不利なレート（市況×0.7／×1.3）です。購入すると人類貢献度が1個につき−1。</p>`;
  on('[data-tr]',i=>i.onchange=()=>{const r=d.resources.find(r=>String(r.id)===i.dataset.tr);let v=Math.trunc(+i.value||0);if(v<-r.amount)v=-r.amount;if(v>0&&!r.can_buy)v=0;st[i.dataset.tr]=v;renderSide()});
  on('[data-trgo]',b=>b.onclick=()=>{const ch=rows.filter(r=>st[r.id]);if(!ch.length)return msg('数量を入れてください');
    const txt=ch.map(r=>`・${r.name} ${st[r.id]>0?'購入 '+st[r.id]+'（約'+fmt(st[r.id]*r.buy_rate/1000)+'）':'売却 '+(-st[r.id])+'（約'+fmt(-st[r.id]*r.sell_rate/1000)+'）'}`).join('\n');
    ask(`${d.name}\n${txt}\n予算 ${total>=0?'+':''}${fmt(total)}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    act('売買',async()=>{const r=await M.resources({territory_id:cur,donate:false,lines:ch.map(r=>({id:String(r.id),amount:r.amount+st[r.id]})),rates:ch.map(r=>({resource_id:String(r.resource_id),buy_rate:r.buy_rate,sell_rate:r.sell_rate}))});d.__trade={};return r})});});
  return h;
}
// ---------- イベント（詳細・差分・解決・救援） ----------
const EVF='id name state is_finished can_pay can_request_help help_requested help_comment story_html success_html failure_html success_effect_html failure_effect_html cost_lines{type target_id name total remain paid owned sources{inventory_id label owned is_unspecialized}}';
const evDetail=id=>gql('GetTerritoryEventDetail',`query GetTerritoryEventDetail($id: ID!){rev2GetTerritoryEventDetail(id:$id){${EVF}}}`,{id:String(id)}).then(x=>x.rev2GetTerritoryEventDetail);
const evImpact=id=>gql('GetTerritoryEventResolveImpact','query GetTerritoryEventResolveImpact($id: ID!, $mode: Rev2TerritoryEventResolveImpactMode!){rev2GetTerritoryEventResolveImpact(id:$id,mode:$mode){append_helper_cost_note lines{key label min_delta max_delta}}}',{id:String(id),mode:'PAY'}).then(x=>x.rev2GetTerritoryEventResolveImpact);
M.payEvent=data=>gql('PayTerritoryEvent',`mutation PayTerritoryEvent($data: Rev2PayTerritoryEventInput!){rev2PayTerritoryEvent(data:$data){${EVF}}}`,{data}).then(x=>x.rev2PayTerritoryEvent);
M.helpEvent=data=>gql('UpdateTerritoryEventHelpRequest',`mutation UpdateTerritoryEventHelpRequest($data: Rev2UpdateTerritoryEventHelpRequestInput!){rev2UpdateTerritoryEventHelpRequest(data:$data){${EVF}}}`,{data}).then(x=>x.rev2UpdateTerritoryEventHelpRequest);
const txt=h=>{const el=document.createElement('div');el.innerHTML=String(h||'').replace(/<br\s*\/?>/gi,'\n');return el.textContent.trim()};
// 予算換算（公式と同じ：資源は通常レート、人材は募集費用）
function toFunds(key,v){if(!v)return 0;if(key==='funds')return v;
  if(key.startsWith('resource:')){const r=resOf(key.slice(9));if(!r)return 0;return v>0?Math.floor(r.sell_rate*v/1000):-Math.floor((r.buy_rate*-v+999)/1000)}
  if(key.startsWith('cohort:')){const c=d.cohorts.find(c=>String(c.cohort_id)===key.slice(7)&&String(c.facility_id)==='0');if(!c)return 0;const p=Math.ceil(c.recruit_cost*ratio(c.cohort_id)*Math.abs(v)/100);return v>0?p:-p}
  return 0}
function impactTotal(im){if(!im)return null;let a=0,b=0;for(const l of im.lines){a+=toFunds(l.key,l.min_delta);b+=toFunds(l.key,l.max_delta)}return {min:Math.min(a,b),max:Math.max(a,b)}}
// 支払い計画（所有分から払い、不足は購入）
// 支払い元は公式と同じく拠点データから作る（イベント詳細の sources は空で返ることがある）
function srcOf(l){if(l.type==='Funds')return [{inventory_id:'0',owned:Math.max(0,d.funds||0),is_unspecialized:true}];
  if(l.type==='Resource')return d.resources.filter(r=>String(r.resource_id)===String(l.target_id)&&String(r.specialization_id??'0')==='0').map(r=>({inventory_id:String(r.id),owned:Math.max(0,r.amount),is_unspecialized:true}));
  if(l.type==='Cohort')return d.cohorts.filter(c=>String(c.cohort_id)===String(l.target_id)&&String(c.facility_id)==='0'&&String(c.specialization_id??'0')==='0').map(c=>({inventory_id:String(c.id),owned:Math.max(0,c.count),is_unspecialized:true}));
  return l.sources||[]}
function payPlan(x){const pays=[],rates=[],cc=[],buy=[],err=[];let cost=0,funds=0;
  for(const l0 of x.cost_lines||[]){const l={...l0,sources:srcOf(l0)};let left=Math.max(0,l.remain);if(!left)continue;
    for(const s of l.sources||[]){if(left<=0)break;const a=Math.min(left,Math.max(0,s.owned));if(a>0){pays.push({type:l.type,target_id:String(l.target_id),inventory_id:String(s.inventory_id),amount:a});left-=a;if(l.type==='Funds')funds+=a}}
    if(left>0){const s=(l.sources||[]).find(s=>s.is_unspecialized)||(l.sources||[])[0];
      if(!s){err.push(l.name+'が払えません');continue}
      if(l.type==='Funds'){err.push('予算が足りません');continue}
      if(l.type==='Resource'){const r=resOf(l.target_id);if(!r?.can_buy){err.push(l.name+'が'+left+'足りません（購入不可）');continue}
        const c=Math.floor((r.buy_rate*left+999)/1000);cost+=c;buy.push(l.name+left+'（約'+fmt(c)+'）');if(!rates.some(z=>z.resource_id===String(l.target_id)))rates.push({resource_id:String(l.target_id),buy_rate:r.buy_rate})}
      else if(l.type==='Cohort'){const c=d.cohorts.find(c=>String(c.cohort_id)===String(l.target_id)&&String(c.facility_id)==='0');if(!c?.can_recruit){err.push(l.name+'が足りません');continue}
        const p=Math.ceil(c.recruit_cost*ratio(c.cohort_id)*left/100);cost+=p;buy.push(l.name+left+'（約'+fmt(p)+'）');cc.push({cohort_id:String(l.target_id),recruit_cost:c.recruit_cost})}
      else{err.push(l.name+'が足りません');continue}
      const ex=pays.find(p=>p.type===l.type&&p.target_id===String(l.target_id)&&p.inventory_id===String(s.inventory_id));if(ex)ex.amount+=left;else pays.push({type:l.type,target_id:String(l.target_id),inventory_id:String(s.inventory_id),amount:left})}}
  if(!isHidden()&&funds+cost>d.funds)err.push('予算が足りません（必要 約'+fmt(funds+cost)+'）');
  return {pays,rates,cc,buy,cost,funds,err,ok:!err.length&&pays.length>0}}
const LOGK='arc-senbura-evlog';
function addLog(e){const L=LS.get(LOGK,[]);L.unshift(e);LS.set(LOGK,L.slice(0,100))}
let evx={},evxFor=null,evxBusy=false,showLog=0;
// 終わったイベントの見落とし防止：拠点ごとに見たイベントを覚えておき、一覧から消えたら結末をログに出す
const SEENK='arc-senbura-evseen',ENDK='arc-senbura-evnew';
const evOutcome=x=>{const st=String(x?.state||'');if(/fail|expire|timeout|abandon|失敗|終息/i.test(st))return 'fail';if(x?.is_finished||/success|resolv|complete|paid|解決/i.test(st))return 'ok';return '?'};
let trackBusy={};
async function trackEvents(id,t){if(trackBusy[id])return;trackBusy[id]=1;
  try{const all=LS.get(SEENK,{}),first=!all[id],S=all[id]||{},now=new Set((t.events||[]).map(e=>String(e.id))),ended=[];
    for(const k of Object.keys(S))if(!now.has(k)){ended.push(S[k]);delete S[k]}
    for(const e of t.events||[]){const k=String(e.id);S[k]={...(S[k]||{id:k,name:e.name}),eff0:e.effect_text||'',remain:e.remain_turn}}
    all[id]=S;LS.set(SEENK,all);
    const done=new Set(LS.get(LOGK,[]).map(l=>l.id).filter(Boolean));let n=0;
    for(const o of ended){if(done.has(o.id))continue;let x=null;try{x=await evDetail(o.id)}catch(e){}
      const c={...o,...(x?{succ:txt(x.success_html),seff:txt(x.success_effect_html),fail:txt(x.failure_html),feff:txt(x.failure_effect_html)}:{})},oc=x?evOutcome(x):'?';
      const text=oc==='ok'?c.succ:oc==='fail'?c.fail:[c.succ&&'【解決なら】'+c.succ,c.fail&&'【放置なら】'+c.fail].filter(Boolean).join('\n\n');
      const eff=oc==='ok'?c.seff:oc==='fail'?c.feff:[c.seff&&'解決なら：'+c.seff,c.feff&&'放置なら：'+c.feff].filter(Boolean).join('\n');
      addLog({id:o.id,ended:1,outcome:oc,state:x?.state,at:new Date().toLocaleString('ja-JP'),base:t.name,name:o.name,ok:oc==='ok',text,eff});n++}
    if(n){LS.set(ENDK,LS.get(ENDK,0)+n);toast(`<b>📜 イベントが終わりました（${esc(t.name)}・${n}件）</b><div class="sub" style="margin-top:4px">イベントタブの解決ログに結末を出しました。</div>`);if(String(cur)===String(id)){renderAll()}}
    // まだ結末の文を持っていないイベントは、終わる前に詳細を取って覚えておく（表示はしない）
    const need=Object.values(S).filter(o=>!o.got);
    for(const o of need){try{const x=await evDetail(o.id);Object.assign(o,{succ:txt(x.success_html),seff:txt(x.success_effect_html),fail:txt(x.failure_html),feff:txt(x.failure_effect_html),got:1})}catch(e){}}
    if(need.length){const a2=LS.get(SEENK,{});a2[id]={...(a2[id]||{}),...Object.fromEntries(need.filter(o=>a2[id]?.[o.id]).map(o=>[o.id,{...a2[id][o.id],...o}]))};LS.set(SEENK,a2)}
  }catch(e){console.warn('[専ブラ] trackEvents',e)}
  trackBusy[id]=0}
async function loadEvx(force){if(!d||evxBusy)return;if(!force&&evxFor===cur+':'+d.__ts)return;evxBusy=true;evx={};
  for(const e of d.events||[]){if(/解決不可/.test(e.cost_summary||''))continue;try{const [x,im]=await Promise.all([evDetail(e.id),evImpact(e.id).catch(()=>null)]);evx[e.id]={x,im,tot:impactTotal(im)}}catch(err){evx[e.id]={err:err.message}}}
  evxFor=cur+':'+d.__ts;evxBusy=false;if(tab==='ev')renderSide()}
async function payOne(e,info){const p=payPlan(info.x);
  const r=await M.payEvent({event_id:String(e.id),payments:p.pays,rates:p.rates,cohort_costs:p.cc});
  addLog({id:String(e.id),at:new Date().toLocaleString('ja-JP'),base:d.name,name:e.name,ok:!!r?.is_finished||/success|resolved/i.test(r?.state||''),state:r?.state,text:txt(r?.success_html),eff:txt(r?.success_effect_html)});
  return r}
function paneEv(){
  const ev=d.events||[];
  const logs=LS.get(LOGK,[]);
  const logHtml=logs.length?`<details ${showLog?'open':''} id="evlog"><summary><b>解決ログ（${logs.length}）</b></summary>${logs.map(l=>`<div class="card"><div class="row"><b>${esc(l.name)}</b>${l.ended?`<span class="${l.outcome==='fail'?'bad':l.outcome==='ok'?'good':'sub'}">${l.outcome==='ok'?'解決済み（専ブラの外）':l.outcome==='fail'?'失敗・終息':'終了（結果不明）'}</span>`:''}<span class="sub">${esc(l.base)}・${esc(l.at)}</span></div>${l.eff?`<div class="${l.outcome==='fail'?'bad':'good'}" style="white-space:pre-wrap">${esc(l.eff)}</div>`:''}<div style="white-space:pre-wrap">${esc(l.text||'（メッセージなし）')}</div></div>`).join('')}<button data-clrlog>ログを消す</button></details>`:'';
  if(!ev.length)return '<p class="sub">進行中のイベントはありません。</p>'+logHtml;
  if(isHidden())return '<p class="bad">操作キャラではないので、イベントの支払い情報が見えません。↻（タブでキャラも切替をオン）で読み直してください。</p>'+logHtml;
  if(evxFor!==cur+':'+d.__ts){setTimeout(()=>loadEvx(),0);return '<p class="sub">イベントの詳細と差分を計算中…</p>'+logHtml}
  const plus=ev.filter(e=>{const i=evx[e.id];return i?.tot&&i.tot.min>0&&i.x?.can_pay&&payPlan(i.x).ok});
  let h=`<h3>イベント（${ev.length}）</h3>`;
  if(plus.length)h+=`<div class="card"><div class="row"><span>差分の予算換算がプラス：<b>${plus.length}件</b>（${plus.map(e=>esc(e.name)).join('、')}）</span><button class="go" data-evall>まとめて解決</button></div></div>`;
  h+=ev.map(e=>{const i=evx[e.id]||{},x=i.x,m=(e.effect_text||'').match(/周囲(\d+)マス/),r=m?+m[1]:0;
    const hit=e.has_location&&m?d.facilities.filter(f=>{const s=f.size||1;const dx=Math.max(0,f.x-e.x,e.x-(f.x+s-1)),dy=Math.max(0,f.y-e.y,e.y-(f.y+s-1));return Math.max(dx,dy)<=r&&!/道路/.test(f.name)}):[];
    const p=x?payPlan(x):null,t=i.tot;
    return `<div class="card"><div class="row"><b>${e.importance==='WARNING'?'⚠ ':''}${esc(e.name)}</b><span class="sub">残り${e.remain_turn}日</span></div>
    <div>${esc(e.cost_summary)}</div>${e.effect_text?`<div class="sub" style="white-space:pre-wrap">${esc(e.effect_text)}</div>`:''}${hit.length?`<div class="bad">範囲内: ${hit.map(f=>esc(f.name)).join('、')}</div>`:''}
    ${x?`<div class="sub">${(x.cost_lines||[]).map(l=>`${esc(l.name)} 必要${l.remain}・所持${srcOf(l).reduce((a,z)=>a+z.owned,0)}`).join('　')}</div>`:''}
    ${i.im?`<div style="margin-top:4px"><span class="sub">解決と終息の差分（解決コスト込み）</span><br>${i.im.lines.map(l=>esc(l.key.startsWith('event_start:')?l.label:l.label+'：'+(l.min_delta===l.max_delta?(l.min_delta>0?'＋':'')+l.min_delta:l.min_delta+'〜'+l.max_delta))).join('、')||'変動なし'}${i.im.append_helper_cost_note?'、−救援者の解決コスト':''}<br>予算換算 <b class="${t&&t.min>0?'good':t&&t.max<0?'bad':''}">${t?(t.min===t.max?(t.min>0?'＋':'')+fmt(t.min):fmt(t.min)+'〜'+fmt(t.max)):'-'}</b></div>`:''}
    <div>${e.can_resolve_other?'<span class="chip">救援可</span>':''}${e.help_requested?'<span class="chip">要請中</span>':''}${e.locks_facility?'<span class="chip bad">施設停止</span>':''}</div>
    <details><summary class="sub">話</summary><div class="sub" style="white-space:pre-wrap">${esc(txt(x?.story_html)||txt(e.story_text)||'（話の文章がありません）')}${i.err?'\n\n（詳細の読み込みに失敗: '+esc(i.err)+'）':''}</div></details>
    <div class="row" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${e.has_location?`<button data-jump="${e.x},${e.y}">地図 (${e.x},${e.y})</button>`:''}
    ${x?.can_pay?`<button class="go" data-evpay="${esc(e.id)}" ${p.ok?'':'disabled'} title="${esc(p.err.join(' / '))}">解決する${p.cost?'（購入 約'+fmt(p.cost)+'）':''}</button>`:''}
    ${x?.can_request_help&&!e.help_requested?`<button data-evhelp="${esc(e.id)}">救援要請</button>`:''}
    ${e.help_requested&&x?.can_request_help!==false?`<button data-evunhelp="${esc(e.id)}">要請取り下げ</button>`:''}</div>
    ${p&&!p.ok&&x?.can_pay?`<div class="sub bad">${esc(p.err.join(' / '))}</div>`:''}${i.err?`<div class="sub bad">${esc(i.err)}</div>`:''}</div>`}).join('');
  on('[data-evpay]',b=>b.onclick=()=>{const e=ev.find(e=>String(e.id)===b.dataset.evpay),i=evx[e.id],p=payPlan(i.x);
    const lines=p.pays.map(z=>`・${(i.x.cost_lines.find(l=>l.type===z.type&&String(l.target_id)===z.target_id)||{}).name} ${z.amount}`).join('\n');
    ask(`${d.name}\n「${e.name}」を解決します。\n${lines}${p.buy.length?'\n不足分を購入: '+p.buy.join('、'):''}\n予算換算の差分: ${i.tot?fmt(i.tot.min)+(i.tot.min!==i.tot.max?'〜'+fmt(i.tot.max):''):'-'}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    act('イベント解決',async()=>{const r=await payOne(e,i);showLog=1;return r?.is_finished?'解決しました：'+txt(r.success_effect_html):'支払いました（状態 '+(r?.state||'?')+'）'})});});
  on('[data-evall]',b=>b.onclick=()=>{const txtL=plus.map(e=>{const i=evx[e.id],p=payPlan(i.x);return `・${e.name}（差分 ${fmt(i.tot.min)}${p.cost?'・購入 約'+fmt(p.cost):''}）`}).join('\n');
    ask(`${d.name}\n差分がプラスのイベントをまとめて解決します。\n${txtL}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    act('まとめて解決',async()=>{let n=0;const errs=[];for(const e of plus){try{await payOne(e,evx[e.id]);n++}catch(err){errs.push(e.name+': '+err.message)}await sleep(500)}showLog=1;return n+'件解決'+(errs.length?'／失敗: '+errs.join(' / '):'')})});});
  on('[data-evhelp]',b=>b.onclick=()=>{const e=ev.find(e=>String(e.id)===b.dataset.evhelp);ask(`「${e.name}」に救援要請を出します。コメント（空でも可）`,{input:''}).then(async c=>{if(c===null)return;
    act('救援要請',async()=>{await M.helpEvent({event_id:String(e.id),help_requested:true,help_comment:c});return '救援要請を出しました'})});});
  on('[data-evunhelp]',b=>b.onclick=()=>{const e=ev.find(e=>String(e.id)===b.dataset.evunhelp);ask(`「${e.name}」の救援要請を取り下げますか？`).then(async ok=>{if(!ok)return;
    act('要請取り下げ',async()=>{await M.helpEvent({event_id:String(e.id),help_requested:false});return '取り下げました'})});});
  on('[data-clrlog]',b=>b.onclick=()=>{ask('解決ログを消しますか？').then(ok=>{if(ok){{LS.set(LOGK,[]);renderSide()}}});});
  return h+logHtml;
}
// ---------- 自動売買（定期取引の戦略） ----------
M.applyStrategy=data=>gql('Rev2ApplyTerritoryStrategy','mutation Rev2ApplyTerritoryStrategy($data: Rev2ApplyTerritoryStrategyInput!) {\n  rev2ApplyTerritoryStrategy(data: $data)\n}',{data}).then(x=>x.rev2ApplyTerritoryStrategy);
M.deleteStrategy=data=>gql('Rev2DeleteTerritoryStrategy','mutation Rev2DeleteTerritoryStrategy($data: Rev2DeleteTerritoryStrategyInput!) {\n  rev2DeleteTerritoryStrategy(data: $data)\n}',{data}).then(x=>x.rev2DeleteTerritoryStrategy);
M.npcHouse=data=>gql('Rev2PlaceTerritorySupportNpcHouse','mutation Rev2PlaceTerritorySupportNpcHouse($data: Rev2PlaceTerritorySupportNpcHouseInput!) {\n  rev2PlaceTerritorySupportNpcHouse(data: $data)\n}',{data}).then(x=>x.rev2PlaceTerritorySupportNpcHouse);
M.changeNpc=data=>gql('Rev2ChangeTerritorySupportNpc','mutation Rev2ChangeTerritorySupportNpc($data: Rev2ChangeTerritorySupportNpcInput!) {\n  rev2ChangeTerritorySupportNpc(data: $data)\n}',{data}).then(x=>x.rev2ChangeTerritorySupportNpc);
const RSK=['resource_id','auto_sell','max_unsellable','limit_sell_order','auto_buy','max_buyable','limit_buy_order'];
const normRS=list=>{const m=new Map((list||[]).map(r=>[String(r.resource_id),r]));return (d.policy?.resource_masters||[]).map(rm=>{const r=m.get(String(rm.id))||{};return {resource_id:String(rm.id),auto_sell:!!r.auto_sell,max_unsellable:r.max_unsellable|0,limit_sell_order:r.limit_sell_order|0,auto_buy:!!r.auto_buy,max_buyable:r.max_buyable|0,limit_buy_order:r.limit_buy_order|0}})};
const sigRS=list=>JSON.stringify(normRS(list).filter(r=>r.auto_sell||r.auto_buy));
let pol=null;
function polState(){
  const P=d.policy;
  if(!pol||pol.for!==cur||pol.source!==P){
    const a=P.strategies.find(s=>s.is_active);
    pol={for:cur,source:P,sid:a?String(a.id):'none',name:a?.name||'',rs:normRS(a?.resource_settings),onlyOn:false};
  }
  return pol;
}
// ---------- 配給（人口の食料・水の消費。/page/updates/111） ----------
M.ration=data=>gql('Rev2UpdateTerritoryRationSettings','mutation Rev2UpdateTerritoryRationSettings($data: Rev2UpdateTerritoryRationSettingsInput!) {\n  rev2UpdateTerritoryRationSettings(data: $data)\n}',{data}).then(x=>x.rev2UpdateTerritoryRationSettings);
let rat=null;
function ratDraft(){const R0=d.policy?.ration;if(!R0)return null;const key=cur+':'+d.__ts;
  if(!rat||rat.key!==key)rat={key,items:[...R0.items].sort((a,b)=>(a.display_order??0)-(b.display_order??0)).map(i=>({...i}))};return rat}
// 資源の1日の増減（施設の生産・消費の合計）
function netProd(rid){let n=0;for(const f of d.facilities||[]){if(f.is_building)continue;for(const p of f.production_flows||[])if(String(p.resource_id)===String(rid))n+=(p.computed??p.amount)||0}return n}
// 種類ごと：在庫（人分）、1日に必要な人分、1日に入ってくる人分、何日もつか（リスクありは除く）
// /page/updates/112。食料と水の不足繰越は別々に計上する。
function rationFactor(level){const lv=Math.max(1,Number(level)||1);return lv*(lv+1)}
function rationNeed(r,k){return (Number(r.population)+(Number(k==='FOOD'?r.food_debt:r.water_debt)||0))*rationFactor(r.level)}
function rationCalc(items,R0){const out={};
  for(const k of ['FOOD','WATER']){const up=k==='FOOD'?R0.food_unit_price:R0.water_unit_price;if(!(up>0))continue;
    const need=rationNeed(R0,k);
    let stock=0,supply=0,risky=0;
    for(const i of items.filter(i=>i.ration_type===k)){const per=(i.base_price||0)/up;const usable=(i.store_amount||0)+(i.eat_from_resources?(i.resource_amount||0):0);
      const pr=netProd(i.resource_id);const feeds=i.eat_from_resources||(i.keep_amount||0)>0;
      if(i.is_risky){risky+=usable*per;continue}
      stock+=usable*per;if(feeds&&pr>0)supply+=pr*per}
    const lo=(k==='FOOD'?R0.food_leftover:R0.water_leftover)||0;stock+=lo;
    const gap=need-supply;out[k]={need,supply,stock,risky,unit:up,days:gap>0?stock/gap:null,perDayFunds:gap>0?gap*up/1000:0}}
  return out}
function rationSum(){const R0=d?.policy?.ration;if(!R0)return null;return rationCalc(R0.items,R0)}
function paneRation(){
  const R0=d.policy?.ration;if(!R0)return '<p class="bad">操作キャラではないので配給が見えません。↻（タブでキャラも切替をオン）で読み直してください。</p>'+ratPeople();
  const dr=ratDraft(),c=rationCalc(dr.items,R0),E=d.policy.expected_ration,E2=d.policy.expected_ration_with_events;
  const dirty=JSON.stringify(dr.items.map(i=>[i.keep_amount,i.eat_from_resources]))!==JSON.stringify([...R0.items].sort((a,b)=>(a.display_order??0)-(b.display_order??0)).map(i=>[i.keep_amount,i.eat_from_resources]));
  const pct=v=>v==null?'-':Math.round(v*100)+'%';
  let h=`<h3>配給</h3><div class="card"><div>住民 <b>${fmt(R0.population)}</b>人・発展Lv${R0.level}（1人1日 食料・水それぞれ${rationFactor(R0.level)}人分）　予算 ${fmt(R0.funds)}</div>`;
  for(const [k,lab,ic] of [['WATER','水','💧'],['FOOD','食料','🍞']]){const x=c[k];if(!x)continue;
    h+=`<div style="margin-top:4px">${ic}<b>${lab}</b>：在庫 <b>${fmt(x.stock)}</b>人分 ／ 1日 必要 ${fmt(x.need)}・生産 ${fmt(x.supply)} → ${x.days==null?'<b class="good">毎日まかなえる</b>':`<b class="${x.days<3?'bad':''}">あと約${x.days.toFixed(1)}日</b>（尽きたら予算で補填、目安 約${fmt(x.perDayFunds)}/日）`}${x.risky?`<span class="sub">　リスクあり ${fmt(x.risky)}人分</span>`:''}</div>`}
  h+=`<div class="sub" style="margin-top:4px">※日数は専ブラの概算（食料庫＋「所有資源から消費」がオンの在庫÷（必要−毎日の生産）。リスクありは除く）。予算の目安は1人分の単価で計算。${E?'今日の正確な分は下の公式の見込み。':''}</div></div>`;
  const ex=(e,t)=>e?`<div class="card"><b>${t}</b><div>水：不足 ${fmt(e.water_short)}・予算で補填 ${fmt(e.water_compensated)}　食料：不足 ${fmt(e.food_short)}・予算で補填 ${fmt(e.food_compensated)}</div><div class="${(e.hungry||e.thirsty||e.fatigue)?'bad':'sub'}">空腹 ${fmt(e.hungry)}・渇き ${fmt(e.thirsty)}・疲弊 ${fmt(e.fatigue)}　リスクのある物 ${fmt(e.risk_persons)}人分・病気の確率 ${pct(e.risk_probability)}</div></div>`:'';
  h+=ex(E,'今日の見込み（公式の計算）')+(E2&&JSON.stringify(E2)!==JSON.stringify(E)?ex(E2,'イベント込みの見込み'):'');
  h+=`<div class="ratSave"><b>所有資源から消費</b><button class="go" data-rsave="0" ${dirty?'':'disabled'}>設定だけ保存</button></div>
    <div class="sub">${dirty?'未保存です。上の公式見込みは保存前の設定です。':'配給に使う資源にチェックを入れてください。'}「設定だけ保存」では食料庫を動かしません。</div>`;
  for(const [k,lab] of [['WATER','水'],['FOOD','食料']]){const its=dr.items.filter(i=>i.ration_type===k);if(!its.length)continue;const up=k==='FOOD'?R0.food_unit_price:R0.water_unit_price;
    h+=`<h3>${lab}</h3><div class="ratList">${its.map(i=>{
      const j=dr.items.indexOf(i),pr=netProd(i.resource_id),name=esc(i.name);
      return `<div class="ratItem">
        <div><b>${name}</b> ${i.is_risky?'<span class="bad">病気のリスクあり</span>':''}
          <span class="sub">1個＝${up>0?(Math.round(i.base_price/up*10)/10)+'人分':'-'}</span></div>
        <div class="ratSet">
          <label><input type="checkbox" data-reat="${j}" aria-label="${name}を所有資源から消費" ${i.eat_from_resources?'checked':''}>所有資源から消費 <b class="${i.eat_from_resources?(i.is_risky?'bad':'good'):'sub'}">${i.eat_from_resources?'オン':'オフ'}</b></label>
          <label>維持在庫量 <input type="number" min="0" aria-label="${name}の維持在庫量" data-rkeep="${j}" value="${i.keep_amount}"></label>
        </div>
        <div class="sub">食料庫 ${fmt(i.store_amount)}　所有 ${fmt(i.resource_amount)}　生産/日 <span class="${pr<0?'bad':''}">${pr>0?'+':''}${fmt(pr)}</span></div>
      </div>`}).join('')}</div>`}
  h+=`<div class="sub">食料庫：毎日の配給のあと、所有資源から維持在庫量まで補充（食料庫の分は売買・建設に使えません）。足りないときは「所有資源から消費」をオンにした物を割安な順に、次にリスクのある物、最後は予算で補填。</div>
  <div class="ratSave"><button data-rreset ${dirty?'':'disabled'}>元に戻す</button><button class="go" data-rsave="0" ${dirty?'':'disabled'}>設定だけ保存</button><button data-rsave="1">保存して食料庫を合わせる</button></div>`;
  h+=ratPeople();
  on('[data-rkeep]',el=>el.onchange=()=>{dr.items[+el.dataset.rkeep].keep_amount=Math.max(0,Math.floor(+el.value||0));renderSide()});
  on('[data-reat]',el=>el.onchange=()=>{dr.items[+el.dataset.reat].eat_from_resources=el.checked;renderSide()});
  on('[data-rreset]',b=>b.onclick=()=>{rat=null;renderSide()});
  on('[data-rsave]',b=>b.onclick=()=>{const adj=b.dataset.rsave==='1';
    const mv=dr.items.filter(i=>i.keep_amount!==i.store_amount).map(i=>{const want=i.keep_amount-i.store_amount;const can=want>0?Math.min(want,Math.max(0,i.resource_amount)):want;return `・${i.name} 食料庫 ${fmt(i.store_amount)}→${fmt(i.store_amount+can)}${want>0&&can<want?'（所有が足りず'+fmt(want-can)+'不足）':''}`});
    const ch=dr.items.filter((i,n)=>{const o=R0.items.find(z=>z.resource_id===i.resource_id);return o&&(o.keep_amount!==i.keep_amount||o.eat_from_resources!==i.eat_from_resources)}).map(i=>`・${i.name}：維持在庫量 ${fmt(i.keep_amount)}・所有資源から消費 ${i.eat_from_resources?'オン':'オフ'}`);
    ask(`${d.name}\n配給の設定を保存します。\n${ch.join('\n')||'（設定の変更なし）'}${adj?'\n\n食料庫を維持在庫量に合わせます（所有資源との出し入れ）:\n'+(mv.join('\n')||'（動かす物なし）'):''}\n\n予算は使いません（出し入れだけ）。よろしいですか？`).then(ok=>{if(!ok)return;
      act('配給の設定',async()=>{const r=await M.ration({territory_id:cur,adjust_store:adj,items:dr.items.map(i=>({resource_id:String(i.resource_id),keep_amount:i.keep_amount,eat_from_resources:i.eat_from_resources}))});rat=null;return typeof r==='string'?r:'保存しました'})})});
  return h}
function ratPeople(){const cs=(d.cohorts||[]);const sum=k=>cs.reduce((a,c)=>a+(c[k]||0),0);const H=sum('hungry_count'),T=sum('thirsty_count'),F=sum('fatigued_count'),W2=sum('weakened_count');
  if(!(H||T||F||W2))return '<p class="sub">空腹・渇き・疲弊・衰弱の人はいません。</p>';
  return `<div class="card bad">空腹 ${H}・渇き ${T}・疲弊 ${F}・衰弱 ${W2}<div class="sub">${cs.filter(c=>c.hungry_count||c.thirsty_count||c.fatigued_count||c.weakened_count).map(c=>esc(c.name)+(c.facility_id&&String(c.facility_id)!=='0'?'（配属）':'')+' '+[c.hungry_count&&'空腹'+c.hungry_count,c.thirsty_count&&'渇き'+c.thirsty_count,c.fatigued_count&&'疲弊'+c.fatigued_count,c.weakened_count&&'衰弱'+c.weakened_count].filter(Boolean).join('・')).join('、')}</div></div>`}
function panePol(){
  const P=d.policy;
  if(String(d.id)!==cur||!policyReady(d))return '<p class="bad">この拠点の戦略を取得できませんでした。「タブでキャラも切替」をオンにして ↻ で再取得してください。</p>';
  const st=polState(),active=P.strategies.find(s=>s.is_active);
  const isNone=st.sid==='none',isNew=st.sid==='new';
  const effChanged=(isNone?'[]':sigRS(st.rs))!==(active?sigRS(active.resource_settings):'[]');
  const free=P.days_until_strategy_free<=0;const mode=effChanged?(free?'free':'paid'):'none';
  const orig=isNone||isNew?null:P.strategies.find(s=>String(s.id)===st.sid);
  const dirty=isNew||isNone?(isNone?!!active:true):(st.name!==(orig?.name||'')||sigRS(st.rs)!==sigRS(orig?.resource_settings)||!orig?.is_active);
  const rn=id=>(P.resource_masters.find(m=>String(m.id)===String(id))||{}).name||('資源'+id);
  let h=`<h3>自動売買（定期取引）</h3>
  <div class="card"><div>使用中：<b>${esc(strategyTitle(active))}</b>${active?'（売却 '+active.resource_settings.filter(r=>r.auto_sell).length+'件・購入 '+active.resource_settings.filter(r=>r.auto_buy).length+'件）':''}</div>
  <div class="sub">${free?`<span class="good">いまは無料で変更できます</span>`:`変更は ${fmt(P.strategy_change_cost)} 予算（無料まであと${P.days_until_strategy_free}日）`}　無料期間 ${P.strategy_free_period_days}日${P.strategy_change_grace_days_remaining>0?'・猶予あと'+P.strategy_change_grace_days_remaining+'日':''}</div></div>
  <div class="row" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><select id="polSel"><option value="none" ${isNone?'selected':''}>自動売買なし</option><option value="new" ${isNew?'selected':''}>（新規戦略）</option>${P.strategies.map(s=>`<option value="${esc(s.id)}" ${st.sid===String(s.id)?'selected':''}>${esc(strategyTitle(s))}${s.is_active?'（選択中）':''}</option>`).join('')}</select>
  ${isNone?'':`<input id="polName" style="width:160px" maxlength="30" placeholder="戦略名（30字まで）" value="${esc(st.name)}">`}
  ${!isNone&&!isNew&&!orig?.is_active?`<button class="ng" data-poldel>削除</button>`:''}</div>`;
  if(!isNone){
    const inv=rid=>d.resources.filter(r=>String(r.resource_id)===String(rid)).reduce((a,r)=>a+r.amount,0);
    const base=rid=>d.resources.find(r=>String(r.resource_id)===String(rid)&&String(r.specialization_id??'0')==='0');
    const rows=st.rs.filter(r=>!st.onlyOn||r.auto_sell||r.auto_buy);
    h+=`<label class="sub" style="display:block;margin:6px 0"><input type="checkbox" id="polOn" ${st.onlyOn?'checked':''}> 自動売買オンの資源だけ表示</label>
    <table><tr><th>資源</th><th>売却（十分確保量／最低レート）</th><th>購入（最低確保量／最高レート）</th></tr>
    ${rows.map(r=>{const b=base(r.resource_id);return `<tr><td>${esc(rn(r.resource_id))}<div class="sub">所持 ${fmt(inv(r.resource_id))}${b?`<br>政策 売${(b.policy_sell_rate/1000).toFixed(2)}/買${(b.policy_buy_rate/1000).toFixed(2)}`:''}</div></td>
      <td><label><input type="checkbox" data-pc="${r.resource_id}" data-k="auto_sell" ${r.auto_sell?'checked':''}> 自動売却</label><br><input type="number" min="0" data-pn="${r.resource_id}" data-k="max_unsellable" value="${r.max_unsellable}" title="十分確保量"> <input type="number" min="0" step="0.001" data-pr="${r.resource_id}" data-k="limit_sell_order" value="${r.limit_sell_order/1000}" title="売却最低レート" style="width:64px"></td>
      <td><label><input type="checkbox" data-pc="${r.resource_id}" data-k="auto_buy" ${r.auto_buy?'checked':''}> 自動購入</label><br><input type="number" min="0" data-pn="${r.resource_id}" data-k="max_buyable" value="${r.max_buyable}" title="最低確保量"> <input type="number" min="0" step="0.001" data-pr="${r.resource_id}" data-k="limit_buy_order" value="${r.limit_buy_order/1000}" title="購入最高レート" style="width:64px"></td></tr>`}).join('')}</table>`;
  }
  const costTxt=mode==='paid'?`<span class="bad">予算 ${fmt(P.strategy_change_cost)} かかります</span>`:mode==='free'?'<span class="good">無料で変更</span>':'<span class="sub">取引内容は変わらない（無料）</span>';
  h+=`<div class="row" style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span>${dirty?costTxt:''}</span><span><button data-polreset>元に戻す</button> <button class="go" data-polgo ${dirty?'':'disabled'}>この戦略を適用</button></span></div>
  <p class="sub">レートは1個あたりの予算（公式と同じ表示）。適用すると今の戦略として使われます。</p>`;
  on('#polSel',s=>s.onchange=()=>{const v=s.value;if(v==='none'||v==='new'){st.sid=v;st.name='';st.rs=normRS([])}else{const x=P.strategies.find(z=>String(z.id)===v);st.sid=v;st.name=x.name||'';st.rs=normRS(x.resource_settings)}renderSide()});
  on('#polName',i=>i.oninput=()=>{st.name=i.value;const b=R.querySelector('[data-polgo]');if(b&&i.value.trim()!==(orig?.name||''))b.disabled=false});
  on('#polOn',c=>c.onchange=()=>{st.onlyOn=c.checked;renderSide()});
  const row=id=>st.rs.find(r=>r.resource_id===String(id));
  on('[data-pc]',c=>c.onchange=()=>{row(c.dataset.pc)[c.dataset.k]=c.checked;renderSide()});
  on('[data-pn]',i=>i.onchange=()=>{row(i.dataset.pn)[i.dataset.k]=Math.max(0,Math.trunc(+i.value||0));renderSide()});
  on('[data-pr]',i=>i.onchange=()=>{row(i.dataset.pr)[i.dataset.k]=Math.max(0,Math.round((+i.value||0)*1000));renderSide()});
  on('[data-polreset]',b=>b.onclick=()=>{pol=null;renderSide()});
  on('[data-poldel]',b=>b.onclick=()=>{ask(`${d.name}\n戦略「${strategyTitle(orig)}」を削除します。元に戻せません。\n\nよろしいですか？`).then(async ok=>{if(!ok||cur!==st.for||d?.policy!==P||pol!==st)return;act('戦略削除',async()=>{const r=await M.deleteStrategy({territory_id:st.for,strategy_id:st.sid});pol=null;return r})});});
  on('[data-polgo]',b=>b.onclick=()=>{
    const name=$('#polName')?.value?.trim()??'';if(!isNone&&name.length>30)return msg('戦略名は30文字以内で',1);
    const on_=isNone?[]:st.rs.filter(r=>r.auto_sell||r.auto_buy);
    const lines=on_.map(r=>`・${rn(r.resource_id)} ${r.auto_sell?`売:${r.max_unsellable}超を${(r.limit_sell_order/1000).toFixed(3)}以上で`:''}${r.auto_sell&&r.auto_buy?' ／ ':''}${r.auto_buy?`買:${r.max_buyable}未満を${(r.limit_buy_order/1000).toFixed(3)}以下で`:''}`).join('\n')||'（自動売買なし）';
    const cost=mode==='paid'?`\n\n⚠ 予算 ${fmt(P.strategy_change_cost)} を消費します。`:mode==='free'?'\n\n費用：無料':'';
    if(mode==='paid'&&!isHidden()&&d.funds<P.strategy_change_cost)return msg('予算が不足しています',1);
    ask(`${d.name}\n${isNone?'自動売買をやめます':`戦略「${name||'（名前なし）'}」を適用します`}\n${lines}${cost}\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    if(cur!==st.for||d?.policy!==P||pol!==st)return msg('拠点または戦略が切り替わったため中止しました',1);
    act('自動売買',async()=>{const r=await M.applyStrategy({territory_id:st.for,strategy_id:st.sid,name:isNone||name===''?null:name,resource_settings:isNone?[]:st.rs,allow_paid:mode==='paid'});pol=null;return r})});});
  return h;
}
// ---------- サポートNPC ----------
function paneNpc(){
  const sn=d.support_npc;if(!sn)return '<p class="sub">サポートNPCの情報がありません。</p>';
  const s=sn.selected;const st=d.__npc??(d.__npc=s?.id||'');
  const mats=m=>(m.production_materials||[]).map(p=>`<span class="${p.amount<0?'bad':'good'}">${esc(p.name)}${p.amount>0?'+':''}${p.amount}</span>`).join(' ');
  let h=`<h3>サポートNPC</h3><p class="sub">領地に1名だけ設定できます（1日1回まで変更可能）。家の設置・移動は無料。</p>`;
  h+=s?`<div class="card"><div class="row"><b>${esc(s.name)}</b>${sn.house?`<button data-jump="${sn.house.x},${sn.house.y}">家 (${sn.house.x}, ${sn.house.y})</button>`:'<span class="bad">家が未設置</span>'}</div><div>${esc(s.effect_text)}</div><div class="sub">生産/日 ${mats(s)}</div></div>`:'<p class="sub">未設定</p>';
  h+=`<p class="sub">家を動かすには、地図で空きマスを選んで「ここへ移す」。</p>`;
  h+=`<h3>変更</h3>${sn.can_change?'':`<p class="bad">${esc(sn.change_unavailable_reason||'今は変更できません')}</p>`}
  <table>${[{id:'',name:'（選択を解除）',effect_text:'',production_materials:[]}].concat(sn.candidates).map(c=>`<tr><td><label><input type="radio" name="npc" value="${esc(c.id)}" ${st===c.id?'checked':''} ${sn.can_change?'':'disabled'}> <b>${esc(c.name)}</b>${s?.id===c.id?' <span class="chip">設定中</span>':''}</label><div class="sub">${esc(c.effect_text)}</div><div class="sub">${mats(c)}</div></td></tr>`).join('')}</table>
  <div class="row" style="display:flex;justify-content:flex-end;margin-top:8px"><button class="go" data-npcgo ${sn.can_change&&st!==(s?.id||'')?'':'disabled'}>${st===''?'選択を解除する':s?'このサポートNPCに変更する':'このサポートNPCを設定する'}</button></div>`;
  on('input[name=npc]',r=>r.onchange=()=>{d.__npc=r.value;renderSide()});
  on('[data-npcgo]',b=>b.onclick=()=>{const c=sn.candidates.find(c=>c.id===st);ask(`${d.name}\nサポートNPCを「${s?.name||'なし'}」→「${c?.name||'なし'}」にします。\n変更は1日1回までです。\n\nよろしいですか？`).then(async ok=>{if(!ok)return;
    act('サポートNPC',async()=>{const r=await M.changeNpc({territory_id:cur,facility_id:st===''?null:st});d.__npc=undefined;return r})});});
  return h;
}
// ---------- 実績 ----------
const AQ=`query GetTerritoryAchievements($territoryId: ID!, $page: Int!, $status: Rev2TerritoryAchievementStatusFilter!, $conditionType: String){rev2GetTerritoryAchievements(territory_id:$territoryId,page:$page,status:$status,condition_type:$conditionType){totalCount condition_types status_counts{all uncleared cleared favorite} items{id achievement_id name tag description condition_type condition_text reward_text progress_current progress_target is_cleared display_order rank is_hidden clear_comment is_favorite}}}`;
M.ackAch=data=>gql('Rev2AcknowledgeTerritoryAchievementClears','mutation Rev2AcknowledgeTerritoryAchievementClears($data: Rev2AcknowledgeTerritoryAchievementClearsInput!) { rev2AcknowledgeTerritoryAchievementClears(data: $data) { id achievement_id name } }',{data});
M.favAch=data=>gql('Rev2SetTerritoryAchievementFavorite','mutation Rev2SetTerritoryAchievementFavorite($data: Rev2SetTerritoryAchievementFavoriteInput!) { rev2SetTerritoryAchievementFavorite(data: $data) { id achievement_id is_favorite } }',{data}).then(x=>x.rev2SetTerritoryAchievementFavorite);
const CT_JA={AchievementCleared:'実績',ArcContribution:'貢献',ArcDuration:'継続',ArcLevel:'レベル',CellDeveloped:'整地',CohortAssigned:'配属',CohortOwned:'人材',CompassTopView:'真上視点',CompassTurned:'回転',EventCleared:'イベント解決',EventSelfResolved:'自力解決',EventTagCleared:'イベント種別',FacilityCategoryLevelCount:'施設種別',FacilityLevel:'施設Lv',ForecastReported:'報告',HelpCallAnswered:'救援',HelpCallRequested:'救援要請',HelpTopContributor:'救援上位',RemoteFacilityFreeShipping:'輸送',ResourceBought:'購入',ResourceDonated:'寄付',ResourceSold:'売却',ResourceTransferred:'輸送(資源)',StrategySet:'定期取引'};
let ach={for:null,status:'UNCLEARED',type:'',page:1,data:null,busy:false,sort:'near'};
function learnReward(items){let ch=0;for(const it of items||[]){const re=/([^、,\s（(]+)×\d+（未消費の所持品/g;let m;while(m=re.exec(it.reward_text||'')){if(rewardFac[m[1]]!==it.name){rewardFac[m[1]]=it.name;ch=1}}}if(ch)LS.set('arc-senbura-rewardfac',rewardFac)}
async function loadAch(){if(ach.busy)return;ach.busy=true;try{const r=await gql('GetTerritoryAchievements',AQ,{territoryId:cur,page:ach.page,status:ach.status,conditionType:ach.type||null});ach.data=r.rev2GetTerritoryAchievements;learnReward(ach.data.items);ach.for=cur+':'+ach.status+':'+ach.type+':'+ach.page}catch(e){msg('実績の読み込み失敗: '+e.message,1)}ach.busy=false;if(tab==='ach')renderSide()}
function paneAch(){
  const c=d.achievement_completion,pend=d.pending_achievement_clears||[];
  let h=`<h3>実績${c?`（${c.cleared}/${c.total}${c.cleared_hidden?'・隠し'+c.cleared_hidden:''}）`:''}</h3>`;
  if(pend.length){h+=`<div class="card" style="border-color:#5fd39a"><b class="good">★ 新しく達成（${pend.length}）</b>${pend.map(p=>`<div style="margin-top:6px"><b>${esc(p.name)}</b> <span class="sub">${esc(p.condition_text||'')}</span><div class="good">${esc(p.reward_text)}</div>${p.clear_comment?`<details><summary class="sub">コメント</summary><div class="sub" style="white-space:pre-wrap">${esc(p.clear_comment)}</div></details>`:''}</div>`).join('')}
    <div class="row" style="display:flex;justify-content:flex-end"><button data-ack>確認した（既読にする）</button></div><div class="sub">報酬は達成した時点で入っています。既読にすると公式のお知らせも消えます。</div></div>`;
    on('[data-ack]',b=>b.onclick=()=>act('実績の既読',async()=>{await M.ackAch({territory_id:cur,ids:pend.map(p=>p.id)});return '既読にしました'}))}
  const key=cur+':'+ach.status+':'+ach.type+':'+ach.page;
  const A=ach.data,sc=A?.status_counts;
  h+=`<div class="row" style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0">${[['UNCLEARED','未達成'],['CLEARED','達成'],['FAVORITE','お気に入り'],['ALL','すべて']].map(([k,l])=>`<button data-ast="${k}" class="${ach.status===k?'on':''}">${l}${sc?' '+sc[{UNCLEARED:'uncleared',CLEARED:'cleared',FAVORITE:'favorite',ALL:'all'}[k]]:''}</button>`).join('')}
   <select id="actype"><option value="">種類：すべて</option>${(A?.condition_types||[]).map(t=>`<option value="${esc(t)}" ${ach.type===t?'selected':''}>${esc(CT_JA[t]||t)}</option>`).join('')}</select>
   <select id="acsort"><option value="near" ${ach.sort==='near'?'selected':''}>達成が近い順</option><option value="order" ${ach.sort==='order'?'selected':''}>公式の順</option></select></div>`;
  on('[data-ast]',b=>b.onclick=()=>{ach.status=b.dataset.ast;ach.page=1;loadAch()});
  on('#actype',s=>s.onchange=()=>{ach.type=s.value;ach.page=1;loadAch()});
  on('#acsort',s=>s.onchange=()=>{ach.sort=s.value;renderSide()});
  if(ach.for!==key||!A){setTimeout(()=>loadAch(),0);return h+'<p class="sub">読み込み中…</p>'}
  let items=A.items.slice();if(ach.sort==='near')items.sort((a,b)=>(a.is_cleared-b.is_cleared)||((b.progress_target?b.progress_current/b.progress_target:0)-(a.progress_target?a.progress_current/a.progress_target:0)));
  h+=items.map(it=>{const pct=it.progress_target?Math.min(100,Math.floor(it.progress_current*100/it.progress_target)):0;
    return `<div class="card"><div class="row"><b>${it.is_cleared?'✔ ':''}${esc(it.name)}</b><span><span class="chip">${esc(it.tag||CT_JA[it.condition_type]||'')}</span><button data-afav="${esc(it.achievement_id)}" data-v="${it.is_favorite?0:1}" title="お気に入り" style="min-height:24px;padding:0 6px">${it.is_favorite?'★':'☆'}</button></span></div>
    <div>${esc(it.condition_text||it.description)}</div><div class="row"><span class="good">${esc(it.reward_text)}</span><span class="sub">${fmt(it.progress_current)}/${fmt(it.progress_target)}（${pct}%）</span></div>
    <div style="height:4px;background:#22362c;border-radius:2px"><div style="height:4px;width:${pct}%;background:${it.is_cleared?'#5fd39a':'#c8a43b'};border-radius:2px"></div></div></div>`}).join('')||'<p class="sub">該当なし</p>';
  const pages=Math.max(1,Math.ceil((A.totalCount||0)/50));
  if(pages>1){h+=`<div class="row" style="display:flex;gap:6px;justify-content:center"><button data-apg="-1" ${ach.page<=1?'disabled':''}>前</button><span>${ach.page}/${pages}</span><button data-apg="1" ${ach.page>=pages?'disabled':''}>次</button></div>`;
    on('[data-apg]',b=>b.onclick=()=>{ach.page+= +b.dataset.apg;loadAch()})}
  on('[data-afav]',b=>b.onclick=async()=>{if(busy)return;try{await ensureOwner();const r=await M.favAch({territory_id:cur,achievement_id:b.dataset.afav,is_favorite:b.dataset.v==='1'});msg(r.is_favorite?'お気に入りにしました':'お気に入りを外しました');ach.for=null;loadAch()}catch(e){msg('お気に入りに失敗: '+e.message,1)}});
  return h;
}
function paneList(){
  const fac=d.facilities.filter(f=>!/道路|橋/.test(f.name));
  const S=ship();const sb=S?S.base.reduce((a,v)=>a+v,0):null;
  return `<h3>施設一覧（${fac.length}）</h3>${S?`<div class="sub">輸送費 合計 <b>${fmt(S.total)}</b>/日${sb!==S.total?`（コンバインなしなら ${fmt(sb)}）`:''}・コンバイン ${S.groups.length}つ（地図の紫の枠）</div>`:''}<table><tr><th>施設</th><th>場所</th><th class="n">稼働</th><th class="n">輸送</th></tr>${fac.map(f=>{const r=f.labor?.operating_rate;const sh=shipOfFac(f);return `<tr><td>${esc(f.name)}${f.is_building?' <span class="bad">建築中</span>':''}</td><td><button data-jump="${f.x},${f.y}">${f.x},${f.y}</button></td><td class="n ${r!=null&&r<100&&(f.required_workers||[]).some(w=>w.count>0)?'bad':''}">${r??'-'}%</td><td class="n">${sh?fmt(sh.cost)+(sh.group?' <span class="chip">⛓'+sh.group.members.length+'</span>':''):'-'}</td></tr>`}).join('')}</table>`;
}
R.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-jump]');if(!b)return;const [x,y]=b.dataset.jump.split(',').map(Number);sel={x,y};const S=cv.getBoundingClientRect().width,n=S/view.cs;view.x=x+.5-n/2;view.y=y+.5-n/2;tab='cell';renderSide();draw()});

// ステシ（/character/detail/r2p…）に「○○の領地へ」：そのキャラに切り替えて領地を開き、専ブラも開く
function updGo(){const cm=location.pathname.match(/r2p\d+/);const b=$('#goTerr');const bd=LS.get('arc-board-v1',{});const all={...Object.fromEntries(Object.entries(bd).map(([i,b])=>[i,{name:b.name,char:b.char,cid:b.cid}])),...names};const hit=cm&&Object.entries(all).find(([,n])=>n.cid===cm[0]);
  if(!hit){b.style.display='none';return}b.style.display='block';b.textContent=(hit[1].char||hit[1].name)+'の領地へ';
  b.onclick=async()=>{b.disabled=true;try{if(hit[1].cid!==active){await changeChar(hit[1].cid);setActive(hit[1].cid)}}catch(e){b.disabled=false;b.textContent='キャラ切替に失敗しました';return}location.assign('/territory/'+hit[0]+'#senbura')}}
updGo();{let lh=location.href;setInterval(()=>{if(location.href!==lh){lh=location.href;updGo()}},1000)}
if(location.hash==='#senbura-pol')tab='pol';
if(/#senbura/.test(location.hash))openApp();
})();
