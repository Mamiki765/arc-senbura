// node docs/tools/test-summary.cjs で実行。通信・実際の拠点データは使わない。
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const {test} = require('node:test');
const src = readFileSync(join(__dirname,'../../arc-senbura.user.js'),'utf8');
function section(a,b){
  const start=src.indexOf(a), end=src.indexOf(b,start);
  assert.ok(start>=0 && end>start,a);
  return src.slice(start,end);
}
const storage = new Map();
const api=runInNewContext([
  section('const RATION_FIELDS=', 'const remodelImpact='),
  section('function baseShipM(', 'function ship(){'),
  section('function netProd(', 'function paneRation('),
  section('const BRD=(()=>{','// 「…」メニュー')
    .replace('return {refreshAll,aiText,','return {refreshAll,aiText,ingest,Q,localMap,'),
  '({BRD,DQ,rationFactor,rationNeed,rationSum,shipCalcM,facRow})'
].join('\n'), {
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  d:{facilities:[{production_flows:[{resource_id:1,computed:50}]}],policy:{ration:{
    level:1,population:40,water_unit_price:1000,food_unit_price:1000,
    items:[{resource_id:1,ration_type:'WATER',base_price:1000,resource_amount:60,eat_from_resources:true}]
  }}}
});
const {BRD}=api;
test('配給係数、食料と水の繰越、在庫の日数',()=>{
  assert.deepEqual([1,2,3,4,5].map(api.rationFactor),[2,6,12,20,30]);
  const r={level:2,population:10,food_debt:1,water_debt:3};
  assert.equal(api.rationNeed(r,'FOOD'),66);
  assert.equal(api.rationNeed(r,'WATER'),78);
  const w=api.rationSum().WATER;
  assert.equal(w.need,80);
  assert.equal(w.days,2);
  assert.equal(w.perDayFunds,30);
});
test('通常表示とまとめで同じ配給と戦略を取得',()=>{
  for(const q of [api.DQ,BRD.Q]){
    assert.match(q,/expected_ration_with_events\{food_short/);
    assert.match(q,/strategies\{id name is_active/);
    assert.match(q,/ration\{level population/);
    assert.doesNotMatch(q,/mutation|\$\{/);
    let n=0;
    for(const c of q){if(c==='{')n++;if(c==='}')n--;assert.ok(n>=0)}
    assert.equal(n,0);
  }
});
test('詳細と概要、在庫ゼロの自動購入、非操作キャラの再取得',()=>{
  const e={food_short:0,water_short:0,food_compensated:0,water_compensated:0,
    hungry:0,thirsty:0,fatigue:0,risk_persons:0,risk_probability:0};
  const t={id:'demo',level:1,funds:200,population:10,terrain:{map_cells:Array(4096).fill(2)},
    cell_types:[],facility_masters:[],facilities:[{name:'司令部',x:0,y:0,size:4},{x:4,y:0,size:1,name:'道路'}],
    cohorts:[],resources:[{resource_id:'1',amount:0,name:'飲用水'}],
    policy:{ration:{level:1,population:10,items:[{name:'飲用水',eat_from_resources:true,store_amount:2,keep_amount:3}]},
      expected_ration:e,expected_ration_with_events:{...e,water_compensated:4},
      strategies:[{is_active:false,resource_settings:[{resource_id:1,auto_buy:true,max_buyable:999}]},
        {is_active:true,resource_settings:[{resource_id:1,auto_buy:true,max_buyable:5,limit_buy_order:2000}]}]}};
  BRD.ingest(JSON.stringify(t));
  const full=BRD.aiText('full','demo');
  assert.match(full,/食料20・水20/);
  assert.match(full,/イベント込み 水不足0・補填4/);
  assert.match(full,/飲用水\*2\/3/);
  assert.match(full,/飲用水 買5未満@2000以下/);
  assert.doesNotMatch(full,/999未満|undefined.*以下/);
  assert.match(full,/0 HHHH@___\n1 HHHH____/);
  assert.doesNotMatch(BRD.aiText('brief'),/食料庫|司令部周辺|買5未満/);
  BRD.ingest(JSON.stringify({...t,funds:null,policy:null}));
  const other=BRD.aiText('full','demo');
  assert.match(other,/配給: 未取得/);
  assert.match(other,/定期取引: 未取得/);
  assert.doesNotMatch(other,/飲用水 買5未満/);
});
test('右下の地図を切り詰め、地形記号と施設の足元を保持',()=>{
  const cells=Array(4096).fill(1);
  cells.splice(56*64+56,8,1,2,3,4,5,6,7,8);
  cells.splice(57*64+56,8,9,10,11,12,13,14,15,99);
  const map=BRD.localMap({cells,fac:[{name:'司令部',x:60,y:60,size:4},{x:56,y:58,size:2}]});
  assert.ok(map.includes('56 ._m~wxW#\n57 XMt,fkT?\n58 @@......'));
  assert.ok(map.includes('63 ....HHHH\n@'));
  assert.ok(map.endsWith('....'));
});
test('資源を扱わない住居は無料で、生産施設はコンバイン対象',()=>{
  const list=[[],[{}],[{}]].map((flows,i)=>api.facRow({id:i,facility_id:i?2:1,
    x:i+1,y:1,size:1,level:1,production_flows:flows}));
  const result=api.shipCalcM(Array(25).fill(40),5,5,list);
  assert.equal(result.route[0],40);
  assert.equal(result.cost[0],0);
  assert.equal(result.total,55);
});
test('住居の経路と輸送費を別々に報告する',()=>{
  const t={id:'house',level:1,funds:500,terrain:{map_cells:Array(4096).fill(1)},
    shipping_cost_map:Array(4096).fill(60),cell_types:[],cohorts:[],resources:[],
    facility_masters:[{id:'home',base_population_capacity:6}],
    facilities:[{facility_id:'home',name:'再生長屋',x:8,y:9,size:1,production_flows:[]}]};
  BRD.ingest(JSON.stringify(t));
  const full=BRD.aiText('full','house');
  assert.match(full,/住居の経路コスト（定員補正前）: \(8,9\)=60/);
  assert.match(full,/輸送費: 合計0\/日/);
  assert.match(full,/定員超過1人20\/日/);
});
