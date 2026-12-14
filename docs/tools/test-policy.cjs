// 実際の拠点・通信は使わず、キャラ切替、再取得と表示の組み合わせを確認する。
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {runInNewContext}=require('node:vm');
const src=readFileSync(join(__dirname,'../../arc-senbura.user.js'),'utf8');
function part(start,end){
  const a=src.indexOf(start),b=src.indexOf(end,a);
  assert.ok(a>=0&&b>a,start);
  return src.slice(a,b);
}
function base(id,sid,name){
  const strategies=sid==null?[]:[{id:sid,name,is_active:true,resource_settings:[{resource_id:1,auto_buy:true,max_buyable:5}]}];
  return {id,character:{character_id:'c'+id},is_owner:true,resources:[],policy:{
    strategies,resource_masters:[{id:1,name:'資源'}],days_until_strategy_free:0}};
}
function fixture(){
  const env={
    cur:'1',d:base('1',1,'元の戦略'),tab:'pol',active:'c1',busy:false,moveMode:null,sel:null,
    view:{},names:{},LS:{set(){}},pane:{},reads:[],changes:[],handlers:{},timers:[],paths:[],
    fmt:String,esc:String,sleep:async()=>{},centerHQ(){},renderSide(){},renderAll(){},trackEvents(){},
    location:{pathname:'/territory/1',assign:url=>env.paths.push(url)},window:{next:{router:{push(){}}}},
    clearTimeout(){},setTimeout:fn=>env.timers.push(fn),app:{classList:{contains:()=>true}},
    $:()=>env.pane,msg:s=>env.message=s,on:(k,fn)=>env.handlers[k]=fn,
    changeChar:async id=>env.changes.push(id),setActive:id=>env.active=id,
    fetchDetail:async id=>{env.reads.push(id);return env.responses.shift()}
  };
  runInNewContext([
    part('function policyReady(', 'async function ensureOwner('),
    part('let followTimer;', 'function openApp('),
    part('const RSK=', '// ---------- 配給'),
    part('function panePol()', '// ---------- サポートNPC')
  ].join('\n'),env);
  return env;
}
test('名前なしの有効な戦略を解除と誤表示しない。数値IDも扱う',()=>{
  const c=fixture();
  for(const name of [null,'','  ']){
    c.d=base('1',10,name);
    const html=c.panePol();
    assert.match(html,/使用中：<b>名前なしの戦略<\/b>（売却 0件・購入 1件）/);
    assert.match(html,/value="10" selected/);
    assert.match(html,/data-polgo disabled/);
    const select={value:'10'};
    c.handlers['#polSel'](select);select.onchange();
    assert.equal(c.polState().sid,'10');
  }
});
test('非操作キャラや取得不完全な状態では戦略を変更できない',()=>{
  const c=fixture();
  for(const b of [{...base('1'),is_owner:false},{...base('1'),policy:null},base('2'),{id:'1',policy:{strategies:[]}}]){
    c.d=b;
    assert.doesNotMatch(c.panePol(),/自動売買なし|data-polgo|data-poldel/);
  }
  c.d=base('1');
  assert.match(c.panePol(),/使用中：<b>自動売買なし/);
});
test('切替直後の空応答だけ再試行し、別キャラの戦略を反映',async()=>{
  const c=fixture();
  c.panePol();
  c.responses=[{...base('2'),is_owner:false,policy:null},base('2'),base('2','b','新しい戦略')];
  assert.equal(await c.load('2',{switchChar:true}),true);
  assert.deepEqual(c.reads,['2','2','2']);
  assert.deepEqual(c.changes,['c2']);
  assert.match(c.panePol(),/使用中：<b>新しい戦略/);
  assert.equal(c.polState().sid,'b');
  assert.equal(c.pane.inert,false);
});
test('再取得後は同一拠点でも最新の設定に合わせる',async()=>{
  const c=fixture();
  c.polState().rs[0].max_buyable=90;
  c.responses=[base('1','new-id','変更済み')];
  assert.equal(await c.load('1',{switchChar:true}),true);
  assert.equal(c.polState().rs[0].max_buyable,5);
  assert.equal(c.polState().sid,'new-id');
  assert.match(c.panePol(),/data-polgo disabled/);
  assert.deepEqual(c.changes,[]);
});
test('失敗した読込で拠点IDだけ切り替わらない',async()=>{
  const c=fixture();
  c.responses=[base('3',77,'別の拠点')];
  assert.equal(await c.load('2',{switchChar:true}),false);
  assert.equal(c.cur,'1');
  assert.equal(c.d.id,'1');
  assert.equal(c.pane.inert,false);
  assert.match(c.panePol(),/元の戦略/);
});
test('素早く切り替えた後に古いページへ戻らない',()=>{
  const c=fixture();
  c.cur='2';c.followPage();
  c.cur='3';c.followPage();
  for(const fn of c.timers)fn();
  assert.deepEqual(c.paths,['/territory/3#senbura-pol']);
});
test('確認中に他の拠点へ切り替わったら適用しない',async()=>{
  const c=fixture();
  let ok,actions=0;
  c.ask=()=>new Promise(resolve=>ok=resolve);
  c.act=()=>actions++;
  c.polState().rs[0].max_buyable=90;
  c.panePol();
  const btn={};c.handlers['[data-polgo]'](btn);btn.onclick();
  c.cur='2';c.d=base('2',1,'別の拠点');
  ok(true);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(actions,0);
  assert.match(c.message,/中止/);
});
