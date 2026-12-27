import { fixedMath } from '../core/simulation-math.js';
// Single-player launch bot. It plays through the same GameSession command interface as a human,
// whether it is an opponent in a hosted solo game or a peer in a deterministic debug scene.
import { RangeUtil, SIM_TPS } from '../core/game-rules.js';
import { StateValue } from '../sim/components.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { CampaignMission } from '../sim/campaign-mission.js';
import { ConnectionSideUtil, StableSerializationUtil } from '../net/lobby-codec.js';
import { HashUtil } from '../sim/map-generation.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { SimulationTiming } from '../core/simulation-timing.js';
import { BOT_LAUNCH_RULES } from '../sim/capabilities/bot-launch-rules.js';
import { UnitFlight } from '../sim/capabilities/unit-flight.js';
import { SoloBotProfiles } from './solo-bot-profiles.js';
import { BotDefense } from './bot-defense.js';
import { BotHero } from './bot-hero.js';
import { SoloBotOperation } from './solo-bot-operation.js';

// Tracks the bot's commands from offer to the sim's receipt, so a shot already paid for
// is not paid again from a snapshot that predates it.
class AiCommandExecutor {
    constructor(bot) {
        this.bot = bot;
        this.pending = [];
        this.queue = [];
        this.state = null;
        this.epoch = -1;
    }
    static key(action) {
        return StableSerializationUtil.stableStringify(action);
    }
    reservations(state = this.state) {
        const receipts = this.bot.session.sim?.commandReceipts || [];
        return this.pending
            .filter(
                (entry) =>
                    !receipts.some(
                        (r) =>
                            r.netcodeSequence === entry.netcodeSequence &&
                            r.actor === entry.actor &&
                            r.tick <= (state?.tick ?? -1),
                    ),
            )
            .concat(this.queue);
    }
    reconcile(state) {
        const session = this.bot.session,
            sim = session.sim,
            receipts = sim?.commandReceipts || [],
            epochChanged = this.epoch !== sim?.runtimeEpoch,
            confirmedTick = Math.min(state.tick, session.confirmedGameTick ?? state.tick);
        const matches = (entry, sequence, actor) =>
            entry.netcodeSequence === sequence && entry.actor === actor;
        const tickets = session.getPendingCommandTickets();
        this.pending = this.pending.filter((entry) => {
            const receipt = receipts.find((r) => matches(entry, r.netcodeSequence, r.actor));
            if (receipt && receipt.tick <= confirmedTick) return false;
            if (
                !epochChanged ||
                receipt ||
                tickets.some((ticket) => matches(entry, ticket.sequence, ticket.actor))
            )
                return true;
            for (const list of sim?.scheduled?.values?.() || [])
                if (list.some((c) => matches(entry, c.netcodeSequence, c.actor))) return true;
            return false;
        });
        this.epoch = sim?.runtimeEpoch;
    }
    begin(snapshot) {
        this.reconcile(snapshot);
        this.queue = [];
        // An isolated decision view, never a mutation of a published snapshot.
        const view = {
            ...snapshot,
            wallet: snapshot.wallet.slice(),
            premiumWallet: snapshot.premiumWallet.slice(),
            launchRangeLevel: snapshot.launchRangeLevel.slice(),
            aiPopulation: LaunchRules.population(snapshot, this.bot.side).total,
            aiReservedPopulation: 0,
            // The bot's rounds per deck card (CardAmmo), less those a pending launch already spends.
            aiRounds: snapshot.cardAmmo[this.bot.side].rounds.slice(),
        };
        for (const p of this.reservations(snapshot)) {
            view.wallet[this.bot.side] -= p.cost;
            view.premiumWallet[this.bot.side] -= p.premiumCost;
            if (p.action.type === 'UPGRADE_LAUNCH_RANGE') view.launchRangeLevel[this.bot.side]++;
            else if (p.action.type === 'LAUNCH') {
                view.aiReservedPopulation += LaunchRules.payload(p.action.unitType)?.count || 0;
                AiCommandExecutor.spendRound(view, this.bot.side, p.action.unitType);
            }
        }
        this.state = view;
        return view;
    }
    offer(action, onSubmitted) {
        if (!this.state) return false;
        const session = this.bot.session;
        if (
            session.disposed ||
            session.simEnded ||
            session.netcodeSession?.resimulating ||
            (typeof session.inputAvailable === 'function' && !session.inputAvailable())
        )
            return false;
        const key = AiCommandExecutor.key(action),
            side = this.bot.side,
            cost =
                action.type === 'UPGRADE_LAUNCH_RANGE'
                    ? LaunchRules.upgradeCost(this.state.launchRangeLevel[side])
                    : action.type === 'TOGGLE_HERO'
                      ? 0
                      : LaunchRules.payload(action.unitType)?.cost,
            premiumCost =
                action.type === 'UPGRADE_LAUNCH_RANGE'
                    ? LaunchRules.upgradePremiumCost(this.state.launchRangeLevel[side])
                    : action.type === 'TOGGLE_HERO'
                      ? 0
                      : LaunchRules.payload(action.unitType)?.premiumCost;
        if (
            cost == null ||
            this.reservations().some((p) => p.key === key) ||
            this.state.wallet[side] < cost ||
            this.state.premiumWallet[side] < premiumCost ||
            (action.type === 'LAUNCH' &&
                (this.state.aiPopulation + this.state.aiReservedPopulation >=
                    LaunchRules.populationLimit ||
                    !AiCommandExecutor.hasRound(this.state, side, action.unitType)))
        )
            return false;
        this.queue.push({ key, action: StateValue.copy(action), cost, premiumCost, onSubmitted });
        this.state.wallet[side] -= cost;
        this.state.premiumWallet[side] -= premiumCost;
        if (action.type === 'UPGRADE_LAUNCH_RANGE') this.state.launchRangeLevel[side]++;
        else if (action.type === 'LAUNCH') {
            this.state.aiReservedPopulation += LaunchRules.payload(action.unitType).count;
            AiCommandExecutor.spendRound(this.state, side, action.unitType);
        }
        return true;
    }
    // A card the view still has a round of (a hero has no ammo).
    static hasRound(view, side, type) {
        return !LaunchRules.ammo(type) || view.aiRounds[view.decks[side].indexOf(type)] > 0;
    }
    static spendRound(view, side, type) {
        if (LaunchRules.ammo(type)) view.aiRounds[view.decks[side].indexOf(type)]--;
    }
    dispose() {
        const sim = this.bot.session.sim;
        if (sim) this.reconcile({ tick: sim.tick });
        this.pending = [];
        this.queue = [];
        this.state = null;
    }
    flush() {
        const session = this.bot.session;
        for (const entry of this.queue) {
            const submitted = session.localMatch
                ? session.commandFor(this.bot.role, entry.action)
                : session.command(entry.action);
            if (submitted !== true) continue;
            const ticket = session.lastCommandTicket;
            if (
                !ticket ||
                ticket.actor !== this.bot.role ||
                ticket.key !== entry.key ||
                !Number.isSafeInteger(ticket.sequence)
            )
                throw new Error('AI 명령의 Netcode 제출 영수증이 없습니다.');
            Object.assign(entry, { actor: ticket.actor, netcodeSequence: ticket.sequence });
            this.pending.push(entry);
            entry.onSubmitted?.(ticket.sequence);
            delete entry.onSubmitted;
        }
        this.queue = [];
        this.state = null;
    }
}

const DECISION_INTERVAL_MS = 1_000;

class BotController {
    static BOT_NEAREST_SHOT(...args) {
        return BotController.nearestShot(...args);
    }
    static BOT_ADVANCE_SHOT(...args) {
        return BotController.advanceShot(...args);
    }
    static BOT_MAX_REACH_OF(type, level) {
        return LaunchRules.maxReachOf(type, level);
    }

    static attach(session, role, profileId = null) {
        const bot = new BotController(session, { role, profileId });
        session.publishConfirmedSnapshots = true;
        session.onSnapshot = (state) => bot.handleSnapshot(state);
        session.onLog = () => {};
        session.onResult = () => bot.stop();
        session.onNetworkHealth = () => {};
        return bot;
    }
    constructor(session, options = {}) {
        this.session = session;
        this.profile =
            options.profileId == null ? null : SoloBotProfiles.soloBotProfile(options.profileId);
        this.operation = this.profile?.operation
            ? new SoloBotOperation(this, this.profile.operation)
            : null;
        this.commandExecutor = new AiCommandExecutor(this);
        this.role = options.role || session.role || 'guest';
        this.side = ConnectionSideUtil.roleSide(this.role);
        // Only a profile whose deck has a hero (or the debug option) plays the hero card (BotHero).
        this.useHeroes =
            options.heroes ?? !!this.profile?.deck.some((type) => LaunchRules.isHeroType(type));
        this.enabled = true;
        this.lastLaunchTick = -99999;
        // The decision interval in ticks at the last decision check (read by the debug scenes).
        this.decisionIntervalTicks = null;
    }

    stop() {
        this.enabled = false;
        this.commandExecutor.dispose();
    }

    handleSnapshot(snapshot) {
        if (!this.enabled || !snapshot || this.session.netcodeSession?.resimulating) return;
        if (snapshot.tick > (this.session.confirmedGameTick ?? snapshot.tick)) {
            this.commandExecutor.reconcile(snapshot);
            return;
        }
        const tps = snapshot.tps || SIM_TPS;
        const campaign = this.side === 1 ? this.session.sim?.rules?.campaign : null;
        // A stage that carries its whole pressure in scripted attacks and clouds keeps the enemy AI off.
        if (campaign?.enemyPacing?.disabled) return;
        // A campaign enemy does not play while the stage's practice runs (CampaignMission.startTick is null then).
        if (campaign && CampaignMission.startTick(snapshot) === null) return;

        this.operation?.observe(snapshot);
        const state = this.commandExecutor.begin(snapshot);
        try {
            this.decisionIntervalTicks = Math.max(
                1,
                SimulationTiming.time(tps).ceilTicks(
                    this.profile?.decisionIntervalMs ?? DECISION_INTERVAL_MS,
                ),
            );
            if (state.tick - this.lastLaunchTick >= this.decisionIntervalTicks) {
                this.lastLaunchTick = state.tick;
                this.runLaunch(state);
            }
        } finally {
            this.commandExecutor.flush();
        }
    }
    static distance(a, b) {
        return fixedMath.hypot(a.x - b.x, a.y - b.y);
    }

    static shotAt(cannons, target, deck, level, support = 0) {
        let shot = null;
        for (const cannon of cannons) {
            const distance = this.distance(cannon, target);
            if (shot && distance >= shot.distance) continue;
            const units = deck.filter(
                ({ type }) => distance <= LaunchRules.maxReachOf(type, level) + support,
            );
            if (units.length) shot = { cannon, target, units, distance };
        }
        return shot;
    }

    captureObjectives(state) {
        const side = this.side,
            distance = BotController.distance,
            reserved = this.commandExecutor.reservations(),
            ownUnits = state.units.filter(
                (unit) =>
                    unit.alive &&
                    unit.side === side &&
                    !UnitDefinition.onlyAttacksBuildings(unit.type),
            );
        return state.capturePoints
            .filter((point) => point.owner == null)
            .flatMap((point) => {
                const project = state.buildings.find(
                    (building) =>
                        building.id === point.outpostId &&
                        building.alive !== false &&
                        building.construction,
                );
                if (project ? project.side !== side : point.enabled === false) return [];
                const inTransit =
                    reserved.some(
                        ({ action }) =>
                            action.type === 'LAUNCH' &&
                            !UnitDefinition.onlyAttacksBuildings(action.unitType) &&
                            action.x === point.x &&
                            action.y === point.y,
                    ) ||
                    state.projectiles.some(
                        (shot) =>
                            shot.side === side &&
                            shot.payload &&
                            !UnitDefinition.onlyAttacksBuildings(shot.payload.type) &&
                            distance({ x: shot.lockedAimX, y: shot.lockedAimY }, point) <=
                                LaunchRules.captureHoldRadius,
                    ) ||
                    state.launchDeployments.some(
                        (group) => group.side === side && group.holdPointId === point.id,
                    );
                const workers = ownUnits.filter(
                    (unit) =>
                        unit.launchHoldPointId === point.id ||
                        (project && unit.constructionWork?.targetId === project.id) ||
                        distance(unit, point) <= 200,
                ).length;
                return [{ point, project, supported: inTransit || workers >= 4 }];
            });
    }

    static hasOil(point) {
        return (point?.production.premium?.incomePerSecond ?? 0) > 0;
    }

    static prefersResource(point, resource) {
        return resource === 'basic' ? point.resourceType === 'basic' : this.hasOil(point);
    }

    static captureShot(cannons, objectives, deck, level, resource = 'premium') {
        const support = LaunchRules.captureHoldRadius - 100;
        const workers = deck.filter(({ type }) => {
            const unit = UnitDefinition.get(type);
            // A flier lifts off toward the enemy and does not build or hold the point from the air.
            return unit?.construction && !unit.captureExcluded && !unit.flight;
        });
        return objectives
            .filter(({ supported }) => !supported)
            .flatMap(({ point, project }) => {
                const shot = this.shotAt(cannons, point, workers, level, support);
                return shot ? [{ ...shot, project }] : [];
            })
            .sort(
                (a, b) =>
                    Number(this.prefersResource(b.target, resource)) -
                        Number(this.prefersResource(a.target, resource)) || a.distance - b.distance,
            )[0];
    }

    static nearestShot(cannons, targets, deck, level) {
        let best = null;
        for (const target of targets) {
            const shot = this.shotAt(cannons, target, deck, level);
            if (shot && (!best || shot.distance < best.distance)) best = shot;
        }
        return best;
    }

    static advanceShot(cannons, target, units) {
        const cannon = cannons.reduce((best, candidate) =>
            this.distance(candidate, target) < this.distance(best, target) ? candidate : best,
        );
        return { cannon, target, units, distance: this.distance(cannon, target), kind: 'advance' };
    }

    fire(shot, unit, level, tick, aimExactly = false, onSubmitted) {
        const { cannon, target, distance } = shot;
        const error = aimExactly
            ? 1
            : 1 + ((HashUtil.hash(`${tick}|${cannon.id}|err`) % 241) - 120) / 1000;
        return this.commandExecutor.offer(
            {
                type: 'LAUNCH',
                cannonId: cannon.id,
                x: Math.round(target.x),
                y: Math.round(target.y),
                holdMs: Math.round(
                    RangeUtil.clamp(
                        LaunchRules.holdFor(distance, unit.type, level) * error,
                        0,
                        LaunchRules.chargeMs,
                    ),
                ),
                unitType: unit.type,
            },
            onSubmitted,
        );
    }

    chooseCombatUnit(shot, state, budget, hasIncome, enemies, urgent = false) {
        const side = this.side,
            stats = state.unitResultStats[side],
            clustered =
                enemies.filter((unit) => BotController.distance(unit, shot.target) <= 120).length >=
                3;
        const suitable = shot.units.filter((unit) => unit.premiumCost <= state.premiumWallet[side]);
        const specialists = suitable.filter((unit) => unit.premiumCost > 0);
        const featured =
            !urgent && this.profile?.kind === 'theme'
                ? suitable.filter(
                      (card) => this.profile.signature.includes(card.type) && card.cost <= budget,
                  )
                : [];
        const pool = featured.length
            ? featured
            : !this.profile && !urgent && specialists.length
              ? specialists
              : suitable;
        const weight = ({ type }) => this.profile?.weights[type] ?? 1;
        const share = (unit) => (stats[unit.type]?.deployed || 0) / (unit.count * weight(unit));
        const effect = ({ type }) => {
            if (this.profile && shot.kind === 'advance') return 0;
            const definition = UnitDefinition.get(type);
            // A flying unit is answered only by anti-air (UnitFlight): no ground card can hit it before it lands.
            if (UnitFlight.airborne(shot.target))
                return definition.canAttackAir || definition.chainAttack ? 3 : 0;
            if (
                BuildingDefinition.get(shot.target.type) &&
                UnitDefinition.onlyAttacksBuildings(type)
            )
                return 3;
            if (
                clustered &&
                (definition.lobAttack ||
                    definition.spinAttack ||
                    definition.breathAttack ||
                    definition.chainAttack)
            )
                return 2;
            if (BuildingDefinition.get(shot.target.type) && definition.role === 'ranged') return 1;
            return 0;
        };
        const flightTarget = UnitFlight.airborne(shot.target);
        const costReady = ({ cost }) => (!urgent && hasIncome) || cost <= budget;
        const ranked = pool.filter(costReady);
        if (this.profile) {
            // A target's best counter gets a larger share, while the profile still favors its main cards.
            const nextShare = (unit) => (share(unit) + 1 / weight(unit)) / (1 + effect(unit) * 0.5);
            ranked.sort(
                (a, b) =>
                    (flightTarget ? effect(b) - effect(a) : 0) ||
                    nextShare(a) - nextShare(b) ||
                    weight(b) - weight(a) ||
                    b.cost - a.cost,
            );
        } else
            ranked.sort((a, b) => effect(b) - effect(a) || share(a) - share(b) || b.cost - a.cost);
        const unit = ranked[0];
        return unit?.cost <= budget ? unit : null;
    }

    // Runs the capability-owned launch rules of one stage (src/sim/capabilities/bot-launch-rules.js).
    runCapabilityLaunch(stage, context) {
        for (const rule of BOT_LAUNCH_RULES) {
            if (rule.stage !== stage) continue;
            const units = context.cards.filter(
                ({ type }) => UnitDefinition.get(type)[rule.capability],
            );
            if (!units.length) continue;
            const action = rule.shot({
                ...context,
                units,
                nearestShot: BotController.BOT_NEAREST_SHOT,
                maxReachOf: BotController.BOT_MAX_REACH_OF,
            });
            if (action) {
                this.fire(action.shot, action.unit, context.level, context.state.tick, true);
                return true;
            }
        }
        return false;
    }
    runLaunch(state) {
        const side = this.side,
            distance = BotController.distance,
            level = state.launchRangeLevel[side],
            main = BuildingDefinition.forRole('mainBase'),
            outpost = BuildingDefinition.forRole('outpost'),
            constructionCost = BuildingDefinition.get(outpost).construction.cost,
            // The cards with a round left (CardAmmo) are the ones the rules below choose from.
            cards = state.decks[side]
                .filter(
                    (type) =>
                        !LaunchRules.isHeroType(type) &&
                        AiCommandExecutor.hasRound(state, side, type),
                )
                .map((type) => ({ type, ...LaunchRules.payload(type) })),
            // Cards whose capability rule owns their shot never join ordinary targeting.
            deck = cards.filter(
                ({ type }) =>
                    !BOT_LAUNCH_RULES.some(
                        (rule) => rule.ownShotOnly && UnitDefinition.get(type)[rule.capability],
                    ),
            ),
            // A worker card (Definition workerCard) is launched only to build (captureShot), never to fight.
            combatDeck = deck.filter(({ type }) => !UnitDefinition.get(type).workerCard),
            groundDeck = combatDeck.filter(({ type }) => UnitDefinition.get(type).canAttackGround);
        const busy = new Set(
            this.commandExecutor.reservations().map(({ action }) => action.cannonId),
        );
        const buildings = state.buildings.filter((b) => b.side === side && b.alive !== false);
        const cannons = buildings.filter(
            (b) => LaunchRules.readyToLaunch(state, b) && !busy.has(b.id),
        );
        const harvestSites = new Set(
            state.units
                .filter((unit) => unit.alive && unit.side === side && unit.harvestJob)
                .map((unit) => unit.harvestJob.pointId),
        );
        const activeIncome = state.capturePoints.filter((point) => harvestSites.has(point.id));
        const base = buildings.find((b) => b.type === main),
            // A spore sac's captive (`unit.sporeSac`) is no threat and no target while it is bound.
            enemies = state.units.filter(
                (u) => u.alive && u.side === 1 - side && u.sporeSac === undefined,
            ),
            hostile = state.buildings.filter((b) => b.alive !== false && b.side === 1 - side),
            enemyBase = hostile.find((b) => b.type === main),
            hasIncome = LaunchRules.incomePerSecondFor(activeIncome, side) > 0;
        if (
            this.useHeroes &&
            BotHero.run(this, {
                state,
                cannons,
                enemies,
                enemyBase,
                level,
                nearestShot: BotController.BOT_NEAREST_SHOT,
                advanceShot: BotController.BOT_ADVANCE_SHOT,
            })
        )
            return;
        const threat =
            base &&
            BotController.nearestShot(
                cannons,
                enemies.filter((unit) => distance(unit, base) <= 900),
                groundDeck,
                level,
            );
        const budget =
            state.wallet[side] -
            buildings.reduce(
                (sum, b) =>
                    sum + (b.construction ? b.construction.cost - b.construction.invested : 0),
                0,
            );
        // The campaign's ally AI keeps a defence's cannons (BotDefense) instead of attacking.
        if (state.assault && this.side === 0) {
            BotDefense.run(this, {
                state,
                cards,
                groundDeck,
                cannons,
                enemies,
                hostile,
                enemyBase,
                hasIncome,
            });
            return;
        }
        if (this.operation) {
            if (base && enemies.some((unit) => distance(unit, base) <= 235))
                this.operation.stop(state, 'base-threat');
            else if (
                this.operation.decide({
                    state,
                    side,
                    world: this.session.sim.world,
                    cards,
                    cannons,
                    buildings,
                    enemies,
                    hostile,
                    enemyBase,
                    base,
                    level,
                    budget,
                })
            )
                return;
        }
        if (!cannons.length) return;
        if (threat) {
            const unit = this.chooseCombatUnit(
                threat,
                state,
                state.wallet[side],
                hasIncome,
                enemies,
                true,
            );
            if (unit) this.fire(threat, unit, level, state.tick, true);
            return;
        }
        if (
            enemyBase &&
            this.profile?.kind === 'theme' &&
            state.launchStats.launches[side] < this.profile.introVolleys
        ) {
            const featured = groundDeck.filter(
                (card) =>
                    this.profile.signature.includes(card.type) &&
                    card.cost <= budget &&
                    card.premiumCost <= state.premiumWallet[side],
            );
            if (featured.length) {
                const shot = BotController.advanceShot(cannons, enemyBase, featured);
                const unit = this.chooseCombatUnit(shot, state, budget, false, []);
                if (unit && this.fire(shot, unit, level, state.tick, true)) return;
            }
        }
        // A campaign boss that waits for its soldiers (BlightBoss `advance`) gets them where it asks.
        const call = side === 1 && state.blightBoss?.call;
        if (call) {
            const shot = BotController.shotAt(cannons, call, groundDeck, level),
                unit = shot && this.chooseCombatUnit(shot, state, budget, hasIncome, enemies);
            if (unit && this.fire(shot, unit, level, state.tick, true)) return;
        }
        const rules = { state, side, cards, cannons, hostile, enemyBase, level, distance };
        if (!this.operation && this.runCapabilityLaunch('opening', rules)) return;

        const objectives = this.captureObjectives(state);
        const preferredResource = this.profile?.preferredResource ?? 'premium';
        const capture = BotController.captureShot(
            cannons,
            objectives,
            deck,
            level,
            preferredResource,
        );
        const premiumTargets = hostile.filter((b) =>
            state.capturePoints.some(
                (point) => point.outpostId === b.id && BotController.hasOil(point),
            ),
        );
        if (level < 2) {
            const nextCapture = BotController.captureShot(
                cannons,
                objectives,
                deck,
                level + 1,
                preferredResource,
            );
            const unlocksCapture =
                nextCapture &&
                (!capture ||
                    (BotController.prefersResource(nextCapture.target, preferredResource) &&
                        !BotController.prefersResource(capture.target, preferredResource)));
            const unlocksPremiumAttack =
                !capture &&
                !BotController.nearestShot(cannons, premiumTargets, combatDeck, level) &&
                BotController.nearestShot(cannons, premiumTargets, combatDeck, level + 1);
            if (unlocksCapture || unlocksPremiumAttack) {
                const upgradeCost = LaunchRules.upgradeCost(level);
                if (budget >= upgradeCost) {
                    this.commandExecutor.offer({ type: 'UPGRADE_LAUNCH_RANGE' });
                    return;
                }
                if (hasIncome) return;
            }
        }
        const premiumShot = BotController.nearestShot(cannons, premiumTargets, combatDeck, level);
        if (
            premiumShot &&
            !BotController.hasOil(capture?.target) &&
            LaunchRules.incomePerSecondFor(activeIncome, side, 'premium') === 0
        ) {
            const unit = this.chooseCombatUnit(premiumShot, state, budget, hasIncome, enemies);
            if (unit) this.fire(premiumShot, unit, level, state.tick);
            return;
        }
        if (capture) {
            const spendable = budget - (capture.project ? 0 : constructionCost);
            const contested = enemies.some((unit) => distance(unit, capture.target) <= 300);
            const priority = ({ type }) => {
                const definition = UnitDefinition.get(type);
                if (contested) return definition.hp;
                const walk = Math.max(0, capture.distance - LaunchRules.maxReachOf(type, level));
                return -walk / definition.speed;
            };
            const worker = ({ type }) => Number(!!UnitDefinition.get(type).workerCard);
            const unit = capture.units
                .filter(
                    (unit) =>
                        unit.cost <= spendable && unit.premiumCost <= state.premiumWallet[side],
                )
                .sort(
                    (a, b) =>
                        // Uncontested, a worker card builds first.
                        (contested ? 0 : worker(b) - worker(a)) ||
                        priority(b) - priority(a) ||
                        a.cost - b.cost,
                )[0];
            if (unit) {
                this.fire(capture, unit, level, state.tick, true);
                return;
            }
            if (hasIncome) return;
        }

        let shot =
            BotController.nearestShot(cannons, enemies, groundDeck, level) ||
            premiumShot ||
            BotController.nearestShot(cannons, hostile, combatDeck, level);
        if (!shot && enemyBase && !objectives.some(({ supported }) => supported))
            shot = BotController.advanceShot(cannons, enemyBase, combatDeck);
        if (!shot) return;
        const unit = this.chooseCombatUnit(shot, state, budget, hasIncome, enemies);
        if (unit) this.fire(shot, unit, level, state.tick);
    }
}

export { BotController };
