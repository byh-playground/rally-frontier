const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');
(async () => {
    const output = path.resolve('.qa/top-hud');
    fs.mkdirSync(output, {recursive:true});
    const app = await serveSource(path.resolve('index.html'), {observer:'window.__topQA = { ActiveViewState, LaunchPresentation, compactHud, UiRuntimeState };'});
    let browser;
    try {
        browser = await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
        const errors=[];
        const report=[];
        const equalRect=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<0.5);
        const overlaps=(a,b)=>a.x<b.x+b.width-0.5&&a.x+a.width>b.x+0.5&&a.y<b.y+b.height-0.5&&a.y+a.height>b.y+0.5;
        for(const language of ['ko-KR','en-US']){
            const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:language});
            const page=await context.newPage();
            page.on('pageerror',e=>errors.push(e.message));
            await routePinnedSDK(page);
            const campaign=language==='en-US';
            await page.goto(app.url+'?unlock=all&tps=10'+(campaign?'#/campaign/act1?stage=paddy-first-shot':''),{waitUntil:'domcontentloaded'});
            await page.waitForFunction(()=>document.documentElement.dataset.bootState==='ready'&&window.__topQA,null,{timeout:60000});
            await page.locator(campaign?'.cs-go':'#gameStartBtn').tap();
            await page.locator('#gameScreen').waitFor({state:'visible',timeout:35000});
            await page.waitForFunction(()=>document.querySelector('#launchHudMine .launch-team-health').textContent.endsWith('%')&&document.querySelector('#gameScreen').hasAttribute('data-compact-hud')&&document.querySelectorAll('#launchCards .launch-card').length>0,null,{timeout:15000});
            const rect=s=>page.locator(s).boundingBox();
            for(const [width,height,mode] of (campaign?[[390,844,'portrait'],[320,568,'portrait'],[667,320,'landscape']]:[[390,844,'portrait'],[360,640,'portrait'],[780,360,'landscape'],[568,280,'landscape']])){
                await page.setViewportSize({width,height});
                await page.waitForFunction(m=>document.getElementById('gameScreen').dataset.compactHud===m,mode);
                await page.waitForTimeout(200);
                const field=await rect('#glCanvas'), board=await rect('.launch-scoreboard'), menu=await rect('#matchMenuBtnGame'), mine=await rect('#launchHudMine'), enemy=await rect('#launchHudEnemy'), clock=await rect('#launchHudTime'), map=await rect('#minimapWrap'), expand=await rect('#minimapExpandBtn');
                assert(menu.width>=44&&menu.height>=44);
                assert(mine.x+mine.width<=clock.x+0.5&&clock.x+clock.width<=enemy.x+0.5,'score order');
                assert(Math.abs((mine.x+mine.width+enemy.x)/2-(clock.x+clock.width/2))<1.5,'clock centered');
                assert(Math.abs(mine.width-enemy.width)<1.5,'equal team width');
                assert(!overlaps(board,map)&&!overlaps(menu,board)&&!overlaps(board,expand));
                assert(Math.abs(map.y-board.y)<1);
                const textFit=await page.locator('.launch-team-label,.launch-team-health').evaluateAll(els=>els.every(el=>{const b=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return b.left>=p.left-0.5&&b.right<=p.right+0.5&&b.top>=p.top-0.5&&b.bottom<=p.bottom+0.5;}));
                assert(textFit,'team text overflow');
                if(!campaign)assert.equal(await page.locator('#launchCards .launch-card').count(),8);
                await page.screenshot({path:path.join(output,language+'-'+width+'x'+height+'.png')});
                await page.locator('#minimapExpandBtn').tap();
                assert.equal(await page.locator('#minimapExpandBtn').getAttribute('aria-pressed'),'true');
                const expanded=await rect('#minimapWrap');
                assert(expanded.width>map.width&&!overlaps(board,expanded),'expanded map overlaps score');
                assert(equalRect(field,await rect('#glCanvas'))&&equalRect(board,await rect('.launch-scoreboard')),'canvas or score moves');
                const expandedButton=await rect('#minimapExpandBtn');
                assert(expandedButton.y+expandedButton.height<=height,'map button off screen');
                if(campaign){
                    const goal=await rect('#campaignObjective');
                    assert(goal&&!overlaps(goal,expanded),'objective overlaps expanded map');
                    const toggle=page.locator('#campaignSideToggle');
                    if(await toggle.isVisible()){
                        await toggle.tap();
                        assert(await page.locator('#campaignObjectiveSide').isVisible());
                        assert(!overlaps(await rect('#campaignObjective'),expanded),'expanded side goal overlaps map');
                        await toggle.tap();
                    }
                }
                const beforeCamera=await page.evaluate(()=>({x:window.__topQA.ActiveViewState.renderer.cameraLeft,y:window.__topQA.ActiveViewState.renderer.cameraTop}));
                const content=await rect('#minimapCanvas');
                await page.touchscreen.tap(Math.round(content.x+content.width*0.86),Math.round(content.y+content.height*0.15));
                const afterCamera=await page.evaluate(()=>({x:window.__topQA.ActiveViewState.renderer.cameraLeft,y:window.__topQA.ActiveViewState.renderer.cameraTop}));
                assert(Math.abs(beforeCamera.x-afterCamera.x)+Math.abs(beforeCamera.y-afterCamera.y)>0,'minimap touch did not move camera');
                await page.locator('#minimapExpandBtn').tap();
                assert.equal(await page.locator('#minimapExpandBtn').getAttribute('aria-pressed'),'false');
                assert(equalRect(field,await rect('#glCanvas')));
                report.push({language,width,height,mode,canvas:field,scoreboard:board,map,expanded,canvasPercent:Math.round(1000*field.width*field.height/(width*height))/10});
                console.log('TOP_HUD_LAYOUT',JSON.stringify(report.at(-1)));
            }
            const labels=await page.locator('.launch-team-label').allTextContents();
            if(campaign)assert(labels.every(s=>!/[가-힣]/u.test(s)));
            const catalogErrors=await page.evaluate(async()=>{const seen=new Set(),errors=[];for(const name of ['shell','units','campaign','main','ui']){const table=(await import('/src/i18n/'+name+'-en.js')).default;for(const key of Object.keys(table)){if(seen.has(key))errors.push(key);seen.add(key);}}return errors;});
            assert.deepEqual(catalogErrors,[]);
            await context.close();
        }
        assert.deepEqual(errors,[]);
        fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
        console.log('TOP_HUD_PASS',JSON.stringify({layouts:report.length,errors,source:'actual game, Chrome SwiftShader, pinned QA SDK'}));
    }catch(error){console.error(error);process.exitCode=1;}
    finally{await browser?.close();await app.close();}
})();
