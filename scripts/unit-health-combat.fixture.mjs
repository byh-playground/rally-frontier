import { Unit } from '../src/sim/entities.js';

globalThis.runUnitHealthCombatFixture = () => {
    const spec = {
        id: 'u-fixture',
        type: 'rice',
        side: 0,
        hp: 100,
        maxHp: 100,
        alive: true,
        constructionWork: { phase: 'defend' },
        harvestJob: { phase: 'work' },
        impactMotion: { heightFP: 12 },
        trustedExtra: { revision: 5 },
    };
    const unit = new Unit(spec);
    unit.loseHealth(120);
    const lethalBeforePolicy = [unit.hp, unit.alive];
    unit.markDefeated();
    const defeated = [
        unit.hp,
        unit.alive,
        unit.constructionWork,
        Object.hasOwn(unit, 'harvestJob'),
        unit.impactMotion.heightFP,
    ];

    const recover = new Unit(spec);
    recover.loseHealth(30);
    const healed = [recover.recoverHealth(80), recover.hp, recover.recoverHealth(0)];
    recover.initializeFormationHealth(125);
    recover.initializeScenarioHealth(37);
    const wounded = [recover.hp, recover.maxHp, recover.alive];
    recover.restoreHeroLandingHealth(150, 60);
    const landed = [recover.hp, recover.maxHp];
    recover.restorePassengerHealth(18);
    const hpGain = recover.increaseHealthCapacity(180);
    const grown = [recover.hp, recover.maxHp, hpGain];
    recover.subdueHealth();
    const subdued = [recover.hp, recover.alive];

    const transport = new Unit(spec);
    transport.retireForTransport();
    const retired = [
        transport.hp,
        transport.alive,
        transport.impactMotion,
        transport.constructionWork.phase,
        transport.harvestJob.phase,
    ];
    const rooted = new Unit(spec);
    rooted.completeRooting();
    const rootResult = [rooted.hp, rooted.maxHp, rooted.alive];

    const actor = new Unit(spec);
    actor.beginAttackWindup(10, 3, 'u-target', 'unit');
    const windup = [
        actor.target,
        actor.combat.attackWindupUntil,
        actor.combat.attackWindupStartedAt,
        actor.combat.attackWindupTargetId,
        actor.combat.attackWindupTargetKind,
    ];
    actor.advanceAttackTimers(10);
    actor.hitReceived({ tick: 10 });
    const afterTickImpact = actor.combat.recentImpactUntil;
    actor.hitReceived({ tick: 11 });
    const beforeTickImpact = actor.combat.recentImpactUntil;
    actor.combat.finishWindupImmediately(11);
    const instant = actor.combat.attackWindupUntil;
    actor.combat.cancelWindup();
    actor.clearCombatTarget();
    actor.combat.commitAttackTiming(11, { carry: 17, ticks: 9 }, 3, 2, true);
    actor.attackPerformed();
    const timing = [
        actor.combat.attackCooldownPhase,
        actor.combat.cooldownUntil,
        actor.combat.moveRecoveryUntil,
        actor.combat.basicAttackTick,
    ];
    actor.advanceAttackTimers(12);
    const flashes = [actor.hitFlash, actor.attackFlash];
    actor.combat.commitAttackTiming(13, { carry: 3, ticks: 1 }, 4, 0, false);
    const basicUnaffected = actor.combat.basicAttackTick;
    actor.combat.scheduleActionsAt(14);
    const ready = [actor.combat.cooldownUntil, actor.combat.moveRecoveryUntil];
    actor.combat.clearAttackArc();
    actor.combat.recordContactHit(14);
    actor.combat.recordLobLaunch(15);
    actor.combat.recordThornLaunch(23, 16);
    actor.combat.beginBurst('target', 'unit', 30, 40, 50);
    actor.combat.updateBurstAim(31, 41, 51);
    const burst = { ...actor.combat.burstAttack };
    const snapshot = actor.toState();
    const save = actor.toState('save');
    const view = actor.toState('view');
    const restored = Unit.fromState(structuredClone(snapshot));
    const checksum = (owner) => {
        const words = [];
        owner.writeChecksum({ m: (value) => words.push(value), ms: (value) => words.push(value) });
        return words;
    };
    const serialized = {
        restoredSnapshot: restored.toState(),
        snapshot,
        checksum: checksum(actor),
        restoredChecksum: checksum(restored),
        save,
        view,
        distinct: actor !== restored && actor.combat !== restored.combat,
    };
    restored.combat.clearBurst();
    const postClear = [
        Object.hasOwn(restored.combat, 'burstAttack'),
        Object.hasOwn(actor.combat, 'burstAttack'),
    ];
    return {
        lethalBeforePolicy,
        defeated,
        healed,
        wounded,
        landed,
        grown,
        subdued,
        retired,
        rootResult,
        windup,
        afterTickImpact,
        beforeTickImpact,
        instant,
        timing,
        flashes,
        basicUnaffected,
        ready,
        burst,
        serialized,
        postClear,
    };
};
