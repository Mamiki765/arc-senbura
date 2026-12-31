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
  assert.equal(api.rationFactor({level:1}),2);
  assert.equal(api.rationFactor({level:2}),null);
  assert.equal(api.rationNeed({level:2,population:10},'FOOD'),null);
  assert.equal(api.rationNeed({level:2,portions_per_person:3.2,population:89,food_unit_price:1000},'FOOD'),285);
  const r={level:2,portions_per_person:6,population:10,food_debt:1,water_debt:3};
  assert.equal(api.rationNeed(r,'FOOD'),66);
  assert.equal(api.rationNeed(r,'WATER'),78);
  const w=api.rationSum().WATER;
  assert.equal(w.need,80);
  assert.equal(w.days,2);
  assert.equal(w.perDayFunds,30);
});
test('前日の余りは価値なので、配給単価で割って人分にする',()=>{
  const {rationCalc}=runInNewContext(section('function netProd(', 'function paneRation(')+'({rationCalc})',{d:{facilities:[]}});
  const w=rationCalc([{resource_id:9,ration_type:'WATER',base_price:2000,resource_amount:61,eat_from_resources:true}],
    {level:2,portions_per_person:3.2,population:89,water_unit_price:2000,water_leftover:400}).WATER;
  assert.equal(w.stock,61.2);
  assert.equal(w.need,285);
});
test('通常表示とまとめで同じ配給と戦略を取得',()=>{
  for(const q of [api.DQ,BRD.Q]){
    assert.match(q,/expected_ration_with_events\{food_short/);
    assert.match(q,/strategies\{id name is_active/);
    assert.match(q,/ration\{level population portions_per_person/);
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
  BRD.ingest(JSON.stringify({...t,facility_masters:[{id:1,effect_text:'予算＋123'}],
    support_npc:{selected:{effect_text:'予算＋45'}}}));
  const updated=BRD.aiText('full','demo');
  assert.match(updated,/司令部の効果: 予算＋123/);
  assert.match(updated,/選択中NPCの効果.*予算＋45/);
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
function hiringFixture(){
  const buttons={},d={level:1,population:10,housing_capacity:14,funds:3000};
  const view={d,buttons,tab:'cell',fmt:String,esc:String,isHidden:()=>false,renderSide:()=>{},
    ratio:id=>id===1?70:90,
    on:(selector,fn)=>{(buttons[selector]??=[]).push(fn)}};
  return runInNewContext(section('function poolLeft(', 'function paneCell(')+
    section('function rationFactor(', 'function rationNeed(')+
    '({hirePlans,poolLeft,hiringSection,buttons,d,getTab:()=>tab})',view);
}
test('費用と人数を両方比較し、定員と適性の端数を反映',()=>{
  const {hirePlans}=hiringFixture();
  const choices=[{value:40,cost:250},{value:100,cost:700},{value:0,cost:5}];
  const result=(need,n)=>Array.from(hirePlans(need,n,choices),p=>[p.heads,p.cost]);
  assert.deepEqual(result(200,5),[[5,1250],[2,1400]]);
  assert.deepEqual(result(200,4),[[2,1400]]);
  assert.deepEqual(result(200,1),[]);
  assert.deepEqual(result(40,1),[[1,250]]);
  assert.deepEqual(result(40,0),[]);
});
test('組織倍率込みの合計と配給増を表示、募集の下書きだけを作る',()=>{
  const {hiringSection,buttons,d,getTab}=hiringFixture();
  const pool=[50,150].map((value,i)=>({id:'row'+i,name:'候補'+i,count:0,cohort_id:i+1,
    can_recruit:true,recruit_cost:i?1500:700,aptitudes:[{aptitude:'g',value}]}));
  const html=hiringSection({label:'管理',aptitude:'g'},200,pool,{},{},false);
  assert.match(html,/約1840/);
  assert.match(html,/各\+4人分/);
  const button={dataset:{recruitPlan:'g:0'}};
  buttons['[data-recruit-plan]'].forEach(fn=>fn(button));
  button.onclick();
  assert.equal(getTab(),'people');
  assert.deepEqual({...d.__hire},{row0:1,row1:1});
  d.__hire={pending:-1};
  button.onclick();
  assert.deepEqual(d.__hire,{pending:-1});
});
test('未配属を他職種で二重に数えず、配置案を作っても募集しない',()=>{
  const {hiringSection,poolLeft,buttons,d}=hiringFixture();
  const c={cohort_id:1,specialization_id:0,count:2,name:'候補',aptitudes:[{aptitude:'g',value:50}]};
  const st={'1:0:p':2},asg={'1:0:p':1};
  assert.equal(poolLeft(c,st,asg),1);
  const html=hiringSection({aptitude:'g'},50,[c],st,asg,true);
  assert.match(html,/未配属の候補×1/);
  const b={dataset:{idle:'g'}};
  buttons['[data-idle]'].forEach(fn=>fn(b));
  b.onclick();
  assert.equal(poolLeft(c,st,asg),0);
  assert.equal(d.__hire,undefined);
});

test('増築の費用は基本値×2^Lv×立地、上限は発展Lv連動も見る',()=>{
  const {upgradeInfo}=runInNewContext(section('function upgradeInfo(', 'function upgradeCard(')+'({upgradeInfo})',{});
  const hq={max_level:0,max_level_relative_to_area_level:true,base_build_cost:5000,building_materials:[{resource_id:'3',amount:1000}]};
  assert.equal(upgradeInfo({level:1},hq,1,100),null);
  const u=upgradeInfo({level:1},hq,2,100);
  assert.deepEqual([u.funds,u.to,u.materials[0].amount],[10000,2,2000]);
  const mine={max_level:2,max_level_relative_to_area_level:false,base_build_cost:1100,building_materials:[]};
  assert.equal(upgradeInfo({level:1},mine,2,150).funds,3300);
  assert.equal(upgradeInfo({level:2},mine,2,150),null);
  assert.equal(upgradeInfo({level:0,is_building:true},mine,2,100),null);
});
