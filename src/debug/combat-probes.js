import { FP } from '../core/config.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { BowlingBall } from '../sim/capabilities/bowling-ball.js';
import { UnitBreathAttack } from '../sim/capabilities/unit-breath-attack.js';
import { UnitChainAttack } from '../sim/capabilities/unit-chain-attack.js';
import { UnitFlight } from '../sim/capabilities/unit-flight.js';
import { HeroGrowth } from '../sim/hero-growth.js';
import { Knockback } from '../sim/knockback.js';
import { ScenarioCombatReadout } from './scenario-readout.js';

// Stage names of StrategySim's once-a-second profile sample (src/diagnostics/simulation-stats.js).
const STAGES = Object.freeze({
    total: 'totalMs',
    index: 'indexMs',
    world: 'worldMs',
    vision: 'visionMs',
    combat: 'combatMs',
    targetPick: 'combatTargetPickMs',
    collision: 'collisionMs',
    collisionSolve: 'collisionSolveMs',
    projectile: 'projectileMs',
    post: 'postMs',
});

// Reads what the game already measures after every tick: StrategySim.step's tick time, its once-a-second stage
// sample and the contact solver's counts.
export class TickLog {
    #ticks;
    #tickMs;
    #samples;
    #contacts;
    #corpses;
    #last;
    #deaths;

    constructor() {
        this.#ticks = [];
        this.#tickMs = [];
        this.#samples = [];
        this.#contacts = { skippedPairs: 0, maxSkippedPairs: 0, maxPairContacts: 0, maxCasts: 0 };
        this.#corpses = new Map();
        this.#last = null;
        this.#deaths = 0;
    }
    #summary(values) {
        if (!values.length) return null;
        const sorted = [...values].sort((a, b) => a - b);
        return {
            mean: ScenarioCombatReadout.round(
                values.reduce((sum, value) => sum + value, 0) / values.length,
            ),
            p95: ScenarioCombatReadout.round(
                sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
            ),
            max: ScenarioCombatReadout.round(sorted[sorted.length - 1]),
        };
    }
    record(sim) {
        const perf = sim.perfStats;
        this.#ticks.push(sim.tick);
        this.#tickMs.push(perf.lastStepMs);
        if (perf.sampleTick === sim.tick)
            this.#samples.push(
                Object.fromEntries([
                    ['tick', sim.tick],
                    ...Object.entries(STAGES).map(([name, key]) => [name, perf[key]]),
                ]),
            );
        const stats = sim.navigation.motion.contacts.stats;
        this.#contacts.skippedPairs += stats.skippedPairs;
        this.#contacts.maxSkippedPairs = Math.max(
            this.#contacts.maxSkippedPairs,
            stats.skippedPairs,
        );
        this.#contacts.maxPairContacts = Math.max(
            this.#contacts.maxPairContacts,
            stats.pairContacts,
        );
        this.#contacts.maxCasts = Math.max(this.#contacts.maxCasts, stats.casts);
        this.#last = { ...stats };
        for (const event of sim.events) if (event.type === 'death') this.#deaths++;
        for (const unit of sim.units) {
            const motion = unit.impactMotion;
            if (unit.alive || !motion) continue;
            let corpse = this.#corpses.get(unit.id);
            if (!corpse) this.#corpses.set(unit.id, (corpse = { air: 0, slide: 0, rest: 0 }));
            if (motion.heightFP > 0 || motion.vzFP > 0) corpse.air++;
            else if (motion.vxFP || motion.vyFP) corpse.slide++;
            else corpse.rest++;
        }
    }
    state(times) {
        const slowest = this.#tickMs.indexOf(Math.max(...this.#tickMs));
        const stage = (pick) =>
            Object.fromEntries(
                Object.keys(STAGES).map((name) => [
                    name,
                    pick(this.#samples.map((sample) => sample[name])),
                ]),
            );
        return {
            tickMs: this.#tickMs.length
                ? {
                      ticks: this.#tickMs.length,
                      ...this.#summary(this.#tickMs),
                      maxTick: this.#ticks[slowest],
                  }
                : null,
            stageMs: this.#samples.length
                ? {
                      samples: this.#samples.length,
                      mean: stage((values) => this.#summary(values).mean),
                      max: stage((values) => this.#summary(values).max),
                      slowestTick: this.#samples.reduce((a, b) => (b.total > a.total ? b : a)).tick,
                  }
                : null,
            contacts: { ...this.#contacts, last: this.#last },
            corpses: {
                deaths: this.#deaths,
                moving: this.#corpses.size,
                ...Object.fromEntries(
                    ['air', 'slide', 'rest', 'total'].map((phase) => {
                        const values = [...this.#corpses.values()].map((corpse) =>
                            phase === 'total'
                                ? corpse.air + corpse.slide + corpse.rest
                                : corpse[phase],
                        );
                        return [phase, values.length ? this.#summary(values) : null];
                    }),
                ),
            },
            ...(times ? { tickTimes: this.#tickMs.map(ScenarioCombatReadout.round) } : {}),
        };
    }
}

// One hero's growth: kills and level now, each level-up, and its sorties (`launch` scene, `hero`). `strike` is its
// first landing strike (HeroLandingStrike): tick, enemies hit in all and per circle, damage per hit, the hits of its
// shell's own landing shock (`shellHits`, 0 for a hero shell), how far from the landing point the hero came out
// (`spawn`), and once its retreat (roll or hop) has settled, the tick and how far it went from where it came out
// (`retreat`) and how much of that is toward its own main base (`home`). `killEffects` (HeroKillEffect) counts the
// kill effects run, the level and kills at the first one, the health they gave back (`heal`), the filled attack
// counters (`charged`) and how each next basic went out (`nextBasic`: 'passive' is the nth basic), and the bounce
// berries thrown, landed on a target (`hits`), their damage and the soldiers they finished (`kills`). `passive`
// (HeroPassive) has the tick it first ran (`firstTick`), counts the seed bursts, seeds thrown, their hits and damage, the misses and how many of those had lost their target (`missedFallen`) (`seeds`), the boomerang echo hits and
// their damage (`echo`), and the puddle damage ticks, the enemies they hit and that damage (`puddle`). `aura`
// (HeroAllyAura) is the targets now and at most, the hits allies took split by whether they were targets then
// (`hits`: { buffed, other } of damage amount → count), the allies' move speed percentages counted per tick
// (`movePct`) and their mean step per tick while moving (`step`: { buffed, other }), and the heals (`heal`: count,
// allies healed, health restored).
export class HeroSortieProbe {
    #sim;
    #type;
    #levelUps;
    #effects;
    #bounceIds;
    #passive;
    #aura;
    #stepFrom;
    #seedTargets;
    #ultimate;
    #ultimateShots;
    #awaken;
    #basicHits;
    #lastBasicHits;
    #bowl;
    #chargedTick;
    #landings;
    #strike;
    #shellHits;
    #hits;

    constructor(sim, type) {
        this.#sim = sim;
        this.#type = type;
        this.#levelUps = [];
        this.#effects = {
            count: 0,
            first: null,
            heal: 0,
            charged: 0,
            nextBasic: {},
            bounce: { thrown: 0, hits: 0, damage: 0, kills: 0 },
        };
        this.#bounceIds = new Set();
        this.#passive = {
            firstTick: null,
            bursts: 0,
            seeds: { thrown: 0, hits: 0, damage: 0, misses: 0, missedFallen: 0 },
            echo: { hits: 0, damage: 0 },
            puddle: { pulses: 0, hits: 0, damage: 0 },
        };
        this.#aura = {
            targets: 0,
            maxTargets: 0,
            firstTick: null,
            hits: { buffed: {}, other: {} },
            movePct: {},
            attackPct: {},
            step: { buffed: [0, 0], other: [0, 0] },
            heal: { count: 0, allies: 0, amount: 0 },
        };
        this.#stepFrom = new Map();
        this.#seedTargets = new Map();
        this.#ultimate = { uses: [] };
        this.#ultimateShots = new Set();
        this.#awaken = {
            sweeps: [],
            passiveThrows: {},
            passiveTicks: [],
            throws: {},
            bodyRadius: null,
            baseRadius: this.#sim.unitRadius(this.#type),
        };
        this.#basicHits = 0;
        this.#lastBasicHits = 0;
        this.#bowl = {
            starts: [],
            throws: [],
            dashes: [],
            pickups: [],
            hits: 0,
            damage: 0,
            maxGauge: 0,
        };
        this.#chargedTick = null;
        this.#landings = 0;
        this.#strike = null;
        this.#shellHits = null;
        this.#hits = {};
    }
    #hitBefore(i, targetId) {
        for (let k = i - 1; k >= 0; k--) {
            const before = this.#sim.events[k];
            if (before.type === 'hit' && before.targetId === targetId) return before.amount;
        }
        return 0;
    }
    #areaDamage(i, hits, heroId) {
        let damage = 0;
        for (let k = i - 1, left = hits; k >= 0 && left > 0; k--) {
            const before = this.#sim.events[k];
            if (before.type !== 'hit' || before.sourceId !== heroId) continue;
            damage += before.amount;
            left--;
        }
        return damage;
    }
    observe() {
        for (const event of this.#sim.events) {
            if (event.type === 'launchImpact' && event.unit === this.#type && event.side === 0)
                this.#shellHits ??= event.hits;
            if (event.type === 'heroLandingStrike' && event.unit === this.#type && event.side === 0)
                this.#strike ??= {
                    tick: this.#sim.tick,
                    x: event.x,
                    y: event.y,
                    unit: this.#sim.unitById.get(event.sourceId),
                    hits: event.hits,
                    perBlast: event.blasts.map((blast) => blast.hits),
                    damage: event.damage,
                };
            if (event.type === 'launchLand' && event.unit === this.#type && event.side === 0)
                this.#landings++;
            // The hero's hits on enemy soldiers, by amount (its level's attack, HeroGrowth.atk).
            if (
                event.type === 'hit' &&
                event.sourceSide === 0 &&
                event.sourceType === this.#type &&
                !event.isBuilding
            )
                this.#hits[event.amount] = (this.#hits[event.amount] ?? 0) + 1;
            if (event.type === 'heroLevelUp' && event.heroType === this.#type)
                this.#levelUps.push({
                    tick: this.#sim.tick,
                    level: event.level,
                    kills: event.kills,
                    hp: event.hp,
                    maxHp: event.maxHp,
                    hpGain: event.hpGain,
                });
            if (event.type === 'heroKillEffect' && event.unit === this.#type && event.side === 0) {
                this.#effects.count++;
                this.#effects.first ??= {
                    tick: this.#sim.tick,
                    level: event.level,
                    kills: event.kills,
                };
                this.#effects.heal += event.heal ?? 0;
                if (event.charged) {
                    this.#effects.charged++;
                    this.#chargedTick ??= this.#sim.tick;
                }
                if (event.bounceTargetId) this.#effects.bounce.thrown++;
            }
        }
        const hero =
            this.#strike?.unit ?? this.#sim.unitById.get(this.#sim.heroes[0][this.#type]?.unitId);
        for (const shot of hero?.fruitAttack?.projectiles ?? []) {
            if (shot.mode === 'bounce') this.#bounceIds.add(shot.id);
            // The first basic thrown after a filled counter.
            if (
                this.#chargedTick !== null &&
                shot.startTick === this.#sim.tick &&
                this.#sim.tick > this.#chargedTick &&
                shot.mode !== 'bounce'
            ) {
                this.#effects.nextBasic[shot.mode] = (this.#effects.nextBasic[shot.mode] ?? 0) + 1;
                this.#chargedTick = null;
            }
        }
        const heroId = hero?.id;
        for (const shot of this.#sim.unitThornProjectiles)
            if (shot.sourceId === heroId) this.#seedTargets.set(shot.id, shot.targetId);
        this.#sim.events.forEach((event, i) => {
            if (heroId === undefined || event.side !== 0) return;
            if (event.type === 'heroSeedBurst' && event.sourceId === heroId) {
                this.#passive.firstTick ??= this.#sim.tick;
                this.#passive.bursts++;
                this.#passive.seeds.thrown += event.seeds;
            }
            if (event.type === 'unitThornMiss' && event.sourceId === heroId) {
                this.#passive.seeds.misses++;
                if (!this.#sim.unitById.get(this.#seedTargets.get(event.projectileId))?.alive)
                    this.#passive.seeds.missedFallen++;
            }
            if (event.type === 'unitThornHit' && event.sourceId === heroId) {
                this.#passive.seeds.hits++;
                this.#passive.seeds.damage += this.#hitBefore(i, event.targetId);
            }
            if (event.type === 'fruitProjectileHit' && event.echo) {
                this.#passive.firstTick ??= this.#sim.tick;
                this.#passive.echo.hits++;
                this.#passive.echo.damage += this.#hitBefore(i, event.targetId);
            }
            if (event.type === 'heroPuddlePulse' && event.sourceId === heroId) {
                this.#passive.firstTick ??= this.#sim.tick;
                this.#passive.puddle.pulses++;
                this.#passive.puddle.hits += event.hits;
                // The pulse's hits are the hero's hit events right before it.
                for (let k = i - 1, left = event.hits; k >= 0 && left > 0; k--) {
                    const before = this.#sim.events[k];
                    if (before.type !== 'hit' || before.sourceId !== heroId) continue;
                    this.#passive.puddle.damage += before.amount;
                    left--;
                }
            }
            if (event.sourceId === heroId) {
                if (event.type === 'heroBowlStart')
                    this.#bowl.starts.push([this.#sim.tick, event.phase, event.chain, event.kind]);
                if (event.type === 'bowlingThrow')
                    this.#bowl.throws.push([
                        this.#sim.tick,
                        event.kind,
                        Math.round(event.spin * 100) / 100,
                        Math.round(Math.hypot(event.vx, event.vy)),
                    ]);
                if (event.type === 'heroBowlDash')
                    this.#bowl.dashes.push([this.#sim.tick, event.bursts, event.chain]);
                if (event.type === 'bowlingPickup')
                    this.#bowl.pickups.push([this.#sim.tick, event.chain]);
                if (event.type === 'bowlingHit' || event.type === 'bowlingChain') {
                    this.#bowl.hits++;
                    this.#bowl.damage += event.damage;
                }
            }
            if (event.type === 'heroAuraHeal' && event.sourceId === heroId) {
                this.#aura.heal.count++;
                this.#aura.heal.allies += event.healed.length;
                this.#aura.heal.amount += event.healed.reduce((sum, h) => sum + h.heal, 0);
            }
        });
        // The aura's targets during the step just run (refreshed at its start), then the hits allies (side 0
        // soldiers) took in it, split by whether the aura held them.
        const ids = hero?.alive ? (hero.heroAura?.allyIds ?? []) : [];
        const auraIds = new Set(ids);
        for (const event of this.#sim.events) {
            if (event.type !== 'hit' || event.side !== 0 || event.isBuilding) continue;
            if (event.targetId === heroId) continue;
            const bucket = this.#aura.hits[auraIds.has(event.targetId) ? 'buffed' : 'other'];
            bucket[event.amount] = (bucket[event.amount] ?? 0) + 1;
        }
        this.#aura.targets = ids.length;
        this.#bowl.maxGauge = Math.max(this.#bowl.maxGauge, hero?.heroBowl?.gauge ?? 0);
        this.#aura.maxTargets = Math.max(this.#aura.maxTargets, ids.length);
        if (ids.length) this.#aura.firstTick ??= this.#sim.tick;
        for (const u of this.#sim.units) {
            if (!u.alive || u.side !== 0 || u === hero) continue;
            const buffed = auraIds.has(u.id) ? 'buffed' : 'other';
            const attack = this.#sim.auraAttackSpeedPct(u);
            this.#aura.attackPct[attack] = (this.#aura.attackPct[attack] ?? 0) + 1;
            const pct = this.#sim.timedModifierPct(u, 'movePct');
            this.#aura.movePct[pct] = (this.#aura.movePct[pct] ?? 0) + 1;
            const from = this.#stepFrom.get(u.id);
            const moved = from ? Math.hypot(u.x - from.x, u.y - from.y) : 0;
            if (moved > 0.5) {
                this.#aura.step[buffed][0] += moved;
                this.#aura.step[buffed][1]++;
            }
            this.#stepFrom.set(u.id, { x: u.x, y: u.y });
        }
        this.#sim.events.forEach((event, i) => {
            if (event.type !== 'fruitProjectileHit' || !this.#bounceIds.has(event.projectileId))
                return;
            this.#effects.bounce.hits++;
            for (let k = i - 1; k >= 0; k--) {
                const before = this.#sim.events[k];
                if (before.type === 'death' && before.id === event.targetId)
                    this.#effects.bounce.kills++;
                if (before.type === 'hit' && before.targetId === event.targetId) {
                    this.#effects.bounce.damage += before.amount;
                    break;
                }
            }
        });
        if (hero) {
            for (const shot of hero.fruitAttack?.projectiles ?? [])
                if (shot.mode === 'ultimate') this.#ultimateShots.add(shot.id);
            const use = () => this.#ultimate.uses[this.#ultimate.uses.length - 1];
            this.#sim.events.forEach((event, i) => {
                if (event.sourceId !== heroId) return;
                if (event.type === 'heroUltimate')
                    this.#ultimate.uses.push({
                        tick: this.#sim.tick,
                        kind: event.kind,
                        level: event.level,
                        count: event.count,
                        hits: 0,
                        damage: 0,
                        buildingHits: 0,
                        buildingDamage: 0,
                    });
                const current = use();
                if (!current) return;
                if (event.type === 'heroRollLand') {
                    current.hits += event.hits;
                    current.damage += this.#areaDamage(i, event.hits, heroId);
                } else if (event.type === 'heroRollHit' && event.mode === 'siege') {
                    current.hits++;
                    current.damage += event.dealt;
                } else if (event.type === 'heroRollBuildingHit' && event.mode === 'siege') {
                    current.buildingHits++;
                    current.buildingDamage += event.dealt;
                    current.building = event.building;
                } else if (
                    event.type === 'fruitProjectileHit' &&
                    this.#ultimateShots.has(event.projectileId)
                ) {
                    current.hits++;
                    current.damage += this.#hitBefore(i, event.targetId);
                } else if (event.type === 'fruitBerryLand' && event.mode === 'ultimate') {
                    current.hits += event.hits;
                    current.damage += this.#areaDamage(i, event.hits, heroId);
                }
            });
            // Awakening: the body, the basics before each sweep, the boomerangs per nth throw, the lobbed share.
            this.#awaken.bodyRadius = Math.round(this.#sim.unitRadius(hero) * 100) / 100;
            if (hero.spinAttackBasicHits !== undefined) {
                if (hero.spinAttackBasicHits > this.#lastBasicHits)
                    this.#basicHits += hero.spinAttackBasicHits - this.#lastBasicHits;
                if (hero.spinAttack?.startTick === this.#sim.tick) {
                    this.#awaken.sweeps.push(this.#basicHits);
                    this.#basicHits = 0;
                }
                this.#lastBasicHits = hero.spinAttackBasicHits;
            }
            let passive = 0,
                basic = 0,
                lobbed = 0;
            for (const shot of hero.fruitAttack?.projectiles ?? []) {
                if (shot.startTick !== this.#sim.tick) continue;
                if (shot.kind === 'boomerang' && shot.mode === 'passive') passive++;
                if (shot.kind === 'berry' && shot.mode === 'basic') basic++;
                if (shot.kind === 'berry' && shot.mode === 'passive') lobbed++;
            }
            // By the hero's level: boomerangs per nth throw, and [throws, throws with lobbed berries].
            const level = hero.heroGrowth?.level;
            if (passive) {
                const counts = (this.#awaken.passiveThrows[level] ??= {});
                counts[passive] = (counts[passive] ?? 0) + 1;
                if (this.#awaken.passiveTicks.length < 12)
                    this.#awaken.passiveTicks.push(this.#sim.tick);
            }
            if (basic) {
                const counts = (this.#awaken.throws[level] ??= [0, 0]);
                counts[0]++;
                if (lobbed) counts[1]++;
            }
        }
        if (!hero || !this.#strike || this.#strike.settled) return;
        if (this.#strike.from === undefined) {
            this.#strike.from = { x: hero.x, y: hero.y };
            this.#strike.spawn = Math.hypot(hero.x - this.#strike.x, hero.y - this.#strike.y);
            return;
        }
        // The retreat has settled once the hero neither rolls nor moves from an impulse.
        if (hero.alive && (hero.heroRoll || hero.impactMotion)) return;
        const base = this.#sim.buildings.find(
            (b) => b.side === 0 && BuildingDefinition.isMainBase(b.type),
        );
        const dx = hero.x - this.#strike.from.x,
            dy = hero.y - this.#strike.from.y;
        this.#strike.settled = {
            tick: this.#sim.tick,
            distance: Math.hypot(dx, dy),
            home:
                (dx * (base.x - this.#strike.from.x) + dy * (base.y - this.#strike.from.y)) /
                Math.hypot(base.x - this.#strike.from.x, base.y - this.#strike.from.y),
        };
    }
    state() {
        const slot = this.#sim.heroes[0][this.#type];
        const round = (v) => Math.round(v * 10) / 10;
        return {
            mode: slot?.mode ?? 'docked',
            landings: this.#landings,
            strike: this.#strike && {
                tick: this.#strike.tick,
                hits: this.#strike.hits,
                perBlast: this.#strike.perBlast,
                damage: this.#strike.damage,
                shellHits: this.#shellHits,
                spawn: round(this.#strike.spawn),
                retreat: this.#strike.settled && {
                    tick: this.#strike.settled.tick,
                    distance: round(this.#strike.settled.distance),
                    home: round(this.#strike.settled.home),
                },
            },
            growth:
                this.#sim.unitById.get(slot?.unitId)?.heroGrowth ??
                this.#sim.heroGrowth[0][this.#type],
            levelUps: this.#levelUps,
            hp: this.#sim.unitById.get(slot?.unitId)?.hp ?? null,
            // The body's full health and attack at its level (HeroGrowth), and its hits by amount.
            maxHp: this.#sim.unitById.get(slot?.unitId)?.maxHp ?? null,
            atk: (() => {
                const hero = this.#sim.unitById.get(slot?.unitId);
                return hero?.heroGrowth ? HeroGrowth.atk(hero) : null;
            })(),
            hits: this.#hits,
            killEffects: this.#effects,
            ultimate: {
                ...this.#ultimate,
                // Ticks from one use to the next (the internal recharge).
                gaps: this.#ultimate.uses
                    .slice(1)
                    .map((u, i) => u.tick - this.#ultimate.uses[i].tick),
            },
            awaken: {
                ...this.#awaken,
                spinRhythm: (() => {
                    const hero = this.#sim.unitById.get(slot?.unitId);
                    return hero ? (HeroGrowth.spec(hero, 'spinAttack')?.rhythm ?? null) : null;
                })(),
            },
            passive: this.#passive,
            ...(UnitDefinition.get(this.#type).bowlingAttack && { bowl: this.#bowl }),
            aura: {
                ...this.#aura,
                step: {
                    buffed: this.#aura.step.buffed[1]
                        ? round(this.#aura.step.buffed[0] / this.#aura.step.buffed[1])
                        : null,
                    other: this.#aura.step.other[1]
                        ? round(this.#aura.step.other[0] / this.#aura.step.other[1])
                        : null,
                },
            },
        };
    }
}

// Every knockback (`unit` and `ai-match` scenes), read by `state().knockback`: for each unit the first impulse that
// throws it (kind 'knockback'), as the change of its impact velocity (speed along the ground, lift), labelled by
// what gave it: 'blast' (self-destruct), 'spin', 'splash' (a basic attack's splash), 'heroRoll', 'heroLand' (a hero's
// hop landing or landing strike), 'leap', 'roll' (a rolling coconut, with the coconut's speed just before as `sourceSpeed`), 'shell' (a
// launch shell's landing), 'lob' (a lobbed ball), 'egg' (a lobbed ball's burst) or 'contact' (a flying body bumping
// into it). Then the highest point, the top ground speed it reached (later impulses add up),
// the first landing (`airTicks`, `airDist`), how far it travels from where it stood and how many ticks until it
// settles. `trace=1` adds each entry's side view per tick, [ground distance, height]. `outside()` is the most units
// (living or a flying corpse) seen outside the map at once.
export class KnockbackProbe {
    #sim;
    #trace;
    #outside;
    #entries;
    #previous;
    #sourceSpeed;
    #blasts;
    #eggs;
    #landings;
    #splashes;

    constructor(sim, trace = false) {
        this.#sim = sim;
        this.#trace = trace;
        this.#outside = 0;
        this.#entries = new Map();
        this.#previous = new Map();
        this.#sourceSpeed = new Map();
        this.#blasts = new Set();
        this.#eggs = new Set();
        this.#landings = new Set();
        this.#splashes = new Set();
    }
    #label(sourceId) {
        if (this.#blasts.has(sourceId)) return 'blast';
        if (this.#eggs.has(sourceId)) return 'egg';
        if (this.#landings.has(sourceId)) return 'heroLand';
        if (this.#splashes.has(sourceId)) return 'splash';
        const source = this.#sim.units.find((o) => o.id === sourceId);
        if (source) {
            const d = UnitDefinition.get(source.type);
            if (source.heroRoll) return 'heroRoll';
            if (d?.rolling) return 'roll';
            if (d?.spinAttack) return 'spin';
            if (d?.leapAttack) return 'leap';
            return 'contact';
        }
        if (this.#sim.projectiles.some((p) => p.id === sourceId) || /^p\d+$/.test(String(sourceId)))
            return 'shell';
        if (String(sourceId).includes('|')) return 'lob';
        return 'other';
    }
    observe() {
        this.#blasts.clear();
        this.#eggs.clear();
        this.#landings.clear();
        this.#splashes.clear();
        for (const event of this.#sim.events)
            if (event.type === 'unitSelfDestruct') this.#blasts.add(event.sourceId);
            else if (event.type === 'unitLobExplosion') this.#eggs.add(event.projectileId);
            else if (event.type === 'heroRollLand' || event.type === 'heroLandingStrike')
                this.#landings.add(event.sourceId);
            else if (event.type === 'basicSplashImpact') this.#splashes.add(event.sourceId);
        for (const unit of this.#sim.units) {
            const m = unit.impactMotion,
                before = this.#previous.get(unit.id);
            if (!m) {
                this.#previous.delete(unit.id);
                continue;
            }
            let entry = this.#entries.get(unit.id);
            if (!entry && m.kind === 'knockback' && before?.startTick !== m.startTick) {
                const source = this.#sim.units.find((o) => o.id === m.sourceId);
                const kind = this.#label(m.sourceId);
                entry = {
                    source: kind,
                    sourceType: source?.type ?? null,
                    sourceSpeed:
                        kind === 'roll'
                            ? ScenarioCombatReadout.round(this.#sourceSpeed.get(m.sourceId) ?? 0)
                            : null,
                    target: unit.type,
                    mass: this.#sim.mass(unit),
                    tick: m.startTick,
                    x0: before?.x ?? unit.x,
                    y0: before?.y ?? unit.y,
                    speed: ScenarioCombatReadout.round(
                        Math.hypot(m.vxFP - (before?.vx ?? 0), m.vyFP - (before?.vy ?? 0)) / FP,
                    ),
                    lift: ScenarioCombatReadout.round((m.vzFP - (before?.vz ?? 0)) / FP),
                    peak: 0,
                    top: 0,
                    airTicks: null,
                    airDist: null,
                    dist: 0,
                    ticks: 0,
                    done: false,
                    ...(this.#trace ? { path: [] } : {}),
                };
                this.#entries.set(unit.id, entry);
            }
            if (entry && !entry.done) {
                const d = Math.hypot(unit.x - entry.x0, unit.y - entry.y0);
                entry.peak = Math.max(entry.peak, m.heightFP / FP);
                entry.top = Math.max(entry.top, Math.hypot(m.vxFP, m.vyFP) / FP);
                entry.dist = ScenarioCombatReadout.round(d);
                entry.ticks = this.#sim.tick - entry.tick;
                if (
                    entry.airTicks === null &&
                    this.#sim.tick > entry.tick &&
                    m.heightFP === 0 &&
                    m.vzFP <= 0
                ) {
                    entry.airTicks = entry.ticks;
                    entry.airDist = ScenarioCombatReadout.round(d);
                }
                if (this.#trace)
                    entry.path.push([
                        ScenarioCombatReadout.round(d),
                        ScenarioCombatReadout.round(m.heightFP / FP),
                    ]);
                if (
                    this.#sim.tick > entry.tick + 2 &&
                    m.heightFP === 0 &&
                    Math.hypot(m.vxFP, m.vyFP) < FP
                )
                    entry.done = true;
            }
            this.#previous.set(unit.id, {
                startTick: m.startTick,
                x: unit.x,
                y: unit.y,
                vx: m.vxFP,
                vy: m.vyFP,
                vz: m.vzFP,
            });
        }
        let out = 0;
        for (const unit of this.#sim.units)
            if (
                unit.x < 0 ||
                unit.y < 0 ||
                unit.x > this.#sim.world.width ||
                unit.y > this.#sim.world.height
            )
                out++;
        this.#outside = Math.max(this.#outside, out);
        for (const unit of this.#sim.units)
            if (UnitDefinition.get(unit.type)?.rolling && unit.impactMotion)
                this.#sourceSpeed.set(
                    unit.id,
                    Math.hypot(unit.impactMotion.vxFP, unit.impactMotion.vyFP) / FP,
                );
    }
    state() {
        return [...this.#entries.values()].map((e) => ({
            ...e,
            peak: ScenarioCombatReadout.round(e.peak),
            top: ScenarioCombatReadout.round(e.top),
            angle: ScenarioCombatReadout.round((Math.atan2(e.lift, e.speed) * 180) / Math.PI),
        }));
    }
    outside() {
        return this.#outside;
    }
}

// A fight in the `unit` scene, read by `state().fight`: the tick one side first has no live unit (with who is left
// and their health then), and every lobbed egg thrown (`unitLobLaunch`), every explosion (`unitLobExplosion`) and
// how many enemies each explosion hit (the area damage's own hit count). Eggs count until 20 ticks after the end.
// `throws`: thorn shots (thornAttack: chestnut, buckwheat) before the end, how many, and the first ones as [tick, thrower,
// gap] (gap: centre distance to the target minus both body radii when it left the hand). `taken`: the damage of each
// hit on a unit before the end, by the target's type, split by whether it was building then (`building`, an assigned
// project under way) or not (`other`), as { damage: hits }.
// `swings`: basic attack commits (the sim's attack timing) before the end, by the attacker's type, as the count and
// the ticks between one unit's consecutive commits (`gaps`, { ticks: count }).
// The events that mark a sustained attack's start, damage ticks and end (fight.beats); BEAT_LOG first ones kept.
const BEAT_EVENTS = [
        'spinStart',
        'spinPulse',
        'spinEnd',
        'unitBurstShot',
        'breathPulse',
        'chainPulse',
    ],
    BEAT_LOG = 24;

export class FightProbe {
    #sim;
    #lobs;
    #end;
    #dealt;
    #thrown;
    #landed;
    #throws;
    #taken;
    #swings;
    #lastSwing;
    #commitAttackTiming;
    #damage;
    #areaDamage;
    #beats;

    constructor(sim) {
        this.#sim = sim;
        this.#lobs = { thrown: 0, explosions: 0, hits: 0, empty: 0, log: [] };
        this.#end = null;
        this.#dealt = {};
        this.#thrown = new Set();
        this.#landed = new Map();
        this.#throws = { count: 0, first: [] };
        this.#taken = {};
        this.#swings = {};
        this.#lastSwing = new Map();
        this.#commitAttackTiming = this.#sim.commitAttackTiming.bind(this.#sim);
        this.#sim.commitAttackTiming = (unit, ...rest) => {
            const result = this.#commitAttackTiming(unit, ...rest);
            if (this.#end) return result;
            const byType = (this.#swings[unit.type] ??= { count: 0, gaps: {} }),
                last = this.#lastSwing.get(unit.id);
            byType.count++;
            if (last !== undefined)
                byType.gaps[this.#sim.tick - last] = (byType.gaps[this.#sim.tick - last] ?? 0) + 1;
            this.#lastSwing.set(unit.id, this.#sim.tick);
            return result;
        };
        this.#damage = this.#sim.applyDamage.bind(this.#sim);
        this.#sim.applyDamage = (side, type, target, building, amount, ...rest) => {
            const hpBefore = target.hp;
            const working =
                !building &&
                !!target.constructionWork &&
                !!this.#sim.constructionSite(target)?.construction;
            const result = this.#damage(side, type, target, building, amount, ...rest);
            if (!this.#end)
                this.#dealt[type] = (this.#dealt[type] ?? 0) + Math.max(0, hpBefore - target.hp);
            if (!this.#end && !building && hpBefore > target.hp) {
                const byType = (this.#taken[target.type] ??= { building: {}, other: {} }),
                    slot = byType[working ? 'building' : 'other'],
                    hit = hpBefore - target.hp;
                slot[hit] = (slot[hit] ?? 0) + 1;
            }
            return result;
        };
        this.#areaDamage = this.#sim.applyAreaDamage.bind(this.#sim);
        this.#sim.applyAreaDamage = (options) => {
            // The explosion event is the last one pushed just before its area damage.
            const blast = this.#sim.events.at(-1);
            const result = this.#areaDamage(options);
            if (
                blast?.type === 'unitLobExplosion' &&
                (!this.#end || this.#sim.tick <= this.#end.tick + 20)
            ) {
                this.#lobs.explosions++;
                this.#lobs.hits += result.hits;
                this.#lobs.log.push({
                    tick: this.#sim.tick,
                    hits: result.hits,
                    rolled: ScenarioCombatReadout.round(
                        Math.hypot(
                            blast.x - (this.#landed.get(blast.projectileId)?.x ?? blast.x),
                            blast.y - (this.#landed.get(blast.projectileId)?.y ?? blast.y),
                        ),
                    ),
                    nearest: ScenarioCombatReadout.round(
                        Math.min(
                            ...this.#sim.units
                                .filter((unit) => unit.alive && unit.side !== blast.side)
                                .map((unit) => Math.hypot(unit.x - blast.x, unit.y - blast.y)),
                        ),
                    ),
                });
                if (!result.hits) this.#lobs.empty++;
            }
            return result;
        };
        this.#beats = Object.fromEntries(
            BEAT_EVENTS.map((type) => [type, { count: 0, first: [] }]),
        );
    }
    #tally() {
        return [0, 1].map((side) => {
            const live = this.#sim.units.filter((unit) => unit.alive && unit.side === side);
            return { alive: live.length, hp: live.reduce((sum, unit) => sum + unit.hp, 0) };
        });
    }
    observe() {
        if (!this.#end)
            for (const event of this.#sim.events) {
                if (event.type !== 'unitThornLaunch') continue;
                this.#throws.count++;
                if (this.#throws.first.length >= BEAT_LOG) continue;
                const shot = this.#sim.unitThornProjectiles.find(
                        (entry) => entry.id === event.projectileId,
                    ),
                    source = this.#sim.unitById.get(event.sourceId),
                    target =
                        shot &&
                        (shot.targetIsBuilding
                            ? this.#sim.buildingById.get(shot.targetId)
                            : this.#sim.unitById.get(shot.targetId));
                this.#throws.first.push([
                    this.#sim.tick,
                    event.sourceId,
                    source && target && !shot.targetIsBuilding
                        ? ScenarioCombatReadout.round(
                              Math.hypot(target.x - source.x, target.y - source.y) -
                                  this.#sim.unitRadius(source) -
                                  this.#sim.unitRadius(target),
                          )
                        : null,
                ]);
            }
        if (!this.#end)
            for (const event of this.#sim.events) {
                const beat = this.#beats[event.type];
                if (!beat) continue;
                beat.count++;
                if (beat.first.length < BEAT_LOG)
                    beat.first.push(
                        event.hits === undefined ? this.#sim.tick : [this.#sim.tick, event.hits],
                    );
            }
        for (const event of this.#sim.events)
            if (event.type === 'unitLobLand') this.#landed.set(event.projectileId, event);
        if (!this.#end)
            for (const event of this.#sim.events)
                if (event.type === 'unitLobLaunch' && !this.#thrown.has(event.projectileId)) {
                    this.#thrown.add(event.projectileId);
                    this.#lobs.thrown++;
                }
        if (this.#end) return;
        const sides = this.#tally();
        if (sides.some((side) => !side.alive))
            this.#end = { tick: this.#sim.tick, host: sides[0], guest: sides[1] };
    }
    state() {
        const now = this.#tally();
        return {
            end: this.#end,
            dealt: this.#dealt,
            beats: this.#beats,
            throws: this.#throws,
            taken: this.#taken,
            swings: this.#swings,
            now: { host: now[0], guest: now[1] },
            lobs: {
                ...this.#lobs,
                hitsPerExplosion: this.#lobs.explosions
                    ? ScenarioCombatReadout.round(this.#lobs.hits / this.#lobs.explosions)
                    : null,
                hitsPerThrown: this.#lobs.thrown
                    ? ScenarioCombatReadout.round(this.#lobs.hits / this.#lobs.thrown)
                    : null,
            },
        };
    }
}

// Cannon riders' own shells (`unit` scene), read by `state().rider`: launches by flight (`fired`), on the same cannon
// the gaps from one enemy-bound rider shell's strike to the next enemy-bound launch (`gaps`: count, how many left
// before the shell ahead struck `early`, min and mean ticks), and at each strike the distance to the nearest live
// enemy unit (`strikeEnemyDistance` mean of enemy-bound shells, null when none).
export class RiderProbe {
    #sim;
    #fired;
    #shells;
    #lastStrike;
    #gaps;
    #distances;
    #early;

    constructor(sim) {
        this.#sim = sim;
        this.#fired = { enemy: 0, hop: 0, front: 0 };
        this.#shells = new Map();
        this.#lastStrike = new Map();
        this.#gaps = [];
        this.#distances = [];
        this.#early = 0;
    }
    observe() {
        for (const event of this.#sim.events) {
            if (event.type === 'launchFire') {
                const ride = this.#sim.projectiles.find((p) => p.id === event.projectileId)?.payload
                    ?.ride;
                if (!ride) continue;
                this.#fired[ride]++;
                this.#shells.set(event.projectileId, { cannonId: event.cannonId, ride });
                if (ride !== 'enemy') continue;
                const last = this.#lastStrike.get(event.cannonId);
                if (last?.pending) this.#early++;
                else if (last) this.#gaps.push(this.#sim.tick - last.tick);
                this.#lastStrike.set(event.cannonId, { tick: last?.tick ?? null, pending: true });
            } else if (event.type === 'launchImpact') {
                const shell = this.#shells.get(event.projectileId);
                if (shell?.ride !== 'enemy') continue;
                this.#lastStrike.set(shell.cannonId, { tick: this.#sim.tick, pending: false });
                let best = Infinity;
                for (const u of this.#sim.units)
                    if (u.alive && u.side !== event.side && (u.side === 0 || u.side === 1))
                        best = Math.min(best, Math.hypot(u.x - event.x, u.y - event.y));
                if (best < Infinity) this.#distances.push(best);
            }
        }
    }
    state() {
        return {
            fired: this.#fired,
            gaps: {
                count: this.#gaps.length,
                early: this.#early,
                min: this.#gaps.length ? Math.min(...this.#gaps) : null,
                mean: this.#gaps.length
                    ? ScenarioCombatReadout.round(
                          this.#gaps.reduce((a, b) => a + b, 0) / this.#gaps.length,
                      )
                    : null,
            },
            strikeEnemyDistance: this.#distances.length
                ? ScenarioCombatReadout.round(
                      this.#distances.reduce((a, b) => a + b, 0) / this.#distances.length,
                  )
                : null,
        };
    }
}

// Flying units (`unit` and `ai-match` scenes, units whose Definition has `flight`), read by `state().flight`: how many
// took off and landed, the first and last landing tick and the mean distance from a landing to the nearest live
// enemy (unit or building) then, how many landed on a wall, cliff or building (`landedBlocked`) and how many had to
// fly on to open ground first because the spot was blocked (`movedToOpen`), how many took off
// again after landing (`reflights`, 0 by the rule), how many died in
// the air, and every hit and push tried on a unit while it flew, by the source type: `air` the damage that reached it
// (anti-air only), `blocked` the hits that did not, `pushes` the impulses tried (all refused). `exposure` is how often
// a flyer was where a ground effect would have reached it: `area` (area damage) and `knockback` (area throws) count
// flyers inside the circle when it went off, `inRange` unit-ticks inside an enemy's attack reach, `under` unit-ticks
// overlapping a rolling enemy body, all by the enemy's type. `firstBuildingHit` is
// the tick any unit first damaged a building (a squad's arrival at the enemy base, flying or walking alike).
// `longestAir` is the longest time (s) any flyer has spent in the air so far, finished or not; `longAir` how many
// flyers have been up longer than LONG_AIR_SECONDS and `stuckAir` how many have hung in place in the air for
// STUCK_AIR_SECONDS (both 0 by the rule: a flyer lands on reaching its goal). `airNearest` is the mean distance from
// each flyer in the air to the nearest other flyer of its side now, `airNearestMin` the smallest such mean over the
// run while two or more flew (how tight the flock ever got).
const LONG_AIR_SECONDS = 30,
    STUCK_AIR_SECONDS = 2;

export class FlightProbe {
    #sim;
    #flying;
    #upSince;
    #still;
    #stuck;
    #long;
    #landedIds;
    #movedToOpen;
    #air;
    #blocked;
    #pushes;
    #takeoffs;
    #reflights;
    #airDeaths;
    #firstBuildingHit;
    #longestTicks;
    #airNearest;
    #airNearestMin;
    #landings;
    #damage;
    #motion;
    #impulse;
    #exposure;
    #areaDamage;
    #area;

    constructor(sim) {
        const probeOwner = this;
        this.#sim = sim;
        this.#flying = new Set();
        this.#upSince = new Map();
        this.#still = new Map();
        this.#stuck = new Set();
        this.#long = new Set();
        this.#landedIds = new Set();
        this.#movedToOpen = new Set();
        this.#air = {};
        this.#blocked = {};
        this.#pushes = { tried: 0 };
        this.#takeoffs = 0;
        this.#reflights = 0;
        this.#airDeaths = 0;
        this.#firstBuildingHit = null;
        this.#longestTicks = 0;
        this.#airNearest = null;
        this.#airNearestMin = null;
        this.#landings = [];
        this.#damage = probeOwner.#sim.applyDamage.bind(probeOwner.#sim);
        probeOwner.#sim.applyDamage = (side, type, target, building, amount, ...rest) => {
            const inAir = !building && UnitFlight.airborne(target),
                hpBefore = target.hp;
            const result = probeOwner.#damage(side, type, target, building, amount, ...rest);
            const dealt = Math.max(0, hpBefore - target.hp);
            if (inAir) {
                if (dealt > 0) probeOwner.#air[type] = (probeOwner.#air[type] ?? 0) + dealt;
                else probeOwner.#blocked[type] = (probeOwner.#blocked[type] ?? 0) + 1;
            }
            if (
                building &&
                dealt > 0 &&
                probeOwner.#firstBuildingHit === null &&
                UnitDefinition.get(type)
            )
                probeOwner.#firstBuildingHit = probeOwner.#sim.tick;
            return result;
        };
        this.#motion = probeOwner.#sim.navigation.motion;
        this.#impulse = probeOwner.#motion.applyImpulse.bind(probeOwner.#motion);
        probeOwner.#motion.applyImpulse = (u, ...rest) => {
            if (UnitFlight.airborne(u)) probeOwner.#pushes.tried++;
            return probeOwner.#impulse(u, ...rest);
        };
        this.#exposure = { area: {}, knockback: {}, inRange: {}, under: {} };
        this.#areaDamage = probeOwner.#sim.applyAreaDamage.bind(probeOwner.#sim);
        probeOwner.#sim.applyAreaDamage = (options) => {
            const count = probeOwner.#reached(
                options.sourceSide,
                options.x,
                options.y,
                options.radius,
            );
            if (count)
                probeOwner.#exposure.area[options.sourceType] =
                    (probeOwner.#exposure.area[options.sourceType] ?? 0) + count;
            return probeOwner.#areaDamage(options);
        };
        this.#area = Knockback.area;
        Knockback.area = function (target, options) {
            if (target === probeOwner.#sim) {
                const count = probeOwner.#reached(
                        options.side,
                        options.x,
                        options.y,
                        options.radius,
                    ),
                    source =
                        probeOwner.#sim.units.find((u) => u.id === options.sourceId)?.type ??
                        'shell';
                if (count)
                    probeOwner.#exposure.knockback[source] =
                        (probeOwner.#exposure.knockback[source] ?? 0) + count;
            }
            return probeOwner.#area.call(this, target, options);
        };
    }
    #reached(side, x, y, radius) {
        let count = 0;
        for (const u of this.#sim.units)
            if (
                u.alive &&
                u.side !== side &&
                UnitFlight.airborne(u) &&
                Math.hypot(u.x - x, u.y - y) <= radius + this.#sim.unitRadius(u)
            )
                count++;
        return count;
    }
    #nearestEnemy(event) {
        let best = Infinity;
        for (const u of this.#sim.units)
            if (u.alive && u.side !== event.side && (u.side === 0 || u.side === 1))
                best = Math.min(best, Math.hypot(u.x - event.x, u.y - event.y));
        for (const b of this.#sim.buildings)
            if (b.alive !== false && b.side !== event.side && (b.side === 0 || b.side === 1))
                best = Math.min(best, Math.hypot(b.x - event.x, b.y - event.y));
        return best;
    }
    observe() {
        for (const event of this.#sim.events)
            if (event.type === 'flightLand')
                this.#landings.push({
                    tick: this.#sim.tick,
                    enemy: this.#nearestEnemy(event),
                    // Landed on a wall, cliff or building (0 by the rule: it moves to open ground first).
                    blocked: ScenarioCombatReadout.embeddedAt(
                        this.#sim,
                        event.x,
                        event.y,
                        event.sourceId,
                    ),
                });
        for (const u of this.#sim.units) {
            if (!UnitDefinition.get(u.type)?.flight) continue;
            const now = UnitFlight.airborne(u);
            if (u.flight.phase === 'alight') this.#movedToOpen.add(u.id);
            // Unit-ticks a flyer spent inside a live enemy's attack reach, or under a rolling enemy body.
            if (now && u.alive)
                for (const e of this.#sim.units) {
                    if (!e.alive || e.side === u.side || UnitFlight.airborne(e)) continue;
                    const d = Math.hypot(e.x - u.x, e.y - u.y),
                        radii = this.#sim.unitRadius(e) + this.#sim.unitRadius(u);
                    if (d <= this.#sim.basicAttackRange(e) + radii)
                        this.#exposure.inRange[e.type] = (this.#exposure.inRange[e.type] ?? 0) + 1;
                    if (d < radii && (e.rolling || e.heroRoll))
                        this.#exposure.under[e.type] = (this.#exposure.under[e.type] ?? 0) + 1;
                }
            if (now && !this.#flying.has(u.id)) {
                this.#takeoffs++;
                if (this.#landedIds.has(u.id)) this.#reflights++;
                this.#flying.add(u.id);
                this.#upSince.set(u.id, this.#sim.tick);
                this.#still.set(u.id, { fx: u.fx, fy: u.fy, tick: this.#sim.tick });
            } else if (!now && this.#flying.has(u.id)) {
                this.#flying.delete(u.id);
                this.#landedIds.add(u.id);
                if (!u.alive) this.#airDeaths++;
            }
            if (now) {
                const up = this.#sim.tick - this.#upSince.get(u.id),
                    rest = this.#still.get(u.id);
                this.#longestTicks = Math.max(this.#longestTicks, up);
                if (up > LONG_AIR_SECONDS * this.#sim.tps) this.#long.add(u.id);
                if (rest.fx !== u.fx || rest.fy !== u.fy) {
                    rest.fx = u.fx;
                    rest.fy = u.fy;
                    rest.tick = this.#sim.tick;
                } else if (this.#sim.tick - rest.tick >= STUCK_AIR_SECONDS * this.#sim.tps)
                    this.#stuck.add(u.id);
            }
        }
        let sum = 0,
            count = 0;
        for (const u of this.#sim.units) {
            if (!u.alive || !UnitFlight.airborne(u)) continue;
            let best = Infinity;
            for (const o of this.#sim.units)
                if (o !== u && o.alive && o.side === u.side && UnitFlight.airborne(o))
                    best = Math.min(best, Math.hypot(o.x - u.x, o.y - u.y));
            if (best < Infinity) {
                sum += best;
                count++;
            }
        }
        this.#airNearest = count ? ScenarioCombatReadout.round(sum / count) : null;
        if (count >= 2)
            this.#airNearestMin = Math.min(this.#airNearestMin ?? Infinity, this.#airNearest);
    }
    state() {
        const ticks = this.#landings.map((l) => l.tick);
        return {
            takeoffs: this.#takeoffs,
            inAir: this.#flying.size,
            landed: this.#landings.length,
            firstLand: ticks.length ? Math.min(...ticks) : null,
            lastLand: ticks.length ? Math.max(...ticks) : null,
            landEnemyDistance: this.#landings.length
                ? ScenarioCombatReadout.round(
                      this.#landings.reduce((sum, l) => sum + l.enemy, 0) / this.#landings.length,
                  )
                : null,
            landedBlocked: this.#landings.filter((l) => l.blocked).length,
            movedToOpen: this.#movedToOpen.size,
            reflights: this.#reflights,
            airDeaths: this.#airDeaths,
            air: this.#air,
            blocked: this.#blocked,
            pushes: this.#pushes.tried,
            exposure: this.#exposure,
            firstBuildingHit: this.#firstBuildingHit,
            longestAir: ScenarioCombatReadout.round(this.#longestTicks / this.#sim.tps),
            longAir: this.#long.size,
            stuckAir: this.#stuck.size,
            airNearest: this.#airNearest,
            airNearestMin: this.#airNearestMin,
        };
    }
}

// Bowling balls (BowlingBall), the `bowling` scene's `state().bowling`: the throws ([tick, kind, direction in degrees
// (0 = +x, 90 = +y), spin]), the auto choices (`choices`: enemies its prediction swept, candidates rolled, enemies in
// reach), soldiers the balls struck by type (`hits`, `braced` of them dug in), passed-on strikes (`chains`, the deepest
// `chainDepth`), enemies that died of a ball or a passed-on strike by type (`kills`), distinct enemies struck either way
// (`reached`), how far those went from where they were struck by type (`flung`: [mean, max]), own soldiers struck (`allyHits`, 0 by the rule), flying enemies struck (`airHits`, 0 by the rule), the
// first 24 reflections ([tick, x, y, speed into the surface, building 0/1]), damage to buildings, the ticks balls
// stopped (`rests`), and the balls now ([id, mode, x, y, speed, spin left]).
export class BowlingProbe {
    #sim;
    #throws;
    #choices;
    #hits;
    #kills;
    #bounces;
    #rests;
    #reached;
    #flights;
    #braced;
    #chains;
    #chainDepth;
    #allyHits;
    #airHits;
    #buildingDamage;
    #seenTick;

    constructor(sim) {
        this.#sim = sim;
        this.#throws = [];
        this.#choices = [];
        this.#hits = {};
        this.#kills = {};
        this.#bounces = [];
        this.#rests = [];
        this.#reached = new Set();
        this.#flights = new Map();
        this.#braced = 0;
        this.#chains = 0;
        this.#chainDepth = 0;
        this.#allyHits = 0;
        this.#airHits = 0;
        this.#buildingDamage = 0;
        this.#seenTick = -1;
    }
    #struck(id, side) {
        const unit = this.#sim.unitById.get(id);
        if (!unit) return;
        if (unit.side === side) this.#allyHits++;
        if (UnitFlight.airborne(unit)) this.#airHits++;
        this.#reached.add(id);
        if (!this.#flights.has(id)) this.#flights.set(id, [unit.type, unit.x, unit.y, 0]);
    }
    #flung() {
        const out = {};
        for (const [type, , , far] of this.#flights.values()) {
            const entry = (out[type] ??= [0, 0, 0]);
            entry[0] += far;
            entry[1] = Math.max(entry[1], far);
            entry[2]++;
        }
        return Object.fromEntries(
            Object.entries(out).map(([type, [sum, max, n]]) => [
                type,
                [ScenarioCombatReadout.round(sum / n), ScenarioCombatReadout.round(max)],
            ]),
        );
    }
    recordChoice(choice) {
        this.#choices.push(choice);
    }
    observe() {
        if (this.#seenTick === this.#sim.tick) return;
        this.#seenTick = this.#sim.tick;
        for (const [id, flight] of this.#flights) {
            const unit = this.#sim.unitById.get(id);
            if (unit)
                flight[3] = Math.max(flight[3], Math.hypot(unit.x - flight[1], unit.y - flight[2]));
        }
        for (const e of this.#sim.events) {
            if (e.type === 'bowlingThrow')
                this.#throws.push([
                    this.#sim.tick,
                    e.kind,
                    ScenarioCombatReadout.round((Math.atan2(e.vy, e.vx) * 180) / Math.PI),
                    e.spin,
                ]);
            else if (e.type === 'bowlingHit') {
                this.#struck(e.targetId, e.side);
                const type = this.#sim.unitById.get(e.targetId)?.type;
                this.#hits[type] = (this.#hits[type] ?? 0) + 1;
                if (e.braced) this.#braced++;
            } else if (e.type === 'bowlingChain') {
                this.#struck(e.targetId, e.side);
                this.#chains++;
                this.#chainDepth = Math.max(this.#chainDepth, e.depth);
            } else if (e.type === 'bowlingBounce') {
                if (this.#bounces.length < 24)
                    this.#bounces.push([
                        this.#sim.tick,
                        ScenarioCombatReadout.round(e.x),
                        ScenarioCombatReadout.round(e.y),
                        e.speed,
                        e.isBuilding ? 1 : 0,
                    ]);
            } else if (e.type === 'bowlingRest') this.#rests.push(this.#sim.tick);
            else if (e.type === 'death' && e.side === 1 && this.#reached.has(e.id))
                this.#kills[e.entity] = (this.#kills[e.entity] ?? 0) + 1;
            else if (e.type === 'hit' && e.isBuilding && e.sourceType === 'melon-ball')
                this.#buildingDamage += e.amount;
        }
    }
    state() {
        return {
            throws: this.#throws,
            choices: this.#choices,
            hits: this.#hits,
            braced: this.#braced,
            chains: this.#chains,
            chainDepth: this.#chainDepth,
            kills: this.#kills,
            reached: this.#reached.size,
            flung: this.#flung(),
            allyHits: this.#allyHits,
            airHits: this.#airHits,
            bounces: this.#bounces,
            buildingDamage: this.#buildingDamage,
            rests: this.#rests,
            balls: (this.#sim.bowling?.balls ?? []).map((ball) => [
                ball.id,
                ball.mode,
                ScenarioCombatReadout.round(ball.x),
                ScenarioCombatReadout.round(ball.y),
                ScenarioCombatReadout.round(Math.hypot(ball.vx, ball.vy)),
                ScenarioCombatReadout.round(BowlingBall.spinLevel(ball)),
            ]),
        };
    }
}

// Flame breathers (`unit`, `melee` and `ai-match` scenes when a card has `breathAttack`, the chili), read by
// `state().breath`. `pulses` burns and their unit hits per burn (`perPulse` mean·max), damage dealt to units and to
// buildings (`buildingPerPulse`: each building hit's amount), `activeTicks` unit-ticks breathing, `turnTicks` unit-ticks
// whose aim changed, `fullTurnTicks` those that turned by the full rate, `maxTurnPerTick` the largest turn in one tick
// (degrees), `moveWhileBreathing` the largest step a breathing unit took in one tick (pushes only: it does not
// walk), `firstPulse` the first burn's tick. `geometry` checks every burn against an independent test made with
// atan2 (the body circle against the 30° fan, the terrain line), at the moment the burn hits: `checked` enemies looked
// at, `misses` touching enemies not hit and `falseHits` hits not touching (both 0 by the rule), `edgeHits` hits whose
// body reaches less than 2 into the fan and `nearMisses` enemies within 2 outside it (how much of the edge a scene
// exercised), `blockedLine` hits through a wall, `shielded` enemies inside the fan but behind a wall or cliff (not hit). `allies` allied unit-ticks inside a burning fan (they never burn:
// `allyHits`), `airHits` hits on a flying unit (0). `kills` time from a target's first burn to its death, by type.
// `burns` is the sustained-attack rhythm (SustainedAttack): `count` breaths started, `ticksPerBurn` damage ticks in
// each finished breath, `tickOffsets` the first finished breath's damage ticks counted from its start, `cycleTicks`
// one unit's breath start to its next and `restTicks` its breath end to its next start; `coolingTicks` unit-ticks
// waiting out the cooldown. `pulses` counts only burns that hit something.
export class BreathProbe {
    // A breath probe only where a breathing card can appear, so other scenes keep their plain damage path.
    static forTypes(sim, types) {
        return types.some((type) => UnitDefinition.get(type)?.breathAttack)
            ? new BreathProbe(sim)
            : null;
    }

    #sim;
    #out;
    #burnStarts;
    #firstOffsets;
    #ticksPerBurn;
    #cycles;
    #rests;
    #offsets;
    #perPulse;
    #firstHit;
    #kills;
    #last;
    #pulse;
    #damage;

    constructor(sim) {
        this.#sim = sim;
        this.#out = {
            pulses: 0,
            unitHits: 0,
            dealt: { units: 0, buildings: 0 },
            buildingPerPulse: [],
            activeTicks: 0,
            turnTicks: 0,
            fullTurnTicks: 0,
            maxTurnPerTick: 0,
            moveWhileBreathing: 0,
            firstPulse: null,
            geometry: {
                checked: 0,
                misses: 0,
                falseHits: 0,
                edgeHits: 0,
                nearMisses: 0,
                blockedLine: 0,
                shielded: 0,
            },
            coolingTicks: 0,
            allies: 0,
            allyHits: 0,
            airHits: 0,
        };
        this.#burnStarts = 0;
        this.#firstOffsets = null;
        this.#ticksPerBurn = [];
        this.#cycles = [];
        this.#rests = [];
        this.#offsets = new Map();
        this.#perPulse = [];
        this.#firstHit = new Map();
        this.#kills = {};
        this.#last = new Map();
        this.#pulse = null;
        this.#damage = this.#sim.applyDamage.bind(this.#sim);
        this.#sim.applyDamage = (side, type, target, building, amount, sourceId, ...rest) => {
            // Only a breathing unit's burn (its launch shell's blast has the same type but a cannon as source).
            const spec = UnitDefinition.get(type)?.breathAttack,
                source = spec && this.#sim.unitById.get(sourceId);
            if (!source?.breath)
                return this.#damage(side, type, target, building, amount, sourceId, ...rest);
            if (this.#pulse?.key !== `${sourceId}|${this.#sim.tick}`) this.#open(source, spec);
            const hpBefore = target.hp;
            const result = this.#damage(side, type, target, building, amount, sourceId, ...rest);
            const dealt = Math.max(0, hpBefore - target.hp);
            if (building) {
                this.#out.dealt.buildings += dealt;
                this.#out.buildingPerPulse.push(dealt);
                return result;
            }
            this.#out.unitHits++;
            this.#out.dealt.units += dealt;
            this.#pulse.hit.add(target.id);
            if (target.side === side) this.#out.allyHits++;
            if (UnitFlight.airborne(target)) this.#out.airHits++;
            if (
                !this.#sim.world.terrain.field.polygonSegmentClear(
                    source.x,
                    source.y,
                    target.x,
                    target.y,
                    0,
                )
            )
                this.#out.geometry.blockedLine++;
            if (!this.#firstHit.has(target.id)) this.#firstHit.set(target.id, this.#sim.tick);
            if (target.hp <= 0 && hpBefore > 0)
                (this.#kills[target.type] ??= []).push(
                    this.#sim.tick - this.#firstHit.get(target.id),
                );
            return result;
        };
    }
    #burns(u, s, before) {
        if (!before) return;
        if (s.uses > before.uses) {
            this.#burnStarts++;
            if (before.uses > 0) {
                this.#cycles.push(s.startTick - before.startTick);
                this.#rests.push(s.startTick - before.endTick);
            }
            this.#offsets.set(u.id, s.ticks > before.ticks ? [0] : []);
            return;
        }
        const list = this.#offsets.get(u.id);
        if (s.ticks > before.ticks) list?.push(before.nextTick - s.startTick);
        // A breath ended (its time ran out or it was knocked down): its damage ticks are complete.
        if (before.active && !s.active && list) {
            this.#ticksPerBurn.push(list.length);
            this.#firstOffsets ??= [...list];
        }
    }
    #margin(source, spec, x, y, r) {
        const aim = Math.atan2(source.breath.aimY, source.breath.aimX),
            dx = x - source.x,
            dy = y - source.y,
            dist = Math.hypot(dx, dy),
            half = (spec.arcDegrees * Math.PI) / 360;
        let offset = Math.abs(
            Math.atan2(Math.sin(Math.atan2(dy, dx) - aim), Math.cos(Math.atan2(dy, dx) - aim)),
        );
        // The soldier's own flame length (campaign upgrade longBreath).
        const length = UnitBreathAttack.length(source, spec);
        if (offset <= half) return dist - length - r;
        offset -= half;
        if (offset >= Math.PI / 2) return dist - r;
        const along = dist * Math.cos(offset),
            across = dist * Math.sin(offset);
        return (along <= length ? across : Math.hypot(along - length, across)) - r;
    }
    #finish() {
        if (!this.#pulse) return;
        for (const [id, m] of this.#pulse.expected) {
            if (this.#pulse.hit.has(id)) continue;
            if (m <= 0) this.#out.geometry.misses++;
            else if (m < 2) this.#out.geometry.nearMisses++;
        }
        for (const id of this.#pulse.hit) {
            const m = this.#pulse.expected.get(id);
            if (m === undefined || m > 0) this.#out.geometry.falseHits++;
            else if (m > -2) this.#out.geometry.edgeHits++;
        }
        this.#perPulse.push(this.#pulse.hit.size);
        this.#pulse = null;
    }
    #open(source, spec) {
        this.#finish();
        this.#out.pulses++;
        this.#out.firstPulse ??= this.#sim.tick;
        this.#pulse = {
            key: `${source.id}|${this.#sim.tick}`,
            expected: new Map(),
            hit: new Set(),
        };
        const clear = (u) =>
            this.#sim.world.terrain.field.polygonSegmentClear(source.x, source.y, u.x, u.y, 0);
        for (const u of this.#sim.units) {
            if (!u.alive || u === source || UnitFlight.airborne(u)) continue;
            const m = this.#margin(source, spec, u.x, u.y, this.#sim.unitRadius(u));
            if (u.side === source.side) {
                if (m <= 0 && clear(u)) this.#out.allies++;
                continue;
            }
            this.#out.geometry.checked++;
            if (m >= 2) continue;
            if (clear(u)) this.#pulse.expected.set(u.id, m);
            else if (m <= 0) this.#out.geometry.shielded++;
        }
    }
    observe() {
        this.#finish();
        for (const u of this.#sim.units) {
            if (!u.alive || !u.breath) continue;
            const before = this.#last.get(u.id),
                s = u.sustain;
            this.#burns(u, s, before);
            if (!s.active && this.#sim.tick < s.readyTick) this.#out.coolingTicks++;
            if (s.active) {
                this.#out.activeTicks++;
                if (before?.active)
                    this.#out.moveWhileBreathing = Math.max(
                        this.#out.moveWhileBreathing,
                        ScenarioCombatReadout.round(Math.hypot(u.x - before.x, u.y - before.y)),
                    );
            }
            if (before && (before.aimX !== u.breath.aimX || before.aimY !== u.breath.aimY)) {
                const turned =
                    (Math.abs(
                        Math.atan2(
                            before.aimX * u.breath.aimY - before.aimY * u.breath.aimX,
                            before.aimX * u.breath.aimX + before.aimY * u.breath.aimY,
                        ),
                    ) *
                        180) /
                    Math.PI;
                this.#out.turnTicks++;
                this.#out.maxTurnPerTick = Math.max(
                    this.#out.maxTurnPerTick,
                    ScenarioCombatReadout.round(turned),
                );
                // A tick turned by the full rate (the aim was still swinging toward its goal).
                if (
                    turned >=
                    (0.99 * UnitDefinition.get(u.type).breathAttack.turnDegreesPerSecond) /
                        this.#sim.tps
                )
                    this.#out.fullTurnTicks++;
            }
            this.#last.set(u.id, {
                x: u.x,
                y: u.y,
                aimX: u.breath.aimX,
                aimY: u.breath.aimY,
                active: s.active,
                uses: s.uses,
                ticks: s.ticks,
                nextTick: s.nextTick,
                startTick: s.startTick,
                endTick: s.endTick,
            });
        }
    }
    state() {
        this.#finish();
        const summary = (values) =>
            values.length
                ? {
                      count: values.length,
                      mean: ScenarioCombatReadout.round(
                          values.reduce((sum, v) => sum + v, 0) / values.length,
                      ),
                      min: Math.min(...values),
                      max: Math.max(...values),
                  }
                : null;
        return {
            ...this.#out,
            perPulse: summary(this.#perPulse),
            burns: {
                count: this.#burnStarts,
                ticksPerBurn: summary(this.#ticksPerBurn),
                tickOffsets: this.#firstOffsets,
                cycleTicks: summary(this.#cycles),
                restTicks: summary(this.#rests),
            },
            buildingPerPulse: summary(this.#out.buildingPerPulse),
            kills: Object.fromEntries(
                Object.entries(this.#kills).map(([type, ticks]) => [type, summary(ticks)]),
            ),
        };
    }
}

// Chain lightning (`unit`, `melee`, `launch` and `ai-match` scenes when a card has `chainAttack`, the cotton), read by
// `state().chain`. `burns` is the channel's sustained-attack rhythm as for the breath (`count` channels started,
// `ticksPerBurn` damage ticks in each finished channel, `tickOffsets` the first finished one's, `cycleTicks` start to
// start and `restTicks` end to next start per unit), `cuts` channels that ended early while knocked off their feet
// (with their damage ticks so far in `cutTicks`), `activeTicks`·`coolingTicks` unit-ticks channelling and cooling down,
// `moveWhileChannelling` the largest one-tick step of a channelling unit. `links` the unit-ticks of a channel by how
// many links it held (index 0..links), `maxLinks` the most held at once, `relinks` links made again after a cut
// (Unit.chain.relinks), `lostToDeath` links whose enemy died while held, `pulses` damage ticks and `perPulse` targets
// hit per damage tick (mean·max), `unitHits`·`airHits` (flying targets hit)·`buildingHits`, `dealt` units·buildings,
// `buildingPerPulse` each building hit's amount, `allyHits` (0 by the rule), `geometry` every held link against the
// rule at each damage tick: `firstOutOfReach` (first link past the attack reach) and `bounceTooFar` (a link farther
// than bounceRange from the one before), both 0 by the rule, and `bounceDistance` (mean·max of the bounces held).
export class ChainProbe {
    // A chain probe only where a chain card can appear, so other scenes keep their plain damage path.
    static forTypes(sim, types) {
        return types.some((type) => UnitDefinition.get(type)?.chainAttack)
            ? new ChainProbe(sim)
            : null;
    }

    #sim;
    #out;
    #linkTicks;
    #perPulse;
    #buildingPerPulse;
    #cutTicks;
    #bounces;
    #ticksPerBurn;
    #cycles;
    #rests;
    #last;
    #offsets;
    #burnStarts;
    #firstOffsets;
    #damage;

    constructor(sim) {
        this.#sim = sim;
        this.#out = {
            activeTicks: 0,
            coolingTicks: 0,
            moveWhileChannelling: 0,
            maxLinks: 0,
            lostToDeath: 0,
            pulses: 0,
            unitHits: 0,
            airHits: 0,
            buildingHits: 0,
            allyHits: 0,
            dealt: { units: 0, buildings: 0 },
            cuts: 0,
            geometry: { firstOutOfReach: 0, bounceTooFar: 0 },
        };
        this.#linkTicks = [];
        this.#perPulse = [];
        this.#buildingPerPulse = [];
        this.#cutTicks = [];
        this.#bounces = [];
        this.#ticksPerBurn = [];
        this.#cycles = [];
        this.#rests = [];
        this.#last = new Map();
        this.#offsets = new Map();
        this.#burnStarts = 0;
        this.#firstOffsets = null;
        this.#damage = this.#sim.applyDamage.bind(this.#sim);
        this.#sim.applyDamage = (side, type, target, building, amount, sourceId, ...rest) => {
            const source =
                UnitDefinition.get(type)?.chainAttack && this.#sim.unitById.get(sourceId);
            if (!source?.chain)
                return this.#damage(side, type, target, building, amount, sourceId, ...rest);
            const hpBefore = target.hp,
                air = !building && UnitFlight.airborne(target);
            const result = this.#damage(side, type, target, building, amount, sourceId, ...rest);
            const dealt = Math.max(0, hpBefore - target.hp);
            if (target.side === side) this.#out.allyHits++;
            if (building) {
                this.#out.buildingHits++;
                this.#out.dealt.buildings += dealt;
                this.#buildingPerPulse.push(dealt);
            } else {
                this.#out.unitHits++;
                this.#out.dealt.units += dealt;
                if (air) this.#out.airHits++;
            }
            return result;
        };
    }
    observe() {
        for (const event of this.#sim.events)
            if (event.type === 'chainPulse') {
                this.#out.pulses++;
                this.#perPulse.push(event.hits);
                // Every held link against the rule at this damage tick.
                const source = this.#sim.unitById.get(event.sourceId),
                    d = UnitDefinition.get(source.type);
                for (let k = 0; k < source.chain.count; k++) {
                    const e = UnitChainAttack.entity(this.#sim, source.chain, k);
                    if (!e) continue;
                    if (k === 0) {
                        const reach = this.#sim.interactionDistance(source, e, 'attack', d.range);
                        if (Math.hypot(e.x - source.x, e.y - source.y) > reach + 1e-6)
                            this.#out.geometry.firstOutOfReach++;
                        continue;
                    }
                    const from = UnitChainAttack.entity(this.#sim, source.chain, k - 1),
                        gap = Math.hypot(e.x - from.x, e.y - from.y);
                    this.#bounces.push(gap);
                    if (gap > d.chainAttack.bounceRange + 1e-6) this.#out.geometry.bounceTooFar++;
                }
            }
        for (const u of this.#sim.units) {
            if (!u.chain) continue;
            const s = u.sustain,
                before = this.#last.get(u.id);
            if (u.alive) {
                if (s.active) {
                    this.#out.activeTicks++;
                    this.#linkTicks[u.chain.count] = (this.#linkTicks[u.chain.count] ?? 0) + 1;
                    this.#out.maxLinks = Math.max(this.#out.maxLinks, u.chain.count);
                    if (before?.active)
                        this.#out.moveWhileChannelling = Math.max(
                            this.#out.moveWhileChannelling,
                            ScenarioCombatReadout.round(Math.hypot(u.x - before.x, u.y - before.y)),
                        );
                } else if (this.#sim.tick < s.readyTick) this.#out.coolingTicks++;
            }
            if (before) {
                // Links held last tick whose enemy has died since.
                for (const id of before.ids)
                    if (id && this.#sim.unitById.get(id)?.alive === false) this.#out.lostToDeath++;
                if (s.uses > before.uses) {
                    this.#burnStarts++;
                    if (before.uses > 0) {
                        this.#cycles.push(s.startTick - before.startTick);
                        this.#rests.push(s.startTick - before.endTick);
                    }
                    this.#offsets.set(u.id, s.ticks > before.ticks ? [0] : []);
                } else {
                    const list = this.#offsets.get(u.id);
                    if (s.ticks > before.ticks) list?.push(before.nextTick - s.startTick);
                    if (before.active && !s.active && list) {
                        // Knocked off its feet before its time ran out: a cut.
                        if (s.endTick < before.endTick) {
                            this.#out.cuts++;
                            this.#cutTicks.push(list.length);
                        } else {
                            this.#ticksPerBurn.push(list.length);
                            this.#firstOffsets ??= [...list];
                        }
                    }
                }
            }
            this.#last.set(u.id, {
                x: u.x,
                y: u.y,
                active: s.active,
                uses: s.uses,
                ticks: s.ticks,
                nextTick: s.nextTick,
                startTick: s.startTick,
                endTick: s.endTick,
                ids: u.alive && s.active ? u.chain.ids.slice(0, u.chain.count) : [],
            });
        }
    }
    state() {
        const summary = (values) =>
            values.length
                ? {
                      count: values.length,
                      mean: ScenarioCombatReadout.round(
                          values.reduce((sum, v) => sum + v, 0) / values.length,
                      ),
                      min: ScenarioCombatReadout.round(Math.min(...values)),
                      max: ScenarioCombatReadout.round(Math.max(...values)),
                  }
                : null;
        return {
            ...this.#out,
            relinks: this.#sim.units.reduce((sum, u) => sum + (u.chain?.relinks ?? 0), 0),
            links: Array.from(
                { length: this.#out.maxLinks + 1 },
                (_, k) => this.#linkTicks[k] ?? 0,
            ),
            perPulse: summary(this.#perPulse),
            buildingPerPulse: summary(this.#buildingPerPulse),
            cutTicks: this.#cutTicks,
            bounceDistance: summary(this.#bounces),
            burns: {
                count: this.#burnStarts,
                ticksPerBurn: summary(this.#ticksPerBurn),
                tickOffsets: this.#firstOffsets,
                cycleTicks: summary(this.#cycles),
                restTicks: summary(this.#rests),
            },
        };
    }
}
