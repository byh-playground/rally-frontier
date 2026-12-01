const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');
(async () => {
    const output = path.resolve('.qa/compact-hud');
    fs.mkdirSync(output, { recursive: true });
    const app = await serveSource(path.resolve('index.html'), { observer: 'window.__compactQA = { ActiveViewState, LaunchPresentation, compactHud, UiRuntimeState };' });
    let browser;
    try {
        browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR' });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await routePinnedSDK(page);
        await page.goto(app.url + '?unlock=all&tps=10', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.documentElement.dataset.bootState === 'ready' && window.__compactQA, null, { timeout: 60000 });
        await page.locator('#gameStartBtn').tap();
        await page.locator('#gameScreen').waitFor({ state: 'visible', timeout: 35000 });
        await page.waitForFunction(() => document.querySelectorAll('#launchCards .launch-card').length === 8, null, { timeout: 15000 });
        const report = [];
        const catalogErrors = await page.evaluate(async () => {
            const seen = new Set(), errors = [];
            for (const name of ['shell','units','campaign','main','ui']) {
                const table = (await import('/src/i18n/'+name+'-en.js')).default;
                for (const key of Object.keys(table)) {
                    if (seen.has(key)) errors.push(key);
                    seen.add(key);
                }
            }
            return errors;
        });
        assert.deepEqual(catalogErrors, []);
        const target = await page.locator('#launchCards .launch-card:not(.hero-card):not(:disabled)').first();
        await target.tap();
        const field = await page.locator('#glCanvas').boundingBox();
        const cdp = await context.newCDPSession(page);
        const touch = {x:Math.round(field.x+field.width*0.52), y:Math.round(field.y+field.height*0.72)};
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touch]});
        await page.waitForFunction(() => !!window.__compactQA.LaunchPresentation.hold, null, {timeout:3000});
        assert.equal(await page.locator('#launchActionHint').getAttribute('data-state'),'aiming');
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForFunction(() => document.getElementById('gameScreen').hasAttribute('data-has-fired'),null,{timeout:5000});
        assert.equal(await page.locator('#launchActionHint').isVisible(),false);
        console.log('COMPACT_TOUCH_PASS hold, release, confirmed launch, idle hint hidden');
        const rect = selector => page.locator(selector).boundingBox();
        const same = (a,b) => ['x','y','width','height'].every(k => Math.abs(a[k]-b[k]) < 0.5);
        for (const [width,height,mode] of [[780,360,'landscape'],[568,280,'landscape']]) {
            await page.setViewportSize({ width,height });
            await page.waitForFunction(m => document.getElementById('gameScreen').dataset.compactHud === m,mode);
            await page.waitForTimeout(180);
            const before = await rect('#glCanvas');
            const cards = await page.locator('#launchCards .launch-card').evaluateAll(els => els.map(el => {const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};}));
            assert.equal(cards.length,8);
            assert(cards.every(b => b.x>=-0.5 && b.y>=-0.5 && b.x+b.width<=width+0.5 && b.y+b.height<=height+0.5 && b.width>=44 && b.height>=44), JSON.stringify(cards));
            const rowIssues = await page.locator('#launchCards .launch-card').evaluateAll(els => els.flatMap(el => {
                const rows = [el.querySelector('.launch-card-portrait'),el.querySelector('.hero-card-name')||el.querySelector('b'),el.querySelector('.hero-card-health'),el.querySelector('em')].filter(Boolean).filter(n=>!n.hidden).map(n=>n.getBoundingClientRect());
                const issues=[];
                for(let i=1;i<rows.length;i++) if(rows[i-1].bottom>rows[i].top+0.6) issues.push({type:el.dataset.launchCard,previous:rows[i-1].bottom,next:rows[i].top});
                return issues;
            }));
            assert.deepEqual(rowIssues,[],'card info rows overlap');
            const shortage = await page.locator('#launchCards .launch-card.unaffordable').evaluateAll(els => els.map(el => {
                const style = getComputedStyle(el,'::after');
                const info = el.parentElement.querySelector('.launch-card-info');
                const card = el.getBoundingClientRect(), detail = info.getBoundingClientRect();
                return {text:style.content, right:card.left+parseFloat(style.left)+parseFloat(style.width), infoLeft:detail.left};
            }));
            assert(shortage.every(item => item.right <= item.infoLeft+1), JSON.stringify(shortage));
            const wallet = await rect('#launchWalletToggle');
            const upgrade = await rect('#launchRangeBtn');
            assert(wallet.height>=44 && upgrade.height>=44);
            await page.locator('#launchWalletToggle').tap();
            assert.equal(await page.locator('#launchWalletToggle').getAttribute('aria-expanded'),'true');
            assert(await page.locator('#launchWalletPanel').isVisible());
            assert(same(before,await rect('#glCanvas')),'wallet resize');
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('#launchWalletToggle').getAttribute('aria-expanded'),'false');
            const small = await rect('#minimapWrap');
            await page.locator('#minimapExpandBtn').tap();
            assert.equal(await page.locator('#minimapExpandBtn').getAttribute('aria-pressed'),'true');
            assert((await rect('#minimapWrap')).width > small.width);
            assert(same(before,await rect('#glCanvas')),'minimap resize');
            await page.locator('#minimapExpandBtn').tap();
            assert.equal(await page.locator('#minimapExpandBtn').getAttribute('aria-pressed'),'false');
            report.push({width,height,mode,canvas:before,cards:cards.length,canvasPercent:Math.round(1000*before.width*before.height/(width*height))/10,wallet,upgrade,overlayStable:true});
            await page.screenshot({path:path.join(output,width+'x'+height+'.png')});
            console.log('COMPACT_LAYOUT',JSON.stringify(report.at(-1)));
        }
        assert.deepEqual(errors,[]);
        fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
        console.log('COMPACT_QA_PASS',JSON.stringify({layouts:report.length,errors,source:'actual game, pinned QA SDK route, Chrome SwiftShader'}));
    } catch (error) {
        console.error(error);
        process.exitCode=1;
    } finally {
        await browser?.close();
        await app.close();
    }
})();
