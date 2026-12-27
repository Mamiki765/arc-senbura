// Offline-only fixture. All HTTP requests are intercepted; no live site or account.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const src=readFileSync(join(__dirname,'../../arc-senbura.user.js'),'utf8');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.ARC_CHROMIUM_PATH?{executablePath:process.env.ARC_CHROMIUM_PATH}:{} )});
  const ctx=await browser.newContext({viewport:{width:1100,height:850},serviceWorkers:'block'});
  const page=await ctx.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  let active='c1',tradeCalls=0,failDetail=false,failFavorite=true;
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const detail=id=>{
    const c='c'+id,owner=c===active;
    return {id,name:'架空拠点'+id,is_owner:owner,level:1,exp:1,next_level_required_exp:200,funds:owner?1000:0,
      contribution:0,population:10,housing_capacity:20,character:{character_id:c,name:'架空キャラ'+id},
      terrain:{name:'試験地形',map_width:64,map_height:64,map_cells:Array(4096).fill(1)},shipping_cost_map:Array(4096).fill(20),
      cell_types:[{id:1,name:'整地',color:'#556677',develop_costs:[]}],facility_categories:[],
      facility_masters:[{id:'1',name:'司令部',size:4,category_id:'1',base_population_capacity:10,required_workers:[],production_materials:[],location_conditions:[]}],
      facilities:[{id:'hq'+id,facility_id:'1',name:'司令部',x:4,y:4,size:4,level:1,is_building:false,shipping_active:false,required_workers:[],cohorts:[],production_flows:[]}],
      resources:[{id:'r'+id,resource_id:'wood',specialization_id:'0',name:'木材',amount:100,can_buy:true,buy_rate:1000,sell_rate:500,policy_buy_rate:900,policy_sell_rate:600}],
      cohorts:[],events:[{id:'ev'+id,name:'架空イベント'+id,remain_turn:2,has_location:false,cost_summary:'無料',can_resolve_self:true}],
      support_npc:null,achievement_completion:{cleared:0,total:1},pending_achievement_clears:[],
      policy:owner?{strategies:[],resource_masters:[{id:'wood',name:'木材'}],days_until_strategy_free:0}:null};
  };
  const event=id=>({id,name:'架空イベント'+id.slice(-1),cost_lines:[],can_pay:false,can_request_help:false,story_html:'架空の物語'+id.slice(-1)});
  await ctx.addInitScript(()=>{
    localStorage.setItem('arc-board-ids',JSON.stringify(['1','2']));
    localStorage.setItem('arc-board-active','c1');
    localStorage.setItem('arc-senbura-mychars',JSON.stringify(['c1','c2']));
    window.next={router:{push(url){history.pushState({},'',url)}}};
    Object.defineProperty(navigator,'clipboard',{value:undefined});
  });
  await ctx.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://arc.fixture'){await route.abort();return}
    if(url.pathname!=='/graphql'){await route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><button id="behind" onclick="window.behindClick=true">behind</button></body></html>'});return}
    const {operationName:op,variables:v}=route.request().postDataJSON();
    requests.push({op,v});
    let data;
    switch(op){
      case 'GetTerritoryDetail':
        if(failDetail){failDetail=false;await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({errors:[{message:'fixture read failure'}]})});return}
        data={rev2GetTerritoryDetail:detail(v.id)};break;
      case 'updateLastActiveCharacter':active=v.character_id;data={rev2ChangeCharacter:true};break;
      case 'GetTerritoryAchievements':
        if(v.status==='UNCLEARED')await wait(350);
        if(v.status==='FAVORITE'&&failFavorite){failFavorite=false;await route.fulfill({contentType:'application/json',body:JSON.stringify({errors:[{message:'fixture achievement failure'}]})});return}
        data={rev2GetTerritoryAchievements:{totalCount:1,condition_types:[],status_counts:{all:1,uncleared:1,cleared:1,favorite:1},
          items:[{id:'a',achievement_id:'a',name:'実績fixture-'+v.status+'-'+v.territoryId,progress_target:1,progress_current:1,is_cleared:v.status==='CLEARED',reward_text:'',rank:1}]}};
        break;
      case 'GetTerritoryEventDetail':if(v.id==='ev1')await wait(400);data={rev2GetTerritoryEventDetail:event(v.id)};break;
      case 'GetTerritoryEventResolveImpact':if(v.id==='ev1')await wait(400);data={rev2GetTerritoryEventResolveImpact:{lines:[]}};break;
      case 'Rev2TradeTerritoryResources':tradeCalls++;if(tradeCalls===1)failDetail=true;data={rev2TradeTerritoryResources:'売買成功fixture'};break;
      default:throw new Error('Unexpected fixture request '+op);
    }
    await route.fulfill({contentType:'application/json',body:JSON.stringify({data})});
  });
  const until=async pred=>{for(let i=0;i<150;i++){if(pred())return;await wait(20)}throw Error('fixture request timeout')};
  try{
    await page.goto('https://arc.fixture/territory/1#senbura');
    await page.addScriptTag({content:src});
    await page.locator('#stat').filter({hasText:'架空拠点1'}).waitFor();
    await page.locator('[data-nav=ach]').click();
    await until(()=>requests.some(r=>r.op==='GetTerritoryAchievements'&&r.v.status==='UNCLEARED'));
    await page.locator('[data-ast=CLEARED]').click();
    await page.getByText(/実績fixture-CLEARED-1/).waitFor();
    assert.equal(await page.getByText('実績fixture-UNCLEARED-1',{exact:true}).count(),0);
    console.log('PASS achievement rapid-filter request');
    await page.locator('[data-ast=FAVORITE]').click();
    await page.locator('[data-achretry]').waitFor();
    await wait(500);
    assert.equal(requests.filter(r=>r.op==='GetTerritoryAchievements'&&r.v.status==='FAVORITE').length,1);
    await page.locator('[data-achretry]').click();
    await page.getByText('実績fixture-FAVORITE-1',{exact:true}).waitFor();
    console.log('PASS achievement manual retry, no endless request loop');
    await page.locator('[data-nav=ev]').click();
    await until(()=>requests.some(r=>r.op==='GetTerritoryEventResolveImpact'&&r.v.id==='ev1'));
    await page.locator('[data-tab="2"]').click();
    await page.locator('#stat').filter({hasText:'架空拠点2'}).waitFor();
    await page.getByText('架空イベント2',{exact:true}).waitFor();
    assert.ok(requests.some(r=>r.op==='GetTerritoryEventResolveImpact'&&r.v.id==='ev2'));
    console.log('PASS territory switch during event fetch');
    await page.locator('[data-nav=res]').click();
    async function prepareTrade(){await page.locator('[data-tr=r2]').fill('10');await page.locator('[data-tr=r2]').press('Tab');await page.locator('[data-trgo]').click();await page.locator('.dlg').waitFor()}
    await prepareTrade();
    await page.locator('.dlgno').click();
    assert.equal(tradeCalls,0);
    await page.locator('[data-trgo]').click();await page.locator('.dlgok').click();
    await page.locator('#msg').filter({hasText:'再取得に失敗しました'}).waitFor();
    assert.match(await page.locator('#msg').innerText(),/売買成功fixture/);
    assert.equal(tradeCalls,1);
    await prepareTrade();await page.locator('.dlgok').click();
    await page.locator('#msg').filter({hasText:'前の操作後のデータを確認できていません'}).waitFor();
    assert.equal(tradeCalls,1);
    await page.locator('#reload').click();
    await page.locator('#msg').filter({hasNotText:'読み込み中…'}).waitFor();
    await prepareTrade();await page.locator('.dlgok').click();
    await until(()=>tradeCalls===2);
    await page.locator('#msg').filter({hasText:'売買成功fixture'}).waitFor();
    console.log('PASS confirmation/cancel, mutation success + failed reload, retry guard');
    await page.locator('#more').click();
    await page.locator('[data-sum=one]').click();
    await page.locator('#copybox').waitFor();
    const t=await page.locator('#copybox textarea').inputValue();
    assert.match(t,/架空拠点2/);assert.doesNotMatch(t,/架空拠点1/);
    console.log('PASS single-base summary and Clipboard fallback');
    assert.deepEqual(errors,[]);
    console.log('PASS no browser runtime errors; all network requests mocked');
  }catch(e){console.error('fixture requests',requests.map(r=>[r.op,r.v.status||r.v.id||r.v.territoryId||'']));console.error('fixture pane',await page.locator('#pane').innerText().catch(()=>''));console.error('fixture browser errors',errors);throw e}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
