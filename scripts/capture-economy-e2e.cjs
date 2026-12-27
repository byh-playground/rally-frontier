const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');

// Fixed mission states exercise the production capture/economy/combat steps. The UI
// scenario submits the range purchase through its native button and real RTC peers.
const root = path.resolve(__dirname, '..');
const htmlPath = path.resolve(process.argv[2] || path.join(root, 'index.html'));
const mode = process.env.QA_NETCODE_MODE || 'lockstep';
assert(['lockstep', 'rollback'].includes(mode), 'supported UI netcode mode');
const output = path.join(root, '.qa', 'capture-economy-' + mode);
const observer = `window.__economyE2E={ActiveViewState,MatchLifecycle,NetworkModuleLoader,ready:true};`;
(async () => {
    const server = await serveSource(htmlPath, { observer });
    const browser = await chromium.launch({
        channel: process.env.QA_BROWSER_CHANNEL || 'chromium',
        // These two isolated seats are on one machine. Let their real RTC sockets use
        // loopback rather than depending on multicast DNS across hosted runner interfaces.
        args: [
            '--allow-loopback-in-peer-connection',
            '--disable-features=WebRtcHideLocalIpsWithMdns',
        ],
    });
    const context = await browser.newContext({
        locale: 'ko-KR',
        viewport: { width: 1280, height: 800 },
    });
    // Observation only: preserve the browser's actual PeerConnections, SDP and DataChannels.
    await context.addInitScript(() => {
        const traces = (window.__economyRtcTrace = []);
        const Native = window.RTCPeerConnection;
        window.RTCPeerConnection = new Proxy(Native, {
            construct(target, args) {
                const pc = Reflect.construct(target, args);
                const row = { states: [], candidates: [] };
                traces.push(row);
                for (const name of [
                    'signalingstatechange',
                    'iceconnectionstatechange',
                    'connectionstatechange',
                ])
                    pc.addEventListener(name, () => {
                        row.states.push([
                            pc.signalingState,
                            pc.iceConnectionState,
                            pc.connectionState,
                        ]);
                    });
                pc.addEventListener('icecandidate', ({ candidate }) => {
                    if (candidate) row.candidates.push([candidate.type, candidate.protocol]);
                });
                return pc;
            },
        });
    });
    const page = await context.newPage(),
        pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    try {
        await routePinnedSDK(page);
        await page.goto(server.url + '?tps=20&role=host&netcode=' + mode, {
            waitUntil: 'domcontentloaded',
        });
        await page.waitForFunction(() => window.__economyE2E?.ready && window.RallyGamekit, null, {
            timeout: 60000,
        });
        const result = await page.evaluate(async () => {
            const { StrategySim } = await import(
                new URL('./src/sim/strategy-sim.js', location.href)
            );
            const { LaunchRules } = await import(
                new URL('./src/sim/launch-rules.js', location.href)
            );
            const { GameRuleDefinition } = await import(
                new URL('./src/core/game-rules.js', location.href)
            );
            const { BuildingDefinition } = await import(
                new URL('./src/definitions/buildings.js', location.href)
            );
            const { UnitDefinition } = await import(
                new URL('./src/definitions/units.js', location.href)
            );
            const { InteractionGeometry, TerrainNavigation } = await import(
                new URL('./src/sim/navigation.js', location.href)
            );
            const { ConstructionRules } = await import(
                new URL('./src/sim/construction-rules.js', location.href)
            );
            const { CAPTURE_RADIUS: CaptureRange } = await import(
                new URL('./src/definitions/combat-rules.js', location.href)
            );
            const { FP } = await import(new URL('./src/core/config.js', location.href));
            const check = (value, message, detail) => {
                if (!value) throw Error(message + (detail ? ': ' + JSON.stringify(detail) : ''));
            };
            // The opening is checked here on the real paths; the scenarios below exercise cannons, harvest and costs from a
            // full wallet, so they raise the starting wallet to the cap.
            {
                const { StartingResources } = await import(
                    new URL('./src/sim/starting-resources.js', location.href)
                );
                const match = StrategySim.createForMatch({ seed: 12345 });
                check(
                    match.wallet.join() === [250, 250].join() &&
                        match.premiumWallet.join() === [0, 0].join() &&
                        LaunchRules.startingWallet === LaunchRules.walletCap / 2,
                    'a match opens with half a food wallet and no oil',
                    [match.wallet, match.premiumWallet],
                );
                const stage = StartingResources.create({
                    campaign: {
                        pace: { incomeScale: 0.8 },
                        mission: { startingPremium: [300, 9999] },
                    },
                });
                check(
                    stage.wallet.join() === [250, 200].join() &&
                        stage.premiumWallet.join() === [300, LaunchRules.premiumWalletCap].join(),
                    'a campaign stage opens from the same rule: enemy food by pace, stage oil, both capped',
                    stage,
                );
            }
            LaunchRules.startingWallet = LaunchRules.walletCap;
            const rows = [],
                seed = 12345;
            function arena(tps = 20, count = 1) {
                const rules = GameRuleDefinition.resolve({ overrides: { simulation: { tps } } });
                const sim = new StrategySim(seed, rules),
                    state = sim.exportState();
                const map = structuredClone(state.mapDescriptor),
                    x = Math.round(map.width / 2),
                    y = Math.round(map.height / 2);
                map.terrain = {
                    layers: [],
                    ramps: [],
                    blockers: [],
                    riverPath: [],
                    riverBranches: [],
                    riverPolygon: [],
                    riverBranchPolygons: [],
                    riverHalfWidth: 0,
                    bridges: [],
                };
                state.mapDescriptor = map;
                state.units = [];
                state.projectiles = [];
                state.launchDeployments = [];
                state.capturePoints = Array.from({ length: count }, (_, i) => ({
                    id: 'economy-' + i,
                    x: x + ((i % 3) - 1) * 550,
                    y: y + Math.floor(i / 3) * 550,
                    owner: null,
                    outpostId: null,
                    enabled: true,
                    label: '거점' + i,
                    resourceType: 'basic',
                    extractedResources: 0,
                    production: LaunchRules.productionChannels(LaunchRules.outpostIncomePerSecond),
                }));
                for (const b of state.buildings) {
                    b.x = x + (b.side ? 1400 : -1400);
                    b.y = y - 1000;
                }
                sim.importState(state);
                return sim;
            }
            function step(sim, n, visit = () => {}) {
                for (let i = 0; i < n; i++) {
                    sim.stepSimulation();
                    visit(sim);
                }
            }
            function until(sim, seconds, predicate, observe = () => {}) {
                for (let i = 0; !predicate() && i < seconds * sim.tps; i++) step(sim, 1, observe);
                return predicate();
            }
            function start(sim, { workers = 1, contact = true, side = 0 } = {}) {
                const groups = [];
                for (const cp of sim.capturePoints) {
                    const ids = [];
                    for (let i = 0; i < Math.max(1, workers); i++) {
                        const a = (i * Math.PI * 2) / Math.max(1, workers);
                        ids.push(
                            sim.spawnUnit(
                                side,
                                'rice',
                                cp.x + Math.cos(a) * (contact ? 100 : 160),
                                cp.y + Math.sin(a) * (contact ? 100 : 160),
                            ).id,
                        );
                    }
                    groups.push(ids);
                }
                step(sim, 1);
                check(
                    sim.capturePoints.every((cp) => cp.owner === null && cp.outpostId),
                    'presence immediately starts a building without completed ownership',
                );
                const state = sim.exportState();
                if (!workers) state.units = [];
                else if (contact)
                    for (const [index, ids] of groups.entries()) {
                        const building = sim.buildings.find(
                            (b) => b.id === sim.capturePoints[index].outpostId,
                        );
                        for (const [i, id] of ids.entries()) {
                            const u = state.units.find((unit) => unit.id === id),
                                radius = sim.buildingClearanceDistance(u, building) + 0.75,
                                a = (i * Math.PI * 2) / workers;
                            u.x = building.x + Math.cos(a) * radius;
                            u.y = building.y + Math.sin(a) * radius;
                            u.fx = Math.round(u.x * FP);
                            u.fy = Math.round(u.y * FP);
                            u.constructionWork = null;
                        }
                    }
                sim.importState(state);
                step(sim, 1);
                return sim.capturePoints.map((cp) =>
                    sim.buildings.find((b) => b.id === cp.outpostId),
                );
            }
            function smallProjects(sim, buildings) {
                const state = sim.exportState(),
                    ids = buildings.map((b) => b.id);
                for (const b of state.buildings)
                    if (ids.includes(b.id)) {
                        b.construction = ConstructionRules.create(
                            { cost: 3, workRequired: 7, initialHpRatio: 0.1 },
                            sim.tick,
                        );
                        b.hp = ConstructionRules.healthAt(b.construction, b.maxHp, 0);
                    }
                sim.importState(state);
                return ids.map((id) => sim.buildings.find((b) => b.id === id));
            }
            function finish(sim, building, maxSeconds = 20) {
                for (let i = 0; i < maxSeconds * sim.tps && building.construction; i++)
                    sim.stepSimulation();
                check(building.construction === null, 'active workers finish their funded project');
            }
            function nextHitMission({
                cost = 75,
                workRequired = 375,
                paymentWork = 1,
                workDone = 0,
                power = 1,
                wallet = 50,
            } = {}) {
                const original = UnitDefinition.get('rice').construction.workPerHit;
                UnitDefinition.get('rice').construction.workPerHit = power;
                try {
                    const sim = arena(),
                        [initial] = start(sim);
                    step(sim, sim.tps - 1);
                    const state = sim.exportState(),
                        b = state.buildings.find((b) => b.id === initial.id);
                    b.construction = ConstructionRules.create(
                        { cost, workRequired, paymentWork, initialHpRatio: 0.1 },
                        1,
                    );
                    b.construction.workDone = workDone;
                    b.construction.invested = Math.floor(
                        (cost * Math.floor(workDone / paymentWork) * paymentWork) / workRequired,
                    );
                    b.hp = ConstructionRules.healthAt(b.construction, b.maxHp, workDone);
                    state.wallet[0] = wallet;
                    sim.importState(state);
                    sim.stepSimulation();
                    return {
                        sim,
                        building: sim.buildings.find((b) => b.id === initial.id),
                        events: sim.events.filter((e) => e.type === 'constructionHit'),
                    };
                } finally {
                    UnitDefinition.get('rice').construction.workPerHit = original;
                }
            }
            function restore(sim) {
                const copy = new StrategySim(seed, sim.rules);
                copy.importState(sim.exportState());
                check(
                    copy.checksum() === sim.checksum(),
                    'checkpoint restores authoritative checksum',
                );
                return copy;
            }
            function destroy(sim, building) {
                sim.applyDamage(1 - building.side, 'rice', building, true, 100000, null, {
                    sourceDamageResolved: true,
                });
            }
            const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
            function secureWithRice(sim, actor, cannon, target, supportDistance = 0) {
                const side = cannon.side;
                const level = sim.launchRangeLevel[side];
                const reach = distance(cannon, target);
                check(
                    reach <= LaunchRules.maxReachOf('rice', level) + supportDistance,
                    'launch can reach the deposit or its support area',
                );
                check(
                    sim.applyCommand(actor, {
                        type: 'LAUNCH',
                        cannonId: cannon.id,
                        unitType: 'rice',
                        holdMs: LaunchRules.holdFor(reach, 'rice', level),
                        x: target.x,
                        y: target.y,
                    }),
                    'launch toward deposit',
                );
                const projectiles = new Set(
                    sim.events
                        .filter(
                            (event) => event.type === 'launchFire' && event.cannonId === cannon.id,
                        )
                        .map((event) => event.projectileId),
                );
                let landed = false;
                for (let i = 0; i < 60 * sim.tps && (!landed || target.owner !== side); i++) {
                    sim.stepSimulation();
                    landed ||= sim.events.some(
                        (event) =>
                            event.type === 'launchLand' &&
                            projectiles.has(event.projectileId) &&
                            distance(event, target) <= LaunchRules.captureHoldRadius,
                    );
                }
                check(landed && target.owner === side, 'launch lands and the deposit is secured', {
                    target,
                    tick: sim.tick,
                    landed,
                });
                return sim.launchCannons(side).find((building) => building.id === target.outpostId);
            }
            function checkOilOpening(sim, actor, side, target) {
                const base = sim.launchCannons(side)[0];
                check(
                    distance(base, target) >
                        LaunchRules.maxReachOf('rice') + LaunchRules.captureHoldRadius,
                    'basic range cannot aim into the oil construction area',
                );
                const beforeUpgrade = restore(sim);
                check(
                    beforeUpgrade.applyCommand(actor, {
                        type: 'LAUNCH',
                        cannonId: base.id,
                        unitType: 'rice',
                        x: target.x,
                        y: target.y,
                        holdMs: LaunchRules.chargeMs,
                    }),
                    'basic range still launches toward the oil side',
                );
                const unbuilt = beforeUpgrade.capturePoints.find((p) => p.id === target.id);
                step(beforeUpgrade, 60 * beforeUpgrade.tps);
                check(
                    unbuilt.owner === null && unbuilt.outpostId === null,
                    'basic range leaves oil neutral',
                );
                check(
                    sim.applyCommand(actor, { type: 'UPGRADE_LAUNCH_RANGE' }),
                    'buy one upgrade from home',
                );
                const cannon = secureWithRice(sim, actor, base, target);
                check(
                    sim.launchRangeLevel[side] === 1 &&
                        sim.capturePoints
                            .filter((point) => point.owner === side)
                            .every((point) => point.fixed || point.id === target.id),
                    'the first upgrade earns the oil cannon without a forward expansion',
                );
                return cannon;
            }
            // The opening earns a forward cannon and keeps high resources contestable.
            {
                const sim = StrategySim.createForMatch({ seed }),
                    base = sim.launchCannons(0)[0],
                    point = (id) => sim.capturePoints.find((cp) => cp.id === id),
                    natural = point('natural-1'),
                    front = point('front-1'),
                    flank = point('flank-near-1'),
                    center = point('mid-center'),
                    premium = point('oil-near-1'),
                    enemyBase = sim.buildings.find((b) => b.id === 'base1');
                // Keep the target in play long enough to observe the mining and launch cycle.
                enemyBase.hp = enemyBase.maxHp = 100000;
                check(
                    sim.mapDescriptor.generation.accepted &&
                        sim.capturePoints.filter((point) => !point.fixed).length === 11 &&
                        sim.capturePoints.filter((cp) => cp.resourceType === 'premium').length ===
                            3 &&
                        center.resourceType === 'premium' &&
                        sim.capturePoints.every((cp) => cp.fixed || cp.owner === null),
                    'standard terrain has eleven neutral sites, two side oil sites and a contested center oil',
                    sim.mapDescriptor.generation,
                );
                const supplyOpening = StrategySim.createForMatch({ seed });
                const supplyHome = supplyOpening.launchCannons(0)[0];
                const supplyNatural = supplyOpening.capturePoints.find((p) => p.id === 'natural-1');
                secureWithRice(supplyOpening, 'host', supplyHome, supplyNatural);
                check(
                    supplyOpening.launchRangeLevel[0] === 0 && supplyOpening.premiumWallet[0] === 0,
                    'the supply-first opening takes ground before investing in range',
                );
                const centralDistance = distance(front, center);
                check(
                    centralDistance === distance(point('front-2'), center) &&
                        centralDistance > LaunchRules.maxReachOf('rice', 1) &&
                        centralDistance <= LaunchRules.maxReachOf('rice', 2),
                    'both sides retain direct third-tier support to the center',
                );
                const guest = StrategySim.createForMatch({ seed });
                const guestOil = guest.capturePoints.find((cp) => cp.id === 'oil-near-2');
                check(
                    guestOil.x + premium.x === sim.world.width &&
                        guestOil.y + premium.y === sim.world.height &&
                        distance(guest.world.bases[1], guestOil) === distance(base, premium),
                    'early oil is mirrored for equal first upgrade access',
                );
                checkOilOpening(guest, 'guest', 1, guestOil);
                const guestOilCaptureSeconds = guest.tick / guest.tps;
                const oilCannon = checkOilOpening(sim, 'host', 0, premium);
                const hostOilCaptureSeconds = sim.tick / sim.tps;
                check(
                    LaunchRules.productionRate(premium, 'basic') === 0 &&
                        LaunchRules.productionRate(premium, 'premium') ===
                            LaunchRules.oilOutpostIncomePerSecond &&
                        LaunchRules.oilOutpostIncomePerSecond ===
                            LaunchRules.outpostIncomePerSecond / 2,
                    'an oil field produces only oil, at half the rate of a food outpost',
                );
                const oilAtCapture = sim.premiumWallet[0];
                let sawCargo = false;
                let sawCannonContact = false;
                check(
                    until(
                        sim,
                        20,
                        () => sim.premiumWallet[0] > oilAtCapture,
                        () => {
                            sawCargo ||= sim.units.some(
                                (unit) =>
                                    unit.harvestJob?.pointId === premium.id &&
                                    unit.harvestJob.phase === 'returning' &&
                                    unit.harvestJob.resource === 'premium',
                            );
                            for (const event of sim.events) {
                                if (
                                    event.type !== 'harvestDelivered' ||
                                    event.pointId !== premium.id
                                )
                                    continue;
                                const carrier = sim.unitById.get(event.unitId);
                                const gap =
                                    Math.hypot(carrier.x - oilCannon.x, carrier.y - oilCannon.y) -
                                    sim.buildingClearanceDistance(carrier, oilCannon);
                                check(
                                    gap <= 2 / FP + 1e-9,
                                    'the carrying body meets the shared cannon collider before oil is paid',
                                    { gap, event },
                                );
                                sawCannonContact = true;
                            }
                        },
                    ) &&
                        sawCargo &&
                        sawCannonContact &&
                        premium.harvest.deliveredAmount === 5 &&
                        sim.premiumWallet[0] - oilAtCapture === 5,
                    'rice launched by the player carries oil back before the wallet is paid',
                );
                const corn = LaunchRules.payload('corn');
                for (
                    let i = 0;
                    i < 55 * sim.tps &&
                    (sim.wallet[0] < corn.cost || sim.premiumWallet[0] < corn.premiumCost);
                    i++
                )
                    sim.stepSimulation();
                const wallet = [sim.wallet[0], sim.premiumWallet[0]];
                check(
                    sim.applyCommand('host', {
                        type: 'LAUNCH',
                        cannonId: oilCannon.id,
                        unitType: 'corn',
                        holdMs: LaunchRules.chargeMs,
                        x: enemyBase.x,
                        y: enemyBase.y,
                    }) &&
                        wallet[0] - sim.wallet[0] === corn.cost &&
                        wallet[1] - sim.premiumWallet[0] === corn.premiumCost,
                    'mined premium and basic resources pay for a corn launch',
                );
                step(sim, sim.tps * 8);
                check(
                    sim.unitResultStats[0].corn.deployed === corn.count,
                    'all corn soldiers deploy',
                );
                // Each wallet pauses independently at its own cap.
                sim.wallet[0] = LaunchRules.walletCap;
                const oilBefore = sim.premiumWallet[0],
                    deliveredBefore = premium.harvest.deliveredAmount;
                check(
                    until(sim, 12, () => sim.premiumWallet[0] > oilBefore) &&
                        sim.wallet[0] === LaunchRules.walletCap &&
                        premium.harvest.deliveredAmount - deliveredBefore ===
                            sim.premiumWallet[0] - oilBefore,
                    'oil arrives independently while food is at capacity',
                );
                sim.wallet[0] = 0;
                sim.premiumWallet[0] = LaunchRules.premiumWalletCap;
                const supplyBefore = sim.harvestIncome.basic[0];
                const copy = restore(sim);
                check(
                    until(sim, 8, () => sim.wallet[0] > 0),
                    'home rice delivers after spending',
                );
                step(copy, sim.tick - copy.tick);
                check(
                    sim.wallet[0] === sim.harvestIncome.basic[0] - supplyBefore &&
                        sim.premiumWallet[0] === LaunchRules.premiumWalletCap &&
                        sim.checksum() === copy.checksum(),
                    'supply production continues with a capped oil wallet after restore',
                );
                // Rebuild a previously worked site for the other side.
                destroy(sim, oilCannon);
                check(
                    premium.owner === null && !premium.enabled,
                    'destroying the outpost leaves the site neutral and locked',
                );
                check(sim.spawnOutpost(premium, 1) === null, 'cannot bypass the rebuild cooldown');
                const rebuildTicks = sim.time.ceilTicks(
                    BuildingDefinition.get('outpost').rebuildCooldownMs,
                );
                const emptyField = sim.exportState();
                emptyField.units = [];
                emptyField.projectiles = [];
                emptyField.launchDeployments = [];
                sim.importState(emptyField);
                const reclaimed = point('oil-near-1');
                check(
                    reclaimed.rebuildUntilTick === sim.tick + rebuildTicks,
                    'restore preserves the site deadline',
                );
                step(sim, rebuildTicks - 1);
                check(!reclaimed.enabled && !reclaimed.outpostId, 'locked until the last tick');
                step(sim, 1);
                check(reclaimed.enabled, 'the empty site unlocks on its deadline');
                const rebuilt = sim.spawnOutpost(reclaimed, 1);
                sim.completeConstruction(rebuilt);
                check(
                    reclaimed.owner === 1 &&
                        LaunchRules.productionRate(reclaimed, 'basic') === 0 &&
                        LaunchRules.productionRate(reclaimed, 'premium') ===
                            LaunchRules.oilOutpostIncomePerSecond,
                    'a rebuilt oil field supplies its new owner with only oil',
                );
                sim.wallet[1] = LaunchRules.walletCap;
                sim.premiumWallet[1] = 0;
                step(sim, 4 * sim.tps);
                check(
                    sim.premiumWallet[1] === 0 &&
                        reclaimed.harvest.deliveredAmount === 0 &&
                        reclaimed.harvest.pickups.length > 0 &&
                        reclaimed.harvest.pickups.every((pickup) => pickup.resource === 'premium'),
                    'an unstaffed rebuilt field spawns fresh oil only without paying the owner',
                );
                rows.push({
                    scenario: 'both sides can choose oil from home or advance on supply',
                    hostOilCaptureSeconds,
                    guestOilCaptureSeconds,
                    independentCaps: true,
                    recapturedOilPerSecond: 5,
                    cornDeployed: sim.unitResultStats[0].corn.deployed,
                    distances: [
                        distance(base, natural),
                        distance(natural, front),
                        centralDistance,
                        distance(natural, flank),
                    ],
                    tick: sim.tick,
                });
            }
            // The player can buy a global range level with the starting wallet.
            {
                const sim = arena(),
                    base = sim.launchCannons(0)[0];
                check(
                    LaunchRules.maxReachOf('rice', 0) === 500 &&
                        LaunchRules.maxReachOf('pea', 0) === 425 &&
                        LaunchRules.maxReachOf('redbean', 0) === 375,
                    'initial short launch ranges',
                );
                check(
                    !sim.applyCommand('observer', { type: 'UPGRADE_LAUNCH_RANGE' }),
                    'spectator cannot buy range',
                );
                check(
                    sim.applyCommand('host', { type: 'UPGRADE_LAUNCH_RANGE' }) &&
                        sim.wallet[0] === 250 &&
                        sim.launchRangeLevel[0] === 1 &&
                        sim.launchRangeLevel[1] === 0,
                    '250 resource purchase upgrades only the buying side',
                );
                check(
                    !sim.applyCommand('host', { type: 'UPGRADE_LAUNCH_RANGE' }) &&
                        sim.wallet[0] === 250,
                    'insufficient wallet is rejected without spending',
                );
                sim.wallet[0] = 500;
                check(
                    sim.applyCommand('host', { type: 'UPGRADE_LAUNCH_RANGE' }) &&
                        sim.wallet[0] === 125 &&
                        sim.launchRangeLevel[0] === 2,
                    'second level costs375',
                );
                check(
                    !sim.applyCommand('host', { type: 'UPGRADE_LAUNCH_RANGE' }) &&
                        sim.wallet[0] === 125,
                    'third upgrade rejects insufficient basic and premium resources',
                );
                sim.wallet[0] = 500;
                const target = {
                    type: 'LAUNCH',
                    cannonId: base.id,
                    unitType: 'pea',
                    holdMs: 1500,
                    x: base.x,
                    y: base.y + 2000,
                };
                check(sim.applyCommand('host', target), 'upgraded cannon accepts normal launch');
                const fire = sim.events.find((e) => e.type === 'launchFire');
                check(
                    Math.abs(Math.hypot(fire.aimX - base.x, fire.aimY - base.y) - 1275) <= 1,
                    'authoritative launch consumes the upgraded grain range',
                    fire,
                );
                rows.push({
                    scenario: 'range purchases and authoritative launch',
                    level: sim.launchRangeLevel,
                    wallet: sim.wallet,
                    reach: 1275,
                });
            }
            // The first five rice run the prebuilt paddy through the ordinary harvest cycle.
            {
                const sim = StrategySim.createForMatch({ seed }),
                    home = sim.capturePoints.find((site) => site.fixed && site.owner === 0),
                    guestHome = sim.capturePoints.find((site) => site.fixed && site.owner === 1);
                check(
                    sim.wallet[0] === 500 &&
                        sim.premiumWallet[0] === 0 &&
                        LaunchRules.walletCap === 500,
                    'full starting basic wallet and empty premium wallet',
                );
                check(
                    LaunchRules.grain('rice').cost +
                        LaunchRules.upgradeCost(0) +
                        BuildingDefinition.get(BuildingDefinition.forRole('outpost')).construction
                            .cost ===
                        LaunchRules.startingWallet + 25,
                    'the opening upgrade, rice launch and oil construction need 25 additional food',
                );
                check(
                    LaunchRules.productionRate(home, 'basic') === 15 &&
                        LaunchRules.productionRate(guestHome, 'basic') === 15 &&
                        sim.capturePoints.every(
                            (point) =>
                                point.fixed ||
                                (point.resourceType === 'premium'
                                    ? LaunchRules.productionRate(point, 'basic') === 0 &&
                                      LaunchRules.productionRate(point, 'premium') ===
                                          LaunchRules.oilOutpostIncomePerSecond
                                    : LaunchRules.productionRate(point, 'basic') === 5 &&
                                      !point.production.premium),
                        ),
                    'prebuilt and claimable harvest sites use their configured rates',
                );
                for (const site of [home, guestHome]) {
                    const rice = sim.units.filter((unit) => unit.side === site.owner);
                    check(
                        rice.length === 5 && rice.every((unit) => unit.type === 'rice'),
                        'each base starts with exactly five ordinary rice soldiers',
                    );
                }
                step(sim, sim.tps);
                check(
                    home.harvest.nextPickupId === 4 &&
                        guestHome.harvest.nextPickupId === 4 &&
                        home.harvest.deliveredAmount === 0 &&
                        sim.wallet[0] === 500,
                    'both home paddies spawn three individual crops in a second without paying a full wallet',
                );
                sim.wallet[0] = 495;
                const copy = restore(sim);
                check(
                    until(sim, 8, () => sim.wallet[0] === 500) &&
                        home.harvest.deliveredAmount === 5 &&
                        sim.harvestIncome.basic[0] === 5,
                    'home income precisely matches the delivered crop and wallet room',
                );
                step(copy, sim.tick - copy.tick);
                check(sim.checksum() === copy.checksum(), 'home crop transport restores exactly');
                for (const unit of sim.units.filter((worker) => worker.side === 0))
                    sim.applyDamage(1, 'rice', unit, false, 100000, null, {
                        sourceDamageResolved: true,
                    });
                sim.wallet[0] = 0;
                step(sim, 6 * sim.tps);
                check(
                    sim.wallet[0] === 0 &&
                        sim.harvestIncome.basic[0] === 5 &&
                        home.harvest.pickups.length > 0,
                    'home produces crops without crediting the wallet when all carriers are gone',
                );
                rows.push({
                    scenario: 'five starting rice run the ordinary prebuilt home paddy',
                    delivered: home.harvest.deliveredAmount,
                    foodAfterLoss: sim.wallet[0],
                    checksum: sim.checksum(),
                });
            }

            // Start at capture-presence distance. No fixture moves workers into contact:
            // a symmetric crowd formerly stalled forever just outside the work radius.
            {
                const sim = arena(),
                    [tower] = start(sim, { workers: 20, contact: false });
                sim.wallet[0] = 500;
                const hits = [],
                    lastHits = new Map(),
                    begun = sim.tick,
                    checkpoint = restore(sim);
                for (let i = 0; i < 60 * sim.tps && tower.construction; i++) {
                    sim.stepSimulation();
                    checkpoint.stepSimulation();
                    check(
                        sim.checksum() === checkpoint.checksum(),
                        'crowd approach and hits restore identical futures',
                    );
                    for (const e of sim.events)
                        if (e.type === 'constructionHit') {
                            const worker = sim.unitById.get(e.sourceId);
                            check(
                                !lastHits.has(worker.id) ||
                                    sim.tick - lastHits.get(worker.id) >= sim.tps,
                                'crowd contact jitter cannot bypass the one-second hit cooldown',
                            );
                            lastHits.set(worker.id, sim.tick);
                            check(
                                sim.constructionContact(
                                    worker,
                                    tower,
                                    UnitDefinition.get(worker.type).construction.range,
                                ),
                                'crowd work requires real post-contact reach',
                            );
                            check(
                                Math.hypot(worker.x - tower.x, worker.y - tower.y) >=
                                    sim.buildingClearanceDistance(worker, tower) - 0.1,
                                'crowd worker never enters the building collider',
                            );
                            hits.push(e);
                        }
                }
                check(
                    tower.construction === null &&
                        sim.capturePoints[0].owner === 0 &&
                        hits.reduce((n, e) => n + e.workAdded, 0) === 250 &&
                        hits.reduce((n, e) => n + e.spend, 0) === 100,
                    'funded symmetric crowd completes 250 work and spends 100',
                    { hits: hits.length, work: tower.construction },
                );
                rows.push({
                    scenario:
                        'twenty workers approach through crowd contacts and complete without a funded stall',
                    elapsedTicks: sim.tick - begun,
                    work: 250,
                    spend: 100,
                    checksum: sim.checksum(),
                });
            }
            // One hit adds one work. Payment follows the project ratio independently
            // of the one-second body-charge cadence and the five visual meter cells.
            for (const tps of [10, 20, 30]) {
                const sim = arena(tps),
                    [building] = start(sim),
                    startTick = sim.tick,
                    hits = [];
                check(
                    building.construction.cost === 100 &&
                        building.construction.workRequired === 250 &&
                        building.construction.paymentWork === 5 &&
                        building.construction.workDone === 0 &&
                        building.hp === 50 &&
                        building.maxHp === 500,
                    'default project declares 100 cost and 250 work, with 50 of 500 HP at start',
                );
                check(
                    !sim.launchCannons(0).some((b) => b.id === building.id),
                    'unfinished project cannot launch',
                );
                step(sim, 4 * tps, (s) =>
                    hits.push(...s.events.filter((e) => e.type === 'constructionHit')),
                );
                check(
                    building.construction.workDone === 4 &&
                        building.construction.invested === 0 &&
                        hits.length === 4 &&
                        hits.every((e) => e.spend === 0),
                    'first four actual work hits cost zero',
                    { tps, work: building.construction.workDone, hits },
                );
                step(sim, tps);
                check(
                    building.construction.workDone === 5 && building.construction.invested === 2,
                    'fifth actual hit pays the first two supply',
                );
                rows.push({
                    scenario: 'one-second work cadence is independent of money thresholds',
                    tps,
                    elapsedTicks: sim.tick - startTick,
                    workDone: building.construction.workDone,
                    invested: building.construction.invested,
                });
            }
            {
                const sim = arena(),
                    [tower] = start(sim),
                    started = sim.tick,
                    hits = [];
                const hpBefore = tower.hp;
                sim.applyDamage(1, 'rice', tower, true, 25, null, { sourceDamageResolved: true });
                const damage = hpBefore - tower.hp;
                step(sim, 250 * sim.tps - 1, (s) =>
                    hits.push(...s.events.filter((e) => e.type === 'constructionHit')),
                );
                check(
                    tower.construction.workDone === 249 &&
                        tower.construction.invested === 98 &&
                        sim.capturePoints[0].owner === null,
                    '249 hits cannot complete a 250-work project',
                );
                const restored = restore(sim);
                step(restored, 1);
                step(sim, 1, (s) =>
                    hits.push(...s.events.filter((e) => e.type === 'constructionHit')),
                );
                check(
                    tower.construction === null &&
                        hits.length === 250 &&
                        hits.every((e, i) => e.spend === ((i + 1) % 5 === 0 ? 2 : 0)) &&
                        hits.reduce((n, e) => n + e.spend, 0) === 100 &&
                        sim.tick - started === 250 * sim.tps &&
                        sim.checksum() === restored.checksum(),
                    'one worker pays two supply on each fifth hit and finishes at 250 hits after a checkpoint',
                );
                check(
                    tower.hp === tower.maxHp - damage,
                    'work-proportional HP preserves damage through full completion',
                );
                rows.push({
                    scenario: 'full 250-hit project spends 100 and preserves damage',
                    elapsedTicks: sim.tick - started,
                    hits: hits.length,
                    spend: hits.reduce((n, e) => n + e.spend, 0),
                    hp: tower.hp,
                });
            }
            // Arbitrary project ratios must use the same actual-hit mechanic; no
            // five-hit rule may leak from the meter into work or payment resolution.
            {
                const cases = [];
                for (const [cost, workRequired, expected] of [
                    [3, 7, [0, 0, 1, 1, 2, 2, 3]],
                    [
                        75,
                        150,
                        Array.from({ length: 150 }, (_, i) => Math.floor((75 * (i + 1)) / 150)),
                    ],
                    [8, 3, [2, 5, 8]],
                    [0, 7, [0, 0, 0, 0, 0, 0, 0]],
                ]) {
                    const original = UnitDefinition.get('rice').construction.workPerHit;
                    try {
                        UnitDefinition.get('rice').construction.workPerHit = 1;
                        const sim = arena(),
                            [initial] = start(sim),
                            state = sim.exportState(),
                            b = state.buildings.find((b) => b.id === initial.id);
                        b.construction = ConstructionRules.create(
                            { cost, workRequired, initialHpRatio: 0.1 },
                            sim.tick,
                        );
                        sim.importState(state);
                        const invested = [];
                        step(sim, expected.length * sim.tps, (s) =>
                            invested.push(
                                ...s.events
                                    .filter((e) => e.type === 'constructionHit')
                                    .map((e) => e.invested),
                            ),
                        );
                        check(
                            JSON.stringify(invested) === JSON.stringify(expected),
                            'actual hits honor arbitrary cost/work integer boundaries',
                            { cost, workRequired, invested, expected },
                        );
                        if (expected.length === workRequired)
                            check(
                                sim.buildings.find((b) => b.id === initial.id).construction ===
                                    null,
                                'arbitrary ratio completes at its declared work requirement',
                            );
                        cases.push({ cost, workRequired, invested });
                    } finally {
                        UnitDefinition.get('rice').construction.workPerHit = original;
                    }
                }
                rows.push({ scenario: 'independent project price and required work', cases });
            }
            {
                const cases = [];
                for (const spec of [
                    { workDone: 0, power: 3, wallet: 0, expectedWork: 0, expectedSpend: 0 },
                    { workDone: 3, power: 3, wallet: 0, expectedWork: 3, expectedSpend: 0 },
                    { workDone: 4, power: 3, wallet: 1, expectedWork: 7, expectedSpend: 1 },
                    {
                        cost: 75,
                        workRequired: 150,
                        workDone: 3,
                        power: 3,
                        wallet: 10,
                        expectedWork: 6,
                        expectedSpend: 2,
                    },
                    {
                        cost: 75,
                        workRequired: 150,
                        workDone: 1,
                        power: 3,
                        wallet: 1,
                        expectedWork: 3,
                        expectedSpend: 1,
                    },
                    {
                        cost: 3,
                        workRequired: 2,
                        workDone: 0,
                        power: 3,
                        wallet: 1,
                        expectedWork: 1,
                        expectedSpend: 1,
                    },
                    { workDone: 374, power: 3, wallet: 1, expectedWork: 375, expectedSpend: 1 },
                ]) {
                    const { building, events } = nextHitMission(spec),
                        event = events[0];
                    if (spec.wallet === 0) {
                        check(
                            events.length === 0 &&
                                building.construction.workDone === spec.expectedWork,
                            'empty wallet pauses even work before the next payment boundary',
                            { spec, events },
                        );
                    } else {
                        check(
                            events.length === 1 &&
                                event.workDone === spec.expectedWork &&
                                event.spend === spec.expectedSpend,
                            'specialist work crosses boundaries, carries partial progress and respects wallet/cap',
                            { spec, events },
                        );
                    }
                    if (spec.expectedWork === (spec.workRequired || 375))
                        check(
                            building.construction === null,
                            'specialist final hit cannot exceed remaining work',
                        );
                    cases.push({
                        power: spec.power,
                        previousWork: spec.workDone,
                        workDone: event?.workDone ?? building.construction.workDone,
                        workAdded: event?.workAdded ?? 0,
                        spend: event?.spend ?? 0,
                    });
                }
                rows.push({
                    scenario: 'specialist contribution and partial affordable work use common hits',
                    cases,
                });
            }
            {
                const sim = arena(),
                    [tower] = start(sim, { workers: 3 }),
                    started = sim.tick,
                    hits = [],
                    completed = [];
                step(sim, 84 * sim.tps, (s) => {
                    hits.push(...s.events.filter((e) => e.type === 'constructionHit'));
                    completed.push(...s.events.filter((e) => e.type === 'captureComplete'));
                });
                check(
                    tower.construction === null &&
                        hits.length === 250 &&
                        completed.length === 1 &&
                        hits.reduce((n, e) => n + e.spend, 0) === 100,
                    'three actual workers finish 250 work in 84 seconds and charge exactly 100',
                );
                const last = nextHitMission({
                    cost: 100,
                    workRequired: 250,
                    paymentWork: 5,
                    workDone: 249,
                    power: 3,
                    wallet: 2,
                });
                check(
                    last.events.length === 1 &&
                        last.events[0].workAdded === 1 &&
                        last.events[0].spend === 2 &&
                        last.building.construction === null,
                    'final specialist hit caps work and payment',
                );
                rows.push({
                    scenario:
                        'multiple workers accelerate while completion and total payment stay exact',
                    durationTicks: sim.tick - started,
                    spend: hits.reduce((n, e) => n + e.spend, 0),
                    completeEvents: completed.length,
                });
            }
            // No work is performed while the wallet is empty, including before
            // the next payment threshold; funding still requires a new body hit.
            {
                const grouped = { cost: 100, workRequired: 250, paymentWork: 5 };
                for (let workDone = 0; workDone < 4; workDone++) {
                    const { events, building } = nextHitMission({
                        ...grouped,
                        workDone,
                        wallet: 0,
                    });
                    check(
                        events.length === 0 && building.construction.workDone === workDone,
                        'zero wallet pauses work even before the next payment',
                    );
                }
                const prefix = nextHitMission({ ...grouped, workDone: 3, power: 3, wallet: 1 });
                check(
                    prefix.events.length === 1 &&
                        prefix.events[0].workDone === 4 &&
                        prefix.events[0].spend === 0,
                    'a multiwork hit stops at four when the wallet cannot cover the two-supply payment',
                    prefix.events,
                );
                const {
                    sim,
                    building: tower,
                    events,
                } = nextHitMission({
                    ...grouped,
                    workDone: 4,
                    wallet: 1,
                });
                check(
                    events.length === 0 &&
                        tower.construction.workDone === 4 &&
                        tower.construction.invested === 0,
                    'one supply cannot cross the two-supply payment boundary',
                );
                sim.wallet[0] = 2;
                step(sim, 1);
                check(tower.construction.workDone === 4, 'funding alone cannot create work');
                step(sim, sim.tps - 1);
                check(
                    tower.construction.workDone === 4,
                    'resumed worker still needs a whole work cycle',
                );
                step(sim, 1);
                check(
                    tower.construction.workDone === 5 &&
                        tower.construction.invested === 2 &&
                        sim.wallet[0] === 0,
                    'funded worker crosses the threshold on the next actual hit',
                );
                rows.push({
                    scenario: 'zero wallet pauses work and grouped payments resume when funded',
                    workDone: tower.construction.workDone,
                    invested: tower.construction.invested,
                });
            }
            // Without workers the project has no autonomous progress of any kind.
            {
                const sim = arena(),
                    [tower] = start(sim, { workers: 0 });
                step(sim, 15 * sim.tps);
                check(
                    tower.construction.workDone === 0 &&
                        tower.construction.invested === 0 &&
                        tower.hp === 50,
                    'worker absence cannot grant free work or paid work',
                );
                rows.push({
                    scenario: 'no workers means no autonomous construction',
                    workDone: tower.construction.workDone,
                });
                for (const leave of [false, true]) {
                    const world = arena(),
                        [site] = start(world);
                    step(world, 2 * world.tps);
                    const workDone = site.construction.workDone;
                    if (leave) {
                        const state = world.exportState();
                        for (const u of state.units) {
                            u.x += 2000;
                            u.fx = Math.round(u.x * FP);
                        }
                        world.importState(state);
                    } else
                        for (const u of world.units)
                            world.applyDamage(1, 'rice', u, false, 100000, null, {
                                sourceDamageResolved: true,
                            });
                    step(world, 3 * world.tps);
                    const current = world.buildings.find((b) => b.id === site.id);
                    check(
                        current.construction.workDone === workDone,
                        'dead or departing workers cannot add even free work',
                        { leave, workDone, actual: current.construction.workDone },
                    );
                    rows.push({
                        scenario: leave
                            ? 'workers leaving stops construction'
                            : 'worker death stops construction',
                        workDone,
                    });
                }
            }
            // The approach uses the same physical envelope as movement: no center
            // teleport or work from175-pixel capture presence distance is allowed.
            {
                const sim = arena(),
                    [tower] = start(sim, { contact: false }),
                    worker = sim.units[0],
                    before = Math.hypot(worker.x - tower.x, worker.y - tower.y),
                    started = sim.tick;
                let firstHit = null;
                step(sim, 4 * sim.tps, (s) => {
                    const distance = Math.hypot(worker.x - tower.x, worker.y - tower.y);
                    check(
                        distance >= sim.buildingClearanceDistance(worker, tower) - 0.1,
                        'construction approach stays outside the building collider',
                        { distance },
                    );
                    for (const e of s.events)
                        if (e.type === 'constructionHit' && firstHit === null) {
                            firstHit = s.tick;
                            check(
                                distance <=
                                    sim.interactionDistance(
                                        worker,
                                        tower,
                                        'construction',
                                        UnitDefinition.get(worker.type).construction.range,
                                    ) +
                                        0.1,
                                'work hit requires common construction contact',
                            );
                        }
                });
                check(
                    before > sim.buildingClearanceDistance(worker, tower) &&
                        firstHit > started + sim.tps,
                    'travel precedes the one-second work cycle',
                    { before, started, firstHit },
                );
                rows.push({
                    scenario: 'worker approaches the common interaction region before working',
                    before,
                    firstHit,
                });
            }
            // Geometric proximity cannot bypass a wall or an unconnected terrain
            // level. Both fixtures keep the worker and tower outside obstacle interiors.
            {
                const sim = arena(),
                    [initial] = start(sim),
                    state = sim.exportState();
                state.mapDescriptor = structuredClone(state.mapDescriptor);
                state.mapDescriptor.terrain.blockers = [
                    {
                        id: 'construction-wall',
                        kind: 'wall',
                        points: [
                            { x: initial.x + 49, y: initial.y - 500 },
                            { x: initial.x + 51, y: initial.y - 500 },
                            { x: initial.x + 51, y: initial.y + 500 },
                            { x: initial.x + 49, y: initial.y + 500 },
                        ],
                    },
                ];
                sim.importState(state);
                let tower = sim.buildings.find((b) => b.id === initial.id);
                const worker = sim.units[0];
                check(
                    sim.world.terrain.field.polygonCircleClear(
                        worker.x,
                        worker.y,
                        sim.unitRadius(worker.type),
                    ),
                    'wall fixture worker circle starts outside its collider',
                );
                // The fixture places the worker 0.75 outside the wall (start() with contact); it has since stepped
                // once and backs off during its cooldown, so the placement distance is checked, not its position.
                check(
                    sim.buildingClearanceDistance(worker, tower) + 0.75 <=
                        InteractionGeometry.reach(
                            worker,
                            tower,
                            'construction',
                            UnitDefinition.get(worker.type).construction.range,
                        ),
                    'wall fixture is geometrically within the actual construction reach',
                );
                check(
                    !sim.world.terrain.field.polygonSegmentClear(
                        worker.x,
                        worker.y,
                        tower.x,
                        tower.y,
                        0,
                    ),
                    'wall fixture blocks the worker-to-building line',
                );
                step(sim, 2 * sim.tps);
                check(
                    tower.construction.workDone === 0,
                    'a nearby worker cannot construct through a wall',
                );
                const opened = sim.exportState();
                opened.mapDescriptor = structuredClone(opened.mapDescriptor);
                opened.mapDescriptor.terrain.blockers = [];
                sim.importState(opened);
                tower = sim.buildings.find((b) => b.id === initial.id);
                step(sim, 4 * sim.tps);
                check(
                    tower.construction.workDone > 0,
                    'removing the wall permits ordinary approach and construction',
                );
                rows.push({
                    scenario: 'wall blocks nearby work, removing it permits contribution',
                    resumedWork: tower.construction.workDone,
                });
                const level = arena(),
                    [site] = start(level),
                    raised = level.exportState();
                raised.mapDescriptor = structuredClone(raised.mapDescriptor);
                raised.units[0].x = site.x + 65.5;
                raised.units[0].fx = Math.round(raised.units[0].x * FP);
                raised.mapDescriptor.terrain.layers = [
                    {
                        id: 'construction-opposite-level',
                        level: 2,
                        points: [
                            { x: site.x + 52, y: site.y - 500 },
                            { x: site.x + 600, y: site.y - 500 },
                            { x: site.x + 600, y: site.y + 500 },
                            { x: site.x + 52, y: site.y + 500 },
                        ],
                    },
                ];
                level.importState(raised);
                const builder = level.units[0],
                    actual = level.buildings.find((b) => b.id === site.id);
                check(
                    level.terrainLevelAt(builder.x, builder.y) === 2 &&
                        level.terrainLevelAt(actual.x, actual.y) === 0,
                    'level fixture places nearby worker and tower on different levels without a ramp',
                );
                check(
                    Math.hypot(builder.x - actual.x, builder.y - actual.y) <=
                        InteractionGeometry.reach(
                            builder,
                            actual,
                            'construction',
                            UnitDefinition.get(builder.type).construction.range,
                        ),
                    'opposite-level fixture is geometrically within the actual construction reach',
                );
                step(level, 2 * level.tps);
                check(
                    actual.construction.workDone === 0,
                    'a nearby worker cannot construct across an unconnected level boundary',
                );
                rows.push({
                    scenario: 'unconnected terrain levels block nearby work',
                    workDone: actual.construction.workDone,
                });
            }
            // Contact is insufficient while recovering or airborne from a real impulse.
            {
                const sim = arena(),
                    [tower] = start(sim),
                    worker = sim.units[0];
                sim.navigation.motion.applyImpulse(
                    worker,
                    { x: 0, y: 0, z: 2000 * sim.mass(worker) },
                    { sourceId: 'work-airborne', originX: worker.x, originY: worker.y },
                );
                const recoveryUntil = worker.impactMotion.recoverUntilTick,
                    hits = [];
                while (sim.tick < recoveryUntil) {
                    sim.stepSimulation();
                    hits.push(...sim.events.filter((e) => e.type === 'constructionHit'));
                }
                check(
                    hits.length === 0 && tower.construction.workDone === 0,
                    'airborne and recovery ticks cannot produce work hits',
                );
                step(sim, 2 * sim.tps);
                check(
                    tower.construction.workDone >= 1,
                    'grounded recovered worker resumes real work',
                );
                rows.push({
                    scenario: 'impulse air and recovery block construction, landing resumes',
                    recoveryUntil,
                    workDone: tower.construction.workDone,
                });
            }
            // Assigned workers defend against actual hits without chasing retreating enemies.
            {
                const sim = arena(),
                    [tower] = start(sim),
                    worker = sim.units[0];
                worker.hp = worker.maxHp = 10000;
                const enemies = [
                    sim.spawnUnit(1, 'rice', worker.x, worker.y + 39),
                    sim.spawnUnit(1, 'rice', worker.x, worker.y - 34),
                ];
                for (const enemy of enemies) {
                    enemy.hp = enemy.maxHp = 10000;
                    enemy.combat.cooldownUntil = enemy.combat.moveRecoveryUntil =
                        sim.tick + 10 * sim.tps;
                }
                const workBeforeContact = tower.construction.workDone;
                const workerHits = (world) =>
                    world.events.filter((e) => e.type === 'hit' && e.sourceId === worker.id);
                step(sim, 2 * sim.tps, (world) =>
                    check(
                        workerHits(world).length === 0 && worker.hp === worker.maxHp,
                        'nearby enemies that have not attacked do not interrupt work',
                    ),
                );
                check(
                    tower.construction.workDone > workBeforeContact,
                    'worker keeps building near passive enemies',
                );
                // Exercise the real projectile impact path with no owner on the shell.
                const mortar = BuildingDefinition.get('base').mortar;
                sim.fireMortar(
                    { id: null, side: 1, type: 'base', x: worker.x + 300, y: worker.y },
                    worker,
                    mortar,
                );
                let shellHit;
                for (let i = 0; i <= sim.time.ceilTicks(mortar.flightMs) && !shellHit; i++) {
                    step(sim, 1);
                    shellHit = sim.events.find((e) => e.type === 'hit' && e.targetId === worker.id);
                    check(
                        workerHits(sim).length === 0,
                        'an incoming shell does not trigger defense',
                    );
                }
                check(
                    sim.events.some((e) => e.type === 'mortarImpact') &&
                        shellHit?.sourceId === null &&
                        worker.hp < worker.maxHp &&
                        worker.constructionWork?.phase === 'defend',
                    'actual shell damage without an owner puts the worker in defense mode',
                );
                const workBeforeHit = tower.construction.workDone;
                const copy = restore(sim);
                const hits = [];
                step(sim, 2 * sim.tps, (world) => {
                    hits.push(...workerHits(world));
                    copy.stepSimulation();
                    check(
                        world.checksum() === copy.checksum(),
                        'checkpoint retains the defense phase after ownerless shell damage',
                    );
                });
                check(
                    hits.length > 0 &&
                        hits.every((hit) => enemies.some((enemy) => enemy.id === hit.targetId)),
                    'worker fights reachable enemies even when they did not fire the shell',
                );
                check(
                    tower.construction.workDone === workBeforeHit &&
                        worker.constructionWork?.phase === 'defend',
                    'defense pauses work while enemies are within reach',
                );
                for (const [index, enemy] of enemies.entries()) {
                    enemy.x = tower.x + 260;
                    enemy.y = tower.y + 60 * index;
                    enemy.fx = Math.round(enemy.x * FP);
                    enemy.fy = Math.round(enemy.y * FP);
                }
                step(sim, 3 * sim.tps, (world) =>
                    check(
                        workerHits(world).length === 0 &&
                            worker.constructionWork?.targetId === tower.id,
                        'worker stays on the project as enemies retreat',
                    ),
                );
                check(
                    tower.construction.workDone > workBeforeHit,
                    'worker resumes construction while retreating enemies are still alive',
                );
                rows.push({
                    scenario:
                        'ownerless shell damage triggers construction defense without chasing',
                    damageSource: shellHit.sourceId,
                    combatHits: hits.length,
                    resumedWork: tower.construction.workDone,
                });
            }
            // Contested sites and unfinished cannons preserve their existing contracts.
            {
                const contested = arena(),
                    cp = contested.capturePoints[0];
                contested.spawnUnit(0, 'rice', cp.x + 100, cp.y);
                contested.spawnUnit(1, 'rice', cp.x - 100, cp.y);
                step(contested, 1);
                check(
                    cp.owner === null && cp.outpostId === null && cp.enabled,
                    'opposing presence cannot start construction',
                );
                const sim = arena(),
                    [tower] = start(sim),
                    wallet = sim.wallet[0];
                check(
                    !sim.applyCommand('host', {
                        type: 'LAUNCH',
                        cannonId: tower.id,
                        unitType: 'rice',
                        holdMs: 1500,
                        x: tower.x,
                        y: tower.y + 1000,
                    }) && sim.wallet[0] === wallet,
                    'unfinished cannon rejects launch without spending',
                );
                rows.push({ scenario: 'contested capture and unfinished cannon reject', wallet });
                // Standing enemy soldiers cannot immediately rebuild a destroyed outpost.
                // Exercise both finished and unfinished projects through the normal capture loop.
                for (const complete of [false, true]) {
                    const match = arena(),
                        point = match.capturePoints[0],
                        original = match.spawnOutpost(point, 0),
                        cooldown = match.time.ceilTicks(
                            BuildingDefinition.get('outpost').rebuildCooldownMs,
                        );
                    if (complete) match.completeConstruction(original);
                    destroy(match, original);
                    const soldier = match.spawnUnit(1, 'rice', point.x + 100, point.y);
                    soldier.combat.moveRecoveryUntil = soldier.combat.cooldownUntil =
                        Number.MAX_SAFE_INTEGER;
                    step(match, cooldown - 1, () => {
                        check(
                            !point.enabled && !point.outpostId && point.owner === null,
                            'enemy presence cannot rebuild during cooldown',
                        );
                    });
                    step(match, 1);
                    const successor = match.buildings.find((b) => b.id === point.outpostId);
                    check(
                        successor?.side === 1 &&
                            successor.id !== original.id &&
                            successor.construction &&
                            point.rebuildUntilTick === undefined,
                        'normal enemy construction resumes at the deadline',
                    );
                    rows.push({
                        scenario: 'outpost rebuild cooldown',
                        complete,
                        cooldownMs: (cooldown * 1000) / match.tps,
                    });
                }
            }
            // A full purse cannot acknowledge or erase a load that reached the cannon.
            {
                const sim = arena(),
                    [tower] = start(sim),
                    [field] = sim.capturePoints;
                sim.completeConstruction(tower);
                sim.wallet[0] = LaunchRules.walletCap;
                const worker = sim.units[0];
                let deposits = 0;
                const observe = () => {
                    deposits += sim.events.filter(
                        (event) => event.type === 'harvestDelivered' && event.pointId === field.id,
                    ).length;
                };
                check(
                    until(
                        sim,
                        12,
                        () =>
                            worker.harvestJob?.phase === 'returning' &&
                            Math.hypot(worker.x - tower.x, worker.y - tower.y) -
                                sim.buildingClearanceDistance(worker, tower) <=
                                2 / FP + 1e-9,
                        observe,
                    ) &&
                        field.harvest.nextPickupId >= 2 &&
                        deposits === 0 &&
                        field.harvest.deliveredAmount === 0 &&
                        sim.wallet[0] === LaunchRules.walletCap,
                    'full wallet keeps the load even at the cannon contact and emits no delivery',
                );
                sim.wallet[0] -= 4;
                step(sim, 2 * sim.tps, observe);
                check(
                    sim.harvestIncome.basic[0] === 0 &&
                        worker.harvestJob.phase === 'returning' &&
                        field.harvest.deliveredAmount === 0 &&
                        sim.wallet[0] === LaunchRules.walletCap - 4 &&
                        deposits === 0,
                    'four free spaces cannot split a crop into partial credits',
                );
                sim.wallet[0]--;
                const checkpoint = restore(sim);
                check(
                    until(sim, 3, () => sim.harvestIncome.basic[0] === 5, observe) &&
                        field.harvest.deliveredAmount === 5 &&
                        sim.harvestIncome.premium[0] === 0 &&
                        sim.wallet[0] === LaunchRules.walletCap &&
                        deposits === 1,
                    'a forward food crop is credited as a single delivery of five',
                );
                step(checkpoint, sim.tick - checkpoint.tick);
                check(
                    sim.checksum() === checkpoint.checksum(),
                    'restoring a held crop credits the exact same balance',
                );
                rows.push({
                    scenario: 'wallet waits for room for a whole crop and credits exactly five',
                    credits: sim.harvestIncome.basic[0],
                    deposits,
                    wallet: sim.wallet[0],
                    checksum: sim.checksum(),
                });
            }
            // When the outpost grows one crop at a time, five idle troops each get a turn.
            {
                const sim = arena(),
                    [tower] = start(sim, { workers: 5 }),
                    [site] = sim.capturePoints;
                sim.completeConstruction(tower);
                sim.wallet[0] = 0;
                const crew = sim.units.filter((unit) => unit.side === 0);
                step(sim, sim.tps - 1);
                const positions = crew.map(({ x, y }) => ({ x, y }));
                step(sim, 1);
                const [crop] = site.harvest.pickups;
                check(crop, 'the first crop is still visible while the first worker approaches');
                const distances = positions.map(({ x, y }) => Math.hypot(x - crop.x, y - crop.y));
                const closest = crew[distances.indexOf(Math.min(...distances))];
                const waiting = crew.filter((unit) => unit !== closest);
                check(
                    closest.harvestJob.phase !== 'waiting' &&
                        !Object.hasOwn(closest.harvestJob, 'missedTurns') &&
                        waiting.every((unit) => unit.harvestJob.missedTurns === 1),
                    'distance breaks the first tie and reservation consumes the winner’s wait',
                );
                const claims = [closest.id];
                const checkpoint = restore(sim);
                step(sim, sim.tps - 1);
                check(
                    waiting.every((unit) => unit.harvestJob.missedTurns === 1),
                    'waiting without a new assignment does not add any missed turns',
                );
                while (claims.length < crew.length && sim.tick < sim.tps * 8) {
                    const idle = crew.filter((unit) => unit.harvestJob.phase === 'waiting');
                    step(sim, 1);
                    for (const unit of idle)
                        if (unit.harvestJob.phase !== 'waiting') claims.push(unit.id);
                }
                check(
                    claims.length === 5 && new Set(claims).size === 5,
                    'waiting workers all get a pickup before a returning carrier gets a second turn',
                    claims,
                );
                step(checkpoint, sim.tick - checkpoint.tick);
                check(sim.checksum() === checkpoint.checksum(), 'pickup priority survives restore');
                rows.push({ scenario: 'five workers share five successive crops', claims });
            }
            // A distant visible raider cannot idle either kind of harvest site.
            for (const home of [true, false]) {
                const sim = home
                    ? StrategySim.createForMatch({
                          seed,
                          rules: GameRuleDefinition.resolve({ presetId: 'small-field' }),
                      })
                    : arena();
                if (!home) {
                    const [tower] = start(sim, { workers: 5 });
                    sim.completeConstruction(tower);
                }
                const site = sim.capturePoints.find((point) => point.owner === 0);
                const visitor = sim.spawnUnit(1, 'walnut', site.x + 210, site.y);
                visitor.holdPost = { x: visitor.x, y: visitor.y };
                visitor.combat.cooldownUntil = Number.MAX_SAFE_INTEGER;
                visitor.hp = visitor.maxHp = 100000;
                sim.wallet[0] = 0;
                check(
                    sim.units.some(
                        (unit) =>
                            unit.side === 0 &&
                            Math.hypot(unit.x - visitor.x, unit.y - visitor.y) <
                                UnitDefinition.get(unit.type).sight,
                    ),
                    'a hostile soldier starts within worker vision',
                );
                const deliveries = [];
                const watch = () => {
                    check(
                        sim.units
                            .filter(
                                (unit) => unit.side === 0 && unit.harvestJob?.pointId === site.id,
                            )
                            .every((unit) => unit.target !== visitor.id),
                        'carriers do not attack an enemy who never hits them',
                    );
                    deliveries.push(
                        ...sim.events.filter(
                            (event) =>
                                event.type === 'harvestDelivered' && event.pointId === site.id,
                        ),
                    );
                };
                check(
                    until(sim, 10, () => deliveries.length >= 2, watch) &&
                        sim.harvestIncome.basic[0] ===
                            deliveries.reduce((total, event) => total + event.credited, 0),
                    'carrying and actual wallet income continue around the visible raider',
                );
                rows.push({
                    scenario: 'a nearby enemy cannot stop workers without attacking',
                    home,
                    credits: sim.harvestIncome.basic[0],
                    deliveries: deliveries.length,
                });
            }
            // One direct hit changes one worker's target. Its cargo resumes after the attacker leaves.
            {
                const sim = arena(),
                    [tower] = start(sim, { workers: 5 }),
                    [site] = sim.capturePoints;
                sim.completeConstruction(tower);
                sim.wallet[0] = 0;
                const carrying = () =>
                    sim.units.find(
                        (unit) => unit.side === 0 && unit.harvestJob?.phase === 'returning',
                    );
                check(until(sim, 8, carrying), 'a worker holds a real crop before the attack');
                const carrier = carrying();
                const originalLoad = carrier.harvestJob;
                const dx = carrier.x - site.x;
                const dy = carrier.y - site.y;
                const length = Math.hypot(dx, dy);
                const reach = Math.min(length + 38, CaptureRange - 10);
                const raider = sim.spawnUnit(
                    1,
                    'walnut',
                    site.x + (dx * reach) / length,
                    site.y + (dy * reach) / length,
                );
                raider.holdPost = { x: raider.x, y: raider.y };
                raider.combat.cooldownUntil = Number.MAX_SAFE_INTEGER;
                raider.hp = raider.maxHp = 100000;
                sim.applyDamage(1, raider.type, carrier, false, 3, raider.id, {
                    sourceDamageResolved: true,
                });
                check(
                    carrier.harvestJob?.retaliateId === raider.id,
                    'the actual attacker is remembered by the worker who was hit',
                );
                let fought = false;
                const defend = () => {
                    fought ||= sim.events.some(
                        (event) =>
                            event.type === 'hit' &&
                            event.sourceId === carrier.id &&
                            event.targetId === raider.id,
                    );
                    check(
                        sim.units
                            .filter((unit) => unit.side === 0 && unit.id !== carrier.id)
                            .every((unit) => unit.target !== raider.id),
                        'only the worker who took direct damage retaliates',
                    );
                };
                check(
                    until(sim, 5, () => fought, defend) && carrier.harvestJob === originalLoad,
                    'the struck worker retaliates with its cargo held',
                );
                const checkpoint = restore(sim);
                const withdraw = (match) => {
                    const enemy = match.unitById.get(raider.id);
                    enemy.x = site.x + CaptureRange + 50;
                    enemy.y = site.y;
                    enemy.fx = Math.round(enemy.x * FP);
                    enemy.fy = Math.round(enemy.y * FP);
                    enemy.holdPost = { x: enemy.x, y: enemy.y };
                };
                withdraw(sim);
                withdraw(checkpoint);
                const started = sim.tick;
                let resumed = null;
                check(
                    until(
                        sim,
                        10,
                        () => resumed,
                        () => {
                            resumed = sim.events.find(
                                (event) =>
                                    event.type === 'harvestDelivered' &&
                                    event.unitId === carrier.id,
                            );
                        },
                    ) &&
                        resumed.credited === 5 &&
                        carrier.harvestJob?.retaliateId == null &&
                        carrier.target !== raider.id,
                    'the carrier resumes and pays its same crop when the attacker leaves the site',
                );
                step(checkpoint, sim.tick - started);
                check(
                    sim.checksum() === checkpoint.checksum(),
                    'mid-defense save restores the same delivery',
                );
                rows.push({
                    scenario: 'directly hit carrier defends alone and resumes its original load',
                    credited: resumed.credited,
                    checksum: sim.checksum(),
                });
            }
            // Global range, capture income and loss remain part of the worker scenario.
            {
                const sim = arena(),
                    [tower] = start(sim, { workers: 0 }),
                    [field] = sim.capturePoints;
                sim.completeConstruction(tower);
                sim.wallet[0] = 0;
                const stationed = (type, count, radius) =>
                    Array.from({ length: count }, (_, index) => {
                        const angle = (index * Math.PI * 2) / count;
                        return sim.spawnUnit(
                            0,
                            type,
                            field.x + Math.cos(angle) * radius,
                            field.y + Math.sin(angle) * radius,
                        );
                    });
                const expensive = stationed('walnut', 5, 120);
                const carriers = (game) =>
                    game.units.filter(
                        (unit) => unit.alive && unit.harvestJob?.pointId === field.id,
                    );
                let maxCarriers = 0;
                const watch = () => {
                    maxCarriers = Math.max(maxCarriers, carriers(sim).length);
                    check(
                        maxCarriers <= 5 &&
                            field.harvest.deliveredAmount <= field.harvest.generatedAmount,
                        'no more than five dispatches and no double-paid crop',
                    );
                };
                check(
                    until(
                        sim,
                        12,
                        () => expensive.some((unit) => unit.harvestJob?.phase === 'returning'),
                        watch,
                    ) && sim.wallet[0] === 0,
                    'expensive troops can collect a pile before the wallet receives it',
                );
                stationed('rice', 7, 150);
                const checkpoint = restore(sim);
                check(
                    until(
                        sim,
                        15,
                        () =>
                            carriers(sim).length === 5 &&
                            carriers(sim).every((unit) => unit.type === 'rice') &&
                            sim.wallet[0] > 0,
                        watch,
                    ),
                    'cheap rice automatically takes all five jobs after current loads are finished',
                );
                step(checkpoint, sim.tick - checkpoint.tick);
                check(
                    sim.checksum() === checkpoint.checksum() &&
                        sim.wallet[0] === field.harvest.deliveredAmount,
                    'a mid-haul restore reproduces reassignment and every paid delivery',
                );
                rows.push({
                    scenario: 'automatic carriers replace expensive troops after delivery',
                    maxCarriers,
                    afterReplacement: carriers(sim).map((unit) => unit.type),
                    earnedFood: sim.wallet[0],
                    checksum: sim.checksum(),
                });
            }
            {
                const sim = arena();
                check(
                    sim.applyCommand('host', { type: 'UPGRADE_LAUNCH_RANGE' }),
                    'buy shared range before capturing',
                );
                sim.wallet[0] = 500;
                const [tower] = smallProjects(sim, start(sim));
                finish(sim, tower);
                check(
                    sim.applyCommand('host', {
                        type: 'LAUNCH',
                        cannonId: tower.id,
                        unitType: 'pea',
                        holdMs: 1500,
                        x: tower.x,
                        y: tower.y + 2000,
                    }),
                    'completed worker-built cannon accepts launch',
                );
                const fire = sim.events.find(
                        (e) => e.type === 'launchFire' && e.cannonId === tower.id,
                    ),
                    reach = Math.hypot(fire.aimX - tower.x, fire.aimY - tower.y);
                check(Math.abs(reach - 850) <= 1, 'worker-built cannon inherits global range');
                const income = arena(20, 3),
                    towers = smallProjects(income, start(income));
                for (const b of towers) finish(income, b);
                income.wallet[0] = 0;
                check(
                    until(income, 15, () =>
                        income.capturePoints.every((point) => point.harvest.deliveredAmount > 0),
                    ) &&
                        income.wallet[0] ===
                            income.capturePoints.reduce(
                                (sum, point) => sum + point.harvest.deliveredAmount,
                                0,
                            ),
                    'three completed worker projects pay only delivered food',
                );
                destroy(
                    income,
                    income.buildings.find((b) => b.id === towers[0].id),
                );
                income.wallet[0] = 0;
                const before = income.capturePoints.reduce(
                    (sum, point) => sum + (point.harvest?.deliveredAmount ?? 0),
                    0,
                );
                check(
                    until(income, 4, () => income.wallet[0] > 0) &&
                        income.capturePoints[0].owner === null &&
                        income.wallet[0] ===
                            income.capturePoints.reduce(
                                (sum, point) => sum + (point.harvest?.deliveredAmount ?? 0),
                                0,
                            ) -
                                before,
                    'destroyed field cannot credit cargo and the other fields keep delivering',
                );
                const loss = arena(),
                    [partial] = start(loss);
                step(loss, 5 * loss.tps);
                const paid = partial.construction.invested,
                    wallet = loss.wallet[0];
                destroy(loss, partial);
                check(
                    paid === 2 && loss.wallet[0] === wallet && loss.capturePoints[0].owner === null,
                    'destroyed worker project loses invested resources',
                );
                rows.push({
                    scenario: 'worker-built cannon range, capture income and construction loss',
                    reach,
                    incomeAfterLoss: income.wallet[0],
                    lostInvestment: paid,
                });
            }
            for (const type of ['outpost', 'base']) {
                const sim = arena(),
                    tower =
                        type === 'outpost'
                            ? smallProjects(sim, start(sim))[0]
                            : sim.buildings.find((b) => b.id === 'base0');
                if (tower.construction) finish(sim, tower);
                check(tower.maxHp === (type === 'base' ? 2400 : 500), 'tower HP matches its role');
                const state = sim.exportState(),
                    enemyBase = state.buildings.find((b) => b.id === 'base1'),
                    { x, y } = tower;
                state.units = [];
                enemyBase.x = x + 501;
                enemyBase.y = y;
                enemyBase.cooldownUntil = sim.tick + 10 * sim.tps;
                const spot = () => sim.spawnUnit(0, 'rice', x + 440, y - 100);
                const attacks = (s) =>
                    s.events.filter((e) => e.type === 'hit' && e.sourceId === tower.id);
                sim.importState(state);
                spot();
                step(sim, 1);
                check(!attacks(sim).length, 'a visible enemy at distance 501 is out of range');
                enemyBase.x = x + 500;
                sim.importState(state);
                step(sim, 1);
                check(!attacks(sim).length, 'an unspotted enemy at 500 remains hidden');
                sim.importState(state);
                const ally = spot();
                const firstShotTick = sim.tick + 1,
                    attackInterval = sim.time.ceilTicks(500);
                const hits = [];
                step(sim, 4 * attackInterval, (s) =>
                    hits.push(
                        ...attacks(s).map((e) => ({
                            tick: s.tick,
                            targetId: e.targetId,
                            amount: e.amount,
                        })),
                    ),
                );
                check(
                    hits.length === 4 &&
                        hits.every(
                            (e, i) =>
                                e.amount === 8 &&
                                e.targetId === enemyBase.id &&
                                e.tick === firstShotTick + i * attackInterval,
                        ),
                    'four basic attacks deal 8 damage at distance 500 every 0.5 seconds',
                    hits,
                );
                const restored = arena();
                restored.importState(sim.exportState());
                step(sim, 1);
                step(restored, 1);
                const fire = sim.events.find((e) => e.type === 'mortarFire');
                check(
                    fire?.cannonId === tower.id &&
                        !attacks(sim).length &&
                        sim.projectiles.length === 1 &&
                        sim.checksum() === restored.checksum(),
                    'the fifth attack fires only a mortar and survives a pre-fire checkpoint',
                    { fire, hits: attacks(sim) },
                );
                const near = [
                    sim.spawnUnit(1, 'rice', x + 435, y + 67),
                    sim.spawnUnit(1, 'pea', x + 435, y - 67),
                ];
                const outside = sim.spawnUnit(1, 'pea', x + 590, y + 60);
                step(sim, 5);
                check(
                    sim.projectiles.length === 1,
                    'the mortar is still airborne after five ticks',
                );
                restored.importState(sim.exportState());
                let impact, blastHits;
                for (let i = 0; i < sim.tps && !impact; i++) {
                    step(sim, 1);
                    step(restored, 1);
                    impact = sim.events.find((e) => e.type === 'mortarImpact');
                    blastHits = attacks(sim);
                    check(sim.checksum() === restored.checksum(), 'midflight checkpoint replays');
                }
                check(
                    impact?.projectileId === fire.projectileId &&
                        impact.radius === 100 &&
                        blastHits.find((e) => e.targetId === enemyBase.id)?.amount === 20 &&
                        near.every(
                            (u, i) =>
                                blastHits.find((e) => e.targetId === u.id)?.amount === [10, 15][i],
                        ) &&
                        !blastHits.some(
                            (e) => e.targetId === ally.id || e.targetId === outside.id,
                        ) &&
                        !sim.launchDeployments.length,
                    'the mortar damages multiple nearby enemies and leaves allies and distant units alone',
                    { impact, blastHits },
                );
                rows.push({
                    scenario:
                        'base or completed outpost fires a radius-100 mortar every fifth attack',
                    towerType: type,
                    hits,
                    impact,
                    blastHits,
                });
            }
            {
                const sim = arena(),
                    [site] = start(sim, { workers: 0 });
                sim.spawnUnit(1, 'pea', site.x + 150, site.y);
                const forbidden = [];
                step(sim, 5 * sim.tps, (s) =>
                    forbidden.push(
                        ...s.events.filter((e) => e.sourceId === site.id || e.cannonId === site.id),
                    ),
                );
                check(forbidden.length === 0, 'unfinished structure cannot fire');
            }
            // Construction also belongs to ordinary buildings without a capture-point
            // association. A trusted mission configures the existing base capability.
            {
                const sim = arena(),
                    state = sim.exportState(),
                    base = state.buildings.find((b) => b.id === 'base0');
                base.construction = ConstructionRules.create(
                    { cost: 3, workRequired: 7, initialHpRatio: 0.1 },
                    sim.tick,
                );
                base.hp = ConstructionRules.healthAt(base.construction, base.maxHp, 0);
                sim.importState(state);
                const building = sim.buildings.find((b) => b.id === 'base0');
                sim.spawnUnit(
                    0,
                    'rice',
                    building.x + sim.buildingClearanceDistance('rice', building) + 0.75,
                    building.y,
                );
                step(sim, 1);
                const hits = [],
                    captures = [];
                step(sim, 7 * sim.tps, (s) => {
                    hits.push(...s.events.filter((e) => e.type === 'constructionHit'));
                    captures.push(...s.events.filter((e) => e.type === 'captureComplete'));
                });
                check(
                    building.construction === null &&
                        building.hp === building.maxHp &&
                        hits.length === 7 &&
                        hits.reduce((n, e) => n + e.spend, 0) === 3 &&
                        captures.length === 0,
                    'ordinary building completes its work and price without requiring a capture point',
                );
                rows.push({
                    scenario: 'ordinary building capability completes without capture ownership',
                    workHits: hits.length,
                    spend: hits.reduce((n, e) => n + e.spend, 0),
                    captureEvents: captures.length,
                });
            }
            // Snapshots around the first payment must preserve independent work,
            // invested money, worker phase and future deterministic results.
            {
                const sim = arena(),
                    [tower] = start(sim);
                step(sim, 4 * sim.tps);
                check(
                    tower.construction.workDone === 4 && tower.construction.invested === 0,
                    'checkpoint before the first payment has four work and zero spent',
                );
                check(
                    sim.applyCommand('host', { type: 'UPGRADE_LAUNCH_RANGE' }),
                    'range investment during worker action',
                );
                let copy = restore(sim);
                const before = sim.checksum(),
                    snap = sim.snapshot();
                snap.buildings.find((b) => b.id === tower.id).construction.workDone = 99;
                snap.units[0].constructionWork.nextHitTick = 0;
                check(
                    sim.checksum() === before,
                    'snapshot work and action mutation cannot change authority',
                );
                for (let i = 0; i < sim.tps; i++) {
                    sim.stepSimulation();
                    copy.stepSimulation();
                    check(
                        sim.checksum() === copy.checksum(),
                        'work4 checkpoint crosses the first payment identically',
                    );
                }
                check(
                    tower.construction.workDone === 5 && tower.construction.invested === 2,
                    'restored checkpoint reaches five work and a two-supply payment',
                );
                copy = restore(sim);
                for (let i = 0; i < 6 * sim.tps; i++) {
                    sim.stepSimulation();
                    copy.stepSimulation();
                    check(
                        sim.checksum() === copy.checksum(),
                        'post-payment checkpoint preserves work and next boundaries',
                    );
                }
                rows.push({
                    scenario:
                        'work-before-payment and post-payment checkpoints restore exact future',
                    checksum: sim.checksum(),
                });
            }
            return { seed, viewport: { width: 1280, height: 800 }, rows };
        });
        console.log('Authoritative capture/economy cases passed:', result.rows.length);
        // Test purchase/receipt over real peer connections and Workers, not the separate public
        // discovery service. Only the production invite signaler interface is supplied locally.
        // The deterministic fixtures intentionally install global clocks/rule overrides.
        // Start both independent clients cold instead of borrowing that instrumented JS realm.
        await page.reload();
        await page.waitForFunction(() => window.__economyE2E?.ready && window.RallyGamekit);
        const guest = await context.newPage();
        guest.on('pageerror', (error) => pageErrors.push(error.message));
        await routePinnedSDK(guest);
        await guest.goto(server.url + '?tps=20&netcode=' + mode);
        await guest.waitForFunction(() => window.__economyE2E?.ready && window.RallyGamekit);
        const peers = [page, guest];
        // Route only SDP/ICE signaling across isolated test seats. Buffer initial announcements until
        // both real Room participants subscribed so runner scheduling cannot discard discovery.
        const addresses = new Map(),
            pending = [],
            signals = [];
        let routing = false;
        const drain = async () => {
            if (routing || addresses.size !== 2) return;
            routing = true;
            try {
                while (pending.length) {
                    const packet = pending.shift();
                    for (const [id, recipient] of addresses)
                        if (id !== packet.from && (packet.to === '*' || packet.to === id))
                            await recipient.evaluate((p) => window.__economyE2E.deliver(p), packet);
                }
            } finally {
                routing = false;
            }
        };
        await context.exposeBinding('economySignalReady', async ({ page: source }, id) => {
            addresses.set(id, source);
            await drain();
        });
        await context.exposeBinding('economySendSignal', async (_source, packet) => {
            signals.push([
                packet.message?.type ?? packet.message?.kind ?? 'packet',
                packet.to === '*' ? 'all' : 'one',
            ]);
            pending.push(packet);
            await drain();
        });
        for (const [i, peer] of peers.entries()) {
            await peer.evaluate(
                async (role) => {
                    const { MatchLifecycle, NetworkModuleLoader } = window.__economyE2E;
                    if (!(await NetworkModuleLoader.ensureReady()))
                        throw Error('Fixture netcode failed to initialize');
                    const signalerFactory = async ({ identity }) => {
                        const listeners = new Set(),
                            id = identity.id;
                        window.__economyE2E.deliver = (p) => {
                            for (const cb of listeners) cb(p);
                        };
                        return {
                            id,
                            async send(to, message) {
                                await window.economySendSignal({ from: id, to, message });
                            },
                            subscribe(cb) {
                                listeners.add(cb);
                                void window.economySignalReady(id);
                                return () => listeners.delete(cb);
                            },
                            close() {
                                listeners.clear();
                                identity.close?.();
                            },
                        };
                    };
                    MatchLifecycle.connect(role, '2856', 'random', {
                        namespace: 'economy-fixture',
                        signalerFactory,
                        collisionCheckMs: 0,
                    });
                },
                i === 0 ? 'host' : 'guest',
            );
        }
        // A background seat may not paint even while the RTC and worker ticks progress.
        // Observe the authoritative state on a Node timer, not the tab's requestAnimationFrame.
        const waitForSeats = async (predicate) => {
            const deadline = Date.now() + 30000;
            do {
                if (
                    (await Promise.all(peers.map((peer) => peer.evaluate(predicate)))).every(
                        Boolean,
                    )
                )
                    return;
                await new Promise((resolve) => setTimeout(resolve, 100));
            } while (Date.now() < deadline);
            throw Error('Both native RTC seats did not reach the required worker state in 30s');
        };
        try {
            await waitForSeats(() => {
                const s = window.__economyE2E.ActiveViewState.session;
                return s?.netcodeSession?.ready && s.sim.tick >= 4;
            });
        } catch (error) {
            console.error('signaling trace', addresses.size, signals, pending.length, routing);
            for (const peer of peers)
                console.error(
                    'RTC/startup',
                    await peer.evaluate(() => {
                        const { session: s, transport } = window.__economyE2E.ActiveViewState;
                        return {
                            role: s?.role,
                            tick: s?.sim?.tick,
                            ready: s?.netcodeSession?.ready,
                            room: transport?.room?.state,
                            failure: transport?.room?.failure?.reason,
                            connection: transport?.room?.peerConnection?.connectionState,
                            ice: transport?.room?.peerConnection?.iceConnectionState,
                            fatal: s?.simulationFatal,
                            rtcTrace: JSON.stringify(window.__economyRtcTrace),
                        };
                    }),
                    pageErrors,
                );
            throw error;
        }
        await page.locator('#launchRangeBtn').click();
        await waitForSeats(
            () => window.__economyE2E.ActiveViewState.snap?.launchRangeLevel?.[0] === 1,
        );
        await page.waitForFunction(
            () => document.querySelector('#launchRangeBtn')?.textContent.includes('375'),
            null,
            { timeout: 5000 },
        );
        await page.waitForFunction(
            () =>
                document
                    .querySelector('[data-resource=basic] .launch-resource-state')
                    ?.textContent.match(/최근 5초 \+([\d.]+)\/초/)?.[1] > 0,
            null,
            { timeout: 10000 },
        );
        const receipts = await Promise.all(
            peers.map((peer) =>
                peer.evaluate(async () => {
                    const { session: s, transport, snap } = window.__economyE2E.ActiveViewState;
                    const replay = await s.replayPayload();
                    return {
                        level: snap.launchRangeLevel,
                        recorded: replay.commands.filter(
                            (c) => c.actor === 'host' && c.action.type === 'UPGRADE_LAUNCH_RANGE',
                        ).length,
                        rtc: transport.room.peerConnection.connectionState,
                        tick: s.sim.tick,
                        seed: s.sim.seed,
                        mode: s.netcodeMode,
                    };
                }),
            ),
        );
        const ui = {
            ...(await page.evaluate(() => ({
                button: document.querySelector('#launchRangeBtn').textContent,
                income: document.querySelector('[data-resource=basic] .launch-resource-state')
                    .textContent,
                wallet: document.querySelector('#launchResources').textContent,
            }))),
            levels: receipts.map((s) => s.level),
            recorded: receipts.map((s) => s.recorded),
            rtc: receipts.map((s) => s.rtc),
            ticks: receipts.map((s) => s.tick),
            seeds: receipts.map((s) => s.seed),
            modes: receipts.map((s) => s.mode),
        };
        assert(
            ui.wallet.includes('◆') &&
                ui.wallet.includes('✦') &&
                Number(ui.income.match(/최근 5초 \+([\d.]+)\/초/)?.[1]) > 0 &&
                ui.button.includes('375'),
            'native HUD displays both currencies and actual harvested home income',
        );
        assert(
            ui.modes.every((value) => value === mode),
            'selected netcode mode reaches both real peers',
        );
        assert(
            ui.recorded.every((n) => n === 1),
            'native purchase reaches both replay recorders exactly once',
        );
        assert(
            ui.rtc.every((s) => s === 'connected'),
            'real RTC peers carry the upgrade command',
        );
        const ranges = await page.evaluate(async () => {
            const { StrategySim } = await import(
                new URL('./src/sim/strategy-sim.js', location.href)
            );
            const { WorldContext } = await import(
                new URL('./src/sim/world-context.js', location.href)
            );
            const { BattlefieldProjection } = await import(
                new URL('./src/sim/terrain.js', location.href)
            );
            const r = window.__economyE2E.ActiveViewState.renderer,
                map = structuredClone(new StrategySim(12345).mapDescriptor);
            const cx = map.width / 2,
                cy = map.height / 2;
            map.terrain = {
                layers: [
                    {
                        id: 'range-highground',
                        level: 2,
                        points: [
                            { x: cx + 100, y: 100 },
                            { x: map.width - 100, y: 100 },
                            { x: map.width - 100, y: map.height - 100 },
                            { x: cx + 100, y: map.height - 100 },
                        ],
                    },
                ],
                ramps: [],
                blockers: [],
                riverPath: [],
                riverBranches: [],
                riverPolygon: [],
                riverBranchPolygons: [],
                riverHalfWidth: 0,
                bridges: [],
            };
            const original = {
                    world: r.world,
                    orientation: r.replayOrientationRole,
                    project: r.worldToPx,
                    line: r.line,
                },
                rows = [];
            const check = (ok, message, details) => {
                if (!ok) throw Error(message + ': ' + JSON.stringify(details));
            };
            try {
                r.world = WorldContext.fromMap(map);
                for (const orientation of ['host', 'guest']) {
                    r.replayOrientationRole = orientation;
                    for (const [type, level, radius] of [
                        ['rice', 0, 500],
                        ['pea', 0, 425],
                        ['redbean', 0, 375],
                        ['rice', 1, 1000],
                        ['rice', 2, 1500],
                    ]) {
                        const projected = [],
                            lines = [];
                        // Observe the real geometry producer and forward every call unchanged.
                        // No renderer or projection result is substituted.
                        r.worldToPx = function (x, y, height) {
                            const xy = original.project.call(this, x, y, height),
                                wx = this.viewX(x),
                                wy = this.viewY(y);
                            projected.push({ x: wx, y: wy, height, xy });
                            return xy;
                        };
                        r.line = function (...args) {
                            lines.push(args);
                            return original.line.apply(this, args);
                        };
                        r.drawLaunchRange({ x: cx, y: cy }, type, level, true);
                        check(
                            lines.length > 30 && projected.length === lines.length * 2,
                            'actual range helper emits projected contour segments',
                            { orientation, type, level, count: lines.length },
                        );
                        for (const p of projected) {
                            check(
                                Math.abs(Math.hypot(p.x - cx, p.y - cy) - radius) < 0.001,
                                'contour uses the cannon center and actual maximum reach',
                                { type, level, radius, p },
                            );
                            check(
                                p.height === r.world.terrain.surfaces.heightAt(p.x, p.y),
                                'each contour vertex uses its own canonical terrain height in either orientation',
                                { orientation, p },
                            );
                            const flat = original.project.call(r, r.viewX(p.x), r.viewY(p.y), 0);
                            check(
                                Math.abs(
                                    flat[1] -
                                        p.xy[1] -
                                        p.height * BattlefieldProjection.heightScale * r.sc(),
                                ) < 0.001,
                                'highground contour uses the shared screen projection',
                                { orientation, p, flat },
                            );
                        }
                        check(
                            projected.some((p) => p.height > 0) &&
                                projected.some((p) => p.height === 0),
                            'scenario spans both low and high terrain',
                            { orientation, type },
                        );
                        for (const [i, line] of lines.entries())
                            check(
                                Math.hypot(
                                    line[0] - projected[i * 2].xy[0],
                                    line[1] - projected[i * 2].xy[1],
                                    line[2] - projected[i * 2 + 1].xy[0],
                                    line[3] - projected[i * 2 + 1].xy[1],
                                ) < 0.001,
                                'drawn line endpoints match actual projected contour vertices',
                                { i },
                            );
                        rows.push({ orientation, type, level, radius, segments: lines.length });
                    }
                }
            } finally {
                r.world = original.world;
                r.replayOrientationRole = original.orientation;
                r.worldToPx = original.project;
                r.line = original.line;
            }
            return { seed: 12345, cannon: { x: cx, y: cy }, rows };
        });
        const meters = await page.evaluate(async () => {
            const { ConstructionRules } = await import(
                new URL('./src/sim/construction-rules.js', location.href)
            );
            const r = window.__economyE2E.ActiveViewState.renderer,
                canvas = document.createElement('canvas');
            canvas.width = 240;
            canvas.height = 250;
            const ctx = canvas.getContext('2d'),
                rows = [],
                original = ctx.fillRect;
            const check = (ok, message, details) => {
                if (!ok) throw Error(message + ': ' + JSON.stringify(details));
            };
            const cases = [
                {
                    name: 'one ordinary hit',
                    cost: 100,
                    workRequired: 250,
                    paymentWork: 5,
                    workDone: 1,
                    invested: 0,
                    fill: [1, 0, 0, 0, 0],
                    remaining: 4,
                    amount: 2,
                },
                {
                    name: 'three ordinary hits',
                    cost: 100,
                    workRequired: 250,
                    paymentWork: 5,
                    workDone: 3,
                    invested: 0,
                    fill: [1, 1, 1, 0, 0],
                    remaining: 2,
                    amount: 2,
                },
                {
                    name: 'one specialist hit adding3',
                    cost: 100,
                    workRequired: 250,
                    paymentWork: 5,
                    workDone: 3,
                    invested: 0,
                    fill: [1, 1, 1, 0, 0],
                    remaining: 2,
                    amount: 2,
                },
                {
                    name: 'next interval after spending',
                    cost: 100,
                    workRequired: 250,
                    paymentWork: 5,
                    workDone: 5,
                    invested: 2,
                    fill: [0, 0, 0, 0, 0],
                    remaining: 5,
                    amount: 2,
                },
                {
                    name: 'three-cost seven-work project',
                    cost: 3,
                    workRequired: 7,
                    workDone: 1,
                    invested: 0,
                    fill: [1, 2 / 3, 0, 0, 0],
                    remaining: 2,
                    amount: 1,
                },
                {
                    name: '75-cost150-work project',
                    cost: 75,
                    workRequired: 150,
                    workDone: 1,
                    invested: 0,
                    fill: [1, 1, 0.5, 0, 0],
                    remaining: 1,
                    amount: 1,
                },
                {
                    name: 'price greater than work',
                    cost: 8,
                    workRequired: 3,
                    workDone: 0,
                    invested: 0,
                    fill: [0, 0, 0, 0, 0],
                    remaining: 1,
                    amount: 2,
                },
                {
                    name: 'uneven next payment',
                    cost: 8,
                    workRequired: 3,
                    workDone: 1,
                    invested: 2,
                    fill: [0, 0, 0, 0, 0],
                    remaining: 1,
                    amount: 3,
                },
                {
                    name: 'payment flash completes all five cells',
                    cost: 100,
                    workRequired: 250,
                    paymentWork: 5,
                    workDone: 5,
                    invested: 2,
                    fill: [1, 1, 1, 1, 1],
                    remaining: 5,
                    amount: 2,
                    impact: { fx: { spend: 2 }, pulse: 1 },
                },
                {
                    name: 'free project has no expense cells',
                    cost: 0,
                    workRequired: 7,
                    workDone: 1,
                    invested: 0,
                    fill: null,
                },
            ];
            try {
                for (const [index, c] of cases.entries()) {
                    const work = ConstructionRules.create(
                        {
                            cost: c.cost,
                            workRequired: c.workRequired,
                            paymentWork: c.paymentWork,
                            initialHpRatio: 0.1,
                        },
                        0,
                    );
                    Object.assign(work, { workDone: c.workDone, invested: c.invested });
                    const calls = [];
                    ctx.fillRect = function (...args) {
                        calls.push({ args, color: this.fillStyle });
                        return original.apply(this, args);
                    };
                    const y = index * 24 + 6,
                        next = r.drawConstructionPaymentMeter(ctx, work, 120, y, 100, 10, c.impact);
                    if (!c.fill)
                        check(
                            next === null && calls.length === 0,
                            'free work has no payment meter',
                            c,
                        );
                    else {
                        check(
                            next.workRemaining === c.remaining && next.amount === c.amount,
                            'meter reads the actual next payment threshold',
                            { c, next },
                        );
                        const fills = calls
                            .filter((_, i) => i % 2 === 1)
                            .map((call) => call.args[2] / ((100 - 12) / 5));
                        check(
                            fills.length === 5 &&
                                fills.every((n, i) => Math.abs(n - c.fill[i]) < 0.000001),
                            'actual canvas fills normalize the expense interval without a five-hit rule',
                            { c, fills },
                        );
                        for (let i = 0; i < 5; i++) {
                            const pixel = ctx.getImageData(
                                Math.floor(70 + i * (17.6 + 3) + 8),
                                y + 5,
                                1,
                                1,
                            ).data;
                            if (c.fill[i] > 0.5)
                                check(
                                    pixel[0] > 0 && pixel[2] > 0,
                                    'filled cells reach actual canvas pixels',
                                    { name: c.name, i, pixel: [...pixel] },
                                );
                            if (c.fill[i] === 0)
                                check(
                                    pixel[0] === 0 && pixel[2] === 0,
                                    'empty cells remain empty on the actual canvas',
                                    { name: c.name, i, pixel: [...pixel] },
                                );
                        }
                    }
                    rows.push({ name: c.name, next, fill: c.fill });
                }
            } finally {
                ctx.fillRect = original;
            }
            return { rows, image: canvas.toDataURL('image/png') };
        });
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(
            path.join(output, 'payment-meter.png'),
            Buffer.from(meters.image.split(',')[1], 'base64'),
        );
        delete meters.image;
        await page.screenshot({ path: path.join(output, 'range-upgrade-desktop.png') });
        await page.setViewportSize({ width: 412, height: 915 });
        await page.screenshot({ path: path.join(output, 'range-upgrade-mobile.png') });
        assert.deepEqual(pageErrors, [], 'scenario browser page errors');
        fs.writeFileSync(
            path.join(output, 'result.json'),
            JSON.stringify({ ...result, ui, ranges, meters }, null, 2),
        );
        console.log(JSON.stringify({ pass: true, ...result, ui, ranges, meters }, null, 2));
    } finally {
        await browser.close();
        await server.close();
    }
})().catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
});
