import { UnitRoute } from './unit-route.js';
import { SoldierUpgrade } from './soldier-upgrade.js';
import { WithFieldRetreat } from './capabilities/field-retreat.js';
import { WithForwardCannon } from './capabilities/forward-cannon.js';
import { ConstructionJob } from './construction-job.js';
import { HarvestJob } from './harvest-job.js';
import { ConstructionRules } from './construction-rules.js';
import { WithHeroRoll } from './capabilities/hero-roll-attack.js';
import { WithSpinAttack } from './capabilities/unit-spin-attack.js';
import { HeroGrowth } from './hero-growth.js';
import { ImpactMotion } from './impact-motion.js';
import { WithLeapAttack } from './capabilities/unit-leap-attack.js';
import { fixedMath } from '../core/simulation-math.js';
// Units, buildings, projectiles, the vision policy and terrain queries.
import { RangeUtil } from '../core/game-rules.js';
import {
    CombatComponent,
    MovementComponent,
    StateContract,
    StatusComponent,
} from './components.js';
import { LaunchRules } from './launch-rules.js';
import { LaunchImpact } from './launch-impact.js';
import { FruitHeroAttack, WithFruitAttack } from './capabilities/fruit-hero-attack.js';
import { HeroAllyAura } from './capabilities/hero-ally-aura.js';
import { HeroPassive } from './capabilities/hero-passive.js';
import { HeroUltimate } from './capabilities/hero-ultimate.js';
import { ImpactPoise, WithImpactPoise } from './capabilities/impact-poise.js';
import { HeroBowling, WithBowlingAttack } from './capabilities/hero-bowling.js';
import { WithStickyCling } from './capabilities/sticky-cling.js';
import { WithContactMelee } from './capabilities/contact-melee.js';
import { CannonRider, WithCannonRide } from './capabilities/cannon-rider.js';
import { RollingBody, WithRollingBody } from './capabilities/rolling-body.js';
import { UnitFlight, WithFlight } from './capabilities/unit-flight.js';
import { UnitBreathAttack, WithBreathAttack } from './capabilities/unit-breath-attack.js';
import { SustainedAttack } from './capabilities/sustained-attack.js';
import { UnitChainAttack, WithChainAttack } from './capabilities/unit-chain-attack.js';
import { MapGeneration } from './map-generation.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { MapGeometry } from './map-geometry.js';
import { TERRAIN_ATTACK_REVEAL_RADIUS } from '../definitions/world-rules.js';
import { WorldContext } from './world-context.js';
import { TerrainSurfaceAtlas } from './terrain.js';
import { RallyGamekit } from '../core/gamekit.js';
import { FP } from '../core/config.js';
const { VisionField, pointInSimplePolygon, pointPolylineDistance } = RallyGamekit;

class Unit {
    static stateContract = new StateContract(
        { hitFlash: 0, attackFlash: 0, target: null, impactMotion: null, constructionWork: null },
        {
            presentation: ['hitFlash', 'attackFlash'],
            children: {
                status: StatusComponent.stateContract,
                movement: MovementComponent.stateContract,
                combat: CombatComponent.stateContract,
            },
        },
    );
    constructor(spec = {}) {
        // Preserve direct construction for existing callers. Spawn/restore dispatch via create,
        // which constructs the correct cached class directly without provisional instances.
        if (new.target === Unit) {
            const Profile = UnitCapabilityProfiles.forType(spec.type);
            if (Profile !== Unit) return new Profile(spec);
        }
        const data = Unit.stateContract.create(spec);
        if (UnitDefinition.get(data.type)?.poise && !Object.hasOwn(data, 'poise'))
            data.poise = ImpactPoise.initialState();
        if (UnitDefinition.get(data.type)?.rollAttack && !Object.hasOwn(data, 'heroRoll'))
            data.heroRoll = null;
        if (UnitDefinition.get(data.type)?.fruitAttack && !Object.hasOwn(data, 'fruitAttack'))
            data.fruitAttack = FruitHeroAttack.initialState();
        // An arc sweep keeps its own spin state; a pulsing spin is timed by its sustain (below).
        const spinAttack = UnitDefinition.get(data.type)?.spinAttack;
        if (spinAttack?.arcSweep && !Object.hasOwn(data, 'spinAttack')) data.spinAttack = null;
        if (spinAttack?.rhythm && !Object.hasOwn(data, 'spinAttackBasicHits'))
            data.spinAttackBasicHits = 0;
        this.prepareContactState?.(data);
        this.prepareClingState?.(data);
        if (UnitDefinition.get(data.type)?.cannonRider && !Object.hasOwn(data, 'cannonRide'))
            data.cannonRide = CannonRider.initialState();
        if (UnitDefinition.get(data.type)?.rolling && !Object.hasOwn(data, 'rolling'))
            data.rolling = RollingBody.initialState();
        if (UnitDefinition.get(data.type)?.leapAttack && !Object.hasOwn(data, 'leapAttack'))
            data.leapAttack = { phase: 'ready', cooldownUntil: 0 };
        if (UnitDefinition.get(data.type)?.flight && !Object.hasOwn(data, 'flight'))
            data.flight = UnitFlight.initialState();
        if (UnitDefinition.get(data.type)?.breathAttack && !Object.hasOwn(data, 'breath'))
            data.breath = UnitBreathAttack.initialState();
        const chainAttack = UnitDefinition.get(data.type)?.chainAttack;
        if (chainAttack && !Object.hasOwn(data, 'chain'))
            data.chain = UnitChainAttack.initialState(chainAttack);
        // A sustained attack's timing (duration, damage ticks, cooldown) is its own state, shared by every such attack.
        if (UnitDefinition.get(data.type)?.sustain)
            data.sustain = new SustainedAttack(data.sustain);
        // A returning hero keeps its own A* route (navigation-paths.js RoutePath).
        if (LaunchRules.isHeroType(data.type) && !Object.hasOwn(data, 'route')) data.route = null;
        // A hero's growth record (HeroGrowth), handed over when it lands from its shell.
        if (LaunchRules.isHeroType(data.type) && !Object.hasOwn(data, 'heroGrowth'))
            data.heroGrowth = null;
        // What a hero level unlocks keeps its own state on the body: the passive's (HeroPassive) and the ally aura's
        // targets (HeroAllyAura).
        const passive = HeroPassive.component(data.type, data.heroPassive);
        if (passive) data.heroPassive = passive;
        if (HeroAllyAura.declared(data.type)) data.heroAura = new HeroAllyAura(data.heroAura);
        // A bowling hero's gauge, delivery or dash, and the ball it may pick up (HeroBowling).
        if (UnitDefinition.get(data.type)?.bowlingAttack && !Object.hasOwn(data, 'heroBowl'))
            data.heroBowl = HeroBowling.initialState();
        // The level-5 automatic strike's recharge, trigger checks and a berry rain (HeroUltimate).
        if (HeroUltimate.declared(data.type))
            data.heroUltimate = new HeroUltimate(data.heroUltimate);
        this.status = new StatusComponent(data.status || {});
        delete data.status;
        this.movement = new MovementComponent(data.movement || {});
        delete data.movement;
        this.combat = new CombatComponent(data.combat || {});
        delete data.combat;
        Object.assign(this, data);
        if (this.route) this.route = new UnitRoute(this.route);
        if (this.campaignUpgrade) this.campaignUpgrade = new SoldierUpgrade(this.campaignUpgrade);
        if (this.constructionWork)
            this.constructionWork = new ConstructionJob(this.constructionWork);
        if (this.harvestJob) this.harvestJob = new HarvestJob(this.harvestJob);
        if (this.heroGrowth) this.heroGrowth = new HeroGrowth(this.heroGrowth);
        if (this.impactMotion) this.restoreImpact(this.impactMotion);
    }
    revealTerrainTo(side, until) {
        this.status.revealTerrainTo(side, until);
    }
    commitFixedPosition(fx, fy) {
        this.fx = fx;
        this.fy = fy;
        this.x = fx / FP;
        this.y = fy / FP;
    }
    ensureImpact(tick, initialHeightFP) {
        return (this.impactMotion ??= ImpactMotion.atRest(this, tick, initialHeightFP));
    }
    restoreImpact(state) {
        this.impactMotion = state ? new ImpactMotion(state) : state;
    }
    endReturnDash() {
        if (this.heroReturnDash) this.heroReturnDash = null;
    }
    restReturnDash(startTick, endTick) {
        const dash = this.heroReturnDash;
        dash.phase = 'dashRest';
        dash.startTick = startTick;
        dash.endTick = endTick;
    }
    advanceReturnDash(startTick, endTick, dx, dy) {
        if (!this.heroReturnDash) {
            this.heroReturnDash = { phase: 'dash', startTick, endTick, dx: 0, dy: 0 };
            this.clearImpact();
        }
        this.heroReturnDash.dx = dx;
        this.heroReturnDash.dy = dy;
    }
    replaceRoute(state) {
        return (this.route = new UnitRoute(state));
    }
    equipSoldierUpgrade(state) {
        this.campaignUpgrade = new SoldierUpgrade(state);
    }
    initializeBehavior() {
        if (!this.behaviorState) this.behaviorState = {};
    }
    releaseSideAssignments() {
        delete this.holdPost;
        if (this.launchHoldPointId) this.launchHoldPointId = null;
        delete this.campaignUpgrade;
    }
    joinSide(side) {
        this.side = side;
    }
    holdLandingSite(id) {
        this.launchHoldPointId = id;
    }
    releaseLandingSite() {
        this.launchHoldPointId = null;
    }
    clearReturnRoute() {
        if (this.route) this.route = null;
    }
    assignFormationTraits(whisperRadius, whisperDelayMs, maxRoots, hold) {
        if (whisperRadius) this.whisperRadius = whisperRadius;
        if (whisperDelayMs) this.whisperDelayMs = whisperDelayMs;
        if (maxRoots !== undefined) this.maxRoots = maxRoots;
        if (hold) this.holdPost = { x: this.x, y: this.y };
    }
    bindSporeSac(id) {
        this.sporeSac = id;
    }
    leaveSporeSac() {
        delete this.sporeSac;
    }
    markSubdued() {
        this.subdued = true;
    }
    scheduleRoot(tick) {
        this.rootDue = tick;
    }
    becomePracticeTarget() {
        this.practiceTarget = true;
    }
    acceptBlight() {
        this.blighted = true;
    }
    releaseBlight() {
        delete this.blighted;
    }
    hearWhisper(tick, delay) {
        this.whispered = { since: tick, due: tick + delay };
    }
    silenceWhisper() {
        delete this.whispered;
    }
    assignConstructionSite(id, tick, next) {
        this.constructionWork = ConstructionJob.start(id, tick, next);
    }
    releaseConstructionSite() {
        this.constructionWork = null;
    }
    assignHarvestJob(next) {
        this.harvestJob = new HarvestJob(next, this.harvestJob);
    }
    releaseHarvestJob() {
        delete this.harvestJob;
    }
    clearImpact() {
        this.impactMotion = null;
    }
    // Resolved damage is not clamped here. The world decides whether a unit dies,
    // is subdued, or lands after an intercepted shell, and emits the matching events.
    loseHealth(amount) {
        this.hp -= amount;
    }
    recoverHealth(amount) {
        const before = this.hp;
        this.hp = Math.min(this.maxHp, this.hp + amount);
        return Math.max(0, this.hp - before);
    }
    // Formation overrides are applied at creation, not in combat.
    initializeFormationHealth(hp) {
        this.hp = this.maxHp = hp;
    }
    // Trusted scenario builders can seed a wounded or subdued-health unit without
    // applying combat effects or changing its capacity/alive state.
    initializeScenarioHealth(hp) {
        this.hp = hp;
    }
    acceptHeroGrowth(record) {
        this.heroGrowth = record;
    }
    releaseHeroGrowth() {
        const record = this.heroGrowth;
        this.heroGrowth = null;
        return record;
    }

    restoreHeroLandingHealth(maxHp, hp) {
        this.maxHp = maxHp;
        this.hp = hp;
    }
    restorePassengerHealth(hp) {
        this.hp = hp;
    }
    increaseHealthCapacity(maxHp) {
        const hpGain = maxHp - this.maxHp;
        this.hp += hpGain;
        this.maxHp = maxHp;
        return hpGain;
    }
    markDefeated() {
        this.hp = 0;
        this.alive = false;
        this.constructionWork = null;
        delete this.harvestJob;
    }
    // Recovery to a cannon and boarding a shell transfer health to the destination
    // before retiring this body. Neither is a death event.
    retireForTransport() {
        this.alive = false;
        this.hp = 0;
        this.impactMotion = null;
    }
    // A rooted soldier has become a building; its old health is not consumed.
    completeRooting() {
        this.alive = false;
    }
    // A subdued boss has zero health but remains a live entity for the story.
    subdueHealth() {
        this.hp = 0;
    }
    selectCombatTarget(targetId) {
        this.target = targetId;
    }
    clearCombatTarget() {
        this.target = null;
    }
    beginAttackWindup(tick, durationTicks, targetId, targetKind) {
        this.combat.beginWindup(tick, durationTicks, targetId, targetKind);
        this.selectCombatTarget(targetId);
    }
    attackPerformed() {
        this.attackFlash = 1;
    }
    hitReceived(sim) {
        this.hitFlash = 4;
        this.combat.recordImpact(sim, 4);
    }
    advanceAttackTimers(tick) {
        this.combat.recordTimerTick(tick);
        if (this.hitFlash > 0) this.hitFlash--;
        if (this.attackFlash > 0) this.attackFlash--;
    }
    toState(mode = 'snapshot') {
        return Unit.stateContract.capture(this, mode);
    }
    writeChecksum(h) {
        Unit.stateContract.hash(h, this);
    }
    toJSON() {
        return this.toState('save');
    }
    static create(spec) {
        const Profile = UnitCapabilityProfiles.forType(spec.type);
        return new Profile(spec);
    }
    static fromState(state) {
        return Unit.create(state || {});
    }
}

// Class is selected by immutable definition, never by changing side, level or phase.
// Reuse one class per shared capability profile, not one subclass per species or per spawn.
class UnitCapabilityProfiles {
    static #byType = new Map();
    static #profiles = new Map([['', Unit]]);
    static #traits;
    static forType(type) {
        const existing = this.#byType.get(type);
        if (existing) return existing;
        const definition = UnitDefinition.get(type);
        if (!definition) return Unit;
        // Delay reading mixin exports until ESM initialization is complete.
        const declarations = (this.#traits ??= Object.freeze([
            ['contactMelee', WithContactMelee],
            ['retreat', WithFieldRetreat],
            ['growsCannon', WithForwardCannon],
            ['stickyCling', WithStickyCling],
            ['bowlingAttack', WithBowlingAttack],
            ['fruitAttack', WithFruitAttack],
            ['chainAttack', WithChainAttack],
            ['breathAttack', WithBreathAttack],
            ['rolling', WithRollingBody],
            ['cannonRider', WithCannonRide],
            ['rollAttack', WithHeroRoll],
            ['spinAttack', WithSpinAttack],
            ['poise', WithImpactPoise],
            ['leapAttack', WithLeapAttack],
            ['flight', WithFlight],
        ]));
        let key = '',
            Profile = Unit;
        for (const [field, apply] of declarations) {
            if (!definition[field]) continue;
            key += '|' + field;
            let next = this.#profiles.get(key);
            if (!next) {
                next = apply(Profile);
                this.#profiles.set(key, next);
            }
            Profile = next;
        }
        this.#byType.set(type, Profile);
        return Profile;
    }
}

class Building {
    static stateContract = new StateContract(
        {
            cooldownUntil: 0,
            attackCooldownPhase: 0,
            attacksSinceMortar: 0,
            targetId: null,
            construction: null,
            salvo: [],
            terrainRevealUntil0: 0,
            terrainRevealUntil1: 0,
        },
        { presentation: ['hitFlash', 'attackFlash'] },
    );
    constructor(state = {}) {
        Object.assign(this, Building.stateContract.create(state));
        if (!Array.isArray(this.salvo)) this.salvo = [];
    }
    loseHealth(amount) {
        this.hp -= amount;
    }
    destroy() {
        this.hp = 0;
        this.alive = false;
    }
    applyConstructionLabor(workDone, invested) {
        const before = ConstructionRules.healthAt(this.construction, this.maxHp);
        this.construction.workDone = workDone;
        this.construction.invested = invested;
        this.hp += ConstructionRules.healthAt(this.construction, this.maxHp) - before;
    }
    initializeScenarioHealth(hp) {
        this.hp = hp;
    }
    completeConstruction() {
        this.construction = null;
    }
    trackTowerTarget(target) {
        this.targetId = target?.id ?? null;
    }
    beginTowerCooldown(tick, shot) {
        this.attackCooldownPhase = shot.carry;
        this.startCooldownUntil(tick + shot.ticks);
    }
    nextShotIsMortar(interval) {
        if (++this.attacksSinceMortar !== interval) return false;
        this.attacksSinceMortar = 0;
        return true;
    }
    overheatUntil(tick) {
        this.launchReadyTick = tick;
    }
    queueShell(shell) {
        this.salvo.push(shell);
    }
    discardSalvo() {
        this.salvo.length = 0;
    }
    takeDueShell(tick) {
        return this.salvo.length && this.salvo[0].tick <= tick ? this.salvo.shift() : null;
    }
    cooldownActive(sim) {
        return sim.tick < (Number(this.cooldownUntil) || 0);
    }
    clearCooldown() {
        this.cooldownUntil = 0;
    }
    startCooldownUntil(tick) {
        this.cooldownUntil = Math.max(0, Math.round(Number(tick) || 0));
        return this.cooldownUntil;
    }
    revealTerrainTo(side, until) {
        const key = side === 0 ? 'terrainRevealUntil0' : 'terrainRevealUntil1';
        this[key] = Math.max(Number(this[key]) || 0, until);
    }

    toState(mode = 'snapshot') {
        return Building.stateContract.capture(this, mode);
    }
    writeChecksum(h) {
        Building.stateContract.hash(h, this);
    }
    toJSON() {
        return this.toState('save');
    }
    static fromState(state) {
        return new Building(state || {});
    }
}
class Projectile {
    static stateContract = new StateContract(
        {},
        { presentation: ['arcHeight', 'drawRadius', 'visualTag'] },
    );
    constructor(state = {}) {
        Object.assign(this, Projectile.stateContract.create(state));
        if (this.payload && this.hp == null) this.hp = LaunchRules.grain(this.payload.type).shellHp;
        this.visualTag = 'launchAmmo';
        this.arcHeight = this.mortar
            ? BuildingDefinition.get(this.type).mortar.arcHeight
            : (this.flightArc?.height ??
              LaunchRules.arcHeight(
                  this.arcDistance ??
                      fixedMath.hypot(
                          (Number(this.lockedAimX) || 0) - (Number(this.launchX) || 0),
                          (Number(this.lockedAimY) || 0) - (Number(this.launchY) || 0),
                      ),
                  this.type,
              ));
        this.drawRadius = 8 + Math.min(10, (this.payload?.count || 0) / 3);
    }
    advanceTo(x, y) {
        this.x = x;
        this.y = y;
    }
    intercept(amount) {
        this.hp -= amount;
        return this.hp === 0;
    }
    retire() {
        this.alive = false;
    }
    toState(mode = 'snapshot') {
        return Projectile.stateContract.capture(this, mode);
    }
    writeChecksum(h) {
        Projectile.stateContract.hash(h, this);
    }
    toJSON() {
        return this.toState('save');
    }
    static fromState(state) {
        return new Projectile(state || {});
    }
}

class VisibilityPolicy {
    // Observer kinds (VisibilityPolicy.observe).
    static UNIT = 0;
    static BUILDING = 1;
    static SHELL = 2;
    static UNIT_REVEAL = 3;
    static BUILDING_REVEAL = 4;
    static revealUntil(unit, side) {
        return (
            Number(
                side === 0 ? unit?.status?.terrainRevealUntil0 : unit?.status?.terrainRevealUntil1,
            ) || 0
        );
    }
    // The side's vision field, current for this state: one per side on `owner`, rebuilt when the terrain changes. Combat
    // targeting, AI, entity drawing and fog all read it; only observers whose cell, radius or level changed are repainted.
    static field(owner, side, state) {
        const map = WorldContext.forState(state).terrain.ensureVisionMap(),
            fields = (owner.visionFields ||= [null, null]);
        let field = fields[side];
        if (field?.map !== map) field = fields[side] = new VisionField(map);
        this.observe(field.begin(), state, side);
        return field.end();
    }
    // Observer id = number · 8 + kind. A unit's or shell's number is its id's sequence, a building's its place in
    // state.buildings, so ids stay unique within one update and steady across updates while the entity lives.
    static observe(field, state, side) {
        const world = WorldContext.forState(state),
            surfaces = world.terrain.surfaces,
            tick = Number(state.tick || 0),
            units = state.units || [],
            buildings = state.buildings || [];
        for (const u of units)
            if (u.alive && u.side === side)
                field.observe(
                    EntityKey.number(u.id) * 8 + VisibilityPolicy.UNIT,
                    u.x,
                    u.y,
                    Number(UnitDefinition.get(u.type)?.sight) || 0,
                    surfaces.levelAt(u.x, u.y),
                );
        for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (b.alive !== false && b.side === side)
                field.observe(
                    i * 8 + VisibilityPolicy.BUILDING,
                    b.x,
                    b.y,
                    Number(BuildingDefinition.get(b.type)?.sight) || 0,
                    surfaces.levelAt(b.x, b.y),
                );
        }
        for (const p of state.projectiles || []) {
            if (!p.alive || !p.payload || p.side !== side) continue;
            const elevation = LaunchImpact.projectileHeight(state, p, p.x, p.y);
            field.observe(
                EntityKey.number(p.id) * 8 + VisibilityPolicy.SHELL,
                p.x,
                p.y,
                LaunchRules.shellFlight.sightRadius,
                Math.min(
                    surfaces.maxLevel,
                    Math.floor(TerrainSurfaceAtlas.levelForElevation(elevation)),
                ),
            );
        }
        // High-ground attackers briefly reveal their own tile to the side they attacked.
        for (const u of units)
            if (u?.alive && u.side !== side && this.revealUntil(u, side) > tick)
                field.observe(
                    EntityKey.number(u.id) * 8 + VisibilityPolicy.UNIT_REVEAL,
                    u.x,
                    u.y,
                    TERRAIN_ATTACK_REVEAL_RADIUS,
                    surfaces.levelAt(u.x, u.y),
                    true,
                );
        for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (
                b?.alive !== false &&
                b.side !== side &&
                Number(side === 0 ? b.terrainRevealUntil0 : b.terrainRevealUntil1) > tick
            )
                field.observe(
                    i * 8 + VisibilityPolicy.BUILDING_REVEAL,
                    b.x,
                    b.y,
                    TERRAIN_ATTACK_REVEAL_RADIUS,
                    surfaces.levelAt(b.x, b.y),
                    true,
                );
        }
    }
}
// Numeric keys for tick-path ties and caches instead of strings built from ids.
class EntityKey {
    // The decimal digits that end an id ('u' + seq, 'p' + seq): the entity's sequence number, unique per kind.
    // A match counts far fewer than 2^50 entities, so the number and number · 8 + kind stay below 2^53.
    static number(id) {
        let n = 0,
            scale = 1;
        for (let i = id.length - 1; i >= 0; i--) {
            const digit = id.charCodeAt(i) - 48;
            if (digit < 0 || digit > 9) break;
            n += digit * scale;
            scale *= 10;
        }
        return n;
    }
}
class TerrainQuery {
    static boxes = new WeakMap();
    // Bounding boxes reject most river polygon tests without changing any answer.
    static inPolygon(x, y, points) {
        let box = this.boxes.get(points);
        if (!box) {
            box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
            for (const p of points) {
                box.minX = Math.min(box.minX, p.x);
                box.maxX = Math.max(box.maxX, p.x);
                box.minY = Math.min(box.minY, p.y);
                box.maxY = Math.max(box.maxY, p.y);
            }
            this.boxes.set(points, box);
        }
        return (
            x >= box.minX &&
            x <= box.maxX &&
            y >= box.minY &&
            y <= box.maxY &&
            pointInSimplePolygon(x, y, points)
        );
    }
    static at(map, x, y, atlas = null) {
        const terrain = MapGeneration.mapTerrainDescriptor(map);
        const bridge =
            (terrain.bridges || []).find((b) => MapGeometry.pointInBridgeZone(x, y, b, 0)) || null;
        let river = false;
        if (!bridge) {
            river = !!terrain.riverPolygon && this.inPolygon(x, y, terrain.riverPolygon);
            if (!river)
                for (const poly of terrain.riverBranchPolygons || [])
                    if (this.inPolygon(x, y, poly)) {
                        river = true;
                        break;
                    }
            if (!river && (!terrain.riverPolygon || terrain.riverPolygon.length < 3)) {
                river =
                    (terrain.riverPath || []).length > 1 &&
                    pointPolylineDistance(x, y, terrain.riverPath) <= terrain.riverHalfWidth;
                if (!river)
                    for (const branch of terrain.riverBranches || [])
                        if (
                            branch.length > 1 &&
                            pointPolylineDistance(x, y, branch) <= terrain.riverHalfWidth * 0.72
                        ) {
                            river = true;
                            break;
                        }
            }
        }
        const surface = (atlas || (map ? TerrainSurfaceAtlas.fromMap(map) : null))?.sample(
            x,
            y,
        ) || { elevation: 0, level: 0, ramp: null };
        const raised = surface.layer && surface.level > (surface.layer.parent?.level ?? 0);
        return {
            river: surface.elevation > 0 || raised || surface.ramp ? false : river,
            bridge,
            level: surface.level,
            height: TerrainSurfaceAtlas.levelForElevation(surface.elevation),
            surfaceElevation: surface.elevation,
            terrainLayer: surface.level,
            ramp: surface.ramp?.id || null,
            rampProgress: surface.ramp
                ? RangeUtil.clamp(Number(surface.progress) || 0, 0, 1)
                : null,
        };
    }
}
// Tracks authoritative obstacle values without per-tick filter/map/string allocation.
// Direct writes by trusted scenario scripts are still noticed on the next sync.
class NavigationTopology {
    constructor() {
        this.records = [];
        this.byId = new Map();
        this.changes = [];
        this.version = 0;
        // FNV-1a of the obstacle records: equal for equal layouts in every peer, replay and restored save,
        // unlike `version`, which only counts this instance's refreshes. Stored routes compare against it.
        this.signature = NavigationTopology.signatureOf([]);
        this.scans = 0;
    }
    static signatureOf(records) {
        let h = 0x811c9dc5;
        const mix = (n) => {
            h = Math.imul(h ^ (n >>> 0), 0x01000193) >>> 0;
        };
        for (const b of records) {
            const id = b.buildingId;
            mix(id.length);
            for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
            mix(Math.round(b.x * FP));
            mix(Math.round(b.y * FP));
            mix(Math.round(b.r * FP));
            mix(b.terrainBarrier ? 1 : 0);
        }
        return h;
    }
    refresh(buildings) {
        this.scans++;
        let count = 0,
            changed = this.version === 0;
        for (const b of buildings)
            if (b.alive !== false && b.hp > 0) {
                count++;
                const old = this.byId.get(b.id),
                    d = BuildingDefinition.get(b.type),
                    r = BuildingDefinition.collisionRadius(b.type);
                if (
                    !old ||
                    old.type !== b.type ||
                    old.x !== b.x ||
                    old.y !== b.y ||
                    old.r !== r ||
                    old.terrainBarrier !== !!d?.isTerrainBarrier ||
                    old.blocksVision !== !!d?.blocksVision
                )
                    changed = true;
            }
        if (!changed && count === this.records.length) return false;
        const old = new Map(this.byId),
            records = [],
            changes = [];
        for (const b of buildings)
            if (b.alive !== false && b.hp > 0) {
                const d = BuildingDefinition.get(b.type),
                    r = BuildingDefinition.collisionRadius(b.type);
                const next = {
                        buildingId: b.id,
                        type: b.type,
                        x: b.x,
                        y: b.y,
                        r,
                        terrainBarrier: !!d?.isTerrainBarrier,
                        blocksVision: !!d?.blocksVision,
                        minX: b.x - r,
                        maxX: b.x + r,
                        minY: b.y - r,
                        maxY: b.y + r,
                    },
                    previous = old.get(b.id);
                if (!previous || Object.keys(next).some((key) => next[key] !== previous[key])) {
                    if (previous) changes.push(previous);
                    changes.push(next);
                }
                records.push(next);
                old.delete(b.id);
            }
        changes.push(...old.values());
        this.changes = changes;
        if (!changes.length && this.version > 0) return false;
        this.records = records.sort((a, b) =>
            a.buildingId < b.buildingId ? -1 : a.buildingId > b.buildingId ? 1 : 0,
        );
        // A circle obstacle's id is its place in this sorted list: an integer, as contact keys need.
        for (let i = 0; i < this.records.length; i++) this.records[i].id = i;
        this.byId = new Map(this.records.map((b) => [b.buildingId, b]));
        this.signature = NavigationTopology.signatureOf(this.records);
        this.version++;
        return true;
    }
}

export {
    Building,
    EntityKey,
    NavigationTopology,
    Projectile,
    TerrainQuery,
    Unit,
    VisibilityPolicy,
};
