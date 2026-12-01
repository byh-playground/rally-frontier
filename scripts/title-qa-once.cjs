const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {serveSource,routePinnedSDK}=require('./netcode-qa-module.cjs');
(async()=>{
 const output=path.resolve('.qa/title');fs.mkdirSync(output,{recursive:true});
 const app=await serveSource(path.resolve('index.html'),{observer:'window.__titleQA={LaunchScreens,roster,CampaignActs,campaignProgress};'});
 const old=await serveSource(path.join(process.env.TITLE_BASE,'index.html'));
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const errors=[],report=[];
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'ko-KR',reducedMotion:'reduce'});
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().includes('/assets/ui/')&&r.status()>=400)errors.push(r.status()+' '+r.url())});await routePinnedSDK(page);
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.bootState==='ready'&&!document.body.classList.contains('boot-loading'),null,{timeout:60000});
  const shot=n=>page.screenshot({path:path.join(output,n+'.png')});
  const rect=s=>page.locator(s).boundingBox();
  const route=h=>page.waitForFunction(x=>location.hash===x,h,{timeout:5000});
  await page.goto(old.url+'?tps=10');await ready();const baseline=await rect('.launch-hero');await shot('before-390x844');
  await page.goto(app.url+'?tps=10');await ready();await page.waitForFunction(()=>window.__titleQA?.roster&&document.querySelector('#campaignBtn > span').textContent==='캠페인 시작');
  const after=await rect('.launch-hero');assert(after.height>baseline.height,'hero area');console.log('TITLE_AREA',JSON.stringify({before:baseline,after}));await shot('after-390x844');
  for(const [width,height] of [[320,568],[780,360],[390,844]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(100);
   assert.equal(await page.locator('#lobby .launch-title-actions button:visible').count(),3);
   for(const id of ['campaignBtn','titleVersusBtn','deckEditBtn']){
    const b=await rect('#'+id);assert(b&&b.width>=44&&b.height>=44&&b.x>=-1&&b.x+b.width<=width+1&&b.y+b.height<=height+1,'target '+id+' '+JSON.stringify(b));
   }
   assert.equal(await page.locator('#gameStartBtn,#friendMatchBtn,#replayOpenBtn,#installPwaBtn,#installGuideBtn').evaluateAll(els=>els.filter(el=>el.getClientRects().length).length),0);
   const color=await page.locator('#campaignBtn').evaluate(el=>({color:getComputedStyle(el).backgroundColor,bg:getComputedStyle(el).backgroundImage}));assert.deepEqual(color,{color:'rgb(255, 211, 92)',bg:'none'});
   const logo=await rect('.game-title'),hero=await rect('.launch-hero');assert(logo.y>=hero.y-1&&logo.y+logo.height<=hero.y+hero.height+1,'logo clipped');
   await shot('after-'+width+'x'+height);report.push({width,height,hero,visibleActions:3});console.log('TITLE_LAYOUT',JSON.stringify(report.at(-1)));
  }
  await page.locator('#titleVersusBtn').tap();await route('#/versus');assert(await page.locator('#versusSheet').isVisible());assert(await page.locator('#lobby .launch-title-actions').evaluate(el=>el.inert));await shot('versus-390x844');
  await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'friendMatchBtn');await page.keyboard.press('Tab');assert(await page.locator('#versusSheet [data-sheet-close]').evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Escape');await page.locator('#versusSheet').waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement.id==='titleVersusBtn',null,{timeout:2000});assert.equal(await page.evaluate(()=>document.activeElement.id),'titleVersusBtn');
  await page.locator('#titleVersusBtn').tap();await page.locator('#friendMatchBtn').tap();await route('#/friend');assert(await page.locator('#friendCreateBtn').isVisible()&&await page.locator('#friendJoinBtn').isVisible());await shot('friend');
  await page.goBack();await route('#/versus');assert(await page.locator('#versusSheet').isVisible());await page.locator('#versusSheet [data-sheet-close]').tap();
  await page.locator('#deckEditBtn').tap();await page.locator('#deckDialog').waitFor({state:'visible'});await page.locator('#deckCloseBtn').tap();
  await page.locator('#titleSettingsBtn').tap();await route('#/settings');assert(await page.locator('#titleUpdateStamp').isVisible());await shot('settings');
  if(await page.locator('#installGuideBtn').isVisible()){await page.locator('#installGuideBtn').tap();assert(await page.locator('#installGuideModal').isVisible());await page.keyboard.press('Escape');assert(!(await page.locator('#installGuideModal').isVisible()));assert(await page.locator('#settingsSheet').isVisible())}
  await page.locator('#settingsHelpBtn').tap();assert(await page.locator('#launchHelpSheet').isVisible());await page.locator('#launchHelpSheet [data-sheet-close]').tap();
  await page.locator('#titleSettingsBtn').tap();const picker=page.waitForEvent('filechooser');await page.locator('#replayOpenBtn').tap();await (await picker).setFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{')});
  await page.locator('#singleStatus[role=alert]').waitFor({state:'visible'});assert(!(await page.locator('#settingsSheet').isVisible()));console.log('TITLE_MENU_PASS chooser, focus trap, Escape, friend back, deck, settings, install, help, replay error');
  await page.locator('#campaignBtn').tap();await page.locator('.cs-prologue').waitFor({state:'visible'});await page.locator('.cs-go').tap();await page.locator('.cs-home').waitFor({state:'visible'});await page.locator('#campaignScreenBack').tap();
  const mark=async count=>page.evaluate(async count=>{const {roster,CampaignActs}=window.__titleQA;const stages=count==='all'?CampaignActs.chapters.flatMap(c=>c.stages):CampaignActs.chapters[0].stages.slice(0,count);for(const stage of stages)await roster.recordClear({stageId:stage.id,cleared:true,opensRegion:stage.region,grants:[stage.rewardCard].filter(Boolean)});return roster.clearedStages.size},count);
  assert.equal(await mark(1),1);await page.locator('#titleSettingsBtn').tap();await page.locator('#settingsSheet [data-sheet-close]').tap();assert.equal(await page.locator('#campaignBtn > span').innerText(),'캠페인 이어하기');await shot('continue');
  await page.locator('#campaignBtn').tap();await route('#/campaign/act1');assert(await page.locator('.cs-journey').isVisible());assert.equal(await page.locator('.cs-node.is-picked').getAttribute('data-stage'),'paddy-stained-beans');
  await page.locator('#campaignScreenBack').tap();await page.locator('#campaignScreenBack').tap();assert.equal(await mark(4),4);
  await page.locator('#campaignBtn').tap();await page.locator('.cs-home').waitFor({state:'visible'});assert.equal(await page.locator('.cs-region:not(:disabled)').count(),3);await page.locator('#campaignScreenBack').tap();
  assert((await mark('all'))>4);await page.locator('#titleSettingsBtn').tap();await page.locator('#settingsSheet [data-sheet-close]').tap();assert.equal(await page.locator('#campaignBtn > span').innerText(),'캠페인 다시 보기');await shot('complete');
  await page.locator('#campaignBtn').tap();await page.locator('.cs-home').waitFor({state:'visible'});await page.locator('#campaignScreenBack').tap();console.log('TITLE_PROGRESS_PASS new, isolated roster writes, resume, multi-region, complete');
  await page.emulateMedia({reducedMotion:'no-preference'});await page.locator('#titleBattle canvas').first().waitFor({state:'visible',timeout:15000});await shot('live-title');
  await page.locator('#titleVersusBtn').tap();await page.locator('#gameStartBtn').tap();await page.locator('#gameScreen').waitFor({state:'visible',timeout:35000});await page.waitForFunction(()=>document.querySelectorAll('#launchCards .launch-card').length>0,null,{timeout:15000});assert(!(await page.locator('#versusSheet').isVisible()));await shot('ai-match');await ctx.close();
  const en=await browser.newContext({viewport:{width:320,height:568},hasTouch:true,isMobile:true,locale:'en-US',reducedMotion:'reduce'});const ep=await en.newPage();ep.on('pageerror',e=>errors.push(e.message));await routePinnedSDK(ep);await ep.goto(app.url+'?tps=10');await ep.waitForFunction(()=>document.documentElement.dataset.bootState==='ready',null,{timeout:60000});
  assert.equal(await ep.locator('#campaignBtn > span').innerText(),'Start Campaign');await ep.screenshot({path:path.join(output,'en-title-320x568.png')});await ep.locator('#titleVersusBtn').tap();assert.doesNotMatch(await ep.locator('#versusSheet').innerText(),/[가-힣]/u);await ep.screenshot({path:path.join(output,'en-versus-320x568.png')});await ep.keyboard.press('Escape');await ep.locator('#titleSettingsBtn').tap();const settingsText=await ep.locator('#settingsSheet').evaluate(el=>{const copy=el.cloneNode(true);for(const child of copy.querySelectorAll('option[lang],.hidden'))child.remove();return copy.textContent});assert.doesNotMatch(settingsText,/[가-힣]/u);
  const keys=await ep.evaluate(async()=>{const seen=new Set(),errors=[];for(const name of ['shell','units','campaign','main','ui']){const table=(await import('/src/i18n/'+name+'-en.js')).default;for(const key of Object.keys(table)){if(seen.has(key))errors.push(key);seen.add(key)}}return errors});assert.deepEqual(keys,[]);assert.deepEqual(errors,[]);await en.close();
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({baseline,after,report,errors},null,2));console.log('TITLE_PASS',JSON.stringify({layouts:report.length,errors,source:'actual Chrome source, pinned SDK, Noto CJK'}));
 }catch(error){console.error(error);process.exitCode=1}finally{await browser?.close();await app.close();await old.close()}
})();
