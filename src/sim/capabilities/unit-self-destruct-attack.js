// Contract (moved from the index.html Development Contract):
// - 팝콘은 팥의 도약 이동을 사용하되 정점 높이는 약 절반이고 도약 거리는 더 길다. 착지는 폭발이 아니다:
//   닿은 적이 없으면 걸어가 붙는다.
// - 적 병사나 적 건물의 몸에 실제로 닿은 틱에 대기 없이 온전한 피해로 터진다. 닿음은 접촉 근접의 타격
//   판정(ContactMelee.touching)이고, 몸이 떠 있으면(도약·투입·넉백) 두 몸의 높이 구간도 겹쳐야 한다. 나는
//   적은 대상이 아니다. 판정은 그 틱의 접촉 풀이 직후, 다른 타격보다 먼저다. 같은 틱에 닿은 몸은 어느
//   폭발이 번지기 전에 모두 온전한 폭발로 확정한다.
// - 정의에 `onDeath`가 있으면 닿기 전에 쓰러져도 한 번 터진다. 피해만 `damageScale`배이고 반경과 넉백은
//   같다. 연쇄 폭발은 대기열에서 차례로 처리한다.
// - 자폭은 터지는 몸(자기 질량, KnockbackRules.impactSpeed)의 폭발(gain.burst) 넉백이다. 거리 감쇠는 정의의
//   `knockbackFalloff`가 정한다. 팝콘은 false라 반경 안의 땅에 있는 적이 모두 중심에서 바깥쪽으로 같은 세기로 날아간다.
import { UnitMotion } from '../navigation.js';
import { KnockbackRules } from '../../definitions/knockback-rules.js';
import { LaunchImpact } from '../launch-impact.js';
import { Knockback } from '../knockback.js';
import { UnitDefinition } from '../../definitions/units.js';
import { IndexList } from '../index-list.js';
import { CampaignUpgrades } from '../campaign-upgrades.js';
import { CampaignPractice } from '../campaign-practice.js';
import { BlightBoss } from '../blight-boss.js';
import { SporeSac } from '../spore-sac.js';
import { FP } from '../../core/config.js';
import { ContactMelee } from './contact-melee.js';

// drain never runs inside itself (_drainingSelfDestruct), so one list serves every burst.
const BURST_BUILDING_QUERY = new IndexList();
const TOUCH_QUERY = new IndexList();
const TOUCH_BUILDING_QUERY = new IndexList();
// Unit indices that touched an enemy this tick.
const TOUCHING = new IndexList();

// Each burst is queued as its body dies, before applying damage. Chain reactions are drained
// synchronously in simulation order, without recursive damage calls.
export class UnitSelfDestructAttack {
    // Every self-destructing body that touches an enemy after this tick's contact solve dies and bursts whole.
    // All of them are found, then all die, before the first blast: none is cut to the death burst by another's.
    static resolveContacts(sim, vision) {
        TOUCHING.reserve(sim.units.length);
        TOUCHING.count = 0;
        for (let index = 0; index < sim.units.length; index++) {
            const unit = sim.units[index];
            // The same bodies that take no turn in a step never set themselves off.
            if (
                !unit.alive ||
                !UnitDefinition.get(unit.type)?.selfDestruct ||
                SporeSac.bound(unit) ||
                BlightBoss.subdued(unit) ||
                CampaignPractice.target(unit)
            )
                continue;
            if (this.touchesEnemy(sim, unit, vision[unit.side]))
                TOUCHING.items[TOUCHING.count++] = index;
        }
        if (!TOUCHING.count) return;
        sim._drainingSelfDestruct = true;
        for (let k = 0; k < TOUCHING.count; k++)
            sim.emitUnitDeath(sim.units[TOUCHING.items[k]], null, null, null, true, 1);
        sim._drainingSelfDestruct = false;
        this.drain(sim);
    }

    static touchesEnemy(sim, unit, vision) {
        const radius = sim.unitRadius(unit),
            found = sim.nearbyHostileUnits(
                unit.side,
                unit.x,
                unit.y,
                radius + sim.maxUnitRadius + 1,
                TOUCH_QUERY,
            );
        for (let k = 0; k < found; k++) {
            const target = sim.units[TOUCH_QUERY.items[k]];
            if (
                sim.canAttackEntity(unit.type, target) &&
                sim.canTargetUnit(unit.side, target) &&
                sim.canSeeCombatTarget(unit.side, target, vision) &&
                this.touches(sim, unit, target, false)
            )
                return true;
        }
        const buildings = sim.nearbyBuildingIndices(
            unit.x,
            unit.y,
            radius + sim.maxBuildingRadius + 1,
            TOUCH_BUILDING_QUERY,
        );
        for (let k = 0; k < buildings; k++) {
            const building = sim.buildings[TOUCH_BUILDING_QUERY.items[k]];
            if (
                sim.isHostileCombatBuilding(unit.side, building) &&
                sim.canAttackEntity(unit.type, building, true) &&
                this.touches(sim, unit, building, true)
            )
                return true;
        }
        return false;
    }

    // The contact-melee hit test; a body off the ground must also share some height with the other.
    static touches(sim, unit, target, isBuilding) {
        if (!ContactMelee.touching(sim, unit, target, isBuilding)) return false;
        if (UnitMotion.isGrounded(unit) && (isBuilding || UnitMotion.isGrounded(target)))
            return true;
        const radius = sim.unitRadius(unit),
            centreFP = UnitMotion.bottomFP(sim, unit) + Math.round(radius * FP),
            other = LaunchImpact.bodyRadius(sim, target, isBuilding);
        return LaunchImpact.verticalGap(sim, target, other, centreFP, isBuilding) <= radius;
    }

    // The one place a burst is queued, once per body (it runs as the body dies). `damageScale` is 1 for a body
    // that touched an enemy; any other death bursts only with `onDeath`, at its scale.
    static onDeath(sim, unit, damageScale) {
        const spec = UnitDefinition.get(unit.type)?.selfDestruct,
            scale = damageScale ?? spec?.onDeath?.damageScale;
        if (!spec || scale === undefined) return;
        unit.combat.cancelWindup();
        unit.releaseConstructionSite();
        (sim._selfDestructQueue ||= []).push({
            x: unit.x,
            y: unit.y,
            side: unit.side,
            sourceId: unit.id,
            sourceType: unit.type,
            mass: sim.mass(unit),
            heightFP: UnitMotion.bottomFP(sim, unit),
            spec,
            damageScale: scale,
        });
        this.drain(sim);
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
