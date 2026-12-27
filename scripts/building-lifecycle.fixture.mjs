import { Building } from '../src/sim/entities.js';
import { ConstructionRules } from '../src/sim/construction-rules.js';
globalThis.testBuildingTransitions = () => {
    const initial = ConstructionRules.create(
        { cost: 10, workRequired: 10, initialHpRatio: 0.2 },
        3,
    );
    const b = new Building({ id: 'test', hp: 20, maxHp: 100, alive: true, construction: initial });
    b.loseHealth(4);
    b.applyConstructionLabor(5, 5);
    const partial = [b.hp, b.construction.workDone, b.construction.invested];
    b.trackTowerTarget({ id: 'enemy' });
    b.beginTowerCooldown(7, { carry: 0.75, ticks: 4 });
    b.overheatUntil(15);
    const mortar = [b.nextShotIsMortar(2), b.nextShotIsMortar(2), b.nextShotIsMortar(2)];
    b.queueShell({ tick: 15, id: 'a' });
    b.queueShell({ tick: 15, id: 'b' });
    const restored = Building.fromState(b.toState('save'));
    const previous = restored.takeDueShell(14),
        first = restored.takeDueShell(15),
        second = restored.takeDueShell(15);
    b.discardSalvo();
    b.completeConstruction();
    b.destroy();
    return {
        partial,
        mortar,
        previous,
        shots: [first.id, second.id],
        restored: [
            restored.targetId,
            restored.cooldownUntil,
            restored.attackCooldownPhase,
            restored.launchReadyTick,
            restored.attacksSinceMortar,
        ],
        end: [b.hp, b.alive, b.construction, b.salvo],
    };
};
