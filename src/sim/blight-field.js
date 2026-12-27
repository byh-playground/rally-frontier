import { fixedMath } from '../core/simulation-math.js';
// The blight root and its field (감염 밭): a root is an enemy building (BuildingDefinition 'blight-root') and the
// ground around it is blighted. A blighted stage declares the roots that stand from the start (campaign.js
// `blightRoots: [{ x, y }]`); a soldier with the `rooting` capability (the black fog) plants more as it walks.
// Numbers: definitions/blight-field.js.
// - `sim.blightField { patches, damageClock, pulses }` is the only state and exists only once a root has stood in the match:
//       patches[i] = { id,           the root building's id
//                      x, y, radius,
//                      broken,       the root is destroyed and the field is drying up
//                      clock,        the tickTime `every` accumulator of its growth, or of its drying once broken
//                      by?,          the id of the soldier that planted it
//                      minor? }      a building's own small field (`spread`): its widest radius
//   A field is the disc of `radius` around its root: nothing is kept per cell, and no tick allocates.
// - A living root's field starts `startRadius` wide and widens every `growEveryMs` on the mission's clock (not while
//   a stage's practice runs). A destroyed root (StrategySim.destroyBuilding) stops that: its field narrows from the
//   edge every `witherEveryMs` and is gone at 0. Breaking the root is the only way to remove a field.
// - Harm: every `damageEveryMs`, each living ground soldier or hero of the player's side standing on a field takes
//   `damage` through StrategySim.applyDamage (source side the blight's, source 'blight-field'). One `blightFieldPulse`
//   event (the middle of the hurt units, how many) comes before that tick's hits, so the presentation shows one
//   number for them.
// - Shelter (`onCreep`): the blight's own ground soldiers standing on a field (blighted, or the blight itself) walk
//   at `movePct` (StrategySim.timedModifierPct), take `damageTakenScale` of every hit (StrategySim.applyDamage) and,
//   on the same pulse, heal `regenPctPerSec` of their whole health a second. Health stays whole: the n-th pulse
//   (`pulses`) pays what the share has added up to by then and was not yet paid, so a small soldier heals one point
//   every few pulses at the same rate as a large one. `shelteredBy` is the one rule for who stands on creep: the
//   renderer asks it too for its mark under them.
// - Planting (`rooting { plantEveryMs, maxRoots }`): `unit.rootDue` is the tick its next root is due, on the first
//   tick it can stand there (open ground, clear of other roots, buildings and capture points) and while it has fewer
//   than `maxRoots` living roots of its own (a unit's `maxRoots` replaces the Definition's). It plants none while it
//   is retreating (FieldRetreat) or while a practice runs.
// - This is a mission area, not an attack: it uses no `sustain`.
import { BlightFieldDefinition as RULE } from '../definitions/blight-field.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { Blight } from './blight.js';
import { CampaignMission } from './campaign-mission.js';
import { UnitFlight } from './capabilities/unit-flight.js';
import { Building } from './entities.js';
import { IndexList } from './index-list.js';

const ROOT = 'blight-root';
const SOURCE = 'blight-field';
// The field's hit: no size matrix, no source entity to reveal or to miss uphill, no impact sparks and no screen
// shake (`ambient`).
const HIT = Object.freeze({
    damageClass: 'normal',
    sourceDamageResolved: true,
    suppressImpactFx: true,
    ambient: true,
});
const HURT = new IndexList();

export class BlightField {
    static SOURCE = SOURCE;
    static ROOT = ROOT;

    // The stage's declared roots, checked: only a blighted stage has them.
    static declared(sim) {
        const roots = sim.rules.campaign?.blightRoots;
        if (roots === undefined) return [];
        if (!Blight.declared(sim))
            throw new Error('뿌리는 감염(blight: true)을 선언한 판에만 둘 수 있습니다.');
        if (!Array.isArray(roots) || !roots.length)
            throw new Error('뿌리 선언은 비어 있지 않은 목록이어야 합니다.');
        for (const root of roots)
            if (
                !Number.isFinite(root?.x) ||
                !Number.isFinite(root?.y) ||
                root.x < 0 ||
                root.y < 0 ||
                root.x > sim.world.width ||
                root.y > sim.world.height
            )
                throw new Error('뿌리 선언에는 맵 안의 x, y가 필요합니다.');
        return roots;
    }

    // Match start (StrategySim constructor): every declared root and its field.
    static initialize(sim) {
        for (const { x, y } of this.declared(sim)) this.place(sim, x, y);
    }

    // A building that is no root spreads a small field of its own (a black cannon, BuildingDefinition `blightPatch
    // { radius }`): it widens as a root's does but only to `radius`, dries up when the building is destroyed, and is
    // no root (`minor`: it does not count as one standing).
    static spread(sim, building, { radius }) {
        sim.blightField ||= { patches: [], damageClock: 0, pulses: 0 };
        sim.blightField.patches.push({
            id: building.id,
            x: building.x,
            y: building.y,
            radius: RULE.startRadius,
            broken: false,
            clock: 0,
            minor: radius,
        });
    }

    // A root stands at (x, y) from now, planted by the soldier `by` (none for a declared one).
    static place(sim, x, y, by) {
        const d = BuildingDefinition.get(ROOT),
            root = sim.addBuilding(
                new Building({
                    id: ROOT + '-' + ++sim.seq,
                    type: ROOT,
                    side: Blight.ENEMY_SIDE,
                    x,
                    y,
                    hp: d.hp,
                    maxHp: d.hp,
                }),
            );
        sim.releaseUnitsInside(root);
        sim.blightField ||= { patches: [], damageClock: 0, pulses: 0 };
        sim.blightField.patches.push({
            id: root.id,
            x,
            y,
            radius: RULE.startRadius,
            broken: false,
            clock: 0,
            ...(by !== undefined && { by }),
        });
        return root;
    }

    // The root `building` was destroyed: its field starts drying up.
    static rootDestroyed(sim, building) {
        for (const patch of sim.blightField.patches) {
            if (patch.id !== building.id) continue;
            patch.broken = true;
            patch.clock = 0;
            return;
        }
    }

    // How many roots stand now.
    static livingRoots(sim) {
        let count = 0;
        const patches = sim.blightField?.patches;
        if (patches)
            for (let i = 0; i < patches.length; i++)
                if (!patches[i].broken && patches[i].minor === undefined) count++;
        return count;
    }

    // Is the ground at (x, y) on a field?
    static at(sim, x, y) {
        return this.covers(sim.blightField?.patches, x, y);
    }
    static covers(patches, x, y) {
        if (!patches) return false;
        for (let i = 0; i < patches.length; i++) {
            const patch = patches[i],
                dx = x - patch.x,
                dy = y - patch.y;
            if (dx * dx + dy * dy <= patch.radius * patch.radius) return true;
        }
        return false;
    }

    // Does the field shelter this unit where it stands? The blight's living ground soldiers and heroes.
    static shelters(sim, unit) {
        return this.shelteredBy(sim.blightField?.patches, unit);
    }
    // The same asked of a list of fields, the sim's own or a snapshot's.
    static shelteredBy(patches, unit) {
        return (
            !!patches &&
            unit.alive !== false &&
            unit.side === Blight.ENEMY_SIDE &&
            (Blight.is(unit) || !!UnitDefinition.get(unit.type).unblightable) &&
            !UnitFlight.airborne(unit) &&
            this.covers(patches, unit.x, unit.y)
        );
    }
    static movePct(sim, unit) {
        return this.shelters(sim, unit) ? RULE.onCreep.movePct : 100;
    }
    static takenScale(sim, unit) {
        return this.shelters(sim, unit) ? RULE.onCreep.damageTakenScale : 1;
    }
    // The whole health points the n-th pulse gives a hurt soldier of `maxHp` on creep (`regenPctPerSec` over time).
    static regen(maxHp, pulse) {
        const per = maxHp * RULE.onCreep.regenPctPerSec * RULE.damageEveryMs;
        return Math.floor((per * pulse) / 100000) - Math.floor((per * (pulse - 1)) / 100000);
    }

    // One tick (StrategySim.stepSimulation, after the capture points): planting, then each field grows or dries,
    // then harm and healing.
    static update(sim) {
        if (sim.rooting) this.plant(sim);
        const state = sim.blightField;
        if (!state) return;
        // The fields widen on the mission's clock: not while a practice holds it (CampaignMission.startTick).
        const growing = CampaignMission.startTick(sim) !== null,
            patches = state.patches;
        let kept = 0;
        for (let i = 0; i < patches.length; i++) {
            const patch = patches[i];
            if (patch.broken)
                patch.clock = sim.time.every(
                    patch.clock,
                    RULE.witherEveryMs,
                    BlightField.wither,
                    patch,
                );
            else if (growing)
                patch.clock = sim.time.every(
                    patch.clock,
                    RULE.growEveryMs,
                    BlightField.grow,
                    patch,
                );
            if (patch.radius > 0) patches[kept++] = patch;
        }
        patches.length = kept;
        state.damageClock = sim.time.every(
            state.damageClock,
            RULE.damageEveryMs,
            BlightField.pulse,
            sim,
        );
    }
    static grow(patch) {
        patch.radius = Math.min(patch.minor ?? RULE.maxRadius, patch.radius + RULE.growStep);
    }
    static wither(patch) {
        patch.radius = Math.max(0, patch.radius - RULE.witherStep);
    }

    static plant(sim) {
        if (CampaignMission.startTick(sim) === null) return;
        const units = sim.units;
        for (let i = 0; i < units.length; i++) {
            const unit = units[i];
            if (!unit.alive) continue;
            const spec = UnitDefinition.get(unit.type).rooting;
            if (!spec) continue;
            unit.rootDue ??= sim.tick + sim.time.ceilTicks(spec.plantEveryMs);
            if (sim.tick < unit.rootDue || unit.retreating) continue;
            if (!this.canPlant(sim, unit, unit.maxRoots ?? spec.maxRoots)) continue;
            const { x, y } = unit;
            this.place(sim, x, y, unit.id);
            unit.rootDue = sim.tick + sim.time.ceilTicks(spec.plantEveryMs);
            sim.events.push({ type: 'blightRootPlanted', side: unit.side, x, y });
        }
    }

    // May this soldier plant a root where it stands now?
    static canPlant(sim, unit, maxRoots) {
        const { rootSpacing, captureSpacing, buildingGap } = RULE.plant,
            { size } = BuildingDefinition.get(ROOT),
            patches = sim.blightField?.patches;
        let own = 0;
        if (patches)
            for (let i = 0; i < patches.length; i++) {
                const patch = patches[i];
                if (patch.broken) continue;
                if (patch.by === unit.id) own++;
                if (fixedMath.hypot(unit.x - patch.x, unit.y - patch.y) < rootSpacing) return false;
            }
        if (own >= maxRoots) return false;
        for (let i = 0; i < sim.capturePoints.length; i++) {
            const point = sim.capturePoints[i];
            if (point.fixed) continue;
            if (fixedMath.hypot(unit.x - point.x, unit.y - point.y) < captureSpacing) return false;
        }
        for (let i = 0; i < sim.buildings.length; i++) {
            const building = sim.buildings[i];
            if (building.alive === false) continue;
            const clear = BuildingDefinition.get(building.type).size + size + buildingGap;
            if (fixedMath.hypot(unit.x - building.x, unit.y - building.y) < clear) return false;
        }
        sim.navigation.sync();
        return sim.navigation.field.pointClear(unit.x, unit.y, size);
    }

    // Does the field hurt this unit where it stands? The player's living ground soldiers and heroes.
    static harms(sim, unit) {
        return (
            unit.alive &&
            unit.side !== Blight.ENEMY_SIDE &&
            !UnitFlight.airborne(unit) &&
            this.at(sim, unit.x, unit.y)
        );
    }

    // One pulse: everything the field hurts takes `damage`, after one event that says where and how many, and the
    // hurt blight it shelters heals.
    static pulse(sim) {
        const pulse = ++sim.blightField.pulses;
        let x = 0,
            y = 0;
        HURT.reserve(sim.units.length);
        HURT.count = 0;
        for (let i = 0; i < sim.units.length; i++) {
            const unit = sim.units[i];
            if (BlightField.harms(sim, unit)) {
                HURT.items[HURT.count++] = i;
                x += unit.x;
                y += unit.y;
                continue;
            }
            if (unit.hp < unit.maxHp && BlightField.shelters(sim, unit))
                unit.hp = Math.min(unit.maxHp, unit.hp + BlightField.regen(unit.maxHp, pulse));
        }
        const count = HURT.count;
        if (!count) return;
        sim.events.push({
            type: 'blightFieldPulse',
            side: 1 - Blight.ENEMY_SIDE,
            sourceId: SOURCE,
            x: x / count,
            y: y / count,
            hits: count,
        });
        for (let k = 0; k < count; k++)
            sim.applyDamage(
                Blight.ENEMY_SIDE,
                SOURCE,
                sim.units[HURT.items[k]],
                false,
                RULE.damage,
                SOURCE,
                HIT,
            );
    }

    // What the renderer reads (StrategySim.snapshot): every field as it is now.
    static view(sim) {
        const state = sim.blightField;
        if (!state) return undefined;
        return {
            patches: state.patches.map(({ id, x, y, radius, broken }) => ({
                id,
                x,
                y,
                radius,
                broken,
            })),
        };
    }
}
