import { fixedMath } from '../../core/simulation-math.js';
// Contract (moved from the index.html Development Contract):
// - 도토리 회전은 지속 피해형 공격이다(Definition `sustain`, SustainedAttack): 준비(sustain.windupMs) 뒤
//   sustain.durationMs 동안 sustain.tickMs마다 회전 타격, 회복(sustain.recoverMs) 뒤 sustain.cooldownMs 대기.
//   시간·단계는 Unit.sustain이 소유하고 이 능력은 범위 판정과 타격만 맡는다. 양손 회전·이펙트는 그 단계(phases)를
//   따른다. 도토리의 몸 크기와 회전 반경은 쌀 기준 크기에서 파생한다. 회전 타격마다 가까운 적 지상 병사를
//   최대 세 명 공격하며 마지막 피해 틱에만 밀쳐낸다. 중단된 공격은 추가 타격이나 넉백을 만들지 않는다.
//   접근 범위(InteractionGeometry)는 타격과 같은 회전 반경 + 대상의 실제 몸 반경을 사용한다.
//   회전(준비~회복) 중 자발 이동을 멈추되 외부 물리 충격은 정상 적용한다.
//   회복은 일반 근접 병종의 이동 회복과 같은 ms·같은 틱이다.
// - 수박은 병력에 맞힌 범위 평타를 공격당 한 번 센다. 네 번 뒤 다음 병력 공격으로 360도 휩쓸기를
//   시작하고 평타 기본 피해를 사용한다. 휩쓸기는 지속 피해가 아니라(대상마다 한 번) 자기 시간
//   (spinAttack.windupMs·activeMs·recoverMs)과 Unit.spinAttack 상태를 쓴다. 진행 횟수와 회전 상태는
//   저장·복원·리플레이에 포함한다.
import { FP } from '../../core/config.js';
import { RallyGamekit } from '../../core/gamekit.js';
import { KnockbackRules } from '../../definitions/knockback-rules.js';
import { UnitDefinition } from '../../definitions/units.js';
import { HeroGrowth } from '../hero-growth.js';
import { LaunchImpact } from '../launch-impact.js';
import { Knockback } from '../knockback.js';
import { UnitMotion } from '../navigation.js';
import { IndexList } from '../index-list.js';
import { SustainedAttack } from './sustained-attack.js';

// Query lists per call site: a pulse's hits can kill a bursting unit, whose blast queries its own lists.
const START_QUERY = new IndexList(),
    PULSE_QUERY = new IndexList(),
    SWEEP_QUERY = new IndexList();
const INACTIVE = Object.freeze({ active: false, winner: null });

// The unit owns the complete authoritative interval. The caller consumes its
// ordinary movement/target action while this returns true, without pinning the
// unit's position: external impulses and collision resolution remain active.
// A pulsing spin (the acorn) times itself with SustainedAttack (Unit.sustain); an arc sweep (the watermelon) keeps
// its own Unit.spinAttack.
export class UnitSpinAttack {
    // A pulsing spin takes its time from the Definition's sustain block; an arc sweep has its own.
    static validate(d) {
        const spec = d.spinAttack;
        const timing = spec?.arcSweep
            ? ['radius', 'windupMs', 'activeMs', 'recoverMs']
            : ['radius'];
        for (const key of timing) {
            if (!Number.isFinite(spec?.[key]) || spec[key] <= 0)
                throw new TypeError(`회전 공격 설정이 올바르지 않습니다: ${key}`);
        }
        if (!spec.arcSweep && !d.sustain)
            throw new TypeError('회전 타격에는 sustain(지속 피해형 공격의 시간)이 필요합니다.');
        if (
            !spec.arcSweep &&
            (!Number.isSafeInteger(spec.maxUnitHitsPerPulse) || spec.maxUnitHitsPerPulse < 1)
        )
            throw new TypeError('회전 타격의 병사 수 제한이 올바르지 않습니다.');
        if (!Number.isFinite(spec.tangentRatio) || spec.tangentRatio < 0)
            throw new TypeError('회전 공격의 접선 비율이 올바르지 않습니다.');
    }

    // The running spin's stages in ticks (startTick, activeStartTick, activeEndTick, endTick), or null; fills `out`.
    static phases(unit, d, tps, out) {
        if (d.spinAttack.arcSweep) return unit.spinAttack ?? null;
        const sustain = unit.sustain;
        if (!sustain?.active) return null;
        const stages = SustainedAttack.phases(sustain, d.sustain, tps, out);
        out.activeStartTick = stages.durationStartTick;
        out.activeEndTick = stages.durationEndTick;
        return out;
    }

    static heightFP(sim, unit) {
        return UnitMotion.bottomFP(sim, unit) + Math.round(sim.unitRadius(unit) * FP);
    }

    // The caller supplies the same per-side vision field as normal combat.
    // Presence of a hidden enemy alone never initiates an attack.
    static canStart(sim, unit, d, vision) {
        // The block as the hero's level has it (HeroGrowth.spec): the awakening may quicken the rhythm.
        const spec = HeroGrowth.spec(unit, 'spinAttack');
        if (!unit?.alive || !vision) return false;
        if (
            spec.arcSweep
                ? unit.spinAttack || unit.combat.cooldownActive(sim)
                : !SustainedAttack.ready(sim, unit.sustain)
        )
            return false;
        if (
            spec.rhythm &&
            (unit.spinAttackBasicHits < spec.rhythm.basicsPerSweep || !UnitMotion.isGrounded(unit))
        )
            return false;
        const z = this.heightFP(sim, unit);
        const unitCount = sim.nearbyUnits(
            unit.x,
            unit.y,
            spec.radius + sim.maxUnitRadius,
            1 - unit.side,
            START_QUERY,
        );
        for (let k = 0; k < unitCount; k++) {
            const target = sim.units[START_QUERY.items[k]];
            if (
                !target?.alive ||
                !UnitMotion.isGrounded(target) ||
                target.side === unit.side ||
                !sim.canAttackEntity(unit.type, target)
            )
                continue;
            if (!sim.canSeeCombatTarget(unit.side, target, vision)) continue;
            if (this.inReach(sim, unit, target, spec, z)) return true;
        }
        if (spec.arcSweep) return false;
        const buildingCount = sim.nearbyBuildingIndices(
            unit.x,
            unit.y,
            spec.radius + sim.maxBuildingRadius,
            START_QUERY,
        );
        for (let k = 0; k < buildingCount; k++) {
            const target = sim.buildings[START_QUERY.items[k]];
            if (
                !sim.isHostileCombatBuilding(unit.side, target) ||
                !sim.canAttackEntity(unit.type, target, true)
            )
                continue;
            if (!sim.canSeeCombatTarget(unit.side, target, vision)) continue;
            if (
                LaunchImpact.distanceToBody(sim, target, unit.x, unit.y, z, true).surfaceDistance <=
                spec.radius
            )
                return true;
        }
        return false;
    }

    static inReach(sim, unit, target, spec, heightFP) {
        return (
            LaunchImpact.distanceToBody(sim, target, unit.x, unit.y, heightFP).surfaceDistance <=
                spec.radius &&
            (!spec.arcSweep ||
                sim.world.terrain.field.polygonSegmentClear(unit.x, unit.y, target.x, target.y, 0))
        );
    }

    static hitUnit(sim, unit, target, spec, damage, knockback = true) {
        const rx = target.x - unit.x,
            ry = target.y - unit.y,
            dx = rx - ry * spec.tangentRatio,
            dy = ry + rx * spec.tangentRatio;
        const capture = {};
        sim.applyDamage(unit.side, unit.type, target, false, damage, unit.id, { capture });
        // A dodged swing throws nothing; a lethal finisher still throws the body.
        if (!(capture.dealt > 0)) return false;
        if (knockback)
            Knockback.hit(sim, target, {
                dx,
                dy,
                mass: sim.mass(unit),
                speed: KnockbackRules.swingSpeed,
                gain: KnockbackRules.gain.basic,
                sourceId: unit.id,
                originX: unit.x,
                originY: unit.y,
            });
        return true;
    }

    static ended(sim, unit) {
        sim.events.push({
            type: 'spinEnd',
            side: unit.side,
            sourceId: unit.id,
            x: unit.x,
            y: unit.y,
        });
    }
}

// Live capability transitions; the matching static rules still accept plain snapshot DTOs.
export const WithSpinAttack = (Base) =>
    class SpinningUnit extends Base {
        startSpin(sim, d, vision) {
            UnitSpinAttack.validate(d);
            if (!UnitSpinAttack.canStart(sim, this, d, vision)) return false;
            const spec = d.spinAttack;
            if (spec.arcSweep) {
                const activeStartTick = sim.tick + Math.max(1, sim.time.ceilTicks(spec.windupMs));
                const activeEndTick =
                    activeStartTick + Math.max(1, sim.time.ceilTicks(spec.activeMs));
                this.spinAttack = {
                    startTick: sim.tick,
                    activeStartTick,
                    activeEndTick,
                    endTick: activeEndTick + Math.max(1, sim.time.ceilTicks(spec.recoverMs)),
                    hitIds: {},
                    lastUpdatedTick: sim.tick - 1,
                };
            } else this.sustain.start(sim, d.sustain, sim.auraAttackSpeedPct(this));
            sim.events.push({
                type: 'spinStart',
                side: this.side,
                sourceId: this.id,
                x: this.x,
                y: this.y,
            });
            return true;
        }

        // Runs a started spin for this tick: true (`active`) while it holds the unit's combat action.
        advanceSpin(sim, d) {
            // A hero sweeps with its level's attack (HeroGrowth.atk).
            const spec = d.spinAttack,
                damage = HeroGrowth.atk(this, d);
            if (!(spec.arcSweep ? this?.spinAttack : this?.sustain.active)) return INACTIVE;
            UnitSpinAttack.validate(d);
            if (!Number.isFinite(damage) || damage <= 0)
                throw new TypeError('회전 공격 피해가 올바르지 않습니다.');
            if (spec.arcSweep) return this.advanceSpinSweep(sim, spec, damage);
            if (!this.alive) {
                this.cancelSpin(sim);
                return INACTIVE;
            }
            // Knocked off its feet: the spin ends here and its cooldown counts in full from this tick.
            if (!UnitMotion.isGrounded(this)) {
                this.cancelSpin(sim);
                return INACTIVE;
            }
            if (!this.sustain.advance(sim)) {
                UnitSpinAttack.ended(sim, this);
                return INACTIVE;
            }
            if (!this.sustain.takeTick(sim, d.sustain)) return { active: true, winner: null };
            // takeTick advances nextTick using the shared cadence. No future damage tick means finisher.
            const finisher = !SustainedAttack.ticking(sim, this.sustain, d.sustain);
            return { active: true, winner: this.pulseSpin(sim, spec, damage, finisher) };
        }

        advanceSpinSweep(sim, spec, damage) {
            const spin = this.spinAttack;
            if (!this.alive || sim.tick >= spin.endTick) {
                this.cancelSpin(sim);
                return INACTIVE;
            }
            if (spin.lastUpdatedTick === sim.tick) return { active: true, winner: null };
            spin.lastUpdatedTick = sim.tick;
            if (
                sim.tick >= spin.activeStartTick &&
                sim.tick <= spin.activeEndTick &&
                UnitMotion.isGrounded(this)
            )
                this.advanceArcSpin(sim, spec, damage);
            return { active: true, winner: null };
        }

        // One spin hit: the nearest enemy ground soldiers (up to the cap) and every hostile building in reach.
        pulseSpin(sim, spec, damage, finisher) {
            const z = UnitSpinAttack.heightFP(sim, this);
            let hits = 0;
            sim.nearbyUnits(
                this.x,
                this.y,
                spec.radius + sim.maxUnitRadius,
                1 - this.side,
                PULSE_QUERY,
            );
            // Nearest target first; stable IDs resolve equal distances.
            PULSE_QUERY.sort((a, b) => {
                const da = (sim.units[a].x - this.x) ** 2 + (sim.units[a].y - this.y) ** 2;
                const db = (sim.units[b].x - this.x) ** 2 + (sim.units[b].y - this.y) ** 2;
                const left = String(sim.units[a].id),
                    right = String(sim.units[b].id);
                return da - db || (left < right ? -1 : left > right ? 1 : 0);
            });
            for (let k = 0; k < PULSE_QUERY.count; k++) {
                const target = sim.units[PULSE_QUERY.items[k]];
                if (
                    !target?.alive ||
                    !UnitMotion.isGrounded(target) ||
                    target.side === this.side ||
                    !sim.canAttackEntity(this.type, target)
                )
                    continue;
                if (!UnitSpinAttack.inReach(sim, this, target, spec, z)) continue;
                if (!UnitSpinAttack.hitUnit(sim, this, target, spec, damage, finisher)) continue;
                hits++;
                if (hits >= spec.maxUnitHitsPerPulse) break;
            }
            let winner = null;
            sim.nearbyBuildingIndices(
                this.x,
                this.y,
                spec.radius + sim.maxBuildingRadius,
                PULSE_QUERY,
            );
            PULSE_QUERY.sort((a, b) => {
                const left = String(sim.buildings[a].id),
                    right = String(sim.buildings[b].id);
                return left < right ? -1 : left > right ? 1 : 0;
            });
            for (let k = 0; k < PULSE_QUERY.count; k++) {
                const target = sim.buildings[PULSE_QUERY.items[k]];
                if (
                    !sim.isHostileCombatBuilding(this.side, target) ||
                    !sim.canAttackEntity(this.type, target, true)
                )
                    continue;
                if (
                    LaunchImpact.distanceToBody(sim, target, this.x, this.y, z, true)
                        .surfaceDistance > spec.radius
                )
                    continue;
                const capture = {};
                winner =
                    sim.applyDamage(this.side, this.type, target, true, damage, this.id, {
                        capture,
                    }) || winner;
                if (capture.dealt > 0) hits++;
            }
            sim.events.push({
                type: 'spinPulse',
                side: this.side,
                sourceId: this.id,
                x: this.x,
                y: this.y,
                hits,
                finisher,
            });
            return winner;
        }

        // A basic hit that landed on a soldier (BasicSplash.hit) counts toward the next sweep.
        countSpinBasic(rhythm) {
            this.spinAttackBasicHits = Math.min(
                this.spinAttackBasicHits + 1,
                rhythm.basicsPerSweep,
            );
        }

        advanceArcSpin(sim, spec, damage) {
            const rhythm = HeroGrowth.spec(this, 'spinAttack').rhythm;
            if (rhythm && this.spinAttackBasicHits >= rhythm.basicsPerSweep) {
                this.spinAttackBasicHits = 0;
                sim.commitAttackTiming(this, UnitDefinition.get(this.type));
            }
            const spin = this.spinAttack;
            const elapsed = sim.tick - spin.activeStartTick;
            const duration = spin.activeEndTick - spin.activeStartTick;
            const from = (Math.PI * Math.max(0, elapsed - 1)) / duration;
            const to = (Math.PI * elapsed) / duration;
            const midpoint = (from + to) / 2;
            const halfArc = (to - from) / 2;
            const heightFP = UnitSpinAttack.heightFP(sim, this);
            const found = sim.nearbyUnits(
                this.x,
                this.y,
                spec.radius + sim.maxUnitRadius,
                1 - this.side,
                SWEEP_QUERY,
            );
            for (let k = 0; k < found; k++) {
                const index = SWEEP_QUERY.items[k];
                const target = sim.units[index];
                if (
                    !target?.alive ||
                    target.side !== 1 - this.side ||
                    Object.hasOwn(spin.hitIds, target.id) ||
                    !UnitMotion.isGrounded(target) ||
                    !sim.canAttackEntity(this.type, target) ||
                    !UnitSpinAttack.inReach(sim, this, target, spec, heightFP)
                )
                    continue;
                const dx = target.x - this.x,
                    dy = target.y - this.y,
                    distance = fixedMath.hypot(dx, dy),
                    radius = sim.unitRadius(target),
                    angle = fixedMath.atan2(dy, dx) - midpoint;
                const padding = distance <= radius ? Math.PI : fixedMath.asin(radius / distance);
                // Doubling folds both opposing arm angles onto the same interval.
                const offset = Math.abs(RallyGamekit.angleDelta(2 * angle, 0)) / 2;
                if (offset > halfArc + padding) continue;
                spin.hitIds[target.id] = true;
                UnitSpinAttack.hitUnit(sim, this, target, spec, damage);
            }
        }

        // Stops a running spin early (a fall, death, a returning hero); a pulsing spin's cooldown counts from here.
        cancelSpin(sim) {
            if (this?.spinAttack) this.spinAttack = null;
            else if (this?.sustain?.active && UnitDefinition.get(this.type).spinAttack)
                this.sustain.cut(sim, UnitDefinition.get(this.type).sustain);
            else return false;
            UnitSpinAttack.ended(sim, this);
            return true;
        }
    };
