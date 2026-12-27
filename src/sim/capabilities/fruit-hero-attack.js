import { fixedMath } from '../../core/simulation-math.js';
import { FP } from '../../core/config.js';
import { SimulationTiming } from '../../core/simulation-timing.js';
import { BuildingDefinition } from '../../definitions/buildings.js';
import { FruitHeroTrajectory } from '../../definitions/fruit-hero-trajectory.js';
import { UnitDefinition } from '../../definitions/units.js';
import { HeroGrowth } from '../hero-growth.js';
import { HeroPassive } from './hero-passive.js';
import { HashUtil } from '../map-generation.js';
import { UnitMotion } from '../navigation.js';
import { UnitThornAttack } from './unit-thorn-attack.js';
import { IndexList } from '../index-list.js';

const SWEEP_QUERY = new IndexList();
const BOUNCE_QUERY = new IndexList();

const STATE_KEYS = 'combo,projectiles';
const SHOT_KEYS =
    'backHitIds,curve,endTick,from,height,id,kind,mode,outHitIds,radius,returnTo,startTick,targetId,targetIsBuilding,to,turnTick';
// Kill-effect bounces in flight at once (a landing strike can kill a crowd); the rest of the kills throw none.
const MAX_BOUNCES = 32;
// The level-5 shots in flight at once: a berry rain's falling berries, or the one big boomerang (HeroUltimate).
const MAX_ULTIMATE = 32;
const MAX_SHOTS = 16 + MAX_BOUNCES + MAX_ULTIMATE;
const MAX_HITS = 1024;
const MAX_POSITION = 1_000_000;

export class FruitHeroAttack {
    static validId(id) {
        return typeof id === 'string' && id.length > 0 && id.length <= 256;
    }
    static validPoint(point) {
        return (
            point &&
            Object.keys(point).sort().join(',') === 'x,y,z' &&
            [point.x, point.y, point.z].every(
                (n) => Number.isFinite(n) && Math.abs(n) < MAX_POSITION,
            )
        );
    }
    static validHits(ids) {
        return (
            Array.isArray(ids) &&
            ids.length <= MAX_HITS &&
            ids.every(FruitHeroAttack.validId) &&
            new Set(ids).size === ids.length
        );
    }
    static worldPoint(sim, entity, isBuilding = false) {
        const radius = isBuilding
            ? BuildingDefinition.get(entity.type)?.size || 30
            : sim.unitRadius(entity);
        const bottom = isBuilding
            ? sim.world.terrain.surfaces.heightAt(entity.x, entity.y)
            : UnitMotion.bottom(sim, entity);
        return {
            x: entity.x,
            y: entity.y,
            z: bottom + radius,
        };
    }
    static impactPoint(sim, x, y) {
        const { width, height, terrain } = sim.world;
        const px = Math.max(0, Math.min(width, Math.round(x * FP) / FP));
        const py = Math.max(0, Math.min(height, Math.round(y * FP) / FP));
        return { x: px, y: py, z: terrain.surfaces.heightAt(px, py) };
    }

    static initialState() {
        return { combo: 0, projectiles: [] };
    }

    static canBasic(unit) {
        return !unit.fruitAttack?.projectiles.some((shot) => shot.kind === 'boomerang');
    }

    static makeShot({
        unit,
        kind,
        mode,
        from,
        to,
        startTick,
        turnTick = null,
        endTick,
        radius,
        curve = 0,
        height = 0,
        targetId = null,
        targetIsBuilding = false,
        index = null,
    }) {
        return {
            id: `${unit.id}|${startTick}|${mode}${index === null ? '' : `|${index}`}`,
            kind,
            mode,
            from,
            to,
            startTick,
            turnTick,
            endTick,
            radius,
            curve,
            height,
            targetId,
            targetIsBuilding,
            returnTo: null,
            outHitIds: [],
            backHitIds: [],
        };
    }

    static boomerangTurnPoint(sim, unit, target, reach) {
        const dx = target.x - unit.x;
        const dy = target.y - unit.y;
        const distance = fixedMath.hypot(dx, dy);
        const angle = (HashUtil.hash(unit.id + '|' + target.id) % 8) * (Math.PI / 4);
        const ux = distance ? dx / distance : fixedMath.cos(angle);
        const uy = distance ? dy / distance : fixedMath.sin(angle);
        const { width, height, terrain } = sim.world;
        const limitX = ux > 0 ? (width - unit.x) / ux : ux < 0 ? -unit.x / ux : Infinity;
        const limitY = uy > 0 ? (height - unit.y) / uy : uy < 0 ? -unit.y / uy : Infinity;
        const length = Math.max(0, Math.min(reach, limitX, limitY));
        const x = unit.x + ux * length;
        const y = unit.y + uy * length;
        return { x, y, z: terrain.surfaces.heightAt(x, y) + sim.unitRadius(unit) };
    }

    static contact(sim, shot, from, to, target, targetIsBuilding) {
        return UnitThornAttack.contact(
            sim,
            { radius: shot.radius, targetIsBuilding },
            { x: from.x, y: from.y, zFP: Math.round(from.z * FP) },
            { x: to.x, y: to.y, zFP: Math.round(to.z * FP) },
            target,
        );
    }

    static sweep(sim, unit, shot, from, to, returning, damage) {
        const hits = returning ? shot.backHitIds : shot.outHitIds;
        const contacts = [];
        const length = fixedMath.hypot(to.x - from.x, to.y - from.y);
        const radius = shot.radius + sim.maxUnitRadius + sim.collisionMaxStepMovementFP / FP;
        const found = sim.nearbyUnits(from.x, from.y, length + radius, 1 - unit.side, SWEEP_QUERY);
        for (let k = 0; k < found; k++) {
            const index = SWEEP_QUERY.items[k];
            const target = sim.units[index];
            if (!target?.alive || hits.includes(target.id)) continue;
            const point = this.contact(sim, shot, from, to, target, false);
            if (!point) continue;
            contacts.push({
                target,
                point,
                distance: fixedMath.hypot(point.x - from.x, point.y - from.y),
            });
        }
        contacts.sort((a, b) => a.distance - b.distance || (a.target.id < b.target.id ? -1 : 1));
        // On the way back a soldier struck on the way out takes the echo (HeroPassive `echoHit`).
        const ratio = returning ? HeroPassive.echoRatio(unit) : null;
        for (const { target, point } of contacts) {
            if (!unit.alive) return;
            if (!target.alive) continue;
            hits.push(target.id);
            const echo = ratio !== null && shot.outHitIds.includes(target.id);
            unit.recordFruitHit(
                sim,
                shot,
                target,
                point,
                false,
                echo ? damage * ratio : damage,
                echo,
            );
        }
    }

    static damage(sim, unit, target, isBuilding, amount) {
        const capture = {};
        sim.applyDamage(unit.side, unit.type, target, isBuilding, amount, unit.id, { capture });
        return capture.dealt > 0;
    }

    static validateState(unit, state, tps) {
        const spec = UnitDefinition.get(unit.type).fruitAttack;
        const fruit = unit.fruitAttack;
        if (!spec && fruit === undefined) return;
        if (
            !spec ||
            !fruit ||
            Object.keys(fruit).sort().join(',') !== STATE_KEYS ||
            !Number.isInteger(fruit.combo) ||
            fruit.combo < 0 ||
            fruit.combo >= spec.every ||
            !Array.isArray(fruit.projectiles) ||
            fruit.projectiles.length > MAX_SHOTS ||
            ((!unit.alive || state.heroes?.[unit.side]?.[unit.type]?.unitId !== unit.id) &&
                (fruit.projectiles.length || fruit.combo)) ||
            fruit.projectiles.filter((shot) => shot.mode === 'bounce').length > MAX_BOUNCES ||
            fruit.projectiles.filter((shot) => shot.mode === 'ultimate').length > MAX_ULTIMATE ||
            fruit.projectiles.some(
                (shot) =>
                    !this.validShot(
                        shot,
                        spec,
                        state.tick,
                        tps,
                        HeroGrowth.declared(unit.type, 'ultimate'),
                        HeroGrowth.declared(unit.type, 'awaken')?.fruitAttack?.twinCurve,
                    ),
            ) ||
            new Set(fruit.projectiles.map((shot) => shot.id)).size !== fruit.projectiles.length
        )
            throw new Error('게임 snapshot의 과일 영웅 공격 상태가 잘못되었습니다.');
    }

    // A level-5 shot (HeroUltimate): the big boomerang, straight out and back to the throw point, or a rain berry
    // falling straight down.
    static validUltimateShot(shot, spec, tps, ultimate) {
        const big = ultimate?.boomerang,
            rain = ultimate?.berryRain;
        if (
            shot.curve !== 0 ||
            shot.height !== 0 ||
            shot.targetId !== null ||
            shot.targetIsBuilding ||
            shot.returnTo !== null
        )
            return false;
        if (shot.kind === 'boomerang') {
            const travel = Math.max(1, SimulationTiming.time(tps).ceilTicks(big?.travelMs ?? 0));
            return (
                !!big &&
                shot.radius === big.radius &&
                shot.turnTick === shot.startTick + travel &&
                shot.endTick === shot.startTick + 2 * travel
            );
        }
        return (
            !!rain &&
            shot.kind === 'berry' &&
            shot.radius === spec.radius &&
            shot.turnTick === null &&
            shot.endTick ===
                shot.startTick + Math.max(1, SimulationTiming.time(tps).ceilTicks(rain.fallMs)) &&
            !shot.outHitIds.length &&
            !shot.backHitIds.length
        );
    }

    // `ultimate`: the hero's level-5 spec (its shots); `twinCurve`: the awakened twin boomerangs' curve.
    static validShot(shot, spec, tick, tps, ultimate = null, twinCurve = null) {
        if (
            !shot ||
            Object.keys(shot).sort().join(',') !== SHOT_KEYS ||
            !FruitHeroAttack.validId(shot.id) ||
            !FruitHeroAttack.validPoint(shot.from) ||
            !FruitHeroAttack.validPoint(shot.to) ||
            !Number.isSafeInteger(shot.startTick) ||
            shot.startTick < 0 ||
            shot.startTick > tick ||
            !Number.isSafeInteger(shot.endTick) ||
            shot.endTick <= tick ||
            !FruitHeroAttack.validHits(shot.outHitIds) ||
            !FruitHeroAttack.validHits(shot.backHitIds) ||
            typeof shot.targetIsBuilding !== 'boolean'
        )
            return false;
        // A kill-effect bounce (HeroKillEffect): one berry on the lob's path and time at one ground target.
        if (shot.mode === 'bounce')
            return (
                !!spec.lob &&
                shot.kind === 'berry' &&
                shot.radius === spec.radius &&
                shot.curve === 0 &&
                shot.height === spec.lob.height &&
                shot.turnTick === null &&
                shot.endTick ===
                    shot.startTick + SimulationTiming.time(tps).ceilTicks(spec.lob.durationMs) &&
                FruitHeroAttack.validId(shot.targetId) &&
                !shot.targetIsBuilding &&
                shot.returnTo === null &&
                !shot.outHitIds.length &&
                !shot.backHitIds.length
            );
        if (shot.mode === 'ultimate') return this.validUltimateShot(shot, spec, tps, ultimate);
        const boomerang = spec.kind === 'boomerang';
        const lob = !boomerang && shot.mode === 'passive';
        const curves =
            boomerang && shot.mode === 'passive' && twinCurve
                ? [spec.radius, -twinCurve, twinCurve]
                : [boomerang ? spec.radius : 0];
        const duration = lob ? spec.lob.durationMs : spec.basicMs;
        const outbound = SimulationTiming.time(tps).ceilTicks(duration);
        const returning = boomerang ? SimulationTiming.time(tps).ceilTicks(spec.returnMs) : 0;
        return (
            shot.kind === (boomerang ? 'boomerang' : 'berry') &&
            (shot.mode === 'basic' || shot.mode === 'passive' || lob) &&
            shot.radius === spec.radius &&
            curves.includes(shot.curve) &&
            shot.height === (lob ? spec.lob.height : 0) &&
            shot.turnTick === (boomerang ? shot.startTick + outbound : null) &&
            shot.endTick === shot.startTick + outbound + returning &&
            (lob
                ? shot.targetId === null && !shot.targetIsBuilding && !shot.outHitIds.length
                : FruitHeroAttack.validId(shot.targetId) &&
                  (shot.mode === 'passive' || shot.outHitIds.length <= 1)) &&
            (shot.returnTo === null ||
                (boomerang && tick > shot.turnTick && FruitHeroAttack.validPoint(shot.returnTo))) &&
            (tick > shot.startTick || !shot.outHitIds.length) &&
            (!shot.backHitIds.length ||
                (boomerang &&
                    tick > shot.turnTick &&
                    (shot.mode === 'passive' ||
                        (shot.backHitIds.length === 1 &&
                            shot.backHitIds[0] === shot.targetId &&
                            shot.outHitIds.includes(shot.targetId)))))
        );
    }
}

// Live capability transitions; the matching static rules still accept plain snapshot DTOs.
export const WithFruitAttack = (Base) =>
    class FruitAttackingUnit extends Base {
        endFruitSortie() {
            if (this.fruitAttack) this.fruitAttack = FruitHeroAttack.initialState();
        }

        throwFruitBasic(sim, target, isBuilding) {
            const definition = UnitDefinition.get(this.type);
            // The block as the hero's level has it (HeroGrowth.spec): the awakening may change `every` or `twinCurve`.
            const spec = HeroGrowth.spec(this, 'fruitAttack');
            const fruit = this.fruitAttack;
            const startTick = sim.tick;
            const impactTick = startTick + sim.time.ceilTicks(spec.basicMs);
            const from = FruitHeroAttack.worldPoint(sim, this);
            fruit.combo = (fruit.combo + 1) % spec.every;
            const proc = fruit.combo === 0;
            const boomerang = spec.kind === 'boomerang';
            const piercing = boomerang && proc;
            const to = piercing
                ? FruitHeroAttack.boomerangTurnPoint(
                      sim,
                      this,
                      target,
                      Math.max(
                          definition.range,
                          fixedMath.hypot(target.x - this.x, target.y - this.y) +
                              spec.passiveFollowThrough,
                      ),
                  )
                : FruitHeroAttack.worldPoint(sim, target, isBuilding);
            // An awakened banana's nth boomerang flies as two, one curving to each side (`twinCurve`).
            const curves = piercing && spec.twinCurve ? [-spec.twinCurve, spec.twinCurve] : null;
            for (const [index, curve] of (curves ?? [boomerang ? spec.radius : 0]).entries())
                fruit.projectiles.push(
                    FruitHeroAttack.makeShot({
                        unit: this,
                        kind: boomerang ? 'boomerang' : 'berry',
                        mode: piercing ? 'passive' : 'basic',
                        index: curves ? index : null,
                        from,
                        to,
                        startTick,
                        turnTick: boomerang ? impactTick : null,
                        endTick: boomerang
                            ? impactTick + sim.time.ceilTicks(spec.returnMs)
                            : impactTick,
                        radius: spec.radius,
                        curve,
                        targetId: target.id,
                        targetIsBuilding: isBuilding,
                    }),
                );
            if (proc && spec.lob) {
                const heading = fixedMath.atan2(target.y - this.y, target.x - this.x);
                const dx = fixedMath.cos(heading) * spec.lob.radius;
                const dy = fixedMath.sin(heading) * spec.lob.radius;
                for (const offset of [-1, 0, 1]) {
                    const impact = FruitHeroAttack.impactPoint(
                        sim,
                        target.x + dx * offset,
                        target.y + dy * offset,
                    );
                    fruit.projectiles.push(
                        this.lobBerry(sim, from, impact, spec, 'passive', offset + 1),
                    );
                }
            }
            sim.events.push({ type: 'fruitThrow', side: this.side, sourceId: this.id, ...from });
        }

        lobBerry(sim, from, to, spec, mode, index = null) {
            return FruitHeroAttack.makeShot({
                unit: this,
                kind: 'berry',
                mode,
                index,
                from,
                to,
                startTick: sim.tick,
                endTick: sim.tick + sim.time.ceilTicks(spec.lob.durationMs),
                radius: spec.radius,
                height: spec.lob.height,
            });
        }

        // A kill effect (HeroKillEffect `fillCombo`): the n-hit counter is full, so the next basic is the nth one.
        fillFruitCombo() {
            this.fruitAttack.combo = HeroGrowth.spec(this, 'fruitAttack').every - 1;
            return true;
        }

        // The level-5 boomerang (HeroUltimate `boomerang`): straight out `length` toward `target` and straight back
        // to where it was thrown, `travelMs` each way, through every enemy on its band.
        launchFruitBoomerang(sim, target, spec) {
            const travel = Math.max(1, sim.time.ceilTicks(spec.travelMs));
            const from = FruitHeroAttack.worldPoint(sim, this);
            this.fruitAttack.projectiles.push(
                FruitHeroAttack.makeShot({
                    unit: this,
                    kind: 'boomerang',
                    mode: 'ultimate',
                    from,
                    to: FruitHeroAttack.boomerangTurnPoint(sim, this, target, spec.length),
                    startTick: sim.tick,
                    turnTick: sim.tick + travel,
                    endTick: sim.tick + 2 * travel,
                    radius: spec.radius,
                }),
            );
            sim.events.push({ type: 'fruitThrow', side: this.side, sourceId: this.id, ...from });
        }

        // One berry of a level-5 rain (HeroUltimate `berryRain`), the `index`th: it falls straight from `dropHeight`
        // onto (x, y) in `fallMs`.
        rainBerry(sim, x, y, spec, index) {
            const fruit = this.fruitAttack;
            if (fruit.projectiles.filter((shot) => shot.mode === 'ultimate').length >= MAX_ULTIMATE)
                return;
            const to = FruitHeroAttack.impactPoint(sim, x, y);
            fruit.projectiles.push(
                FruitHeroAttack.makeShot({
                    unit: this,
                    kind: 'berry',
                    mode: 'ultimate',
                    index,
                    from: { x: to.x, y: to.y, z: to.z + spec.dropHeight },
                    to,
                    startTick: sim.tick,
                    endTick: sim.tick + Math.max(1, sim.time.ceilTicks(spec.fallMs)),
                    radius: UnitDefinition.get(this.type).fruitAttack.radius,
                }),
            );
        }

        // A kill effect (HeroKillEffect `bounce`): one berry hops from where `fallen` died, on the lob's path and time,
        // to the nearest living ground enemy within `radius`, and hits it alone when it comes down (the path follows
        // the target). Returns the target id, or null when there is none (or no room for another shot).
        bounceFruit(sim, fallen, { radius }) {
            const fruit = this.fruitAttack;
            if (fruit.projectiles.filter((shot) => shot.mode === 'bounce').length >= MAX_BOUNCES)
                return null;
            const found = sim.nearbyUnits(fallen.x, fallen.y, radius, 1 - this.side, BOUNCE_QUERY);
            let target = null,
                best = Infinity;
            for (let k = 0; k < found; k++) {
                const candidate = sim.units[BOUNCE_QUERY.items[k]];
                if (!candidate?.alive || !sim.canAttackEntity(this.type, candidate, false))
                    continue;
                const d2 = (candidate.x - fallen.x) ** 2 + (candidate.y - fallen.y) ** 2;
                if (d2 > radius * radius) continue;
                if (d2 < best || (d2 === best && candidate.id < target.id)) {
                    target = candidate;
                    best = d2;
                }
            }
            if (!target) return null;
            const spec = UnitDefinition.get(this.type).fruitAttack;
            // Shots of one hero started this tick are told apart by their order; none ends in its first tick.
            const index = fruit.projectiles.filter(
                (shot) => shot.mode === 'bounce' && shot.startTick === sim.tick,
            ).length;
            fruit.projectiles.push(
                FruitHeroAttack.makeShot({
                    unit: this,
                    kind: 'berry',
                    mode: 'bounce',
                    index,
                    from: FruitHeroAttack.worldPoint(sim, fallen),
                    to: FruitHeroAttack.worldPoint(sim, target),
                    startTick: sim.tick,
                    endTick: sim.tick + sim.time.ceilTicks(spec.lob.durationMs),
                    radius: spec.radius,
                    height: spec.lob.height,
                    targetId: target.id,
                }),
            );
            return target.id;
        }

        // A bounce berry in flight: it follows its target, and hits it alone (no kill effect) when it comes down.
        advanceFruitBounce(sim, shot) {
            const target = sim.liveEntityRefById(shot.targetId, 'unit')?.entity;
            if (target) shot.to = FruitHeroAttack.worldPoint(sim, target);
            if (sim.tick < shot.endTick) return true;
            const bounce = HeroGrowth.unlocked(this, 'killEffect')?.bounce;
            if (!target || !bounce) return false;
            const capture = {};
            sim.applyDamage(this.side, this.type, target, false, bounce.damage, this.id, {
                capture,
                heroKillEffect: false,
            });
            if (capture.dealt > 0)
                sim.events.push({
                    type: 'fruitProjectileHit',
                    side: this.side,
                    sourceId: this.id,
                    targetId: target.id,
                    projectileId: shot.id,
                    ...shot.to,
                });
            return false;
        }

        advanceFruitShots(sim) {
            const fruit = this.fruitAttack;
            const definition = UnitDefinition.get(this.type);
            const projectiles = [];
            for (const shot of fruit.projectiles) {
                if (this.advanceFruitShot(sim, shot, definition)) projectiles.push(shot);
                if (!this.alive) return;
            }
            fruit.projectiles = projectiles;
        }

        advanceFruitShot(sim, shot, definition) {
            if (sim.tick <= shot.startTick) return true;
            const spec = definition.fruitAttack;
            if (shot.mode === 'bounce') return this.advanceFruitBounce(sim, shot);
            const ultimate =
                shot.mode === 'ultimate' ? HeroGrowth.declared(this.type, 'ultimate') : null;
            if (shot.kind === 'berry' && shot.mode !== 'basic') {
                if (sim.tick < shot.endTick) return true;
                // A rain berry hits with the rain's own size and damage.
                if (ultimate)
                    this.landBerry(
                        sim,
                        shot,
                        ultimate.berryRain.berryRadius,
                        ultimate.berryRain.damage,
                        true,
                    );
                else this.landBerry(sim, shot, spec.lob.radius, spec.lob.damage);
                return false;
            }

            const from = FruitHeroTrajectory.fruitProjectilePosition(shot, sim.tick - 1);
            const returning = shot.turnTick !== null && sim.tick > shot.turnTick;
            // The big boomerang comes back to where it was thrown; the others follow the hero home.
            if (returning && !ultimate) shot.returnTo = FruitHeroAttack.worldPoint(sim, this);
            const to = FruitHeroTrajectory.fruitProjectilePosition(shot, sim.tick);
            if (shot.mode !== 'basic')
                FruitHeroAttack.sweep(
                    sim,
                    this,
                    shot,
                    from,
                    to,
                    returning,
                    ultimate ? ultimate.boomerang.damage : HeroGrowth.atk(this, definition),
                );
            // The echo doubles the basic hit at the hero's level (HeroGrowth.atk).
            else if (returning && shot.kind === 'boomerang')
                this.echoFruitBasic(sim, shot, from, to, HeroGrowth.atk(this, definition));
            if (
                this.alive &&
                !returning &&
                (shot.mode === 'basic' || shot.targetIsBuilding) &&
                !shot.outHitIds.includes(shot.targetId)
            ) {
                const target = sim.liveEntityRefById(
                    shot.targetId,
                    shot.targetIsBuilding ? 'building' : 'unit',
                )?.entity;
                const point =
                    target &&
                    FruitHeroAttack.contact(sim, shot, from, to, target, shot.targetIsBuilding);
                if (point) {
                    shot.outHitIds.push(target.id);
                    this.recordFruitHit(
                        sim,
                        shot,
                        target,
                        point,
                        shot.targetIsBuilding,
                        HeroGrowth.atk(this, definition),
                    );
                }
            }
            return sim.tick < shot.endTick;
        }

        // A basic boomerang on its way back (HeroPassive `echoHit`): it hits the soldier it struck on the way out once
        // more, for `ratio` times the damage.
        echoFruitBasic(sim, shot, from, to, damage) {
            const ratio = HeroPassive.echoRatio(this);
            if (
                ratio === null ||
                shot.targetIsBuilding ||
                !shot.outHitIds.includes(shot.targetId) ||
                shot.backHitIds.includes(shot.targetId)
            )
                return;
            const target = sim.liveEntityRefById(shot.targetId, 'unit')?.entity;
            const point = target && FruitHeroAttack.contact(sim, shot, from, to, target, false);
            if (!point) return;
            shot.backHitIds.push(target.id);
            this.recordFruitHit(sim, shot, target, point, false, damage * ratio, true);
        }

        // `echo`: the boomerang's return hit on a soldier it struck on the way out (HeroPassive `echoHit`).
        recordFruitHit(sim, shot, target, point, isBuilding, damage, echo = false) {
            if (FruitHeroAttack.damage(sim, this, target, isBuilding, damage))
                sim.events.push({
                    type: 'fruitProjectileHit',
                    side: this.side,
                    sourceId: this.id,
                    targetId: target.id,
                    projectileId: shot.id,
                    echo,
                    ...point,
                });
        }

        // A rain berry (`rain`, HeroUltimate) hits with the hero's own damage class, so its damage is the same on any
        // body, and leaves no puddle.
        landBerry(sim, shot, radius, damage, rain = false) {
            const { x, y, z } = shot.to;
            const impactHeightFP = Math.round(z * FP);
            const { hits } = sim.applyAreaDamage({
                sourceSide: this.side,
                sourceType: this.type,
                sourceEntityId: this.id,
                x,
                y,
                radius,
                damage,
                impactHeightFP,
                ...(rain ? { damageClass: UnitDefinition.damageClass(this.type) } : {}),
            });
            // The passive puddle (HeroPassive `puddle`) stays where the lobbed berry came down.
            if (!rain) this.heroPassive?.lobLanded?.(sim, this, x, y, impactHeightFP);
            sim.events.push({
                type: 'fruitBerryLand',
                side: this.side,
                sourceId: this.id,
                mode: shot.mode,
                x,
                y,
                zFP: impactHeightFP,
                radius,
                hits,
            });
        }
    };
