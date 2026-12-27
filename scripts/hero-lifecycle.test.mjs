import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';
test('live hero owners retain reserve transfer, aura, meter, nested puddle timers and snapshot independence', async () => {
    const bytes = await bundle('scripts/hero-lifecycle.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        assert.deepEqual(globalThis.testHeroLifecycle(), {
            landed: true,
            clearedOnLanding: true,
            meter: 23,
            puddles: 1,
            ready: 121,
            hadAlly: true,
            removed: true,
            exact: true,
            independent: true,
            reset: true,
            transferred: true,
            valid: true,
            snapshotPlain: true,
        });
    } finally {
        delete globalThis.testHeroLifecycle;
    }
});
