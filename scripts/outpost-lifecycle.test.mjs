import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { bundle } from './replay/build.mjs';
import { runInThisContext } from 'node:vm';
// Consecutive real match ticks, recorded before capture/harvest became owned instances.
test('capture, crop collection, release and regrowth preserve rollback', async () => {
    runInThisContext(
        new TextDecoder().decode(await bundle('scripts/outpost-lifecycle.fixture.mjs')),
    );
    try {
        const rows = globalThis.outpostTrace();
        assert.equal(rows.length, 60);
        assert.equal(
            createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
            '986a248615de11bf9141f7e6df6a2247260d86632e14d7c1f608d5805432b624',
        );
    } finally {
        delete globalThis.outpostTrace;
    }
});
