import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';
test('building construction, retained damage, tower timing, ordered salvo and defeat survive a save', async () => {
    const bytes = await bundle('scripts/building-lifecycle.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        assert.deepEqual(globalThis.testBuildingTransitions(), {
            partial: [56, 5, 5],
            mortar: [false, true, false],
            previous: null,
            shots: ['a', 'b'],
            restored: ['enemy', 11, 0.75, 15, 1],
            end: [0, false, null, []],
        });
    } finally {
        delete globalThis.testBuildingTransitions;
    }
});
