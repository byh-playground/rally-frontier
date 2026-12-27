const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { openCheckout, runScene } = require('./debug-scene.cjs');

class SceneParity {
    static cases = [
        [
            'breath',
            'scene=unit&map=standard&seed=1&unit=chili&count=2&x=1400&y=2900&enemy=rice&enemyCount=8&gap=160&tick=14',
        ],
        [
            'chain',
            'scene=unit&map=standard&seed=1&unit=cotton&count=2&x=1400&y=2900&enemy=rice&enemyCount=8&gap=160&tick=16',
        ],
        [
            'recovery',
            'scene=launch&map=standard&seed=1&unit=grape&heroLevel=5&x=1400&y=2900&enemy=rice&enemyCount=12&enemyX=1400&enemyY=2690&ally=pea&allyCount=3&tick=30',
        ],
        [
            'sac',
            'scene=unit&map=standard&seed=1&unit=peanut&count=16&x=1400&y=2820&blight=1&sac=1400,2600&captive=pea&captiveCount=10&enemy=rice&enemyCount=14&gap=620&tick=12',
        ],
        ['AI', 'scene=ai-match&map=standard&seed=7&tick=15'],
        ['collision', 'scene=melee&map=standard&seed=1&units=20&mix=redbean,millet&tick=29'],
    ];
    static canonical(state) {
        assert.ok(state.checksum, 'no authoritative game checksum');
        assert.deepEqual(state.pageErrors ?? [], [], 'uncaught browser exception');
        // Measured wall-clock timings are necessarily machine dependent; preserve sample counts,
        // simulation tick/checksum, draw submission/material counts and all semantic probe fields.
        const { openMs, tickMs, stageMs, tickTimes, ...rest } = state;
        return { ...rest, tickSamples: tickMs?.ticks ?? 0, stageSamples: stageMs?.samples ?? 0 };
    }
    static async main(prior) {
        assert.ok(prior, 'pass the isolated base checkout');
        const checkouts = [];
        const browser = await chromium.launch({
            channel: process.env.QA_BROWSER_CHANNEL || 'chrome',
            args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        });
        try {
            for (const p of [path.resolve(prior), path.resolve(__dirname, '..')])
                checkouts.push(await openCheckout(p));
            for (const [label, query] of this.cases) {
                const states = [];
                for (const co of checkouts)
                    states.push(this.canonical(await runScene(browser, co, { query, ticks: 2 })));
                assert.deepEqual(states[1], states[0], label);
                console.log(label, states[1].simTick, states[1].checksum);
            }
        } finally {
            await browser.close();
            for (const co of checkouts) await co.server.close();
        }
    }
}
SceneParity.main(process.argv[2]).catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
