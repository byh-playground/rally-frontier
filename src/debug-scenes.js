import { BattlefieldProjection } from './sim/terrain.js';
import { MapPropLayout } from './render/map-look-props.js';
import { LandscapeLayout } from './render/map-look-layout.js';
/**
 * 주소로 여는 확인·측정용 장면(`?debug=1&scene=이름&tick=N&…`, GameKit debug-tools installDebugHost).
 * 일반 실행에서는 불러오지 않는다. 호스트는 debug·scene·tick만 읽고 나머지는 문자열 그대로 넘기므로
 * 값의 형식은 각 장면이 정하고, 틀리면 그대로 실패한다. 장면 목록·예시 주소는 AGENTS.md "디버그 장면"에 있다.
 *
 * 모든 장면은 카드 시연과 같은 경로(src/ui/sim-scene.js SimScene: GameKit scenario + 경기 렌더러 + 경기
 * 연출)로 돈다. 표시는 가상 시계로 틱에서만 시간을 읽어 같은 주소가 같은 그림을 만들고, 시뮬레이션 틱
 * 시간은 실제 시계로 잰다(StrategySim.step의 기존 계측).
 */
import { Building } from './sim/entities.js';
import { UNITS } from './units/index.js';
import { BuildingDefinition } from './definitions/buildings.js';
import { MAP_THEMES } from './definitions/map-themes.js';
import { FP } from './core/config.js';
import { GameRuleRuntime } from './core/game-rules.js';
import { CampaignCatalog } from './definitions/campaign.js';
import { NEUTRAL_PACE, CampaignPace } from './definitions/campaign-pace.js';
import { HeroGrowth } from './sim/hero-growth.js';
import { LaunchRules } from './sim/launch-rules.js';
import { HashUtil, MapGeneration } from './sim/map-generation.js';
import { HERO_LEVEL_KILLS, RESOURCE_SCALE } from './units/baseline.js';
import { BotController } from './ai/bot-controller.js';
import { SoloBotProfiles } from './ai/solo-bot-profiles.js';
import { Blight } from './sim/blight.js';
import { BlightBoss } from './sim/blight-boss.js';
import { BowlingAim } from './sim/capabilities/bowling-aim.js';
import { BowlingBall } from './sim/capabilities/bowling-ball.js';
import { BlightField } from './sim/blight-field.js';
import { CampaignMission } from './sim/campaign-mission.js';
import { CampaignPractice } from './sim/campaign-practice.js';
import { SideGoal } from './sim/side-goal.js';
import { SporeSac } from './sim/spore-sac.js';
import { UnitDefinition } from './definitions/units.js';
import { StableSerializationUtil } from './net/lobby-codec.js';
import { RollingBody } from './sim/capabilities/rolling-body.js';
import { UnitFlight } from './sim/capabilities/unit-flight.js';
import { UnitBreathAttack } from './sim/capabilities/unit-breath-attack.js';
import { UnitChainAttack } from './sim/capabilities/unit-chain-attack.js';
import { Knockback } from './sim/knockback.js';
import { StrategySim } from './sim/strategy-sim.js';
import { ShowcaseSurface } from './ui/showcase-host.js';
import { SimScene } from './ui/sim-scene.js';
import { TitleSceneDirection } from './ui/title-scenes.js';
import { UnitShowcase } from './ui/unit-showcase.js';

// The virtual clock starts here, so absolute-time animation is the same on every open. A page must open its
// scene before this much real time has passed, or a published presentation time would run backwards.
const EPOCH_MS = 10_000_000;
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
const round = (value) => Math.round(value * 100) / 100;
// The `mix-battle` cards: the ordinary deck (no hero) without the builder sesame, whose edge is outpost work, and
// without the cards that cannot hit a ground unit (peanut, sticky rice: buildings and cannons only).
const MIX_POOL = Object.freeze(
    LaunchRules.deck.filter(
        (type) => type !== 'sesame' && !UnitDefinition.onlyAttacksBuildings(type),
    ),
);
// How quickly the launch scene's following camera catches up with the squad (ms, exponential).
const FOLLOW_MS = 400;

function integer(scene, name, text) {
    if (!/^\d+$/.test(text ?? '')) throw new Error(`${scene} needs an integer ${name}: ${text}`);
    return Number(text);
}
// A positive number such as 1.6 or 0.25 (a camera zoom below 1 shows more of the map).
function positive(scene, name, text) {
    if (!/^(\d+|\d*\.\d+)$/.test(text ?? '') || !(Number(text) > 0))
        throw new Error(`${scene} needs a positive number ${name}: ${text}`);
    return Number(text);
}
function unitType(scene, name, text) {
    if (!UnitDefinition.get(text))
        throw new Error(`${scene} needs a unit type for ${name}: ${text}`);
    return text;
}
function flag(scene, name, text) {
    if (text !== undefined && text !== '1')
        throw new Error(`${scene} takes ${name}=1 or nothing: ${text}`);
    return text === '1';
}

// A match on one of the PvP maps (game-rules.js presets), with both sides' decks at the starter deck, or both at
// `deck` (comma-separated cards, LaunchRules.normalizeDeck checks it). `upgrades` and `blight` (see stagedMatch) turn
// on the host side's campaign upgrades and the guest side's blight; `sporeSacs` is the stage's spore sac declaration,
// `fields` its blight roots (blightRootDeclaration), `blackCannons` and `fogArrivals` its black cannons and fog
// arrivals (blackCannonDeclaration, fogArrivalDeclaration) and `boss` its boss (bossDeclaration): the guest deck then carries the boss as its hero.
// `practice` is the stage's practice (practiceDeclaration, a function of the host deck and the map's spawns) and
// `sideGoal` its side goal (sideGoalDeclaration).
function createMatchSim(
    scene,
    map,
    seed,
    deck = undefined,
    upgrades = undefined,
    blight = undefined,
    sporeSacs = undefined,
    fields = undefined,
    blackCannons = undefined,
    fogArrivals = undefined,
    boss = undefined,
    practice = undefined,
    sideGoal = undefined,
) {
    const rules = GameRuleRuntime.resolveMatchRules({ presetId: map }),
        cards = deck === undefined ? LaunchRules.starterDeck : String(deck).split(','),
        guest =
            // A hero boss is in the guest deck; a field boss is no card.
            boss === undefined || BlightBoss.field(boss.type)
                ? cards
                : [boss.type, ...cards.filter((type) => !LaunchRules.isHeroType(type))].slice(
                      0,
                      LaunchRules.deckLimit,
                  );
    return stagedMatch(scene, integer(scene, 'seed', seed), rules, map, [cards, guest], {
        upgrades,
        blight,
        sporeSacs,
        fields,
        blackCannons,
        fogArrivals,
        boss,
        practice: practice?.(cards, spawnsOf(rules, integer(scene, 'seed', seed))),
        sideGoal,
    });
}

// The map's { host, guest } spawns for these rules and seed, before the match is made.
function spawnsOf(rules, seed) {
    return MapGeneration.generateMapDescriptor({ rules, seed, roundNumber: rules.roundNumber || 1 })
        .spawns;
}

// `practice=<type>&practiceCount=N`: the stage's practice (CampaignPractice) with N `type` soldiers as its targets,
// standing in a square block around `place(spawns)` (the map's { host, guest } spawns), the host deck's first card
// as its card. Returns a function of (host deck, spawns) that makes the declaration, or undefined without `practice`.
function practiceDeclaration(scene, params, place) {
    if (params.practice === undefined) return undefined;
    const type = unitType(scene, 'practice', params.practice),
        count = integer(scene, 'practiceCount', params.practiceCount);
    return (deck, spawns) => ({
        card: deck[0],
        cue: '디버그 익히기: 표적을 모두 쓰러뜨려요',
        targets: [{ type, ...place(spawns), count, columns: Math.ceil(Math.sqrt(count)) }],
    });
}

// `sideGoal=<kind>[,<value>]`: the stage's side goal (SideGoal). The value is `count` of freeCaptives, `ms` of
// withinMs and `hpRatio` of keepAlive (the main base), e.g. `sideGoal=freeCaptives`, `sideGoal=freeCaptives,6`,
// `sideGoal=breakRoots`, `sideGoal=withinMs,60000`, `sideGoal=keepAlive,0.9`, `sideGoal=lossesAtMost,10`. Returns that declaration, or undefined.
function sideGoalDeclaration(scene, params) {
    if (params.sideGoal === undefined) return undefined;
    const [kind, value] = String(params.sideGoal).split(','),
        number = () => positive(scene, 'sideGoal', value);
    if (kind === 'freeCaptives')
        return { kind, ...(value !== undefined && { count: integer(scene, 'sideGoal', value) }) };
    if (kind === 'breakRoots') return { kind };
    if (kind === 'withinMs') return { kind, ms: number() };
    if (kind === 'lossesAtMost') return { kind, count: integer(scene, 'sideGoal', value) };
    if (kind === 'keepAlive') return { kind, hpRatio: number() };
    throw new Error(
        `${scene} takes sideGoal=<${SideGoal.KINDS.join('|')}>[,value]: ${params.sideGoal}`,
    );
}

// The practice and the side goal (every scene with one): `practice` is the tick it ended (null while it runs), the
// targets still standing and the mission's clock now (CampaignMission.clock); `sideGoal` is the goal with its status
// ('open', 'met', 'missed'), the tick it stopped being open and its progress (SideGoal.view).
function missionDevicesState(sim) {
    return {
        ...(sim.campaignPractice && {
            practice: { ...CampaignPractice.view(sim), clock: CampaignMission.clock(sim) },
        }),
        ...(sim.sideGoal && { sideGoal: SideGoal.view(sim) }),
    };
}

// `boss=<hero>&bossX&bossY` (the `unit` scene, with `blight=1`; `boss=black-fog` is the field boss, without a level, with an optional whole health `bossHp`): the stage's boss (BlightBoss) at level `bossLevel`
// (default 5), fired from the enemy main base at (bossX, bossY) at the start, with `escort=<type>&escortCount=N`
// escorts standing 120 toward the enemy base from it (none without `escort`). Returns that declaration, or undefined
// without `boss`.
function bossDeclaration(scene, params) {
    if (params.boss === undefined) return undefined;
    const type = unitType(scene, 'boss', params.boss);
    const field = BlightBoss.field(type);
    if (!field && !LaunchRules.isHeroType(type))
        throw new Error(`${scene} needs a hero or a field boss for boss: ${type}`);
    const x = integer(scene, 'bossX', params.bossX),
        y = integer(scene, 'bossY', params.bossY);
    return {
        type,
        ...(!field && {
            level:
                params.bossLevel === undefined ? 5 : integer(scene, 'bossLevel', params.bossLevel),
        }),
        x,
        y,
        ...(field &&
            params.bossHp !== undefined && { hp: integer(scene, 'bossHp', params.bossHp) }),
        ...(params.escort !== undefined && {
            escorts: [
                {
                    type: unitType(scene, 'escort', params.escort),
                    x,
                    y: y - 120,
                    count: integer(scene, 'escortCount', params.escortCount),
                },
            ],
        }),
    };
}

// The scene's boss (every scene with one, `boss`): its level, kills, kills left to its awakening, health and
// attack now, the tick it landed and its landing strike's hits, its automatic strikes ([tick, kind] each), its
// level-ups ([tick, level, kills]), the tick it was subdued, whether it is still alive (a subdued boss is), whether
// it is still blighted and the tick the blight left it, and the outcome: the first tick the match had a winner, the
// winner and why (`base-destroyed` for either main base; the boss is no goal). With an `advance` rule the state
// also has its `stance` and `call` (BlightBoss.view).
function createBossProbe() {
    let landedTick = null,
        strikeHits = null,
        freedTick = null,
        outcome = null,
        seenTick = -1;
    const ultimates = [],
        levelUps = [];
    // A hero boss's switches (`heroAi`): [tick, 'advance'|'return'|'away'|'dead'] each time it changed.
    const modes = [];
    return {
        observe(sim) {
            if (!sim.blightBoss || seenTick === sim.tick) return;
            seenTick = sim.tick;
            const type = sim.rules.campaign.boss.type;
            for (const event of sim.events) {
                if (event.side !== 1) continue;
                if (event.type === 'launchLand' && event.unit === type) landedTick ??= sim.tick;
                else if (event.type === 'heroLandingStrike' && event.unit === type)
                    strikeHits ??= event.hits;
                else if (event.type === 'heroUltimate' && event.unit === type)
                    ultimates.push([sim.tick, event.kind]);
                else if (event.type === 'heroLevelUp' && event.heroType === type)
                    levelUps.push([sim.tick, event.level, event.kills]);
                else if (event.type === 'blightFreed' && event.unitType === type)
                    freedTick ??= sim.tick;
            }
            const declared = sim.rules.campaign.boss;
            if (!BlightBoss.field(declared.type)) {
                const mode = sim.heroes[Blight.ENEMY_SIDE][declared.type]?.mode ?? 'away';
                if (modes.at(-1)?.[1] !== mode) modes.push([sim.tick, mode]);
            }
            if (outcome) return;
            const winner = sim.baseOutcome();
            if (winner) outcome = { tick: sim.tick, winner, reason: 'base-destroyed' };
        },
        state(sim) {
            const unit = BlightBoss.unit(sim);
            return {
                modes,
                ...BlightBoss.view(sim),
                atk: unit?.heroGrowth ? HeroGrowth.atk(unit) : null,
                x: unit ? round(unit.x) : null,
                y: unit ? round(unit.y) : null,
                target: unit ? unit.target : null,
                alive: unit ? unit.alive : null,
                blighted: unit ? Blight.is(unit) : null,
                landedTick,
                strikeHits,
                ultimates,
                levelUps,
                freedTick,
                outcome,
            };
        },
    };
}

// `blackCannon=<x>,<y>` (several: `<x>,<y>;<x>,<y>`), in the `unit` and `launch` scenes with `blight=1`: black
// cannons as a stage's `blackCannons` declaration (BlackCannon) at those sites, each site a direction of its own: the
// enemy main base raises them from the start, `cannonMax` (default 2, at most the number of sites) at once, each
// landing announced `cannonWarnMs` (default 3000) ahead and each cannon firing `cannonCount` (default 8)
// `cannonUnit` (default rice) every `cannonEveryMs` (default 8000). Returns that declaration, or undefined without
// `blackCannon`.
function blackCannonDeclaration(scene, params) {
    if (params.blackCannon === undefined) return undefined;
    const number = (name, fallback) =>
        params[name] === undefined ? fallback : integer(scene, name, params[name]);
    const places = String(params.blackCannon).split(';'),
        max = Math.min(number('cannonMax', 2), places.length);
    return {
        max,
        againMs: 8000,
        shotDownMs: 15_000,
        startMs: Array(max).fill(0),
        warnMs: number('cannonWarnMs', 3000),
        firstMs: 2000,
        everyMs: number('cannonEveryMs', 8000),
        reach: 300,
        volleys: [
            {
                type:
                    params.cannonUnit === undefined
                        ? 'rice'
                        : unitType(scene, 'cannonUnit', params.cannonUnit),
                count: number('cannonCount', 8),
            },
        ],
        sites: places.map((site, i) => {
            const place = /^(\d+),(\d+)$/.exec(site);
            if (!place)
                throw new Error(`${scene} needs blackCannon=<x>,<y>[;...]: ${params.blackCannon}`);
            return { x: Number(place[1]), y: Number(place[2]), way: String(i) };
        }),
    };
}

// `fogAt=<x>,<y>` (the same scenes, with `blight=1`): one black fog's announced arrival there, `fogMs` (default
// 10000) with a `fogWarnMs` (default 5000) warning (FogArrival). Returns that declaration, or undefined.
function fogArrivalDeclaration(scene, params) {
    if (params.fogAt === undefined) return undefined;
    const place = /^(\d+),(\d+)$/.exec(params.fogAt);
    if (!place) throw new Error(`${scene} needs fogAt=<x>,<y>: ${params.fogAt}`);
    const number = (name, fallback) =>
        params[name] === undefined ? fallback : integer(scene, name, params[name]);
    return [
        {
            atMs: number('fogMs', 10_000),
            warnMs: number('fogWarnMs', 5000),
            formation: { type: 'black-fog', x: Number(place[1]), y: Number(place[2]), count: 1 },
        },
    ];
}

// What a defence did (every scene with black cannons, fog arrivals or kept cannons, `defense`): the ticks the
// enemy's target changed (`switches`: [tick, cannon]) and was warned (`warns`), the black potatoes fired (`raised`) and shot out of the air (`shotDown`),
// the black cannons that stood up (`stood`: [tick, x, y, way]), the landings announced (`cannonWarns`), where the
// potatoes came down (`landed`), the share of ticks with two or more (`twoShare`), the ticks two shared a way
// (`sameWay`), the cannons broken by the player (`broken`) or wore away (`worn`),
// the potatoes killed before standing up (`seedsKilled`), the most black cannons at once counting those still coming
// (`most`), the shells the black cannons fired (`shells`), every enemy soldier that has appeared (`enemies`, by type
// `enemyTypes`), the fogs that arrived (`fogTicks`) and the cannon whose fall lost the stage (`lost`).
function createDefenseProbe() {
    const known = new Set(),
        seeds = new Map(),
        standing = new Set(),
        switches = [],
        warns = [],
        stood = [],
        cannonWarns = [],
        landed = [],
        fogTicks = [],
        enemyTypes = {},
        counts = { raised: 0, shotDown: 0, broken: 0, worn: 0, seedsKilled: 0, most: 0, shells: 0 };
    let enemies = 0,
        both = 0,
        sameWay = 0,
        ticks = 0;
    return {
        observe(sim) {
            for (const event of sim.events)
                if (event.type === 'assaultSwitch') switches.push([sim.tick, event.point]);
                else if (event.type === 'assaultWarn') warns.push([sim.tick, event.point]);
                else if (event.type === 'fogArrive') fogTicks.push(sim.tick);
                else if (event.type === 'blackCannonFired') counts.raised++;
                else if (event.type === 'blackCannonShotDown') counts.shotDown++;
                else if (event.type === 'blackCannonWarn')
                    cannonWarns.push([sim.tick, event.x, event.y, event.landTick]);
                else if (event.type === 'launchFire' && event.cannonType === 'black-cannon')
                    counts.shells++;
                else if (event.type === 'buildingDeath' && event.entity === 'black-cannon')
                    counts[event.killerSide === 0 ? 'broken' : 'worn']++;
            for (const unit of sim.units) {
                if (unit.side !== 1) continue;
                if (unit.rootsAs) {
                    if (unit.alive && !seeds.has(unit.id)) {
                        seeds.set(unit.id, unit);
                        landed.push([sim.tick, Math.round(unit.x), Math.round(unit.y)]);
                    }
                    continue;
                }
                if (known.has(unit.id) || unit.practiceTarget) continue;
                known.add(unit.id);
                enemies++;
                enemyTypes[unit.type] = (enemyTypes[unit.type] || 0) + 1;
            }
            for (const building of sim.buildings)
                if (building.type === 'black-cannon' && !standing.has(building.id)) {
                    standing.add(building.id);
                    stood.push([
                        sim.tick,
                        building.x,
                        building.y,
                        sim.rules.campaign.blackCannons.sites[building.rootSite].way,
                    ]);
                }
            for (const [id, unit] of seeds)
                if (!unit.alive) {
                    // Gone without a cannon on its spot: killed while still growing.
                    if (unit.hp <= 0) counts.seedsKilled++;
                    seeds.delete(id);
                }
            const raisers = sim.blackCannon;
            if (raisers) {
                const sites = sim.rules.campaign.blackCannons.sites,
                    ways = [...raisers.raising, ...raisers.standing].map((e) => sites[e.site].way);
                counts.most = Math.max(counts.most, raisers.owned);
                ticks++;
                if (raisers.owned > 1) both++;
                if (new Set(ways).size !== ways.length) sameWay++;
            }
        },
        state: (sim) => ({
            switches,
            warns,
            ...counts,
            stood,
            cannonWarns,
            landed,
            // The share of the ticks with two or more, and the ticks two shared a direction (0 by the rule).
            twoShare: ticks ? Math.round((both / ticks) * 100) / 100 : 0,
            sameWay,
            enemies,
            enemyTypes,
            fogTicks,
            lost: sim.campaignMission?.lostPoint ?? null,
        }),
    };
}

// `root=<x>,<y>` (several: `root=<x>,<y>;<x>,<y>`), in the `unit` and `launch` scenes with `blight=1`: the stage's
// blight roots, as its `blightRoots` declaration (BlightField). Returns that declaration, or undefined without `root`.
function blightRootDeclaration(scene, params) {
    if (params.root === undefined) return undefined;
    return {
        blightRoots: String(params.root)
            .split(';')
            .map((text) => {
                const place = /^(\d+),(\d+)$/.exec(text);
                if (!place) throw new Error(`${scene} cannot read root=${params.root}`);
                return { x: Number(place[1]), y: Number(place[2]) };
            }),
    };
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
function createBlightFieldProbe() {
    const lost = new Map(),
        radiusLog = {},
        planted = [],
        broken = [],
        gone = [],
        hitsBySide = [0, 0],
        taken = { sheltered: {}, open: {} };
    let dealt = 0,
        hits = 0,
        airHits = 0,
        buildingHits = 0,
        shelteredTicks = 0;
    return {
        observe(sim) {
            const state = sim.blightField;
            if (!state) return;
            const ids = new Set(state.patches.map((patch) => patch.id));
            for (const id of Object.keys(radiusLog))
                if (!ids.has(id) && !gone.some(([, goneId]) => goneId === id))
                    gone.push([sim.tick, id]);
            for (const patch of state.patches) {
                const log = (radiusLog[patch.id] ||= []);
                if (log.at(-1)?.[1] !== patch.radius) log.push([sim.tick, patch.radius]);
                if (patch.broken && !broken.some(([, id]) => id === patch.id))
                    broken.push([sim.tick, patch.id]);
            }
            for (const unit of sim.units) if (BlightField.shelters(sim, unit)) shelteredTicks++;
            for (const event of sim.events) {
                if (event.type === 'blightRootPlanted') planted.push(sim.tick);
                if (event.type !== 'hit') continue;
                if (event.sourceId !== BlightField.SOURCE) {
                    const target = !event.isBuilding && sim.unitById.get(event.targetId);
                    if (!target || target.side !== Blight.ENEMY_SIDE) continue;
                    const bucket = BlightField.at(sim, target.x, target.y)
                        ? taken.sheltered
                        : taken.open;
                    bucket[event.amount] = (bucket[event.amount] || 0) + 1;
                    continue;
                }
                hits++;
                dealt += event.amount;
                if (event.isBuilding) buildingHits++;
                else {
                    hitsBySide[event.side]++;
                    if (UnitFlight.airborne(sim.unitById.get(event.targetId))) airHits++;
                    lost.set(event.targetId, (lost.get(event.targetId) || 0) + event.amount);
                }
            }
        },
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
                stood: Object.keys(radiusLog).length,
                planted,
                broken,
                gone,
                radiusLog,
                dealt,
                hits,
                hurtUnits: lost.size,
                mostOnOneUnit: Math.max(0, ...lost.values()),
                hitsBySide,
                airHits,
                buildingHits,
                standing,
                shelteredTicks,
                taken,
            };
        },
    };
}

// `sac=<x>,<y>&captive=<type>&captiveCount=N` (the `unit` and `launch` scenes, with `blight=1`): one spore sac at
// (x, y) with N blighted soldiers of that type bound to it, as a stage's `sporeSacs` declaration (SporeSac). Returns
// that declaration, or undefined without `sac`.
function sporeSacDeclaration(scene, params) {
    if (params.sac === undefined) return undefined;
    const place = /^(\d+),(\d+)$/.exec(params.sac);
    if (!place) throw new Error(`${scene} needs sac=<x>,<y>: ${params.sac}`);
    return [
        {
            x: Number(place[1]),
            y: Number(place[2]),
            captives: [
                {
                    type: unitType(scene, 'captive', params.captive),
                    count: integer(scene, 'captiveCount', params.captiveCount),
                },
            ],
        },
    ];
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
function createSporeSacProbe(scene, sim) {
    const sac = sim.buildings.find((b) => BuildingDefinition.get(b.type).sporeSac);
    if (!sac) return null;
    // The scene runner may restore the simulation, so the sac and the captives are read by id each time.
    const { id, x, y, side, type, maxHp } = sac,
        start = new Map(
            sim.units
                .filter((unit) => unit.sporeSac === id)
                .map((unit) => [unit.id, { x: unit.x, y: unit.y, hp: unit.hp, lost: 0 }]),
        ),
        converted = new Set(),
        types = {},
        ticks = [];
    // Is anything of its old side left on a soldier that has just joined the host side?
    const residue = (unit) => {
        const ally = (entityId) => {
            const entity = sim.unitById.get(entityId) ?? sim.buildingById.get(entityId);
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
    };
    let brokenTick = null,
        moved = 0,
        residues = 0,
        allyHits = 0,
        convertedHits = 0,
        seenTick = -1;
    const observe = () => {
        if (seenTick === sim.tick) return;
        seenTick = sim.tick;
        for (const event of sim.events) {
            if (event.type === 'buildingDeath' && event.entity === type) brokenTick = sim.tick;
            else if (event.type === 'blightFreed' && sim.unitById.get(event.id)?.side === 0) {
                converted.add(event.id);
                if (residue(sim.unitById.get(event.id))) residues++;
                types[event.unitType] = (types[event.unitType] || 0) + 1;
                if (ticks.at(-1) !== sim.tick) ticks.push(sim.tick);
            } else if (event.type === 'hit' && !event.isBuilding) {
                const fromConverted = converted.has(event.sourceId),
                    toConverted = converted.has(event.targetId);
                if ((fromConverted && event.side === 0) || (toConverted && event.sourceSide === 0))
                    allyHits++;
                else if (fromConverted && event.side === 1) convertedHits++;
            }
        }
        for (const [unitId, began] of start) {
            const unit = sim.unitById.get(unitId);
            if (!unit || !SporeSac.bound(unit)) continue;
            moved = Math.max(moved, Math.hypot(unit.x - began.x, unit.y - began.y));
            began.lost = Math.max(began.lost, began.hp - unit.hp);
        }
    };
    return {
        observe,
        state() {
            observe();
            const units = [...start.keys()].map((unitId) => sim.unitById.get(unitId));
            let damaged = 0;
            for (const began of start.values()) damaged += began.lost;
            return {
                sacs: [
                    {
                        id,
                        x,
                        y,
                        hp: Math.max(0, sim.buildingById.get(id)?.hp ?? 0),
                        maxHp,
                        brokenTick,
                    },
                ],
                bound: {
                    total: start.size,
                    held: units.filter((u) => u?.alive && SporeSac.bound(u)).length,
                    converted: units.filter((u) => u?.alive && converted.has(u.id)).length,
                    dead: units.filter((u) => !u?.alive).length,
                    moved,
                    damaged,
                },
                converted: { count: converted.size, types, ticks, residues },
                allyHits,
                convertedHits,
                unbound: sim.units.filter(
                    (u) => u.alive && u.side === side && Blight.is(u) && !SporeSac.bound(u),
                ).length,
                // A hero's record is in its slot while it waits and on its body while it is out (HeroGrowth).
                heroKills: Object.fromEntries(
                    Object.keys(sim.heroGrowth[0]).map((hero) => [
                        hero,
                        (
                            sim.heroGrowth[0][hero] ??
                            sim.unitById.get(sim.heroes[0][hero]?.unitId)?.heroGrowth
                        )?.kills ?? null,
                    ]),
                ),
            };
        },
    };
}

// `upgrades=rice,pea`: the host side's campaign upgrades for those cards (CampaignUpgrades). `blight=1`: every unit
// created for the guest side is blighted (Blight, as a campaign stage's `blight: true`). Only a campaign match may
// carry either, so the match then runs as a bare campaign stage on the same map: no outposts, no mission, the same
// decks. Without both parameters a scene keeps its plain match, tick for tick.
function stagedMatch(
    scene,
    seed,
    rules,
    map,
    decks,
    { upgrades, blight, sporeSacs, fields, blackCannons, fogArrivals, boss, practice, sideGoal },
) {
    const blighted = flag(scene, 'blight', blight);
    if (
        upgrades === undefined &&
        !blighted &&
        sporeSacs === undefined &&
        fields === undefined &&
        blackCannons === undefined &&
        fogArrivals === undefined &&
        boss === undefined &&
        practice === undefined &&
        sideGoal === undefined
    )
        return new StrategySim(seed, rules, decks);
    rules.campaign = {
        id: upgrades === undefined ? 'debug-blight' : 'debug-upgrades',
        map,
        deck: decks[0],
        enemyDeck: decks[1],
        enemyOutposts: [],
        ...(blighted && { blight: true }),
        ...(sporeSacs && { sporeSacs }),
        ...fields,
        ...(blackCannons && { blackCannons }),
        ...(fogArrivals && { fogArrivals }),
        ...(boss && { boss }),
        ...(practice && { practice }),
        ...(sideGoal && { sideGoal }),
    };
    return new StrategySim(seed, rules, decks, [
        upgrades === undefined ? [] : String(upgrades).split(','),
        [],
    ]);
}

// What the blight did (every scene's `blight`): living blighted units per side and the units freed so far.
function createBlightProbe() {
    let freed = 0;
    return {
        observe(sim) {
            for (const event of sim.events) if (event.type === 'blightFreed') freed++;
        },
        state: (sim) => ({
            blighted: [0, 1].map(
                (side) =>
                    sim.units.filter((unit) => unit.alive && unit.side === side && Blight.is(unit))
                        .length,
            ),
            freed,
        }),
    };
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
function createUpgradeProbe(sim) {
    const counts = {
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
    const round = (value) => Math.round(value * 10) / 10,
        clingEnds = new Map(),
        rollSpeed = new Map(),
        speedOf = (u) => Math.hypot(u.impactMotion?.vxFP || 0, u.impactMotion?.vyFP || 0) / FP;
    const step = sim.step.bind(sim);
    sim.step = (...rest) => {
        const winner = step(...rest);
        for (const u of sim.units) {
            if (u.side !== 0 || !u.rolling) continue;
            const speed = speedOf(u);
            if (u.alive && u.rolling.wallTick === sim.tick && counts.wallBounces.length < 8)
                counts.wallBounces.push([sim.tick, round(rollSpeed.get(u.id) ?? 0), round(speed)]);
            rollSpeed.set(u.id, speed);
        }
        for (const u of sim.units) {
            const cling = u.side === 0 && u.alive && u.stickyCling;
            if (!cling || cling.buildingId == null || sim.tick >= cling.endTick) continue;
            counts.clingTicks++;
            if (clingEnds.get(u.id) === cling.endTick) continue;
            clingEnds.set(u.id, cling.endTick);
            counts.clings++;
            // The cling began in the step just run: the ticks left until endTick are its whole length.
            if (counts.clingLengths.length < 8) counts.clingLengths.push(cling.endTick - sim.tick);
        }
        counts.fielded = Math.max(
            counts.fielded,
            sim.units.reduce((sum, u) => sum + (u.alive && u.side === 0 ? 1 : 0), 0),
        );
        for (const e of sim.events) {
            if (e.type === 'unitLobExplosion' && e.contact) counts.contactBursts++;
            else if (e.type === 'unitSelfDestruct' && e.big) counts.bigPops++;
            else if (e.type === 'forwardCannonRooted' && e.side === 0) {
                if (counts.cannonTicks.length < 8) counts.cannonTicks.push(sim.tick);
            } else if (e.type === 'unitThornLaunch' && e.follow) counts.followShots++;
            else if (e.type === 'unitThornHit' && e.heavy) {
                counts.heavyHits++;
                // The thorn's own hit: the last `hit` event on that target before this one.
                for (let k = sim.events.indexOf(e) - 1; k >= 0; k--) {
                    const hit = sim.events[k];
                    if (hit.type !== 'hit' || hit.targetId !== e.targetId) continue;
                    counts.heavyDamage += hit.amount;
                    break;
                }
            } else if (e.type === 'launchFire' && e.side === 0) {
                counts.shellsFired++;
            } else if (e.type === 'upgradeChainCharge') {
                counts.chains++;
                counts.chained += e.count;
            } else if (e.type === 'upgradeShellShards') {
                counts.shardBursts++;
                counts.shardHits += e.hits;
            } else if (e.type === 'upgradeWallRebound') counts.wallRebounds++;
            else if (e.type === 'upgradeFanShot') {
                counts.fanShots++;
                if (e.targetId || e.projectileId) counts.fanHits++;
            } else if (e.type === 'launchImpact' && e.side === 0 && e.radius) {
                counts.shocks++;
                counts.shockHits += e.hits;
                counts.shockRadius = e.radius;
                if (e.heavy) counts.heavyShocks++;
            } else if (e.type === 'upgradeHitBlock') counts.blocked++;
            else if (e.type === 'upgradeEchoShock') {
                counts.echoShocks++;
                counts.echoHits += e.hits;
            } else if (e.type === 'leapLand') {
                counts.leapLandings++;
                counts.leapRadius = e.radius;
                counts.leapStruck += e.struck;
            } else if (e.type === 'upgradeFirstStrike') counts.firstStrikes++;
        }
        return winner;
    };
    return {
        state: () => ({
            on: sim.campaignUpgrades[0],
            charged: sim.units.filter((u) => u.alive && u.campaignUpgrade?.charges > 0).length,
            chaining: sim.units.filter((u) => u.alive && u.campaignUpgrade?.chaining).length,
            breathLength: sim.units.reduce((longest, u) => {
                const spec = u.alive && u.side === 0 && UnitDefinition.get(u.type).breathAttack;
                return spec ? Math.max(longest ?? 0, UnitBreathAttack.length(u, spec)) : longest;
            }, null),
            flightSpeed: sim.units.reduce((fastest, u) => {
                const spec = u.alive && u.side === 0 && UnitDefinition.get(u.type).flight;
                return spec ? Math.max(fastest ?? 0, UnitFlight.speed(sim, u, spec)) : fastest;
            }, null),
            chainLinks: sim.units.reduce(
                (most, u) =>
                    u.alive && u.side === 0 && u.chain
                        ? Math.max(most ?? 0, UnitChainAttack.links(u.chain))
                        : most,
                null,
            ),
            buildingDamage: Object.values(sim.unitResultStats[0]).reduce(
                (sum, entry) => sum + entry.buildingDamage,
                0,
            ),
            ...counts,
        }),
    };
}

// Every neutral site gets a completed outpost of the side whose main base is nearer.
function completeOutposts(sim) {
    const { host, guest } = SimScene.baseAxis(sim);
    for (const point of sim.capturePoints) {
        if (point.fixed) continue;
        const side =
            Math.hypot(point.x - host.x, point.y - host.y) <=
            Math.hypot(point.x - guest.x, point.y - guest.y)
                ? 0
                : 1;
        SimScene.buildOutpost(sim, point, side);
    }
}

// The match AI plays the given sides through the session surface BotController reads (as in the Worker host);
// what it decides on a tick's state runs on the next tick. `fired[role]` counts each side's launched cards.
// `plays(role, snapshot)`: whether that side's AI decides on this tick (every tick without it). `heroes` true makes
// both play their deck's hero (BotHero).
function attachBots(sim, roles = ['host', 'guest'], profiles = {}, plays = () => true, heroes) {
    let sequence = 0;
    const fired = { host: {}, guest: {} };
    const opening = { host: [], guest: [] };
    const bots = roles.map((role) => {
        const session = {
            role,
            sim,
            disposed: false,
            simEnded: false,
            netcodeSession: null,
            lastCommandTicket: null,
            getPendingCommandTickets: () => [],
            command(action) {
                sequence++;
                if (action.type === 'LAUNCH') {
                    fired[role][action.unitType] = (fired[role][action.unitType] || 0) + 1;
                    if (opening[role].length < 4)
                        opening[role].push({
                            type: action.unitType,
                            x: action.x,
                            y: action.y,
                            tick: sim.tick,
                        });
                }
                sim.queueCommand({
                    tick: sim.tick + 1,
                    seq: sequence,
                    netcodeSequence: sequence,
                    actor: role,
                    action,
                });
                this.lastCommandTicket = {
                    actor: role,
                    key: StableSerializationUtil.stableStringify(action),
                    sequence,
                };
                return true;
            },
        };
        return new BotController(session, { role, profileId: profiles[role], heroes });
    });
    const decide = () => {
        const snapshot = sim.snapshot();
        for (const bot of bots) if (plays(bot.role, snapshot)) bot.handleSnapshot(snapshot);
    };
    decide.fired = fired;
    decide.opening = opening;
    decide.roles = Object.fromEntries(roles.map((role, i) => [role, bots[i]]));
    return decide;
}

const AI_MATCH_FIXTURES = Object.freeze({
    outpost: {
        map: 'small-field',
        cannon: [1500, 1400],
        target: 'center-oil',
        guard: [1500, 1650, 8],
    },
    'empty-outpost': { map: 'small-field', cannon: [1500, 1400], target: 'center-oil' },
    bridge: { map: 'small-field', cannon: [1500, 1200], target: 'center-oil' },
    relay: { map: 'small-field', cannon: [1500, 1770], relayRear: [1500, 1450] },
    field: { map: 'small-field', cannon: [1500, 1425], guard: [1500, 1820, 10] },
    ridge: { map: 'kings-hill', cannon: [1900, 1310], guard: [1900, 1740, 8] },
    choke: { map: 'causeway-flats', cannon: [1460, 1298], guard: [1247, 1542, 18] },
});

// Keep the map and all gameplay rules. Only the initial positions, capture points and guest's oil differ.
function prepareAiMatchFixture(sim, name, fixture) {
    const [x, y] = fixture.cannon;
    const cannon = SimScene.buildOutpost(sim, { id: 'fixture-cannon', x, y }, 1);
    if (fixture.relayRear) {
        const [rearX, rearY] = fixture.relayRear;
        SimScene.buildOutpost(sim, { id: 'fixture-rear', x: rearX, y: rearY }, 1);
    }
    const target = sim.capturePoints.find((point) => point.id === fixture.target);
    if (target && name !== 'empty-outpost') SimScene.buildOutpost(sim, target, 0);
    for (const point of sim.capturePoints)
        if (!point.fixed && point !== target) point.enabled = false;
    sim.premiumWallet[1] = LaunchRules.premiumWalletCap;
    if (fixture.guard) {
        const [guardX, guardY, count] = fixture.guard;
        const { dir } = SimScene.baseAxis(sim);
        const first = sim.units.length;
        SimScene.placeBlock(sim, 0, ['rice', 'pea'], count, { x: guardX, y: guardY }, dir);
        for (let i = first; i < sim.units.length; i++) {
            const guard = sim.units[i];
            guard.holdPost = { x: guard.x, y: guard.y };
        }
    }
    const focus = target ?? (fixture.guard ? { x: fixture.guard[0], y: fixture.guard[1] } : cannon);
    return { name, focus, cannon: cannon.id, target: target?.id ?? null };
}

// Read applied launch commands and the real shell and deployment events. One shell can release its
// passengers over several ticks; follow those events by projectile id rather than counting a salvo as landings.
function createAiMatchEvidence(sim) {
    const MAX_RECORDS = 96;
    const accepted = [],
        fires = [],
        rooted = [],
        shells = new Map(),
        landed = new Map(),
        departed = new Map(),
        flights = [],
        destroyed = [],
        impacts = { leap: 0, explosion: 0 };
    let lastTick = -1;
    function observe() {
        if (sim.tick <= lastTick) return;
        for (const receipt of sim.commandReceipts) {
            if (
                receipt.tick <= lastTick ||
                receipt.actor !== 'guest' ||
                receipt.type !== 'LAUNCH' ||
                !receipt.applied ||
                accepted.length >= MAX_RECORDS
            )
                continue;
            const { cannonId, unitType, x, y } = JSON.parse(receipt.key);
            accepted.push({ tick: receipt.tick, cannonId, unitType, x, y });
        }
        for (const unit of sim.units)
            if (
                unit.alive &&
                unit.side === 1 &&
                UnitFlight.airborne(unit) &&
                !departed.has(unit.id)
            )
                departed.set(unit.id, { x: unit.x, y: unit.y });
        for (const event of sim.events) {
            if (
                event.type === 'buildingDeath' &&
                event.side === 0 &&
                destroyed.length < MAX_RECORDS
            )
                destroyed.push({ tick: sim.tick, x: event.x, y: event.y });
            if (event.side !== 1) continue;
            if (event.type === 'leapLand') impacts.leap++;
            if (event.type === 'unitSelfDestruct') impacts.explosion++;
            if (event.type === 'flightLand' && flights.length < MAX_RECORDS) {
                const from = departed.get(event.sourceId);
                if (from)
                    flights.push({
                        tick: sim.tick,
                        from,
                        x: event.x,
                        y: event.y,
                        crossedTerrain: !sim.world.terrain.field.polygonSegmentClear(
                            from.x,
                            from.y,
                            event.x,
                            event.y,
                            0,
                        ),
                    });
            }
            const { projectileId } = event;
            if (event.type === 'launchFire' && fires.length < MAX_RECORDS) {
                const payload = sim.projectiles.find(
                    (projectile) => projectile.id === projectileId,
                )?.payload;
                const record = {
                    tick: sim.tick,
                    projectileId,
                    cannonId: event.cannonId,
                    unitType: payload?.type ?? null,
                    ride: payload?.ride ?? null,
                    x: round(event.aimX),
                    y: round(event.aimY),
                };
                fires.push(record);
                shells.set(projectileId, record);
            } else if (event.type === 'launchLand') {
                const fire = shells.get(projectileId);
                if (fire && fire.unitType === null) fire.unitType = event.unit;
                let landing = landed.get(projectileId);
                if (!landing && landed.size < MAX_RECORDS) {
                    landing = {
                        projectileId,
                        unitType: event.unit,
                        firstTick: sim.tick,
                        lastTick: sim.tick,
                        count: 0,
                        x: round(event.x),
                        y: round(event.y),
                    };
                    landed.set(projectileId, landing);
                }
                if (landing) {
                    landing.count += event.count;
                    landing.lastTick = sim.tick;
                }
            } else if (event.type === 'forwardCannonRooted' && rooted.length < MAX_RECORDS) {
                rooted.push({
                    tick: sim.tick,
                    buildingId: event.buildingId,
                    x: round(event.x),
                    y: round(event.y),
                });
            }
        }
        lastTick = sim.tick;
    }
    return {
        observe,
        state() {
            observe();
            return {
                accepted,
                fires,
                landed: [...landed.values()],
                rooted,
                flights,
                destroyed,
                impacts,
            };
        },
    };
}

// Card ammo (CardAmmo), read by `state().ammo` of `ai-match`·`campaign`: per side, per ammo card, `uses` (rounds
// spent), `empties` (uses that left 0), `waits` (ticks from a use that left 0 to the card's next use, first 12),
// `rejected` (launches refused as card-out-of-ammo). An independent model replays the observed spends with the
// card's max and recharge ticks: `overdrawn` counts spends the model had no round for and `mismatches` the ticks
// whose sim rounds differ from the model (both must be 0).
function createAmmoProbe(sim) {
    const cards = sim.decks.map((deck) =>
        deck.map((type) => {
            const spec = LaunchRules.ammo(type);
            return (
                spec && {
                    type,
                    max: spec.max,
                    ticks: Math.floor((spec.rechargeMs * sim.tps) / 1000),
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
    const rejected = [0, 0];
    let seen = sim.tick,
        overdrawn = 0,
        mismatches = 0;
    return {
        // Before a step: sim.events are the last tick's (its commands, then its recharge).
        observe() {
            if (sim.tick === seen) return;
            seen = sim.tick;
            for (const event of sim.events) {
                if (event.type === 'launchRejected' && event.reason === 'card-out-of-ammo')
                    rejected[event.side]++;
                if (event.type !== 'cardAmmoSpent') continue;
                const card = cards[event.side][sim.decks[event.side].indexOf(event.unitType)];
                if (card.rounds <= 0) overdrawn++;
                if (card.emptyTick !== null && card.waits.length < 12)
                    card.waits.push(sim.tick - card.emptyTick);
                card.emptyTick = null;
                card.rounds--;
                card.uses++;
                if (!card.ready) card.ready = sim.tick + card.ticks;
                if (card.rounds === 0) {
                    card.empties++;
                    card.emptyTick = sim.tick;
                }
            }
            for (const [side, list] of cards.entries())
                for (const [index, card] of list.entries()) {
                    if (!card) continue;
                    if (card.ready && sim.tick >= card.ready) {
                        card.rounds++;
                        card.ready = card.rounds < card.max ? card.ready + card.ticks : 0;
                    }
                    if (sim.cardAmmo[side].rounds[index] !== card.rounds) mismatches++;
                }
        },
        state: () => ({
            sides: cards.map((list) =>
                Object.fromEntries(
                    list
                        .filter(Boolean)
                        .map(({ type, max, ticks, uses, empties, waits }) => [
                            type,
                            { max, rechargeTicks: ticks, uses, empties, waits },
                        ]),
                ),
            ),
            rejected: rejected.slice(),
            overdrawn,
            mismatches,
        }),
    };
}

// Reads what the game already measures after every tick: StrategySim.step's tick time, its once-a-second stage
// sample and the contact solver's counts.
function createTickLog() {
    const ticks = [],
        tickMs = [],
        samples = [],
        contacts = { skippedPairs: 0, maxSkippedPairs: 0, maxPairContacts: 0, maxCasts: 0 },
        // A dead unit stays in the sim (and on screen) while it still has impact motion: ticks in the air, sliding
        // on the ground, and lying still until its recovery tick, per unit id.
        corpses = new Map();
    let last = null,
        deaths = 0;
    const summary = (values) => {
        if (!values.length) return null;
        const sorted = [...values].sort((a, b) => a - b);
        return {
            mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
            p95: round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]),
            max: round(sorted[sorted.length - 1]),
        };
    };
    return {
        record(sim) {
            const perf = sim.perfStats;
            ticks.push(sim.tick);
            tickMs.push(perf.lastStepMs);
            if (perf.sampleTick === sim.tick)
                samples.push(
                    Object.fromEntries([
                        ['tick', sim.tick],
                        ...Object.entries(STAGES).map(([name, key]) => [name, perf[key]]),
                    ]),
                );
            const stats = sim.navigation.motion.contacts.stats;
            contacts.skippedPairs += stats.skippedPairs;
            contacts.maxSkippedPairs = Math.max(contacts.maxSkippedPairs, stats.skippedPairs);
            contacts.maxPairContacts = Math.max(contacts.maxPairContacts, stats.pairContacts);
            contacts.maxCasts = Math.max(contacts.maxCasts, stats.casts);
            last = { ...stats };
            for (const event of sim.events) if (event.type === 'death') deaths++;
            for (const unit of sim.units) {
                const motion = unit.impactMotion;
                if (unit.alive || !motion) continue;
                let corpse = corpses.get(unit.id);
                if (!corpse) corpses.set(unit.id, (corpse = { air: 0, slide: 0, rest: 0 }));
                if (motion.heightFP > 0 || motion.vzFP > 0) corpse.air++;
                else if (motion.vxFP || motion.vyFP) corpse.slide++;
                else corpse.rest++;
            }
        },
        state(times) {
            const slowest = tickMs.indexOf(Math.max(...tickMs));
            const stage = (pick) =>
                Object.fromEntries(
                    Object.keys(STAGES).map((name) => [
                        name,
                        pick(samples.map((sample) => sample[name])),
                    ]),
                );
            return {
                tickMs: tickMs.length
                    ? { ticks: tickMs.length, ...summary(tickMs), maxTick: ticks[slowest] }
                    : null,
                stageMs: samples.length
                    ? {
                          samples: samples.length,
                          mean: stage((values) => summary(values).mean),
                          max: stage((values) => summary(values).max),
                          slowestTick: samples.reduce((a, b) => (b.total > a.total ? b : a)).tick,
                      }
                    : null,
                contacts: { ...contacts, last },
                corpses: {
                    deaths,
                    moving: corpses.size,
                    ...Object.fromEntries(
                        ['air', 'slide', 'rest', 'total'].map((phase) => {
                            const values = [...corpses.values()].map((corpse) =>
                                phase === 'total'
                                    ? corpse.air + corpse.slide + corpse.rest
                                    : corpse[phase],
                            );
                            return [phase, values.length ? summary(values) : null];
                        }),
                    ),
                },
                ...(times ? { tickTimes: tickMs.map(round) } : {}),
            };
        },
    };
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
function heroProbe(sim, type) {
    const levelUps = [];
    const effects = {
        count: 0,
        first: null,
        heal: 0,
        charged: 0,
        nextBasic: {},
        bounce: { thrown: 0, hits: 0, damage: 0, kills: 0 },
    };
    const bounceIds = new Set();
    const passive = {
        firstTick: null,
        bursts: 0,
        seeds: { thrown: 0, hits: 0, damage: 0, misses: 0, missedFallen: 0 },
        echo: { hits: 0, damage: 0 },
        puddle: { pulses: 0, hits: 0, damage: 0 },
    };
    const aura = {
        targets: 0,
        maxTargets: 0,
        firstTick: null,
        hits: { buffed: {}, other: {} },
        movePct: {},
        attackPct: {},
        step: { buffed: [0, 0], other: [0, 0] },
        heal: { count: 0, allies: 0, amount: 0 },
    };
    const stepFrom = new Map();
    const seedTargets = new Map();
    // The damage of the hit event just before `events[i]` on `targetId`.
    const hitBefore = (i, targetId) => {
        for (let k = i - 1; k >= 0; k--) {
            const before = sim.events[k];
            if (before.type === 'hit' && before.targetId === targetId) return before.amount;
        }
        return 0;
    };
    // The level-5 strike (HeroUltimate): each use and what it hit; the level-6 awakening's visible changes.
    const ultimate = { uses: [] };
    const ultimateShots = new Set();
    const awaken = {
        sweeps: [],
        passiveThrows: {},
        passiveTicks: [],
        throws: {},
        bodyRadius: null,
        baseRadius: sim.unitRadius(type),
    };
    let basicHits = 0,
        lastBasicHits = 0;
    // The bowling hero (HeroBowling): deliveries begun [tick, phase, chain, ball], balls thrown [tick, ball, hook,
    // speed], dashes [tick, dash count, chain], pickups [tick, chain], its balls' hits and damage (passed-on strikes
    // too), and the most gauge it held.
    const bowl = {
        starts: [],
        throws: [],
        dashes: [],
        pickups: [],
        hits: 0,
        damage: 0,
        maxGauge: 0,
    };
    // The hits of `event`, the hero's area strike: the hero's `hits` hit events right before it.
    const areaDamage = (i, hits, heroId) => {
        let damage = 0;
        for (let k = i - 1, left = hits; k >= 0 && left > 0; k--) {
            const before = sim.events[k];
            if (before.type !== 'hit' || before.sourceId !== heroId) continue;
            damage += before.amount;
            left--;
        }
        return damage;
    };
    let chargedTick = null;
    let landings = 0,
        strike = null,
        shellHits = null;
    const hits = {};
    return {
        observe() {
            for (const event of sim.events) {
                if (event.type === 'launchImpact' && event.unit === type && event.side === 0)
                    shellHits ??= event.hits;
                if (event.type === 'heroLandingStrike' && event.unit === type && event.side === 0)
                    strike ??= {
                        tick: sim.tick,
                        x: event.x,
                        y: event.y,
                        unit: sim.unitById.get(event.sourceId),
                        hits: event.hits,
                        perBlast: event.blasts.map((blast) => blast.hits),
                        damage: event.damage,
                    };
                if (event.type === 'launchLand' && event.unit === type && event.side === 0)
                    landings++;
                // The hero's hits on enemy soldiers, by amount (its level's attack, HeroGrowth.atk).
                if (
                    event.type === 'hit' &&
                    event.sourceSide === 0 &&
                    event.sourceType === type &&
                    !event.isBuilding
                )
                    hits[event.amount] = (hits[event.amount] ?? 0) + 1;
                if (event.type === 'heroLevelUp' && event.heroType === type)
                    levelUps.push({
                        tick: sim.tick,
                        level: event.level,
                        kills: event.kills,
                        hp: event.hp,
                        maxHp: event.maxHp,
                        hpGain: event.hpGain,
                    });
                if (event.type === 'heroKillEffect' && event.unit === type && event.side === 0) {
                    effects.count++;
                    effects.first ??= { tick: sim.tick, level: event.level, kills: event.kills };
                    effects.heal += event.heal ?? 0;
                    if (event.charged) {
                        effects.charged++;
                        chargedTick ??= sim.tick;
                    }
                    if (event.bounceTargetId) effects.bounce.thrown++;
                }
            }
            const hero = strike?.unit ?? sim.unitById.get(sim.heroes[0][type]?.unitId);
            for (const shot of hero?.fruitAttack?.projectiles ?? []) {
                if (shot.mode === 'bounce') bounceIds.add(shot.id);
                // The first basic thrown after a filled counter.
                if (
                    chargedTick !== null &&
                    shot.startTick === sim.tick &&
                    sim.tick > chargedTick &&
                    shot.mode !== 'bounce'
                ) {
                    effects.nextBasic[shot.mode] = (effects.nextBasic[shot.mode] ?? 0) + 1;
                    chargedTick = null;
                }
            }
            const heroId = hero?.id;
            for (const shot of sim.unitThornProjectiles)
                if (shot.sourceId === heroId) seedTargets.set(shot.id, shot.targetId);
            sim.events.forEach((event, i) => {
                if (heroId === undefined || event.side !== 0) return;
                if (event.type === 'heroSeedBurst' && event.sourceId === heroId) {
                    passive.firstTick ??= sim.tick;
                    passive.bursts++;
                    passive.seeds.thrown += event.seeds;
                }
                if (event.type === 'unitThornMiss' && event.sourceId === heroId) {
                    passive.seeds.misses++;
                    if (!sim.unitById.get(seedTargets.get(event.projectileId))?.alive)
                        passive.seeds.missedFallen++;
                }
                if (event.type === 'unitThornHit' && event.sourceId === heroId) {
                    passive.seeds.hits++;
                    passive.seeds.damage += hitBefore(i, event.targetId);
                }
                if (event.type === 'fruitProjectileHit' && event.echo) {
                    passive.firstTick ??= sim.tick;
                    passive.echo.hits++;
                    passive.echo.damage += hitBefore(i, event.targetId);
                }
                if (event.type === 'heroPuddlePulse' && event.sourceId === heroId) {
                    passive.firstTick ??= sim.tick;
                    passive.puddle.pulses++;
                    passive.puddle.hits += event.hits;
                    // The pulse's hits are the hero's hit events right before it.
                    for (let k = i - 1, left = event.hits; k >= 0 && left > 0; k--) {
                        const before = sim.events[k];
                        if (before.type !== 'hit' || before.sourceId !== heroId) continue;
                        passive.puddle.damage += before.amount;
                        left--;
                    }
                }
                if (event.sourceId === heroId) {
                    if (event.type === 'heroBowlStart')
                        bowl.starts.push([sim.tick, event.phase, event.chain, event.kind]);
                    if (event.type === 'bowlingThrow')
                        bowl.throws.push([
                            sim.tick,
                            event.kind,
                            Math.round(event.spin * 100) / 100,
                            Math.round(Math.hypot(event.vx, event.vy)),
                        ]);
                    if (event.type === 'heroBowlDash')
                        bowl.dashes.push([sim.tick, event.bursts, event.chain]);
                    if (event.type === 'bowlingPickup') bowl.pickups.push([sim.tick, event.chain]);
                    if (event.type === 'bowlingHit' || event.type === 'bowlingChain') {
                        bowl.hits++;
                        bowl.damage += event.damage;
                    }
                }
                if (event.type === 'heroAuraHeal' && event.sourceId === heroId) {
                    aura.heal.count++;
                    aura.heal.allies += event.healed.length;
                    aura.heal.amount += event.healed.reduce((sum, h) => sum + h.heal, 0);
                }
            });
            // The aura's targets during the step just run (refreshed at its start), then the hits allies (side 0
            // soldiers) took in it, split by whether the aura held them.
            const ids = hero?.alive ? (hero.heroAura?.allyIds ?? []) : [];
            const auraIds = new Set(ids);
            for (const event of sim.events) {
                if (event.type !== 'hit' || event.side !== 0 || event.isBuilding) continue;
                if (event.targetId === heroId) continue;
                const bucket = aura.hits[auraIds.has(event.targetId) ? 'buffed' : 'other'];
                bucket[event.amount] = (bucket[event.amount] ?? 0) + 1;
            }
            aura.targets = ids.length;
            bowl.maxGauge = Math.max(bowl.maxGauge, hero?.heroBowl?.gauge ?? 0);
            aura.maxTargets = Math.max(aura.maxTargets, ids.length);
            if (ids.length) aura.firstTick ??= sim.tick;
            for (const u of sim.units) {
                if (!u.alive || u.side !== 0 || u === hero) continue;
                const buffed = auraIds.has(u.id) ? 'buffed' : 'other';
                const attack = sim.auraAttackSpeedPct(u);
                aura.attackPct[attack] = (aura.attackPct[attack] ?? 0) + 1;
                const pct = sim.timedModifierPct(u, 'movePct');
                aura.movePct[pct] = (aura.movePct[pct] ?? 0) + 1;
                const from = stepFrom.get(u.id);
                const moved = from ? Math.hypot(u.x - from.x, u.y - from.y) : 0;
                if (moved > 0.5) {
                    aura.step[buffed][0] += moved;
                    aura.step[buffed][1]++;
                }
                stepFrom.set(u.id, { x: u.x, y: u.y });
            }
            sim.events.forEach((event, i) => {
                if (event.type !== 'fruitProjectileHit' || !bounceIds.has(event.projectileId))
                    return;
                effects.bounce.hits++;
                for (let k = i - 1; k >= 0; k--) {
                    const before = sim.events[k];
                    if (before.type === 'death' && before.id === event.targetId)
                        effects.bounce.kills++;
                    if (before.type === 'hit' && before.targetId === event.targetId) {
                        effects.bounce.damage += before.amount;
                        break;
                    }
                }
            });
            if (hero) {
                for (const shot of hero.fruitAttack?.projectiles ?? [])
                    if (shot.mode === 'ultimate') ultimateShots.add(shot.id);
                const use = () => ultimate.uses[ultimate.uses.length - 1];
                sim.events.forEach((event, i) => {
                    if (event.sourceId !== heroId) return;
                    if (event.type === 'heroUltimate')
                        ultimate.uses.push({
                            tick: sim.tick,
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
                        current.damage += areaDamage(i, event.hits, heroId);
                    } else if (event.type === 'heroRollHit' && event.mode === 'siege') {
                        current.hits++;
                        current.damage += event.dealt;
                    } else if (event.type === 'heroRollBuildingHit' && event.mode === 'siege') {
                        current.buildingHits++;
                        current.buildingDamage += event.dealt;
                        current.building = event.building;
                    } else if (
                        event.type === 'fruitProjectileHit' &&
                        ultimateShots.has(event.projectileId)
                    ) {
                        current.hits++;
                        current.damage += hitBefore(i, event.targetId);
                    } else if (event.type === 'fruitBerryLand' && event.mode === 'ultimate') {
                        current.hits += event.hits;
                        current.damage += areaDamage(i, event.hits, heroId);
                    }
                });
                // Awakening: the body, the basics before each sweep, the boomerangs per nth throw, the lobbed share.
                awaken.bodyRadius = Math.round(sim.unitRadius(hero) * 100) / 100;
                if (hero.spinAttackBasicHits !== undefined) {
                    if (hero.spinAttackBasicHits > lastBasicHits)
                        basicHits += hero.spinAttackBasicHits - lastBasicHits;
                    if (hero.spinAttack?.startTick === sim.tick) {
                        awaken.sweeps.push(basicHits);
                        basicHits = 0;
                    }
                    lastBasicHits = hero.spinAttackBasicHits;
                }
                let passive = 0,
                    basic = 0,
                    lobbed = 0;
                for (const shot of hero.fruitAttack?.projectiles ?? []) {
                    if (shot.startTick !== sim.tick) continue;
                    if (shot.kind === 'boomerang' && shot.mode === 'passive') passive++;
                    if (shot.kind === 'berry' && shot.mode === 'basic') basic++;
                    if (shot.kind === 'berry' && shot.mode === 'passive') lobbed++;
                }
                // By the hero's level: boomerangs per nth throw, and [throws, throws with lobbed berries].
                const level = hero.heroGrowth?.level;
                if (passive) {
                    const counts = (awaken.passiveThrows[level] ??= {});
                    counts[passive] = (counts[passive] ?? 0) + 1;
                    if (awaken.passiveTicks.length < 12) awaken.passiveTicks.push(sim.tick);
                }
                if (basic) {
                    const counts = (awaken.throws[level] ??= [0, 0]);
                    counts[0]++;
                    if (lobbed) counts[1]++;
                }
            }
            if (!hero || !strike || strike.settled) return;
            if (strike.from === undefined) {
                strike.from = { x: hero.x, y: hero.y };
                strike.spawn = Math.hypot(hero.x - strike.x, hero.y - strike.y);
                return;
            }
            // The retreat has settled once the hero neither rolls nor moves from an impulse.
            if (hero.alive && (hero.heroRoll || hero.impactMotion)) return;
            const base = sim.buildings.find(
                (b) => b.side === 0 && BuildingDefinition.isMainBase(b.type),
            );
            const dx = hero.x - strike.from.x,
                dy = hero.y - strike.from.y;
            strike.settled = {
                tick: sim.tick,
                distance: Math.hypot(dx, dy),
                home:
                    (dx * (base.x - strike.from.x) + dy * (base.y - strike.from.y)) /
                    Math.hypot(base.x - strike.from.x, base.y - strike.from.y),
            };
        },
        state() {
            const slot = sim.heroes[0][type];
            const round = (v) => Math.round(v * 10) / 10;
            return {
                mode: slot?.mode ?? 'docked',
                landings,
                strike: strike && {
                    tick: strike.tick,
                    hits: strike.hits,
                    perBlast: strike.perBlast,
                    damage: strike.damage,
                    shellHits,
                    spawn: round(strike.spawn),
                    retreat: strike.settled && {
                        tick: strike.settled.tick,
                        distance: round(strike.settled.distance),
                        home: round(strike.settled.home),
                    },
                },
                growth: sim.unitById.get(slot?.unitId)?.heroGrowth ?? sim.heroGrowth[0][type],
                levelUps,
                hp: sim.unitById.get(slot?.unitId)?.hp ?? null,
                // The body's full health and attack at its level (HeroGrowth), and its hits by amount.
                maxHp: sim.unitById.get(slot?.unitId)?.maxHp ?? null,
                atk: (() => {
                    const hero = sim.unitById.get(slot?.unitId);
                    return hero?.heroGrowth ? HeroGrowth.atk(hero) : null;
                })(),
                hits,
                killEffects: effects,
                ultimate: {
                    ...ultimate,
                    // Ticks from one use to the next (the internal recharge).
                    gaps: ultimate.uses.slice(1).map((u, i) => u.tick - ultimate.uses[i].tick),
                },
                awaken: {
                    ...awaken,
                    spinRhythm: (() => {
                        const hero = sim.unitById.get(slot?.unitId);
                        return hero ? (HeroGrowth.spec(hero, 'spinAttack')?.rhythm ?? null) : null;
                    })(),
                },
                passive,
                ...(UnitDefinition.get(type).bowlingAttack && { bowl }),
                aura: {
                    ...aura,
                    step: {
                        buffed: aura.step.buffed[1]
                            ? round(aura.step.buffed[0] / aura.step.buffed[1])
                            : null,
                        other: aura.step.other[1]
                            ? round(aura.step.other[0] / aura.step.other[1])
                            : null,
                    },
                },
            };
        },
    };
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
function createKnockbackProbe(sim, trace = false) {
    let outside = 0;
    const entries = new Map(),
        previous = new Map(),
        sourceSpeed = new Map();
    const blasts = new Set(),
        eggs = new Set(),
        landings = new Set(),
        splashes = new Set();
    const label = (sourceId) => {
        if (blasts.has(sourceId)) return 'blast';
        if (eggs.has(sourceId)) return 'egg';
        if (landings.has(sourceId)) return 'heroLand';
        if (splashes.has(sourceId)) return 'splash';
        const source = sim.units.find((o) => o.id === sourceId);
        if (source) {
            const d = UnitDefinition.get(source.type);
            if (source.heroRoll) return 'heroRoll';
            if (d?.rolling) return 'roll';
            if (d?.spinAttack) return 'spin';
            if (d?.leapAttack) return 'leap';
            return 'contact';
        }
        if (sim.projectiles.some((p) => p.id === sourceId) || /^p\d+$/.test(String(sourceId)))
            return 'shell';
        if (String(sourceId).includes('|')) return 'lob';
        return 'other';
    };
    return {
        observe() {
            blasts.clear();
            eggs.clear();
            landings.clear();
            splashes.clear();
            for (const event of sim.events)
                if (event.type === 'unitSelfDestruct') blasts.add(event.sourceId);
                else if (event.type === 'unitLobExplosion') eggs.add(event.projectileId);
                else if (event.type === 'heroRollLand' || event.type === 'heroLandingStrike')
                    landings.add(event.sourceId);
                else if (event.type === 'basicSplashImpact') splashes.add(event.sourceId);
            for (const unit of sim.units) {
                const m = unit.impactMotion,
                    before = previous.get(unit.id);
                if (!m) {
                    previous.delete(unit.id);
                    continue;
                }
                let entry = entries.get(unit.id);
                if (!entry && m.kind === 'knockback' && before?.startTick !== m.startTick) {
                    const source = sim.units.find((o) => o.id === m.sourceId);
                    const kind = label(m.sourceId);
                    entry = {
                        source: kind,
                        sourceType: source?.type ?? null,
                        sourceSpeed:
                            kind === 'roll' ? round(sourceSpeed.get(m.sourceId) ?? 0) : null,
                        target: unit.type,
                        mass: sim.mass(unit),
                        tick: m.startTick,
                        x0: before?.x ?? unit.x,
                        y0: before?.y ?? unit.y,
                        speed: round(
                            Math.hypot(m.vxFP - (before?.vx ?? 0), m.vyFP - (before?.vy ?? 0)) / FP,
                        ),
                        lift: round((m.vzFP - (before?.vz ?? 0)) / FP),
                        peak: 0,
                        top: 0,
                        airTicks: null,
                        airDist: null,
                        dist: 0,
                        ticks: 0,
                        done: false,
                        ...(trace ? { path: [] } : {}),
                    };
                    entries.set(unit.id, entry);
                }
                if (entry && !entry.done) {
                    const d = Math.hypot(unit.x - entry.x0, unit.y - entry.y0);
                    entry.peak = Math.max(entry.peak, m.heightFP / FP);
                    entry.top = Math.max(entry.top, Math.hypot(m.vxFP, m.vyFP) / FP);
                    entry.dist = round(d);
                    entry.ticks = sim.tick - entry.tick;
                    if (
                        entry.airTicks === null &&
                        sim.tick > entry.tick &&
                        m.heightFP === 0 &&
                        m.vzFP <= 0
                    ) {
                        entry.airTicks = entry.ticks;
                        entry.airDist = round(d);
                    }
                    if (trace) entry.path.push([round(d), round(m.heightFP / FP)]);
                    if (
                        sim.tick > entry.tick + 2 &&
                        m.heightFP === 0 &&
                        Math.hypot(m.vxFP, m.vyFP) < FP
                    )
                        entry.done = true;
                }
                previous.set(unit.id, {
                    startTick: m.startTick,
                    x: unit.x,
                    y: unit.y,
                    vx: m.vxFP,
                    vy: m.vyFP,
                    vz: m.vzFP,
                });
            }
            let out = 0;
            for (const unit of sim.units)
                if (
                    unit.x < 0 ||
                    unit.y < 0 ||
                    unit.x > sim.world.width ||
                    unit.y > sim.world.height
                )
                    out++;
            outside = Math.max(outside, out);
            for (const unit of sim.units)
                if (UnitDefinition.get(unit.type)?.rolling && unit.impactMotion)
                    sourceSpeed.set(
                        unit.id,
                        Math.hypot(unit.impactMotion.vxFP, unit.impactMotion.vyFP) / FP,
                    );
        },
        state() {
            return [...entries.values()].map((e) => ({
                ...e,
                peak: round(e.peak),
                top: round(e.top),
                angle: round((Math.atan2(e.lift, e.speed) * 180) / Math.PI),
            }));
        },
        outside: () => outside,
    };
}

// One row of `count` units across `dir`, `spacing` apart. Returns the row's depth along `dir` (as placeBlock).
function placeLine(sim, side, type, count, center, dir, spacing) {
    for (let i = 0; i < count; i++) {
        const across = (i - (count - 1) / 2) * spacing;
        const unit = sim.spawnUnit(
            side,
            type,
            center.x - dir.y * across,
            center.y + dir.x * across,
        );
        RollingBody.aim(unit, dir.x, dir.y);
        UnitBreathAttack.aim(unit, dir.x, dir.y);
    }
    return SimScene.blockSpacing(sim, [type]);
}

// Outposts being built (`unit` and `ai-match` scenes), read by `state().outposts`: for each capture point the tick its
// outpost first stood finished (`doneTick`, null while it is still a construction site or was never started), its
// resource, the sides that have owned it (`heldBy`) and how many times a side took it from the other (`turnovers`).
function createOutpostProbe(sim) {
    const done = new Map(),
        held = new Map(),
        turnovers = new Map();
    return {
        observe() {
            for (const point of sim.capturePoints) {
                if (point.owner !== null) {
                    const sides = held.get(point.id) ?? [];
                    if (sides.length && sides.at(-1) !== point.owner)
                        turnovers.set(point.id, (turnovers.get(point.id) ?? 0) + 1);
                    if (sides.at(-1) !== point.owner) held.set(point.id, [...sides, point.owner]);
                }
                if (done.has(point.id) || !point.outpostId) continue;
                const outpost = sim.buildings.find((b) => b.id === point.outpostId);
                if (outpost && outpost.alive !== false && !outpost.construction)
                    done.set(point.id, sim.tick);
            }
        },
        state() {
            const points = sim.capturePoints.map((point) => {
                const outpost =
                    point.outpostId && sim.buildings.find((b) => b.id === point.outpostId);
                return {
                    id: point.id,
                    x: Math.round(point.x),
                    y: Math.round(point.y),
                    started: !!point.outpostId,
                    rebuildUntilTick: point.rebuildUntilTick ?? null,
                    side: outpost ? outpost.side : null,
                    workDone: outpost?.construction?.workDone ?? null,
                    doneTick: done.get(point.id) ?? null,
                    resourceType: point.resourceType,
                    heldBy: [...new Set(held.get(point.id) ?? [])].sort(),
                    turnovers: turnovers.get(point.id) ?? 0,
                };
            });
            return {
                built: points.filter((point) => point.doneTick !== null).length,
                firstDone: Math.min(...points.map((point) => point.doneTick ?? Infinity)),
                points,
            };
        },
    };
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
function createFightProbe(sim) {
    const lobs = { thrown: 0, explosions: 0, hits: 0, empty: 0, log: [] };
    let end = null;
    // Damage dealt before the end, by the type of the unit that dealt it.
    const dealt = {},
        thrown = new Set(),
        landed = new Map(),
        throws = { count: 0, first: [] },
        taken = {},
        swings = {},
        lastSwing = new Map();
    const commitAttackTiming = sim.commitAttackTiming.bind(sim);
    sim.commitAttackTiming = (unit, ...rest) => {
        const result = commitAttackTiming(unit, ...rest);
        if (end) return result;
        const byType = (swings[unit.type] ??= { count: 0, gaps: {} }),
            last = lastSwing.get(unit.id);
        byType.count++;
        if (last !== undefined)
            byType.gaps[sim.tick - last] = (byType.gaps[sim.tick - last] ?? 0) + 1;
        lastSwing.set(unit.id, sim.tick);
        return result;
    };
    const damage = sim.applyDamage.bind(sim);
    sim.applyDamage = (side, type, target, building, amount, ...rest) => {
        const hpBefore = target.hp;
        const working =
            !building && !!target.constructionWork && !!sim.constructionSite(target)?.construction;
        const result = damage(side, type, target, building, amount, ...rest);
        if (!end) dealt[type] = (dealt[type] ?? 0) + Math.max(0, hpBefore - target.hp);
        if (!end && !building && hpBefore > target.hp) {
            const byType = (taken[target.type] ??= { building: {}, other: {} }),
                slot = byType[working ? 'building' : 'other'],
                hit = hpBefore - target.hp;
            slot[hit] = (slot[hit] ?? 0) + 1;
        }
        return result;
    };
    const areaDamage = sim.applyAreaDamage.bind(sim);
    sim.applyAreaDamage = (options) => {
        // The explosion event is the last one pushed just before its area damage.
        const blast = sim.events.at(-1);
        const result = areaDamage(options);
        if (blast?.type === 'unitLobExplosion' && (!end || sim.tick <= end.tick + 20)) {
            lobs.explosions++;
            lobs.hits += result.hits;
            lobs.log.push({
                tick: sim.tick,
                hits: result.hits,
                rolled: round(
                    Math.hypot(
                        blast.x - (landed.get(blast.projectileId)?.x ?? blast.x),
                        blast.y - (landed.get(blast.projectileId)?.y ?? blast.y),
                    ),
                ),
                nearest: round(
                    Math.min(
                        ...sim.units
                            .filter((unit) => unit.alive && unit.side !== blast.side)
                            .map((unit) => Math.hypot(unit.x - blast.x, unit.y - blast.y)),
                    ),
                ),
            });
            if (!result.hits) lobs.empty++;
        }
        return result;
    };
    const tally = () =>
        [0, 1].map((side) => {
            const live = sim.units.filter((unit) => unit.alive && unit.side === side);
            return { alive: live.length, hp: live.reduce((sum, unit) => sum + unit.hp, 0) };
        });
    // Sustained attacks' beats before the end: how many, and the first ones as [tick, hits] (hits where the event
    // counts them).
    const beats = Object.fromEntries(BEAT_EVENTS.map((type) => [type, { count: 0, first: [] }]));
    return {
        observe() {
            if (!end)
                for (const event of sim.events) {
                    if (event.type !== 'unitThornLaunch') continue;
                    throws.count++;
                    if (throws.first.length >= BEAT_LOG) continue;
                    const shot = sim.unitThornProjectiles.find(
                            (entry) => entry.id === event.projectileId,
                        ),
                        source = sim.unitById.get(event.sourceId),
                        target =
                            shot &&
                            (shot.targetIsBuilding
                                ? sim.buildingById.get(shot.targetId)
                                : sim.unitById.get(shot.targetId));
                    throws.first.push([
                        sim.tick,
                        event.sourceId,
                        source && target && !shot.targetIsBuilding
                            ? round(
                                  Math.hypot(target.x - source.x, target.y - source.y) -
                                      sim.unitRadius(source) -
                                      sim.unitRadius(target),
                              )
                            : null,
                    ]);
                }
            if (!end)
                for (const event of sim.events) {
                    const beat = beats[event.type];
                    if (!beat) continue;
                    beat.count++;
                    if (beat.first.length < BEAT_LOG)
                        beat.first.push(
                            event.hits === undefined ? sim.tick : [sim.tick, event.hits],
                        );
                }
            for (const event of sim.events)
                if (event.type === 'unitLobLand') landed.set(event.projectileId, event);
            if (!end)
                for (const event of sim.events)
                    if (event.type === 'unitLobLaunch' && !thrown.has(event.projectileId)) {
                        thrown.add(event.projectileId);
                        lobs.thrown++;
                    }
            if (end) return;
            const sides = tally();
            if (sides.some((side) => !side.alive))
                end = { tick: sim.tick, host: sides[0], guest: sides[1] };
        },
        state() {
            const now = tally();
            return {
                end,
                dealt,
                beats,
                throws,
                taken,
                swings,
                now: { host: now[0], guest: now[1] },
                lobs: {
                    ...lobs,
                    hitsPerExplosion: lobs.explosions ? round(lobs.hits / lobs.explosions) : null,
                    hitsPerThrown: lobs.thrown ? round(lobs.hits / lobs.thrown) : null,
                },
            };
        },
    };
}

// Cannon riders' own shells (`unit` scene), read by `state().rider`: launches by flight (`fired`), on the same cannon
// the gaps from one enemy-bound rider shell's strike to the next enemy-bound launch (`gaps`: count, how many left
// before the shell ahead struck `early`, min and mean ticks), and at each strike the distance to the nearest live
// enemy unit (`strikeEnemyDistance` mean of enemy-bound shells, null when none).
function createRiderProbe(sim) {
    const fired = { enemy: 0, hop: 0, front: 0 },
        shells = new Map(),
        lastStrike = new Map(),
        gaps = [],
        distances = [];
    let early = 0;
    return {
        observe() {
            for (const event of sim.events) {
                if (event.type === 'launchFire') {
                    const ride = sim.projectiles.find((p) => p.id === event.projectileId)?.payload
                        ?.ride;
                    if (!ride) continue;
                    fired[ride]++;
                    shells.set(event.projectileId, { cannonId: event.cannonId, ride });
                    if (ride !== 'enemy') continue;
                    const last = lastStrike.get(event.cannonId);
                    if (last?.pending) early++;
                    else if (last) gaps.push(sim.tick - last.tick);
                    lastStrike.set(event.cannonId, { tick: last?.tick ?? null, pending: true });
                } else if (event.type === 'launchImpact') {
                    const shell = shells.get(event.projectileId);
                    if (shell?.ride !== 'enemy') continue;
                    lastStrike.set(shell.cannonId, { tick: sim.tick, pending: false });
                    let best = Infinity;
                    for (const u of sim.units)
                        if (u.alive && u.side !== event.side && (u.side === 0 || u.side === 1))
                            best = Math.min(best, Math.hypot(u.x - event.x, u.y - event.y));
                    if (best < Infinity) distances.push(best);
                }
            }
        },
        state() {
            return {
                fired,
                gaps: {
                    count: gaps.length,
                    early,
                    min: gaps.length ? Math.min(...gaps) : null,
                    mean: gaps.length ? round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
                },
                strikeEnemyDistance: distances.length
                    ? round(distances.reduce((a, b) => a + b, 0) / distances.length)
                    : null,
            };
        },
    };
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
function createFlightProbe(sim) {
    const flying = new Set(),
        upSince = new Map(),
        still = new Map(),
        stuck = new Set(),
        long = new Set(),
        landedIds = new Set(),
        movedToOpen = new Set(),
        air = {},
        blocked = {},
        pushes = { tried: 0 };
    let takeoffs = 0,
        reflights = 0,
        airDeaths = 0,
        firstBuildingHit = null,
        longestTicks = 0,
        airNearest = null,
        airNearestMin = null;
    const landings = [];
    const damage = sim.applyDamage.bind(sim);
    sim.applyDamage = (side, type, target, building, amount, ...rest) => {
        const inAir = !building && UnitFlight.airborne(target),
            hpBefore = target.hp;
        const result = damage(side, type, target, building, amount, ...rest);
        const dealt = Math.max(0, hpBefore - target.hp);
        if (inAir) {
            if (dealt > 0) air[type] = (air[type] ?? 0) + dealt;
            else blocked[type] = (blocked[type] ?? 0) + 1;
        }
        if (building && dealt > 0 && firstBuildingHit === null && UnitDefinition.get(type))
            firstBuildingHit = sim.tick;
        return result;
    };
    const motion = sim.navigation.motion,
        impulse = motion.applyImpulse.bind(motion);
    motion.applyImpulse = (u, ...rest) => {
        if (UnitFlight.airborne(u)) pushes.tried++;
        return impulse(u, ...rest);
    };
    // Exposure: a flying enemy of `side` that the circle reaches (in the plane) when an area hit or throw goes off.
    const exposure = { area: {}, knockback: {}, inRange: {}, under: {} };
    const reached = (side, x, y, radius) => {
        let count = 0;
        for (const u of sim.units)
            if (
                u.alive &&
                u.side !== side &&
                UnitFlight.airborne(u) &&
                Math.hypot(u.x - x, u.y - y) <= radius + sim.unitRadius(u)
            )
                count++;
        return count;
    };
    const areaDamage = sim.applyAreaDamage.bind(sim);
    sim.applyAreaDamage = (options) => {
        const count = reached(options.sourceSide, options.x, options.y, options.radius);
        if (count)
            exposure.area[options.sourceType] = (exposure.area[options.sourceType] ?? 0) + count;
        return areaDamage(options);
    };
    const area = Knockback.area;
    Knockback.area = function (target, options) {
        if (target === sim) {
            const count = reached(options.side, options.x, options.y, options.radius),
                source = sim.units.find((u) => u.id === options.sourceId)?.type ?? 'shell';
            if (count) exposure.knockback[source] = (exposure.knockback[source] ?? 0) + count;
        }
        return area.call(this, target, options);
    };
    const nearestEnemy = (event) => {
        let best = Infinity;
        for (const u of sim.units)
            if (u.alive && u.side !== event.side && (u.side === 0 || u.side === 1))
                best = Math.min(best, Math.hypot(u.x - event.x, u.y - event.y));
        for (const b of sim.buildings)
            if (b.alive !== false && b.side !== event.side && (b.side === 0 || b.side === 1))
                best = Math.min(best, Math.hypot(b.x - event.x, b.y - event.y));
        return best;
    };
    return {
        observe() {
            for (const event of sim.events)
                if (event.type === 'flightLand')
                    landings.push({
                        tick: sim.tick,
                        enemy: nearestEnemy(event),
                        // Landed on a wall, cliff or building (0 by the rule: it moves to open ground first).
                        blocked: embeddedAt(sim, event.x, event.y, event.sourceId),
                    });
            for (const u of sim.units) {
                if (!UnitDefinition.get(u.type)?.flight) continue;
                const now = UnitFlight.airborne(u);
                if (u.flight.phase === 'alight') movedToOpen.add(u.id);
                // Unit-ticks a flyer spent inside a live enemy's attack reach, or under a rolling enemy body.
                if (now && u.alive)
                    for (const e of sim.units) {
                        if (!e.alive || e.side === u.side || UnitFlight.airborne(e)) continue;
                        const d = Math.hypot(e.x - u.x, e.y - u.y),
                            radii = sim.unitRadius(e) + sim.unitRadius(u);
                        if (d <= sim.basicAttackRange(e) + radii)
                            exposure.inRange[e.type] = (exposure.inRange[e.type] ?? 0) + 1;
                        if (d < radii && (e.rolling || e.heroRoll))
                            exposure.under[e.type] = (exposure.under[e.type] ?? 0) + 1;
                    }
                if (now && !flying.has(u.id)) {
                    takeoffs++;
                    if (landedIds.has(u.id)) reflights++;
                    flying.add(u.id);
                    upSince.set(u.id, sim.tick);
                    still.set(u.id, { fx: u.fx, fy: u.fy, tick: sim.tick });
                } else if (!now && flying.has(u.id)) {
                    flying.delete(u.id);
                    landedIds.add(u.id);
                    if (!u.alive) airDeaths++;
                }
                if (now) {
                    const up = sim.tick - upSince.get(u.id),
                        rest = still.get(u.id);
                    longestTicks = Math.max(longestTicks, up);
                    if (up > LONG_AIR_SECONDS * sim.tps) long.add(u.id);
                    if (rest.fx !== u.fx || rest.fy !== u.fy) {
                        rest.fx = u.fx;
                        rest.fy = u.fy;
                        rest.tick = sim.tick;
                    } else if (sim.tick - rest.tick >= STUCK_AIR_SECONDS * sim.tps) stuck.add(u.id);
                }
            }
            let sum = 0,
                count = 0;
            for (const u of sim.units) {
                if (!u.alive || !UnitFlight.airborne(u)) continue;
                let best = Infinity;
                for (const o of sim.units)
                    if (o !== u && o.alive && o.side === u.side && UnitFlight.airborne(o))
                        best = Math.min(best, Math.hypot(o.x - u.x, o.y - u.y));
                if (best < Infinity) {
                    sum += best;
                    count++;
                }
            }
            airNearest = count ? round(sum / count) : null;
            if (count >= 2) airNearestMin = Math.min(airNearestMin ?? Infinity, airNearest);
        },
        state() {
            const ticks = landings.map((l) => l.tick);
            return {
                takeoffs,
                inAir: flying.size,
                landed: landings.length,
                firstLand: ticks.length ? Math.min(...ticks) : null,
                lastLand: ticks.length ? Math.max(...ticks) : null,
                landEnemyDistance: landings.length
                    ? round(landings.reduce((sum, l) => sum + l.enemy, 0) / landings.length)
                    : null,
                landedBlocked: landings.filter((l) => l.blocked).length,
                movedToOpen: movedToOpen.size,
                reflights,
                airDeaths,
                air,
                blocked,
                pushes: pushes.tried,
                exposure,
                firstBuildingHit,
                longestAir: round(longestTicks / sim.tps),
                longAir: long.size,
                stuckAir: stuck.size,
                airNearest,
                airNearestMin,
            };
        },
    };
}

// Bowling balls (BowlingBall), the `bowling` scene's `state().bowling`: the throws ([tick, kind, direction in degrees
// (0 = +x, 90 = +y), spin]), the auto choices (`choices`: enemies its prediction swept, candidates rolled, enemies in
// reach), soldiers the balls struck by type (`hits`, `braced` of them dug in), passed-on strikes (`chains`, the deepest
// `chainDepth`), enemies that died of a ball or a passed-on strike by type (`kills`), distinct enemies struck either way
// (`reached`), how far those went from where they were struck by type (`flung`: [mean, max]), own soldiers struck (`allyHits`, 0 by the rule), flying enemies struck (`airHits`, 0 by the rule), the
// first 24 reflections ([tick, x, y, speed into the surface, building 0/1]), damage to buildings, the ticks balls
// stopped (`rests`), and the balls now ([id, mode, x, y, speed, spin left]).
function createBowlingProbe(sim) {
    const throws = [],
        choices = [],
        hits = {},
        kills = {},
        bounces = [],
        rests = [],
        reached = new Set(),
        // Struck enemy id → [type, x and y when first struck, farthest from there since].
        flights = new Map();
    let braced = 0,
        chains = 0,
        chainDepth = 0,
        allyHits = 0,
        airHits = 0,
        buildingDamage = 0,
        seenTick = -1;
    const struck = (id, side) => {
        const unit = sim.unitById.get(id);
        if (!unit) return;
        if (unit.side === side) allyHits++;
        if (UnitFlight.airborne(unit)) airHits++;
        reached.add(id);
        if (!flights.has(id)) flights.set(id, [unit.type, unit.x, unit.y, 0]);
    };
    // How far the struck soldiers have gone from where they were struck, by type: [mean, max].
    const flung = () => {
        const out = {};
        for (const [type, , , far] of flights.values()) {
            const entry = (out[type] ??= [0, 0, 0]);
            entry[0] += far;
            entry[1] = Math.max(entry[1], far);
            entry[2]++;
        }
        return Object.fromEntries(
            Object.entries(out).map(([type, [sum, max, n]]) => [
                type,
                [round(sum / n), round(max)],
            ]),
        );
    };
    return {
        choices,
        observe() {
            if (seenTick === sim.tick) return;
            seenTick = sim.tick;
            for (const [id, flight] of flights) {
                const unit = sim.unitById.get(id);
                if (unit)
                    flight[3] = Math.max(
                        flight[3],
                        Math.hypot(unit.x - flight[1], unit.y - flight[2]),
                    );
            }
            for (const e of sim.events) {
                if (e.type === 'bowlingThrow')
                    throws.push([
                        sim.tick,
                        e.kind,
                        round((Math.atan2(e.vy, e.vx) * 180) / Math.PI),
                        e.spin,
                    ]);
                else if (e.type === 'bowlingHit') {
                    struck(e.targetId, e.side);
                    const type = sim.unitById.get(e.targetId)?.type;
                    hits[type] = (hits[type] ?? 0) + 1;
                    if (e.braced) braced++;
                } else if (e.type === 'bowlingChain') {
                    struck(e.targetId, e.side);
                    chains++;
                    chainDepth = Math.max(chainDepth, e.depth);
                } else if (e.type === 'bowlingBounce') {
                    if (bounces.length < 24)
                        bounces.push([
                            sim.tick,
                            round(e.x),
                            round(e.y),
                            e.speed,
                            e.isBuilding ? 1 : 0,
                        ]);
                } else if (e.type === 'bowlingRest') rests.push(sim.tick);
                else if (e.type === 'death' && e.side === 1 && reached.has(e.id))
                    kills[e.entity] = (kills[e.entity] ?? 0) + 1;
                else if (e.type === 'hit' && e.isBuilding && e.sourceType === 'melon-ball')
                    buildingDamage += e.amount;
            }
        },
        state: () => ({
            throws,
            choices,
            hits,
            braced,
            chains,
            chainDepth,
            kills,
            reached: reached.size,
            flung: flung(),
            allyHits,
            airHits,
            bounces,
            buildingDamage,
            rests,
            balls: (sim.bowling?.balls ?? []).map((ball) => [
                ball.id,
                ball.mode,
                round(ball.x),
                round(ball.y),
                round(Math.hypot(ball.vx, ball.vy)),
                round(BowlingBall.spinLevel(ball)),
            ]),
        }),
    };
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
function createBreathProbe(sim) {
    const out = {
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
    // The sustain timing (SustainedAttack) of every breath: starts, its damage ticks (offsets from the start),
    // start-to-start cycles and the rest from one breath's end to the next start, per unit.
    let burnStarts = 0,
        firstOffsets = null;
    const ticksPerBurn = [],
        cycles = [],
        rests = [],
        offsets = new Map();
    const burns = (u, s, before) => {
        if (!before) return;
        if (s.uses > before.uses) {
            burnStarts++;
            if (before.uses > 0) {
                cycles.push(s.startTick - before.startTick);
                rests.push(s.startTick - before.endTick);
            }
            offsets.set(u.id, s.ticks > before.ticks ? [0] : []);
            return;
        }
        const list = offsets.get(u.id);
        if (s.ticks > before.ticks) list?.push(before.nextTick - s.startTick);
        // A breath ended (its time ran out or it was knocked down): its damage ticks are complete.
        if (before.active && !s.active && list) {
            ticksPerBurn.push(list.length);
            firstOffsets ??= [...list];
        }
    };
    const perPulse = [],
        firstHit = new Map(),
        kills = {},
        last = new Map();
    let pulse = null;
    // Signed distance (negative inside) from a circle's edge to the fan of `source`, by angles.
    const margin = (source, spec, x, y, r) => {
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
    };
    const finish = () => {
        if (!pulse) return;
        for (const [id, m] of pulse.expected) {
            if (pulse.hit.has(id)) continue;
            if (m <= 0) out.geometry.misses++;
            else if (m < 2) out.geometry.nearMisses++;
        }
        for (const id of pulse.hit) {
            const m = pulse.expected.get(id);
            if (m === undefined || m > 0) out.geometry.falseHits++;
            else if (m > -2) out.geometry.edgeHits++;
        }
        perPulse.push(pulse.hit.size);
        pulse = null;
    };
    // The first hit of a burn opens it: every enemy ground unit is measured where it stands as the burn starts.
    const open = (source, spec) => {
        finish();
        out.pulses++;
        out.firstPulse ??= sim.tick;
        pulse = { key: `${source.id}|${sim.tick}`, expected: new Map(), hit: new Set() };
        const clear = (u) =>
            sim.world.terrain.field.polygonSegmentClear(source.x, source.y, u.x, u.y, 0);
        for (const u of sim.units) {
            if (!u.alive || u === source || UnitFlight.airborne(u)) continue;
            const m = margin(source, spec, u.x, u.y, sim.unitRadius(u));
            if (u.side === source.side) {
                if (m <= 0 && clear(u)) out.allies++;
                continue;
            }
            out.geometry.checked++;
            if (m >= 2) continue;
            if (clear(u)) pulse.expected.set(u.id, m);
            else if (m <= 0) out.geometry.shielded++;
        }
    };
    const damage = sim.applyDamage.bind(sim);
    sim.applyDamage = (side, type, target, building, amount, sourceId, ...rest) => {
        // Only a breathing unit's burn (its launch shell's blast has the same type but a cannon as source).
        const spec = UnitDefinition.get(type)?.breathAttack,
            source = spec && sim.unitById.get(sourceId);
        if (!source?.breath) return damage(side, type, target, building, amount, sourceId, ...rest);
        if (pulse?.key !== `${sourceId}|${sim.tick}`) open(source, spec);
        const hpBefore = target.hp;
        const result = damage(side, type, target, building, amount, sourceId, ...rest);
        const dealt = Math.max(0, hpBefore - target.hp);
        if (building) {
            out.dealt.buildings += dealt;
            out.buildingPerPulse.push(dealt);
            return result;
        }
        out.unitHits++;
        out.dealt.units += dealt;
        pulse.hit.add(target.id);
        if (target.side === side) out.allyHits++;
        if (UnitFlight.airborne(target)) out.airHits++;
        if (!sim.world.terrain.field.polygonSegmentClear(source.x, source.y, target.x, target.y, 0))
            out.geometry.blockedLine++;
        if (!firstHit.has(target.id)) firstHit.set(target.id, sim.tick);
        if (target.hp <= 0 && hpBefore > 0)
            (kills[target.type] ??= []).push(sim.tick - firstHit.get(target.id));
        return result;
    };
    return {
        observe() {
            finish();
            for (const u of sim.units) {
                if (!u.alive || !u.breath) continue;
                const before = last.get(u.id),
                    s = u.sustain;
                burns(u, s, before);
                if (!s.active && sim.tick < s.readyTick) out.coolingTicks++;
                if (s.active) {
                    out.activeTicks++;
                    if (before?.active)
                        out.moveWhileBreathing = Math.max(
                            out.moveWhileBreathing,
                            round(Math.hypot(u.x - before.x, u.y - before.y)),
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
                    out.turnTicks++;
                    out.maxTurnPerTick = Math.max(out.maxTurnPerTick, round(turned));
                    // A tick turned by the full rate (the aim was still swinging toward its goal).
                    if (
                        turned >=
                        (0.99 * UnitDefinition.get(u.type).breathAttack.turnDegreesPerSecond) /
                            sim.tps
                    )
                        out.fullTurnTicks++;
                }
                last.set(u.id, {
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
        },
        state() {
            finish();
            const summary = (values) =>
                values.length
                    ? {
                          count: values.length,
                          mean: round(values.reduce((sum, v) => sum + v, 0) / values.length),
                          min: Math.min(...values),
                          max: Math.max(...values),
                      }
                    : null;
            return {
                ...out,
                perPulse: summary(perPulse),
                burns: {
                    count: burnStarts,
                    ticksPerBurn: summary(ticksPerBurn),
                    tickOffsets: firstOffsets,
                    cycleTicks: summary(cycles),
                    restTicks: summary(rests),
                },
                buildingPerPulse: summary(out.buildingPerPulse),
                kills: Object.fromEntries(
                    Object.entries(kills).map(([type, ticks]) => [type, summary(ticks)]),
                ),
            };
        },
    };
}
// A breath probe only where a breathing card can appear, so other scenes keep their plain damage path.
function breathProbe(sim, types) {
    return types.some((type) => UnitDefinition.get(type)?.breathAttack)
        ? createBreathProbe(sim)
        : null;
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
function createChainProbe(sim) {
    const out = {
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
    const linkTicks = [],
        perPulse = [],
        buildingPerPulse = [],
        cutTicks = [],
        bounces = [],
        ticksPerBurn = [],
        cycles = [],
        rests = [],
        last = new Map(),
        offsets = new Map();
    let burnStarts = 0,
        firstOffsets = null;
    const damage = sim.applyDamage.bind(sim);
    sim.applyDamage = (side, type, target, building, amount, sourceId, ...rest) => {
        const source = UnitDefinition.get(type)?.chainAttack && sim.unitById.get(sourceId);
        if (!source?.chain) return damage(side, type, target, building, amount, sourceId, ...rest);
        const hpBefore = target.hp,
            air = !building && UnitFlight.airborne(target);
        const result = damage(side, type, target, building, amount, sourceId, ...rest);
        const dealt = Math.max(0, hpBefore - target.hp);
        if (target.side === side) out.allyHits++;
        if (building) {
            out.buildingHits++;
            out.dealt.buildings += dealt;
            buildingPerPulse.push(dealt);
        } else {
            out.unitHits++;
            out.dealt.units += dealt;
            if (air) out.airHits++;
        }
        return result;
    };
    return {
        observe() {
            for (const event of sim.events)
                if (event.type === 'chainPulse') {
                    out.pulses++;
                    perPulse.push(event.hits);
                    // Every held link against the rule at this damage tick.
                    const source = sim.unitById.get(event.sourceId),
                        d = UnitDefinition.get(source.type);
                    for (let k = 0; k < source.chain.count; k++) {
                        const e = UnitChainAttack.entity(sim, source.chain, k);
                        if (!e) continue;
                        if (k === 0) {
                            const reach = sim.interactionDistance(source, e, 'attack', d.range);
                            if (Math.hypot(e.x - source.x, e.y - source.y) > reach + 1e-6)
                                out.geometry.firstOutOfReach++;
                            continue;
                        }
                        const from = UnitChainAttack.entity(sim, source.chain, k - 1),
                            gap = Math.hypot(e.x - from.x, e.y - from.y);
                        bounces.push(gap);
                        if (gap > d.chainAttack.bounceRange + 1e-6) out.geometry.bounceTooFar++;
                    }
                }
            for (const u of sim.units) {
                if (!u.chain) continue;
                const s = u.sustain,
                    before = last.get(u.id);
                if (u.alive) {
                    if (s.active) {
                        out.activeTicks++;
                        linkTicks[u.chain.count] = (linkTicks[u.chain.count] ?? 0) + 1;
                        out.maxLinks = Math.max(out.maxLinks, u.chain.count);
                        if (before?.active)
                            out.moveWhileChannelling = Math.max(
                                out.moveWhileChannelling,
                                round(Math.hypot(u.x - before.x, u.y - before.y)),
                            );
                    } else if (sim.tick < s.readyTick) out.coolingTicks++;
                }
                if (before) {
                    // Links held last tick whose enemy has died since.
                    for (const id of before.ids)
                        if (id && sim.unitById.get(id)?.alive === false) out.lostToDeath++;
                    if (s.uses > before.uses) {
                        burnStarts++;
                        if (before.uses > 0) {
                            cycles.push(s.startTick - before.startTick);
                            rests.push(s.startTick - before.endTick);
                        }
                        offsets.set(u.id, s.ticks > before.ticks ? [0] : []);
                    } else {
                        const list = offsets.get(u.id);
                        if (s.ticks > before.ticks) list?.push(before.nextTick - s.startTick);
                        if (before.active && !s.active && list) {
                            // Knocked off its feet before its time ran out: a cut.
                            if (s.endTick < before.endTick) {
                                out.cuts++;
                                cutTicks.push(list.length);
                            } else {
                                ticksPerBurn.push(list.length);
                                firstOffsets ??= [...list];
                            }
                        }
                    }
                }
                last.set(u.id, {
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
        },
        state() {
            const summary = (values) =>
                values.length
                    ? {
                          count: values.length,
                          mean: round(values.reduce((sum, v) => sum + v, 0) / values.length),
                          min: round(Math.min(...values)),
                          max: round(Math.max(...values)),
                      }
                    : null;
            return {
                ...out,
                relinks: sim.units.reduce((sum, u) => sum + (u.chain?.relinks ?? 0), 0),
                links: Array.from({ length: out.maxLinks + 1 }, (_, k) => linkTicks[k] ?? 0),
                perPulse: summary(perPulse),
                buildingPerPulse: summary(buildingPerPulse),
                cutTicks,
                bounceDistance: summary(bounces),
                burns: {
                    count: burnStarts,
                    ticksPerBurn: summary(ticksPerBurn),
                    tickOffsets: firstOffsets,
                    cycleTicks: summary(cycles),
                    restTicks: summary(rests),
                },
            };
        },
    };
}
// A chain probe only where a chain card can appear, so other scenes keep their plain damage path.
function chainProbe(sim, types) {
    return types.some((type) => UnitDefinition.get(type)?.chainAttack)
        ? createChainProbe(sim)
        : null;
}

// How widely one side's live units are scattered: their count, and the mean and largest distance from their centre.
function spread(sim, side) {
    let count = 0,
        sumX = 0,
        sumY = 0;
    for (const u of sim.units)
        if (u.alive && u.side === side) {
            count++;
            sumX += u.x;
            sumY += u.y;
        }
    if (!count) return { count, mean: 0, max: 0 };
    let sum = 0,
        max = 0;
    for (const u of sim.units)
        if (u.alive && u.side === side) {
            const d = Math.hypot(u.x - sumX / count, u.y - sumY / count);
            sum += d;
            max = Math.max(max, d);
        }
    return { count, mean: round(sum / count), max: round(max) };
}

// A unit's disc at (x, y) reaches more than half a unit into terrain or into a building's body (overlap.embedded).
function embeddedAt(sim, x, y, unitId) {
    const unit = sim.units.find((u) => u.id === unitId),
        radius = sim.radiusFP(unit) / FP - 0.5;
    if (!sim.world.terrain.field.polygonCircleClear(x, y, radius)) return true;
    return sim.buildings.some(
        (building) =>
            building.alive !== false &&
            Math.hypot(x - building.x, y - building.y) <
                radius + (BuildingDefinition.get(building.type)?.size || 0),
    );
}

// Pairs of live units whose collision discs overlap now, and the summed overlap depth (world units).
function overlap(sim) {
    const units = sim.units.filter((unit) => unit.alive);
    let pairs = 0,
        depth = 0;
    for (let i = 0; i < units.length; i++)
        for (let j = i + 1; j < units.length; j++) {
            const reach = sim.radiusFP(units[i]) + sim.radiusFP(units[j]),
                distance = Math.hypot(units[i].fx - units[j].fx, units[i].fy - units[j].fy);
            if (distance >= reach) continue;
            pairs++;
            depth += (reach - distance) / FP;
        }
    // Live units whose disc reaches more than half a unit into terrain or into a building's body.
    let terrain = 0,
        buildings = 0;
    for (const unit of units) {
        const radius = sim.radiusFP(unit) / FP - 0.5;
        if (!sim.world.terrain.field.polygonCircleClear(unit.x, unit.y, radius)) terrain++;
        for (const building of sim.buildings)
            if (
                building.alive !== false &&
                Math.hypot(unit.x - building.x, unit.y - building.y) <
                    radius + (BuildingDefinition.get(building.type)?.size || 0)
            ) {
                buildings++;
                break;
            }
    }
    return { pairs, depth: round(depth), embedded: { terrain, buildings } };
}

// The coconuts still rolling: how many, and their mean and top speed (world units per second).
function coconutSpeeds(sim) {
    let rolling = 0,
        sum = 0,
        top = 0;
    for (const unit of sim.units) {
        if (!unit.alive || !unit.rolling) continue;
        const motion = unit.impactMotion,
            speed = motion ? Math.hypot(motion.vxFP || 0, motion.vyFP || 0) / FP : 0;
        rolling++;
        sum += speed;
        top = Math.max(top, speed);
    }
    return {
        coconuts: {
            alive: rolling,
            meanSpeed: rolling ? round(sum / rolling) : 0,
            topSpeed: round(top),
        },
    };
}

export function createDebugScenes({ createRenderer, createScenario, FramePresentationView }) {
    // A full-window surface drawn by the match renderer under the virtual clock. `fog` (host|guest) draws that
    // side's fog of war; without it the scene shows everything, as the card previews do. `theme` draws the scene's
    // map in that map theme (definitions/map-themes.js) instead of the map's own: the renderer's choice alone, the
    // simulation and its checksum never see it.
    function openStage(fog, view = 'host', theme = undefined) {
        if (theme !== undefined && !Object.hasOwn(MAP_THEMES, theme))
            throw new Error(`theme must be one of ${Object.keys(MAP_THEMES).join(', ')}: ${theme}`);
        if (view !== 'host' && view !== 'guest')
            throw new Error(`view must be host or guest: ${view}`);
        if (fog !== undefined && fog !== 'host' && fog !== 'guest')
            throw new Error(`fog must be host or guest: ${fog}`);
        const realNow = performance.now.bind(performance);
        if (realNow() >= EPOCH_MS) throw new Error(`a scene must open within ${EPOCH_MS} ms`);
        let clock = EPOCH_MS;
        const virtualNow = () => clock;
        performance.now = virtualNow;
        const container = document.createElement('div');
        container.className = 'debug-scene';
        container.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000';
        document.body.append(container);
        let surface;
        try {
            surface = new ShowcaseSurface(createRenderer);
            container.append(surface.element);
            surface.renderer.prepareGameResources();
            surface.renderer.resize();
        } catch (error) {
            surface?.dispose();
            container.remove();
            performance.now = realNow;
            throw error;
        }
        const { renderer } = surface;
        renderer.role = fog ?? 'host';
        // Which way up the map is drawn (`view=guest` turns it half a turn, as the guest sees it).
        renderer.replayOrientationRole = view;
        renderer.replayObserverAll = !fog;
        renderer.mapThemeOverride = theme ?? null;
        return {
            renderer,
            realNow,
            realTime(operation) {
                performance.now = realNow;
                try {
                    return operation();
                } finally {
                    performance.now = virtualNow;
                }
            },
            advance(ms) {
                clock += ms;
            },
            dispose() {
                surface.dispose();
                container.remove();
                performance.now = realNow;
            },
        };
    }

    // The last drawn frame's submission (`render()` draws one after each step). `deviceDraws` is every draw call the GL
    // device made; `draws` is the renderer's own `perfStats` sum, which leaves out the GameKit sprite submits.
    function renderStats(renderer) {
        const rp = renderer.perfStats,
            mesh = renderer.vectorContext.stats().mesh;
        return {
            draws: rp.drawCalls,
            deviceDraws: renderer.device.stats.drawCalls,
            instancedDraws: renderer.device.stats.instancedDrawCalls,
            vertices: renderer.device.stats.vertices,
            vectorDraws: rp.vectorAssetDrawCalls,
            vectorInstances: rp.vectorAssetInstances,
            uploadBytes: rp.bufferUploadBytes,
            // GPU resources alive now: a count that grows between two ticks of a match is a first-use load.
            programs: renderer.device.pipelines.size,
            textures: renderer.device.stats.textureCount,
            textureBytes: renderer.device.stats.gpuTextureBytes,
            // The map's look (render/map-look.js): its ground mesh, its standing props, what the layout placed.
            mapLook: rp.mapLook,
            flushReasons: mesh.flushReasons,
            drawDispatchReasons: mesh.drawDispatchReasons,
        };
    }

    // The whisper (UnitWhisper) in a scene that has a whisperer, `whisper`: soldiers turned (`turned`), the first tick
    // one turned (`firstTick`), by type (`types`), the most whispered to at once (`most`), those whispered to now (`now`),
    // and each whisperer alive now (`fogs`: health, whole health, place, whisper radius).
    function createWhisperProbe() {
        let turned = 0,
            firstTick = null,
            most = 0,
            now = 0,
            seenTick = -1;
        const types = {};
        // [tick, fog id, 'retreat'|'advance', health] each time a fog turned back or walked on (FieldRetreat).
        const retreats = [],
            retreating = new Set();
        return {
            observe(sim) {
                if (!sim.whispering || seenTick === sim.tick) return;
                seenTick = sim.tick;
                for (const event of sim.events) {
                    if (event.type !== 'whisperTurn') continue;
                    turned++;
                    firstTick ??= sim.tick;
                    types[event.unitType] = (types[event.unitType] || 0) + 1;
                }
                for (const unit of sim.units) {
                    if (!unit.alive || !!unit.retreating === retreating.has(unit.id)) continue;
                    if (unit.retreating) retreating.add(unit.id);
                    else retreating.delete(unit.id);
                    const turn = unit.retreating ? 'retreat' : 'advance';
                    retreats.push([sim.tick, unit.id, turn, unit.hp]);
                }
                now = 0;
                for (const unit of sim.units) if (unit.alive && unit.whispered) now++;
                most = Math.max(most, now);
            },
            state: (sim) => ({
                turned,
                retreats,
                firstTick,
                types,
                most,
                now,
                fogs: sim.units
                    .filter((unit) => unit.alive && UnitDefinition.get(unit.type).whisper)
                    .map((unit) => ({
                        hp: unit.hp,
                        maxHp: unit.maxHp,
                        x: round(unit.x),
                        y: round(unit.y),
                        radius: unit.whisperRadius ?? UnitDefinition.get(unit.type).whisper.radius,
                    })),
            }),
        };
    }

    // The debug-host handle of one scene. `open(advanceTick, onError)` builds the SimScene handle.
    function host(stage, name, params, open, extra = () => ({}), freeable = () => true) {
        const log = createTickLog();
        const times = flag(name, 'times', params.times);
        // `freeAtMs`: every blighted unit `freeable` lets go is freed once, right after the tick at that time.
        const blight = createBlightProbe(),
            field = createBlightFieldProbe(),
            defense = createDefenseProbe(),
            boss = createBossProbe(),
            whisper = createWhisperProbe(),
            freeAtMs =
                params.freeAtMs === undefined ? null : integer(name, 'freeAtMs', params.freeAtMs),
            restoreAtMs =
                params.restoreAtMs === undefined
                    ? null
                    : integer(name, 'restoreAtMs', params.restoreAtMs);
        let failure = null;
        let run;
        // Real time to build the scene (staging, any ticks run before it shows, the first snapshot).
        let openMs;
        try {
            const opened = stage.realNow();
            run = open(
                () => {
                    stage.realTime(() => run.sim.step());
                    if (freeAtMs !== null && run.sim.tick === run.sim.time.ceilTicks(freeAtMs))
                        for (const unit of run.sim.units)
                            if (freeable(unit)) Blight.free(run.sim, unit);
                    // The match state is saved and put back into the same simulation after that tick.
                    if (
                        restoreAtMs !== null &&
                        run.sim.tick === run.sim.time.ceilTicks(restoreAtMs)
                    )
                        run.sim.importState(run.sim.exportState());
                    blight.observe(run.sim);
                    field.observe(run.sim);
                    defense.observe(run.sim);
                    boss.observe(run.sim);
                    whisper.observe(run.sim);
                    log.record(run.sim);
                },
                (error) => {
                    failure = error;
                },
            );
            openMs = round(stage.realNow() - opened);
            run.play({ automatic: false });
        } catch (error) {
            run?.dispose();
            stage.dispose();
            throw error;
        }
        const alive = (side) =>
            run.sim.units.filter((unit) => unit.alive && unit.side === side).length;
        return {
            step() {
                stage.advance(1000 / run.sim.tps);
                const result = run.step();
                if (failure) throw failure;
                if (result.status !== 'advanced')
                    throw new Error(`${name} ended at tick ${run.sim.tick}`);
            },
            render() {
                run.render();
                stage.renderer.loop();
            },
            state: () => ({
                simTick: run.sim.tick,
                checksum: run.sim.checksum(),
                openMs,
                units: { host: alive(0), guest: alive(1) },
                render: renderStats(stage.renderer),
                blight: blight.state(run.sim),
                ...(run.sim.blightField ? { blightField: field.state(run.sim) } : {}),
                ...(run.sim.blackCannon ||
                run.sim.fogArrival ||
                run.sim.rules.campaign?.mission?.guard
                    ? { defense: defense.state(run.sim) }
                    : {}),
                ...(run.sim.blightBoss ? { boss: boss.state(run.sim) } : {}),
                ...(run.sim.whispering ? { whisper: whisper.state(run.sim) } : {}),
                ...missionDevicesState(run.sim),
                ...extra(run.sim),
                ...log.state(times),
                overlap: overlap(run.sim),
            }),
            hash: () => run.sim.checksum(),
            dispose() {
                run.dispose();
                stage.dispose();
            },
        };
    }

    // A scene on a match map: the camera holds `zoom` and follows `focus()` at its terrain height.
    function matchScene(name, params, sim, { zoom, focus, beforeStep, isComplete, extra }) {
        const stage = openStage(params.fog, params.view, params.theme);
        const camera = () => {
            const { x, y } = focus(),
                r = stage.renderer;
            SimScene.centerCamera(
                r,
                r.viewX(x),
                r.viewY(y),
                sim.world.terrain.surfaces.heightAt(x, y),
            );
        };
        stage.renderer.replayZoom = zoom;
        return host(
            stage,
            name,
            params,
            (advanceTick, onError) =>
                new SimScene({
                    renderer: stage.renderer,
                    createScenario,
                    FramePresentationView,
                    sim,
                    seed: sim.seed,
                    endTick: Number.MAX_SAFE_INTEGER,
                    loop: false,
                    advanceTick,
                    start: camera,
                    beforeStep,
                    render: camera,
                    isComplete,
                    onError,
                }),
            extra,
        );
    }

    // The mean position of the live units, held where they were last seen once none is left.
    function followUnits(sim, from, keep = () => true) {
        let focus = from;
        return () => {
            const units = sim.units.filter((unit) => unit.alive && keep(unit));
            if (units.length)
                focus = {
                    x: units.reduce((sum, unit) => sum + unit.x, 0) / units.length,
                    y: units.reduce((sum, unit) => sum + unit.y, 0) / units.length,
                };
            return focus;
        };
    }

    function melee(scene, params, coconuts) {
        const sim = createMatchSim(
            scene,
            params.map,
            params.seed,
            undefined,
            undefined,
            params.blight,
        );
        const count = integer(scene, 'units', params.units);
        const types = String(params.mix)
            .split(',')
            .map((type) => unitType(scene, 'mix', type));
        const { center, dir } = SimScene.baseAxis(sim);
        const back = { x: -dir.x, y: -dir.y };
        const depth = SimScene.placeBlock(
            sim,
            0,
            types,
            count,
            { x: center.x - dir.x * 250, y: center.y - dir.y * 250 },
            dir,
        );
        SimScene.placeBlock(
            sim,
            1,
            types,
            count,
            { x: center.x + dir.x * 250, y: center.y + dir.y * 250 },
            back,
        );
        // Each side's coconuts stand in a row behind its block and roll into the fight.
        for (const [side, facing] of [
            [0, dir],
            [1, back],
        ])
            for (let k = 0; k < coconuts; k++) {
                const across = (k - (coconuts - 1) / 2) * 60,
                    behind = 250 + depth / 2 + 80;
                const coconut = sim.spawnUnit(
                    side,
                    'coconut',
                    center.x - facing.x * behind - facing.y * across,
                    center.y - facing.y * behind + facing.x * across,
                );
                RollingBody.aim(coconut, facing.x, facing.y);
            }
        const breath = breathProbe(sim, types),
            chain = chainProbe(sim, types);
        return matchScene(scene, params, sim, {
            zoom: 1.4,
            focus: () => center,
            beforeStep:
                breath || chain
                    ? () => {
                          breath?.observe();
                          chain?.observe();
                      }
                    : undefined,
            extra:
                breath || chain
                    ? () => ({
                          ...coconutSpeeds(sim),
                          ...(breath ? { breath: breath.state() } : {}),
                          ...(chain ? { chain: chain.state() } : {}),
                      })
                    : coconutSpeeds,
        });
    }

    // Seeded random mixes of the ordinary cards, the same resources a side, crash in the middle of the map.
    function mixBattle(params) {
        const scene = 'mix-battle';
        const sim = createMatchSim(
            scene,
            params.map,
            params.seed,
            undefined,
            undefined,
            params.blight,
        );
        const budget = integer(scene, 'budget', params.budget);
        const roll = (side, k) =>
            HashUtil.finish(
                HashUtil.word(HashUtil.word(HashUtil.word(HashUtil.OFFSET, sim.seed), side), k),
            );
        // Without `kinds`, the seed picks 3 or 4 kinds (the same for both sides).
        const kinds =
            params.kinds === undefined
                ? 3 + (roll(2, 0) & 1)
                : integer(scene, 'kinds', params.kinds);
        if (kinds < 1 || kinds > MIX_POOL.length)
            throw new Error(`${scene} needs kinds between 1 and ${MIX_POOL.length}: ${kinds}`);
        const { center, dir } = SimScene.baseAxis(sim);
        const back = { x: -dir.x, y: -dir.y };
        // Each side: `kinds` cards drawn from the pool (Fisher-Yates on the seeded hash), the budget split evenly,
        // and each share turned into whole soldiers at the card's resources per soldier (food + oil) / count.
        const sides = [0, 1].map((side) => {
            const pool = MIX_POOL.slice();
            for (let i = pool.length - 1; i > 0; i--) {
                const j = roll(side, i + 1) % (i + 1);
                [pool[i], pool[j]] = [pool[j], pool[i]];
            }
            const units = pool.slice(0, kinds).map((type) => {
                const card = LaunchRules.payload(type);
                const each = (card.cost + card.premiumCost) / RESOURCE_SCALE / card.count;
                const count = Math.floor(budget / kinds / each);
                return { type, count, each: round(each), spent: round(count * each) };
            });
            return { units, spent: round(units.reduce((sum, unit) => sum + unit.spent, 0)) };
        });
        // Interleave the soldiers so each kind spreads through the block, then place both blocks 150 apart.
        const placed = new Map();
        for (const [side, facing] of [
            [0, dir],
            [1, back],
        ]) {
            const order = sides[side].units
                .flatMap((unit, k) =>
                    Array.from({ length: unit.count }, (_, j) => ({
                        type: unit.type,
                        at: (j + 0.5) / unit.count,
                        k,
                    })),
                )
                .sort((a, b) => a.at - b.at || a.k - b.k)
                .map((entry) => entry.type);
            if (!order.length) throw new Error(`${scene} budget ${budget} buys no soldier`);
            const columns = Math.ceil(Math.sqrt(order.length)),
                depth = Math.ceil(order.length / columns) * SimScene.blockSpacing(sim, order),
                gap = 75 + depth / 2;
            const before = sim.units.length;
            SimScene.placeBlock(
                sim,
                side,
                order,
                order.length,
                { x: center.x - facing.x * gap, y: center.y - facing.y * gap },
                facing,
            );
            // By id: the scene restores the staged state, so the unit objects are replaced.
            for (const unit of sim.units.slice(before)) {
                const card = sides[unit.side].units.find((entry) => entry.type === unit.type);
                placed.set(unit.id, {
                    side: unit.side,
                    type: unit.type,
                    each: card.each,
                    deathTick: null,
                    firstHitTick: null,
                });
            }
        }
        const startTick = sim.tick;
        // Display only, until one side has no placed soldier left: every record reads hp, `alive` and the sim's own
        // `hit` event around the sim's call (or the impulse it applied) and changes nothing the sim reads.
        // Per side and type: unit damage dealt and building damage, damage its soldiers took, the resources of the
        // enemies it finished, damage past the target's last hp (`over` of `applied`), and per attack (one source id
        // in one tick) the units it hit (`hits` over `attacks`), knockbacks it gave.
        const dealt = [{}, {}],
            dealtBuildings = [{}, {}],
            taken = [{}, {}],
            killValue = [{}, {}],
            over = [{}, {}],
            applied = [{}, {}],
            hits = [{}, {}],
            attacks = [{}, {}],
            knockbacks = [{}, {}];
        const add = (into, side, type, value) => {
            into[side][type] = (into[side][type] ?? 0) + value;
        };
        // The attack being counted per source id: its tick and units hit so far.
        const attack = new Map();
        const closeAttack = (record) => {
            add(attacks, record.side, record.type, 1);
            add(hits, record.side, record.type, record.hits);
        };
        let end = null;
        const damage = sim.applyDamage.bind(sim);
        sim.applyDamage = (side, type, target, building, amount, sourceId, ...rest) => {
            const hpBefore = target.hp,
                wasAlive = target.alive !== false,
                firstEvent = sim.events.length;
            const result = damage(side, type, target, building, amount, sourceId, ...rest);
            if (end || (side !== 0 && side !== 1)) return result;
            const hit = Math.max(0, hpBefore - target.hp);
            if (hit > 0) add(building ? dealtBuildings : dealt, side, type, hit);
            if (building) return result;
            let event = null;
            for (let i = firstEvent; i < sim.events.length && !event; i++)
                if (sim.events[i].type === 'hit' && sim.events[i].targetId === target.id)
                    event = sim.events[i];
            if (!event) return result;
            const victim = placed.get(target.id);
            if (victim) add(taken, victim.side, victim.type, hit);
            if (victim && wasAlive && target.alive === false) {
                victim.deathTick ??= sim.tick;
                add(killValue, side, type, victim.each);
            }
            add(applied, side, type, event.amount);
            add(over, side, type, Math.max(0, event.amount - hit));
            const dealer = placed.get(sourceId);
            if (dealer && dealer.type === type && hit > 0) dealer.firstHitTick ??= sim.tick;
            if (sourceId !== null && sourceId !== undefined) {
                let record = attack.get(sourceId);
                if (record && record.tick !== sim.tick) {
                    closeAttack(record);
                    record = null;
                }
                if (!record)
                    attack.set(sourceId, (record = { tick: sim.tick, side, type, hits: 0 }));
                record.hits++;
            }
            return result;
        };
        // Knockbacks on placed soldiers, credited to the enemy unit (or the unit whose lobbed ball it was). Restoring
        // a state makes a new UnitMotion, so the wrap is checked again before every step.
        let watchedMotion = null;
        const watchMotion = () => {
            const motion = sim.navigation.motion;
            if (motion === watchedMotion) return;
            watchedMotion = motion;
            const impulse = motion.applyImpulse.bind(motion);
            motion.applyImpulse = (u, value, impact, ...rest) => {
                const m = impulse(u, value, impact, ...rest);
                const victim = placed.get(u.id);
                if (end || !m || !victim || (impact?.kind ?? 'knockback') !== 'knockback') return m;
                const sourceId = impact?.sourceId;
                const source =
                    placed.get(sourceId) ??
                    placed.get(
                        sim.unitLobProjectiles?.find((shot) => shot.id === sourceId)?.sourceId,
                    );
                add(knockbacks, 1 - victim.side, source?.type ?? 'other', 1);
                return m;
            };
        };
        const count = (side) => {
            const alive = {};
            let left = 0;
            for (const [id, unit] of placed)
                if (unit.side === side && sim.unitById.get(id)?.alive) {
                    alive[unit.type] = (alive[unit.type] ?? 0) + 1;
                    left++;
                }
            return { alive, left };
        };
        const tally = () => [count(0), count(1)];
        const ROLES = ['host', 'guest'];
        // Resources still standing: the live placed soldiers at their resources per soldier, over the side's spend.
        const remaining = (side, alive) =>
            round(
                sides[side].units.reduce(
                    (sum, unit) => sum + (alive[unit.type] ?? 0) * unit.each,
                    0,
                ) / Math.max(1, sides[side].spent),
            );
        const state = () => {
            const now = end?.sides ?? tally();
            const left = [remaining(0, now[0].alive), remaining(1, now[1].alive)];
            const winner = end
                ? {
                      by: 'wipe',
                      tick: end.tick,
                      side: now[0].left ? 'host' : now[1].left ? 'guest' : 'draw',
                  }
                : {
                      by: 'resources',
                      tick: sim.tick,
                      side: left[0] > left[1] ? 'host' : left[1] > left[0] ? 'guest' : 'draw',
                  };
            const lastTick = end?.tick ?? sim.tick;
            // Survival and engagement per type, over the placed soldiers.
            const soldiers = (side, type) => {
                let lived = 0,
                    engaged = 0,
                    firstHit = 0;
                for (const unit of placed.values())
                    if (unit.side === side && unit.type === type) {
                        lived += (unit.deathTick ?? lastTick) - startTick;
                        if (unit.firstHitTick !== null) {
                            engaged++;
                            firstHit += unit.firstHitTick - startTick;
                        }
                    }
                return { lived, engaged, firstHit };
            };
            const open = [{}, {}];
            for (const record of attack.values()) {
                open[record.side][record.type] ??= { attacks: 0, hits: 0 };
                open[record.side][record.type].attacks++;
                open[record.side][record.type].hits += record.hits;
            }
            const per100 = (value, spent) => (spent ? round((value * 100) / spent) : null);
            const byType = (side) =>
                Object.fromEntries(
                    sides[side].units.map((unit) => {
                        const type = unit.type,
                            hit = dealt[side][type] ?? 0,
                            got = taken[side][type] ?? 0,
                            alive = now[side].alive[type] ?? 0,
                            lost = round((unit.count - alive) * unit.each),
                            killed = round(killValue[side][type] ?? 0),
                            life = soldiers(side, type),
                            attackCount =
                                (attacks[side][type] ?? 0) + (open[side][type]?.attacks ?? 0),
                            hitCount = (hits[side][type] ?? 0) + (open[side][type]?.hits ?? 0),
                            appliedTotal = applied[side][type] ?? 0;
                        return [
                            type,
                            {
                                placed: unit.count,
                                alive,
                                spent: unit.spent,
                                dealt: hit,
                                dealtBuildings: dealtBuildings[side][type] ?? 0,
                                per100: per100(hit, unit.spent),
                                taken: got,
                                takenPer100: per100(got, unit.spent),
                                lifeSeconds: unit.count
                                    ? round(life.lived / unit.count / sim.tps)
                                    : null,
                                killValue: killed,
                                killPer100: per100(killed, unit.spent),
                                lost,
                                exchange: lost ? round(killed / lost) : null,
                                overkill: appliedTotal
                                    ? round((over[side][type] ?? 0) / appliedTotal)
                                    : null,
                                engaged: unit.count ? round(life.engaged / unit.count) : null,
                                firstHitSeconds: life.engaged
                                    ? round(life.firstHit / life.engaged / sim.tps)
                                    : null,
                                hitsPerAttack: attackCount ? round(hitCount / attackCount) : null,
                                knockbacks: knockbacks[side][type] ?? 0,
                                knockbacksPer100: per100(knockbacks[side][type] ?? 0, unit.spent),
                            },
                        ];
                    }),
                );
            return {
                mix: {
                    budget,
                    kinds,
                    pool: MIX_POOL,
                    winner: { ...winner, remaining: { host: left[0], guest: left[1] } },
                    sides: Object.fromEntries(
                        [0, 1].map((side) => [
                            ROLES[side],
                            { spent: sides[side].spent, units: byType(side) },
                        ]),
                    ),
                    // Knockbacks whose source was not a placed soldier or its lobbed ball.
                    otherKnockbacks: [knockbacks[0].other ?? 0, knockbacks[1].other ?? 0],
                    // Damage from types not placed (spawned by another unit, buildings).
                    other: [0, 1].map((side) =>
                        Object.fromEntries(
                            Object.entries(dealt[side]).filter(
                                ([type]) => !sides[side].units.some((unit) => unit.type === type),
                            ),
                        ),
                    ),
                },
            };
        };
        return matchScene(scene, params, sim, {
            zoom: 1.4,
            focus: () => center,
            beforeStep: () => {
                if (end) return;
                watchMotion();
                // Deaths the damage wrapper did not see (no applyDamage call): the tick they were first seen dead.
                for (const [id, unit] of placed)
                    if (unit.deathTick === null && !sim.unitById.get(id)?.alive)
                        unit.deathTick = sim.tick;
                const now = tally();
                if (!now[0].left || !now[1].left) end = { tick: sim.tick, sides: now };
            },
            extra: () => ({ ...coconutSpeeds(sim), ...state() }),
        });
    }

    return {
        /**
         * 진영마다 seed로 일반 병종 `kinds`개(없으면 seed가 3 또는 4)를 뽑아 같은 자원 `budget`(식량+기름, 카드 표시
         * 단위)을 똑같이 나눠 인원으로 바꾸고(카드 자원 ÷ 카드 인원), 섞어서 맵 가운데에서 맞부딪친다. 영웅·참깨는
         * 뺀다. 상태의 `mix`는 진영별 편성·병종별 남은 인원·준 피해(`dealt`, 자원 100당 `per100`)·받은 피해
         * (`taken`)·평균 생존 초(`lifeSeconds`)·처치한 적 자원(`killValue`)과 교환비(`exchange`)·넘친 피해 비율
         * (`overkill`)·피해를 준 병사 비율(`engaged`)과 첫 피해 초(`firstHitSeconds`)·공격 한 번에 맞힌 수
         * (`hitsPerAttack`)·넉백 수(`knockbacks`)·승자(전멸 `wipe` 또는 지금 남은 자원 비율 `resources`)다.
         * 예: `?debug=1&scene=mix-battle&map=standard&seed=1&budget=400&tick=1800`
         */
        // Frozen roster fixture; uses exactly the live battle renderer and never touches saves.
        'material-roster'(params) {
            const name = 'material-roster';
            const group = params.group ?? 'all';
            if (!['all', 'unit', 'building', 'landscape', 'creature'].includes(group))
                throw new Error('Invalid material roster group: ' + group);
            const sim = createMatchSim(name, params.map ?? 'small-field', params.seed ?? '1');
            const center = { x: sim.world.width * 0.5, y: sim.world.height * 0.5 };
            const units = params.id ? UNITS.filter((unit) => unit.id === params.id) : UNITS;
            const buildings = Object.keys(BuildingDefinition.all).filter(
                (id) => !params.id || id === params.id,
            );
            const fit = (count, columns, i, across, down, yOffset = 0) => ({
                x: center.x + ((i % columns) - (Math.min(count, columns) - 1) / 2) * across,
                y:
                    center.y +
                    (Math.floor(i / columns) - (Math.ceil(count / columns) - 1) / 2) * down +
                    yOffset,
            });
            if (group === 'all' || group === 'unit') {
                for (const [index, type] of units.entries()) {
                    const { x, y } = fit(
                        units.length,
                        7,
                        index,
                        130,
                        146,
                        group === 'all' ? -110 : 0,
                    );
                    const u = sim.spawnUnit(index % 2, type.id, x, y);
                    u.combat.moveRecoveryUntil = u.combat.cooldownUntil = Number.MAX_SAFE_INTEGER;
                }
            }
            if (group === 'all' || group === 'building') {
                for (const [index, type] of buildings.entries()) {
                    const { x, y } = fit(
                        buildings.length,
                        6,
                        index,
                        180,
                        180,
                        group === 'all' ? 420 : 0,
                    );
                    const form = BuildingDefinition.get(type);
                    const b = new Building({
                        id: 'material-review-' + type,
                        type,
                        side: index % 2,
                        x,
                        y,
                        maxHp: form.hp,
                        hp: Math.round(form.hp * 0.9),
                        decayStartTick: 0,
                    });
                    b.cooldownUntil = Number.MAX_SAFE_INTEGER;
                    sim.addBuilding(b);
                }
            }
            if (group === 'creature') {
                const creature = sim.spawnUnit(1, 'black-fog', center.x, center.y);
                creature.combat.moveRecoveryUntil = creature.combat.cooldownUntil =
                    Number.MAX_SAFE_INTEGER;
                if (params.id === 'small') creature.hp = Math.round(creature.maxHp * 0.42);
            }
            let focus = group === 'all' ? { x: center.x, y: center.y + 56 } : center;
            if (group === 'landscape' && params.paddy) {
                const descriptor = sim.snapshot().mapDescriptor;
                const themeId = params.theme ?? descriptor.theme;
                const theme = MAP_THEMES[themeId];
                if (!theme) throw new Error('Unknown field theme: ' + themeId);
                const seed = descriptor.topology + ':' + themeId;
                const look = LandscapeLayout.buildMapLook(
                    LandscapeLayout.mapGeometry({ ...descriptor, theme: themeId }),
                    theme,
                    seed,
                );
                const kind = params.paddy;
                const plots =
                    kind === 'home'
                        ? look.bases.map((base) => base.paddy)
                        : kind === 'basic' || kind === 'premium'
                          ? look.yards.filter((yard) => yard.resourceType === kind)
                          : look.paddies
                                .filter((field) => field.kind === kind)
                                .map((field) => ({
                                    x: (field.x0 + field.x1) / 2,
                                    y: (field.y0 + field.y1) / 2,
                                    rowsAcross: field.rowsAcross,
                                }));
                const distance = (plot) => Math.hypot(plot.x - center.x, plot.y - center.y);
                focus = plots.sort((a, b) => distance(a) - distance(b))[0];
                if (!focus) throw new Error('Paddy type is not present in this theme: ' + kind);
            } else if (group === 'landscape' && params.prop) {
                const descriptor = sim.snapshot().mapDescriptor;
                const themeId = params.theme ?? descriptor.theme;
                const theme = MAP_THEMES[themeId];
                const seed = descriptor.topology + ':' + themeId;
                const geometry = LandscapeLayout.mapGeometry({ ...descriptor, theme: themeId });
                const props = MapPropLayout.buildMapProps(
                    LandscapeLayout.buildMapLook(geometry, theme, seed),
                    theme,
                    BattlefieldProjection,
                    seed,
                );
                const distance = (prop) => Math.hypot(prop.x - center.x, prop.y - center.y);
                const target = props
                    .filter((prop) => prop.kind === params.prop)
                    .sort((a, b) => distance(a) - distance(b))[0];
                if (!target)
                    throw new Error('Decoration is not present in this theme: ' + params.prop);
                focus = { x: target.x, y: target.y - 35 };
            } else if (group === 'landscape' && params.map === 'causeway-flats') {
                focus = { x: 1247, y: 1542 };
            }
            const zoom =
                params.zoom === undefined
                    ? params.id
                        ? 2.65
                        : group === 'landscape'
                          ? 0.31
                          : group === 'all'
                            ? 0.92
                            : 1.17
                    : positive(name, 'zoom', params.zoom);
            return matchScene(name, params, sim, {
                zoom,
                focus: () => focus,
                extra: () => ({
                    materialRoster: group,
                    ...(params.paddy ? { paddy: params.paddy, focus } : {}),
                    simulatedUnits: sim.units.map((u) => u.type),
                }),
            });
        },
        'mix-battle': mixBattle,
        /**
         * 양쪽 걷는 병사 무리가 맵 가운데에서 맞부딪친다. 본진을 잇는 축 위 가운데 앞뒤 250에 진영마다 `units`명을
         * 사각형으로 세우고, `mix`(쉼표로 나눈 병종)를 차례로 채운다. 병사는 평소처럼 적 본진으로 걷는다.
         * 예: `?debug=1&scene=melee&map=artillery-basin&seed=1&units=150&mix=rice,pea&tick=100`
         */
        melee: (params) => melee('melee', params, 0),
        /**
         * melee에 더해 진영마다 코코넛 `coconuts`개가 자기 무리 뒤에서 적 쪽으로 굴러 들어간다(PR #327 재현 구성).
         * 예: `?debug=1&scene=coconut-melee&map=artillery-basin&seed=1&units=150&mix=rice,pea&coconuts=5&tick=300`
         */
        'coconut-melee': (params) =>
            melee('coconut-melee', params, integer('coconut-melee', 'coconuts', params.coconuts)),
        /**
         * `count`명의 `unit`이 아군 본진 앞에서 적 본진으로 행군한다(길찾기·아군 밀어내기).
         * 예: `?debug=1&scene=march&map=twin-gates&seed=1&unit=rice&count=60&tick=300`
         */
        march(params) {
            const scene = 'march';
            const sim = createMatchSim(scene, params.map, params.seed);
            const { host: base, dir } = SimScene.baseAxis(sim);
            const start = { x: base.x + dir.x * 300, y: base.y + dir.y * 300 };
            SimScene.placeBlock(
                sim,
                0,
                [unitType(scene, 'unit', params.unit)],
                integer(scene, 'count', params.count),
                start,
                dir,
            );
            const goal = sim.buildings.find((b) => b.id === 'base1');
            return matchScene(scene, params, sim, {
                zoom: 1.4,
                focus: followUnits(sim, start),
                // How far the column got: along the start direction (mean, front) and to the enemy base (nearest).
                extra: () => {
                    let sum = 0,
                        front = -Infinity,
                        nearest = Infinity,
                        alive = 0;
                    for (const u of sim.units) {
                        if (!u.alive || u.side !== 0) continue;
                        const along = (u.x - start.x) * dir.x + (u.y - start.y) * dir.y;
                        sum += along;
                        front = Math.max(front, along);
                        nearest = Math.min(nearest, Math.hypot(u.x - goal.x, u.y - goal.y));
                        alive++;
                    }
                    return {
                        march: {
                            meanProgress: alive ? Math.round((sum / alive) * 100) / 100 : 0,
                            frontProgress: Math.round(front * 100) / 100,
                            nearestToBase: Math.round(nearest * 100) / 100,
                        },
                    };
                },
            });
        },
        /**
         * `count`명의 `unit`을 (`x`,`y`)에 세운다(`line=N`이면 N 간격의 가로 한 줄). 평소처럼 적 본진으로 가고, `enemy`·`enemyCount`가 있으면 그 적
         * 무리가 적 본진 쪽 300(`gap`) 앞에 서고, `support`·`supportCount`는 그 뒤 100에 두 번째 적 무리를 세운다.
         * 나는 병종(민들레씨)은 상태의 `flight`에 이륙·착지·공중 피해·공중 밀림을 낸다. `outposts=1`이면 모든 점령 지점에 더 가까운 본진 쪽의 완성된 거점을 둔다
         * (검은콩 앞쪽 대포 탑승, 찹쌀 거점 포구 막기). `enemyLine=N`은 적을 N 간격 가로 한 줄로, `behind=1`은 적 무리를 아군 본진
         * 쪽에, `front`·`frontCount`는 아군 앞줄을 세운다. 불 뿜는 병종(고추)은 상태의 `breath`에 불줄기 기록을 낸다. 예:
         * `?debug=1&scene=unit&map=twin-gates&seed=1&unit=coconut&count=1&x=1400&y=2900&tick=150`
         * `upgrades=rice,millet`는 `unit` 편에 그 카드의 캠페인 병종 강화를 켜고(없으면 지금까지와 같은 경기), 상태의
         * `upgrade`가 강화가 한 일(막은 피격·남은 병사별 횟수·두 번째 충격·도약 착지 반경과 맞은 수·두 배로 들어간 첫 일격 수·
         * 굵은 가시·쏜 포탄 수·연쇄 돌진·껍질 파편·벽 반사·닿아서 터진 알·큰 자폭·전진 대포가 선 틱·한 번에 선
         * 아군 수·이어 던진 가시·불줄기 길이·부채 씨앗·번개 줄 수·착탄 충격·포구 붙기, createUpgradeProbe)을 낸다.
         */
        unit(params) {
            const scene = 'unit';
            const sim = createMatchSim(
                scene,
                params.map,
                params.seed,
                undefined,
                params.upgrades,
                params.blight,
                sporeSacDeclaration(scene, params),
                blightRootDeclaration(scene, params),
                blackCannonDeclaration(scene, params),
                fogArrivalDeclaration(scene, params),
                bossDeclaration(scene, params),
                // practice=<type>&practiceCount=N: the targets stand where the enemy block would (`gap` toward the
                // guest base from x, y).
                practiceDeclaration(scene, params, ({ guest }) => {
                    const x = integer(scene, 'x', params.x),
                        y = integer(scene, 'y', params.y),
                        gap = params.gap === undefined ? 300 : integer(scene, 'gap', params.gap),
                        length = Math.hypot(guest.x - x, guest.y - y);
                    return {
                        x: Math.round(x + ((guest.x - x) / length) * gap),
                        y: Math.round(y + ((guest.y - y) / length) * gap),
                    };
                }),
                sideGoalDeclaration(scene, params),
            );
            if (flag(scene, 'outposts', params.outposts)) completeOutposts(sim);
            // `bossNow=<hp>`: a field boss starts hurt, at that health of its whole (its retreat to a root).
            if (params.bossNow !== undefined)
                sim.units.find((unit) => unit.id === sim.blightBoss.unitId).hp = integer(
                    scene,
                    'bossNow',
                    params.bossNow,
                );
            const sac = createSporeSacProbe(scene, sim);
            const { guest } = SimScene.baseAxis(sim);
            const at = { x: integer(scene, 'x', params.x), y: integer(scene, 'y', params.y) };
            const length = Math.hypot(guest.x - at.x, guest.y - at.y);
            const dir = { x: (guest.x - at.x) / length, y: (guest.y - at.y) / length };
            const group = [unitType(scene, 'unit', params.unit)],
                count = integer(scene, 'count', params.count);
            // point=N: the soldiers stand in a ring (radius `ring`, default 160) around capture point N, so they
            // build its outpost (read `state().outposts`); `x`·`y` are then ignored for the block.
            if (params.point !== undefined) {
                const point = sim.capturePoints[integer(scene, 'point', params.point)];
                if (!point) throw new Error(`unit: point ${params.point} does not exist`);
                const radius =
                    params.ring === undefined ? 160 : integer(scene, 'ring', params.ring);
                for (let i = 0; i < count; i++) {
                    const angle = (i * Math.PI * 2) / count;
                    sim.spawnUnit(
                        0,
                        group[0],
                        point.x + Math.cos(angle) * radius,
                        point.y + Math.sin(angle) * radius,
                    );
                }
            }
            const depth =
                params.point !== undefined
                    ? 0
                    : params.line === undefined
                      ? SimScene.placeBlock(sim, 0, group, count, at, dir)
                      : placeLine(
                            sim,
                            0,
                            group[0],
                            count,
                            at,
                            dir,
                            integer(scene, 'line', params.line),
                        );
            // front=<type>&frontCount=N: a friendly block just in front of the first (a front line ahead of breathers).
            if (params.front !== undefined || params.frontCount !== undefined) {
                const types = [unitType(scene, 'front', params.front)],
                    frontCount = integer(scene, 'frontCount', params.frontCount),
                    columns = Math.ceil(Math.sqrt(frontCount)),
                    ahead =
                        (depth +
                            Math.ceil(frontCount / columns) * SimScene.blockSpacing(sim, types)) /
                        2;
                SimScene.placeBlock(
                    sim,
                    0,
                    types,
                    frontCount,
                    { x: at.x + dir.x * ahead, y: at.y + dir.y * ahead },
                    dir,
                );
            }
            // behind=1: the enemy blocks stand on the far side of the units, toward the friendly base.
            const toward = flag(scene, 'behind', params.behind) ? -1 : 1,
                gap = params.gap === undefined ? 300 : integer(scene, 'gap', params.gap),
                facing = { x: -dir.x * toward, y: -dir.y * toward };
            if (params.enemy !== undefined || params.enemyCount !== undefined) {
                const enemy = unitType(scene, 'enemy', params.enemy),
                    enemyCount = integer(scene, 'enemyCount', params.enemyCount),
                    center = { x: at.x + dir.x * gap * toward, y: at.y + dir.y * gap * toward };
                // enemyLine=N: the enemies stand in one row across, N apart (edge checks against still targets).
                if (params.enemyLine === undefined)
                    SimScene.placeBlock(sim, 1, [enemy], enemyCount, center, facing);
                else
                    placeLine(
                        sim,
                        1,
                        enemy,
                        enemyCount,
                        center,
                        facing,
                        integer(scene, 'enemyLine', params.enemyLine),
                    );
                // enemyIdle=1: the enemy block stands still and never attacks (an attack-rhythm target, `fight.swings`).
                if (flag(scene, 'enemyIdle', params.enemyIdle))
                    for (const unit of sim.units)
                        if (unit.side === 1)
                            unit.combat.moveRecoveryUntil = unit.combat.cooldownUntil =
                                Number.MAX_SAFE_INTEGER;
            }
            // support=<type>&supportCount=N: a second enemy block 100 behind the first (anti-air escorts behind a front).
            if (params.support !== undefined || params.supportCount !== undefined) {
                const behind = (gap + 100) * toward;
                SimScene.placeBlock(
                    sim,
                    1,
                    [unitType(scene, 'support', params.support)],
                    integer(scene, 'supportCount', params.supportCount),
                    { x: at.x + dir.x * behind, y: at.y + dir.y * behind },
                    facing,
                );
            }
            // shell=<type>: the host base fires one launch shell of that card (its payload's impact, splash and count)
            // at the enemy block, so the shell's landing knockback can be measured.
            if (params.shell !== undefined) {
                const type = unitType(scene, 'shell', params.shell),
                    payload = LaunchRules.grain(type),
                    gap = params.gap === undefined ? 300 : integer(scene, 'gap', params.gap),
                    base = sim.buildings.find((b) => b.id === 'base0'),
                    walk = UnitDefinition.get(params.enemy)?.speed || 0;
                // Lead the aim by how far the enemy block walks toward the host while the shell flies.
                let lead = 0;
                for (let k = 0; k < 3; k++) {
                    const ax = at.x + dir.x * (gap - lead),
                        ay = at.y + dir.y * (gap - lead);
                    lead =
                        (walk * Math.hypot(ax - base.x, ay - base.y)) /
                        LaunchRules.shellSpeed(type);
                }
                sim.fireLaunchShell({
                    side: 0,
                    cannonId: 'base0',
                    type,
                    mode: 'single',
                    shot: 0,
                    shots: 1,
                    power: 1,
                    holdMs: 0,
                    arcDistance: null,
                    x: at.x + dir.x * (gap - lead),
                    y: at.y + dir.y * (gap - lead),
                    count: payload.count,
                    impact: payload.impact,
                    splash: payload.splash,
                });
            }
            const probe = createKnockbackProbe(sim, flag(scene, 'trace', params.trace)),
                fight = createFightProbe(sim),
                flight = createFlightProbe(sim),
                rider = createRiderProbe(sim),
                outposts = createOutpostProbe(sim),
                breath = breathProbe(sim, [...new Set(sim.units.map((u) => u.type))]),
                chain = chainProbe(sim, [...new Set(sim.units.map((u) => u.type))]),
                upgrade = createUpgradeProbe(sim);
            return matchScene(scene, params, sim, {
                zoom: params.zoom === undefined ? 1.6 : positive(scene, 'zoom', params.zoom),
                focus: followUnits(sim, at),
                beforeStep: () => {
                    probe.observe();
                    fight.observe();
                    flight.observe();
                    rider.observe();
                    outposts.observe();
                    breath?.observe();
                    chain?.observe();
                    sac?.observe();
                },
                extra: () => ({
                    ...(sac ? { sporeSac: sac.state() } : {}),
                    knockback: probe.state(),
                    outside: probe.outside(),
                    fight: fight.state(),
                    flight: flight.state(),
                    rider: rider.state(),
                    outposts: outposts.state(),
                    upgrade: upgrade.state(),
                    enemySpread: spread(sim, 1),
                    ...(breath ? { breath: breath.state() } : {}),
                    ...(chain ? { chain: chain.state() } : {}),
                }),
            });
        },
        /**
         * 완성된 아군 거점 대포가 `unit` 한 발을 쏘아 착지시킨다. `cannons=2|3`이면 추가 대포도 사거리 안에
         * 세워 실제 일제 발사로 보낸다. 상태의 `deployment`에 첫 투입의 발사 대포와 착지 인원을 기록한다.
         * 착지점은 맵 가운데에서 본진 축의 옆으로
         * `across`(기본 400) 비킨 곳(가운데 점령 지점과 맵 가장자리를 피함)이고, 대포는 그 아군 본진 쪽
         * `distance`(기본 300)에 있다. `x`·`y`를 주면 그곳에 착지하고 대포는 그 아군 본진 쪽에 선다. 발사는 10틱이고
         * 그 한 발 값은 지갑에 채워 둔다. `enemy`·`enemyCount`가 있으면 그 적 무리가 착지점에 서 있다(난전 한가운데
         * 착지). `enemyX`·`enemyY`를 주면 그 적 무리는 그곳에 선다(나는 병종이 날아갈 거리). 카메라는 착지점에
         * `zoom`(기본 3)으로 고정하고 `follow=1`이면 대포에서 시작해 쏜 병종의 아군 무리를 부드럽게 따라간다. 상태의 `landing`은 첫 병사가 나온 틱과
         * 살아 있는 그 병종 아군 수, 그 무리의 퍼짐(`nearest`·`pair`·`radius`·`ahead`)이고, `flight`는 `unit`
         * 장면과 같은 나는 병종 기록이다. 예: `?debug=1&scene=launch&map=standard&seed=1&unit=chestnut&zoom=2&tick=20`,
         * 절벽 옆: `?debug=1&scene=launch&map=twin-gates&seed=1&unit=chestnut&zoom=2&x=820&y=1300&tick=30`.
         * 영웅이면 상태의 `hero`가 지금 처치 수·레벨(`growth`)과 레벨업 기록(`levelUps`),
         * 출격 슬롯 상태(`mode`·`landings`)·체력(`hp`)·레벨의 최대 체력·공격(`maxHp`·`atk`)·적 병력에 준 피해량별 수(`hits`)·막타 효과(`killEffects`)·패시브(`passive`)·주변 버프(`aura`)다.
         * `heroHp`를 주면 그 체력으로, `heroLevel`을 주면 그 레벨의 처치 수로 출격한다. `ally`·`allyCount`는 영웅이
         * 빠지는 자리(착지점에서 본진 쪽 120, 또는 `allyX`·`allyY`)의 아군 무리다. `recallMs`를 주면 그 시각에 영웅을 복귀시키고, 회수되면 같은 곳으로
         * 다시 쏜다. 예: `?debug=1&scene=launch&map=standard&seed=1&unit=watermelon&enemy=rice&enemyCount=30&zoom=2&tick=60`
         * `upgrades=pea`는 쏘는 편에 그 카드의 캠페인 병종 강화를 켜고 상태의 `upgrade`에 강화가 한 일을 낸다(`unit` 장면과 같음).
         */
        launch(params) {
            const scene = 'launch';
            const type = unitType(scene, 'unit', params.unit);
            const enemy =
                params.enemy === undefined ? undefined : unitType(scene, 'enemy', params.enemy);
            const decks = [[type], [enemy ?? type]],
                rules = GameRuleRuntime.resolveMatchRules({ presetId: params.map });
            const sim = stagedMatch(
                scene,
                integer(scene, 'seed', params.seed),
                rules,
                params.map,
                decks,
                {
                    upgrades: params.upgrades,
                    blight: params.blight,
                    sporeSacs: sporeSacDeclaration(scene, params),
                    fields: blightRootDeclaration(scene, params),
                    blackCannons: blackCannonDeclaration(scene, params),
                    fogArrivals: fogArrivalDeclaration(scene, params),
                },
            );
            const sac = createSporeSacProbe(scene, sim);
            const { host, center, dir } = SimScene.baseAxis(sim);
            const across =
                params.across === undefined ? 400 : integer(scene, 'across', params.across);
            const distance =
                params.distance === undefined ? 300 : integer(scene, 'distance', params.distance);
            // `x`·`y` name the landing point instead; the cannon then stands toward the friendly main base.
            const target =
                params.x === undefined && params.y === undefined
                    ? { x: center.x - dir.y * across, y: center.y + dir.x * across }
                    : { x: integer(scene, 'x', params.x), y: integer(scene, 'y', params.y) };
            const back =
                params.x === undefined
                    ? { x: -dir.x, y: -dir.y }
                    : {
                          x: (host.x - target.x) / Math.hypot(host.x - target.x, host.y - target.y),
                          y: (host.y - target.y) / Math.hypot(host.x - target.x, host.y - target.y),
                      };
            const cannon = SimScene.buildOutpost(
                sim,
                { id: 'launch', x: target.x + back.x * distance, y: target.y + back.y * distance },
                0,
            );
            const cannons =
                params.cannons === undefined ? 1 : integer(scene, 'cannons', params.cannons);
            if (cannons < 1 || cannons > LaunchRules.maxVolleyCannons)
                throw new Error(`launch needs cannons in 1..${LaunchRules.maxVolleyCannons}`);
            const angle = Math.atan2(back.y, back.x);
            for (let i = 1; i < cannons; i++) {
                const bearing = angle + (i === 1 ? -0.4 : 0.4);
                SimScene.buildOutpost(
                    sim,
                    {
                        id: `launch-${i}`,
                        x: target.x + Math.cos(bearing) * distance,
                        y: target.y + Math.sin(bearing) * distance,
                    },
                    0,
                );
            }
            const launchTick = 10;
            const deployedShells = new Map();
            let lastDeploymentTick = -1;
            const observeDeployment = () => {
                if (sim.tick === lastDeploymentTick) return;
                lastDeploymentTick = sim.tick;
                for (const event of sim.events) {
                    if (event.side !== 0) continue;
                    if (
                        event.type === 'launchFire' &&
                        !event.rider &&
                        (sim.tick === launchTick || event.shot > 0)
                    )
                        deployedShells.set(event.projectileId, {
                            cannonId: event.cannonId,
                            count: 0,
                        });
                    if (event.type === 'launchSplit' || event.type === 'launchRebound') {
                        const parent = deployedShells.get(event.projectileId);
                        if (parent)
                            for (const child of event.children)
                                deployedShells.set(child, { cannonId: parent.cannonId, count: 0 });
                    }
                    if (event.type === 'launchLand') {
                        const shell = deployedShells.get(event.projectileId);
                        if (shell) shell.count += event.count;
                    }
                }
            };
            const grain = LaunchRules.grain(type);
            sim.wallet[0] = Math.max(sim.wallet[0], grain.cost);
            sim.premiumWallet[0] = Math.max(sim.premiumWallet[0], grain.premiumCost || 0);
            const placeEnemies = () =>
                SimScene.placeBlock(
                    sim,
                    1,
                    [enemy],
                    integer(scene, 'enemyCount', params.enemyCount),
                    params.enemyX === undefined && params.enemyY === undefined
                        ? target
                        : {
                              x: integer(scene, 'enemyX', params.enemyX),
                              y: integer(scene, 'enemyY', params.enemyY),
                          },
                    { x: back.x, y: back.y },
                );
            if (enemy !== undefined) placeEnemies();
            // `enemyEveryMs`: the same enemy block comes again at that interval (a crowd that lasts, for the hero's
            // level-5 recharge, HeroUltimate).
            const enemyEvery =
                params.enemyEveryMs === undefined
                    ? null
                    : sim.time.ceilTicks(integer(scene, 'enemyEveryMs', params.enemyEveryMs));
            // `ally`·`allyCount`: a friendly block where the hero retreats to (120 back from the landing point toward
            // home, or `allyX`·`allyY`), for its ally aura (HeroAllyAura).
            if (params.ally !== undefined)
                SimScene.placeBlock(
                    sim,
                    0,
                    [unitType(scene, 'ally', params.ally)],
                    integer(scene, 'allyCount', params.allyCount),
                    params.allyX === undefined && params.allyY === undefined
                        ? { x: target.x + back.x * 120, y: target.y + back.y * 120 }
                        : {
                              x: integer(scene, 'allyX', params.allyX),
                              y: integer(scene, 'allyY', params.allyY),
                          },
                    { x: -back.x, y: -back.y },
                );
            // `heroLevel`: the hero waits at the cannons with the kills of that level (HeroGrowth) and comes out with it.
            if (params.heroLevel !== undefined) {
                const level = integer(scene, 'heroLevel', params.heroLevel);
                if (!LaunchRules.isHeroType(type) || level < 1 || level > HERO_LEVEL_KILLS.length)
                    throw new Error(
                        `${scene} 장면의 heroLevel은 영웅에만, 1~${HERO_LEVEL_KILLS.length}로 씁니다.`,
                    );
                sim.heroGrowth[0][type] = { kills: HERO_LEVEL_KILLS[level - 1], level };
            }
            // `heroHp`: the hero waits at the cannons with this much health and comes out with it (HeroDeployment).
            if (params.heroHp !== undefined) {
                if (!LaunchRules.isHeroType(type))
                    throw new Error(`${scene} 장면의 heroHp는 영웅에만 씁니다.`);
                sim.heroRecovery[0][type] = {
                    hp: integer(scene, 'heroHp', params.heroHp),
                    startedAtTick: null,
                };
            }
            SimScene.queueLaunch(sim, {
                tick: launchTick,
                seq: 1,
                side: 0,
                cannon,
                unitType: type,
                ...target,
            });
            const hero = LaunchRules.isHeroType(type) ? heroProbe(sim, type) : null;
            const recallTick =
                params.recallMs === undefined
                    ? null
                    : sim.time.ceilTicks(integer(scene, 'recallMs', params.recallMs));
            // The tick the first soldier of the shot came out (its launchLand event).
            let landTick = null;
            // How the squad stands: mean distance to the nearest and to every other soldier, the farthest
            // soldier from the squad's centre, and how far past the impact toward the enemy one went.
            const spreadOf = (squad) => {
                if (!squad.length) return {};
                const n = squad.length,
                    cx = squad.reduce((sum, u) => sum + u.x, 0) / n,
                    cy = squad.reduce((sum, u) => sum + u.y, 0) / n;
                let nearest = 0,
                    pair = 0,
                    radius = 0,
                    ahead = 0;
                for (const u of squad) {
                    let closest = Infinity;
                    for (const o of squad) {
                        if (o === u) continue;
                        const d = Math.hypot(o.x - u.x, o.y - u.y);
                        closest = Math.min(closest, d);
                        pair += d;
                    }
                    if (n > 1) nearest += closest;
                    radius = Math.max(radius, Math.hypot(u.x - cx, u.y - cy));
                    ahead = Math.max(
                        ahead,
                        -((u.x - target.x) * back.x + (u.y - target.y) * back.y),
                    );
                }
                const round = (v) => Math.round(v * 10) / 10;
                return {
                    nearest: round(nearest / n),
                    pair: round(n > 1 ? pair / (n * (n - 1)) : 0),
                    radius: round(radius),
                    ahead: round(ahead),
                };
            };
            const flight = createFlightProbe(sim),
                breath = breathProbe(sim, [type]),
                chain = chainProbe(sim, [type]),
                upgrade = createUpgradeProbe(sim);
            // follow=1: the camera eases toward the squad's centre on the clock (time constant FOLLOW_MS), so frames
            // drawn between ticks do not jump with the tick-rate centre.
            // It starts on the cannon, and holds there until the shot's first soldier is out.
            const squadCentre = followUnits(
                sim,
                { x: cannon.x, y: cannon.y },
                (u) => u.side === 0 && u.type === type,
            );
            let shown = null,
                shownAt = 0;
            const follow = () => {
                const goal = squadCentre(),
                    now = performance.now();
                if (!shown) shown = { x: goal.x, y: goal.y };
                else {
                    const k = 1 - Math.exp(-(now - shownAt) / FOLLOW_MS);
                    shown.x += (goal.x - shown.x) * k;
                    shown.y += (goal.y - shown.y) * k;
                }
                shownAt = now;
                return shown;
            };
            return matchScene(scene, params, sim, {
                zoom: params.zoom === undefined ? 3 : positive(scene, 'zoom', params.zoom),
                focus: flag(scene, 'follow', params.follow) ? follow : () => target,
                beforeStep: () => {
                    observeDeployment();
                    if (landTick === null && sim.events.some((e) => e.type === 'launchLand'))
                        landTick = sim.tick;
                    hero?.observe();
                    if (
                        enemy !== undefined &&
                        enemyEvery &&
                        sim.tick > 0 &&
                        sim.tick % enemyEvery === 0
                    )
                        placeEnemies();
                    // recallMs: the hero walks back, and is shot at the same point again once recovered.
                    const slot = sim.heroes[0][type];
                    if (
                        recallTick !== null &&
                        sim.tick + 1 === recallTick &&
                        slot?.mode === 'advance'
                    )
                        sim.queueCommand({
                            tick: sim.tick + 1,
                            seq: 2,
                            actor: 'host',
                            action: { type: 'TOGGLE_HERO', sortieId: slot.sortieId },
                        });
                    if (sim.events.some((e) => e.type === 'heroRecovered' && e.heroType === type))
                        SimScene.queueLaunch(sim, {
                            tick: sim.tick + 1,
                            seq: 3,
                            side: 0,
                            cannon,
                            unitType: type,
                            ...target,
                        });
                    flight.observe();
                    breath?.observe();
                    chain?.observe();
                    sac?.observe();
                },
                extra: () => {
                    observeDeployment();
                    const squad = sim.units.filter(
                        (u) => u.alive && u.side === 0 && u.type === type,
                    );
                    return {
                        ...(sac ? { sporeSac: sac.state() } : {}),
                        deployment: {
                            cannons,
                            shells: [...deployedShells.values()],
                            passengers: [...deployedShells.values()].reduce(
                                (total, shell) => total + shell.count,
                                0,
                            ),
                        },
                        landing: { tick: landTick, units: squad.length, ...spreadOf(squad) },
                        ...(hero ? { hero: hero.state() } : {}),
                        flight: flight.state(),
                        upgrade: upgrade.state(),
                        ...(breath ? { breath: breath.state() } : {}),
                        ...(chain ? { chain: chain.state() } : {}),
                    };
                },
            });
        },
        /**
         * 양쪽을 경기 AI(BotController)가 둔다. 덱은 둘 다 기본 덱(`deck`이 있으면 둘 다 그 카드들)이고, 한쪽 본진이
         * 무너지면 끝난다. 예: `?debug=1&scene=ai-match&map=standard&seed=7&tick=900`,
         * `host=idle`이면 호스트는 투입 명령을 내리지 않는다. `fixture`는 지정 지도에서 초기 위치를 놓는다.
         * 민들레씨 포함: `?debug=1&scene=ai-match&map=standard&seed=7&deck=watermelon,rice,pea,corn,popcorn,chestnut,sunflower-seed,dandelion&tick=6000`
         * `guestDeck`은 게스트 덱만 바꾸고, `heroAi=1`이면 양쪽 AI가 덱의 영웅도 쏘고 체력이 낮으면 회수한다(BotHero).
         * 상태 `heroes`는 진영별 영웅(`type`·`level`·`kills`·`dead`·발사 수 `sorties`), `trade`는 진영별 [처치 수, 잃은 병력].
         */
        'ai-match'(params) {
            const profile =
                params.profile === undefined
                    ? null
                    : SoloBotProfiles.soloBotProfile(params.profile);
            const fixture =
                params.fixture === undefined
                    ? null
                    : Object.hasOwn(AI_MATCH_FIXTURES, params.fixture)
                      ? AI_MATCH_FIXTURES[params.fixture]
                      : null;
            if (params.fixture !== undefined && !fixture)
                throw new Error('ai-match fixture가 올바르지 않습니다: ' + params.fixture);
            const map = params.map ?? fixture?.map;
            if (fixture && map !== fixture.map)
                throw new Error('ai-match fixture의 지도는 ' + fixture.map + '입니다.');
            if (params.host !== undefined && params.host !== 'idle')
                throw new Error('ai-match host에는 idle을 쓰거나 생략하세요.');
            const deck =
                params.deck === undefined ? LaunchRules.starterDeck : params.deck.split(',');
            const sim = StrategySim.createForMatch({
                seed: integer('ai-match', 'seed', params.seed),
                rules: GameRuleRuntime.resolveMatchRules({ presetId: map }),
                decks: [deck, profile?.deck ?? (params.guestDeck?.split(',') || deck)],
            });
            const setup = fixture ? prepareAiMatchFixture(sim, params.fixture, fixture) : null;
            const roles = params.host === 'idle' ? ['guest'] : ['host', 'guest'];
            const evidence = profile || setup ? createAiMatchEvidence(sim) : null;
            const heroAi = flag('ai-match', 'heroAi', params.heroAi);
            const heroRecord = [0, 1].map(() => ({
                type: null,
                level: 1,
                kills: 0,
                dead: false,
                sorties: 0,
            }));
            const observeHeroes = () => {
                for (const side of [0, 1])
                    for (const [type, slot] of Object.entries(sim.heroes[side])) {
                        const record = heroRecord[side],
                            growth =
                                sim.unitById.get(slot?.unitId)?.heroGrowth ??
                                sim.heroGrowth[side][type];
                        record.type = type;
                        if (growth) {
                            record.level = growth.level;
                            record.kills = growth.kills;
                        }
                        record.dead = slot?.mode === 'dead';
                    }
                for (const event of sim.events)
                    if (event.type === 'launchLand' && LaunchRules.isHeroType(event.unit))
                        heroRecord[event.side].sorties++;
            };
            const bots = attachBots(
                    sim,
                    roles,
                    { guest: profile?.id },
                    undefined,
                    heroAi || undefined,
                ),
                probe = createKnockbackProbe(sim, flag('ai-match', 'trace', params.trace)),
                flight = createFlightProbe(sim),
                rider = createRiderProbe(sim),
                outposts = createOutpostProbe(sim),
                ammo = createAmmoProbe(sim),
                breath = breathProbe(sim, sim.decks.flat()),
                chain = chainProbe(sim, sim.decks.flat());
            return matchScene('ai-match', params, sim, {
                zoom: 1,
                focus: () => setup?.focus ?? SimScene.battleFocus(sim),
                beforeStep: () => {
                    ammo.observe();
                    probe.observe();
                    flight.observe();
                    rider.observe();
                    outposts.observe();
                    breath?.observe();
                    chain?.observe();
                    evidence?.observe();
                    observeHeroes();
                    bots();
                },
                isComplete: () => sim.baseOutcome() !== null,
                extra: () => ({
                    winner: sim.baseOutcome(),
                    heroes: heroRecord,
                    trade: [0, 1].map((side) => [
                        sim.launchStats.kills[side],
                        sim.launchStats.kills[1 - side],
                    ]),
                    ...(setup ? { fixture: setup } : {}),
                    wallet: sim.wallet.slice(),
                    premiumWallet: sim.premiumWallet.slice(),
                    launches: sim.launchStats.launches.slice(),
                    ...(profile
                        ? {
                              profile: {
                                  id: profile.id,
                                  name: profile.name,
                                  deck: profile.deck,
                                  fired: bots.fired.guest,
                                  opening: bots.opening.guest,
                                  evidence: evidence.state(),
                                  operation: bots.roles.guest.operation?.status?.() ?? null,
                              },
                          }
                        : {}),
                    ...(!profile && evidence ? { evidence: evidence.state() } : {}),
                    ammo: ammo.state(),
                    knockback: probe.state(),
                    outside: probe.outside(),
                    flight: flight.state(),
                    rider: rider.state(),
                    outposts: outposts.state(),
                    ...(breath ? { breath: breath.state() } : {}),
                    ...(chain ? { chain: chain.state() } : {}),
                }),
            });
        },
        /**
         * 캠페인 스테이지 `stage`(campaign.js id)를 실제 경기와 같은 규칙(스테이지 맵·seed·양쪽 덱·임무)으로 연다.
         * 적은 경기 AI가 스테이지 발사 주기로 두고, 플레이어는 아무것도 하지 않는다. `player=bot`이면 플레이어 덱도
         * 경기 AI(기본 결정 간격)가 둔다. 상태의 `result`는 처음 정해진 승패와 그 틱, `fired`는 양쪽이 쏜 카드별 발사
         * 수, `points`는 점령 지점별 소유(0 플레이어, 1 적), `mission`은 캠페인 임무 상태다. 승패가 난 뒤에도 틱은
         * 계속 돈다. 예: `?debug=1&scene=campaign&stage=potato-uproot&tick=600`
         * `zoom`(기본 1)과 `follow=<병종>`(전투 대신 그 병종을 따라감, 예: `follow=black-fog`)은 보는 자리만 바꾼다.
         * `upgrades=rice,pea`는 플레이어 편에 그 카드의 병종 강화를 켠다(경기 시작 때 한 번 복사되는 값).
         * `difficulty=easy|normal|hard`(없으면 normal)와 `regionPlace=1|2|3`(그 고장이 몇 번째로 열렸는지, 없으면 고장 없음)은
         * 적 세기(`campaignPace`)를 정한다. 상태의 `pace`: 적용된 수입 배율 `applied`, 적 AI의 결정 간격 틱 `decisionTicks`(마지막으로
         * 정한 값), 경기 시작 때 양쪽 지갑 `startWallet`. 예: `?debug=1&scene=campaign&stage=potato-uproot&difficulty=hard&regionPlace=3&tick=100`
         */
        campaign(params) {
            const stage = CampaignCatalog.campaignStage(params.stage);
            if (!stage) throw new Error(`campaign needs a stage id: ${params.stage}`);
            if (params.player !== undefined && !['bot', 'practice'].includes(params.player))
                throw new Error(`campaign takes player=bot, practice or nothing: ${params.player}`);
            const rules = GameRuleRuntime.resolveMatchRules({ presetId: stage.map ?? 'standard' });
            const difficulty = params.difficulty ?? 'normal',
                place =
                    params.regionPlace === undefined
                        ? 0
                        : integer('campaign', 'regionPlace', params.regionPlace);
            const pace = CampaignPace.campaignPace(difficulty, place, stage.paceScale ?? 1);
            // practice=<type>&practiceCount=N: practice targets 300 from the player's main base toward the enemy's
            // (towers never aim at them: with `player=bot` the player's AI brings them down, without it nothing does).
            // sideGoal=<kind>[,value]: the stage's
            // side goal in place of its own.
            const practice = practiceDeclaration('campaign', params, ({ host, guest }) => {
                    const length = Math.hypot(guest.x - host.x, guest.y - host.y);
                    return {
                        x: Math.round(host.x + ((guest.x - host.x) / length) * 300),
                        y: Math.round(host.y + ((guest.y - host.y) / length) * 300),
                    };
                }),
                sideGoal = sideGoalDeclaration('campaign', params);
            rules.campaign = stage;
            rules.campaign = CampaignPace.stageRules(
                {
                    ...stage,
                    ...(flag('campaign', 'blight', params.blight) && { blight: true }),
                    ...(practice && {
                        practice: practice(stage.deck, spawnsOf(rules, stage.seed)),
                    }),
                    ...(sideGoal && { sideGoal }),
                },
                pace,
            );
            const upgrades = params.upgrades === undefined ? [] : params.upgrades.split(',');
            const sim = StrategySim.createForMatch({
                seed: stage.seed,
                rules,
                decks: [stage.deck, stage.enemyDeck],
                campaignUpgrades: [upgrades, []],
            });
            const startWallet = sim.wallet.slice();
            // player=practice: the player's AI plays the stage's practice only and then does nothing.
            const bots = attachBots(
                    sim,
                    params.player ? ['host', 'guest'] : ['guest'],
                    {},
                    (role, snapshot) =>
                        role !== 'host' ||
                        params.player !== 'practice' ||
                        snapshot.campaignPractice?.doneTick === null,
                ),
                ammo = createAmmoProbe(sim);
            let result = null;
            const step = sim.step.bind(sim);
            sim.step = () => {
                const winner = step();
                if (winner && !result) result = { winner, tick: sim.tick };
                return winner;
            };
            // follow=<type>: the camera stays on that kind of soldier instead of the battle (where it was last seen).
            const follow =
                params.follow &&
                followUnits(sim, SimScene.battleFocus(sim), (unit) => unit.type === params.follow);
            // look=<x>,<y>: the camera stays on that place.
            const look = params.look?.split(',').map(Number);
            if (look && !(look.length === 2 && look.every(Number.isFinite)))
                throw new Error(`campaign needs look=<x>,<y>: ${params.look}`);
            return matchScene('campaign', params, sim, {
                zoom: params.zoom === undefined ? 1 : positive('campaign', 'zoom', params.zoom),
                focus: look
                    ? () => ({ x: look[0], y: look[1] })
                    : follow || (() => SimScene.battleFocus(sim)),
                beforeStep: () => {
                    ammo.observe();
                    bots();
                },
                extra: () => ({
                    stage: stage.id,
                    map: sim.mapDescriptor.topology,
                    pace: {
                        difficulty,
                        regionPlace: place,
                        applied: sim.rules.campaign.pace ?? NEUTRAL_PACE,
                        decisionTicks: bots.roles.guest?.decisionIntervalTicks ?? null,
                        startWallet,
                    },
                    result,
                    fired: bots.fired,
                    ammo: ammo.state(),
                    launches: sim.launchStats.launches.slice(),
                    wallet: sim.wallet.slice(),
                    premiumWallet: sim.premiumWallet.slice(),
                    points: Object.fromEntries(
                        sim.capturePoints.map((p) => [
                            p.id,
                            [p.owner, Math.round(p.x), Math.round(p.y), p.resourceType],
                        ]),
                    ),
                    mission: sim.campaignMission && {
                        phase: sim.campaignMission.phase,
                        waveIndex: sim.campaignMission.waveIndex,
                        endTick: sim.campaignMission.endTick,
                        lostPoint: sim.campaignMission.lostPoint,
                        clock: CampaignMission.clock(sim),
                        nextWaveTick: sim.campaignMission.nextWaveTick,
                    },
                }),
            });
        },
        /**
         * 깜부기 감염 표시(src/render/blight-look.js)를 한 화면에서 본다. 병종(`mix`, 기본 쌀·콩·밤·호두·옥수수·
         * 민들레씨)을 세 줄로 세운다: 깨끗함(장면을 열 때 해방) / 감염 / 감염됐다가 `freeAtMs`(없으면 안 함)에 해방.
         * 그 아래에 감염·깨끗함이 섞인 무리 20명을 둔다. 전부 적 진영이고(감염은 진영 표시와 별개) 제자리에 서 있다.
         * `zoom`(기본 1.6), `focusY`(카메라를 아래로 옮길 월드 거리), `across`(본진 축에서 옆으로 옮길 거리).
         * 예: `?debug=1&scene=blight-look&zoom=3&focusY=20&freeAtMs=1000&tick=13`
         */
        'blight-look'(params) {
            const scene = 'blight-look';
            const sim = createMatchSim(
                scene,
                params.map ?? 'standard',
                params.seed ?? '1',
                undefined,
                undefined,
                '1',
            );
            const { center, dir } = SimScene.baseAxis(sim);
            const types = (params.mix ?? 'rice,pea,chestnut,walnut,corn,dandelion')
                .split(',')
                .map((type) => unitType(scene, 'mix', type));
            const across = params.across === undefined ? -420 : Number(params.across);
            const at = { x: center.x - dir.y * across + 90, y: center.y + dir.x * across + 70 };
            // A slot as wide as the body, so a large one (walnut, a hero) does not cover its neighbours.
            const widths = types.map((type) => Math.max(34, sim.unitRadius(type) * 2 + 22)),
                total = widths.reduce((sum, width) => sum + width, 0),
                gapY = 132;
            const lastRow = new Set();
            for (let row = 0; row < 3; row++) {
                let x = at.x - total / 2;
                types.forEach((type, column) => {
                    const unit = sim.spawnUnit(
                        1,
                        type,
                        x + widths[column] / 2,
                        at.y + (row - 1.6) * gapY,
                    );
                    x += widths[column];
                    if (!row) Blight.free(sim, unit);
                    if (row === 2) lastRow.add(unit.id);
                });
            }
            // The crowd: 20 soldiers, half of them blighted and mixed in.
            const crowd = ['rice', 'pea', 'rice', 'pea', 'chestnut'];
            for (let i = 0; i < 20; i++) {
                const column = i % 7,
                    line = Math.floor(i / 7);
                const unit = sim.spawnUnit(
                    1,
                    crowd[i % crowd.length],
                    at.x + (column - 3) * 30 + (line % 2) * 14,
                    at.y + 1.95 * gapY + line * 26,
                );
                if ((i * 7 + 3) % 20 >= 10) Blight.free(sim, unit);
            }
            // Everyone stands still and never attacks, so the layout holds.
            for (const unit of sim.units)
                unit.combat.moveRecoveryUntil = unit.combat.cooldownUntil = Number.MAX_SAFE_INTEGER;
            const focus = { x: at.x - 4, y: at.y + (params.focusY ? Number(params.focusY) : 0) };
            const stage = openStage(params.fog, undefined, params.theme);
            const camera = () =>
                SimScene.centerCamera(
                    stage.renderer,
                    focus.x,
                    focus.y,
                    sim.world.terrain.surfaces.heightAt(focus.x, focus.y),
                );
            stage.renderer.replayZoom =
                params.zoom === undefined ? 1.6 : positive(scene, 'zoom', params.zoom);
            return host(
                stage,
                scene,
                params,
                (advanceTick, onError) =>
                    new SimScene({
                        renderer: stage.renderer,
                        createScenario,
                        FramePresentationView,
                        sim,
                        seed: sim.seed,
                        endTick: Number.MAX_SAFE_INTEGER,
                        loop: false,
                        advanceTick,
                        start: camera,
                        render: camera,
                        onError,
                    }),
                undefined,
                (unit) => lastRow.has(unit.id),
            );
        },
        /**
         * 볼링공 물리(src/sim/capabilities/bowling-ball.js). 던지는 병사 없이 (`x`, `y`)에서 아군 공을 `throwAtMs`(기본
         * 500)에 던진다. `size=ball|giant`, 방향은 `toX`·`toY`(그 점을 향해)와 `spin`(-1~1, 양수는 화면에서 시계 방향으로
         * 휨), `auto=1`이면 방향·훅을 BowlingAim이 고른다. `throws=N`·`everyMs`는 같은 투구를 N번. `roller=<구르는 병종>`이면
         * 공 대신 그 자리에 그 아군 병사를 `toX`·`toY` 쪽으로 세운다(같은 화면에서 비교, 상태 `knockback`). `block`은
         * `<병종>,<수>,<x>,<y>`를 `;`로 이은 병사 무리(적), `ally`는 같은 꼴의 아군 무리, `enemyIdle=1`이면 적이 서 있기만
         * 함. `look=<x>,<y>`(기본 던지는 자리)·`follow=1`(첫 공을 따라감)·`zoom`(기본 1.6). 상태의 `bowling`은
         * createBowlingProbe 설명. 예: `?debug=1&scene=bowling&map=standard&seed=1&x=1400&y=3000&toX=1400&toY=2500&spin=1&tick=20`
         */
        bowling(params) {
            const scene = 'bowling';
            const sim = createMatchSim(scene, params.map, params.seed);
            const { dir } = SimScene.baseAxis(sim);
            const number = (name, text) => {
                if (!/^-?(\d+|\d*\.\d+)$/.test(text ?? ''))
                    throw new Error(`${scene} needs a number ${name}: ${text}`);
                return Number(text);
            };
            const at = { x: number('x', params.x), y: number('y', params.y) };
            const groups = (name, text, side, facing) => {
                for (const group of text === undefined ? [] : String(text).split(';')) {
                    const [type, count, x, y] = group.split(',');
                    SimScene.placeBlock(
                        sim,
                        side,
                        [unitType(scene, name, type)],
                        integer(scene, name, count),
                        { x: number(name, x), y: number(name, y) },
                        facing,
                    );
                }
            };
            groups('block', params.block, 1, { x: -dir.x, y: -dir.y });
            groups('ally', params.ally, 0, dir);
            if (flag(scene, 'enemyIdle', params.enemyIdle))
                for (const unit of sim.units)
                    if (unit.side === 1)
                        unit.combat.moveRecoveryUntil = unit.combat.cooldownUntil =
                            Number.MAX_SAFE_INTEGER;
            const size = params.size ?? 'ball';
            if (size !== 'ball' && size !== 'giant')
                throw new Error(`${scene} takes size=ball|giant: ${size}`);
            const kind = size === 'giant' ? 'melonGiant' : 'melon',
                auto = flag(scene, 'auto', params.auto),
                first = sim.time.ceilTicks(
                    params.throwAtMs === undefined
                        ? 500
                        : integer(scene, 'throwAtMs', params.throwAtMs),
                ),
                count = params.throws === undefined ? 1 : integer(scene, 'throws', params.throws),
                every =
                    count > 1 ? sim.time.ceilTicks(integer(scene, 'everyMs', params.everyMs)) : 0;
            // roller=<rolling unit>: that ally instead of the ball, to compare the two knockbacks.
            const roller =
                params.roller === undefined ? null : unitType(scene, 'roller', params.roller);
            if (roller && !UnitDefinition.get(roller).rolling)
                throw new Error(`${scene} needs a rolling unit for roller: ${roller}`);
            const to = auto ? null : { x: number('toX', params.toX), y: number('toY', params.toY) },
                spin = auto || roller ? null : number('spin', params.spin);
            const probe = createBowlingProbe(sim),
                knockback = createKnockbackProbe(sim);
            let thrown = 0;
            const beforeStep = () => {
                probe.observe();
                knockback.observe();
                if (thrown >= count || sim.tick + 1 !== first + thrown * every) return;
                thrown++;
                if (roller) {
                    RollingBody.aim(
                        sim.spawnUnit(0, roller, at.x, at.y),
                        (to.x - at.x) / Math.hypot(to.x - at.x, to.y - at.y),
                        (to.y - at.y) / Math.hypot(to.x - at.x, to.y - at.y),
                    );
                    return;
                }
                const throwing = {
                    kind,
                    side: 0,
                    sourceType: 'melon-ball',
                    x: at.x,
                    y: at.y,
                };
                if (!auto) {
                    BowlingBall.throw(sim, { ...throwing, dx: to.x - at.x, dy: to.y - at.y, spin });
                    return;
                }
                const { choice } = BowlingAim.throwBest(sim, {
                    ...throwing,
                    fallbackX: dir.x,
                    fallbackY: dir.y,
                });
                probe.choices.push({
                    predicted: choice.score,
                    candidates: choice.candidates,
                    targets: choice.targets,
                    spin: choice.spin,
                });
            };
            const look =
                params.look === undefined
                    ? at
                    : (() => {
                          const [x, y] = String(params.look).split(',');
                          return { x: number('look', x), y: number('look', y) };
                      })();
            let shown = look,
                shownAt = null;
            const follow = () => {
                const ball = sim.bowling?.balls[0],
                    now = performance.now();
                if (ball && shownAt !== null) {
                    const k = 1 - Math.exp(-(now - shownAt) / FOLLOW_MS);
                    shown = {
                        x: shown.x + (ball.x - shown.x) * k,
                        y: shown.y + (ball.y - shown.y) * k,
                    };
                }
                shownAt = now;
                return shown;
            };
            return matchScene(scene, params, sim, {
                zoom: params.zoom === undefined ? 1.6 : positive(scene, 'zoom', params.zoom),
                focus: flag(scene, 'follow', params.follow) ? follow : () => look,
                beforeStep,
                extra: () => {
                    probe.observe();
                    return { bowling: probe.state(), knockback: knockback.state() };
                },
            });
        },
        /**
         * 타이틀 뒤 전투(src/ui/title-scenes.js)를 반복한다. 장면은 틱 1~42, 43~72, 73~102이고 굴러가는 코코넛
         * 속도(`coconuts`)를 함께 낸다. 예: `?debug=1&scene=title&tick=50`
         */
        title(params) {
            const stage = openStage(undefined, undefined, params.theme);
            return host(
                stage,
                'title',
                params,
                (advanceTick, onError) =>
                    TitleSceneDirection.prepareTitleScenes({
                        renderer: stage.renderer,
                        createScenario,
                        FramePresentationView,
                        advanceTick,
                        onError,
                    }),
                coconutSpeeds,
            );
        },
        /**
         * 카드 시연(src/ui/unit-showcase.js)을 그대로 연다. 시연처럼 끝나면 처음부터 다시 돈다.
         * 예: `?debug=1&scene=card&unit=coconut&tick=60`
         */
        card(params) {
            const type = params.unit;
            const stage = openStage(undefined, undefined, params.theme);
            return host(stage, 'card', params, (advanceTick, onError) =>
                UnitShowcase.prepareUnitShowcase({
                    renderer: stage.renderer,
                    createScenario,
                    FramePresentationView,
                    unitType: type,
                    advanceTick,
                    onError,
                }),
            );
        },
    };
}
