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
const summaryContext={
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  d:{facilities:[{production_flows:[{resource_id:1,computed:50}]}],policy:{ration:{
    level:1,population:40,water_unit_price:1000,food_unit_price:1000,
    items:[{resource_id:1,ration_type:'WATER',base_price:1000,resource_amount:60,eat_from_resources:true}]
  }}}
};
const api=runInNewContext([
  section('const RATION_FIELDS=', 'const remodelImpact='),
  section('function baseShipM(', 'function ship(){'),
  section('function netProd(', 'function paneRation('),
  section('const BRD=(()=>{','// 「…」メニュー')
    .replace('return {refreshAll,aiText,','return {refreshAll,aiText,ingest,Q,localMap,'),
  '({BRD,DQ,rationFactor,rationNeed,rationSum,shipCalcM,facRow})'
].join('\n'), summaryContext);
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
test('「この拠点だけ」未取得なら、別の拠点のキャッシュを混ぜない',()=>{
  const t={id:'unrelated-fixture',name:'混ぜてはいけない拠点',level:1,funds:100,
    terrain:{map_cells:Array(4096).fill(1)},cell_types:[],facility_masters:[],
    facilities:[],cohorts:[],resources:[]};
  BRD.ingest(JSON.stringify(t));
  const text=BRD.aiText('full','missing-fixture');
  assert.doesNotMatch(text,/混ぜてはいけない拠点/);
  assert.match(text,/未取得/);
});
test('自分の拠点の予算0・実績未達成0件は隠しデータと誤認しない',()=>{
  const t={id:'zero-fixture',name:'予算ゼロの拠点',is_owner:true,level:1,funds:200,
    terrain:{map_cells:Array(4096).fill(1)},cell_types:[],facility_masters:[],
    facilities:[],cohorts:[],resources:[],achievements:[]};
  BRD.ingest(JSON.stringify(t));
  BRD.ingest(JSON.stringify({...t,funds:0}));
  const text=BRD.aiText('full','zero-fixture');
  assert.match(text,/予算0 貢献度/);
  assert.doesNotMatch(text,/予算200（/);
});
test('まとめの建築候補は施設全体が空き地で、許可された地形だけに収まる',()=>{
  // 最上位セルには置けるが、その東隣に施設がある。他は建築不能。
  const cells=Array(4096).fill(9);
  cells[0]=1;cells[1]=1;cells[64]=1;cells[65]=1;
  const t={id:'footprint-fixture',level:2,funds:5000,
    terrain:{map_cells:cells},shipping_cost_map:Array(4096).fill(20),cell_types:[{id:1,name:'平地'},{id:9,name:'不適地'}],
    facility_masters:[{id:'x',name:'架空の2x2施設',size:2,category_id:'5',max_placeable_count:4,
      prerequisite_area_level:2,base_build_cost:100,location_conditions:[{cell_type_id:1,acceptable:true,building_cost_ratio:100,production_ratio:100}],
      required_workers:[],production_materials:[],building_materials:[]}],
    facilities:[{id:'occupied',facility_id:'z',name:'障害物',x:1,y:0,size:1,production_flows:[]}],
    cohorts:[],resources:[]};
  BRD.ingest(JSON.stringify(t));
  const occupied=BRD.aiText('full','footprint-fixture');
  assert.doesNotMatch(occupied,/建築候補\(手取り\/日順\): .*架空の2x2施設/);
  BRD.ingest(JSON.stringify({...t,facilities:[]}));
  const vacant=BRD.aiText('full','footprint-fixture');
  assert.match(vacant,/建築候補\(手取り\/日順\): 架空の2x2施設\(0,0\)/);
  assert.doesNotMatch(vacant,/架空の2x2施設\((?:1,0|0,1|1,1)\)/);
});
function summaryFixture(id,owner=true){
  return {id,name:'fixture-'+id,is_owner:owner,level:1,funds:owner?77:0,
    character:{character_id:'char-'+id},terrain:{map_cells:Array(4096).fill(1)},
    cell_types:[],facility_masters:[],facilities:[],cohorts:[],resources:[]};
}
function fakeSummaryNetwork(handler){
  summaryContext.setTimeout=fn=>fn();
  summaryContext.gql=async(op,query,variables)=>{
    const result=await handler(op,variables);
    if(result.errors?.length)throw new Error(result.errors[0].message);
    return result.data;
  };
  summaryContext.fetch=async(url,opt)=>{
    const {operationName,variables}=JSON.parse(opt.body);
    const result=await handler(operationName,variables);
    return {json:async()=>result,text:async()=>JSON.stringify(result)};
  };
}
test('まとめ再取得で別の拠点IDが返ったら実績取得も保存もしない',async()=>{
  let achievements=0;
  fakeSummaryNetwork(op=>{
    if(op==='GetTerritoryDetail')return {data:{rev2GetTerritoryDetail:summaryFixture('unexpected')}};
    achievements++;return {data:{rev2GetTerritoryAchievements:{items:[]}}};
  });
  const errs=await BRD.refreshAll(['expected']);
  assert.match(errs.join(' '),/一致しません/);
  assert.equal(BRD.has('unexpected'),false);
  assert.equal(achievements,0);
});
test('取得先の実績APIだけが失敗したら、領地の数値は使いながら未取得を明示',async()=>{
  fakeSummaryNetwork(op=>op==='GetTerritoryDetail'?
    {data:{rev2GetTerritoryDetail:summaryFixture('partial-ach')}}:
    {errors:[{message:'fixture network error'}]});
  const errs=await BRD.refreshAll(['partial-ach']);
  assert.match(errs.join(' '),/実績.*fixture network error/);
  const full=BRD.aiText('full','partial-ach');
  assert.match(full,/予算77 貢献度/);
  assert.match(full,/近い実績: 未取得/);
});
test('元の操作キャラが分からないときはまとめからキャラを切り替えない',async()=>{
  let changes=0;
  fakeSummaryNetwork(op=>op==='GetTerritoryDetail'?
    {data:{rev2GetTerritoryDetail:summaryFixture('unknown-start',false)}}:
    {data:{rev2GetTerritoryAchievements:{items:[]}}});
  const errs=await BRD.refreshAll(['unknown-start'],undefined,{get:()=>'',change:async()=>{changes++}});
  assert.equal(changes,0);
  assert.match(errs.join(' '),/元の.*キャラ/);
});
test('全拠点のまとめは現在の登録一覧に限定し、古い別拠点のキャッシュを出さない',()=>{
  BRD.ingest(JSON.stringify(summaryFixture('included')));
  BRD.ingest(JSON.stringify(summaryFixture('excluded')));
  const text=BRD.aiText('brief',undefined,['included']);
  assert.match(text,/fixture-included/);
  assert.doesNotMatch(text,/fixture-excluded/);
});
