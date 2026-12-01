const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');
(async () => {
    const output = path.resolve('.qa/theme');
    fs.mkdirSync(output,{recursive:true});
    const app=await serveSource(path.resolve('index.html'),{observer:'window.__themeQA = { ActiveViewState, LaunchPresentation, compactHud, UiRuntimeState };'});
    let browser;
    try{
        browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
        const errors=[],report=[];
        const same=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<0.5);
        const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'ko-KR'});
        const page=await context.newPage();
        page.on('pageerror',e=>errors.push(e.message));
        page.on('response',r=>{if(r.url().includes('/assets/ui/')&&r.status()>=400)errors.push(r.status()+' '+r.url());});
        await routePinnedSDK(page);
        const rect=s=>page.locator(s).boundingBox();
        const shot=name=>page.screenshot({path:path.join(output,name+'.png')});
        const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.bootState==='ready'&&window.__themeQA,null,{timeout:60000});
        await page.goto(app.url+'?unlock=all&tps=10',{waitUntil:'domcontentloaded'});
        await ready();
        await page.locator('#campaignBtn').waitFor({state:'visible'});
        await shot('ko-title');
        for(const [width,height] of [[320,568],[780,360],[390,844]]){
            await page.setViewportSize({width,height});await page.waitForTimeout(150);
            for(const id of ['campaignBtn','gameStartBtn','deckEditBtn','friendMatchBtn','replayOpenBtn']){
                const b=await rect('#'+id);
                assert(b&&b.width>=44&&b.height>=44&&b.x>=-1&&b.x+b.width<=width+1,'title button '+id+' '+JSON.stringify(b));
            }
            const logo=await page.locator('.game-title').evaluate(el=>{const b=el.getBoundingClientRect(),hero=el.closest('.launch-hero').getBoundingClientRect();return {fontSize:parseFloat(getComputedStyle(el).fontSize),fit:b.top>=hero.top-1&&b.bottom<=hero.bottom+1&&el.scrollWidth<=el.clientWidth+1};});
            assert(logo.fit,'logo clipping '+JSON.stringify(logo));
            await shot('ko-title-'+width+'x'+height);
            console.log('THEME_LOGO',JSON.stringify({width,height,...logo}));
        }
        await page.locator('#titleSettingsBtn').tap();
        await page.locator('#settingsSheet').waitFor({state:'visible'});
        await shot('ko-settings');
        await page.locator('#settingsSheet [data-sheet-close]').first().tap();
        await page.locator('#deckEditBtn').tap();
        await page.locator('#deckDialog').waitFor({state:'visible'});
        assert(await page.locator('#deckSelected .deck-slot').count()>0);
        await shot('ko-deck');
        await page.locator('#deckCloseBtn').tap();
        await page.locator('#campaignBtn').tap();
        await page.locator('.cs-prologue').waitFor({state:'visible'});
        await shot('ko-campaign-prologue');
        await page.locator('.cs-go').tap();
        await page.locator('[data-chapter="act1"]').tap();
        await page.locator('.cs-go').waitFor({state:'visible'});
        await shot('ko-campaign-stage');
        await page.goto(app.url+'?unlock=all&tps=10',{waitUntil:'domcontentloaded'});
        await ready();
        await page.locator('#gameStartBtn').tap();
        await page.locator('#gameScreen').waitFor({state:'visible',timeout:35000});
        await page.waitForFunction(()=>document.querySelectorAll('#launchCards .launch-card').length===8,null,{timeout:15000});
        for(const [width,height,mode] of [[390,844,'portrait'],[360,640,'portrait'],[780,360,'landscape'],[568,280,'landscape']]){
            await page.setViewportSize({width,height});await page.waitForFunction(m=>document.getElementById('gameScreen').dataset.compactHud===m,mode);
            await page.waitForTimeout(120);
            const before=await rect('#glCanvas');
            const cards=await page.locator('#launchCards .launch-card').evaluateAll(els=>els.map(el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height}}));
            assert.equal(cards.length,8);
            assert(cards.every(b=>b.x>=-1&&b.y>=-1&&b.x+b.width<=width+1&&b.y+b.height<=height+1&&b.width>=44&&b.height>=44),'card visibility '+JSON.stringify(cards));
            const issues=await page.locator('#launchCards .launch-card').evaluateAll(els=>els.flatMap(el=>{
                const box=el.getBoundingClientRect();
                const rows=[el.querySelector('.launch-card-portrait'),el.querySelector('.hero-card-name')||el.querySelector('b'),el.querySelector('.hero-card-health'),el.querySelector('em')].filter(Boolean).filter(n=>!n.hidden).map(n=>n.getBoundingClientRect());
                const issues=[];
                for(let i=1;i<rows.length;i++)if(rows[i-1].bottom>rows[i].top+0.6)issues.push({type:el.dataset.launchCard,previous:rows[i-1].bottom,next:rows[i].top});
                for(const n of el.querySelectorAll('em [data-cost-resource]')){const r=n.getBoundingClientRect();if(r.left<box.left-0.6||r.right>box.right+0.6||r.bottom>box.bottom+0.6)issues.push({cost:el.dataset.launchCard,rect:{x:r.x,y:r.y,width:r.width,height:r.height}});}
                return issues;
            }));
            assert.deepEqual(issues,[],'card rows or cost overflow');
            const infoSizes=await page.locator('#launchCards .launch-card-info').evaluateAll(els=>els.map(el=>{const b=el.getBoundingClientRect();return {width:b.width,height:b.height,style:getComputedStyle(el).backgroundImage};}));
            assert(infoSizes.every(b=>b.width>=24&&b.height>=24&&b.style.includes('radial-gradient')),'detail touch target');
            const wallet=await rect('#launchWalletToggle'),upgrade=await rect('#launchRangeBtn');
            assert(wallet.height>=44&&upgrade.height>=44);
            assert(await page.locator('#launchWalletToggle .wallet-value').evaluateAll(els=>els.every(el=>el.textContent.trim().length>0)));
            const iconReady=await page.locator('#launchWalletToggle .ui-resource-symbol').evaluateAll(els=>els.every(el=>getComputedStyle(el).backgroundImage.includes('/assets/ui/')));
            assert(iconReady,'resource icon');
            await page.locator('#launchWalletToggle').tap();
            assert(await page.locator('#launchWalletPanel').isVisible());
            assert(same(before,await rect('#glCanvas')));
            await page.keyboard.press('Escape');
            await page.locator('#minimapExpandBtn').tap();
            assert(same(before,await rect('#glCanvas')));
            await page.locator('#minimapExpandBtn').tap();
            await shot('ko-battle-'+width+'x'+height);
            report.push({width,height,mode,canvas:before,canvasPercent:Math.round(1000*before.width*before.height/(width*height))/10,cards:cards.length});
            console.log('THEME_LAYOUT',JSON.stringify(report.at(-1)));
        }
        await page.setViewportSize({width:390,height:844});
        await page.waitForTimeout(150);
        await page.locator('#launchCards .launch-card-info').first().tap();
        await page.locator('#cardDetail').waitFor({state:'visible'});
        await shot('ko-card-detail');
        await page.locator('#cardDetail [data-sheet-close]').tap();
        const info=page.locator('#launchCards .launch-card-info').first();
        // Switch from touch to keyboard modality using real Tab navigation.
        await page.locator('#launchWalletToggle').focus();
        let found=false;
        for(let i=0;i<30;i++){
            await page.keyboard.press('Tab');
            if(await info.evaluate(el=>document.activeElement===el)){found=true;break;}
        }
        assert(found,'card info reachable by Tab');
        assert(await info.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'),'keyboard focus indicator');
        await page.emulateMedia({reducedMotion:'reduce'});
        assert(await info.evaluate(el=>getComputedStyle(el).transitionDuration.split(',').every(s=>parseFloat(s)===0)));
        await page.emulateMedia({reducedMotion:'no-preference'});
        console.log('THEME_ACCESS_PASS');
        const target=page.locator('#launchCards .launch-card:not(.hero-card):not(:disabled)').first();
        await target.tap();
        const field=await rect('#glCanvas'),cdp=await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(field.x+field.width*0.52),y:Math.round(field.y+field.height*0.72)}]});
        await page.waitForFunction(()=>!!window.__themeQA.LaunchPresentation.hold,null,{timeout:3000});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForFunction(()=>document.getElementById('gameScreen').hasAttribute('data-has-fired'),null,{timeout:5000});
        console.log('THEME_TOUCH_PASS');
        await page.locator('#matchMenuBtnGame').tap();
        await page.locator('#matchMenuModal').waitFor({state:'visible'});
        await shot('ko-match-menu');
        page.on('dialog',d=>d.accept());
        await page.locator('#matchMenuSurrenderBtn').tap();
        await page.locator('#result').waitFor({state:'visible',timeout:20000});
        await shot('ko-result');
        await context.close();
        const en=await browser.newContext({viewport:{width:320,height:568},hasTouch:true,isMobile:true,locale:'en-US'});
        const ep=await en.newPage();ep.on('pageerror',e=>errors.push(e.message));await routePinnedSDK(ep);
        await ep.goto(app.url+'?unlock=all&tps=10',{waitUntil:'domcontentloaded'});
        await ep.waitForFunction(()=>document.documentElement.dataset.bootState==='ready',null,{timeout:60000});
        await ep.screenshot({path:path.join(output,'en-title-320x568.png')});
        const enBtns=await ep.locator('#campaignBtn,#gameStartBtn,#deckEditBtn,#friendMatchBtn,#replayOpenBtn').evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1));
        assert(enBtns,'English title button overflow');
        await ep.locator('#gameStartBtn').tap();
        await ep.waitForFunction(()=>document.querySelectorAll('#launchCards .launch-card').length===8,null,{timeout:35000});
        await ep.screenshot({path:path.join(output,'en-battle-320x568.png')});
        assert.deepEqual(errors,[]);
        fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({report,errors},null,2));
        console.log('THEME_PASS',JSON.stringify({layouts:report.length,errors,source:'actual game Chrome SwiftShader with pinned SDK and Noto CJK'}));
        await en.close();
    }catch(error){console.error(error);process.exitCode=1;}
    finally{await browser?.close();await app.close();}
})();
