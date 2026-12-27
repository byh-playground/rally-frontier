/**
 * 주소로 여는 확인·측정용 장면(`?debug=1&scene=이름&tick=N&…`, GameKit debug-tools installDebugHost).
 * 일반 실행에서는 불러오지 않는다. 호스트는 debug·scene·tick만 읽고 나머지는 문자열 그대로 넘기므로
 * 값의 형식은 각 장면이 정하고, 틀리면 그대로 실패한다. 장면 목록·예시 주소는 AGENTS.md "디버그 장면"에 있다.
 *
 * 모든 장면은 카드 시연과 같은 경로(src/ui/sim-scene.js SimScene: GameKit scenario + 경기 렌더러 + 경기
 * 연출)로 돈다. 표시는 가상 시계로 틱에서만 시간을 읽어 같은 주소가 같은 그림을 만들고, 시뮬레이션 틱
 * 시간은 실제 시계로 잰다(StrategySim.step의 기존 계측).
 */
import { SoloBotProfiles } from './ai/solo-bot-profiles.js';
import { GameRuleRuntime } from './core/game-rules.js';
import {
    AiMatchEvidence,
    AmmoProbe,
    OutpostProbe,
    SporeSacProbe,
    UpgradeProbe,
} from './debug/campaign-probes.js';
import {
    BowlingProbe,
    BreathProbe,
    ChainProbe,
    FightProbe,
    FlightProbe,
    HeroSortieProbe,
    KnockbackProbe,
    RiderProbe,
} from './debug/combat-probes.js';
import {
    AI_MATCH_FIXTURES,
    MissionScenario,
    ScenarioBots,
    ScenarioParameters,
} from './debug/scenario-fixtures.js';
import { ScenarioCombatReadout } from './debug/scenario-readout.js';
import { DebugCameraFocus, DebugSceneSession, DebugStage } from './debug/scene-host.js';
import { BuildingDefinition } from './definitions/buildings.js';
import { CampaignPace, NEUTRAL_PACE } from './definitions/campaign-pace.js';
import { CampaignCatalog } from './definitions/campaign.js';
import { MAP_THEMES } from './definitions/map-themes.js';
import { UnitDefinition } from './definitions/units.js';
import { LandscapeLayout } from './render/map-look-layout.js';
import { MapPropLayout } from './render/map-look-props.js';
import { Blight } from './sim/blight.js';
import { CampaignMission } from './sim/campaign-mission.js';
import { BowlingAim } from './sim/capabilities/bowling-aim.js';
import { BowlingBall } from './sim/capabilities/bowling-ball.js';
import { Building } from './sim/entities.js';
import { LaunchRules } from './sim/launch-rules.js';
import { HashUtil } from './sim/map-generation.js';
import { StrategySim } from './sim/strategy-sim.js';
import { BattlefieldProjection } from './sim/terrain.js';
import { SimScene } from './ui/sim-scene.js';
import { TitleSceneDirection } from './ui/title-scenes.js';
import { UnitShowcase } from './ui/unit-showcase.js';
import { HERO_LEVEL_KILLS, RESOURCE_SCALE } from './units/baseline.js';
import { UNITS } from './units/index.js';

// The `mix-battle` cards: the ordinary deck (no hero) without the builder sesame, whose edge is outpost work, and
// without the cards that cannot hit a ground unit (peanut, sticky rice: buildings and cannons only).
const MIX_POOL = Object.freeze(
    LaunchRules.deck.filter(
        (type) => type !== 'sesame' && !UnitDefinition.onlyAttacksBuildings(type),
    ),
);

// How quickly the launch scene's following camera catches up with the squad (ms, exponential).
const FOLLOW_MS = 400;

export class DebugSceneCatalog {
    #createRenderer;
    #createScenario;
    #FramePresentationView;
    constructor({ createRenderer, createScenario, FramePresentationView }) {
        this.#createRenderer = createRenderer;
        this.#createScenario = createScenario;
        this.#FramePresentationView = FramePresentationView;
    }
    #openStage(fog, view, theme) {
        return new DebugStage(this.#createRenderer, fog, view, theme);
    }
    // A scene on a match map: the camera holds `zoom` and follows `focus()` at its terrain height.
    #matchScene(name, params, sim, { zoom, focus, beforeStep, isComplete, extra }) {
        const stage = this.#openStage(params.fog, params.view, params.theme);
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
        return new DebugSceneSession(
            stage,
            name,
            params,
            (advanceTick, onError) =>
                new SimScene({
                    renderer: stage.renderer,
                    createScenario: this.#createScenario,
                    FramePresentationView: this.#FramePresentationView,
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

    #makeMelee(scene, params, coconuts) {
        const sim = MissionScenario.createMatchSim(
            scene,
            params.map,
            params.seed,
            undefined,
            undefined,
            params.blight,
        );
        const count = ScenarioParameters.integer(scene, 'units', params.units);
        const types = String(params.mix)
            .split(',')
            .map((type) => ScenarioParameters.unitType(scene, 'mix', type));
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
                coconut.aimRollingBody?.(facing.x, facing.y);
            }
        const breath = BreathProbe.forTypes(sim, types),
            chain = ChainProbe.forTypes(sim, types);
        return this.#matchScene(scene, params, sim, {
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
                          ...ScenarioCombatReadout.coconutSpeeds(sim),
                          ...(breath ? { breath: breath.state() } : {}),
                          ...(chain ? { chain: chain.state() } : {}),
                      })
                    : ScenarioCombatReadout.coconutSpeeds,
        });
    }
    // Seeded random mixes of the ordinary cards, the same resources a side, crash in the middle of the map.
    #mixBattle(params) {
        const scene = 'mix-battle';
        const sim = MissionScenario.createMatchSim(
            scene,
            params.map,
            params.seed,
            undefined,
            undefined,
            params.blight,
        );
        const budget = ScenarioParameters.integer(scene, 'budget', params.budget);
        const roll = (side, k) =>
            HashUtil.finish(
                HashUtil.word(HashUtil.word(HashUtil.word(HashUtil.OFFSET, sim.seed), side), k),
            );
        // Without `kinds`, the seed picks 3 or 4 kinds (the same for both sides).
        const kinds =
            params.kinds === undefined
                ? 3 + (roll(2, 0) & 1)
                : ScenarioParameters.integer(scene, 'kinds', params.kinds);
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
                return {
                    type,
                    count,
                    each: ScenarioCombatReadout.round(each),
                    spent: ScenarioCombatReadout.round(count * each),
                };
            });
            return {
                units,
                spent: ScenarioCombatReadout.round(
                    units.reduce((sum, unit) => sum + unit.spent, 0),
                ),
            };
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
            ScenarioCombatReadout.round(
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
            const per100 = (value, spent) =>
                spent ? ScenarioCombatReadout.round((value * 100) / spent) : null;
            const byType = (side) =>
                Object.fromEntries(
                    sides[side].units.map((unit) => {
                        const type = unit.type,
                            hit = dealt[side][type] ?? 0,
                            got = taken[side][type] ?? 0,
                            alive = now[side].alive[type] ?? 0,
                            lost = ScenarioCombatReadout.round((unit.count - alive) * unit.each),
                            killed = ScenarioCombatReadout.round(killValue[side][type] ?? 0),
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
                                    ? ScenarioCombatReadout.round(life.lived / unit.count / sim.tps)
                                    : null,
                                killValue: killed,
                                killPer100: per100(killed, unit.spent),
                                lost,
                                exchange: lost ? ScenarioCombatReadout.round(killed / lost) : null,
                                overkill: appliedTotal
                                    ? ScenarioCombatReadout.round(
                                          (over[side][type] ?? 0) / appliedTotal,
                                      )
                                    : null,
                                engaged: unit.count
                                    ? ScenarioCombatReadout.round(life.engaged / unit.count)
                                    : null,
                                firstHitSeconds: life.engaged
                                    ? ScenarioCombatReadout.round(
                                          life.firstHit / life.engaged / sim.tps,
                                      )
                                    : null,
                                hitsPerAttack: attackCount
                                    ? ScenarioCombatReadout.round(hitCount / attackCount)
                                    : null,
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
        return this.#matchScene(scene, params, sim, {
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
            extra: () => ({ ...ScenarioCombatReadout.coconutSpeeds(sim), ...state() }),
        });
    }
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
        const sim = MissionScenario.createMatchSim(
            name,
            params.map ?? 'small-field',
            params.seed ?? '1',
        );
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
                const { x, y } = fit(units.length, 7, index, 130, 146, group === 'all' ? -110 : 0);
                const u = sim.spawnUnit(index % 2, type.id, x, y);
                u.combat.scheduleActionsAt(Number.MAX_SAFE_INTEGER);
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
            creature.combat.scheduleActionsAt(Number.MAX_SAFE_INTEGER);
            if (params.id === 'small')
                creature.initializeScenarioHealth(Math.round(creature.maxHp * 0.42));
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
            if (!target) throw new Error('Decoration is not present in this theme: ' + params.prop);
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
                : ScenarioParameters.positive(name, 'zoom', params.zoom);
        return this.#matchScene(name, params, sim, {
            zoom,
            focus: () => focus,
            extra: () => ({
                materialRoster: group,
                ...(params.paddy ? { paddy: params.paddy, focus } : {}),
                simulatedUnits: sim.units.map((u) => u.type),
            }),
        });
    }

    'mix-battle'(params) {
        return this.#mixBattle(params);
    }
    /**
     * 양쪽 걷는 병사 무리가 맵 가운데에서 맞부딪친다. 본진을 잇는 축 위 가운데 앞뒤 250에 진영마다 `units`명을
     * 사각형으로 세우고, `mix`(쉼표로 나눈 병종)를 차례로 채운다. 병사는 평소처럼 적 본진으로 걷는다.
     * 예: `?debug=1&scene=melee&map=artillery-basin&seed=1&units=150&mix=rice,pea&tick=100`
     */
    melee(params) {
        return this.#makeMelee('melee', params, 0);
    }
    /**
     * melee에 더해 진영마다 코코넛 `coconuts`개가 자기 무리 뒤에서 적 쪽으로 굴러 들어간다(PR #327 재현 구성).
     * 예: `?debug=1&scene=coconut-melee&map=artillery-basin&seed=1&units=150&mix=rice,pea&coconuts=5&tick=300`
     */
    'coconut-melee'(params) {
        return this.#makeMelee(
            'coconut-melee',
            params,
            ScenarioParameters.integer('coconut-melee', 'coconuts', params.coconuts),
        );
    }
    /**
     * `count`명의 `unit`이 아군 본진 앞에서 적 본진으로 행군한다(길찾기·아군 밀어내기).
     * 예: `?debug=1&scene=march&map=twin-gates&seed=1&unit=rice&count=60&tick=300`
     */
    march(params) {
        const scene = 'march';
        const sim = MissionScenario.createMatchSim(scene, params.map, params.seed);
        const { host: base, dir } = SimScene.baseAxis(sim);
        const start = { x: base.x + dir.x * 300, y: base.y + dir.y * 300 };
        SimScene.placeBlock(
            sim,
            0,
            [ScenarioParameters.unitType(scene, 'unit', params.unit)],
            ScenarioParameters.integer(scene, 'count', params.count),
            start,
            dir,
        );
        const goal = sim.buildings.find((b) => b.id === 'base1');
        return this.#matchScene(scene, params, sim, {
            zoom: 1.4,
            focus: DebugCameraFocus.track(sim, start),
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
    }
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
        const sim = MissionScenario.createMatchSim(
            scene,
            params.map,
            params.seed,
            undefined,
            params.upgrades,
            params.blight,
            MissionScenario.sporeSacDeclaration(scene, params),
            MissionScenario.blightRootDeclaration(scene, params),
            MissionScenario.blackCannonDeclaration(scene, params),
            MissionScenario.fogArrivalDeclaration(scene, params),
            MissionScenario.bossDeclaration(scene, params),
            // practice=<type>&practiceCount=N: the targets stand where the enemy block would (`gap` toward the
            // guest base from x, y).
            MissionScenario.practiceDeclaration(scene, params, ({ guest }) => {
                const x = ScenarioParameters.integer(scene, 'x', params.x),
                    y = ScenarioParameters.integer(scene, 'y', params.y),
                    gap =
                        params.gap === undefined
                            ? 300
                            : ScenarioParameters.integer(scene, 'gap', params.gap),
                    length = Math.hypot(guest.x - x, guest.y - y);
                return {
                    x: Math.round(x + ((guest.x - x) / length) * gap),
                    y: Math.round(y + ((guest.y - y) / length) * gap),
                };
            }),
            MissionScenario.sideGoalDeclaration(scene, params),
        );
        if (ScenarioParameters.flag(scene, 'outposts', params.outposts))
            MissionScenario.completeOutposts(sim);
        // `bossNow=<hp>`: a field boss starts hurt, at that health of its whole (its retreat to a root).
        if (params.bossNow !== undefined)
            sim.units
                .find((unit) => unit.id === sim.blightBoss.unitId)
                .initializeScenarioHealth(
                    ScenarioParameters.integer(scene, 'bossNow', params.bossNow),
                );
        const sac = SporeSacProbe.forScene(scene, sim);
        const { guest } = SimScene.baseAxis(sim);
        const at = {
            x: ScenarioParameters.integer(scene, 'x', params.x),
            y: ScenarioParameters.integer(scene, 'y', params.y),
        };
        const length = Math.hypot(guest.x - at.x, guest.y - at.y);
        const dir = { x: (guest.x - at.x) / length, y: (guest.y - at.y) / length };
        const group = [ScenarioParameters.unitType(scene, 'unit', params.unit)],
            count = ScenarioParameters.integer(scene, 'count', params.count);
        // point=N: the soldiers stand in a ring (radius `ring`, default 160) around capture point N, so they
        // build its outpost (read `state().outposts`); `x`·`y` are then ignored for the block.
        if (params.point !== undefined) {
            const point =
                sim.capturePoints[ScenarioParameters.integer(scene, 'point', params.point)];
            if (!point) throw new Error(`unit: point ${params.point} does not exist`);
            const radius =
                params.ring === undefined
                    ? 160
                    : ScenarioParameters.integer(scene, 'ring', params.ring);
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
                  : MissionScenario.placeLine(
                        sim,
                        0,
                        group[0],
                        count,
                        at,
                        dir,
                        ScenarioParameters.integer(scene, 'line', params.line),
                    );
        // front=<type>&frontCount=N: a friendly block just in front of the first (a front line ahead of breathers).
        if (params.front !== undefined || params.frontCount !== undefined) {
            const types = [ScenarioParameters.unitType(scene, 'front', params.front)],
                frontCount = ScenarioParameters.integer(scene, 'frontCount', params.frontCount),
                columns = Math.ceil(Math.sqrt(frontCount)),
                ahead =
                    (depth + Math.ceil(frontCount / columns) * SimScene.blockSpacing(sim, types)) /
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
        const toward = ScenarioParameters.flag(scene, 'behind', params.behind) ? -1 : 1,
            gap =
                params.gap === undefined
                    ? 300
                    : ScenarioParameters.integer(scene, 'gap', params.gap),
            facing = { x: -dir.x * toward, y: -dir.y * toward };
        if (params.enemy !== undefined || params.enemyCount !== undefined) {
            const enemy = ScenarioParameters.unitType(scene, 'enemy', params.enemy),
                enemyCount = ScenarioParameters.integer(scene, 'enemyCount', params.enemyCount),
                center = { x: at.x + dir.x * gap * toward, y: at.y + dir.y * gap * toward };
            // enemyLine=N: the enemies stand in one row across, N apart (edge checks against still targets).
            if (params.enemyLine === undefined)
                SimScene.placeBlock(sim, 1, [enemy], enemyCount, center, facing);
            else
                MissionScenario.placeLine(
                    sim,
                    1,
                    enemy,
                    enemyCount,
                    center,
                    facing,
                    ScenarioParameters.integer(scene, 'enemyLine', params.enemyLine),
                );
            // enemyIdle=1: the enemy block stands still and never attacks (an attack-rhythm target, `fight.swings`).
            if (ScenarioParameters.flag(scene, 'enemyIdle', params.enemyIdle))
                for (const unit of sim.units)
                    if (unit.side === 1) unit.combat.scheduleActionsAt(Number.MAX_SAFE_INTEGER);
        }
        // support=<type>&supportCount=N: a second enemy block 100 behind the first (anti-air escorts behind a front).
        if (params.support !== undefined || params.supportCount !== undefined) {
            const behind = (gap + 100) * toward;
            SimScene.placeBlock(
                sim,
                1,
                [ScenarioParameters.unitType(scene, 'support', params.support)],
                ScenarioParameters.integer(scene, 'supportCount', params.supportCount),
                { x: at.x + dir.x * behind, y: at.y + dir.y * behind },
                facing,
            );
        }
        // shell=<type>: the host base fires one launch shell of that card (its payload's impact, splash and count)
        // at the enemy block, so the shell's landing knockback can be measured.
        if (params.shell !== undefined) {
            const type = ScenarioParameters.unitType(scene, 'shell', params.shell),
                payload = LaunchRules.grain(type),
                gap =
                    params.gap === undefined
                        ? 300
                        : ScenarioParameters.integer(scene, 'gap', params.gap),
                base = sim.buildings.find((b) => b.id === 'base0'),
                walk = UnitDefinition.get(params.enemy)?.speed || 0;
            // Lead the aim by how far the enemy block walks toward the host while the shell flies.
            let lead = 0;
            for (let k = 0; k < 3; k++) {
                const ax = at.x + dir.x * (gap - lead),
                    ay = at.y + dir.y * (gap - lead);
                lead = (walk * Math.hypot(ax - base.x, ay - base.y)) / LaunchRules.shellSpeed(type);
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
        const probe = new KnockbackProbe(
                sim,
                ScenarioParameters.flag(scene, 'trace', params.trace),
            ),
            fight = new FightProbe(sim),
            flight = new FlightProbe(sim),
            rider = new RiderProbe(sim),
            outposts = new OutpostProbe(sim),
            breath = BreathProbe.forTypes(sim, [...new Set(sim.units.map((u) => u.type))]),
            chain = ChainProbe.forTypes(sim, [...new Set(sim.units.map((u) => u.type))]),
            upgrade = new UpgradeProbe(sim);
        return this.#matchScene(scene, params, sim, {
            zoom:
                params.zoom === undefined
                    ? 1.6
                    : ScenarioParameters.positive(scene, 'zoom', params.zoom),
            focus: DebugCameraFocus.track(sim, at),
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
                enemySpread: ScenarioCombatReadout.spread(sim, 1),
                ...(breath ? { breath: breath.state() } : {}),
                ...(chain ? { chain: chain.state() } : {}),
            }),
        });
    }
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
        const type = ScenarioParameters.unitType(scene, 'unit', params.unit);
        const enemy =
            params.enemy === undefined
                ? undefined
                : ScenarioParameters.unitType(scene, 'enemy', params.enemy);
        const decks = [[type], [enemy ?? type]],
            rules = GameRuleRuntime.resolveMatchRules({ presetId: params.map });
        const sim = MissionScenario.stagedMatch(
            scene,
            ScenarioParameters.integer(scene, 'seed', params.seed),
            rules,
            params.map,
            decks,
            {
                upgrades: params.upgrades,
                blight: params.blight,
                sporeSacs: MissionScenario.sporeSacDeclaration(scene, params),
                fields: MissionScenario.blightRootDeclaration(scene, params),
                blackCannons: MissionScenario.blackCannonDeclaration(scene, params),
                fogArrivals: MissionScenario.fogArrivalDeclaration(scene, params),
            },
        );
        const sac = SporeSacProbe.forScene(scene, sim);
        const { host, center, dir } = SimScene.baseAxis(sim);
        const across =
            params.across === undefined
                ? 400
                : ScenarioParameters.integer(scene, 'across', params.across);
        const distance =
            params.distance === undefined
                ? 300
                : ScenarioParameters.integer(scene, 'distance', params.distance);
        // `x`·`y` name the landing point instead; the cannon then stands toward the friendly main base.
        const target =
            params.x === undefined && params.y === undefined
                ? { x: center.x - dir.y * across, y: center.y + dir.x * across }
                : {
                      x: ScenarioParameters.integer(scene, 'x', params.x),
                      y: ScenarioParameters.integer(scene, 'y', params.y),
                  };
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
            params.cannons === undefined
                ? 1
                : ScenarioParameters.integer(scene, 'cannons', params.cannons);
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
                ScenarioParameters.integer(scene, 'enemyCount', params.enemyCount),
                params.enemyX === undefined && params.enemyY === undefined
                    ? target
                    : {
                          x: ScenarioParameters.integer(scene, 'enemyX', params.enemyX),
                          y: ScenarioParameters.integer(scene, 'enemyY', params.enemyY),
                      },
                { x: back.x, y: back.y },
            );
        if (enemy !== undefined) placeEnemies();
        // `enemyEveryMs`: the same enemy block comes again at that interval (a crowd that lasts, for the hero's
        // level-5 recharge, HeroUltimate).
        const enemyEvery =
            params.enemyEveryMs === undefined
                ? null
                : sim.time.ceilTicks(
                      ScenarioParameters.integer(scene, 'enemyEveryMs', params.enemyEveryMs),
                  );
        // `ally`·`allyCount`: a friendly block where the hero retreats to (120 back from the landing point toward
        // home, or `allyX`·`allyY`), for its ally aura (HeroAllyAura).
        if (params.ally !== undefined)
            SimScene.placeBlock(
                sim,
                0,
                [ScenarioParameters.unitType(scene, 'ally', params.ally)],
                ScenarioParameters.integer(scene, 'allyCount', params.allyCount),
                params.allyX === undefined && params.allyY === undefined
                    ? { x: target.x + back.x * 120, y: target.y + back.y * 120 }
                    : {
                          x: ScenarioParameters.integer(scene, 'allyX', params.allyX),
                          y: ScenarioParameters.integer(scene, 'allyY', params.allyY),
                      },
                { x: -back.x, y: -back.y },
            );
        // `heroLevel`: the hero waits at the cannons with the kills of that level (HeroGrowth) and comes out with it.
        if (params.heroLevel !== undefined) {
            const level = ScenarioParameters.integer(scene, 'heroLevel', params.heroLevel);
            if (!LaunchRules.isHeroType(type) || level < 1 || level > HERO_LEVEL_KILLS.length)
                throw new Error(
                    `${scene} 장면의 heroLevel은 영웅에만, 1~${HERO_LEVEL_KILLS.length}로 씁니다.`,
                );
            sim.seedHeroLevel(0, type, level);
        }
        // `heroHp`: the hero waits at the cannons with this much health and comes out with it (HeroDeployment).
        if (params.heroHp !== undefined) {
            if (!LaunchRules.isHeroType(type))
                throw new Error(`${scene} 장면의 heroHp는 영웅에만 씁니다.`);
            sim.heroRecovery[0][type] = {
                hp: ScenarioParameters.integer(scene, 'heroHp', params.heroHp),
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
        const hero = LaunchRules.isHeroType(type) ? new HeroSortieProbe(sim, type) : null;
        const recallTick =
            params.recallMs === undefined
                ? null
                : sim.time.ceilTicks(
                      ScenarioParameters.integer(scene, 'recallMs', params.recallMs),
                  );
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
                ahead = Math.max(ahead, -((u.x - target.x) * back.x + (u.y - target.y) * back.y));
            }
            const round = (v) => Math.round(v * 10) / 10;
            return {
                nearest: round(nearest / n),
                pair: round(n > 1 ? pair / (n * (n - 1)) : 0),
                radius: round(radius),
                ahead: round(ahead),
            };
        };
        const flight = new FlightProbe(sim),
            breath = BreathProbe.forTypes(sim, [type]),
            chain = ChainProbe.forTypes(sim, [type]),
            upgrade = new UpgradeProbe(sim);
        // follow=1: the camera eases toward the squad's centre on the clock (time constant FOLLOW_MS), so frames
        // drawn between ticks do not jump with the tick-rate centre.
        // It starts on the cannon, and holds there until the shot's first soldier is out.
        const squadCentre = DebugCameraFocus.track(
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
        return this.#matchScene(scene, params, sim, {
            zoom:
                params.zoom === undefined
                    ? 3
                    : ScenarioParameters.positive(scene, 'zoom', params.zoom),
            focus: ScenarioParameters.flag(scene, 'follow', params.follow) ? follow : () => target,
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
                if (recallTick !== null && sim.tick + 1 === recallTick && slot?.mode === 'advance')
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
                const squad = sim.units.filter((u) => u.alive && u.side === 0 && u.type === type);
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
    }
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
            params.profile === undefined ? null : SoloBotProfiles.soloBotProfile(params.profile);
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
        const deck = params.deck === undefined ? LaunchRules.starterDeck : params.deck.split(',');
        const sim = StrategySim.createForMatch({
            seed: ScenarioParameters.integer('ai-match', 'seed', params.seed),
            rules: GameRuleRuntime.resolveMatchRules({ presetId: map }),
            decks: [deck, profile?.deck ?? (params.guestDeck?.split(',') || deck)],
        });
        const setup = fixture
            ? ScenarioBots.prepareAiMatchFixture(sim, params.fixture, fixture)
            : null;
        const roles = params.host === 'idle' ? ['guest'] : ['host', 'guest'];
        const evidence = profile || setup ? new AiMatchEvidence(sim) : null;
        const heroAi = ScenarioParameters.flag('ai-match', 'heroAi', params.heroAi);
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
        const bots = ScenarioBots.attachBots(
                sim,
                roles,
                { guest: profile?.id },
                undefined,
                heroAi || undefined,
            ),
            probe = new KnockbackProbe(
                sim,
                ScenarioParameters.flag('ai-match', 'trace', params.trace),
            ),
            flight = new FlightProbe(sim),
            rider = new RiderProbe(sim),
            outposts = new OutpostProbe(sim),
            ammo = new AmmoProbe(sim),
            breath = BreathProbe.forTypes(sim, sim.decks.flat()),
            chain = ChainProbe.forTypes(sim, sim.decks.flat());
        return this.#matchScene('ai-match', params, sim, {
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
                bots.decide();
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
    }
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
                    : ScenarioParameters.integer('campaign', 'regionPlace', params.regionPlace);
        const pace = CampaignPace.campaignPace(difficulty, place, stage.paceScale ?? 1);
        // practice=<type>&practiceCount=N: practice targets 300 from the player's main base toward the enemy's
        // (towers never aim at them: with `player=bot` the player's AI brings them down, without it nothing does).
        // sideGoal=<kind>[,value]: the stage's
        // side goal in place of its own.
        const practice = MissionScenario.practiceDeclaration(
                'campaign',
                params,
                ({ host, guest }) => {
                    const length = Math.hypot(guest.x - host.x, guest.y - host.y);
                    return {
                        x: Math.round(host.x + ((guest.x - host.x) / length) * 300),
                        y: Math.round(host.y + ((guest.y - host.y) / length) * 300),
                    };
                },
            ),
            sideGoal = MissionScenario.sideGoalDeclaration('campaign', params);
        rules.campaign = stage;
        rules.campaign = CampaignPace.stageRules(
            {
                ...stage,
                ...(ScenarioParameters.flag('campaign', 'blight', params.blight) && {
                    blight: true,
                }),
                ...(practice && {
                    practice: practice(stage.deck, MissionScenario.spawnsOf(rules, stage.seed)),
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
        const bots = ScenarioBots.attachBots(
                sim,
                params.player ? ['host', 'guest'] : ['guest'],
                {},
                (role, snapshot) =>
                    role !== 'host' ||
                    params.player !== 'practice' ||
                    snapshot.campaignPractice?.doneTick === null,
            ),
            ammo = new AmmoProbe(sim);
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
            DebugCameraFocus.track(
                sim,
                SimScene.battleFocus(sim),
                (unit) => unit.type === params.follow,
            );
        // look=<x>,<y>: the camera stays on that place.
        const look = params.look?.split(',').map(Number);
        if (look && !(look.length === 2 && look.every(Number.isFinite)))
            throw new Error(`campaign needs look=<x>,<y>: ${params.look}`);
        return this.#matchScene('campaign', params, sim, {
            zoom:
                params.zoom === undefined
                    ? 1
                    : ScenarioParameters.positive('campaign', 'zoom', params.zoom),
            focus: look
                ? () => ({ x: look[0], y: look[1] })
                : follow || (() => SimScene.battleFocus(sim)),
            beforeStep: () => {
                ammo.observe();
                bots.decide();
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
    }
    /**
     * 깜부기 감염 표시(src/render/blight-look.js)를 한 화면에서 본다. 병종(`mix`, 기본 쌀·콩·밤·호두·옥수수·
     * 민들레씨)을 세 줄로 세운다: 깨끗함(장면을 열 때 해방) / 감염 / 감염됐다가 `freeAtMs`(없으면 안 함)에 해방.
     * 그 아래에 감염·깨끗함이 섞인 무리 20명을 둔다. 전부 적 진영이고(감염은 진영 표시와 별개) 제자리에 서 있다.
     * `zoom`(기본 1.6), `focusY`(카메라를 아래로 옮길 월드 거리), `across`(본진 축에서 옆으로 옮길 거리).
     * 예: `?debug=1&scene=blight-look&zoom=3&focusY=20&freeAtMs=1000&tick=13`
     */
    'blight-look'(params) {
        const scene = 'blight-look';
        const sim = MissionScenario.createMatchSim(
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
            .map((type) => ScenarioParameters.unitType(scene, 'mix', type));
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
        for (const unit of sim.units) unit.combat.scheduleActionsAt(Number.MAX_SAFE_INTEGER);
        const focus = { x: at.x - 4, y: at.y + (params.focusY ? Number(params.focusY) : 0) };
        const stage = this.#openStage(params.fog, undefined, params.theme);
        const camera = () =>
            SimScene.centerCamera(
                stage.renderer,
                focus.x,
                focus.y,
                sim.world.terrain.surfaces.heightAt(focus.x, focus.y),
            );
        stage.renderer.replayZoom =
            params.zoom === undefined
                ? 1.6
                : ScenarioParameters.positive(scene, 'zoom', params.zoom);
        return new DebugSceneSession(
            stage,
            scene,
            params,
            (advanceTick, onError) =>
                new SimScene({
                    renderer: stage.renderer,
                    createScenario: this.#createScenario,
                    FramePresentationView: this.#FramePresentationView,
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
    }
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
        const sim = MissionScenario.createMatchSim(scene, params.map, params.seed);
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
                    [ScenarioParameters.unitType(scene, name, type)],
                    ScenarioParameters.integer(scene, name, count),
                    { x: number(name, x), y: number(name, y) },
                    facing,
                );
            }
        };
        groups('block', params.block, 1, { x: -dir.x, y: -dir.y });
        groups('ally', params.ally, 0, dir);
        if (ScenarioParameters.flag(scene, 'enemyIdle', params.enemyIdle))
            for (const unit of sim.units)
                if (unit.side === 1) unit.combat.scheduleActionsAt(Number.MAX_SAFE_INTEGER);
        const size = params.size ?? 'ball';
        if (size !== 'ball' && size !== 'giant')
            throw new Error(`${scene} takes size=ball|giant: ${size}`);
        const kind = size === 'giant' ? 'melonGiant' : 'melon',
            auto = ScenarioParameters.flag(scene, 'auto', params.auto),
            first = sim.time.ceilTicks(
                params.throwAtMs === undefined
                    ? 500
                    : ScenarioParameters.integer(scene, 'throwAtMs', params.throwAtMs),
            ),
            count =
                params.throws === undefined
                    ? 1
                    : ScenarioParameters.integer(scene, 'throws', params.throws),
            every =
                count > 1
                    ? sim.time.ceilTicks(
                          ScenarioParameters.integer(scene, 'everyMs', params.everyMs),
                      )
                    : 0;
        // roller=<rolling unit>: that ally instead of the ball, to compare the two knockbacks.
        const roller =
            params.roller === undefined
                ? null
                : ScenarioParameters.unitType(scene, 'roller', params.roller);
        if (roller && !UnitDefinition.get(roller).rolling)
            throw new Error(`${scene} needs a rolling unit for roller: ${roller}`);
        const to = auto ? null : { x: number('toX', params.toX), y: number('toY', params.toY) },
            spin = auto || roller ? null : number('spin', params.spin);
        const probe = new BowlingProbe(sim),
            knockback = new KnockbackProbe(sim);
        let thrown = 0;
        const beforeStep = () => {
            probe.observe();
            knockback.observe();
            if (thrown >= count || sim.tick + 1 !== first + thrown * every) return;
            thrown++;
            if (roller) {
                sim.spawnUnit(0, roller, at.x, at.y).aimRollingBody?.(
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
            probe.recordChoice({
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
        return this.#matchScene(scene, params, sim, {
            zoom:
                params.zoom === undefined
                    ? 1.6
                    : ScenarioParameters.positive(scene, 'zoom', params.zoom),
            focus: ScenarioParameters.flag(scene, 'follow', params.follow) ? follow : () => look,
            beforeStep,
            extra: () => {
                probe.observe();
                return { bowling: probe.state(), knockback: knockback.state() };
            },
        });
    }
    /**
     * 타이틀 뒤 전투(src/ui/title-scenes.js)를 반복한다. 장면은 틱 1~42, 43~72, 73~102이고 굴러가는 코코넛
     * 속도(`coconuts`)를 함께 낸다. 예: `?debug=1&scene=title&tick=50`
     */
    title(params) {
        const stage = this.#openStage(undefined, undefined, params.theme);
        return new DebugSceneSession(
            stage,
            'title',
            params,
            (advanceTick, onError) =>
                TitleSceneDirection.prepareTitleScenes({
                    renderer: stage.renderer,
                    createScenario: this.#createScenario,
                    FramePresentationView: this.#FramePresentationView,
                    advanceTick,
                    onError,
                }),
            ScenarioCombatReadout.coconutSpeeds,
        );
    }
    /**
     * 카드 시연(src/ui/unit-showcase.js)을 그대로 연다. 시연처럼 끝나면 처음부터 다시 돈다.
     * 예: `?debug=1&scene=card&unit=coconut&tick=60`
     */
    card(params) {
        const type = params.unit;
        const stage = this.#openStage(undefined, undefined, params.theme);
        return new DebugSceneSession(stage, 'card', params, (advanceTick, onError) =>
            UnitShowcase.prepareUnitShowcase({
                renderer: stage.renderer,
                createScenario: this.#createScenario,
                FramePresentationView: this.#FramePresentationView,
                unitType: type,
                advanceTick,
                onError,
            }),
        );
    }
    // The GameKit debug entrypoint dispatches an own-key record of bare callbacks. Bind once at its boundary.
    routes() {
        return Object.fromEntries(
            [
                'material-roster',
                'mix-battle',
                'melee',
                'coconut-melee',
                'march',
                'unit',
                'launch',
                'ai-match',
                'campaign',
                'blight-look',
                'bowling',
                'title',
                'card',
            ].map((key) => [key, this[key].bind(this)]),
        );
    }
}
