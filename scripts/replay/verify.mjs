import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, firefox } from 'playwright';
import { PRODUCT_VERSION } from '../../src/core/product-version.js';
import { createHash } from 'node:crypto';

const manifest = JSON.parse(await readFile('_site/replay/manifest.json', 'utf8'));
const item = manifest.builds[PRODUCT_VERSION];
assert.equal(item.simulationVersion, PRODUCT_VERSION);
const { file, sha256 } = item.sources[0];
assert.equal(file, 'player-' + sha256 + '.js');
const source = await readFile('_site/replay/' + file, 'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'), sha256);
const { encoded, payload } = JSON.parse(
    await readFile(process.argv[2] || '.qa/simulation-host-transfer/world.json', 'utf8'),
);
for (const type of [chromium, firefox]) {
    const browser = await type.launch(
        type === chromium ? { channel: process.env.QA_BROWSER_CHANNEL || 'chrome' } : {},
    );
    try {
        const page = await browser.newPage();
        const run = (replay, build = PRODUCT_VERSION) =>
            page.evaluate(
                async ({ source, replay, build }) => {
                    const url = URL.createObjectURL(
                        new Blob([source], { type: 'text/javascript' }),
                    );
                    const worker = new Worker(url);
                    try {
                        return await new Promise((resolve, reject) => {
                            const timer = setTimeout(() => reject(Error('timeout')), 40000);
                            let timeline,
                                frames = 0;
                            worker.onerror = (e) =>
                                reject(Error(e.message + ' ' + e.lineno + ':' + e.colno));
                            worker.onmessage = ({ data }) => {
                                if (data.type === 'timeline') timeline = data;
                                if (data.type === 'frame') {
                                    data.bitmap.close();
                                    if (++frames === 1)
                                        worker.postMessage({
                                            type: 'seek',
                                            protocol: 1,
                                            seconds: timeline.seconds,
                                        });
                                    else {
                                        clearTimeout(timer);
                                        resolve({
                                            frames,
                                            seconds: timeline.seconds,
                                            events: timeline.events.length,
                                        });
                                    }
                                }
                                if (data.type === 'error') {
                                    clearTimeout(timer);
                                    resolve(data.code);
                                }
                            };
                            worker.postMessage({
                                type: 'open',
                                protocol: 1,
                                record: { id: 'isolated', mode: 'ai', build, replay },
                            });
                        });
                    } finally {
                        worker.terminate();
                        URL.revokeObjectURL(url);
                    }
                },
                { source, replay, build },
            );
        const result = await run(encoded);
        console.log(type.name(), browser.version(), result);
        assert.deepEqual(result, {
            frames: 2,
            seconds: payload.endTick / payload.tps,
            events: payload.commands.length + 2,
        });
        if (payload.checks.length > 2) {
            const checks = payload.checks.slice(0, -1);
            const endTick = checks.at(-1).tick;
            const partial = {
                ...payload,
                checks,
                endTick,
                commands: payload.commands.filter((c) => c.tick <= endTick),
                interrupted: true,
                reason: 'disconnect-timeout',
                winner: null,
            };
            assert.equal((await run(partial)).frames, 2);
            assert.equal(await run({ ...partial, interrupted: false }), 'format');
        }
        assert.equal(await run(encoded, 'old'), 'format');
        assert.equal(await run({ ...payload, mathVersion: 'other' }), 'format');
        assert.equal(await run({ ...payload, winner: 'invalid' }), 'hash');
        assert.equal(await run({ ...payload, commands: payload.commands.slice(0, -1) }), 'hash');
        for (const i of new Set([
            0,
            Math.floor(payload.checks.length / 2),
            payload.checks.length - 1,
        ])) {
            const bad = structuredClone(payload);
            bad.checks[i].checksum = 'bad';
            assert.equal(await run(bad), 'hash');
        }
    } finally {
        await browser.close();
    }
}
