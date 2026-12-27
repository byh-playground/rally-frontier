import { BotController } from '../ai/bot-controller.js';
import { GameRuleRuntime } from '../core/game-rules.js';
import { UnitDefinition } from '../definitions/units.js';
import { StableSerializationUtil } from '../net/lobby-codec.js';
import { BlightBoss } from '../sim/blight-boss.js';
import { CampaignMission } from '../sim/campaign-mission.js';
import { CampaignPractice } from '../sim/campaign-practice.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { MapGeneration } from '../sim/map-generation.js';
import { SideGoal } from '../sim/side-goal.js';
import { StrategySim } from '../sim/strategy-sim.js';
import { SimScene } from '../ui/sim-scene.js';

export class ScenarioParameters {
    static integer(scene, name, text) {
        if (!/^\d+$/.test(text ?? ''))
            throw new Error(`${scene} needs an integer ${name}: ${text}`);
        return Number(text);
    }
    // A positive number such as 1.6 or 0.25 (a camera zoom below 1 shows more of the map).
    static positive(scene, name, text) {
        if (!/^(\d+|\d*\.\d+)$/.test(text ?? '') || !(Number(text) > 0))
            throw new Error(`${scene} needs a positive number ${name}: ${text}`);
        return Number(text);
    }

    static unitType(scene, name, text) {
        if (!UnitDefinition.get(text))
            throw new Error(`${scene} needs a unit type for ${name}: ${text}`);
        return text;
    }

    static flag(scene, name, text) {
        if (text !== undefined && text !== '1')
            throw new Error(`${scene} takes ${name}=1 or nothing: ${text}`);
        return text === '1';
    }
}

export class MissionScenario {
    // A match on one of the PvP maps (game-rules.js presets), with both sides' decks at the starter deck, or both at
    // `deck` (comma-separated cards, LaunchRules.normalizeDeck checks it). `upgrades` and `blight` (see stagedMatch) turn
    // on the host side's campaign upgrades and the guest side's blight; `sporeSacs` is the stage's spore sac declaration,
    // `fields` its blight roots (blightRootDeclaration), `blackCannons` and `fogArrivals` its black cannons and fog
    // arrivals (blackCannonDeclaration, fogArrivalDeclaration) and `boss` its boss (bossDeclaration): the guest deck then carries the boss as its hero.
    // `practice` is the stage's practice (practiceDeclaration, a function of the host deck and the map's spawns) and
    // `sideGoal` its side goal (sideGoalDeclaration).
    static createMatchSim(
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
        return MissionScenario.stagedMatch(
            scene,
            ScenarioParameters.integer(scene, 'seed', seed),
            rules,
            map,
            [cards, guest],
            {
                upgrades,
                blight,
                sporeSacs,
                fields,
                blackCannons,
                fogArrivals,
                boss,
                practice: practice?.(
                    cards,
                    MissionScenario.spawnsOf(
                        rules,
                        ScenarioParameters.integer(scene, 'seed', seed),
                    ),
                ),
                sideGoal,
            },
        );
    }
    // The map's { host, guest } spawns for these rules and seed, before the match is made.
    static spawnsOf(rules, seed) {
        return MapGeneration.generateMapDescriptor({
            rules,
            seed,
            roundNumber: rules.roundNumber || 1,
        }).spawns;
    }
    // `practice=<type>&practiceCount=N`: the stage's practice (CampaignPractice) with N `type` soldiers as its targets,
    // standing in a square block around `place(spawns)` (the map's { host, guest } spawns), the host deck's first card
    // as its card. Returns a function of (host deck, spawns) that makes the declaration, or undefined without `practice`.
    static practiceDeclaration(scene, params, place) {
        if (params.practice === undefined) return undefined;
        const type = ScenarioParameters.unitType(scene, 'practice', params.practice),
            count = ScenarioParameters.integer(scene, 'practiceCount', params.practiceCount);
        return (deck, spawns) => ({
            card: deck[0],
            cue: '디버그 익히기: 표적을 모두 쓰러뜨려요',
            targets: [{ type, ...place(spawns), count, columns: Math.ceil(Math.sqrt(count)) }],
        });
    }
    // `sideGoal=<kind>[,<value>]`: the stage's side goal (SideGoal). The value is `count` of freeCaptives, `ms` of
    // withinMs and `hpRatio` of keepAlive (the main base), e.g. `sideGoal=freeCaptives`, `sideGoal=freeCaptives,6`,
    // `sideGoal=breakRoots`, `sideGoal=withinMs,60000`, `sideGoal=keepAlive,0.9`, `sideGoal=lossesAtMost,10`. Returns that declaration, or undefined.
    static sideGoalDeclaration(scene, params) {
        if (params.sideGoal === undefined) return undefined;
        const [kind, value] = String(params.sideGoal).split(','),
            number = () => ScenarioParameters.positive(scene, 'sideGoal', value);
        if (kind === 'freeCaptives')
            return {
                kind,
                ...(value !== undefined && {
                    count: ScenarioParameters.integer(scene, 'sideGoal', value),
                }),
            };
        if (kind === 'breakRoots') return { kind };
        if (kind === 'withinMs') return { kind, ms: number() };
        if (kind === 'lossesAtMost')
            return { kind, count: ScenarioParameters.integer(scene, 'sideGoal', value) };
        if (kind === 'keepAlive') return { kind, hpRatio: number() };
        throw new Error(
            `${scene} takes sideGoal=<${SideGoal.KINDS.join('|')}>[,value]: ${params.sideGoal}`,
        );
    }
    // The practice and the side goal (every scene with one): `practice` is the tick it ended (null while it runs), the
    // targets still standing and the mission's clock now (CampaignMission.clock); `sideGoal` is the goal with its status
    // ('open', 'met', 'missed'), the tick it stopped being open and its progress (SideGoal.view).
    static missionDevicesState(sim) {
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
    static bossDeclaration(scene, params) {
        if (params.boss === undefined) return undefined;
        const type = ScenarioParameters.unitType(scene, 'boss', params.boss);
        const field = BlightBoss.field(type);
        if (!field && !LaunchRules.isHeroType(type))
            throw new Error(`${scene} needs a hero or a field boss for boss: ${type}`);
        const x = ScenarioParameters.integer(scene, 'bossX', params.bossX),
            y = ScenarioParameters.integer(scene, 'bossY', params.bossY);
        return {
            type,
            ...(!field && {
                level:
                    params.bossLevel === undefined
                        ? 5
                        : ScenarioParameters.integer(scene, 'bossLevel', params.bossLevel),
            }),
            x,
            y,
            ...(field &&
                params.bossHp !== undefined && {
                    hp: ScenarioParameters.integer(scene, 'bossHp', params.bossHp),
                }),
            ...(params.escort !== undefined && {
                escorts: [
                    {
                        type: ScenarioParameters.unitType(scene, 'escort', params.escort),
                        x,
                        y: y - 120,
                        count: ScenarioParameters.integer(scene, 'escortCount', params.escortCount),
                    },
                ],
            }),
        };
    }
    // `blackCannon=<x>,<y>` (several: `<x>,<y>;<x>,<y>`), in the `unit` and `launch` scenes with `blight=1`: black
    // cannons as a stage's `blackCannons` declaration (BlackCannon) at those sites, each site a direction of its own: the
    // enemy main base raises them from the start, `cannonMax` (default 2, at most the number of sites) at once, each
    // landing announced `cannonWarnMs` (default 3000) ahead and each cannon firing `cannonCount` (default 8)
    // `cannonUnit` (default rice) every `cannonEveryMs` (default 8000). Returns that declaration, or undefined without
    // `blackCannon`.
    static blackCannonDeclaration(scene, params) {
        if (params.blackCannon === undefined) return undefined;
        const number = (name, fallback) =>
            params[name] === undefined
                ? fallback
                : ScenarioParameters.integer(scene, name, params[name]);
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
                            : ScenarioParameters.unitType(scene, 'cannonUnit', params.cannonUnit),
                    count: number('cannonCount', 8),
                },
            ],
            sites: places.map((site, i) => {
                const place = /^(\d+),(\d+)$/.exec(site);
                if (!place)
                    throw new Error(
                        `${scene} needs blackCannon=<x>,<y>[;...]: ${params.blackCannon}`,
                    );
                return { x: Number(place[1]), y: Number(place[2]), way: String(i) };
            }),
        };
    }
    // `fogAt=<x>,<y>` (the same scenes, with `blight=1`): one black fog's announced arrival there, `fogMs` (default
    // 10000) with a `fogWarnMs` (default 5000) warning (FogArrival). Returns that declaration, or undefined.
    static fogArrivalDeclaration(scene, params) {
        if (params.fogAt === undefined) return undefined;
        const place = /^(\d+),(\d+)$/.exec(params.fogAt);
        if (!place) throw new Error(`${scene} needs fogAt=<x>,<y>: ${params.fogAt}`);
        const number = (name, fallback) =>
            params[name] === undefined
                ? fallback
                : ScenarioParameters.integer(scene, name, params[name]);
        return [
            {
                atMs: number('fogMs', 10_000),
                warnMs: number('fogWarnMs', 5000),
                formation: {
                    type: 'black-fog',
                    x: Number(place[1]),
                    y: Number(place[2]),
                    count: 1,
                },
            },
        ];
    }
    // `root=<x>,<y>` (several: `root=<x>,<y>;<x>,<y>`), in the `unit` and `launch` scenes with `blight=1`: the stage's
    // blight roots, as its `blightRoots` declaration (BlightField). Returns that declaration, or undefined without `root`.
    static blightRootDeclaration(scene, params) {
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
    // `sac=<x>,<y>&captive=<type>&captiveCount=N` (the `unit` and `launch` scenes, with `blight=1`): one spore sac at
    // (x, y) with N blighted soldiers of that type bound to it, as a stage's `sporeSacs` declaration (SporeSac). Returns
    // that declaration, or undefined without `sac`.
    static sporeSacDeclaration(scene, params) {
        if (params.sac === undefined) return undefined;
        const place = /^(\d+),(\d+)$/.exec(params.sac);
        if (!place) throw new Error(`${scene} needs sac=<x>,<y>: ${params.sac}`);
        return [
            {
                x: Number(place[1]),
                y: Number(place[2]),
                captives: [
                    {
                        type: ScenarioParameters.unitType(scene, 'captive', params.captive),
                        count: ScenarioParameters.integer(
                            scene,
                            'captiveCount',
                            params.captiveCount,
                        ),
                    },
                ],
            },
        ];
    }
    // `upgrades=rice,pea`: the host side's campaign upgrades for those cards (CampaignUpgrades). `blight=1`: every unit
    // created for the guest side is blighted (Blight, as a campaign stage's `blight: true`). Only a campaign match may
    // carry either, so the match then runs as a bare campaign stage on the same map: no outposts, no mission, the same
    // decks. Without both parameters a scene keeps its plain match, tick for tick.
    static stagedMatch(
        scene,
        seed,
        rules,
        map,
        decks,
        {
            upgrades,
            blight,
            sporeSacs,
            fields,
            blackCannons,
            fogArrivals,
            boss,
            practice,
            sideGoal,
        },
    ) {
        const blighted = ScenarioParameters.flag(scene, 'blight', blight);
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
    // Every neutral site gets a completed outpost of the side whose main base is nearer.
    static completeOutposts(sim) {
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
    // One row of `count` units across `dir`, `spacing` apart. Returns the row's depth along `dir` (as placeBlock).
    static placeLine(sim, side, type, count, center, dir, spacing) {
        for (let i = 0; i < count; i++) {
            const across = (i - (count - 1) / 2) * spacing;
            const unit = sim.spawnUnit(
                side,
                type,
                center.x - dir.y * across,
                center.y + dir.x * across,
            );
            unit.aimRollingBody?.(dir.x, dir.y);
            unit.aimBreath?.(dir.x, dir.y);
        }
        return SimScene.blockSpacing(sim, [type]);
    }
}

export class ScenarioBots {
    // The match AI plays the given sides through the session surface BotController reads (as in the Worker host);
    // what it decides on a tick's state runs on the next tick. `fired[role]` counts each side's launched cards.
    // `plays(role, snapshot)`: whether that side's AI decides on this tick (every tick without it). `heroes` true makes
    // both play their deck's hero (BotHero).
    static attachBots(sim, roles = ['host', 'guest'], profiles = {}, plays = () => true, heroes) {
        return new ScenarioBotMatch(sim, roles, profiles, plays, heroes);
    }
    // Keep the map and all gameplay rules. Only the initial positions, capture points and guest's oil differ.
    static prepareAiMatchFixture(sim, name, fixture) {
        const [x, y] = fixture.cannon;
        const cannon = SimScene.buildOutpost(sim, { id: 'fixture-cannon', x, y }, 1);
        if (fixture.relayRear) {
            const [rearX, rearY] = fixture.relayRear;
            SimScene.buildOutpost(sim, { id: 'fixture-rear', x: rearX, y: rearY }, 1);
        }
        const target = sim.capturePoints.find((point) => point.id === fixture.target);
        if (target && name !== 'empty-outpost') SimScene.buildOutpost(sim, target, 0);
        for (const point of sim.capturePoints)
            if (!point.fixed && point !== target) point.disable();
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
        const focus =
            target ?? (fixture.guard ? { x: fixture.guard[0], y: fixture.guard[1] } : cannon);
        return { name, focus, cannon: cannon.id, target: target?.id ?? null };
    }
}

export const AI_MATCH_FIXTURES = Object.freeze({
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

class ScenarioBotSession {
    #match;
    disposed = false;
    simEnded = false;
    netcodeSession = null;
    lastCommandTicket = null;
    constructor(role, sim, match) {
        this.role = role;
        this.sim = sim;
        this.#match = match;
    }
    getPendingCommandTickets() {
        return [];
    }
    command(action) {
        const sequence = this.#match.submit(this.role, action);
        this.lastCommandTicket = {
            actor: this.role,
            key: StableSerializationUtil.stableStringify(action),
            sequence,
        };
        return true;
    }
}

class ScenarioBotMatch {
    #sequence = 0;
    #sim;
    #plays;
    #bots;
    fired = { host: {}, guest: {} };
    opening = { host: [], guest: [] };
    constructor(sim, roles, profiles, plays, heroes) {
        this.#sim = sim;
        this.#plays = plays;
        this.#bots = roles.map(
            (role) =>
                new BotController(new ScenarioBotSession(role, sim, this), {
                    role,
                    profileId: profiles[role],
                    heroes,
                }),
        );
        this.roles = Object.fromEntries(roles.map((role, i) => [role, this.#bots[i]]));
    }
    submit(role, action) {
        const seq = ++this.#sequence,
            sim = this.#sim;
        if (action.type === 'LAUNCH') {
            this.fired[role][action.unitType] = (this.fired[role][action.unitType] || 0) + 1;
            if (this.opening[role].length < 4)
                this.opening[role].push({
                    type: action.unitType,
                    x: action.x,
                    y: action.y,
                    tick: sim.tick,
                });
        }
        sim.queueCommand({ tick: sim.tick + 1, seq, netcodeSequence: seq, actor: role, action });
        return seq;
    }
    decide() {
        const snapshot = this.#sim.snapshot();
        for (const bot of this.#bots)
            if (this.#plays(bot.role, snapshot)) bot.handleSnapshot(snapshot);
    }
}
