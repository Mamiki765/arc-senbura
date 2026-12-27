// 実際のアカウントや通信を使わず、地形と非同期読み込みを検証する。
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {runInNewContext}=require('node:vm');
const src=readFileSync(join(__dirname,'../../arc-senbura.user.js'),'utf8');
function part(a,b) {
  const start=src.indexOf(a),end=src.indexOf(b,start);
  assert.ok(start>=0&&end>start,a);
  return src.slice(start,end);
}
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function terrainFixture(){
  // 3種の立地を含む2x2の施設（実際に複数地形を許す漁港/燃料採取場がある）。
  const m={id:'2',name:'架空の採取場',size:2,category_id:'5',max_placeable_count:4,
    prerequisite_area_level:1,base_build_cost:1001,building_materials:[{resource_id:'r',amount:11}],
    allowed_cell_type_ids:[1,2,3],location_conditions:[
      {cell_type_id:1,acceptable:true,building_cost_ratio:90,production_ratio:150},
      {cell_type_id:2,acceptable:true,building_cost_ratio:130,production_ratio:120},
      {cell_type_id:3,acceptable:true,building_cost_ratio:110,production_ratio:70}
    ]};
  const d={id:'fixture',level:1,funds:10000,terrain:{map_width:5,map_height:4,map_cells:[
    1,2,1,1,1,
    3,1,1,1,1,
    1,1,1,1,1,
    1,1,1,1,1
  ]},cell_types:[1,2,3].map(id=>({id,name:'土地'+id})),facility_masters:[m],
  resources:[{resource_id:'r',name:'資材',amount:0,buy_rate:1000,can_buy:true}],facilities:[]};
  const ctx={d,rewardFac:{},shipDelta:()=>null,cv:{},view:{}};
  runInNewContext([
    part('const W=()=>', 'function baseShip('),
    part('function baseShipM(', 'function ship(){'),
    part('function occ()', 'function centerHQ('),
    part('function moveCheck(', 'function startMove('),
    part('function buildOptions(', '// ---------- 地図'),
    part('function remodelOptions(', 'function remodelSection(')
  ].join('\n'),ctx);
  return {d,m,ctx};
}
test('2x2施設の建築は全マス中の最高費用・最低生産率で見積もる',()=>{
  const {m,ctx}=terrainFixture();
  const o=ctx.buildOptions(0,0)[0];
  const expectedCost=Math.max(...m.location_conditions.map(c=>c.building_cost_ratio));
  const expectedProd=Math.min(...m.location_conditions.map(c=>c.production_ratio));
  assert.equal(o.br,expectedCost);
  assert.equal(o.pr,expectedProd);
  assert.equal(o.total,Math.ceil(m.base_build_cost*expectedCost/100)+Math.ceil(m.building_materials[0].amount*expectedCost/100));
  const uniform=ctx.buildOptions(2,0)[0];
  // 全マスが100%未満の建築費でも100%に切り上げない。
  assert.equal(uniform.br,m.location_conditions[0].building_cost_ratio);
  assert.equal(uniform.pr,m.location_conditions[0].production_ratio);
});
test('改築と移設の倍率も、先頭セルではなく全マスで決まる',()=>{
  const {d,m,ctx}=terrainFixture();
  const f={id:'facility',facility_id:'old',x:0,y:0,size:m.size};
  const old={...m,id:'old'};
  d.facility_masters.push(old);d.facilities=[f];
  const option=ctx.remodelOptions(f,old).find(o=>o.m===m);
  assert.equal(option.br,Math.max(...m.location_conditions.map(c=>c.building_cost_ratio)));
  assert.equal(option.pr,Math.min(...m.location_conditions.map(c=>c.production_ratio)));
  f.x=2;
  const moved=ctx.moveCheck(f,0,0);
  assert.equal(moved.ok,true);
  // moveCheck の結果は移設確認の生産率に使われる。
  assert.equal(moved.pr??moved.cond?.production_ratio,option.pr);
  assert.equal(ctx.moveCheck(f,4,0).ok,false);
});
test('実績の取得中にフィルタを変えても旧条件の応答を新条件に紐付けない',async()=>{
  const wait=defer();
  const env={cur:'1',d:{id:'1'},tab:'ach',AQ:'query fixture',gql:()=>wait.promise,learnReward(){},rewardFac:{},LS:{set(){}},msg(){},renderSide(){}};
  runInNewContext(part('let ach={','function paneAch(')+'\nthis.achState=ach;',env);
  const loading=env.loadAch();
  assert.equal(env.achState.busy,true);
  env.achState.status='CLEARED';
  wait.resolve({rev2GetTerritoryAchievements:{items:[{name:'未達成のみ'}]}});
  await loading;
  assert.notEqual(env.achState.for,'1:CLEARED::1');
  assert.ok(!env.achState.data||env.achState.for==='1:UNCLEARED::1');
});
test('イベント取得中の拠点切替で、前の応答を新しい拠点の価格で計算しない',async()=>{
  const wait=defer();
  const env={cur:'1',d:{id:'1',__ts:1,events:[{id:'ev1'}]},tab:'ev',
    evx:{},evxFor:null,evxSource:null,evxBusy:false,evDetail:()=>wait.promise,evImpact:async()=>({lines:[]}),
    impactCalls:[],renderSide(){}};
  env.impactTotal=()=>{env.impactCalls.push(env.d.id);return {min:1,max:1}};
  runInNewContext(part('async function loadEvx(', 'async function payOne('),env);
  const loading=env.loadEvx();
  env.cur='2';env.d={id:'2',__ts:2,events:[{id:'ev2'}]};
  wait.resolve({id:'ev1'});
  await loading;
  assert.notEqual(env.evxFor,'2:2');
  assert.ok(!env.impactCalls.includes('2'));
});
test('Clipboard API がない場合も、手動コピー欄を開く',async()=>{
  const ta={focus(){},select(){},value:''},dialog={style:{},querySelector:()=>ta};
  const env={navigator:{},$:()=>dialog,msg(){},setTimeout(){}};
  runInNewContext(part(src.includes('async function copyOut(')?'async function copyOut(':'function copyOut(', 'async function runSummary('),env);
  await env.copyOut('fixture','まとめ');
  assert.equal(dialog.style.display,'flex');
  assert.equal(ta.value,'fixture');
});
test('改築先を見積もり中に変更しても、旧見積もりを新しい施設に表示しない',async()=>{
  const wait=defer(),handlers={};
  const f={id:'existing',name:'元の施設',x:1,y:1};
  const options=['a','b'].map(id=>({m:{id,name:'候補'+id,production_materials:[],required_workers:[]},pr:100,sd:0}));
  const env={d:{id:'1',facilities:[f]},cur:'1',busy:false,app:{},$:(s)=>({}),
    fmt:String,esc:String,remodelOptions:()=>options,on:(s,fn)=>handlers[s]=fn,
    renderSide(){},ensureOwner:async()=>{},remodelImpact:()=>wait.promise,setBusy(v){env.busy=v}};
  runInNewContext(part('function remodelSection(', 'function panePeople('),env);
  env.remodelSection(f,{});
  const select={value:'a'};handlers['#rmTo'](select);select.onchange();
  const button={};handlers['#rmEst'](button);
  const reading=button.onclick();
  // 実際の遅延応答が見積もり先aの状態で発行された後に切り替える。
  await new Promise(resolve=>setImmediate(resolve));
  select.value='b';select.onchange();
  wait.resolve({costs:[{required:1,is_funds:true}]});await reading;
  assert.equal(f.__rm.to,'b');
  assert.equal(f.__rm.imp,null);
});
test('売買などが完了して再取得に失敗した場合、古い明細からもう一度実行させない',async()=>{
  const detail={id:'1',pending_achievement_clears:[]};
  const env={cur:'1',d:detail,busy:false,app:{},view:{},$:(s)=>({}),sleep:async()=>{},
    ensureOwner:async()=>{},load:async()=>false,msg:s=>env.message=s,draw(){},newAchToast(){},
    setBusy(v){env.busy=v},calls:0};
  runInNewContext(part('async function act(', '// ---------- 計算'),env);
  const fn=async()=>{env.calls++;return '成功'};
  await env.act('売買',fn);
  assert.match(env.message,/完了|成功/);
  assert.match(env.message,/再取得|再読み込み/);
  await env.act('売買',fn);
  assert.equal(env.calls,1);
  assert.equal(env.busy,false);
});
