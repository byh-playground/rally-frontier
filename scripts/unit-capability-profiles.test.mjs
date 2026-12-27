import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';
test('unit forms share cached capability classes; plain wire states never own behavior', async () => {
    const bytes = await bundle('scripts/unit-capability-profiles.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        assert.deepEqual(globalThis.testUnitProfiles(), {
            sameContact: true,
            legacyAndFactory: true,
            capabilities: ['undefined', 'undefined', 'function', 'function', 'function'],
            inert: true,
            started: true,
            exclusive: true,
            plainHolds: 's',
            restored: true,
            released: true,
            grounded: true,
            timer: true,
            active: true,
            tick: true,
        });
    } finally {
        delete globalThis.testUnitProfiles;
    }
});
