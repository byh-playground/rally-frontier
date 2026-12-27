import { FP } from '../core/config.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { BlightBoss } from '../sim/blight-boss.js';
import { BlightField } from '../sim/blight-field.js';
import { Blight } from '../sim/blight.js';
import { UnitBreathAttack } from '../sim/capabilities/unit-breath-attack.js';
import { UnitChainAttack } from '../sim/capabilities/unit-chain-attack.js';
import { UnitFlight } from '../sim/capabilities/unit-flight.js';
import { HeroGrowth } from '../sim/hero-growth.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { SporeSac } from '../sim/spore-sac.js';
import { ScenarioCombatReadout } from './scenario-readout.js';

// The scene's boss (every scene with one, `boss`): its level, kills, kills left to its awakening, health and
// attack now, the tick it landed and its landing strike's hits, its automatic strikes ([tick, kind] each), its
// level-ups ([tick, level, kills]), the tick it was subdued, whether it is still alive (a subdued boss is), whether
// it is still blighted and the tick the blight left it, and the outcome: the first tick the match had a winner, the
// winner and why (`base-destroyed` for either main base; the boss is no goal). With an `advance` rule the state
// also has its `stance` and `call` (BlightBoss.view).
export class BossProbe {
    #landedTick;
    #strikeHits;
    #freedTick;
    #outcome;
    #seenTick;
    #ultimates;
    #levelUps;
    #modes;

    constructor() {
        this.#landedTick = null;
        this.#strikeHits = null;
        this.#freedTick = null;
        this.#outcome = null;
        this.#seenTick = -1;
        this.#ultimates = [];
        this.#levelUps = [];
        this.#modes = [];
    }
    observe(sim) {
        if (!sim.blightBoss || this.#seenTick === sim.tick) return;
        this.#seenTick = sim.tick;
        const type = sim.rules.campaign.boss.type;
        for (const event of sim.events) {
            if (event.side !== 1) continue;
            if (event.type === 'launchLand' && event.unit === type) this.#landedTick ??= sim.tick;
            else if (event.type === 'heroLandingStrike' && event.unit === type)
                this.#strikeHits ??= event.hits;
            else if (event.type === 'heroUltimate' && event.unit === type)
                this.#ultimates.push([sim.tick, event.kind]);
            else if (event.type === 'heroLevelUp' && event.heroType === type)
                this.#levelUps.push([sim.tick, event.level, event.kills]);
            else if (event.type === 'blightFreed' && event.unitType === type)
                this.#freedTick ??= sim.tick;
        }
        const declared = sim.rules.campaign.boss;
        if (!BlightBoss.field(declared.type)) {
            const mode = sim.heroes[Blight.ENEMY_SIDE][declared.type]?.mode ?? 'away';
            if (this.#modes.at(-1)?.[1] !== mode) this.#modes.push([sim.tick, mode]);
        }
        if (this.#outcome) return;
        const winner = sim.baseOutcome();
        if (winner) this.#outcome = { tick: sim.tick, winner, reason: 'base-destroyed' };
    }
    state(sim) {
        const unit = BlightBoss.unit(sim);
        return {
            modes: this.#modes,
            ...BlightBoss.view(sim),
            atk: unit?.heroGrowth ? HeroGrowth.atk(unit) : null,
            x: unit ? ScenarioCombatReadout.round(unit.x) : null,
            y: unit ? ScenarioCombatReadout.round(unit.y) : null,
            target: unit ? unit.target : null,
            alive: unit ? unit.alive : null,
            blighted: unit ? Blight.is(unit) : null,
            landedTick: this.#landedTick,
            strikeHits: this.#strikeHits,
            ultimates: this.#ultimates,
            levelUps: this.#levelUps,
            freedTick: this.#freedTick,
            outcome: this.#outcome,
        };
    }
}

// What a defence did (every scene with black cannons, fog arrivals or kept cannons, `defense`): the ticks the
// enemy's target changed (`switches`: [tick, cannon]) and was warned (`warns`), the black potatoes fired (`raised`) and shot out of the air (`shotDown`),
// the black cannons that stood up (`stood`: [tick, x, y, way]), the landings announced (`cannonWarns`), where the
// potatoes came down (`landed`), the share of ticks with two or more (`twoShare`), the ticks two shared a way
// (`sameWay`), the cannons broken by the player (`broken`) or wore away (`worn`),
// the potatoes killed before standing up (`seedsKilled`), the most black cannons at once counting those still coming
// (`most`), the shells the black cannons fired (`shells`), every enemy soldier that has appeared (`enemies`, by type
// `enemyTypes`), the fogs that arrived (`fogTicks`) and the cannon whose fall lost the stage (`lost`).
export class DefenseProbe {
    #known;
    #seeds;
    #standing;
    #switches;
    #warns;
    #stood;
    #cannonWarns;
    #landed;
    #fogTicks;
    #enemyTypes;
    #counts;
    #enemies;
    #both;
    #sameWay;
    #ticks;

    constructor() {
        this.#known = new Set();
        this.#seeds = new Map();
        this.#standing = new Set();
        this.#switches = [];
        this.#warns = [];
        this.#stood = [];
        this.#cannonWarns = [];
        this.#landed = [];
        this.#fogTicks = [];
        this.#enemyTypes = {};
        this.#counts = {
            raised: 0,
            shotDown: 0,
            broken: 0,
            worn: 0,
            seedsKilled: 0,
            most: 0,
            shells: 0,
        };
        this.#enemies = 0;
        this.#both = 0;
        this.#sameWay = 0;
        this.#ticks = 0;
    }
    observe(sim) {
        for (const event of sim.events)
            if (event.type === 'assaultSwitch') this.#switches.push([sim.tick, event.point]);
            else if (event.type === 'assaultWarn') this.#warns.push([sim.tick, event.point]);
            else if (event.type === 'fogArrive') this.#fogTicks.push(sim.tick);
            else if (event.type === 'blackCannonFired') this.#counts.raised++;
            else if (event.type === 'blackCannonShotDown') this.#counts.shotDown++;
            else if (event.type === 'blackCannonWarn')
                this.#cannonWarns.push([sim.tick, event.x, event.y, event.landTick]);
            else if (event.type === 'launchFire' && event.cannonType === 'black-cannon')
                this.#counts.shells++;
            else if (event.type === 'buildingDeath' && event.entity === 'black-cannon')
                this.#counts[event.killerSide === 0 ? 'broken' : 'worn']++;
        for (const unit of sim.units) {
            if (unit.side !== 1) continue;
            if (unit.rootsAs) {
                if (unit.alive && !this.#seeds.has(unit.id)) {
                    this.#seeds.set(unit.id, unit);
                    this.#landed.push([sim.tick, Math.round(unit.x), Math.round(unit.y)]);
                }
                continue;
            }
            if (this.#known.has(unit.id) || unit.practiceTarget) continue;
            this.#known.add(unit.id);
            this.#enemies++;
            this.#enemyTypes[unit.type] = (this.#enemyTypes[unit.type] || 0) + 1;
        }
        for (const building of sim.buildings)
            if (building.type === 'black-cannon' && !this.#standing.has(building.id)) {
                this.#standing.add(building.id);
                this.#stood.push([
                    sim.tick,
                    building.x,
                    building.y,
                    sim.rules.campaign.blackCannons.sites[building.rootSite].way,
                ]);
            }
        for (const [id, unit] of this.#seeds)
            if (!unit.alive) {
                // Gone without a cannon on its spot: killed while still growing.
                if (unit.hp <= 0) this.#counts.seedsKilled++;
                this.#seeds.delete(id);
            }
        const raisers = sim.blackCannon;
        if (raisers) {
            const sites = sim.rules.campaign.blackCannons.sites,
                ways = [...raisers.raising, ...raisers.standing].map((e) => sites[e.site].way);
            this.#counts.most = Math.max(this.#counts.most, raisers.owned);
            this.#ticks++;
            if (raisers.owned > 1) this.#both++;
            if (new Set(ways).size !== ways.length) this.#sameWay++;
        }
    }
    state(sim) {
        return {
            switches: this.#switches,
            warns: this.#warns,
            ...this.#counts,
            stood: this.#stood,
            cannonWarns: this.#cannonWarns,
            landed: this.#landed,
            // The share of the ticks with two or more, and the ticks two shared a direction (0 by the rule).
            twoShare: this.#ticks ? Math.round((this.#both / this.#ticks) * 100) / 100 : 0,
            sameWay: this.#sameWay,
            enemies: this.#enemies,
            enemyTypes: this.#enemyTypes,
            fogTicks: this.#fogTicks,
            lost: sim.campaignMission?.lostPoint ?? null,
        };
    }
}

// What the blight roots and their fields did (every scene where one has stood, `blightField`): the living roots now
// (`roots`), every field now (`patches`), how many roots stood in all (`stood`), the ticks a root was planted by a
// soldier (`planted`), broken (`broken`) and a dried field was gone (`gone`), each field's radius changes
// (`radiusLog`: id -> [tick, radius]), the field's hits: damage dealt (`dealt`), hits (`hits`), units hurt
// (`hurtUnits`), the most one unit lost (`mostOnOneUnit`), hits by the target's side (`hitsBySide`), on a flying unit
// (`airHits`) and on a building (`buildingHits`), 0 for the guest side, the air and buildings by the rule; who stands
// on a field now (`standing`: the host's ground units the field hurts `hurt`, the guest's it shelters `sheltered`,
// flying units of either side `flying`), the unit ticks the guest's soldiers were sheltered (`shelteredTicks`) and the
// hits on guest soldiers by amount, sheltered or not (`taken`).
export class BlightFieldProbe {
    #lost;
    #radiusLog;
    #planted;
    #broken;
    #gone;
    #hitsBySide;
    #taken;
    #dealt;
    #hits;
    #airHits;
    #buildingHits;
    #shelteredTicks;

    constructor() {
        this.#lost = new Map();
        this.#radiusLog = {};
        this.#planted = [];
        this.#broken = [];
        this.#gone = [];
        this.#hitsBySide = [0, 0];
        this.#taken = { sheltered: {}, open: {} };
        this.#dealt = 0;
        this.#hits = 0;
        this.#airHits = 0;
        this.#buildingHits = 0;
        this.#shelteredTicks = 0;
    }
    observe(sim) {
        const state = sim.blightField;
        if (!state) return;
        const ids = new Set(state.patches.map((patch) => patch.id));
        for (const id of Object.keys(this.#radiusLog))
            if (!ids.has(id) && !this.#gone.some(([, goneId]) => goneId === id))
                this.#gone.push([sim.tick, id]);
        for (const patch of state.patches) {
            const log = (this.#radiusLog[patch.id] ||= []);
            if (log.at(-1)?.[1] !== patch.radius) log.push([sim.tick, patch.radius]);
            if (patch.broken && !this.#broken.some(([, id]) => id === patch.id))
                this.#broken.push([sim.tick, patch.id]);
        }
        for (const unit of sim.units) if (BlightField.shelters(sim, unit)) this.#shelteredTicks++;
        for (const event of sim.events) {
            if (event.type === 'blightRootPlanted') this.#planted.push(sim.tick);
            if (event.type !== 'hit') continue;
            if (event.sourceId !== BlightField.SOURCE) {
                const target = !event.isBuilding && sim.unitById.get(event.targetId);
                if (!target || target.side !== Blight.ENEMY_SIDE) continue;
                const bucket = BlightField.at(sim, target.x, target.y)
                    ? this.#taken.sheltered
                    : this.#taken.open;
                bucket[event.amount] = (bucket[event.amount] || 0) + 1;
                continue;
            }
            this.#hits++;
            this.#dealt += event.amount;
            if (event.isBuilding) this.#buildingHits++;
            else {
                this.#hitsBySide[event.side]++;
                if (UnitFlight.airborne(sim.unitById.get(event.targetId))) this.#airHits++;
                this.#lost.set(
                    event.targetId,
                    (this.#lost.get(event.targetId) || 0) + event.amount,
                );
            }
        }
    }
    state(sim) {
        const standing = { hurt: 0, sheltered: 0, healing: 0, flying: 0 };
        for (const unit of sim.units) {
            if (!unit.alive || !BlightField.at(sim, unit.x, unit.y)) continue;
            if (UnitFlight.airborne(unit)) standing.flying++;
            else if (BlightField.harms(sim, unit)) standing.hurt++;
            else if (BlightField.shelters(sim, unit)) {
                standing.sheltered++;
                if (unit.hp < unit.maxHp) standing.healing++;
            }
        }
        return {
            roots: BlightField.livingRoots(sim),
            patches: BlightField.view(sim).patches,
            stood: Object.keys(this.#radiusLog).length,
            planted: this.#planted,
            broken: this.#broken,
            gone: this.#gone,
            radiusLog: this.#radiusLog,
            dealt: this.#dealt,
            hits: this.#hits,
            hurtUnits: this.#lost.size,
            mostOnOneUnit: Math.max(0, ...this.#lost.values()),
            hitsBySide: this.#hitsBySide,
            airHits: this.#airHits,
            buildingHits: this.#buildingHits,
            standing,
            shelteredTicks: this.#shelteredTicks,
            taken: this.#taken,
        };
    }
}

// The scene's spore sac (sporeSacDeclaration), or null. State (`sporeSac`): `sacs` (health, and the tick it was
// destroyed), `bound` (the captives: `total`, still bound `held`, `converted`, `dead`, and while they were bound the
// farthest any stood from where it began `moved` and the health they lost `damaged`, both 0 by the rule),
// `converted` (how many joined the host side, by type, the ticks it happened, and `residues`: how many still carried
// something of their old side at the end of that tick: the binding, the blight, a post, a job, a target, link,
// muzzle or cannon of the wrong side, a charge, a fuse or a leap; 0 expected), hits after that between a converted
// soldier and the host side in either direction (`allyHits`, 0 when none hurt the other), hits converted soldiers
// landed on the guest side (`convertedHits`), blighted guest units bound to no sac still alive (`unbound`) and the
// host heroes' kills (`heroKills`).
export class SporeSacProbe {
    #scene;
    #sim;
    #sac;
    #id;
    #x;
    #y;
    #side;
    #type;
    #maxHp;
    #start;
    #converted;
    #types;
    #ticks;
    #brokenTick;
    #moved;
    #residues;
    #allyHits;
    #convertedHits;
    #seenTick;
    static forScene(scene, sim) {
        const sac = sim.buildings.find((b) => BuildingDefinition.get(b.type).sporeSac);
        return sac ? new SporeSacProbe(scene, sim, sac) : null;
    }
    constructor(scene, sim, sac) {
        this.#scene = scene;
        this.#sim = sim;
        this.#sac = sac;
        ({
            id: this.#id,
            x: this.#x,
            y: this.#y,
            side: this.#side,
            type: this.#type,
            maxHp: this.#maxHp,
        } = this.#sac);
        this.#start = new Map(
            this.#sim.units
                .filter((unit) => unit.sporeSac === this.#id)
                .map((unit) => [unit.id, { x: unit.x, y: unit.y, hp: unit.hp, lost: 0 }]),
        );
        this.#converted = new Set();
        this.#types = {};
        this.#ticks = [];
        this.#brokenTick = null;
        this.#moved = 0;
        this.#residues = 0;
        this.#allyHits = 0;
        this.#convertedHits = 0;
        this.#seenTick = -1;
    }
    #residue(unit) {
        const ally = (entityId) => {
            const entity = this.#sim.unitById.get(entityId) ?? this.#sim.buildingById.get(entityId);
            return !!entity && entity.side === unit.side;
        };
        return (
            SporeSac.bound(unit) ||
            Blight.is(unit) ||
            unit.holdPost !== undefined ||
            unit.constructionWork !== null ||
            (unit.target !== null && ally(unit.target)) ||
            (unit.combat.attackWindupTargetId !== null && ally(unit.combat.attackWindupTargetId)) ||
            (unit.combat.burstAttack !== undefined && ally(unit.combat.burstAttack.targetId)) ||
            (unit.chain?.ids.some((linked) => linked !== null && ally(linked)) ?? false) ||
            (unit.stickyCling?.buildingId != null && ally(unit.stickyCling.buildingId)) ||
            (unit.cannonRide?.cannonId != null && !ally(unit.cannonRide.cannonId)) ||
            (unit.contactAttack ?? null) !== null ||
            (unit.leapAttack !== undefined && unit.leapAttack.phase !== 'ready')
        );
    }
    #observe() {
        if (this.#seenTick === this.#sim.tick) return;
        this.#seenTick = this.#sim.tick;
        for (const event of this.#sim.events) {
            if (event.type === 'buildingDeath' && event.entity === this.#type)
                this.#brokenTick = this.#sim.tick;
            else if (event.type === 'blightFreed' && this.#sim.unitById.get(event.id)?.side === 0) {
                this.#converted.add(event.id);
                if (this.#residue(this.#sim.unitById.get(event.id))) this.#residues++;
                this.#types[event.unitType] = (this.#types[event.unitType] || 0) + 1;
                if (this.#ticks.at(-1) !== this.#sim.tick) this.#ticks.push(this.#sim.tick);
            } else if (event.type === 'hit' && !event.isBuilding) {
                const fromConverted = this.#converted.has(event.sourceId),
                    toConverted = this.#converted.has(event.targetId);
                if ((fromConverted && event.side === 0) || (toConverted && event.sourceSide === 0))
                    this.#allyHits++;
                else if (fromConverted && event.side === 1) this.#convertedHits++;
            }
        }
        for (const [unitId, began] of this.#start) {
            const unit = this.#sim.unitById.get(unitId);
            if (!unit || !SporeSac.bound(unit)) continue;
            this.#moved = Math.max(this.#moved, Math.hypot(unit.x - began.x, unit.y - began.y));
            began.lost = Math.max(began.lost, began.hp - unit.hp);
        }
    }
    observe(...args) {
        return this.#observe(...args);
    }
    state() {
        this.#observe();
        const units = [...this.#start.keys()].map((unitId) => this.#sim.unitById.get(unitId));
        let damaged = 0;
        for (const began of this.#start.values()) damaged += began.lost;
        return {
            sacs: [
                {
                    id: this.#id,
                    x: this.#x,
                    y: this.#y,
                    hp: Math.max(0, this.#sim.buildingById.get(this.#id)?.hp ?? 0),
                    maxHp: this.#maxHp,
                    brokenTick: this.#brokenTick,
                },
            ],
            bound: {
                total: this.#start.size,
                held: units.filter((u) => u?.alive && SporeSac.bound(u)).length,
                converted: units.filter((u) => u?.alive && this.#converted.has(u.id)).length,
                dead: units.filter((u) => !u?.alive).length,
                moved: this.#moved,
                damaged,
            },
            converted: {
                count: this.#converted.size,
                types: this.#types,
                ticks: this.#ticks,
                residues: this.#residues,
            },
            allyHits: this.#allyHits,
            convertedHits: this.#convertedHits,
            unbound: this.#sim.units.filter(
                (u) => u.alive && u.side === this.#side && Blight.is(u) && !SporeSac.bound(u),
            ).length,
            // A hero's record is in its slot while it waits and on its body while it is out (HeroGrowth).
            heroKills: Object.fromEntries(
                Object.keys(this.#sim.heroGrowth[0]).map((hero) => [
                    hero,
                    (
                        this.#sim.heroGrowth[0][hero] ??
                        this.#sim.unitById.get(this.#sim.heroes[0][hero]?.unitId)?.heroGrowth
                    )?.kills ?? null,
                ]),
            ),
        };
    }
}

// What the blight did (every scene's `blight`): living blighted units per side and the units freed so far.
export class BlightProbe {
    #freed;

    constructor() {
        this.#freed = 0;
    }
    observe(sim) {
        for (const event of sim.events) if (event.type === 'blightFreed') this.#freed++;
    }
    state(sim) {
        return {
            blighted: [0, 1].map(
                (side) =>
                    sim.units.filter((unit) => unit.alive && unit.side === side && Blight.is(unit))
                        .length,
            ),
            freed: this.#freed,
        };
    }
}

// What the campaign upgrades did, counted from each step's events: hits a block swallowed (`blocked`) and the living
// soldiers still holding a per-soldier charge (`charged`), second landing shocks and the bodies they hit
// (`echoShocks`·`echoHits`), leap landings with their last radius and the soldiers they struck
// (`leapLandings`·`leapRadius`·`leapStruck`), and doubled first strikes (`firstStrikes`). `on` is the host side's upgrades.
// The nut cards: heavy thorns that hit and the damage they dealt (`heavyHits`·`heavyDamage`), the host side's
// shells fired (`shellsFired`), chains started, the
// soldiers they set running and the soldiers running now (`chains`·`chained`·`chaining`), shard bursts and the bodies
// they hit (`shardBursts`·`shardHits`), bounces the upgrade showed (`wallRebounds`) and, upgrade or not, the host
// side's rolling bodies' speed before and after each tick they touched a wall or building, first 8 (`wallBounces`:
// [tick, before, after]). `buildingDamage` is the host side's damage to buildings so far.
// The field cards: thrown eggs set off by touching an enemy (`contactBursts`), self-destruct bursts with the upgrade's
// damage (`bigPops`), the ticks the host side's forward cannons stood up, first 8
// (`cannonTicks`), the most host soldiers on the field at once (`fielded`), second thorns thrown (`followShots`) and
// the longest flame among the host side's living soldiers (`breathLength`, null without one).
// The wind cards: the fan's extra seeds and the ones that hit (`fanShots`·`fanHits`), the most links a living host
// soldier's chain can hold (`chainLinks`, null without one), the host side's landing shocks, the bodies they hit,
// the last one's damage radius and how many had the upgrade (`shocks`·`shockHits`·`shockRadius`·`heavyShocks`), and
// the host side's muzzle clings: how many began, each one's length in ticks (first 8) and the ticks an enemy cannon
// was held (`clings`·`clingLengths`·`clingTicks`). `flightSpeed` is the fastest flight speed among
// the host side's living fliers (UnitFlight.speed, null without one).
export class UpgradeProbe {
    #sim;
    #counts;
    #clingEnds;
    #rollSpeed;
    #step;

    constructor(sim) {
        this.#sim = sim;
        this.#counts = {
            blocked: 0,
            echoShocks: 0,
            echoHits: 0,
            leapLandings: 0,
            leapRadius: null,
            leapStruck: 0,
            firstStrikes: 0,
            heavyHits: 0,
            heavyDamage: 0,
            shellsFired: 0,
            chains: 0,
            chained: 0,
            shardBursts: 0,
            shardHits: 0,
            wallRebounds: 0,
            wallBounces: [],
            contactBursts: 0,
            bigPops: 0,
            cannonTicks: [],
            fielded: 0,
            followShots: 0,
            fanShots: 0,
            fanHits: 0,
            shocks: 0,
            shockHits: 0,
            shockRadius: null,
            heavyShocks: 0,
            clings: 0,
            clingLengths: [],
            clingTicks: 0,
        };
        this.#clingEnds = new Map();
        this.#rollSpeed = new Map();
        this.#step = this.#sim.step.bind(this.#sim);
        this.#sim.step = (...rest) => {
            const winner = this.#step(...rest);
            for (const u of this.#sim.units) {
                if (u.side !== 0 || !u.rolling) continue;
                const speed = this.#speedOf(u);
                if (
                    u.alive &&
                    u.rolling.wallTick === this.#sim.tick &&
                    this.#counts.wallBounces.length < 8
                )
                    this.#counts.wallBounces.push([
                        this.#sim.tick,
                        this.#round(this.#rollSpeed.get(u.id) ?? 0),
                        this.#round(speed),
                    ]);
                this.#rollSpeed.set(u.id, speed);
            }
            for (const u of this.#sim.units) {
                const cling = u.side === 0 && u.alive && u.stickyCling;
                if (!cling || cling.buildingId == null || this.#sim.tick >= cling.endTick) continue;
                this.#counts.clingTicks++;
                if (this.#clingEnds.get(u.id) === cling.endTick) continue;
                this.#clingEnds.set(u.id, cling.endTick);
                this.#counts.clings++;
                // The cling began in the step just run: the ticks left until endTick are its whole length.
                if (this.#counts.clingLengths.length < 8)
                    this.#counts.clingLengths.push(cling.endTick - this.#sim.tick);
            }
            this.#counts.fielded = Math.max(
                this.#counts.fielded,
                this.#sim.units.reduce((sum, u) => sum + (u.alive && u.side === 0 ? 1 : 0), 0),
            );
            for (const e of this.#sim.events) {
                if (e.type === 'unitLobExplosion' && e.contact) this.#counts.contactBursts++;
                else if (e.type === 'unitSelfDestruct' && e.big) this.#counts.bigPops++;
                else if (e.type === 'forwardCannonRooted' && e.side === 0) {
                    if (this.#counts.cannonTicks.length < 8)
                        this.#counts.cannonTicks.push(this.#sim.tick);
                } else if (e.type === 'unitThornLaunch' && e.follow) this.#counts.followShots++;
                else if (e.type === 'unitThornHit' && e.heavy) {
                    this.#counts.heavyHits++;
                    // The thorn's own hit: the last `hit` event on that target before this one.
                    for (let k = this.#sim.events.indexOf(e) - 1; k >= 0; k--) {
                        const hit = this.#sim.events[k];
                        if (hit.type !== 'hit' || hit.targetId !== e.targetId) continue;
                        this.#counts.heavyDamage += hit.amount;
                        break;
                    }
                } else if (e.type === 'launchFire' && e.side === 0) {
                    this.#counts.shellsFired++;
                } else if (e.type === 'upgradeChainCharge') {
                    this.#counts.chains++;
                    this.#counts.chained += e.count;
                } else if (e.type === 'upgradeShellShards') {
                    this.#counts.shardBursts++;
                    this.#counts.shardHits += e.hits;
                } else if (e.type === 'upgradeWallRebound') this.#counts.wallRebounds++;
                else if (e.type === 'upgradeFanShot') {
                    this.#counts.fanShots++;
                    if (e.targetId || e.projectileId) this.#counts.fanHits++;
                } else if (e.type === 'launchImpact' && e.side === 0 && e.radius) {
                    this.#counts.shocks++;
                    this.#counts.shockHits += e.hits;
                    this.#counts.shockRadius = e.radius;
                    if (e.heavy) this.#counts.heavyShocks++;
                } else if (e.type === 'upgradeHitBlock') this.#counts.blocked++;
                else if (e.type === 'upgradeEchoShock') {
                    this.#counts.echoShocks++;
                    this.#counts.echoHits += e.hits;
                } else if (e.type === 'leapLand') {
                    this.#counts.leapLandings++;
                    this.#counts.leapRadius = e.radius;
                    this.#counts.leapStruck += e.struck;
                } else if (e.type === 'upgradeFirstStrike') this.#counts.firstStrikes++;
            }
            return winner;
        };
    }
    #round(value) {
        return Math.round(value * 10) / 10;
    }
    #speedOf(u) {
        return Math.hypot(u.impactMotion?.vxFP || 0, u.impactMotion?.vyFP || 0) / FP;
    }
    state() {
        return {
            on: this.#sim.campaignUpgrades[0],
            charged: this.#sim.units.filter((u) => u.alive && u.campaignUpgrade?.charges > 0)
                .length,
            chaining: this.#sim.units.filter((u) => u.alive && u.campaignUpgrade?.chaining).length,
            breathLength: this.#sim.units.reduce((longest, u) => {
                const spec = u.alive && u.side === 0 && UnitDefinition.get(u.type).breathAttack;
                return spec ? Math.max(longest ?? 0, UnitBreathAttack.length(u, spec)) : longest;
            }, null),
            flightSpeed: this.#sim.units.reduce((fastest, u) => {
                const spec = u.alive && u.side === 0 && UnitDefinition.get(u.type).flight;
                return spec
                    ? Math.max(fastest ?? 0, UnitFlight.speed(this.#sim, u, spec))
                    : fastest;
            }, null),
            chainLinks: this.#sim.units.reduce(
                (most, u) =>
                    u.alive && u.side === 0 && u.chain
                        ? Math.max(most ?? 0, UnitChainAttack.links(u.chain))
                        : most,
                null,
            ),
            buildingDamage: Object.values(this.#sim.unitResultStats[0]).reduce(
                (sum, entry) => sum + entry.buildingDamage,
                0,
            ),
            ...this.#counts,
        };
    }
}

// Read applied launch commands and the real shell and deployment events. One shell can release its
// passengers over several ticks; follow those events by projectile id rather than counting a salvo as landings.
export class AiMatchEvidence {
    #sim;
    #MAX_RECORDS;
    #accepted;
    #fires;
    #rooted;
    #shells;
    #landed;
    #departed;
    #flights;
    #destroyed;
    #impacts;
    #lastTick;

    constructor(sim) {
        this.#sim = sim;
        this.#MAX_RECORDS = 96;
        this.#accepted = [];
        this.#fires = [];
        this.#rooted = [];
        this.#shells = new Map();
        this.#landed = new Map();
        this.#departed = new Map();
        this.#flights = [];
        this.#destroyed = [];
        this.#impacts = { leap: 0, explosion: 0 };
        this.#lastTick = -1;
    }
    #observe() {
        if (this.#sim.tick <= this.#lastTick) return;
        for (const receipt of this.#sim.commandReceipts) {
            if (
                receipt.tick <= this.#lastTick ||
                receipt.actor !== 'guest' ||
                receipt.type !== 'LAUNCH' ||
                !receipt.applied ||
                this.#accepted.length >= this.#MAX_RECORDS
            )
                continue;
            const { cannonId, unitType, x, y } = JSON.parse(receipt.key);
            this.#accepted.push({ tick: receipt.tick, cannonId, unitType, x, y });
        }
        for (const unit of this.#sim.units)
            if (
                unit.alive &&
                unit.side === 1 &&
                UnitFlight.airborne(unit) &&
                !this.#departed.has(unit.id)
            )
                this.#departed.set(unit.id, { x: unit.x, y: unit.y });
        for (const event of this.#sim.events) {
            if (
                event.type === 'buildingDeath' &&
                event.side === 0 &&
                this.#destroyed.length < this.#MAX_RECORDS
            )
                this.#destroyed.push({ tick: this.#sim.tick, x: event.x, y: event.y });
            if (event.side !== 1) continue;
            if (event.type === 'leapLand') this.#impacts.leap++;
            if (event.type === 'unitSelfDestruct') this.#impacts.explosion++;
            if (event.type === 'flightLand' && this.#flights.length < this.#MAX_RECORDS) {
                const from = this.#departed.get(event.sourceId);
                if (from)
                    this.#flights.push({
                        tick: this.#sim.tick,
                        from,
                        x: event.x,
                        y: event.y,
                        crossedTerrain: !this.#sim.world.terrain.field.polygonSegmentClear(
                            from.x,
                            from.y,
                            event.x,
                            event.y,
                            0,
                        ),
                    });
            }
            const { projectileId } = event;
            if (event.type === 'launchFire' && this.#fires.length < this.#MAX_RECORDS) {
                const payload = this.#sim.projectiles.find(
                    (projectile) => projectile.id === projectileId,
                )?.payload;
                const record = {
                    tick: this.#sim.tick,
                    projectileId,
                    cannonId: event.cannonId,
                    unitType: payload?.type ?? null,
                    ride: payload?.ride ?? null,
                    x: ScenarioCombatReadout.round(event.aimX),
                    y: ScenarioCombatReadout.round(event.aimY),
                };
                this.#fires.push(record);
                this.#shells.set(projectileId, record);
            } else if (event.type === 'launchLand') {
                const fire = this.#shells.get(projectileId);
                if (fire && fire.unitType === null) fire.unitType = event.unit;
                let landing = this.#landed.get(projectileId);
                if (!landing && this.#landed.size < this.#MAX_RECORDS) {
                    landing = {
                        projectileId,
                        unitType: event.unit,
                        firstTick: this.#sim.tick,
                        lastTick: this.#sim.tick,
                        count: 0,
                        x: ScenarioCombatReadout.round(event.x),
                        y: ScenarioCombatReadout.round(event.y),
                    };
                    this.#landed.set(projectileId, landing);
                }
                if (landing) {
                    landing.count += event.count;
                    landing.lastTick = this.#sim.tick;
                }
            } else if (
                event.type === 'forwardCannonRooted' &&
                this.#rooted.length < this.#MAX_RECORDS
            ) {
                this.#rooted.push({
                    tick: this.#sim.tick,
                    buildingId: event.buildingId,
                    x: ScenarioCombatReadout.round(event.x),
                    y: ScenarioCombatReadout.round(event.y),
                });
            }
        }
        this.#lastTick = this.#sim.tick;
    }
    observe(...args) {
        return this.#observe(...args);
    }
    state() {
        this.#observe();
        return {
            accepted: this.#accepted,
            fires: this.#fires,
            landed: [...this.#landed.values()],
            rooted: this.#rooted,
            flights: this.#flights,
            destroyed: this.#destroyed,
            impacts: this.#impacts,
        };
    }
}

// Card ammo (CardAmmo), read by `state().ammo` of `ai-match`·`campaign`: per side, per ammo card, `uses` (rounds
// spent), `empties` (uses that left 0), `waits` (ticks from a use that left 0 to the card's next use, first 12),
// `rejected` (launches refused as card-out-of-ammo). An independent model replays the observed spends with the
// card's max and recharge ticks: `overdrawn` counts spends the model had no round for and `mismatches` the ticks
// whose sim rounds differ from the model (both must be 0).
export class AmmoProbe {
    #sim;
    #cards;
    #rejected;
    #seen;
    #overdrawn;
    #mismatches;

    constructor(sim) {
        this.#sim = sim;
        this.#cards = this.#sim.decks.map((deck) =>
            deck.map((type) => {
                const spec = LaunchRules.ammo(type);
                return (
                    spec && {
                        type,
                        max: spec.max,
                        ticks: Math.floor((spec.rechargeMs * this.#sim.tps) / 1000),
                        rounds: spec.max,
                        ready: 0,
                        uses: 0,
                        empties: 0,
                        emptyTick: null,
                        waits: [],
                    }
                );
            }),
        );
        this.#rejected = [0, 0];
        this.#seen = this.#sim.tick;
        this.#overdrawn = 0;
        this.#mismatches = 0;
    }
    observe() {
        if (this.#sim.tick === this.#seen) return;
        this.#seen = this.#sim.tick;
        for (const event of this.#sim.events) {
            if (event.type === 'launchRejected' && event.reason === 'card-out-of-ammo')
                this.#rejected[event.side]++;
            if (event.type !== 'cardAmmoSpent') continue;
            const card =
                this.#cards[event.side][this.#sim.decks[event.side].indexOf(event.unitType)];
            if (card.rounds <= 0) this.#overdrawn++;
            if (card.emptyTick !== null && card.waits.length < 12)
                card.waits.push(this.#sim.tick - card.emptyTick);
            card.emptyTick = null;
            card.rounds--;
            card.uses++;
            if (!card.ready) card.ready = this.#sim.tick + card.ticks;
            if (card.rounds === 0) {
                card.empties++;
                card.emptyTick = this.#sim.tick;
            }
        }
        for (const [side, list] of this.#cards.entries())
            for (const [index, card] of list.entries()) {
                if (!card) continue;
                if (card.ready && this.#sim.tick >= card.ready) {
                    card.rounds++;
                    card.ready = card.rounds < card.max ? card.ready + card.ticks : 0;
                }
                if (this.#sim.cardAmmo[side].rounds[index] !== card.rounds) this.#mismatches++;
            }
    }
    state() {
        return {
            sides: this.#cards.map((list) =>
                Object.fromEntries(
                    list
                        .filter(Boolean)
                        .map(({ type, max, ticks, uses, empties, waits }) => [
                            type,
                            { max, rechargeTicks: ticks, uses, empties, waits },
                        ]),
                ),
            ),
            rejected: this.#rejected.slice(),
            overdrawn: this.#overdrawn,
            mismatches: this.#mismatches,
        };
    }
}

// Outposts being built (`unit` and `ai-match` scenes), read by `state().outposts`: for each capture point the tick its
// outpost first stood finished (`doneTick`, null while it is still a construction site or was never started), its
// resource, the sides that have owned it (`heldBy`) and how many times a side took it from the other (`turnovers`).
export class OutpostProbe {
    #sim;
    #done;
    #held;
    #turnovers;

    constructor(sim) {
        this.#sim = sim;
        this.#done = new Map();
        this.#held = new Map();
        this.#turnovers = new Map();
    }
    observe() {
        for (const point of this.#sim.capturePoints) {
            if (point.owner !== null) {
                const sides = this.#held.get(point.id) ?? [];
                if (sides.length && sides.at(-1) !== point.owner)
                    this.#turnovers.set(point.id, (this.#turnovers.get(point.id) ?? 0) + 1);
                if (sides.at(-1) !== point.owner) this.#held.set(point.id, [...sides, point.owner]);
            }
            if (this.#done.has(point.id) || !point.outpostId) continue;
            const outpost = this.#sim.buildings.find((b) => b.id === point.outpostId);
            if (outpost && outpost.alive !== false && !outpost.construction)
                this.#done.set(point.id, this.#sim.tick);
        }
    }
    state() {
        const points = this.#sim.capturePoints.map((point) => {
            const outpost =
                point.outpostId && this.#sim.buildings.find((b) => b.id === point.outpostId);
            return {
                id: point.id,
                x: Math.round(point.x),
                y: Math.round(point.y),
                started: !!point.outpostId,
                rebuildUntilTick: point.rebuildUntilTick ?? null,
                side: outpost ? outpost.side : null,
                workDone: outpost?.construction?.workDone ?? null,
                doneTick: this.#done.get(point.id) ?? null,
                resourceType: point.resourceType,
                heldBy: [...new Set(this.#held.get(point.id) ?? [])].sort(),
                turnovers: this.#turnovers.get(point.id) ?? 0,
            };
        });
        return {
            built: points.filter((point) => point.doneTick !== null).length,
            firstDone: Math.min(...points.map((point) => point.doneTick ?? Infinity)),
            points,
        };
    }
}

// The whisper (UnitWhisper) in a scene that has a whisperer, `whisper`: soldiers turned (`turned`), the first tick
// one turned (`firstTick`), by type (`types`), the most whispered to at once (`most`), those whispered to now (`now`),
// and each whisperer alive now (`fogs`: health, whole health, place, whisper radius).
export class WhisperProbe {
    #turned;
    #firstTick;
    #most;
    #now;
    #seenTick;
    #types;
    #retreats;
    #retreating;

    constructor() {
        this.#turned = 0;
        this.#firstTick = null;
        this.#most = 0;
        this.#now = 0;
        this.#seenTick = -1;
        this.#types = {};
        this.#retreats = [];
        this.#retreating = new Set();
    }
    observe(sim) {
        if (!sim.whispering || this.#seenTick === sim.tick) return;
        this.#seenTick = sim.tick;
        for (const event of sim.events) {
            if (event.type !== 'whisperTurn') continue;
            this.#turned++;
            this.#firstTick ??= sim.tick;
            this.#types[event.unitType] = (this.#types[event.unitType] || 0) + 1;
        }
        for (const unit of sim.units) {
            if (!unit.alive || !!unit.retreating === this.#retreating.has(unit.id)) continue;
            if (unit.retreating) this.#retreating.add(unit.id);
            else this.#retreating.delete(unit.id);
            const turn = unit.retreating ? 'retreat' : 'advance';
            this.#retreats.push([sim.tick, unit.id, turn, unit.hp]);
        }
        this.#now = 0;
        for (const unit of sim.units) if (unit.alive && unit.whispered) this.#now++;
        this.#most = Math.max(this.#most, this.#now);
    }
    state(sim) {
        return {
            turned: this.#turned,
            retreats: this.#retreats,
            firstTick: this.#firstTick,
            types: this.#types,
            most: this.#most,
            now: this.#now,
            fogs: sim.units
                .filter((unit) => unit.alive && UnitDefinition.get(unit.type).whisper)
                .map((unit) => ({
                    hp: unit.hp,
                    maxHp: unit.maxHp,
                    x: ScenarioCombatReadout.round(unit.x),
                    y: ScenarioCombatReadout.round(unit.y),
                    radius: unit.whisperRadius ?? UnitDefinition.get(unit.type).whisper.radius,
                })),
        };
    }
}
