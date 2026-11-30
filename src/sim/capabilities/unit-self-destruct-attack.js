// Contract (moved from the index.html Development Contract):
// - 팝콘은 팥의 도약 이동을 사용하되 정점 높이는 약 절반이고 도약 거리는 더 길다. 착지하면 자폭 한 번을
//   처리하고, 이미 가까운 적에게는 기존 준비 동작으로 자폭한다.
// - 정의에 `onDeath`가 있으면 준비 동작 전이나 도약 중에 쓰러져도 한 번 터진다. 피해만 `damageScale`배이고
//   반경과 넉백은 같다. 준비 동작 중에 쓰러지면 온전한 피해다. 연쇄 폭발은 대기열에서 차례로 처리한다.
// - 자폭은 터지는 몸(자기 질량, KnockbackRules.impactSpeed)의 폭발(gain.burst) 넉백이다. 거리 감쇠는 정의의
//   `knockbackFalloff`가 정한다. 팝콘은 false라 반경 안의 땅에 있는 적이 모두 중심에서 바깥쪽으로 같은 세기로 날아간다.
import { UnitMotion } from '../navigation.js';
import { KnockbackRules } from '../../definitions/knockback-rules.js';
import { LaunchImpact } from '../launch-impact.js';
import { Knockback } from '../knockback.js';
import { UnitDefinition } from '../../definitions/units.js';
import { IndexList } from '../index-list.js';
import { CampaignUpgrades } from '../campaign-upgrades.js';

// drain never runs inside itself (_drainingSelfDestruct), so one list serves every burst.
const BURST_BUILDING_QUERY = new IndexList();

// Each commitment is queued before applying damage. Chain reactions are drained
// synchronously in simulation order, without recursive damage calls.
export class UnitSelfDestructAttack {
    static start(sim, unit, spec) {
        unit.selfDestruct = {
            phase: 'windup',
            startTick: sim.tick,
            endTick: sim.tick + sim.time.ceilTicks(spec.windupMs),
        };
        unit.combat.cancelWindup();
        unit.constructionWork = null;
    }

    static update(sim, unit, spec) {
        if (unit.selfDestruct?.phase !== 'windup') return false;
        unit.constructionWork = null;
        if (sim.tick >= unit.selfDestruct.endTick) this.detonate(sim, unit, spec);
        return true;
    }

    static detonate(sim, unit, spec) {
        if (!unit.selfDestruct) this.start(sim, unit, spec);
        this.commit(sim, unit, spec);
        sim.emitUnitDeath(unit, null, null);
        this.drain(sim);
    }

    // Dying with the fuse lit bursts at full damage. Dying before that (walking, or in a leap) bursts only with
    // `onDeath`, its damage times `damageScale`. A burst already committed (detonate) is never queued again.
    static onDeath(sim, unit) {
        const spec = UnitDefinition.get(unit.type)?.selfDestruct;
        if (!spec) return;
        let damageScale = 1;
        if (unit.selfDestruct?.phase !== 'windup') {
            if (unit.selfDestruct || !spec.onDeath) return;
            this.start(sim, unit, spec);
            damageScale = spec.onDeath.damageScale;
        }
        this.commit(sim, unit, spec, damageScale);
        this.drain(sim);
    }

    static commit(sim, unit, spec, damageScale = 1) {
        if (unit.selfDestruct?.phase !== 'windup') return;
        unit.selfDestruct.phase = 'committed';
        (sim._selfDestructQueue ||= []).push({
            x: unit.x,
            y: unit.y,
            side: unit.side,
            sourceId: unit.id,
            sourceType: unit.type,
            mass: sim.mass(unit),
            heightFP: UnitMotion.bottomFP(sim, unit),
            spec,
            damageScale,
        });
    }

    static drain(sim) {
        if (sim._drainingSelfDestruct) return;
        sim._drainingSelfDestruct = true;
        try {
            const queue = sim._selfDestructQueue || [];
            for (let i = 0; i < queue.length; i++) {
                const burst = queue[i],
                    { x, y, side, sourceId, sourceType, mass, heightFP, spec, damageScale } = burst,
                    // Campaign upgrade `bigPop { damageScale }` (팝콘 · 왕 팝콘): the burst's damage times
                    // `damageScale` (floored), same radius and shove; the event carries `big` (presentation only).
                    big = CampaignUpgrades.effect(sim, side, sourceType, 'bigPop'),
                    damage = Math.floor(spec.damage * damageScale * (big?.damageScale ?? 1));
                sim.events.push({
                    type: 'unitSelfDestruct',
                    side,
                    sourceId,
                    sourceType,
                    x,
                    y,
                    zFP: heightFP,
                    radius: spec.radius,
                    ...(big ? { big: true } : null),
                });
                Knockback.area(sim, {
                    side,
                    sourceId,
                    x,
                    y,
                    radius: spec.radius,
                    impactHeightFP: heightFP,
                    mass,
                    speed: KnockbackRules.impactSpeed,
                    gain: KnockbackRules.gain.burst,
                    falloff: spec.knockbackFalloff,
                });
                sim.applyAreaDamage({
                    sourceSide: side,
                    sourceType,
                    sourceEntityId: sourceId,
                    x,
                    y,
                    radius: spec.radius,
                    damage,
                    damageClass: 'normal',
                    impactHeightFP: heightFP,
                    suppressImpactFx: true,
                });
                const buildingCount = sim.nearbyBuildingIndices(
                    x,
                    y,
                    spec.radius + sim.maxBuildingRadius,
                    BURST_BUILDING_QUERY,
                );
                for (let k = 0; k < buildingCount; k++) {
                    const index = BURST_BUILDING_QUERY.items[k];
                    const building = sim.buildings[index];
                    if (!sim.isHostileCombatBuilding(side, building)) continue;
                    if (
                        LaunchImpact.distanceToBody(sim, building, x, y, heightFP, true)
                            .surfaceDistance > spec.radius
                    )
                        continue;
                    sim.applyDamage(side, sourceType, building, true, damage, sourceId, {
                        damageClass: 'normal',
                        sourceDamageResolved: true,
                        suppressImpactFx: true,
                    });
                }
            }
            queue.length = 0;
        } finally {
            sim._drainingSelfDestruct = false;
        }
    }
}
