import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';

test('Unit owns health, lifecycle and CombatComponent transitions without changing state contract', async () => {
    const bytes = await bundle('scripts/unit-health-combat.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    const result = globalThis.runUnitHealthCombatFixture();
    delete globalThis.runUnitHealthCombatFixture;
    assert.deepEqual(result.lethalBeforePolicy, [-20, true]);
    assert.deepEqual(result.defeated, [0, false, null, false, 12]);
    assert.deepEqual(result.healed, [30, 100, 0]);
    assert.deepEqual(result.wounded, [37, 125, true]);
    assert.deepEqual(result.landed, [60, 150]);
    assert.deepEqual(result.grown, [48, 180, 30]);
    assert.deepEqual(result.subdued, [0, true]);
    assert.deepEqual(result.retired, [0, false, null, 'defend', 'work']);
    assert.deepEqual(result.rootResult, [100, 100, false]);
    assert.deepEqual(result.windup, ['u-target', 13, 10, 'u-target', 'unit']);
    assert.equal(result.afterTickImpact, 14);
    assert.equal(result.beforeTickImpact, 14);
    assert.equal(result.instant, 11);
    assert.deepEqual(result.timing, [17, 17, 13, 11]);
    assert.deepEqual(result.flashes, [3, 0]);
    assert.equal(result.basicUnaffected, 11);
    assert.deepEqual(result.ready, [14, 14]);
    assert.deepEqual(result.burst, {
        targetId: 'target',
        targetKind: 'unit',
        aimX: 31,
        aimY: 41,
        aimHeightFP: 51,
    });
    const { restoredSnapshot, snapshot, checksum, restoredChecksum, save, view, distinct } =
        result.serialized;
    assert.deepEqual(restoredSnapshot, snapshot);
    assert.deepEqual(checksum, restoredChecksum);
    assert.ok(distinct);
    assert.deepEqual(save.trustedExtra, { revision: 5 });
    assert.equal(save.hp, 100);
    assert.equal(Object.hasOwn(save, 'hitFlash'), false);
    assert.equal(Object.hasOwn(save.combat, 'basicAttackTick'), false);
    assert.equal(Object.hasOwn(save.combat, 'lastTimerTick'), false);
    assert.equal(snapshot.hitFlash, 3);
    assert.equal(view.combat.basicAttackTick, 11);
    assert.deepEqual(view.combat.burstAttack, result.burst);
    assert.deepEqual(result.postClear, [false, true]);
});
