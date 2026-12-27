import { fixedMath } from '../core/simulation-math.js';
import { UnitLobAttack } from './capabilities/unit-lob-attack.js';
import { GinkgoCloud } from './capabilities/ginkgo-cloud.js';
import { PlumAcid } from './capabilities/plum-acid.js';
// The deterministic lockstep strategy simulation.
import { GameRuleDefinition, RangeUtil, SIM_TPS } from '../core/game-rules.js';
import { HeroDeployment } from './hero-deployment.js';
import { CardAmmo } from './card-ammo.js';
import { HeroRollAttack } from './capabilities/hero-roll-attack.js';
import { HeroGrowth } from './hero-growth.js';
import { HeroKillEffect } from './capabilities/hero-kill-effect.js';
import { HeroPassive } from './capabilities/hero-passive.js';
import { HeroAllyAura } from './capabilities/hero-ally-aura.js';
import { HeroUltimate } from './capabilities/hero-ultimate.js';
import { FruitHeroAttack } from './capabilities/fruit-hero-attack.js';
import { UnitSpinAttack } from './capabilities/unit-spin-attack.js';
import { BasicSplash } from './capabilities/basic-splash.js';
import { UnitSelfDestructAttack } from './capabilities/unit-self-destruct-attack.js';
import { UnitLeapAttack } from './capabilities/unit-leap-attack.js';
import { StickyCling } from './capabilities/sticky-cling.js';
import { ContactMelee } from './capabilities/contact-melee.js';
import { UpgradeChainCharge } from './capabilities/upgrade-chain-charge.js';
import { UpgradeDoubleShot } from './capabilities/upgrade-double-shot.js';
import { UpgradeEchoShock } from './capabilities/upgrade-echo-shock.js';
import { UpgradeExtraShot } from './capabilities/upgrade-extra-shot.js';
import { UpgradeExtraSoldiers } from './capabilities/upgrade-extra-soldiers.js';
import { UpgradeHeavyShock } from './capabilities/upgrade-heavy-shock.js';
import { UpgradeHeavyThorn } from './capabilities/upgrade-heavy-thorn.js';
import { UpgradeShellShards } from './capabilities/upgrade-shell-shards.js';
import { UpgradeHitBlock } from './capabilities/upgrade-hit-block.js';
import { ForwardCannon } from './capabilities/forward-cannon.js';
import { CannonRider } from './capabilities/cannon-rider.js';
import { RollingBody } from './capabilities/rolling-body.js';
import { BowlingBall } from './capabilities/bowling-ball.js';
import { HeroBowling } from './capabilities/hero-bowling.js';
import { UnitFlight } from './capabilities/unit-flight.js';
import {
    Building,
    EntityKey,
    Projectile,
    TerrainQuery,
    Unit,
    VisibilityPolicy,
} from './entities.js';
import { StateContract, StateValue } from './components.js';
import { BlightBoss } from './blight-boss.js';
import { UnitWhisper } from './capabilities/unit-whisper.js';
import { BlightField } from './blight-field.js';
import { FieldRetreat } from './capabilities/field-retreat.js';
import { CampaignMission } from './campaign-mission.js';
import { CampaignPractice } from './campaign-practice.js';
import { Blight } from './blight.js';
import { FogArrival } from './fog-arrival.js';
import { BlackCannon } from './black-cannon.js';
import { CampaignDefense } from './campaign-defense.js';
import { SideGoal } from './side-goal.js';
import { SporeSac } from './spore-sac.js';
import { CampaignUpgrades } from './campaign-upgrades.js';
import { UnitResultStats } from './unit-result-stats.js';
import { RallyStateCodec } from '../core/rally-state-codec.js';
import { LaunchRules } from './launch-rules.js';
import { StartingResources } from './starting-resources.js';
import { ConstructionRules } from './construction-rules.js';
import { OutpostHarvest } from './outpost-harvest.js';
import { LaunchImpact } from './launch-impact.js';
import { LaunchShellPattern } from './capabilities/launch-shell-pattern.js';
import { LaunchInterception } from './launch-interception.js';
import { UnitThornAttack } from './capabilities/unit-thorn-attack.js';
import { UnitBurstAttack } from './capabilities/unit-burst-attack.js';
import { SustainedAttack } from './capabilities/sustained-attack.js';
import { UnitBreathAttack } from './capabilities/unit-breath-attack.js';
import { UnitChainAttack } from './capabilities/unit-chain-attack.js';
import { LaunchImpactRules } from '../definitions/launch-impact-rules.js';
import { ConnectionSideUtil, StableSerializationUtil } from '../net/lobby-codec.js';
import { CloneUtil, HashUtil, MapGeneration } from './map-generation.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UNIT_RUNTIME_GEOMETRY, UnitDefinition } from '../definitions/units.js';
import {
    DAMAGE_CLASS_MATRIX,
    CAPTURE_RADIUS,
    COMBAT_AGGRO_RANGE,
    COMBAT_TARGET_REFRESH_MS,
    COMBAT_TARGET_STICKINESS_PCT,
    DEAD_ENTITY_CLEANUP_MS,
    DEFAULT_ATTACK_WINDUP_MS,
    DEFAULT_MELEE_MOVE_RECOVERY_MS,
    DEFAULT_RANGED_MOVE_RECOVERY_MS,
    SPAWN_UNIT_GAP,
} from '../definitions/combat-rules.js';
import { createLocalPerfStats, createLocalBalanceStats } from '../diagnostics/simulation-stats.js';
import {
    BALANCE_HISTORY_EVERY_MS,
    BALANCE_HISTORY_MAX,
    BALANCE_SAMPLE_EVERY_MS,
    COLLISION_RADIUS_SCALE,
    PERF_SAMPLE_EVERY_MS,
    RIVER_MOVEMENT_MULTIPLIER,
    SIM_SPATIAL_CELL,
    TERRAIN_ATTACK_REVEAL_MS,
} from '../definitions/world-rules.js';
import { WorldContext } from './world-context.js';
import {
    InteractionGeometry,
    NavigationGoal,
    TerrainNavigation,
    UnitMotion,
} from './navigation.js';
import { FP } from '../core/config.js';
import { RallyGamekit, RallyNetcode } from '../core/gamekit.js';
const { UniformGrid } = RallyGamekit;
// Where releaseUnitsInside puts a unit (navigation field nearestExterior out).
const RELEASE_SPOT = { x: 0, y: 0 };
// Query lists of call sites whose loop bodies never query the same list again (IndexList).
const CONSTRUCTION_QUERY = new IndexList(),
    CAPTURE_QUERY = new IndexList(),
    SPAWN_QUERY = new IndexList(),
    TARGET_QUERY = new IndexList(),
    TARGET_BUILDING_QUERY = new IndexList(),
    TOWER_QUERY = new IndexList(),
    TOWER_BUILDING_QUERY = new IndexList();
import { SimulationTiming } from '../core/simulation-timing.js';
import { IndexList } from './index-list.js';

function createCapturePoint({ miningPerSecond, ...point }, building = null) {
    const resourceType = point.resourceType ?? 'basic';
    return {
        ...point,
        owner: building?.side ?? (point.owner === 0 || point.owner === 1 ? point.owner : null),
        enabled: point.enabled !== false,
        outpostId: building?.id ?? null,
        resourceType,
        extractedResources: 0,
        harvest: building ? OutpostHarvest.create() : null,
        production: LaunchRules.productionChannels(
            miningPerSecond ?? LaunchRules.outpostIncomeFor(resourceType),
            resourceType,
        ),
    };
}

class SimulationRuntimeState {
    static collision(sim) {
        // Where each unit stood when this tick's contact motion began (index = sim.units order, FP), and the
        // farthest any unit has moved from it so far. Reach checks of attacks that run after the contact solve
        // widen by that distance. The contact solver itself lives in navigation.motion.
        sim.collisionStartFx = new Int32Array(0);
        sim.collisionStartFy = new Int32Array(0);
        sim.collisionStartCount = 0;
        sim.collisionMaxStepMovementFP = 0;
    }
    static spatial(sim) {
        // Units are tracked by array index with one group per side and layer (spatialGroup), so enemy and ally
        // queries skip each other and ground queries skip flying units.
        sim.unitSpatial = new UniformGrid({
            cellSize: SIM_SPATIAL_CELL,
            width: sim.world.width,
            height: sim.world.height,
            outside: 'clamp',
            groups: 5,
            track: 'index',
        });
        sim.buildingSpatial = new UniformGrid({
            cellSize: SIM_SPATIAL_CELL,
            width: sim.world.width,
            height: sim.world.height,
            outside: 'clamp',
        });
        sim.buildingSpatialDirty = true;
        sim.maxBuildingRadius = Math.max(
            ...Object.keys(BuildingDefinition.all).map((type) =>
                BuildingDefinition.collisionRadius(type),
            ),
        );
        sim.unitById = new Map();
        sim.buildingById = new Map();
        sim.unitIndexById = new Map();
        sim.runtimeIndexTick = -1;
        // Area damage can kill a bursting unit whose blast is area damage again (UnitSelfDestructAttack.drain), so
        // each nesting depth reads its own list.
        sim.areaDamageQueries = { lists: [], depth: 0 };
        // The widest body any unit reaches, an awakened hero's larger one included (HeroGrowth.bodyScale).
        sim.maxUnitRadius = Math.max(
            ...Object.entries(UnitDefinition.all).map(
                ([type, d]) =>
                    (d?.size || 10) * COLLISION_RADIUS_SCALE * HeroGrowth.maxBodyScale(type),
            ),
        );
        sim.targetLevelMemo = new WeakMap();
    }
    static visibility(sim) {
        sim.visionFields = [null, null];
    }
    static initialize(sim, { newMatch = false, maintenance = false } = {}) {
        // 저장 경계 재구성은 같은 타임라인에 남는다. AI가 이미 본 명령 영수증도 유지한다.
        if (!maintenance) {
            sim.runtimeEpoch = (sim.runtimeEpoch || 0) + 1;
            sim.perfStats = createLocalPerfStats();
            sim.commandReceipts = [];
        }
        this.collision(sim);
        this.spatial(sim);
        this.visibility(sim);
        sim.navigation = new TerrainNavigation(sim);
        sim._perfCollect = null;
        if (newMatch || !sim.balanceStats) sim.balanceStats = createLocalBalanceStats();
    }
    static invalidate(sim) {
        sim.runtimeEpoch = (sim.runtimeEpoch || 0) + 1;
        this.visibility(sim);
        sim.runtimeIndexTick = -1;
        sim.areaDamageQueries.depth = 0;
        sim.buildingSpatialDirty = true;
        sim.collisionStartCount = 0;
        sim.navigation.motion = new UnitMotion(sim.navigation);
        sim.rebuildRuntimeIndexes();
    }
}

class StrategySim {
    // Root extensions authored by trusted missions are authoritative by default.
    // Runtime owners declare only the local/derived exclusions; entity owners keep
    // their existing StateContracts and serialization.
    static stateContract = new StateContract(
        {},
        {
            presentation: ['events', 'perfStats', 'balanceStats', '_perfCollect'],
            derived: [
                'chargedHeldIds',
                'campaignUpgradeSets',
                'world',
                'tps',
                'time',
                'disposed',
                'runtimeEpoch',
                'commandReceipts',
                'collisionStartFx',
                'collisionStartFy',
                'collisionStartCount',
                'collisionMaxStepMovementFP',
                'unitSpatial',
                'buildingSpatial',
                'buildingSpatialDirty',
                'maxBuildingRadius',
                'unitById',
                'buildingById',
                'unitIndexById',
                'runtimeIndexTick',
                'areaDamageQueries',
                'maxUnitRadius',
                'targetLevelMemo',
                'visionFields',
                'navigation',
                '_selfDestructQueue',
                '_drainingSelfDestruct',
            ],
        },
    );
    static createForMatch({
        seed,
        rules = GameRuleDefinition.current,
        decks,
        campaignUpgrades,
    } = {}) {
        return new StrategySim(seed, rules, decks, campaignUpgrades, { startingBaseRice: true });
    }
    constructor(
        seed,
        rules = GameRuleDefinition.current,
        decks = [LaunchRules.starterDeck, LaunchRules.starterDeck],
        campaignUpgrades = CampaignUpgrades.none(),
        { mapDescriptor, prepareNavigation = true, startingBaseRice = false } = {},
    ) {
        this.seed = seed >>> 0;
        this.decks = StateValue.freeze(LaunchRules.normalizeDeckPair(decks));
        this.rules = rules || GameRuleDefinition.current;
        this.campaignUpgrades = StateValue.freeze(
            CampaignUpgrades.normalizePair(campaignUpgrades, !!this.rules.campaign),
        );
        CampaignUpgrades.index(this);
        this.tps = RangeUtil.clamp(
            Math.round(Number(this.rules?.simulation?.tps) || SIM_TPS),
            10,
            30,
        );
        this.time = SimulationTiming.time(this.tps);
        // Authored presentation scenes can provide their final map directly.
        this.mapDescriptor =
            mapDescriptor ??
            MapGeneration.generateMapDescriptor({
                rules: this.rules,
                seed: this.seed,
                roundNumber: this.rules?.roundNumber || 1,
            });
        StateValue.freeze(this.mapDescriptor);
        this.world = WorldContext.fromMap(this.mapDescriptor);
        this.tick = 0;
        this.seq = 0;
        this.units = [];
        this.buildings = [];
        this.constructionOrders = [];
        this.navigationAdmissions = [];
        this.projectiles = [];
        this.unitLobProjectiles = [];
        this.unitThornProjectiles = [];
        this.events = [];
        this.scheduled = new Map();
        const opening = StartingResources.create(this.rules);
        this.wallet = opening.wallet;
        this.premiumWallet = opening.premiumWallet;
        this.harvestIncome = { basic: [0, 0], premium: [0, 0] };
        const campaign = this.rules.campaign;
        this.launchRangeLevel = [campaign?.startingLaunchRangeLevel ?? 0, 0];
        this.launchDeployments = [];
        this.heroes = this.decks.map((deck) => HeroDeployment.emptySlots(deck));
        this.heroRecovery = this.decks.map((deck) => HeroDeployment.emptySlots(deck));
        this.heroGrowth = this.decks.map((deck) => HeroGrowth.emptySlots(deck));
        this.cardAmmo = CardAmmo.create(this.decks);
        // Per-side match totals for the result screen: shots fired, grains sent, enemy units killed.
        this.launchStats = { launches: [0, 0], sent: [0, 0], kills: [0, 0] };
        this.unitResultStats = UnitResultStats.create();
        this.capturePoints = this.mapDescriptor.capturePoints.map((point) =>
            createCapturePoint(point),
        );

        SimulationRuntimeState.initialize(this, { newMatch: true });

        this.flags = CloneUtil.clone(this.mapDescriptor.flags);
        const baseSites = [this.createBase(0), this.createBase(1)];
        // Campaign positions use ordinary outpost ownership and construction completion.
        if (campaign) {
            for (const [side, ids] of [
                campaign.friendlyOutposts ?? [],
                campaign.enemyOutposts,
            ].entries()) {
                for (const id of ids) {
                    const point = this.capturePoints.find((p) => p.id === id);
                    if (!point) throw new Error(`캠페인 거점이 없습니다: ${id}`);
                    const outpost = this.spawnOutpost(point, side);
                    outpost.hp = outpost.maxHp;
                    this.completeConstruction(outpost);
                }
            }
        }
        // Landed units march straight to the enemy main base.
        for (const side of [0, 1]) {
            const enemy = this.buildings.find((b) => b.id === 'base' + (1 - side));
            this.flags[side] = { x: enemy.x, y: enemy.y, forced: false };
        }
        const missionState = CampaignMission.initialize(this);
        if (missionState) this.campaignMission = missionState;
        // A blighted stage's spore sacs and their captives (SporeSac): only in a stage that declares them.
        SporeSac.initialize(this);
        // A blighted stage's blight roots and their fields (BlightField): only in a stage that declares them.
        BlightField.initialize(this);
        // A blighted stage's fog arrivals (FogArrival) and black cannons (BlackCannon): only in a stage that
        // declares them.
        FogArrival.initialize(this);
        BlackCannon.initialize(this);
        // A blighted stage's boss and its escorts (BlightBoss): only in a stage that declares one.
        BlightBoss.initialize(this);
        // A new card's practice targets (CampaignPractice): only in a stage that declares a practice.
        CampaignPractice.initialize(this);
        // The stage's side goal (SideGoal), after every device it reads: only in a stage that declares one.
        SideGoal.initialize(this);
        if (startingBaseRice) for (const site of baseSites) OutpostHarvest.seedBaseRice(this, site);
        // Loading: every radius bucket's chunk and portal structure, before the first tick asks for a field.
        if (prepareNavigation) this.navigation.prepare();
    }
    dispose(reason = 'disposed') {
        if (this.disposed) return false;
        this.disposed = true;
        return true;
    }
    terrainAt(x, y) {
        return TerrainQuery.at(this.mapDescriptor, x, y, this.world.terrain.surfaces);
    }
    terrainMovementMultiplier(x, y, nextX = x, nextY = y) {
        const current = this.terrainAt(x, y),
            next = this.terrainAt(nextX, nextY);
        // 다리 footprint는 평지이며 강 패널티를 완전히 제거한다.
        if (!current.bridge && !next.bridge && (current.river || next.river))
            return RIVER_MOVEMENT_MULTIPLIER;
        const fromH = Number(current.surfaceElevation) || 0,
            toH = Number(next.surfaceElevation) || 0;
        if (toH <= fromH + 0.002) return 1;
        // Every authored ramp is a transition between two integer levels. Slowdown is
        // based on progress across that transition, so 1→2 behaves exactly like 0→1.
        const progress =
            next.ramp != null ? Number(next.rampProgress) || 0 : current.ramp != null ? 1 : 0;
        if (progress < 0.25) return 1;
        if (progress < 0.5) return 0.85;
        if (progress < 0.75) return 0.7;
        return 0.5;
    }

    rebuildRuntimeIndexes() {
        for (let i = 0; i < (this.units || []).length; i++)
            if (!(this.units[i] instanceof Unit)) this.units[i] = Unit.fromState(this.units[i]);
        this.unitById.clear();
        this.buildingById.clear();
        this.unitIndexById.clear();
        for (let i = 0; i < this.units.length; i++) {
            const u = this.units[i];
            this.unitById.set(u.id, u);
            this.unitIndexById.set(u.id, i);
        }
        for (const b of this.buildings) this.buildingById.set(b.id, b);
        this.unitSpatial.clear();
        for (let i = 0; i < this.units.length; i++) {
            const u = this.units[i];
            if (u.alive)
                this.unitSpatial.insert(
                    i,
                    u.x,
                    u.y,
                    StrategySim.spatialGroup(u.side, UnitFlight.airborne(u)),
                );
        }
        this.runtimeIndexTick = this.tick;
        this.ensureBuildingSpatial();
    }
    entityRefById(id, kind = null) {
        if (id == null) return null;
        if (kind !== 'building') {
            const unit = this.unitById.get(id) || this.units.find((u) => u.id === id);
            if (unit) return { entity: unit, isBuilding: false };
        }
        if (kind !== 'unit') {
            const building = this.buildingById.get(id) || this.buildings.find((b) => b.id === id);
            if (building) return { entity: building, isBuilding: true };
        }
        return null;
    }
    liveEntityRefById(id, kind = null) {
        const ref = this.entityRefById(id, kind);
        if (!ref) return null;
        const alive = ref.isBuilding ? ref.entity.alive !== false : !!ref.entity.alive;
        return alive ? ref : null;
    }
    markBuildingSpatialDirty() {
        this.buildingSpatialDirty = true;
        if (this.navigation) this.navigation.sceneTick = -1;
    }
    ensureBuildingSpatial() {
        if (this.buildingSpatialDirty) {
            this.buildingSpatial.clear();
            for (let i = 0; i < this.buildings.length; i++) {
                const b = this.buildings[i];
                if (b && b.alive !== false) this.buildingSpatial.insert(i, b.x, b.y);
            }
            this.buildingSpatialDirty = false;
        }
    }
    // Buildings whose cell the circle's bounding square covers (candidates, not a distance test), as indices into
    // this.buildings in grid order, written to `list`. Returns the count.
    nearbyBuildingIndices(x, y, r, list) {
        this.ensureBuildingSpatial();
        list.reserve(this.buildings.length);
        return (list.count = this.buildingSpatial.queryCircleInto(x, y, r, list.items));
    }
    // Groups 0 and 1 are each side's ground units, 2 every other side, 3 and 4 each side's flying units: a side
    // query (targeting, contacts, knockback) reads only one layer, so flyers drop out of ground queries by group.
    static spatialGroup(side, airborne = false) {
        if (side !== 0 && side !== 1) return 2;
        return airborne ? 3 + side : side;
    }
    // A moved unit changes cell (and so bucket order) only when its cell changes; a dead one leaves the grid.
    syncUnitSpatial(u) {
        if (this.runtimeIndexTick !== this.tick || !u) return;
        const index = this.unitIndexById.get(u.id);
        if (index == null) return;
        if (index < this.collisionStartCount)
            this.collisionMaxStepMovementFP = Math.max(
                this.collisionMaxStepMovementFP,
                fixedMath.hypot(
                    u.fx - this.collisionStartFx[index],
                    u.fy - this.collisionStartFy[index],
                ),
            );
        if (u.alive)
            this.unitSpatial.move(
                index,
                u.x,
                u.y,
                StrategySim.spatialGroup(u.side, UnitFlight.airborne(u)),
            );
        else if (this.unitSpatial.keyOf(index) !== this.unitSpatial.keyAt(u.x, u.y))
            this.unitSpatial.remove(index);
    }
    addRuntimeUnit(u) {
        if (!u.behaviorState) u.behaviorState = {};
        if (this.runtimeIndexTick !== this.tick || !u) return;
        const index = this.units.length - 1;
        this.unitById.set(u.id, u);
        this.unitIndexById.set(u.id, index);
        if (u.alive)
            this.unitSpatial.insert(
                index,
                u.x,
                u.y,
                StrategySim.spatialGroup(u.side, UnitFlight.airborne(u)),
            );
    }
    // Units whose cell the circle's bounding square covers (candidates, not a distance test), as indices into
    // this.units in grid order, written to `list`; `side` null reads every side and both layers, `airborne` picks
    // the side's flying layer instead of its ground one. Returns the count.
    nearbyUnits(x, y, r, side, list, airborne = false) {
        if (this.runtimeIndexTick !== this.tick) this.rebuildRuntimeIndexes();
        list.reserve(this.units.length);
        const count = (list.count = this.unitSpatial.queryCircleInto(
            x,
            y,
            r,
            list.items,
            side == null ? -1 : StrategySim.spatialGroup(side, airborne),
        ));
        if (this._perfCollect) {
            this._perfCollect.spatialQueries++;
            this._perfCollect.spatialCandidates += count;
            if (side != null) this._perfCollect.sideSpatialQueries++;
        }
        return count;
    }
    // nearbyUnits of the attacker's enemy side, kept only for living hostile combat units (grid order).
    nearbyHostileUnits(attackerSide, x, y, r, list) {
        if (attackerSide !== 0 && attackerSide !== 1) return (list.count = 0);
        const found = this.nearbyUnits(x, y, r, 1 - attackerSide, list),
            items = list.items;
        let count = 0;
        for (let k = 0; k < found; k++)
            if (this.isHostileCombatUnit(attackerSide, this.units[items[k]]))
                items[count++] = items[k];
        return (list.count = count);
    }
    ensureCollisionBuffers(n) {
        if (this.collisionStartFx.length >= n) return;
        let cap = Math.max(64, this.collisionStartFx.length);
        while (cap < n) cap *= 2;
        const startX = new Int32Array(cap),
            startY = new Int32Array(cap);
        startX.set(this.collisionStartFx);
        startY.set(this.collisionStartFy);
        this.collisionStartFx = startX;
        this.collisionStartFy = startY;
    }
    captureCollisionStepStarts() {
        const n = this.units.length;
        this.ensureCollisionBuffers(n);
        for (let i = 0; i < n; i++) {
            const u = this.units[i];
            this.collisionStartFx[i] = u?.fx ?? Math.round((u?.x || 0) * FP);
            this.collisionStartFy[i] = u?.fy ?? Math.round((u?.y || 0) * FP);
        }
        this.collisionStartCount = n;
        this.collisionMaxStepMovementFP = 0;
    }

    // Launch shots arrive with their damage already resolved; armor and terrain apply on impact.
    spawnProjectile(params) {
        this.projectiles.push(
            new Projectile({
                alive: true,
                launchX: params.x,
                launchY: params.y,
                ...params,
                trajectoryPolicy: params.trajectoryPolicy || 'lockedPoint',
                lockedAimX: Number(params.lockedAimX) || 0,
                lockedAimY: Number(params.lockedAimY) || 0,
                targetLost: false,
                terrainMiss: false,
                damage: Math.max(1, Math.round(Number(params.damage) || 0)),
                sourceFriendlySide: null,
                impactAbility: false,
                sourceDamageResolved: true,
            }),
        );
    }
    canAttackEntity(sourceType, target, isBuilding = false) {
        const d = UnitDefinition.get(sourceType) || BuildingDefinition.get(sourceType);
        return isBuilding
            ? (d?.canAttackBuildings ?? !!d?.canAttackGround)
            : !d || !!d.canAttackGround;
    }
    terrainLevelAt(x, y) {
        return this.world.terrain.surfaces.levelAt(x, y);
    }
    terrainRangedSource(sourceType) {
        const d = UnitDefinition.get(sourceType) || BuildingDefinition.get(sourceType) || null;
        if (!d) return false;
        return (
            !!d.projectile ||
            !!d.continuous ||
            !!d.lobAttack ||
            !!d.thornAttack ||
            Number(d.range) > 100
        );
    }
    terrainAttackContext(sourceType, sourceEntityId, target, isBuilding = false) {
        const source = sourceEntityId
            ? this.unitById.get(sourceEntityId) ||
              this.buildingById.get(sourceEntityId) ||
              this.units.find((u) => u.id === sourceEntityId && u.alive) ||
              this.buildings.find((b) => b.id === sourceEntityId && b.alive !== false)
            : null;
        if (!source || !target) return null;
        const sourceDef =
            UnitDefinition.get(source.type) ||
            BuildingDefinition.get(source.type) ||
            UnitDefinition.get(sourceType) ||
            BuildingDefinition.get(sourceType) ||
            {};
        return {
            source,
            sourceLevel: this.terrainLevelAt(source.x, source.y),
            targetLevel: this.terrainLevelAt(target.x, target.y),
        };
    }
    markTerrainAttackReveal(sourceType, sourceEntityId, target, isBuilding = false) {
        const ctx = this.terrainAttackContext(sourceType, sourceEntityId, target, isBuilding);
        if (!ctx || ctx.sourceLevel <= ctx.targetLevel) return false;
        const side = target.side;
        if (side !== 0 && side !== 1) return false;
        const until = this.tick + this.time.ceilTicks(TERRAIN_ATTACK_REVEAL_MS);
        if (ctx.source instanceof Unit)
            ctx.source.status[side === 0 ? 'terrainRevealUntil0' : 'terrainRevealUntil1'] =
                Math.max(
                    Number(
                        ctx.source.status[
                            side === 0 ? 'terrainRevealUntil0' : 'terrainRevealUntil1'
                        ],
                    ) || 0,
                    until,
                );
        else
            ctx.source[side === 0 ? 'terrainRevealUntil0' : 'terrainRevealUntil1'] = Math.max(
                Number(ctx.source[side === 0 ? 'terrainRevealUntil0' : 'terrainRevealUntil1']) || 0,
                until,
            );
        this.events.push({
            type: 'terrainAttackReveal',
            side,
            x: ctx.source.x,
            y: ctx.source.y,
            sourceId: ctx.source.id,
            sourceType: ctx.source.type,
            untilTick: until,
        });
        return true;
    }
    terrainUphillMiss(sourceType, sourceEntityId, target, isBuilding = false, key = '') {
        if (!this.terrainRangedSource(sourceType)) return false;
        const ctx = this.terrainAttackContext(sourceType, sourceEntityId, target, isBuilding);
        if (!ctx || ctx.sourceLevel >= ctx.targetLevel) return false;
        const v = HashUtil.hash(
            `${key || this.tick}|${ctx.source.id}|${target.id}|${ctx.sourceLevel}>${ctx.targetLevel}|uphill`,
        );
        return (v & 1) === 0;
    }

    // The deadline belongs to the site, not a destroyed building or its former owner.
    static validateCaptureCooldowns(state, time) {
        const definition = BuildingDefinition.get(BuildingDefinition.forRole('outpost'));
        const duration = time.ceilTicks(definition.rebuildCooldownMs);
        for (const cp of state.capturePoints) {
            if (cp.rebuildUntilTick === undefined) continue;
            if (
                !Number.isSafeInteger(cp.rebuildUntilTick) ||
                cp.rebuildUntilTick <= state.tick ||
                cp.rebuildUntilTick > state.tick + duration ||
                cp.fixed ||
                cp.enabled !== false ||
                cp.owner !== null ||
                cp.outpostId !== null
            )
                throw new Error('게임 snapshot의 거점 재건 대기 상태가 잘못되었습니다.');
        }
    }

    releaseCaptureForBuilding(buildingId) {
        const cp = this.capturePoints.find((p) => p.outpostId === buildingId);
        if (!cp) return;
        OutpostHarvest.release(this, cp);
        cp.owner = null;
        cp.outpostId = null;
        cp.enabled = false;
        if (cp.fixed) return;
        const definition = BuildingDefinition.get(BuildingDefinition.forRole('outpost'));
        cp.rebuildUntilTick = this.tick + this.time.ceilTicks(definition.rebuildCooldownMs);
        this.events.push({ type: 'captureLost', captureId: cp.id, x: cp.x, y: cp.y });
    }

    addBuilding(building) {
        this.buildings.push(building);
        this.buildingById.set(building.id, building);
        this.markBuildingSpatialDirty();
        return building;
    }

    spawnOutpost(cp, side) {
        // Even direct construction callers must respect a destroyed site's lock.
        if (cp.fixed || cp.rebuildUntilTick !== undefined) return null;
        const d = BuildingDefinition.get(BuildingDefinition.forRole('outpost'));
        const id = 'outpost-' + cp.id + '-' + ++this.seq;
        const construction = ConstructionRules.create(d.construction, this.tick);
        const outpost = new Building({
            id,
            type: BuildingDefinition.forRole('outpost'),
            side,
            x: cp.x,
            y: cp.y,
            hp: ConstructionRules.healthAt(construction, d.hp),
            maxHp: d.hp,
            captureId: cp.id,
            construction,
        });
        this.addBuilding(outpost);
        this.releaseUnitsInside(outpost);
        cp.owner = null;
        cp.outpostId = id;
        cp.enabled = false;
        this.events.push({
            type: 'captureStarted',
            side,
            captureId: cp.id,
            x: cp.x,
            y: cp.y,
            outpostId: id,
        });
        return outpost;
    }

    // A new body appears where units may already stand (an outpost rises among the units that claimed the point).
    // Walls only push a disc from outside, so a unit left inside would stay there: move each ground unit the body
    // covers to the nearest open spot, in unit order.
    releaseUnitsInside(building) {
        const navigation = this.navigation,
            reach = BuildingDefinition.get(building.type)?.size || 0;
        for (const u of this.units) {
            if (!u.alive || UnitFlight.airborne(u)) continue;
            const radius = this.unitRadius(u);
            if (fixedMath.hypot(u.x - building.x, u.y - building.y) >= radius + reach) continue;
            navigation.sync();
            if (navigation.field.pointClear(u.x, u.y, radius)) continue;
            if (navigation.field.nearestExterior(u.x, u.y, radius, null, RELEASE_SPOT))
                navigation.motion.commit(u, RELEASE_SPOT);
        }
    }

    completeConstruction(building) {
        building.construction = null;
        const cp = this.capturePoints.find((p) => p.outpostId === building.id);
        if (!cp) return;
        cp.owner = building.side;
        cp.harvest = OutpostHarvest.create();
        this.events.push({
            type: 'captureComplete',
            side: building.side,
            captureId: cp.id,
            lane: cp.lane,
            label: cp.label,
            x: cp.x,
            y: cp.y,
            outpostId: building.id,
        });
    }

    assignConstructionWorkers() {
        // Query the existing index around each unfinished structure, rather than
        // searching every capture point from every unit. Keep valid assignments.
        const near = CONSTRUCTION_QUERY;
        for (const b of this.buildings) {
            if (b.alive === false || !b.construction) continue;
            const count = this.nearbyUnits(b.x, b.y, CAPTURE_RADIUS, b.side, near);
            for (let k = 0; k < count; k++) {
                const u = this.units[near.items[k]];
                if (
                    !u?.alive ||
                    SporeSac.bound(u) ||
                    !UnitDefinition.get(u.type)?.construction ||
                    fixedMath.hypot(u.x - b.x, u.y - b.y) > CAPTURE_RADIUS
                )
                    continue;
                const current =
                    u.constructionWork && this.buildingById.get(u.constructionWork.targetId);
                if (current?.alive !== false && current?.construction && current.side === u.side)
                    continue;
                u.constructionWork = {
                    targetId: b.id,
                    phase: 'approach',
                    phaseStartedAtTick: this.tick,
                    phaseEndsAtTick: null,
                    cycleStartedAtTick: null,
                    nextHitTick: this.tick + this.time.ceilTicks(ConstructionRules.cooldownMs),
                    lastHitTick: null,
                };
            }
        }
    }
    constructionSite(u) {
        const work = u.constructionWork;
        if (!work) return null;
        const site = this.buildingById.get(work.targetId);
        if (
            !site ||
            site.alive === false ||
            (!site.construction && work.phase !== 'recover') ||
            site.side !== u.side ||
            fixedMath.hypot(u.x - site.x, u.y - site.y) > CAPTURE_RADIUS
        )
            return null;
        return site;
    }
    constructionWorkerAvailable(u) {
        const m = u.impactMotion;
        return (
            !!u.alive &&
            (!m || (m.heightFP === 0 && m.vzFP <= 0 && this.tick >= m.recoverUntilTick))
        );
    }
    constructionContact(u, b, range) {
        return (
            this.constructionWorkerAvailable(u) &&
            this.terrainLevelAt(u.x, u.y) === this.terrainLevelAt(b.x, b.y) &&
            fixedMath.hypot(u.x - b.x, u.y - b.y) <=
                this.interactionDistance(u, b, 'construction', range)
        );
    }
    setConstructionPhase(work, phase, start = this.tick, end = null) {
        work.phase = phase;
        work.phaseStartedAtTick = start;
        work.phaseEndsAtTick = end;
    }
    resetConstructionCycle(work, phase, nextHitTick = null) {
        work.cycleStartedAtTick = null;
        work.nextHitTick = nextHitTick;
        this.setConstructionPhase(work, phase);
    }
    beginConstructionRecovery(u, b, work) {
        const dx = u.x - b.x,
            dy = u.y - b.y,
            length = fixedMath.hypot(dx, dy) || 1;
        work.retreatX = u.x + (dx / length) * ConstructionRules.retreatDistance;
        work.retreatY = u.y + (dy / length) * ConstructionRules.retreatDistance;
        this.setConstructionPhase(
            work,
            'recover',
            this.tick,
            this.tick +
                Math.max(
                    1,
                    Math.round(
                        this.time.ceilTicks(ConstructionRules.cooldownMs) *
                            ConstructionRules.phaseRatios.recoverEnd,
                    ),
                ),
        );
    }
    updateConstructionWork(u, d, speed) {
        const work = u.constructionWork,
            b = this.constructionSite(u),
            ability = d.construction;
        if (!work) return false;
        if (!ability || !b) {
            u.constructionWork = null;
            return false;
        }
        if (!this.constructionWorkerAvailable(u)) {
            if (work.phase !== 'defend')
                this.resetConstructionCycle(work, 'approach', work.nextHitTick);
            return true;
        }
        const cycle = this.time.ceilTicks(ConstructionRules.cooldownMs),
            recoverTicks = Math.max(
                1,
                Math.round(cycle * ConstructionRules.phaseRatios.recoverEnd),
            );
        const prepareTicks = Math.max(
            1,
            Math.round(
                cycle *
                    (ConstructionRules.phaseRatios.strikeStart -
                        ConstructionRules.phaseRatios.recoverEnd),
            ),
        );
        const clearance = this.buildingClearanceDistance(u, b),
            dx = u.x - b.x,
            dy = u.y - b.y,
            distance = fixedMath.hypot(dx, dy),
            nx = distance > 0 ? dx / distance : 1,
            ny = distance > 0 ? dy / distance : 0;
        if (work.phase === 'recover') {
            if (this.tick < work.phaseEndsAtTick) {
                this.moveToward(u, work.retreatX, work.retreatY, speed);
                return true;
            }
            this.setConstructionPhase(work, 'approach');
        }
        if (!b.construction) {
            u.constructionWork = null;
            return false;
        }
        if (
            ConstructionRules.project(b.construction, ability.workPerHit, this.wallet[u.side])
                .workAdded === 0
        ) {
            this.resetConstructionCycle(work, 'waiting');
            return true;
        }
        if (work.phase === 'waiting') {
            work.nextHitTick = this.tick + cycle;
            this.setConstructionPhase(work, 'approach');
        }
        if (work.phase === 'defend') this.setConstructionPhase(work, 'approach');
        if (work.phase === 'approach') {
            const readyDistance = clearance + ConstructionRules.retreatDistance;
            if (distance < readyDistance - 1) {
                this.moveToward(u, b.x + nx * readyDistance, b.y + ny * readyDistance, speed);
                return true;
            }
            if (
                distance > readyDistance + 1 ||
                this.terrainLevelAt(u.x, u.y) !== this.terrainLevelAt(b.x, b.y)
            ) {
                this.moveToGoal(
                    u,
                    NavigationGoal.range(b.x, b.y, readyDistance, 0, true, true),
                    speed,
                );
                return true;
            }
            work.cycleStartedAtTick = this.tick;
            const chargeTicks = Math.max(
                1,
                Math.ceil(
                    (Math.max(0, distance - clearance - ConstructionRules.contactTolerance) *
                        this.tps) /
                        Math.max(0.01, speed * ConstructionRules.chargeSpeedMultiplier),
                ),
            );
            this.setConstructionPhase(
                work,
                'prepare',
                this.tick,
                Math.max(this.tick + prepareTicks, (work.nextHitTick ?? 0) - chargeTicks + 1),
            );
        }
        if (work.phase === 'prepare' && this.tick >= work.phaseEndsAtTick) {
            this.setConstructionPhase(
                work,
                'strike',
                this.tick,
                this.tick + this.time.ceilTicks(ConstructionRules.chargeTimeoutMs),
            );
        }
        if (work.phase === 'strike') {
            if (this.tick >= work.phaseEndsAtTick) {
                this.resetConstructionCycle(work, 'approach');
                return true;
            }
            // Retain the pre-movement position; the resolver compares it with the
            // collision-corrected position, not merely the intended target or timer.
            work.strikeFromFx = u.fx;
            work.strikeFromFy = u.fy;
            work.strikeAttemptTick = this.tick;
            this.moveToGoal(
                u,
                InteractionGeometry.goal(u, b, 'construction', 0),
                speed * ConstructionRules.chargeSpeedMultiplier,
            );
        }
        return true;
    }
    resolveConstructionHits() {
        // Insertion order preserves first-started/map order. Within a structure,
        // unit ID breaks simultaneous-hit ties; a completed project cannot overpay.
        for (const b of this.buildings) {
            if (b.alive === false || !b.construction) continue;
            const candidates = CONSTRUCTION_QUERY;
            this.nearbyUnits(b.x, b.y, CAPTURE_RADIUS, b.side, candidates);
            candidates.sort((a, c) =>
                String(this.units[a].id) < String(this.units[c].id)
                    ? -1
                    : String(this.units[a].id) > String(this.units[c].id)
                      ? 1
                      : 0,
            );
            for (let k = 0; k < candidates.count; k++) {
                if (!b.construction) break;
                const u = this.units[candidates.items[k]],
                    work = u.constructionWork,
                    ability = UnitDefinition.get(u.type)?.construction;
                if (
                    !work ||
                    work.targetId !== b.id ||
                    work.phase !== 'strike' ||
                    work.strikeAttemptTick !== this.tick
                )
                    continue;
                if (!ability || !this.constructionContact(u, b, ability.range)) continue;
                const beforeDistance = fixedMath.hypot(
                        work.strikeFromFx / FP - b.x,
                        work.strikeFromFy / FP - b.y,
                    ),
                    afterDistance = fixedMath.hypot(u.x - b.x, u.y - b.y);
                if (beforeDistance - afterDistance < 1 / FP) continue;
                // Before its cooldown the worker keeps striking until it touches the wall. Once a hit is due,
                // the reach test above is the contact rule: a packed crowd can leave every worker pressed a
                // little short of the wall (never closer than its neighbours allow), and that must still
                // count however fast the workers walk.
                const touching =
                    afterDistance <=
                    this.buildingClearanceDistance(u, b) + ConstructionRules.contactTolerance;
                if (!touching && (work.nextHitTick === null || this.tick < work.nextHitTick))
                    continue;
                // Crowding or a speed change may bring the worker to contact
                // before its cooldown. Recoil without credit and retry later;
                // remaining pressed against the boundary cannot become a hit.
                if (work.nextHitTick !== null && this.tick < work.nextHitTick) {
                    this.beginConstructionRecovery(u, b, work);
                    continue;
                }
                const progress = b.construction,
                    applied = ConstructionRules.project(
                        progress,
                        ability.workPerHit,
                        this.wallet[u.side],
                    );
                if (applied.workAdded === 0) {
                    this.resetConstructionCycle(work, 'waiting');
                    continue;
                }
                const beforeHp = ConstructionRules.healthAt(progress, b.maxHp);
                progress.workDone = applied.workDone;
                progress.invested = applied.invested;
                this.wallet[u.side] -= applied.spend;
                b.hp += ConstructionRules.healthAt(progress, b.maxHp) - beforeHp;
                work.lastHitTick = this.tick;
                work.cycleStartedAtTick = this.tick;
                work.nextHitTick = this.tick + this.time.ceilTicks(ConstructionRules.cooldownMs);
                this.beginConstructionRecovery(u, b, work);
                const dx = u.x - b.x,
                    dy = u.y - b.y,
                    distance = fixedMath.hypot(dx, dy) || 1,
                    radius = BuildingDefinition.get(b.type).size;
                this.events.push({
                    type: 'constructionHit',
                    side: u.side,
                    sourceId: u.id,
                    sourceType: u.type,
                    targetId: b.id,
                    x: b.x,
                    y: b.y,
                    contactX: b.x + (dx / distance) * radius,
                    contactY: b.y + (dy / distance) * radius,
                    workAdded: applied.workAdded,
                    spend: applied.spend,
                    workDone: progress.workDone,
                    invested: progress.invested,
                });
                if (applied.complete) this.completeConstruction(b);
            }
        }
    }

    // The side that alone holds the place (x, y) this tick, or null: living ground soldiers within CAPTURE_RADIUS
    // in clear terrain line count, and a side holds it when it has one there and the other side has none. The one
    // presence rule of a capture point.
    capturePresence(x, y) {
        let hostPresence = 0,
            guestPresence = 0;
        const count = this.nearbyUnits(x, y, CAPTURE_RADIUS, null, CAPTURE_QUERY);
        for (let k = 0; k < count; k++) {
            const u = this.units[CAPTURE_QUERY.items[k]];
            if (
                !u?.alive ||
                (u.side !== 0 && u.side !== 1) ||
                !!UnitDefinition.get(u.type)?.captureExcluded ||
                UnitFlight.airborne(u) ||
                SporeSac.bound(u)
            )
                continue;
            if (fixedMath.hypot(u.x - x, u.y - y) > CAPTURE_RADIUS) continue;
            if (!this.world.terrain.field.polygonSegmentClear(u.x, u.y, x, y, 0)) continue;
            if (u.side === 0) hostPresence++;
            else guestPresence++;
        }
        if (hostPresence > 0 && guestPresence === 0) return 0;
        if (guestPresence > 0 && hostPresence === 0) return 1;
        return null;
    }
    updateCapturePoints() {
        for (const cp of this.capturePoints) {
            if (cp.fixed) continue;
            if (cp.rebuildUntilTick !== undefined) {
                if (this.tick < cp.rebuildUntilTick) continue;
                delete cp.rebuildUntilTick;
                cp.enabled = true;
            }
            if (cp.owner != null || !cp.enabled) continue;
            const side = this.capturePresence(cp.x, cp.y);
            if (side !== null) this.spawnOutpost(cp, side);
        }
        this.assignConstructionWorkers();
    }

    createBase(side) {
        const bp =
            side === 0
                ? this.mapDescriptor?.spawns?.host || this.world.bases[0]
                : this.mapDescriptor?.spawns?.guest || this.world.bases[1];
        const type = BuildingDefinition.forRole('mainBase'),
            hp = BuildingDefinition.get(type).hp;
        const building = this.addBuilding(
            new Building({ id: 'base' + side, type, side, x: bp.x, y: bp.y, hp, maxHp: hp }),
        );
        const rateScale = side === 1 ? (this.rules.campaign?.pace?.incomeScale ?? 1) : 1;
        const site = createCapturePoint(
            {
                id: 'base-' + side,
                x: bp.x,
                y: bp.y,
                fixed: true,
                cropHalfTurn: side === 1,
                label: '본진',
                miningPerSecond:
                    Math.round(LaunchRules.baseIncomePerSecond * rateScale * 100) / 100,
            },
            building,
        );
        this.capturePoints.push(site);
        return site;
    }

    spawnUnit(side, type, x, y) {
        const d = UnitDefinition.get(type);
        if (this.world.terrain.active) {
            const q = { x, y };
            if (
                !this.world.terrain.field.nearestOpen(x, y, this.unitRadius(type) + 1, 256, null, q)
            )
                throw new Error(`생성 위치에 지상 공간이 없습니다: ${type} (${x},${y})`);
            x = q.x;
            y = q.y;
        }
        const u = new Unit({
            id: 'u' + ++this.seq,
            type,
            side,
            fx: Math.round(x * FP),
            fy: Math.round(y * FP),
            x,
            y,
            hp: d.hp,
            maxHp: d.hp,
            alive: true,
        });
        if (d.growsCannon) ForwardCannon.plant(this, u, d.growsCannon);
        if (d.cannonRider) CannonRider.land(this, u, d.cannonRider);
        this.giveCampaignUpgrade(u);
        // A blighted stage's enemy is created blighted (Blight): only in a stage that declares it.
        Blight.mark(this, u);
        UnitWhisper.created(this, d);
        if (d.rooting) this.rooting = true;
        this.units.push(u);
        this.ensureCollisionBuffers(this.units.length);
        const birth = this.units.length - 1;
        this.collisionStartFx[birth] = u.fx;
        this.collisionStartFy[birth] = u.fy;
        this.collisionStartCount = this.units.length;
        this.addRuntimeUnit(u);
        return u;
    }
    // What its side's campaign upgrades give a soldier when it joins that side (created, or changed side).
    giveCampaignUpgrade(u) {
        const d = UnitDefinition.get(u.type);
        // A campaign upgrade counted per soldier (CampaignUpgrades): only in a match that has it on.
        const upgrade = CampaignUpgrades.soldierState(this, u.side, u.type);
        if (upgrade) u.campaignUpgrade = upgrade;
        // Campaign upgrade `chainLinks`: its chain is created with more links (UnitChainAttack.links).
        const chainLinks =
            d.chainAttack && CampaignUpgrades.effect(this, u.side, u.type, 'chainLinks');
        if (chainLinks) u.chain = UnitChainAttack.initialState(chainLinks);
    }
    // A living soldier joins `side` where it stands (Blight.convert): its id, health, place and motion stay.
    // Everything that named its old enemies or served its old side ends here, so from the next thing it does it is
    // an ordinary soldier of the new side: it picks a target again, marches to that side's rally point, builds,
    // rides and clings for it, and carries that side's campaign upgrades. Its old allies stop being its targets
    // through the same per-tick checks that drop any target (canTargetUnit, isHostileCombatUnit), and a hit already
    // on its way to it from the side it joins does nothing (applyDamage). A leap it was making keeps its motion and
    // lands without its landing attack or burst. A hero is tied to its side by its deployment slot and cannot
    // change side.
    changeUnitSide(u, side) {
        const d = UnitDefinition.get(u.type),
            from = u.side;
        if (!u.alive || (side !== 0 && side !== 1) || side === from)
            throw new Error(`편을 바꿀 수 없는 유닛입니다: ${u.id} (${from} -> ${side})`);
        if (LaunchRules.isHeroType(u.type))
            throw new Error(`편을 바꿀 수 없는 병종입니다: ${u.type}`);
        // The attack it was making: the wind-up, a locked burst, a running spin, breath or chain, a charge,
        // a leap (pending or in the air: the body flies on, the landing is no attack).
        u.target = null;
        u.combat.cancelWindup();
        delete u.combat.burstAttack;
        if (d.spinAttack) UnitSpinAttack.cancel(this, u);
        if (d.burstAttack) UnitBurstAttack.cancel(this, u, d);
        if (d.breathAttack) UnitBreathAttack.stop(this, u, d);
        if (d.chainAttack) UnitChainAttack.stop(this, u, d);
        if (d.contactMelee) u.contactAttack = null;
        if (d.leapAttack) u.leapAttack = { phase: 'ready', cooldownUntil: 0 };
        // What it was doing for its old side: a construction job, a muzzle it held, a cannon it rode, its post.
        u.constructionWork = null;
        delete u.harvestJob;
        if (d.stickyCling) u.stickyCling = StickyCling.initialState();
        if (d.cannonRider) CannonRider.land(this, u, d.cannonRider);
        delete u.holdPost;
        if (u.launchHoldPointId) u.launchHoldPointId = null;
        delete u.campaignUpgrade;
        HeroAllyAura.forget(this, from, u.id);
        // Its shots still in the air go with it, so they pass through the side it joins.
        for (const shot of this.unitThornProjectiles) if (shot.sourceId === u.id) shot.side = side;
        for (const shot of this.unitLobProjectiles) if (shot.sourceId === u.id) shot.side = side;
        u.side = side;
        // Its chain is made again with the links of the side it joins (the Definition's, or that side's upgrade).
        if (d.chainAttack) u.chain = UnitChainAttack.initialState(d.chainAttack);
        this.giveCampaignUpgrade(u);
        // A soldier that grows a cannon (potato) roots again, for the side it joined.
        if (d.growsCannon) ForwardCannon.plant(this, u, d.growsCannon);
        // The side's layer of the spatial index (StrategySim.spatialGroup); the per-id indexes do not hold the side.
        this.syncUnitSpatial(u);
    }
    unitRadius(type) {
        return InteractionGeometry.unitRadius(type);
    }

    // Common geometry/interaction contract.
    // buildingClearanceDistance is the closest center distance allowed by
    // movement + static-building PBD. interactionDistance is gameplay reach.
    // Building interactions must stay reachable outside that physical envelope.
    buildingClearanceDistance(unitOrType, buildingOrType) {
        return InteractionGeometry.buildingClearance(unitOrType, buildingOrType);
    }

    interactionDistance(source, target, kind, extra = 0) {
        if (
            source &&
            target &&
            Number.isFinite(source.x) &&
            Number.isFinite(target.x) &&
            InteractionGeometry.requiresTerrainLine(source, kind, extra) &&
            !this.world.terrain.field.polygonSegmentClear(source.x, source.y, target.x, target.y, 0)
        )
            return -1;
        return InteractionGeometry.reach(source, target, kind, extra);
    }

    attackWindupTicksFor(d) {
        if (d?.rapidHitscan) return 0;
        const ms = Number.isFinite(Number(d?.attackWindupMs))
            ? Math.max(0, Math.round(Number(d.attackWindupMs)))
            : DEFAULT_ATTACK_WINDUP_MS;
        return this.time.ceilTicks(ms);
    }
    attackMoveRecoveryDurationTicks(u, d) {
        const ms = Number.isFinite(Number(d?.attackMoveRecoveryMs))
            ? Math.max(0, Math.round(Number(d.attackMoveRecoveryMs)))
            : d?.projectile
              ? DEFAULT_RANGED_MOVE_RECOVERY_MS
              : DEFAULT_MELEE_MOVE_RECOVERY_MS;
        return this.time.ceilTicks(ms);
    }

    tickAttackTimers(u) {
        u.combat.lastTimerTick = this.tick;
        if (u.hitFlash > 0) u.hitFlash--;
        if (u.attackFlash > 0) u.attackFlash--;
    }
    startAttackWindup(u, target, targetKind, d) {
        if (!u || !target) return false;
        u.combat.attackWindupStartedAt = this.tick;
        u.combat.attackWindupUntil = this.tick + this.attackWindupTicksFor(d);
        u.combat.attackWindupTargetId = target.id;
        u.combat.attackWindupTargetKind = targetKind;
        u.target = target.id;
        return true;
    }
    attackWindupTarget(u) {
        if (!u?.combat.attackWindupTargetId) return null;
        const ref = this.liveEntityRefById(
            u.combat.attackWindupTargetId,
            u.combat.attackWindupTargetKind,
        );
        return ref?.entity || null;
    }

    tickAttackWindup(u) {
        if (!u || !u.combat.attackWindupUntil) return false;
        return this.tick >= u.combat.attackWindupUntil;
    }
    attackReadyAfterWindup(u, target, targetKind, d) {
        if (d.rapidHitscan) return !this.attackCoolingDown(u, d);
        if ((u.combat.attackWindupUntil || 0) > 0) {
            if (!this.tickAttackWindup(u)) return false;
            u.combat.cancelWindup();
            u.target = target.id;
            return true;
        }
        if (this.attackCoolingDown(u, d)) return false;
        this.startAttackWindup(u, target, targetKind, d);
        return false;
    }
    // A sustained attack (SustainedAttack) waits on its own cooldown; any other attack on the combat cooldown.
    attackCoolingDown(u, d) {
        return d.sustain ? !SustainedAttack.ready(this, u.sustain) : u.combat.cooldownActive(this);
    }
    attackCooldownJitterMs(u) {
        // Preserve the former 20TPS ±1-tick flavor as deterministic ±50ms,
        // independent of the selected simulation TPS. Words: the unit's sequence number and the tick, both
        // below 2^32 (a match never reaches 2^32 entities or ticks).
        const slot =
            HashUtil.finish(
                HashUtil.word(HashUtil.word(HashUtil.OFFSET, EntityKey.number(u.id)), this.tick),
            ) & 3;
        return slot === 0 ? -50 : slot === 1 ? 0 : 50;
    }

    attackCooldown(u, d) {
        const cooldown = d.cooldown ?? d.attackIntervalMs / 1000;
        const attackSpeedPct = this.timedModifierPct(u, 'attackSpeedPct');
        return attackSpeedPct > 100 ? (cooldown * 100) / attackSpeedPct : cooldown;
    }

    // The attack speed percentage the hero auras around `u` give it (100 without one).
    auraAttackSpeedPct(u) {
        return HeroAllyAura.attackSpeedPct(this, u);
    }

    commitAttackTiming(u, d, cooldown = d.cooldown) {
        const cooldownMs = Number.isFinite(Number(d?.cooldownMs))
            ? Math.max(1, Math.round(Number(d.cooldownMs)))
            : Math.max(1, Math.round(Number(cooldown || 0) * 1000));
        const intervalMs =
            d.attackIntervalMs ?? Math.max(1, cooldownMs + this.attackCooldownJitterMs(u));
        // A hero's ally aura (HeroAllyAura attackSpeedPct) shortens the whole interval.
        const speedPct = this.auraAttackSpeedPct(u);
        const effectiveMs = speedPct > 100 ? Math.round((intervalMs * 100) / speedPct) : intervalMs;
        const scheduled = SimulationTiming.carriedTicks(
            this.time,
            effectiveMs,
            u.combat.attackCooldownPhase || 0,
        );
        u.combat.attackCooldownPhase = scheduled.carry;
        const windupTicks = d.attackIntervalMs == null ? 0 : this.attackWindupTicksFor(d);
        u.combat.cooldownUntil = this.tick + Math.max(1, scheduled.ticks - windupTicks);
        u.combat.moveRecoveryUntil = this.tick + this.attackMoveRecoveryDurationTicks(u, d);
        if (d.rollAttack || d.fruitAttack || d.rapidHitscan || d.bowlingAttack)
            u.combat.basicAttackTick = this.tick;
        u.attackFlash = 1;
    }

    pointClearForUnit(type, x, y, ignoreBuildingId = null, reserved = []) {
        const ur = this.unitRadius(type);

        if (
            x < ur + 8 ||
            x > this.world.width - ur - 8 ||
            y < ur + 8 ||
            y > this.world.height - ur - 8
        )
            return false;

        if (!this.world.terrain.field.polygonCircleClear(x, y, ur + 1)) return false;
        for (const b of this.buildings) {
            if (b.alive === false || b.id === ignoreBuildingId) continue;
            const br = BuildingDefinition.get(b.type)?.size || 35;
            const clearance = Math.max(
                this.buildingClearanceDistance(type, b),
                ur + br + SPAWN_UNIT_GAP,
            );
            if (fixedMath.hypot(x - b.x, y - b.y) < clearance) return false;
        }

        if (this.runtimeIndexTick === this.tick) {
            const count = this.nearbyUnits(
                x,
                y,
                ur + this.maxUnitRadius + SPAWN_UNIT_GAP,
                null,
                SPAWN_QUERY,
            );
            for (let k = 0; k < count; k++) {
                const u = this.units[SPAWN_QUERY.items[k]];
                if (!u?.alive || UnitFlight.airborne(u)) continue;
                const other = this.unitRadius(u);
                if (fixedMath.hypot(x - u.x, y - u.y) < ur + other + SPAWN_UNIT_GAP) return false;
            }
        } else {
            for (const u of this.units) {
                if (!u.alive || UnitFlight.airborne(u)) continue;
                const other = this.unitRadius(u);
                if (fixedMath.hypot(x - u.x, y - u.y) < ur + other + SPAWN_UNIT_GAP) return false;
            }
        }

        for (const p of reserved || []) {
            const other = this.unitRadius(p.type || type);
            if (fixedMath.hypot(x - p.x, y - p.y) < ur + other + SPAWN_UNIT_GAP) return false;
        }

        return true;
    }

    findOpenSpawnAround(
        anchor,
        type,
        {
            baseRadius = null,
            maxRadius = null,
            angleSlots = 12,
            radialStep = 8,
            seedKey = 'spawn',
            reserved = [],
            maxElevation = Infinity,
            canReach = null,
        } = {},
    ) {
        if (!anchor) return null;
        const ur = this.unitRadius(type),
            ar = anchor.type ? this.unitRadius(anchor) : 0;
        const start = Math.max(ur + ar + SPAWN_UNIT_GAP, Number(baseRadius) || 0);
        const limit = Math.max(start, Number(maxRadius) || start + 48),
            slots = Math.max(8, Math.round(Number(angleSlots) || 12)),
            step = Math.max(4, Number(radialStep) || 8);
        const phase = (HashUtil.hash(String(seedKey)) % 6283) / 1000;
        for (let rr = start; rr <= limit + 0.001; rr += step) {
            for (let k = 0; k < slots; k++) {
                const a = phase + (k * Math.PI * 2) / slots,
                    x = RangeUtil.clamp(
                        anchor.x + fixedMath.cos(a) * rr,
                        ur + 8,
                        this.world.width - ur - 8,
                    ),
                    y = RangeUtil.clamp(
                        anchor.y + fixedMath.sin(a) * rr,
                        ur + 8,
                        this.world.height - ur - 8,
                    );
                if (
                    (maxElevation === Infinity ||
                        this.world.terrain.surfaces.heightAt(x, y) <= maxElevation) &&
                    this.pointClearForUnit(type, x, y, null, reserved) &&
                    (!canReach || canReach(x, y))
                )
                    return { x, y };
            }
        }
        return null;
    }

    queueCommand(cmd) {
        let arr = this.scheduled.get(cmd.tick);
        if (!arr) {
            arr = [];
            this.scheduled.set(cmd.tick, arr);
        }
        arr.push(cmd);
        arr.sort((a, b) => a.seq - b.seq);
    }
    launchCannons(side) {
        return LaunchRules.launchCannons(this, side);
    }
    applyLaunchCommand(side, action) {
        const cannons = this.launchCannons(side),
            cannon = cannons.find((b) => b.id === action.cannonId);
        const reject = (reason) => {
            this.events.push({ type: 'launchRejected', side, reason });
            return false;
        };
        if (!cannon) return reject('cannon-unavailable');
        if (this.tick < (Number(cannon.launchReadyTick) || 0)) return reject('reloading');
        if (LaunchRules.jammed(this, cannon)) return reject('cannon-jammed');
        const grain = LaunchRules.grain(action.unitType);
        if (!grain) return reject('invalid-unit');
        if (!this.decks[side]?.includes(action.unitType)) return reject('unit-not-in-deck');
        const heroRejection = HeroDeployment.launchRejection(this.heroes[side][action.unitType]);
        if (heroRejection) return reject(heroRejection);
        if (!CardAmmo.ready(this, side, action.unitType)) return reject('card-out-of-ammo');
        if (LaunchRules.population(this, side).total >= LaunchRules.populationLimit)
            return reject('population-limit');
        if (this.wallet[side] < grain.cost) return reject('insufficient-basic-resources');
        if (this.premiumWallet[side] < (grain.premiumCost || 0))
            return reject('insufficient-premium-resources');
        const holdMs = Math.max(0, Math.round(action.holdMs));
        if (LaunchRules.overheated(holdMs)) {
            cannon.launchReadyTick = this.tick + this.time.ceilTicks(LaunchRules.overheatMs);
            this.events.push({
                type: 'launchOverheat',
                side,
                cannonId: cannon.id,
                cannonType: cannon.type,
                x: cannon.x,
                y: cannon.y,
            });
            return true;
        }
        const level = this.launchRangeLevel[side];
        const aim = LaunchRules.target(
            cannon,
            action.x,
            action.y,
            holdMs,
            this.world,
            this.flags[side],
            action.unitType,
            level,
        );
        const volley = LaunchRules.sharedVolley(
            action.unitType,
            aim,
            cannon,
            this.world,
            this,
            level,
        );
        // Campaign upgrade `extraShot`: the burst fires more shells after its last one.
        UpgradeExtraShot.apply(this, side, action.unitType, volley);
        // Campaign upgrade `extraSoldiers`: the launch carries more soldiers.
        UpgradeExtraSoldiers.apply(this, side, action.unitType, volley);
        this.wallet[side] -= grain.cost;
        this.premiumWallet[side] -= grain.premiumCost || 0;
        // One round however many cannons join the volley.
        CardAmmo.spend(this, side, action.unitType);
        // The cannon is busy until the last shell of the volley has left, plus the reload.
        const readyTick =
            this.tick +
            this.time.ceilTicks(
                LaunchRules.volleyMs(action.unitType) +
                    UpgradeExtraShot.ms(this, side, action.unitType) +
                    LaunchRules.reloadMs,
            );
        const power = LaunchRules.power(holdMs),
            mode = grain.fire.mode;
        for (const { cannon: launcher, shots } of volley) {
            launcher.launchReadyTick = readyTick;
            const arcDistance =
                mode === 'split'
                    ? Math.max(
                          1,
                          fixedMath.hypot(aim.x - launcher.x, aim.y - launcher.y) -
                              LaunchRules.muzzleReach(launcher),
                      )
                    : null;
            const carriers = LaunchShellPattern.carriers(action.unitType, launcher, aim, shots);
            carriers.forEach((shot, i) => {
                const fire = {
                    side,
                    cannonId: launcher.id,
                    type: action.unitType,
                    mode,
                    shot: i,
                    shots: carriers.length,
                    power,
                    holdMs,
                    arcDistance,
                    ...(volley.length > 1 && { sharedVolley: true }),
                    ...shot,
                };
                if (shot.delayMs > 0)
                    launcher.salvo.push({
                        tick: this.tick + this.time.ceilTicks(shot.delayMs),
                        ...fire,
                    });
                else this.fireLaunchShell(fire);
            });
        }
        this.launchStats.launches[side]++;
        this.launchStats.sent[side] += LaunchRules.volleyPassengerCount(volley);
        return true;
    }
    fireLaunchShell({
        side,
        cannonId,
        type,
        mode,
        shot,
        shots,
        power,
        holdMs,
        arcDistance,
        x,
        y,
        count,
        impact,
        buildingImpact = impact,
        splash,
        passengerHp = null,
        ride = null,
        rootsAs = null,
        rootSite,
        flightArc,
        pattern,
        sharedVolley = false,
    }) {
        const cannon =
                this.buildingById.get(cannonId) || this.buildings.find((b) => b.id === cannonId),
            speed = LaunchRules.shellSpeed(type),
            id = 'p' + ++this.seq,
            muzzleReach = LaunchRules.muzzleReach(cannon);
        const dx = x - cannon.x,
            dy = y - cannon.y,
            length = fixedMath.hypot(dx, dy) || 1;
        this.spawnProjectile({
            id,
            owner: cannonId,
            side,
            type,
            x: cannon.x + (dx / length) * muzzleReach,
            y: cannon.y + (dy / length) * muzzleReach,
            target: null,
            isBuilding: false,
            trajectoryPolicy: 'lockedPoint',
            lockedAimX: x,
            lockedAimY: y,
            // Split shells cover unequal distances in the same time on clear ground.
            speed:
                arcDistance != null
                    ? (speed * Math.max(1, length - muzzleReach)) / arcDistance
                    : speed,
            arcDistance,
            ...(flightArc && { flightArc }),
            ...(pattern && { pattern }),
            damage: impact,
            splash,
            splashUnitDamage: impact * LaunchRules.unitImpactScale,
            splashBuildingDamage: buildingImpact,
            damageClass: 'normal',
            sourceDamageResolved: true,
            payload:
                passengerHp == null
                    ? {
                          type,
                          count,
                          ...(rootsAs && { rootsAs, rootSite }),
                          ...(sharedVolley && { sharedVolley: true }),
                      }
                    : { type, count, passengerHp, ride },
        });
        if (LaunchRules.isHeroType(type)) HeroDeployment.begin(this, side, type, id);
        this.events.push({
            type: 'launchFire',
            side,
            cannonId,
            cannonType: cannon.type,
            projectileId: id,
            x: cannon.x,
            y: cannon.y,
            aimX: x,
            aimY: y,
            holdMs,
            power,
            mode,
            shot,
            shots,
            ...(passengerHp != null && { rider: true }),
        });
    }
    // A scripted attack's launch (CampaignMission.launchWave): the cannon fires the card's own shells at `aim`, carrying
    // `count` soldiers in all. It is an ordinary shell in the air (it can be seen, shot down by air defence and lands
    // with the card's shock) but costs the side nothing: no wallet, deck, ammo, reload or range check. False when
    // the card cannot be fired this way (a hero or an unknown card), so the caller can place the soldiers itself.
    // `grows { rootsAs, rootSite }`: the building a soldier that grows a cannon (potato) stands up as, in place of its
    // own, and the site it was raised for (BlackCannon).
    fireScriptedVolley(side, cannon, type, aim, count, grows = null) {
        const grain = LaunchRules.grain(type);
        if (!grain || LaunchRules.isHeroType(type)) return false;
        const shots = LaunchRules.volley(type, aim, cannon, this.world),
            base = Math.floor(count / shots.length),
            extra = count % shots.length,
            mode = grain.fire.mode,
            arcDistance =
                mode === 'split'
                    ? Math.max(
                          1,
                          fixedMath.hypot(aim.x - cannon.x, aim.y - cannon.y) -
                              LaunchRules.muzzleReach(cannon),
                      )
                    : null;
        // Every shell keeps at least one soldier: a small attack fires fewer shells than the card does.
        const carrying = shots
            .map((shot, i) => ({ ...shot, count: base + (i < extra ? 1 : 0) }))
            .filter((shot) => shot.count > 0);
        const carriers = LaunchShellPattern.carriers(type, cannon, aim, carrying);
        carriers.forEach((shot, i) => {
            const fire = {
                side,
                cannonId: cannon.id,
                type,
                mode,
                shot: i,
                shots: carriers.length,
                power: 1,
                holdMs: LaunchRules.chargeMs,
                arcDistance,
                ...shot,
                ...grows,
            };
            if (shot.delayMs > 0)
                cannon.salvo.push({ tick: this.tick + this.time.ceilTicks(shot.delayMs), ...fire });
            else this.fireLaunchShell(fire);
        });
        return true;
    }
    // Delayed shells of a burst leave on their scheduled tick, in order.
    updateLaunchSalvos() {
        for (const cannon of this.buildings) {
            if (!cannon.salvo.length) continue;
            if (cannon.alive === false) {
                cannon.salvo.length = 0;
                continue;
            }
            if (LaunchRules.jammed(this, cannon)) continue;
            while (cannon.salvo.length && cannon.salvo[0].tick <= this.tick)
                this.fireLaunchShell(cannon.salvo.shift());
        }
    }
    creditResources(side, amount, resourceType = 'basic') {
        if ((side !== 0 && side !== 1) || !Number.isSafeInteger(amount) || amount < 0)
            throw new RangeError('유효한 진영과 정수 자원이 필요합니다.');
        const wallet = resourceType === 'premium' ? this.premiumWallet : this.wallet;
        const cap = LaunchRules.walletLimit(resourceType);
        wallet[side] = Math.min(cap, wallet[side] + amount);
    }
    upgradeLaunchRange(side) {
        const level = this.launchRangeLevel[side],
            cost = LaunchRules.upgradeCost(level),
            premiumCost = LaunchRules.upgradePremiumCost(level);
        if (cost === null || this.wallet[side] < cost || this.premiumWallet[side] < premiumCost)
            return false;
        this.wallet[side] -= cost;
        this.premiumWallet[side] -= premiumCost;
        this.launchRangeLevel[side]++;
        this.events.push({ type: 'launchRangeUpgraded', side, level: this.launchRangeLevel[side] });
        return true;
    }
    applyCommand(actor, action) {
        if (!['host', 'guest'].includes(actor)) return false;
        if (action?.type === 'MATCH_SURRENDER') {
            if (this.netcodeMatchResult) return false;
            this.netcodeMatchResult = {
                winner: actor === 'host' ? 'guest' : 'host',
                reason: 'surrender',
                tick: this.tick,
            };
            return true;
        }
        const side = ConnectionSideUtil.roleSide(actor);
        if (action.type === 'TOGGLE_HERO')
            return HeroDeployment.toggle(this, side, action.sortieId);
        if (action.type === 'LAUNCH') return this.applyLaunchCommand(side, action);
        if (action.type === 'UPGRADE_LAUNCH_RANGE') return this.upgradeLaunchRange(side);
        return false;
    }
    moveToward(u, tx, ty, speed, options = undefined) {
        return this.moveToGoal(u, NavigationGoal.point(tx, ty), speed, options);
    }
    // options.path: how the next point is found ('field' default, 'route', 'direct'; TerrainNavigation.nextPoint).
    moveToGoal(u, goal, speed, options = null) {
        // Post-attack recovery is movement-only: attacks/cooldowns/wind-ups continue
        // normally while voluntary locomotion is temporarily locked.
        if (
            (u.impactMotion && this.tick < u.impactMotion.recoverUntilTick) ||
            (!options?.allowContactRecovery && u.combat.moveRecoveryActive(this))
        )
            return false;

        const waypoint = this.navigation.nextPoint(u, goal, options?.path);
        if (!waypoint) return false;
        const dx = waypoint.x - u.x,
            dy = waypoint.y - u.y,
            dist = fixedMath.hypot(dx, dy);
        if (dist < 0.001) return false;
        const rawStep = Math.min(speed / this.tps, dist);
        speed *= this.terrainMovementMultiplier(
            u.x,
            u.y,
            u.x + (dx / dist) * rawStep,
            u.y + (dy / dist) * rawStep,
        );
        const step = Math.min(speed / this.tps, dist);
        const vx = (dx / dist) * step,
            vy = (dy / dist) * step;

        const oldX = u.fx,
            oldY = u.fy;
        this.navigation.motion.move(u, u.x + vx, u.y + vy, 'steer');
        const moved = u.fx !== oldX || u.fy !== oldY;
        if (moved) {
            u.movement.lastMoveTick = this.tick;
            if (u.status.timedModifiers)
                for (const [key, mod] of Object.entries(u.status.timedModifiers))
                    if (mod?.resetOnMove) delete u.status.timedModifiers[key];
        }
        return moved;
    }
    visionSources(side) {
        return VisibilityPolicy.field(this, side, this);
    }
    isVisible(side, x, y, field) {
        if (this._perfCollect) this._perfCollect.visibilityChecks++;
        return field.visibleAt(x, y, this.terrainLevelAt(x, y));
    }
    canTargetUnit(attackerSide, target) {
        return (
            !!target &&
            target.alive !== false &&
            target.side !== attackerSide &&
            !UnitFlight.airborne(target) &&
            !SporeSac.bound(target) &&
            !BlightBoss.subdued(target)
        );
    }
    canSoldierTarget(attacker, target) {
        // Practice targets wait for a shot and never distract soldiers assigned to harvest.
        return (
            this.canTargetUnit(attacker.side, target) &&
            (!CampaignPractice.target(target) ||
                (!attacker.harvestJob && this.launchStats.launches[attacker.side] > 0))
        );
    }
    targetLevel(target) {
        const memo = this.targetLevelMemo.get(target);
        if (memo && memo.tick === this.tick && memo.x === target.x && memo.y === target.y)
            return memo.level;
        const level = this.world.terrain.surfaces.levelAt(target.x, target.y);
        this.targetLevelMemo.set(target, { tick: this.tick, x: target.x, y: target.y, level });
        return level;
    }
    canSeeCombatTarget(attackerSide, target, sources) {
        if (!target || target.alive === false || target.side === attackerSide) return false;
        // A spore sac's captive is nobody's target (SporeSac); a building has no such cell.
        if (target.sporeSac !== undefined) return false;
        // Nor is a subdued boss (BlightBoss).
        if (BlightBoss.subdued(target)) return false;
        if (this._perfCollect) this._perfCollect.visibilityChecks++;
        return sources.visibleAt(target.x, target.y, this.targetLevel(target));
    }
    targetPriorityFactor(attacker, targetDef) {
        const p = UnitDefinition.get(attacker.type)?.priority || {};
        return Math.max(
            100,
            Number(p[targetDef.role]) || 100,
            Number(p[targetDef.sizeClass]) || 100,
        );
    }
    targetChoiceBetter(score, id, bestScore, best) {
        if (score < bestScore) return true;
        if (score > bestScore) return false;
        return !best || String(id) < String(best.entity?.id ?? best.id ?? '');
    }
    basicAttackRange(u) {
        const d = UnitDefinition.get(u.type);
        // A flame's reach follows its length (campaign upgrade longBreath, UnitBreathAttack.range).
        return d.breathAttack ? UnitBreathAttack.range(u, d) : d.range;
    }
    isHostileCombatBuilding(side, b) {
        return !!b && b.alive !== false && b.hp > 0 && b.side === 1 - side;
    }
    combatTargetAggroRange(u) {
        const d = UnitDefinition.get(u.type);
        return Number(d.aggroRange) || COMBAT_AGGRO_RANGE;
    }
    combatTargetRefreshDue(u) {
        const interval = this.time.ceilTicks(COMBAT_TARGET_REFRESH_MS);
        return this.tick % interval === (HashUtil.hash(String(u.id)) >>> 0) % interval;
    }
    retainedCombatTarget(u, visibleSources, targetId = u.target) {
        if (targetId == null) return null;
        // Runtime indexes include this tick's spawns; do not linearly scan dead IDs.
        const unit = this.unitById.get(targetId),
            entity = unit || this.buildingById.get(targetId);
        if (!entity) return null;
        const isBuilding = !unit;
        if (isBuilding) {
            if (
                !this.isHostileCombatBuilding(u.side, entity) ||
                !this.canAttackEntity(u.type, entity, true) ||
                !this.isVisible(u.side, entity.x, entity.y, visibleSources)
            )
                return null;
        } else if (
            !this.isHostileCombatUnit(u.side, entity) ||
            !this.canAttackEntity(u.type, entity, false) ||
            !this.canSoldierTarget(u, entity) ||
            !this.canSeeCombatTarget(u.side, entity, visibleSources)
        )
            return null;
        const dist = fixedMath.hypot(entity.x - u.x, entity.y - u.y);
        if (
            dist > this.combatTargetAggroRange(u) &&
            dist > this.interactionDistance(u, entity, 'attack', this.basicAttackRange(u))
        )
            return null;
        return {
            entity,
            isBuilding,
            def: isBuilding ? BuildingDefinition.get(entity.type) : UnitDefinition.get(entity.type),
        };
    }
    constructionDefenseContactAllowed(d, site, target) {
        return (
            !d.contactMelee ||
            fixedMath.hypot(site.x - target.x, site.y - target.y) <= CAPTURE_RADIUS
        );
    }
    constructionDefenseInReach(u, site, target) {
        const d = UnitDefinition.get(u.type);
        if (!this.constructionDefenseContactAllowed(d, site, target)) return false;
        const distance = fixedMath.hypot(u.x - target.x, u.y - target.y);
        const min = d.minRange
            ? this.interactionDistance(u, target, 'combat-contact') + d.minRange
            : 0;
        return (
            distance >= min &&
            distance <= this.interactionDistance(u, target, 'attack', this.basicAttackRange(u))
        );
    }
    constructionDefenseTarget(u, site, visibleSources) {
        if (u.constructionWork.phase !== 'defend' || !this.constructionWorkerAvailable(u))
            return null;
        const retained = this.retainedCombatTarget(u, visibleSources);
        if (retained && this.constructionDefenseInReach(u, site, retained.entity)) return retained;
        return this.pickCombatTarget(u, visibleSources, site);
    }
    pickCombatTarget(u, visibleSources, defensiveSite = null) {
        // Fireable hostile threats share one pool, regardless of player/neutral storage.
        // Keep a valid target within its priority tier; an idle structure cannot mask
        // a fireable combatant. Only acquire a chase target when nothing can be hit.
        if (this._perfCollect) this._perfCollect.targetQueries++;
        const d = UnitDefinition.get(u.type),
            attackRange = this.basicAttackRange(u);
        const attackNeedsTerrainLine = InteractionGeometry.requiresTerrainLine(
            u,
            'attack',
            attackRange,
        );
        const aggro = defensiveSite ? 0 : this.combatTargetAggroRange(u);
        const radius = this.unitRadius(u);
        const queryRange = Math.max(
            aggro,
            attackRange + radius + Math.max(this.maxUnitRadius, this.maxBuildingRadius),
        );
        // The regular attack envelope includes the largest possible awakened target.
        // Spins measure a separate radius. Buildings can also require extra clearance.
        const maxUnitReach = d.spinAttack
            ? Infinity
            : radius + this.maxUnitRadius + Math.max(0, attackRange);
        let currentInRange = null;
        let inRangeBest = null,
            inRangeScore = Infinity,
            inRangeRank = Infinity;
        let acquireBest = null,
            acquireD2 = Infinity,
            currentAcquire = null,
            currentAcquireD2 = Infinity;
        let closeFallback = null,
            closeFallbackD2 = Infinity;
        const consider = (entity, isBuilding, def, d2) => {
            if (defensiveSite && !this.constructionDefenseContactAllowed(d, defensiveSite, entity))
                return;
            const dist = fixedMath.sqrt(d2);
            // Outside reach a blocked line and a clear line both mean chase only.
            // Keep the visibility and minimum-range checks in their original order.
            const reach =
                !isBuilding && dist > maxUnitReach
                    ? maxUnitReach
                    : InteractionGeometry.reach(u, entity, 'attack', attackRange);
            const inRange =
                dist <= reach &&
                (!attackNeedsTerrainLine ||
                    dist <= this.interactionDistance(u, entity, 'attack', attackRange));
            if (!inRange && dist > aggro) return;
            const min = d.minRange
                ? (defensiveSite
                      ? this.interactionDistance(u, entity, 'combat-contact')
                      : InteractionGeometry.contact(u, entity)) + d.minRange
                : 0;
            const candidate = { entity, isBuilding, def };
            if (min && dist < min) {
                if (
                    !defensiveSite &&
                    this.targetChoiceBetter(d2, entity.id, closeFallbackD2, closeFallback)
                ) {
                    closeFallback = candidate;
                    closeFallbackD2 = d2;
                }
                return;
            }
            if (inRange) {
                const armored =
                    d.plumAcid && def.damageTaken?.scale < 1 && !def.damageTaken.whileBuilding;
                const rank = isBuilding ? 2 : armored ? -1 : 0;
                const score = (d2 * 100) / this.targetPriorityFactor(u, def);
                if (entity.id === u.target) currentInRange = { candidate, rank };
                if (
                    rank < inRangeRank ||
                    (rank === inRangeRank &&
                        this.targetChoiceBetter(score, entity.id, inRangeScore, inRangeBest))
                ) {
                    inRangeBest = candidate;
                    inRangeScore = score;
                    inRangeRank = rank;
                }
            } else if (!defensiveSite) {
                if (this.targetChoiceBetter(d2, entity.id, acquireD2, acquireBest)) {
                    acquireBest = candidate;
                    acquireD2 = d2;
                }
                if (entity.id === u.target) {
                    currentAcquire = candidate;
                    currentAcquireD2 = d2;
                }
            }
        };
        // The grid returns whole cells. queryRange covers aggro and every attack reach,
        // so a farther candidate is rejected by consider(); skip its visibility rays.
        // Units are scanned in two bands. The near band holds every unit that can be in
        // attack reach of this attacker; only those decide the result when one is
        // found, so the aggro band is scanned only when the attacker must chase.
        const queryRange2 = queryRange * queryRange;
        const nearRange = Math.min(queryRange, attackRange + radius + this.maxUnitRadius),
            nearRange2 = nearRange * nearRange;
        // Hostile units with minD2 < distance² <= maxD2, in grid order.
        const scanBand = (range, minD2, maxD2) => {
            if (u.side !== 0 && u.side !== 1) return;
            const count = this.nearbyUnits(u.x, u.y, range, 1 - u.side, TARGET_QUERY);
            for (let k = 0; k < count; k++) {
                const e = this.units[TARGET_QUERY.items[k]];
                const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2;
                if (d2 <= minD2 || d2 > maxD2) continue;
                // Once a chase target exists, a farther unit outside all attack reach
                // cannot win. Ties and the current target still need the sticky-target rules.
                if (d2 > acquireD2 && e.id !== u.target && fixedMath.sqrt(d2) > maxUnitReach)
                    continue;
                if (!this.isHostileCombatUnit(u.side, e) || !this.canSoldierTarget(u, e)) continue;
                if (!this.canSeeCombatTarget(u.side, e, visibleSources)) {
                    if (this._perfCollect) this._perfCollect.targetVisibilityRejects++;
                    continue;
                }
                consider(e, false, UnitDefinition.get(e.type), d2);
            }
        };
        if (d.canAttackGround) scanBand(nearRange, -1, nearRange2);
        const buildingCount = this.nearbyBuildingIndices(
            u.x,
            u.y,
            queryRange,
            TARGET_BUILDING_QUERY,
        );
        for (let k = 0; k < buildingCount; k++) {
            const b = this.buildings[TARGET_BUILDING_QUERY.items[k]];
            if (
                !this.isHostileCombatBuilding(u.side, b) ||
                !this.canAttackEntity(u.type, b, true) ||
                !this.isVisible(u.side, b.x, b.y, visibleSources)
            )
                continue;
            const bd = BuildingDefinition.get(b.type);
            consider(
                b,
                true,
                { role: bd.isMainBase ? 'base' : 'building', sizeClass: 'heavy', size: bd.size },
                (b.x - u.x) ** 2 + (b.y - u.y) ** 2,
            );
        }
        if (d.canAttackGround && !defensiveSite && !inRangeBest && nearRange < queryRange)
            scanBand(queryRange, nearRange2, queryRange2);
        if (currentInRange && currentInRange.rank <= inRangeRank) return currentInRange.candidate;
        if (inRangeBest) return inRangeBest;
        if (currentAcquire && currentAcquireD2 * 100 <= acquireD2 * COMBAT_TARGET_STICKINESS_PCT)
            return currentAcquire;
        return acquireBest || closeFallback;
    }
    damageAmount(sourceType, targetDef, base, damageClassOverride = null) {
        const a = UnitDefinition.get(sourceType) || BuildingDefinition.get(sourceType) || null;
        const sizeClass = targetDef.sizeClass || 'heavy';
        const damageClass =
            damageClassOverride || a?.damageClass || UnitDefinition.damageClass(sourceType);
        let mul =
            (DAMAGE_CLASS_MATRIX[damageClass] && DAMAGE_CLASS_MATRIX[damageClass][sizeClass]) ||
            100;
        if (targetDef.rangedReduction && a?.projectile)
            mul = Math.floor((mul * targetDef.rangedReduction) / 100);
        return Math.max(1, Math.floor((base * mul) / 100));
    }
    // `heroKillEffect` false: the killing blow came from a hero's kill effect, which does not set off another one.
    // `burstScale`: a self-destructing body that touched an enemy bursts at this damage scale (UnitSelfDestructAttack).
    emitUnitDeath(
        target,
        sourceSide,
        sourceType,
        sourceEntityId = null,
        heroKillEffect = true,
        burstScale,
    ) {
        if (!target || target.alive === false) return null;

        if (UnitDefinition.get(target.type)?.spinAttack) UnitSpinAttack.cancel(this, target);
        target.hp = 0;
        target.alive = false;
        target.constructionWork = null;
        delete target.harvestJob;
        UnitFlight.onDeath(this, target);
        HeroDeployment.unitDied(this, target);
        if ((sourceSide === 0 || sourceSide === 1) && target.side === 1 - sourceSide)
            this.launchStats.kills[sourceSide]++;
        if ((sourceSide === 0 || sourceSide === 1) && target.side === 1 - sourceSide)
            UnitResultStats.add(this.unitResultStats, sourceSide, sourceType, 'kills');
        // The killing blow is the one place a hero's kill is counted (HeroGrowth) and its kill effect runs.
        const hero = HeroGrowth.recordKill(this, sourceEntityId, target);
        if (hero && heroKillEffect) HeroKillEffect.onKill(this, hero, target);
        this.events.push({
            type: 'death',
            id: target.id,
            side: target.side,
            x: target.x,
            y: target.y,
            entity: target.type,
            killerSide: sourceSide,
            sourceType,
        });
        UnitSelfDestructAttack.onDeath(this, target, burstScale);
        return null;
    }
    flatArmorValue(target) {
        const d = BuildingDefinition.get(target?.type) || UnitDefinition.get(target?.type) || {};
        return Math.max(0, Number(d.flatArmor) || 0);
    }
    applyDamage(
        sourceSide,
        sourceType,
        target,
        isBuilding,
        amount,
        sourceEntityId = null,
        options = null,
    ) {
        const capture = options?.capture || null;
        const setCapture = (dealt = 0, blocked = false, damageClass = null) => {
            if (capture) {
                capture.dealt = dealt;
                capture.blocked = blocked;
                capture.damageClass = damageClass;
            }
        };
        // A flying unit takes only anti-air hits (LaunchInterception); every ground delivery misses it.
        if (
            !isBuilding &&
            ((UnitFlight.airborne(target) && options?.damageDelivery !== 'anti-air') ||
                (options?.damageDelivery !== 'launch-shell' &&
                    (UnitDefinition.get(sourceType) || BuildingDefinition.get(sourceType)) &&
                    !this.canAttackEntity(sourceType, target, false)))
        ) {
            setCapture(0, true, options?.damageClass || UnitDefinition.damageClass(sourceType));
            return null;
        }
        if (!target || target.alive === false || target.hp <= 0) return null;
        // Bound captives are immune; cannon fire cannot clear the player's practice by splash.
        if (
            !isBuilding &&
            (SporeSac.bound(target) ||
                (CampaignPractice.target(target) && BuildingDefinition.get(sourceType)))
        ) {
            setCapture(0, true, options?.damageClass || UnitDefinition.damageClass(sourceType));
            return null;
        }
        // The enemy's buildings take no damage while a practice runs (CampaignPractice).
        if (isBuilding && CampaignPractice.shields(this, target)) {
            setCapture(0, true, options?.damageClass || UnitDefinition.damageClass(sourceType));
            return null;
        }
        const damageClass = options?.damageClass || UnitDefinition.damageClass(sourceType);
        const sourceDamageResolved = !!options?.sourceDamageResolved;
        if (!sourceDamageResolved && sourceEntityId) {
            this.markTerrainAttackReveal(sourceType, sourceEntityId, target, isBuilding);
            if (
                this.terrainUphillMiss(
                    sourceType,
                    sourceEntityId,
                    target,
                    isBuilding,
                    `${this.tick}|${sourceEntityId}|${target.id}|direct`,
                )
            ) {
                this.events.push({
                    type: 'dodge',
                    reason: 'uphill',
                    side: target.side,
                    x: target.x,
                    y: target.y,
                    sourceSide,
                    sourceType,
                    sourceId: sourceEntityId,
                    targetId: target.id,
                });
                setCapture(0, true, damageClass);
                return null;
            }
        }
        if (target.side === sourceSide) {
            setCapture(0, true);
            return null;
        }
        // A campaign upgrade's block (UpgradeHitBlock) takes the whole hit: no damage, no hit event.
        if (!isBuilding && UpgradeHitBlock.absorb(this, target)) {
            setCapture(0, true, damageClass);
            return null;
        }
        const td = isBuilding
            ? { sizeClass: 'heavy', role: 'building' }
            : UnitDefinition.get(target.type);
        const rawAmount = Math.max(0, Number(amount) || 0);

        let dmg = this.damageAmount(sourceType, td, rawAmount, damageClass);
        if (!isBuilding && sourceSide !== target.side) {
            const terrain = this.terrainAt(target.x, target.y);
            if (terrain.river) dmg = Math.max(1, Math.floor(dmg * 1.5));
            // A unit with `damageTaken` takes its scale share, floored like the other damage shares: always, or
            // with `whileBuilding` only while assigned to a project under way (the state a hit turns to 'defend').
            // A hero's ally aura (HeroAllyAura takenScale) is one more factor of the same share, floored once.
            const taken = td?.damageTaken;
            const scale =
                (taken &&
                (!taken.whileBuilding ||
                    (target.constructionWork && this.constructionSite(target)?.construction))
                    ? taken.scale
                    : 1) *
                HeroAllyAura.takenScale(this, target) *
                // The blight on its own field (BlightField).
                BlightField.takenScale(this, target);
            if (scale < 1) dmg = Math.max(1, Math.floor(dmg * scale));
        }

        const flatArmor = this.flatArmorValue(target);
        if (flatArmor > 0) {
            const delivery = options?.damageDelivery || 'hit';
            if (delivery === 'continuous') {
                const seconds = Math.max(0, Number(options?.deliverySeconds) || 0);
                // flatArmor is interpreted as damage prevented per second for continuous delivery.
                // Quantize only at the final hit boundary; attack cadence itself no longer multiplies armor.
                const armorForPulse = flatArmor * seconds;
                dmg = Math.max(1, Math.round(dmg - armorForPulse));
            } else {
                dmg = Math.max(1, dmg - flatArmor);
            }
        }

        const plumBonus =
            !isBuilding && rawAmount > 0 && this.plumAcid
                ? PlumAcid.bonus(this, target, sourceSide, sourceType, options)
                : 0;
        dmg += plumBonus;

        const hpBefore = Math.max(0, target.hp || 0);
        target.hp -= dmg;
        const dealt = Math.min(hpBefore, dmg);
        if ((sourceSide === 0 || sourceSide === 1) && target.side === 1 - sourceSide)
            UnitResultStats.add(
                this.unitResultStats,
                sourceSide,
                sourceType,
                isBuilding ? 'buildingDamage' : 'unitDamage',
                dealt,
            );
        setCapture(dealt, false, damageClass);
        if (!isBuilding && target.heroPassive) HeroPassive.onDamaged(this, target, dealt);
        // A campaign upgrade that counts the damage taken (UpgradeShellShards).
        if (!isBuilding && target.campaignUpgrade)
            UpgradeShellShards.onDamaged(this, target, dealt);
        if (!isBuilding) {
            target.hitFlash = 4;
            target.combat.recordImpact(this, 4);
            if (dealt > 0 && target.hp > 0 && !options?.ambient && target.harvestJob)
                OutpostHarvest.onDamaged(this, target, sourceSide, sourceEntityId);
            const work = target.constructionWork;
            if (
                dealt > 0 &&
                work &&
                work.phase !== 'defend' &&
                this.constructionSite(target)?.construction
            )
                this.resetConstructionCycle(work, 'defend', work.nextHitTick);
        }

        this.events.push({
            type: 'hit',
            side: target.side,
            x: target.x,
            y: target.y,
            amount: dmg,
            ...(plumBonus > 0 && { plumBonus }),
            sourceSide,
            sourceType,
            sourceId: sourceEntityId || null,
            targetId: target.id || null,
            targetType: isBuilding ? 'building' : target.type,
            isBuilding: !!isBuilding,
            damageClass,
            suppressImpactFx: !!options?.suppressImpactFx,
            // Ground that hurts (BlightField): the presentation does not shake the screen for it.
            ambient: !!options?.ambient,
        });

        if (target.hp <= 0) {
            if (isBuilding) return this.destroyBuilding(target, sourceSide, sourceType);
            // The blight's boss is not killed: at 0 health it is subdued (BlightBoss).
            if (BlightBoss.subdue(this, target)) return null;
            this.emitUnitDeath(
                target,
                sourceSide,
                sourceType,
                sourceEntityId,
                options?.heroKillEffect !== false,
            );
        }
        return null;
    }
    // A building at zero health, from damage or from its own decay. Returns the winner when it was a main base.
    destroyBuilding(target, killerSide, sourceType) {
        target.hp = 0;
        target.alive = false;
        this.markBuildingSpatialDirty();
        this.events.push({
            type: 'buildingDeath',
            side: target.side,
            x: target.x,
            y: target.y,
            entity: target.type,
            isOutpost: !!BuildingDefinition.get(target.type)?.isOutpost,
            killerSide,
            sourceType,
        });
        if (
            BuildingDefinition.get(target.type)?.isOutpost ||
            BuildingDefinition.isMainBase(target.type)
        )
            this.releaseCaptureForBuilding(target.id);
        // A spore sac frees its captives the moment it bursts (SporeSac).
        if (BuildingDefinition.get(target.type)?.sporeSac) SporeSac.burst(this, target);
        // A blight root's field (and a black cannon's own) dries up once it is broken (BlightField).
        const { blightRoot, blightPatch } = BuildingDefinition.get(target.type) ?? {};
        if (blightRoot || (blightPatch && this.blightField))
            BlightField.rootDestroyed(this, target);
        if (BuildingDefinition.get(target.type)?.isMainBase)
            return target.side === 0 ? 'guest' : 'host';
        return null;
    }
    // strikePeak > 1 makes the blast hit harder toward its centre (1 at the edge, strikePeak at the middle).
    // Returns how many enemies were hit and the strongest multiplier any of them took.
    applyAreaDamage({
        sourceSide,
        sourceType,
        sourceEntityId = null,
        x,
        y,
        radius,
        damage,
        damageClass = 'area',
        damageDelivery,
        suppressImpactFx = false,
        strikePeak = 1,
        impactHeightFP = undefined,
    } = {}) {
        const result = { hits: 0, peak: 1 },
            queries = this.areaDamageQueries,
            depth = queries.depth++,
            near = (queries.lists[depth] ||= new IndexList());
        try {
            const count = this.nearbyUnits(x, y, radius + this.maxUnitRadius, null, near);
            for (let k = 0; k < count; k++) {
                const e = this.units[near.items[k]];
                if (!e?.alive || e.side === sourceSide || UnitFlight.airborne(e)) continue;
                const body =
                    impactHeightFP === undefined
                        ? null
                        : LaunchImpact.distanceToBody(this, e, x, y, impactHeightFP);
                const d = body ? body.falloffDistance : fixedMath.hypot(e.x - x, e.y - y);
                if (body ? body.surfaceDistance > radius : d > radius + this.unitRadius(e))
                    continue;
                const mult = strikePeak > 1 ? LaunchRules.strike(d, radius, strikePeak) : 1;
                result.hits++;
                result.peak = Math.max(result.peak, mult);
                this.applyDamage(
                    sourceSide,
                    sourceType,
                    e,
                    false,
                    Math.max(1, Math.floor(damage * mult)),
                    sourceEntityId,
                    { damageClass, damageDelivery, suppressImpactFx, sourceDamageResolved: true },
                );
            }
        } finally {
            queries.depth = depth;
        }
        return result;
    }
    setTimedModifier(
        u,
        key,
        {
            until = null,
            durationTicks = 0,
            movePct = 100,
            attackSpeedPct = 100,
            maxStacks = 1,
            refresh = true,
            persistent = false,
            resetOnMove = false,
        } = {},
    ) {
        if (!u) return;
        if (!u.status.timedModifiers) u.status.timedModifiers = {};
        const prev = u.status.timedModifiers[key];
        const expire = persistent
            ? 0
            : (until ?? this.tick + Math.max(1, Math.round(durationTicks || 1)));
        if (prev && (prev.persistent || prev.until > this.tick)) {
            if (!prev.persistent) prev.until = refresh ? Math.max(prev.until, expire) : prev.until;
            prev.persistent = !!(prev.persistent || persistent);
            prev.resetOnMove = !!(prev.resetOnMove || resetOnMove);
            prev.stacks = Math.min(maxStacks, Math.max(1, (prev.stacks || 1) + 1));
            prev.movePct = Math.max(prev.movePct || 100, movePct);
            prev.attackSpeedPct = Math.max(prev.attackSpeedPct || 100, attackSpeedPct);
        } else {
            u.status.timedModifiers[key] = {
                until: expire,
                stacks: 1,
                movePct,
                attackSpeedPct,
                persistent: !!persistent,
                resetOnMove: !!resetOnMove,
            };
        }
    }
    timedModifierPct(u, field) {
        let pct = 100;
        for (const [key, m] of Object.entries(u?.status.timedModifiers || {})) {
            if (!m || (!m.persistent && m.until <= this.tick)) {
                delete u.status.timedModifiers[key];
                continue;
            }
            const stacks = Math.max(1, m.stacks || 1);
            const one = Math.max(100, Number(m[field]) || 100);
            pct = Math.max(pct, 100 + (one - 100) * stacks);
        }
        // A hero's ally aura (HeroAllyAura movePct) and the blight's own field (BlightField) each count as one more
        // move speed modifier.
        if (field === 'movePct')
            pct =
                Math.max(pct, HeroAllyAura.movePct(this, u), BlightField.movePct(this, u)) *
                GinkgoCloud.moveScale(this, u);
        return pct;
    }
    engagementGoal(u, target, attackRange) {
        return InteractionGeometry.goal(u, target, 'attack', attackRange);
    }
    isHostileCombatUnit(attackerSide, e) {
        return (
            !!e?.alive &&
            (attackerSide === 0 || attackerSide === 1) &&
            e.side === 1 - attackerSide &&
            !SporeSac.bound(e) &&
            !BlightBoss.subdued(e)
        );
    }
    combatTargetInAttackRange(u, found, attackRange = null) {
        if (!u || !found?.entity) return false;
        const d = UnitDefinition.get(u.type),
            t = found.entity;
        const range = attackRange ?? this.basicAttackRange(u),
            dist = fixedMath.hypot(t.x - u.x, t.y - u.y);
        const max = this.interactionDistance(u, t, 'attack', range),
            min = this.interactionDistance(u, t, 'combat-contact') + (d.minRange || 0);
        return dist <= max && (!d.minRange || dist >= min);
    }
    unitRallyPoint(u) {
        if (u.holdPost) return { x: u.holdPost.x, y: u.holdPost.y, forced: false };
        // A boss that waits for its soldiers (BlightBoss `advance`).
        const wait = this.blightBoss && BlightBoss.waitPoint(this, u);
        if (wait) return wait;
        // A defence stage's enemy marches on the cannon it is after now (CampaignDefense), not on a point it passes.
        if (u.side === Blight.ENEMY_SIDE) {
            const guard = CampaignDefense.spec(this);
            if (guard) return CampaignDefense.rally(this, guard, CampaignMission.clock(this));
        }
        if (u.launchHoldPointId) {
            const cp = this.capturePoints.find((p) => p.id === u.launchHoldPointId);
            if (cp && cp.owner == null && cp.enabled) return { x: cp.x, y: cp.y, forced: false };
            u.launchHoldPointId = null;
        }
        return this.flags[u.side];
    }
    updateBuildingCombat(vision) {
        for (const b of this.buildings) {
            const d = BuildingDefinition.get(b.type);
            if (
                b.alive === false ||
                b.construction ||
                !(d?.atk > 0) ||
                !(d.range > 0) ||
                b.cooldownActive(this) ||
                LaunchRules.jammed(this, b)
            )
                continue;
            const shell =
                d.canAttackAir && LaunchInterception.target(this, b, d.range, vision[b.side]);
            let target = shell,
                isBuilding = false;
            if (!target) {
                let bestDistance = Infinity;
                const consider = (entity, building) => {
                    if (
                        !this.canAttackEntity(b.type, entity, building) ||
                        !this.canSeeCombatTarget(b.side, entity, vision[b.side])
                    )
                        return;
                    const distance = (entity.x - b.x) ** 2 + (entity.y - b.y) ** 2;
                    if (distance > d.range * d.range) return;
                    if (this.targetChoiceBetter(distance, entity.id, bestDistance, target)) {
                        target = entity;
                        isBuilding = building;
                        bestDistance = distance;
                    }
                };
                // On the ground, a defensive tower prefers troops over structures.
                const unitCount = this.nearbyHostileUnits(b.side, b.x, b.y, d.range, TOWER_QUERY);
                for (let k = 0; k < unitCount; k++) {
                    const e = this.units[TOWER_QUERY.items[k]];
                    // A practice target falls to the player only, never to a tower (CampaignPractice).
                    if (
                        this.canTargetUnit(b.side, e, vision[b.side]) &&
                        !CampaignPractice.target(e)
                    )
                        consider(e, false);
                }
                if (!target) {
                    const count = this.nearbyBuildingIndices(
                        b.x,
                        b.y,
                        d.range,
                        TOWER_BUILDING_QUERY,
                    );
                    for (let k = 0; k < count; k++) {
                        const e = this.buildings[TOWER_BUILDING_QUERY.items[k]];
                        if (this.isHostileCombatBuilding(b.side, e)) consider(e, true);
                    }
                }
            }
            b.targetId = target?.id ?? null;
            if (!target) continue;
            // A tower fires back to back while it has a target: the carry keeps its average at cooldownMs.
            const shot = SimulationTiming.carriedTicks(
                this.time,
                d.cooldownMs,
                b.attackCooldownPhase || 0,
            );
            b.attackCooldownPhase = shot.carry;
            b.startCooldownUntil(this.tick + shot.ticks);
            if (shell) {
                LaunchInterception.hit(this, b, shell, d.atk);
                continue;
            }
            if (d.mortar && ++b.attacksSinceMortar === d.mortar.attackInterval) {
                b.attacksSinceMortar = 0;
                this.fireMortar(b, target, d.mortar);
                continue;
            }
            this.applyDamage(b.side, b.type, target, isBuilding, d.atk, b.id, {
                damageClass: d.damageClass,
            });
        }
    }
    fireMortar(cannon, target, spec) {
        const dx = target.x - cannon.x,
            dy = target.y - cannon.y,
            distance = fixedMath.hypot(dx, dy),
            muzzleReach = Math.min(LaunchImpactRules.muzzleReach, distance / 2),
            muzzleFraction = distance ? muzzleReach / distance : 0,
            arcDistance = Math.max(1, distance - muzzleReach),
            id = 'p' + ++this.seq;
        this.spawnProjectile({
            id,
            owner: cannon.id,
            side: cannon.side,
            type: cannon.type,
            x: cannon.x + dx * muzzleFraction,
            y: cannon.y + dy * muzzleFraction,
            lockedAimX: target.x,
            lockedAimY: target.y,
            speed: (arcDistance * 1000) / spec.flightMs,
            arcDistance,
            damage: spec.damage,
            damageClass: spec.damageClass,
            splash: spec.radius,
            mortar: true,
        });
        this.events.push({
            type: 'mortarFire',
            side: cannon.side,
            cannonId: cannon.id,
            projectileId: id,
            x: cannon.x,
            y: cannon.y,
            aimX: target.x,
            aimY: target.y,
        });
    }
    // Grains are melee bruisers: march to the rally point, chase the chosen target, wind up, hit.
    updateCombat(u, vision, pendingContactAttacks, pendingHarvestDeliveries) {
        const d = UnitDefinition.get(u.type);
        if (d.growsCannon) {
            ForwardCannon.root(this, u, d.growsCannon);
            return null;
        }
        if (d.rolling) {
            RollingBody.step(this, u, vision[u.side]);
            return null;
        }
        this.tickAttackTimers(u);
        if (
            d.flight &&
            (!u.harvestJob || UnitFlight.airborne(u)) &&
            UnitFlight.step(this, u, d.flight, vision[u.side])
        )
            return null;
        if (d.stickyCling && StickyCling.heldBuilding(this, u)) return null;
        if (u.heroRoll) return null;
        // A bowling hero mid-delivery or dashing (HeroBowling) does nothing else.
        if (u.heroBowl?.action) return null;
        if (
            d.cannonRider &&
            !u.harvestJob &&
            CannonRider.update(this, u, d.cannonRider, vision[u.side])
        )
            return null;
        // A soldier that retreats to a blight root (FieldRetreat) does not fight meanwhile.
        if (d.retreat && FieldRetreat.move(this, u, d)) return null;
        if (HeroDeployment.moveReturningUnit(this, u, d)) {
            UnitSpinAttack.cancel(this, u);
            return null;
        }
        // A boss inside a cannon's range with nobody in front of it walks out (BlightBoss `advance`).
        if (this.blightBoss && BlightBoss.leaves(this, u)) {
            UnitSpinAttack.cancel(this, u);
            u.combat.cancelWindup();
            u.target = null;
            const place = this.rules.campaign.boss;
            if (UnitMotion.isGrounded(u))
                this.moveToward(
                    u,
                    place.x,
                    place.y,
                    (d.speed * this.timedModifierPct(u, 'movePct')) / 100,
                );
            return null;
        }
        if (d.leapAttack && UnitLeapAttack.update(this, u)) {
            u.constructionWork = null;
            return null;
        }
        if (d.contactMelee && ContactMelee.recover(this, u, d)) return null;
        const site = d.construction ? this.constructionSite(u) : null;
        const activeSite = site?.construction ? site : null;
        if (d.spinAttack) {
            const spin = UnitSpinAttack.update(this, u, d);
            if (spin.active) {
                if (!activeSite) u.constructionWork = null;
                return spin.winner;
            }
        }
        if (!UnitMotion.isGrounded(u)) {
            if (d.burstAttack) UnitBurstAttack.cancel(this, u, d);
            if (d.breathAttack) UnitBreathAttack.stop(this, u, d);
            if (d.chainAttack) UnitChainAttack.stop(this, u, d);
            if (!activeSite) u.constructionWork = null;
            else if (u.constructionWork.cycleStartedAtTick !== null) {
                const work = u.constructionWork;
                this.resetConstructionCycle(work, 'approach', work.nextHitTick);
            }
            return null;
        }
        // A campaign upgrade's second thorn (UpgradeDoubleShot) leaves on its own tick, between two attacks.
        if (d.thornAttack && u.campaignUpgrade) UpgradeDoubleShot.update(this, u, d);
        if (d.burstAttack && u.combat.burstAttack) {
            const burst = UnitBurstAttack.update(this, u, d, vision[u.side]);
            if (burst.active) return burst.winner;
        }
        // A running chain channel stands and keeps (and re-makes) its links until its time is up.
        if (d.chainAttack && UnitChainAttack.channeling(this, u)) {
            if (!activeSite) u.constructionWork = null;
            return UnitChainAttack.channel(this, u, d, vision[u.side]);
        }

        const attackRange = this.basicAttackRange(u);
        const harvesting = !!u.harvestJob;
        let found = activeSite
            ? this.constructionDefenseTarget(u, activeSite, vision[u.side])
            : harvesting
              ? OutpostHarvest.defenseTarget(this, u, vision[u.side])
              : null;
        const targetKind = u.combat.attackWindupTargetKind;
        // A burst unit prefers air until its first shot commits the target.
        // Other units finish their ground windup before acquiring an air target.
        const shell =
            d.canAttackAir &&
            !harvesting &&
            (!activeSite || found) &&
            (d.burstAttack || targetKind === 'projectile' || !u.combat.windupPending()) &&
            !this.attackCoolingDown(u, d) &&
            FruitHeroAttack.canBasic(u) &&
            LaunchInterception.target(
                this,
                u,
                d.burstAttack?.airRange ?? attackRange,
                vision[u.side],
                targetKind === 'projectile' ? u.combat.attackWindupTargetId : null,
            );
        if (shell) {
            if (!activeSite) u.constructionWork = null;
            if (targetKind !== 'projectile' || u.combat.attackWindupTargetId !== shell.id)
                u.combat.cancelWindup();
            if (this.attackReadyAfterWindup(u, shell, 'projectile', d)) {
                if (d.burstAttack)
                    UnitBurstAttack.start(this, u, shell, 'projectile', d, vision[u.side]);
                else {
                    this.commitAttackTiming(u, d, this.attackCooldown(u, d));
                    LaunchInterception.hit(this, u, shell, HeroGrowth.atk(u, d));
                }
            }
            return null;
        }
        if (targetKind === 'projectile') {
            u.combat.cancelWindup();
            u.target = null;
        }

        if (activeSite || harvesting) {
            if (
                found &&
                u.combat.windupPending() &&
                u.combat.attackWindupTargetId !== found.entity.id
            )
                u.combat.cancelWindup();
        } else if ((u.combat.attackWindupUntil || 0) > 0) {
            const locked = this.attackWindupTarget(u);
            if (locked) {
                const isBuilding = !!BuildingDefinition.get(locked.type);
                found = {
                    entity: locked,
                    isBuilding,
                    def: isBuilding
                        ? BuildingDefinition.get(locked.type)
                        : UnitDefinition.get(locked.type),
                };
            } else {
                u.combat.cancelWindup();
            }
        }
        if (!activeSite && !harvesting && !found) {
            const refreshDue = this.combatTargetRefreshDue(u);
            if (!refreshDue) found = this.retainedCombatTarget(u, vision[u.side]);
            // A ready marksman can replace a target killed earlier in this tick, or acquire
            // again when its cooldown ends if it lost the target while cooling down.
            const readyRetarget =
                d.rapidHitscan &&
                !found &&
                !this.attackCoolingDown(u, d) &&
                (u.target != null || u.combat.cooldownUntil === this.tick);
            if (refreshDue || readyRetarget) {
                const pickStarted = this._perfCollect ? performance.now() : 0;
                found = this.pickCombatTarget(u, vision[u.side]);
                if (this._perfCollect) {
                    this._perfCollect.combatTargetPickMs += performance.now() - pickStarted;
                    this._perfCollect.combatTargetPickCalls++;
                }
            }
        }

        // A chain reaches flying enemies too: with no ground target in reach it takes the nearest one in reach.
        if (
            d.chainAttack &&
            !activeSite &&
            !harvesting &&
            !(found && this.combatTargetInAttackRange(u, found))
        ) {
            const air = UnitChainAttack.airTarget(this, u, d, vision[u.side]);
            if (air) {
                u.constructionWork = null;
                u.target = air.id;
                return UnitChainAttack.update(this, u, air, false, d, vision[u.side]);
            }
        }

        // A waiting boss does not chase (BlightBoss `advance`).
        if (found && this.blightBoss && !BlightBoss.engages(this, u, found)) found = null;

        let moveSpeed = d.speed;
        const cooldown = this.attackCooldown(u, d);
        // 공통 전투 이동/공속 보정.
        moveSpeed *= this.timedModifierPct(u, 'movePct') / 100;

        if (!found) {
            u.combat.cancelWindup();
            if (d.contactMelee) ContactMelee.cancelCharge(u);
            u.target = null;
            // A running breath (a sustained attack) burns out its time where it stands, aim held.
            if (d.breathAttack && UnitBreathAttack.burning(this, u))
                return UnitBreathAttack.burn(this, u, d);
            if (this.updateConstructionWork(u, d, moveSpeed)) return null;
            if (OutpostHarvest.work(this, u, moveSpeed, pendingHarvestDeliveries)) return null;
            const f = this.unitRallyPoint(u);
            if (d.breathAttack) UnitBreathAttack.idle(this, u, d.breathAttack, f.x, f.y);
            this.moveToward(u, f.x, f.y, moveSpeed * UpgradeChainCharge.approachScale(this, u));
            return null;
        }

        if (!activeSite) u.constructionWork = null;
        const t = found.entity;
        u.target = t.id;
        // Authoritative second gate: a target picked earlier this tick must still be attackable and visible.
        if (
            !found.isBuilding &&
            (!this.canAttackEntity(u.type, t, false) ||
                !this.canSoldierTarget(u, t) ||
                !this.canSeeCombatTarget(u.side, t, vision[u.side]))
        ) {
            u.combat.cancelWindup();
            if (d.contactMelee) ContactMelee.cancelCharge(u);
            u.target = null;
            if (d.breathAttack && UnitBreathAttack.burning(this, u))
                return UnitBreathAttack.burn(this, u, d);
            if (!activeSite && OutpostHarvest.work(this, u, moveSpeed, pendingHarvestDeliveries))
                return null;
            const f = this.unitRallyPoint(u);
            if (d.breathAttack) UnitBreathAttack.idle(this, u, d.breathAttack, f.x, f.y);
            this.moveToward(u, f.x, f.y, moveSpeed);
            return null;
        }

        if (
            d.spinAttack &&
            (!d.spinAttack.rhythm || !found.isBuilding) &&
            UnitSpinAttack.start(this, u, d, vision[u.side])
        ) {
            u.combat.cancelWindup();
            return UnitSpinAttack.update(this, u, d).winner;
        }
        const dist = fixedMath.hypot(t.x - u.x, t.y - u.y) || 1;
        const max = this.interactionDistance(u, t, 'attack', attackRange);
        const min = d.minRange ? this.interactionDistance(u, t, 'combat-contact') + d.minRange : 0;
        if (dist > max || dist < min) {
            // Wind-up is valid only while the target remains in legal attack range.
            if (u.combat.windupPending()) u.combat.cancelWindup();
            if (d.contactMelee) ContactMelee.cancelCharge(u);
            // A running breath stays where it is and turns toward the target it lost.
            if (d.breathAttack && UnitBreathAttack.burning(this, u))
                return UnitBreathAttack.burn(this, u, d, t.x, t.y);
            if (d.breathAttack) UnitBreathAttack.idle(this, u, d.breathAttack, t.x, t.y);
            if (
                !found.isBuilding &&
                d.leapAttack &&
                UnitLeapAttack.start(this, u, t, d.leapAttack, max, vision[u.side])
            )
                return null;
            this.moveToGoal(
                u,
                this.engagementGoal(u, t, attackRange),
                moveSpeed * UpgradeChainCharge.approachScale(this, u),
            );
            return null;
        }
        // In reach: it stands and turns; its breath runs on its own sustain timing (SustainedAttack).
        if (d.breathAttack) return UnitBreathAttack.update(this, u, t, found.isBuilding, d);
        // In reach: it stands; a ready chain starts on this target (UnitChainAttack).
        if (d.chainAttack)
            return UnitChainAttack.update(this, u, t, found.isBuilding, d, vision[u.side]);

        // A self-destructing body has no attack: in reach it walks on into the body (UnitSelfDestructAttack).
        if (d.selfDestruct) {
            this.moveToGoal(u, ContactMelee.contactGoal(this, u, t, found.isBuilding), moveSpeed);
            return null;
        }

        if (d.contactMelee)
            return ContactMelee.charge(
                this,
                u,
                t,
                found,
                d,
                dist,
                moveSpeed,
                cooldown,
                pendingContactAttacks,
            );

        if (d.spinAttack && !d.spinAttack.arcSweep) return null;
        if (d.lobAttack && d.minRange && dist < InteractionGeometry.contact(u, t) + d.minRange) {
            u.combat.cancelWindup();
            this.moveToward(
                u,
                u.x + ((u.x - t.x) / dist) * d.minRange,
                u.y + ((u.y - t.y) / dist) * d.minRange,
                moveSpeed,
            );
            return null;
        }
        if (u.fruitAttack && !FruitHeroAttack.canBasic(u)) return null;
        if (!this.attackReadyAfterWindup(u, t, found.isBuilding ? 'building' : 'unit', d))
            return null;
        if (d.burstAttack)
            return UnitBurstAttack.start(
                this,
                u,
                t,
                found.isBuilding ? 'building' : 'unit',
                d,
                vision[u.side],
            );
        this.commitAttackTiming(u, d, cooldown);
        if (u.fruitAttack) {
            FruitHeroAttack.basic(this, u, t, found.isBuilding);
            return null;
        }
        // A deployed hero hits with its level's attack (HeroGrowth.atk), every other unit with its Definition's.
        const atk = HeroGrowth.atk(u, d);
        if (d.lobAttack) {
            UnitLobAttack.launch(this, u, t, d.lobAttack, atk);
            return null;
        }
        if (d.thornAttack) {
            UpgradeHeavyThorn.arm(
                this,
                u,
                UnitThornAttack.launch(this, u, t, found.isBuilding, {
                    ...d.thornAttack,
                    damage: Math.floor(atk),
                }),
            );
            UpgradeDoubleShot.arm(this, u, t, found.isBuilding);
            return null;
        }
        if (d.bowlingAttack)
            return HeroBowling.basic(this, u, t, found.isBuilding, Math.floor(atk));
        if (d.basicSplash && !found.isBuilding) {
            if (BasicSplash.hit(this, u, t, d.basicSplash, Math.floor(atk)) && d.spinAttack?.rhythm)
                UnitSpinAttack.countBasic(u, HeroGrowth.spec(u, 'spinAttack').rhythm);
            return null;
        }
        return this.applyDamage(u.side, u.type, t, found.isBuilding, Math.floor(atk), u.id, {
            damageClass: UnitDefinition.damageClass(u.type),
        });
    }
    // The shared height curve clears high obstacles; low swept contacts retire a shot early.
    // Impact damage and queued deployment use that actual contact point.
    retireProjectile(projectile, x, y) {
        projectile.alive = false;
        this.events.push({
            type: 'projectileRetire',
            projectileId: projectile.id,
            x,
            y,
            side: projectile.side,
            sourceType: projectile.type,
        });
    }

    // A shell's landing shock: a shove of everyone it carries, then the area damage on soldiers and buildings.
    // `scale` is the share of the shove and the damage a repeated shock keeps (UpgradeEchoShock). The campaign upgrade
    // heavyShock widens the damage's radius, not the shove's (UpgradeHeavyShock); the returned `radius` is the
    // damage's.
    landingShock(p, x, y, radius, impactHeightFP, scale = 1) {
        const shove = p.mortar
            ? 0
            : LaunchImpact.blast(this, p, x, y, radius, impactHeightFP, scale);
        const unitDamage = (p.splashUnitDamage ?? p.damage) * scale,
            buildingDamage = p.splashBuildingDamage ?? p.damage;
        const heavy = UpgradeHeavyShock.spec(this, p);
        if (heavy) radius *= heavy.radiusScale;
        const blast = this.applyAreaDamage({
            sourceSide: p.side,
            sourceType: p.type,
            sourceEntityId: p.owner || null,
            x: x,
            y: y,
            radius,
            damage: unitDamage,
            damageClass: p.damageClass || 'normal',
            damageDelivery: p.payload ? 'launch-shell' : undefined,
            suppressImpactFx: true,
            strikePeak: p.mortar ? 1 : LaunchRules.unitImpactPeak,
            impactHeightFP,
        });
        for (const b of this.buildings) {
            if (!b || b.alive === false || b.side === p.side) continue;
            const body = LaunchImpact.distanceToBody(this, b, x, y, impactHeightFP, true);
            if (body.surfaceDistance > radius) continue;
            const mult = p.mortar
                ? 1
                : LaunchRules.strike(body.falloffDistance, radius, LaunchRules.buildingImpactPeak);
            blast.hits++;
            blast.peak = Math.max(blast.peak, mult);
            this.applyDamage(
                p.side,
                p.type,
                b,
                true,
                Math.max(1, Math.floor(buildingDamage * mult * scale)),
                p.owner || null,
                {
                    damageClass: p.damageClass || 'normal',
                    sourceDamageResolved: true,
                    suppressImpactFx: true,
                },
            );
        }
        blast.radius = radius;
        blast.heavy = !!heavy;
        blast.impactProfile = { unitDamage, buildingDamage: buildingDamage * scale, shove };
        return blast;
    }
    updateProjectiles() {
        // Continuation shells born this tick start moving on the following tick.
        const activeCount = this.projectiles.length;
        for (let index = 0; index < activeCount; index++) {
            const p = this.projectiles[index];
            if (!p.alive) continue;
            let aimX = Number(p.lockedAimX) || p.x,
                aimY = Number(p.lockedAimY) || p.y;
            const dx = aimX - p.x,
                dy = aimY - p.y,
                dist = fixedMath.hypot(dx, dy),
                step = p.speed / this.tps;
            const travel = Math.min(step, dist),
                toX = p.x + (dx / (dist || 1)) * travel,
                toY = p.y + (dy / (dist || 1)) * travel;
            // A seated seed (BuildingDefinition `seedShell`) comes down only at its declared place.
            const contact = BuildingDefinition.get(p.payload?.rootsAs)?.seedShell?.seated
                ? null
                : LaunchImpact.firstContact(this, p, toX, toY);
            if (contact) {
                aimX = contact.x;
                aimY = contact.y;
            }
            const arrivalStep = p.arcDistance != null ? step : Math.max(20, step);
            if (dist <= arrivalStep || contact) {
                if (LaunchShellPattern.split(this, p, aimX, aimY, contact)) continue;
                this.retireProjectile(p, aimX, aimY);
                const airRelease =
                    !contact && !!p.payload && !!LaunchRules.grain(p.payload.type).airReleaseHeight;
                const impactHeightFP =
                    contact?.impactHeightFP ??
                    Math.round(
                        (airRelease
                            ? LaunchImpact.projectileHeight(this, p, aimX, aimY)
                            : this.world.terrain.surfaces.heightAt(aimX, aimY)) * FP,
                    );
                const continuation = LaunchShellPattern.bounce(
                    this,
                    p,
                    aimX,
                    aimY,
                    contact,
                    impactHeightFP,
                );
                if (p.payload)
                    LaunchImpact.enqueue(this, p, aimX, aimY, impactHeightFP, { airRelease });
                // An airborne release opens the carrier without a ground shock.
                const radius = airRelease ? 0 : p.splash;
                if (p.payload && LaunchRules.grain(p.payload.type).acidLanding)
                    PlumAcid.markArea(this, p.side, p.type, aimX, aimY, radius, impactHeightFP);
                const blast = radius
                    ? this.landingShock(p, aimX, aimY, radius, impactHeightFP)
                    : { hits: 0, peak: 1, radius, heavy: false };
                if (radius) UpgradeEchoShock.queue(this, p, aimX, aimY, radius, impactHeightFP);
                const impact = {
                    type: p.mortar ? 'mortarImpact' : 'launchImpact',
                    side: p.side,
                    unit: p.type,
                    x: aimX,
                    y: aimY,
                    radius: blast.radius,
                    hits: blast.hits,
                    peak: Math.round(blast.peak * 100) / 100,
                    projectileId: p.id,
                    directHitId: contact?.id || null,
                    impactHeightFP,
                    dirX:
                        (p.lockedAimX - p.launchX) /
                        (fixedMath.hypot(p.lockedAimX - p.launchX, p.lockedAimY - p.launchY) || 1),
                    dirY:
                        (p.lockedAimY - p.launchY) /
                        (fixedMath.hypot(p.lockedAimX - p.launchX, p.lockedAimY - p.launchY) || 1),
                };
                if (blast.impactProfile) impact.impactProfile = blast.impactProfile;
                if (blast.heavy) impact.heavy = true;
                this.events.push(impact);
                LaunchShellPattern.continueBounce(this, p, aimX, aimY, continuation);
                continue;
            }
            p.x = toX;
            p.y = toY;
        }
        this.projectiles = this.projectiles.filter((p) => p.alive);
        UpgradeEchoShock.update(this);
        return null;
    }
    radiusFP(u) {
        return UNIT_RUNTIME_GEOMETRY[u.type]?.radiusFP || FP;
    }
    mass(u) {
        return UNIT_RUNTIME_GEOMETRY[u.type]?.mass || 100;
    }
    // One tick's contacts and overlap separation (UnitMotion.solveContacts) from where the units stood when this
    // tick's motion began.
    solveContacts() {
        const perf = this._perfCollect,
            motion = this.navigation.motion,
            mark = perf ? performance.now() : 0;
        motion.solveContacts(this.collisionStartFx, this.collisionStartFy);
        if (!perf) return;
        const stats = motion.contacts.stats;
        perf.collisionSolveMs += performance.now() - mark;
        perf.contactSurface = stats.surfaceContacts;
        perf.contactPairs = stats.pairContacts;
        perf.contactSkippedPairs = stats.skippedPairs;
        perf.contactGroups = stats.groups;
        perf.contactCasts = stats.casts;
        perf.contactSoftMoves = stats.softMoves;
        perf.contactHardMoves = stats.hardMoves;
    }

    updateBalanceTelemetry(winner = null) {
        const b = this.balanceStats || (this.balanceStats = createLocalBalanceStats());

        // Events are presentation/runtime data, not exported authoritative state. Consume them
        // once here to build local match diagnostics without influencing any gameplay decision.
        for (const e of this.events) {
            const side = Number(e?.side);
            if (e?.type === 'captureComplete' && (side === 0 || side === 1)) {
                b.captures[side]++;
                if (b.firstCaptureTick[side] == null) b.firstCaptureTick[side] = this.tick;
            } else if (e?.type === 'buildingDeath' && (side === 0 || side === 1)) {
                b.buildingLosses[side]++;
                if (e.isOutpost) b.outpostLosses[side]++;
            } else if (
                e?.type === 'hit' &&
                (e.sourceSide === 0 || e.sourceSide === 1) &&
                (side === 0 || side === 1) &&
                e.sourceSide !== side &&
                b.firstCombatTick == null
            ) {
                b.firstCombatTick = this.tick;
            }
        }

        if (winner && b.gameEndTick == null) {
            b.gameEndTick = this.tick;
            b.winner = winner;
        }

        if (this.tick % this.time.ceilTicks(BALANCE_SAMPLE_EVERY_MS) !== 0) return;

        const army = [0, 0];
        for (const u of this.units) if (u?.alive && (u.side === 0 || u.side === 1)) army[u.side]++;
        for (const side of [0, 1]) {
            b.currentArmy[side] = army[side];
            b.armyTotal[side] += army[side];
            b.armyPeak[side] = Math.max(b.armyPeak[side], army[side]);
        }
        b.samples++;
        b.lastSampleTick = this.tick;

        if (this.tick % this.time.ceilTicks(BALANCE_HISTORY_EVERY_MS) === 0) {
            b.history.push({
                tick: this.tick,
                tps: this.tps,
                wallet: this.wallet.slice(),
                army: army.slice(),
                captures: b.captures.slice(),
            });
            if (b.history.length > BALANCE_HISTORY_MAX)
                b.history.splice(0, b.history.length - BALANCE_HISTORY_MAX);
        }
    }
    cleanupDeadEntities() {
        // Death information is already emitted as an event in the death tick.
        // Keeping every corpse forever makes target scans, snapshots and checksums grow without bound.
        if (this.tick % this.time.ceilTicks(DEAD_ENTITY_CLEANUP_MS) !== 0) return;

        this.units = this.units.filter((u) => u.alive || u.impactMotion);

        // Destroyed ordinary buildings no longer participate in any simulation.
        // Base death ends the match before this matters; outpost capture state is released on death.
        const beforeBuildings = this.buildings.length;
        this.buildings = this.buildings.filter((b) => b.alive !== false);
        if (this.buildings.length !== beforeBuildings) this.markBuildingSpatialDirty();
    }

    step({ maintenance = false } = {}) {
        if (this.disposed) throw new Error('종료된 StrategySim은 다시 진행할 수 없습니다.');
        const started = typeof performance !== 'undefined' ? performance.now() : null;
        try {
            return this.stepSimulation(maintenance);
        } finally {
            // Coarse timing covers every tick, including one-off commands and cold paths.
            // The detailed stage/candidate counters below remain sampled once per second.
            if (started !== null) {
                const ms = performance.now() - started,
                    p = this.perfStats;
                p.lastStepMs = ms;
                p.stepSamples = (p.stepSamples || 0) + 1;
                p.stepCumulativeMs = (p.stepCumulativeMs || 0) + ms;
                p.maxStepMs = Math.max(p.maxStepMs || 0, ms);
                p.ewmaStepMs = p.stepSamples > 1 ? p.ewmaStepMs * 0.8 + ms * 0.2 : ms;
            }
        }
    }
    stepSimulation(maintenance = false) {
        const profile =
            (this.tick + 1) % this.time.ceilTicks(PERF_SAMPLE_EVERY_MS) === 0 &&
            typeof performance !== 'undefined';
        const now = profile ? () => performance.now() : null;
        const stepStart = profile ? now() : 0;
        this._perfCollect = profile
            ? {
                  spatialQueries: 0,
                  spatialCandidates: 0,
                  targetQueries: 0,
                  targetVisibilityRejects: 0,
                  sideSpatialQueries: 0,
                  visibilityChecks: 0,
                  collisionSolveMs: 0,
                  contactSurface: 0,
                  contactPairs: 0,
                  contactSkippedPairs: 0,
                  contactGroups: 0,
                  contactCasts: 0,
                  contactSoftMoves: 0,
                  contactHardMoves: 0,
                  buildingCollisionCandidates: 0,
                  combatTargetPickMs: 0,
                  combatTargetPickCalls: 0,
              }
            : null;

        this.tick++;
        this.events = [];
        HeroDeployment.expireReturnDashes(this);

        CampaignMission.beforeCommands(this);
        // An announced fog arrives where a wave's soldiers do (FogArrival), and the black cannons are raised and
        // fire (BlackCannon).
        FogArrival.beforeCommands(this);
        BlackCannon.beforeCommands(this);
        // The player's reinforcements from the sacs it broke come at their time (SporeSac).
        SporeSac.beforeCommands(this);
        const cmds = this.scheduled.get(this.tick) || [];
        for (const c of cmds) {
            const applied = this.applyCommand(c.actor, c.action) === true;
            if (maintenance) continue;
            this.commandReceipts.push({
                seq: c.seq,
                netcodeSequence: c.netcodeSequence,
                actor: c.actor,
                tick: this.tick,
                type: c.action.type,
                key: StableSerializationUtil.stableStringify(c.action),
                applied,
            });
            if (this.commandReceipts.length > 512) this.commandReceipts.shift();
        }
        this.scheduled.delete(this.tick);

        let mark = profile ? now() : 0;
        // One O(N) rebuild per tick replaces many O(N) target/id scans below.
        this.rebuildRuntimeIndexes();
        // Hero ally auras refresh their targets on the fresh index, before anything reads them this tick.
        HeroAllyAura.update(this);
        const indexMs = profile ? now() - mark : 0;

        mark = profile ? now() : 0;
        CardAmmo.update(this);
        ForwardCannon.decay(this);
        this.updateCapturePoints();
        OutpostHarvest.update(this);
        BlightField.update(this);
        this.updateLaunchSalvos();
        let winner = null;
        const worldMs = profile ? now() - mark : 0;

        // Collision motion origin: world-state changes above are already authoritative
        // placement. Combat/impulse movement below is the motion that solid contacts clip.
        this.captureCollisionStepStarts();
        UnitLobAttack.beginStep(this);

        mark = profile ? now() : 0;
        LaunchImpact.update(this);
        const vision = [this.visionSources(0), this.visionSources(1)];
        const visionMs = profile ? now() - mark : 0;

        mark = profile ? now() : 0;
        this.updateBuildingCombat(vision);
        const pendingContactAttacks = [];
        const pendingHarvestDeliveries = [];
        for (const u of this.units) {
            // A spore sac's captive takes no turn: it stands where it is bound (SporeSac). Nor does a subdued boss
            // (BlightBoss) or a practice target (CampaignPractice).
            if (
                !u.alive ||
                SporeSac.bound(u) ||
                BlightBoss.subdued(u) ||
                CampaignPractice.target(u)
            )
                continue;
            winner =
                this.updateCombat(u, vision, pendingContactAttacks, pendingHarvestDeliveries) ||
                winner;
        }
        const combatMs = profile ? now() - mark : 0;

        mark = profile ? now() : 0;
        this.solveContacts();
        // Touching sets a self-destruct off before any hit of this tick can cut it down.
        UnitSelfDestructAttack.resolveContacts(this, vision);
        RollingBody.flushHits(this);
        winner = ContactMelee.resolve(this, pendingContactAttacks, vision) || winner;
        for (const u of this.units) {
            this.navigation.motion.finishImpulseStep(u);
            const definition = UnitDefinition.get(u.type);
            if (definition?.leapAttack)
                UnitLeapAttack.flush(this, u, definition.leapAttack, definition.atk);
        }
        const collisionMs = profile ? now() - mark : 0;

        // Projectile hits inject velocity at this boundary. Both horizontal and vertical integration start next tick.
        mark = profile ? now() : 0;
        for (const heroes of this.heroes)
            for (const type of LaunchRules.heroTypes) {
                const hero = heroes[type];
                if (hero?.unitId == null) continue;
                const unit = this.liveEntityRefById(hero.unitId, 'unit')?.entity;
                // A subdued boss uses no ability (BlightBoss).
                if (unit && BlightBoss.subdued(unit)) continue;
                // The level-5 automatic strike checks its trigger and starts before the roll and shots advance.
                if (unit?.heroUltimate) HeroUltimate.update(this, unit, hero);
                if (unit?.heroRoll) HeroRollAttack.advance(this, unit);
                if (unit?.fruitAttack) FruitHeroAttack.update(this, unit);
                if (unit?.heroBowl) HeroBowling.advance(this, unit, hero);
                if (unit?.alive && unit.heroPassive) HeroPassive.update(this, unit);
            }
        winner = this.updateProjectiles() || winner;
        // Bowling balls and the soldiers they flung (BowlingBall): only in a match where one was thrown.
        BowlingBall.update(this);
        UnitLobAttack.step(this);
        GinkgoCloud.update(this);
        UnitThornAttack.update(this);
        LaunchImpact.deploy(this);
        this.resolveConstructionHits();
        HeroDeployment.settle(this);
        // A boss hero is switched between walking on and going back, and comes out again (BlightBoss).
        BlightBoss.update(this);
        // Soldiers left alone beside a whisperer change side (UnitWhisper).
        UnitWhisper.update(this);
        OutpostHarvest.resolveDeliveries(this, pendingHarvestDeliveries);
        // The tick the last practice target is down starts the mission's clock (CampaignPractice) and the boss comes.
        if (CampaignPractice.update(this)) BlightBoss.start(this);
        const projectileMs = profile ? now() - mark : 0;

        mark = profile ? now() : 0;
        // Combat damage reports are not victory authority. Resolve once from the final world state.
        winner = this.netcodeMatchResult?.winner || this.baseOutcome();
        const campaign = this.rules.campaign;
        if (!this.netcodeMatchResult) {
            winner = CampaignMission.resolve(this, winner);
            // No win while a practice runs (CampaignPractice); a loss stands.
            winner = CampaignPractice.resolve(this, winner);
        }
        // The side goal is judged on the tick's final world and winner (SideGoal).
        SideGoal.update(this, winner);
        if (!maintenance) this.updateBalanceTelemetry(winner);
        this.cleanupDeadEntities();
        PlumAcid.update(this);
        const postMs = profile ? now() - mark : 0;

        if (profile) {
            const total = now() - stepStart,
                p = this.perfStats,
                c = this._perfCollect;
            let aliveUnits = 0;
            for (const u of this.units) if (u.alive) aliveUnits++;
            p.sampleTick = this.tick;
            p.totalMs = total;
            p.indexMs = indexMs;
            p.worldMs = worldMs;
            p.visionMs = visionMs;
            p.combatMs = combatMs;
            p.projectileMs = projectileMs;
            p.collisionMs = collisionMs;
            p.postMs = postMs;
            p.collisionSolveMs = c.collisionSolveMs;
            p.collisionOtherMs = Math.max(0, collisionMs - c.collisionSolveMs);
            for (const key of [
                'contactSurface',
                'contactPairs',
                'contactSkippedPairs',
                'contactGroups',
                'contactCasts',
                'contactSoftMoves',
                'contactHardMoves',
                'combatTargetPickMs',
                'combatTargetPickCalls',
            ])
                p[key] = c[key];
            p.combatOtherMs = Math.max(0, combatMs - c.combatTargetPickMs);
            p.aliveUnits = aliveUnits;
            p.projectiles = this.projectiles.length;
            p.peakAliveUnits = Math.max(p.peakAliveUnits || 0, aliveUnits);
            p.peakBuildings = Math.max(p.peakBuildings || 0, this.buildings.length);
            p.peakProjectiles = Math.max(p.peakProjectiles || 0, this.projectiles.length);
            p.spatialQueries = c.spatialQueries;
            p.spatialCandidates = c.spatialCandidates;
            p.targetQueries = c.targetQueries;
            p.targetVisibilityRejects = c.targetVisibilityRejects;
            p.sideSpatialQueries = c.sideSpatialQueries;
            p.visibilityChecks = c.visibilityChecks;
            p.buildingCollisionCandidates = c.buildingCollisionCandidates || 0;
        }
        this._perfCollect = null;
        return winner;
    }
    baseOutcome() {
        const alive = (side) =>
            this.buildings.some(
                (b) =>
                    b.alive !== false &&
                    b.hp > 0 &&
                    b.side === side &&
                    BuildingDefinition.isMainBase(b.type),
            );
        const host = alive(0),
            guest = alive(1);
        return host && guest ? null : host ? 'host' : guest ? 'guest' : 'draw';
    }
    mapFingerprint() {
        return HashUtil.hash(StableSerializationUtil.stableStringify(this.mapDescriptor));
    }
    checksum() {
        return RallyNetcode.hashBytes(RallyStateCodec.encode(this.exportState()))
            .toString(16)
            .padStart(8, '0');
    }
    exportState({ includeIdentity = true } = {}) {
        this.navigation?.sync();
        const source = { ...this, scheduled: [...this.scheduled.entries()] };
        delete source.units;
        delete source.buildings;
        delete source.projectiles;
        // SDK mementos reference these immutable definitions by match identity. Omit
        // them before capture/clone, rather than copying then discarding a large map.
        if (!includeIdentity) {
            delete source.rules;
            delete source.mapDescriptor;
        }
        const state = StrategySim.stateContract.capture(source, 'save');
        state.units = this.units.map((u) => u.toState('save'));
        state.buildings = this.buildings.map((b) => b.toState('save'));
        state.projectiles = this.projectiles.map((p) => p.toState('save'));
        return state;
    }
    importState(s, { rollback = false, maintenance = false } = {}) {
        UnitResultStats.validate(s.unitResultStats);
        GinkgoCloud.validate(s);
        PlumAcid.validate(s);
        CampaignMission.validate(s, s.rules?.campaign?.mission);
        BowlingBall.validate(s);
        OutpostHarvest.validate(s);
        const retained = {
            mapDescriptor: this.mapDescriptor,
            rules: this.rules,
            decks: this.decks,
            campaignUpgrades: this.campaignUpgrades,
        };
        const retainedNavigation =
            rollback && this.navigation instanceof TerrainNavigation ? this.navigation : null;
        if (rollback) {
            for (const key of Object.keys(retained))
                if (
                    s[key] !== retained[key] &&
                    StableSerializationUtil.stableStringify(s[key] ?? null) !==
                        StableSerializationUtil.stableStringify(retained[key])
                )
                    throw new Error(`롤백의 ${key} 정의가 현재 경기와 다릅니다.`);
        }
        this.disposed = false;
        const source = { ...s };
        if (rollback) for (const key of Object.keys(retained)) delete source[key];
        else {
            source.decks = LaunchRules.normalizeDeckPair(s.decks);
            source.campaignUpgrades = CampaignUpgrades.normalizePair(
                s.campaignUpgrades,
                !!(s.rules ?? this.rules).campaign,
            );
        }
        const copy = StateValue.copy(source),
            scheduled = copy.scheduled || [];
        delete copy.scheduled;
        if (rollback) Object.assign(copy, retained);
        // A saved field the restored state does not have (an optional one, created after that state was taken) goes
        // away, in a rollback and in a full restore alike. The match identity stays when a state leaves it out.
        for (const key of StrategySim.stateContract.keys(this, 'save'))
            if (
                !Object.prototype.hasOwnProperty.call(copy, key) &&
                !Object.prototype.hasOwnProperty.call(retained, key) &&
                key !== 'scheduled'
            )
                delete this[key];
        Object.assign(this, copy);
        if (!copy.campaignMission) delete this.campaignMission;
        StateValue.freeze(this.decks);
        StateValue.freeze(this.campaignUpgrades);
        CampaignUpgrades.index(this);
        StateValue.freeze(this.mapDescriptor);
        this.world = WorldContext.fromMap(this.mapDescriptor);
        this.tps = RangeUtil.clamp(
            Math.round(Number(this.rules?.simulation?.tps) || SIM_TPS),
            10,
            30,
        );
        this.time = SimulationTiming.time(this.tps);
        this.units = (copy.units || []).map(Unit.fromState);
        this.buildings = (copy.buildings || []).map(Building.fromState);
        this.projectiles = (copy.projectiles || []).map(Projectile.fromState);
        this.scheduled = new Map(scheduled);
        this.events = [];
        SimulationRuntimeState.initialize(this, { maintenance });
        if (retainedNavigation && retainedNavigation.geometry === this.world.terrain) {
            this.navigation = retainedNavigation;
            this.navigation.motion = new UnitMotion(this.navigation);
        }
        this.navigation.sceneTick = -1;
        // A kept (rollback) navigation follows the restored layout by its change rectangles; a new one is built now.
        if (this.navigation === retainedNavigation) this.navigation.sync();
        else this.navigation.prepare();
        this.rebuildRuntimeIndexes();
    }
    snapshot() {
        const started = performance.now();
        try {
            this.navigation?.sync();
            return {
                tick: this.tick,
                tps: this.tps,
                decks: StateValue.copy(this.decks),
                campaignUpgrades: StateValue.copy(this.campaignUpgrades),
                mapDescriptor: this.mapDescriptor,
                launchDeployments: StateValue.copy(this.launchDeployments),
                campaignMission: CampaignMission.snapshot(this.campaignMission),
                ginkgoClouds: GinkgoCloud.view(this),
                ...(this.bowling && { bowlingBalls: StateValue.copy(BowlingBall.view(this)) }),
                plumMarks: PlumAcid.view(this),
                blightField: BlightField.view(this),
                fogArrival: FogArrival.view(this),
                blackCannon: BlackCannon.view(this),
                assault: CampaignDefense.view(
                    this,
                    CampaignMission.clock(this),
                    CampaignMission.startTick(this),
                ),
                sporeReinforce: SporeSac.view(this),
                blightBoss: BlightBoss.view(this),
                campaignPractice: CampaignPractice.view(this),
                sideGoal: SideGoal.view(this),
                heroes: StateValue.copy(this.heroes),
                heroRecovery: StateValue.copy(this.heroRecovery),
                heroGrowth: StateValue.copy(this.heroGrowth),
                cardAmmo: StateValue.copy(this.cardAmmo),
                heroReserveHp: this.heroes.map((heroes, side) =>
                    Object.fromEntries(
                        Object.keys(heroes).map((type) => [
                            type,
                            HeroDeployment.reserveHp(this, side, type),
                        ]),
                    ),
                ),
                unitThornProjectiles: StateValue.copy(
                    this.unitThornProjectiles.filter((p) => p.startTick <= this.tick),
                ),
                wallet: this.wallet.slice(),
                premiumWallet: this.premiumWallet.slice(),
                harvestIncome: StateValue.copy(this.harvestIncome),
                launchRangeLevel: this.launchRangeLevel.slice(),
                launchStats: StateValue.copy(this.launchStats),
                unitResultStats: StateValue.copy(this.unitResultStats),
                flags: CloneUtil.clone(this.flags),
                capturePoints: CloneUtil.clone(this.capturePoints),
                units: this.units.map((u) => u.toState('view')),
                buildings: this.buildings.map((b) => b.toState()),
                projectiles: this.projectiles.map((p) => p.toState()),
                unitLobProjectiles: this.unitLobProjectiles
                    .filter((p) => p.startTick <= this.tick)
                    .map((p) => ({
                        id: p.id,
                        side: p.side,
                        sourceId: p.sourceId,
                        sourceType: p.sourceType,
                        startTick: p.startTick,
                        x: p.x,
                        y: p.y,
                        zFP: p.zFP,
                        heightFP: Math.max(
                            0,
                            p.zFP - Math.round(this.world.terrain.surfaces.heightAt(p.x, p.y) * FP),
                        ),
                        vxFP: p.vxFP,
                        vyFP: p.vyFP,
                        vzFP: p.vzFP,
                        landedAtTick: p.landedAtTick,
                        explodeTick: p.explodeTick,
                        grounded: p.grounded,
                    })),
                events: StateValue.copy(this.events),
            };
        } finally {
            const perf = this.perfStats;
            perf.snapshotMs = performance.now() - started;
            perf.snapshotCumulativeMs = (perf.snapshotCumulativeMs || 0) + perf.snapshotMs;
            perf.maxSnapshotMs = Math.max(perf.maxSnapshotMs, perf.snapshotMs);
            perf.snapshotSamples++;
        }
    }
}

export { StrategySim };
