import test from 'node:test';
import assert from 'node:assert/strict';
import { HeroSortie } from '../src/sim/hero-sortie.js';
import { UnitRoute } from '../src/sim/unit-route.js';
import { SoldierUpgrade } from '../src/sim/soldier-upgrade.js';
test('owned sortie, navigation and upgrade records retain their exact plain saved keys', () => {
    const slot = HeroSortie.start('s1');
    slot.bind('u3');
    slot.toggle();
    const sides = [{ grape: structuredClone(slot), melon: null }, {}];
    HeroSortie.restore(sides);
    assert.deepEqual({ ...sides[0].grape }, { sortieId: 's1', mode: 'return', unitId: 'u3' });
    sides[0].grape.defeat();
    assert.equal(slot.unitId, 'u3');
    assert.deepEqual({ ...sides[0].grape }, { sortieId: 's1', mode: 'dead', unitId: null });
    const route = new UnitRoute({ goalA: 5, goalB: 3, layout: 33, cells: [1, 2, 7], index: 0 });
    route.advance(2);
    route.acceptLayout(34);
    assert.deepEqual(structuredClone(route), {
        goalA: 5,
        goalB: 3,
        layout: 34,
        cells: [1, 2, 7],
        index: 2,
    });
    const u = new SoldierUpgrade({ attacks: 0 });
    assert.deepEqual(
        [u.countHeavy(3), u.countHeavy(3), u.countHeavy(3), u.attacks],
        [false, false, true, 0],
    );
    const charged = new SoldierUpgrade({ charges: 2 });
    charged.spendCharge();
    assert.deepEqual({ ...charged }, { charges: 1 });
    const next = new SoldierUpgrade({ taken: 4 });
    next.recordImpact(7);
    assert.deepEqual(
        [next.dischargeShard(5), next.dischargeShard(5), next.dischargeShard(5), next.taken],
        [true, true, false, 1],
    );
    const second = new SoldierUpgrade({});
    second.armFollow(22, 'u1', true);
    assert.deepEqual({ ...second }, { followTick: 22, followId: 'u1', followBuilding: true });
    second.clearFollow();
    assert.deepEqual({ ...second }, { followTick: 0, followId: null, followBuilding: false });
});
