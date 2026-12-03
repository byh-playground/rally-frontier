const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');

const variant = process.env.QA_VARIANT || 'after';
const [width,height] = (process.env.QA_SIZE || '412x915').split('x').map(Number);
const output=process.env.QA_OUTPUT || '.qa/ftue';
const isHead=variant==='after';
const observer=`CONFIG.single.botWorker=false;
window.__ftueQA={MatchLifecycle,ActiveViewState,LaunchPresentation,compactHud,UiController,UiRuntimeState,LaunchRules,CampaignPresentation,stage:()=>campaignStage('paddy-first-shot')};`;
(async()=>{
    fs.mkdirSync(output,{recursive:true});
    const server=await serveSource(path.resolve('index.html'),{observer});
    const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,locale:'ko-KR',reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const frames={};
    const report={variant,width,height,frames};
    const read=()=>page.evaluate(()=>{
        const q=window.__ftueQA,r=q.ActiveViewState.renderer,s=q.ActiveViewState.snap;
        const el=id=>document.getElementById(id);
        const rect=e=>{if(!e)return null;const x=e.getBoundingClientRect();return {x:x.x,y:x.y,w:x.width,h:x.height,area:x.width*x.height}};
        const visible=e=>!!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0;
        const m=el('battleFtueMarker'), aim=el('aimLabel');
        const p=m?rect(m):null;
        const pt=p&&{x:p.x+p.w/2,y:p.y+p.h/2};
        return {tick:s?.tick,mode:el('gameScreen').dataset.compactHud||'desktop',canvas:rect(el('glCanvas')),
          wrap:rect(document.querySelector('.canvas-wrap')),hand:rect(el('launchHand')),cards:rect(el('launchCards')),
          cardRects:[...document.querySelectorAll('[data-launch-card]')].map(rect),
          insets:{...q.compactHud.insets},worldView:{w:r?.viewWorldW(),h:r?.viewWorldH(),zoom:r?.replayZoom},
          objective:el('campaignObjectiveLabel').textContent,marker:{visible:visible(m),edge:m?.hasAttribute('data-edge')||false,
          pointer:m?getComputedStyle(m).pointerEvents:null,text:m?.textContent||'',rect:p,
          hit:pt?document.elementFromPoint(pt.x,pt.y)?.id:null},
          aim:{visible:visible(aim),text:aim.textContent,phase:aim.dataset.chargePhase||null,rect:rect(aim)},
          hint:{visible:visible(el('launchActionHint')),text:el('launchActionHint').textContent},
          cue:visible(el('campaignCue')),fired:!!el('gameScreen').hasAttribute('data-has-fired'),
          patternIcons:document.querySelectorAll('.launch-pattern-icon').length,
          launches:s?.launchStats?.launches?.[0]||0,practice:s?.campaignPractice, mission:s?.campaignMission};
    });
    const sample=async(name,capture=false)=>{
        const value=await read();
        frames[name]=value;
        console.log('QA_LAYOUT '+JSON.stringify({name,...value}));
        if(capture){
            const bytes=await page.screenshot({path:path.join(output,name+'.jpg'),type:'jpeg',quality:52,animations:'disabled'});
            if(['idle','aim','capture','overheat'].includes(name))console.log('QA_IMAGE '+name+' '+bytes.toString('base64'));
        }
        return value;
    };
    try{
        await routePinnedSDK(page);
        await page.goto(server.url,{waitUntil:'domcontentloaded'});
        await page.waitForFunction(()=>window.__ftueQA&&window.RallyNetcode,null,{timeout:60000});
        await page.evaluate(()=>window.__ftueQA.MatchLifecycle.startSinglePlayerWebRTC('host','paddy-first-shot'));
        await page.waitForFunction(()=>{
            const q=window.__ftueQA,m=q.MatchLifecycle.singleMatch;
            return q.UiRuntimeState.value.screen==='game'&&q.ActiveViewState.renderer?.world&&
                q.ActiveViewState.snap?.campaignPractice&&Object.values(m?.sessions||{}).length===2&&
                Object.values(m.sessions).every(s=>s.netcodeSession?.ready&&s.sim?.tick>=2);
        },null,{timeout:60000});
        await page.waitForTimeout(350);
        const idle=await sample('idle',true);
        assert.ok(idle.canvas.w>100&&idle.canvas.h>100);
        if(isHead){
            assert.equal(idle.patternIcons,1,'rice icon');
            assert.ok(idle.marker.visible,'first practice guide is visible');
            assert.equal(idle.marker.edge,false,'opening target is on-screen');
            assert.equal(idle.marker.pointer,'none');
            assert.equal(idle.marker.hit,'glCanvas','guide must not intercept pointer');
        }
        // Observe an actual native hold/release, targeting the stationary practice troops.
        const target=await page.evaluate(()=>{
            const q=window.__ftueQA,s=q.ActiveViewState.snap,r=q.ActiveViewState.renderer;
            const u=s.units.find(u=>u.practiceTarget&&u.alive!==false),c=r.canvas.getBoundingClientRect();
            const p=r.worldToPx(r.viewX(u.x),r.viewY(u.y));
            return {x:c.left+p[0]*c.width/r.canvas.width,y:c.top+p[1]*c.height/r.canvas.height,
                world:{x:u.x,y:u.y},card:q.LaunchPresentation.card};
        });
        if(isHead)
            await page.evaluate(()=>window.__ftueQA.LaunchPresentation.feedback('이전 자원 부족 안내'));
        await page.mouse.move(target.x,target.y);
        await page.mouse.down();
        await page.waitForFunction(()=>window.__ftueQA.LaunchPresentation.hold,null,{timeout:10000});
        if(isHead){
            await page.waitForFunction(()=>document.getElementById('launchFeedback').classList.contains('hidden'),null,{timeout:5000});
            await page.evaluate(()=>{
                const q=window.__ftueQA;
                q.LaunchPresentation.hold.armedAt=performance.now()-q.LaunchRules.chargeMs-q.LaunchRules.overheatGraceMs-100;
            });
            await page.waitForFunction(()=>{
                const a=document.getElementById('aimLabel');
                return a.dataset.chargePhase==='overheated'&&!a.classList.contains('hidden')&&a.getBoundingClientRect().height>0;
            },null,{timeout:5000});
            const overheat=await sample('overheat',true);
            assert.ok(overheat.aim.visible);
            assert.match(overheat.aim.text,/과열/);
            assert.equal(overheat.canvas.w,idle.canvas.w);
            assert.equal(overheat.canvas.h,idle.canvas.h);
        }
        // Capture at fixed local gesture age to avoid screenshot latency deciding when the real
        // command is released. Gesture starts with native pointer input; only its local clock is set.
        await page.evaluate(()=>window.__ftueQA.LaunchPresentation.hold.armedAt=performance.now()-600);
        await page.waitForFunction(head=>{
            const a=document.getElementById('aimLabel');
            return !a.classList.contains('hidden') && (!head || ['charging','target','full'].includes(a.dataset.chargePhase));
        },isHead,{timeout:8000});
        const aim=await sample('aim',true);
        if(isHead){
            assert.ok(aim.aim.visible);
            assert.equal(aim.marker.visible,false,'marker hidden during aim');
            assert.ok(['charging','target','full'].includes(aim.aim.phase),'charging label phase');
        }
        // Set the local gesture duration to the actual rules' target distance, then release
        // using the same production launch path. Native mouse-up clears pointer capture.
        await page.evaluate(({world})=>{
            const q=window.__ftueQA,h=q.LaunchPresentation.hold,r=q.ActiveViewState.renderer;
            const ms=q.LaunchRules.holdFor(Math.hypot(world.x-h.cannonX,world.y-h.cannonY),h.card,0);
            h.armedAt=performance.now()-ms;
            q.LaunchPresentation.release(world);
        },target);
        await page.mouse.up();
        await page.waitForFunction(()=>window.__ftueQA.ActiveViewState.snap?.launchStats?.launches?.[0]>0,null,{timeout:20000});
        await page.waitForTimeout(250);
        const fired=await sample('fired',true);
        assert.equal(fired.aim.visible,false,'aim label disappears after release');
        assert.ok(fired.launches>=1);
        // Observe actual progression from stationary targets to the construction objective.
        for(let attempt=0;attempt<3;attempt++){
            if(await page.evaluate(()=>window.__ftueQA.ActiveViewState.snap.campaignPractice.doneTick!==null))break;
            await page.waitForTimeout(1800);
            if(await page.evaluate(()=>window.__ftueQA.ActiveViewState.snap.campaignPractice.doneTick!==null))break;
            await page.evaluate(()=>{
                const q=window.__ftueQA,s=q.MatchLifecycle.activeSession(),sim=s.sim,LR=q.LaunchRules;
                const u=sim.units.find(u=>u.practiceTarget&&u.alive!==false);
                if(!u)return;
                const c=sim.launchCannons(0).find(b=>LR.readyToLaunch(sim,b));
                if(c&&sim.wallet[0]>=LR.grain('rice').cost)
                    s.command({type:'LAUNCH',cannonId:c.id,unitType:'rice',x:Math.round(u.x),y:Math.round(u.y),holdMs:Math.round(LR.holdFor(Math.hypot(u.x-c.x,u.y-c.y),'rice'))});
            });
        }
        await page.waitForFunction(()=>window.__ftueQA.ActiveViewState.snap?.campaignPractice?.doneTick!==null,null,{timeout:15000});
        const capture=await sample('capture',true);
        assert.match(capture.objective,/거점/);
        if(isHead){
            assert.ok(capture.marker.visible,'capture marker');
            assert.ok(capture.marker.text.includes('병력')||capture.marker.text.includes('건설'));
            // Force camera away, observe existing edge marker and click it to navigate.
            await page.evaluate(()=>{const q=window.__ftueQA,r=q.ActiveViewState.renderer;r.focusViewWorld(r.world.width-100,100);});
            await page.waitForFunction(()=>document.getElementById('battleFtueMarker').hasAttribute('data-edge'),null,{timeout:8000});
            const edge=await sample('edge',true);
            assert.equal(edge.marker.pointer,'auto');
            const marker=page.locator('#battleFtueMarker');
            await marker.click({timeout:5000});
            await page.waitForFunction(()=>!document.getElementById('battleFtueMarker').hasAttribute('data-edge'),null,{timeout:8000});
            await sample('focused',true);
        }
        // Compact overlay controls must not alter battle or card layout.
        if(idle.mode!=='desktop'){
            await page.locator('#launchWalletToggle').click();
            await sample('wallet',true);
            await page.locator('#launchWalletToggle').click();
            await page.locator('#minimapExpandBtn').click();
            await sample('map',true);
            await page.locator('#minimapExpandBtn').click();
        }
        if(isHead){
            const extras=await page.evaluate(async()=>{
                const q=window.__ftueQA,LR=q.LaunchRules,s=q.ActiveViewState.snap,stage=q.stage();
                const {chargeFeedback,patternMarkup,campaignGuide,oilGuide,BattleFtue}=await import('/src/ui/battle-ftue.js');
                const times=[0,LR.chargeMs-1,LR.chargeMs,LR.chargeMs+LR.overheatGraceMs,LR.chargeMs+LR.overheatGraceMs+1];
                const charge=times.map(ms=>({ms,...chargeFeedback(ms),actual:LR.overheated(ms)}));
                const pattern=LR.deck.map(type=>({type,markup:patternMarkup(type).length}));
                const point=s.capturePoints.find(p=>p.id===stage.mission.firstCapture);
                const build={...structuredClone(s),wallet:[0,s.wallet[1]],buildings:[...s.buildings,{id:'qa-build',side:0,type:'outpost',alive:true,construction:{workDone:50,workRequired:100}}],capturePoints:s.capturePoints.map(p=>p.id===point.id?{...p,outpostId:'qa-build'}:p)};
                const constructed={...structuredClone(s),campaignMission:{...s.campaignMission,firstCaptureComplete:true}};
                const oil={...structuredClone(s),capturePoints:[{id:'oil-test',x:point.x,y:point.y,resourceType:'premium',owner:null,enabled:true}]};
                const shortage={...structuredClone(s),wallet:[0,s.wallet[1]],premiumWallet:[0,s.premiumWallet[1]]};
                q.LaunchPresentation.showResourceWarning(shortage,0,{cost:125,premiumCost:0});
                const foodFeedback=document.getElementById('launchFeedback').textContent;
                q.LaunchPresentation.showResourceWarning(shortage,0,{cost:0,premiumCost:50});
                const oilFeedback=document.getElementById('launchFeedback').textContent;
                return {charge,pattern,build:campaignGuide(stage,build,0),completed:campaignGuide(stage,constructed,0),
                    oil:oilGuide(oil,0),foodFeedback,oilFeedback};
            });
            assert.deepEqual(extras.charge.map(x=>x.phase),['charging','charging','full','full','overheated']);
            assert.ok(extras.charge.every(x=>(x.phase==='overheated')===x.actual));
            assert.equal(extras.pattern.length,23);
            assert.ok(extras.pattern.filter(p=>['rice','millet','popcorn','acorn','cotton','sesame'].includes(p.type)).every(p=>p.markup>0));
            assert.match(extras.build.label,/식량/);
            assert.equal(extras.completed.kind,'base');
            assert.equal(extras.oil.kind,'oil');
            assert.match(extras.foodFeedback,/초/);
            assert.match(extras.oilFeedback,/기름/);
            report.extras=extras;
            await sample('shortage',true);

        }
        assert.deepEqual(errors,[],'browser uncaught errors');
        report.pass=true;
        fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(report,null,2));
        console.log('QA_RESULT '+JSON.stringify({variant,width,height,frames:Object.fromEntries(Object.entries(frames).map(([k,v])=>[k,{canvas:v.canvas,hand:v.hand,cards:v.cards,insets:v.insets,marker:v.marker.visible,aim:v.aim.phase}]))}));
    }catch(e){
        console.log('QA_FAILURE '+JSON.stringify({message:e.message,errors,state:await read().catch(()=>null)}));
        await page.screenshot({path:path.join(output,'failure.jpg'),type:'jpeg'}).catch(()=>{});
        throw e;
    }finally{await browser.close();await server.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
