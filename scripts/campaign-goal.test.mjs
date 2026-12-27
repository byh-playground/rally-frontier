import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';
test('all six declared campaign side goals restore independent owners, plain keys and exact continued decisions', async () => {
    const bytes = await bundle('scripts/campaign-goal.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        const cases = globalThis.exerciseOwnedCampaignGoals();
        assert.equal(cases.length, 6);
        for (const row of cases) {
            assert.ok(row.owned && row.notShared, row.kind);
            assert.deepEqual(row.savedKeys, ['status', 'tick']);
            assert.ok(row.states.every(Boolean), row.kind);
        }
    } finally {
        delete globalThis.exerciseOwnedCampaignGoals;
    }
});
