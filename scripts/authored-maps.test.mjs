import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';
// Source: all six complete pre-refactor authored baseline layouts on 19e8913.
const golden = {
    artilleryBasin: '0652fd604e6426b511fecf03199c55a890fe6d53d2edb3e34f8161c2d025b0c3',
    causewayFlats: 'c7ad435fdfec4964d0b551d2292f9be60c0bcfaa439b951daf288947dabf093f',
    kingsHill: '9658aa3a9ef0d9de7f20c45d85f55538d65c50e2e040dfbece1d6ae80682ff09',
    smallField: '9e3fb92474171f9a1865919f0e48d448fef4990c464061b3690f0e49c257eb4a',
    twinGates: '65e309cfb88e04533596107c325217e400573624f2d5b34045b6665d121d917a',
    windRavines: 'b61c173e83163325982b88a606f1c076057f47581ee7132a4cb47f8bb8bdbc1d',
};
test('all authored maps preserve geometry and return independent layout data', async () => {
    const bytes = await bundle('scripts/authored-maps.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        for (const [name, expected] of Object.entries(golden)) {
            const map = globalThis.buildAuthoredMap(name),
                again = globalThis.buildAuthoredMap(name);
            assert.notEqual(map, again, name);
            assert.notEqual(map.capturePoints, again.capturePoints, name);
            assert.equal(
                createHash('sha256').update(JSON.stringify(map)).digest('hex'),
                expected,
                name,
            );
        }
    } finally {
        delete globalThis.buildAuthoredMap;
    }
});
