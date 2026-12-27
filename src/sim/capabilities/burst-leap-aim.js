import { fixedMath } from '../../core/simulation-math.js';
// Where a self-destructing leaper comes down (Definition `leapAttack.aimBurst`).
// Contract:
// - 후보는 도약 거리 안의 보이는 적 지상 병사다. 그 병사 앞(몸이 닿는 거리)으로 뛰었을 때의 실제 착지 지점
//   (공기 저항 포함)에서 자폭 반경에 드는 보이는 적 병사와 적 건물을 자폭 판정과 같은 거리식으로 센다.
// - 같은 편의 다른 자폭이 이미 덮은 적(도약 중인 착지 지점)은 덮은 수 n만큼 1/(1+n)로
//   친다. 값이 같으면 가까운 후보, 그다음 id가 작은 후보다. 결과는 공간 격자의 순회 순서와 무관하다.
// - 착지 지점까지 직선이 벽·건물·맵 가장자리에 막히는 후보는 뺀다. 남는 후보가 없으면 뛰지 않고 걷는다.
import { EntityKey } from '../entities.js';
import { FP } from '../../core/config.js';
import { LaunchImpactRules } from '../../definitions/launch-impact-rules.js';
import { UnitDefinition } from '../../definitions/units.js';
import { CampaignPractice } from '../campaign-practice.js';
import { LaunchImpact } from '../launch-impact.js';
import { IndexList } from '../index-list.js';

const CANDIDATES = new IndexList();
const CAUGHT = new IndexList();
const CAUGHT_BUILDINGS = new IndexList();
const ALLIES = new IndexList();
// An uncovered enemy's worth: an integer that 1/(1+n) still divides for the first few covering bursts.
const WORTH = 840;

// Scratch for one decision, kept between calls so a decision allocates nothing once grown.
// Allied bursts on their way as x, y, radius.
// Worth + 1 by unit index; 0 is not looked at yet in this decision (`weighed` lists the others).
const weighed = new IndexList();
const PICK = { target: null, fx: 0, fy: 0 };

export class BurstLeapAim {
    // Reusable scratch, never serialized: one synchronous resolver operates at a time.
    static #pendingBursts = new Float64Array(3 * 64);
    static #pendingCount = 0;
    static #unitWorth = new Int32Array(64);
    // The enemy to leap toward and the landing point, or null. The returned record is reused by the next call.
    static pick(sim, unit, spec, vision) {
        const burst = UnitDefinition.get(unit.type).selfDestruct,
            // The share of the aimed distance a body really covers in the air (drag).
            share =
                LaunchImpactRules.travelPerSpeed(spec.lift, sim.tps, true) /
                ((2 * spec.lift) / LaunchImpactRules.gravity),
            attackRange = sim.basicAttackRange(unit),
            bodyRadius = sim.unitRadius(unit),
            // An upper bound of attack reach plus leap distance; each candidate is then tested exactly.
            searchRadius = spec.range + attackRange + bodyRadius + sim.maxUnitRadius;
        this.readPendingBursts(sim, unit, searchRadius + spec.range + 2 * burst.radius);
        if (BurstLeapAim.#unitWorth.length < sim.units.length)
            BurstLeapAim.#unitWorth = new Int32Array(
                Math.max(sim.units.length, 2 * BurstLeapAim.#unitWorth.length),
            );
        weighed.reserve(sim.units.length);
        weighed.count = 0;
        sim.navigation.sync();
        let bestValue = 0,
            bestD2 = Infinity,
            bestKey = Infinity;
        PICK.target = null;
        const count = sim.nearbyUnits(unit.x, unit.y, searchRadius, 1 - unit.side, CANDIDATES);
        for (let k = 0; k < count; k++) {
            const target = sim.units[CANDIDATES.items[k]];
            if (!this.seen(sim, unit, target, vision)) continue;
            const dx = target.x - unit.x,
                dy = target.y - unit.y,
                d2 = dx * dx + dy * dy,
                distance = fixedMath.sqrt(d2);
            if (
                distance === 0 ||
                distance > sim.interactionDistance(unit, target, 'attack', attackRange) + spec.range
            )
                continue;
            const contact = sim.interactionDistance(unit, target, 'combat-contact'),
                travel = Math.max(0, distance - contact) * share,
                x = unit.x + (dx / distance) * travel,
                y = unit.y + (dy / distance) * travel,
                value = this.value(sim, unit, burst, x, y, vision);
            if (value === 0 || value < bestValue) continue;
            const key = EntityKey.number(target.id);
            if (value === bestValue && (d2 > bestD2 || (d2 === bestD2 && key > bestKey))) continue;
            const field = sim.navigation.field;
            if (!field.segmentClear(unit.x, unit.y, x, y, bodyRadius, null, true, 0)) continue;
            bestValue = value;
            bestD2 = d2;
            bestKey = key;
            PICK.target = target;
            PICK.fx = Math.round(x * FP);
            PICK.fy = Math.round(y * FP);
        }
        for (let k = 0; k < weighed.count; k++) BurstLeapAim.#unitWorth[weighed.items[k]] = 0;
        return PICK.target ? PICK : null;
    }

    static seen(sim, unit, target, vision) {
        return (
            !!target?.alive &&
            sim.canAttackEntity(unit.type, target) &&
            sim.canTargetUnit(unit.side, target) &&
            sim.canSeeCombatTarget(unit.side, target, vision)
        );
    }

    // Allied bursts on their way: an aimed leap, at its landing point.
    static readPendingBursts(sim, unit, radius) {
        BurstLeapAim.#pendingCount = 0;
        const count = sim.nearbyUnits(unit.x, unit.y, radius, unit.side, ALLIES);
        for (let k = 0; k < count; k++) {
            const ally = sim.units[ALLIES.items[k]];
            if (ally === unit || !ally?.alive || ally.leapAttack?.aimFx === undefined) continue;
            const burst = UnitDefinition.get(ally.type).selfDestruct;
            if (!burst) continue;
            if (3 * BurstLeapAim.#pendingCount >= BurstLeapAim.#pendingBursts.length) {
                const grown = new Float64Array(2 * BurstLeapAim.#pendingBursts.length);
                grown.set(BurstLeapAim.#pendingBursts);
                BurstLeapAim.#pendingBursts = grown;
            }
            BurstLeapAim.#pendingBursts[3 * BurstLeapAim.#pendingCount] =
                ally.leapAttack.aimFx / FP;
            BurstLeapAim.#pendingBursts[3 * BurstLeapAim.#pendingCount + 1] =
                ally.leapAttack.aimFy / FP;
            BurstLeapAim.#pendingBursts[3 * BurstLeapAim.#pendingCount + 2] = burst.radius;
            BurstLeapAim.#pendingCount++;
        }
    }

    static worth(sim, entity, isBuilding) {
        const body = LaunchImpact.bodyRadius(sim, entity, isBuilding);
        let covered = 0;
        for (let i = 0; i < BurstLeapAim.#pendingCount; i++) {
            const dx = entity.x - BurstLeapAim.#pendingBursts[3 * i],
                dy = entity.y - BurstLeapAim.#pendingBursts[3 * i + 1],
                reach = BurstLeapAim.#pendingBursts[3 * i + 2] + body;
            if (dx * dx + dy * dy <= reach * reach) covered++;
        }
        return Math.floor(WORTH / (1 + covered));
    }

    // What a burst on the ground at (x, y) would catch.
    static value(sim, unit, burst, x, y, vision) {
        const heightFP = Math.round(sim.world.terrain.surfaces.heightAt(x, y) * FP),
            enemy = 1 - unit.side;
        let value = 0;
        const found = sim.nearbyUnits(x, y, burst.radius + sim.maxUnitRadius, enemy, CAUGHT);
        for (let k = 0; k < found; k++) {
            const index = CAUGHT.items[k],
                target = sim.units[index];
            if (
                !this.seen(sim, unit, target, vision) ||
                LaunchImpact.surfaceDistance(sim, target, x, y, heightFP) > burst.radius
            )
                continue;
            if (BurstLeapAim.#unitWorth[index] === 0) {
                BurstLeapAim.#unitWorth[index] = this.worth(sim, target, false) + 1;
                weighed.items[weighed.count++] = index;
            }
            value += BurstLeapAim.#unitWorth[index] - 1;
        }
        const buildings = sim.nearbyBuildingIndices(
            x,
            y,
            burst.radius + sim.maxBuildingRadius,
            CAUGHT_BUILDINGS,
        );
        for (let k = 0; k < buildings; k++) {
            const building = sim.buildings[CAUGHT_BUILDINGS.items[k]];
            if (
                !sim.isHostileCombatBuilding(unit.side, building) ||
                !sim.canAttackEntity(unit.type, building, true) ||
                CampaignPractice.shields(sim, building) ||
                !sim.isVisible(unit.side, building.x, building.y, vision) ||
                LaunchImpact.surfaceDistance(sim, building, x, y, heightFP, true) > burst.radius
            )
                continue;
            value += this.worth(sim, building, true);
        }
        return value;
    }
}
