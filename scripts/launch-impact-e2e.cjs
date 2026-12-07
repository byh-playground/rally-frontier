const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');

// Fixed imported mission states exercise the production simulation through projectile flight,
// landing, deployment and contact resolution. No simulation method is mocked or replaced.
const root = path.resolve(__dirname, '..');
const htmlPath = path.resolve(process.argv[2] || path.join(root, 'index.html'));
(async () => {
    const server = await serveSource(htmlPath, {
        observer: 'globalThis.__launchImpactReady=true;',
    });
    const browser = await chromium.launch({
        channel: process.env.QA_BROWSER_CHANNEL || 'chromium',
    });
    const page = await browser.newPage(),
        pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    try {
        await routePinnedSDK(page);
        await page.goto(server.url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
            () => globalThis.__launchImpactReady && globalThis.RallyGamekit,
            null,
            { timeout: 60000 },
        );
        const result = await page.evaluate(async () => {
            const { StrategySim } = await import(
                new URL('./src/sim/strategy-sim.js', location.href)
            );
            const { GameRuleRuntime } = await import(
                new URL('./src/core/game-rules.js', location.href)
            );
            const { Building } = await import(new URL('./src/sim/entities.js', location.href));
            const { BuildingDefinition } = await import(
                new URL('./src/definitions/buildings.js', location.href)
            );
            const { UnitDefinition } = await import(
                new URL('./src/definitions/units.js', location.href)
            );
            const { NAV_BUILDING_MARGIN } = await import(
                new URL('./src/definitions/combat-rules.js', location.href)
            );
            const { FP } = await import(new URL('./src/core/config.js', location.href));
            const { LaunchRules } = await import(
                new URL('./src/sim/launch-rules.js', location.href)
            );
            const { LaunchImpact } = await import(
                new URL('./src/sim/launch-impact.js', location.href)
            );
            const { LaunchImpactRules } = await import(
                new URL('./src/definitions/launch-impact-rules.js', location.href)
            );
            const check = (value, message, detail = null) => {
                if (!value)
                    throw new Error(message + (detail ? ': ' + JSON.stringify(detail) : ''));
            };
            // These scenarios exercise cannons, harvest and costs from a full wallet, so they keep the old full opening;
            // the real match and campaign openings are checked on their own below.
            const matchOpening = LaunchRules.startingWallet;
            check(
                matchOpening === LaunchRules.walletCap / 2 &&
                    LaunchRules.campaignStartingWallet === LaunchRules.walletCap,
                'a match opens with half a wallet and a campaign stage with a full one',
                matchOpening,
            );
            LaunchRules.startingWallet = LaunchRules.walletCap;
            const rows = [];
            function arena({ wall = false, deck = LaunchRules.starterDeck } = {}) {
                const sim = new StrategySim(12345, undefined, [deck, LaunchRules.starterDeck]),
                    state = sim.exportState();
                const map = structuredClone(state.mapDescriptor),
                    x = Math.round(map.width / 2),
                    y = Math.round(map.height / 2);
                map.terrain = {
                    layers: [],
                    ramps: [],
                    blockers: wall
                        ? [
                              {
                                  id: 'impact-wall',
                                  kind: 'wall',
                                  points: [
                                      { x: x + 100, y: y - 1000 },
                                      { x: x + 120, y: y - 1000 },
                                      { x: x + 120, y: y + 1000 },
                                      { x: x + 100, y: y + 1000 },
                                  ],
                              },
                          ]
                        : [],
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
                state.capturePoints = [];
                for (const b of state.buildings) {
                    b.x = x + (b.side ? 800 : -800);
                    b.y = y;
                    b.hp = b.maxHp = 100000;
                    // This arena measures the injected shots and unit attacks in isolation.
                    b.cooldownUntil = Number.MAX_SAFE_INTEGER;
                }
                state.flags = [
                    { x, y, forced: false },
                    { x, y, forced: false },
                ];
                sim.importState(state);
                return { sim, x, y };
            }
            function defender(sim, x, y, side = 1) {
                const u = sim.spawnUnit(side, 'pea', x, y);
                u.hp = u.maxHp = 10000;
                return u;
            }
            function shell(
                sim,
                x,
                y,
                { fromX = x - 600, startX = x - 10, count = 12, type = 'pea' } = {},
            ) {
                return sim.spawnProjectile({
                    id: 'qa-shell-' + ++sim.seq,
                    owner: 'base0',
                    side: 0,
                    type,
                    x: startX,
                    y,
                    launchX: fromX,
                    launchY: y,
                    lockedAimX: x,
                    lockedAimY: y,
                    trajectoryPolicy: 'lockedPoint',
                    speed: 750,
                    damage: 1,
                    splash: 100,
                    splashUnitDamage: 1,
                    splashBuildingDamage: 1,
                    damageClass: 'normal',
                    sourceDamageResolved: true,
                    payload: { type, count },
                });
            }
            function step(sim, n, visit = () => {}) {
                for (let i = 0; i < n; i++) {
                    sim.stepSimulation();
                    visit(sim);
                }
            }
            function trace(sim, n) {
                const out = [];
                step(sim, n, (s) => out.push(s.checksum()));
                return out;
            }
            function restored(sim) {
                const copy = new StrategySim(12345);
                copy.importState(sim.exportState());
                check(copy.checksum() === sim.checksum(), 'mid-motion restore checksum');
                return copy;
            }
            function interceptionShell(sim, x, y, { hp, side = 1, remaining = 350 } = {}) {
                sim.spawnProjectile({
                    id: 'intercept-shell-' + ++sim.seq,
                    owner: side === 0 ? 'base0' : 'base1',
                    side,
                    type: 'pea',
                    x,
                    y,
                    launchX: x - 350,
                    launchY: y,
                    lockedAimX: x + remaining,
                    lockedAimY: y,
                    speed: 20,
                    damage: 100,
                    splash: 100,
                    payload: { type: 'pea', count: LaunchRules.grain('pea').count },
                    ...(hp === undefined ? {} : { hp }),
                });
                return sim.projectiles.at(-1);
            }
            {
                const fired = (type) => {
                    const { sim } = arena({ deck: [type] });
                    const home = sim.launchCannons(0)[0];
                    check(
                        sim.applyCommand('host', {
                            type: 'LAUNCH',
                            cannonId: home.id,
                            unitType: type,
                            holdMs: LaunchRules.chargeMs,
                            x: home.x + 600,
                            y: home.y,
                        }),
                        'launch the loaded shells through the player cannon',
                        type,
                    );
                    return sim.projectiles.map((p) => p.hp);
                };
                const rice = fired('rice'),
                    pea = fired('pea');
                check(
                    rice.length === 5 &&
                        rice.every((hp) => hp > 0 && hp === LaunchRules.grain('rice').shellHp) &&
                        pea.length === 1 &&
                        pea[0] === LaunchRules.grain('pea').shellHp &&
                        rice[0] !== pea[0],
                    'every rice pellet has independent HP and the pea shell has different HP',
                    { rice, pea },
                );
                rows.push({ scenario: 'loaded shells have per-projectile HP', rice, pea });
            }
            // Put the support candidates around the actual locked aim, not the input pointer.
            function sharedVolleyArena(type, unavailable = []) {
                const { sim } = arena({ deck: [type] });
                const home = sim.launchCannons(0)[0];
                const aim = LaunchRules.target(
                    home,
                    home.x + 1000,
                    home.y,
                    LaunchRules.chargeMs,
                    sim.world,
                    sim.flags[0],
                    type,
                );
                const state = sim.exportState();
                const outpost = BuildingDefinition.forRole('outpost');
                const hp = BuildingDefinition.get(outpost).hp;
                for (const [id, dx, dy, side, launchReadyTick] of [
                    ['support-a', 0, -300, 0, 0],
                    ['support-b', 0, 330, 0, 0],
                    ['spare-ready', 0, 390, 0, 0],
                    ['reloading', 0, 260, 0, 60],
                    ['too-far', 600, 0, 0, 0],
                    ['hostile', 120, -240, 1, 0],
                ])
                    state.buildings.push({
                        id,
                        type: outpost,
                        x: aim.x + dx,
                        y: aim.y + dy,
                        side,
                        hp,
                        maxHp: hp,
                        launchReadyTick: unavailable.includes(id) ? 60 : launchReadyTick,
                        cooldownUntil: Number.MAX_SAFE_INTEGER,
                    });
                sim.importState(state);
                const action = {
                    type: 'LAUNCH',
                    cannonId: home.id,
                    unitType: type,
                    holdMs: LaunchRules.chargeMs,
                    x: home.x + 1000,
                    y: home.y,
                };
                return { sim, home, aim, action };
            }
            for (const [expectedCounts, unavailable] of [
                [[10, 9, 9], []],
                [
                    [12, 12],
                    ['support-b', 'spare-ready'],
                ],
                [[20], ['support-a', 'support-b', 'spare-ready']],
            ]) {
                const { sim, home, aim, action } = sharedVolleyArena('rice', unavailable);
                const grain = LaunchRules.grain('rice'),
                    pattern = LaunchRules.volley('rice', aim, home, sim.world),
                    wallet = sim.wallet[0];
                check(
                    sim.applyCommand('host', action),
                    'one player command fires the shared volley',
                );
                const participantIds = [home.id, 'support-a', 'support-b'].slice(
                    0,
                    expectedCounts.length,
                );
                const total = (shells, read) => shells.reduce((sum, shell) => sum + read(shell), 0);
                const sent = total(expectedCounts, (count) => count);
                const shotCount = pattern.length * participantIds.length;
                const counts = participantIds.map((id) => {
                    const shells = sim.projectiles.filter((p) => p.owner === id);
                    check(shells.length === 5, 'each cannon retains the five-pellet pattern', id);
                    check(
                        shells.every(
                            (p, slot) =>
                                p.hp === grain.shellHp &&
                                p.splashBuildingDamage === pattern[slot].impact,
                        ),
                        'every participating cannon fires full-strength shells',
                        id,
                    );
                    return total(shells, (p) => p.payload.count);
                });
                const fires = sim.events.filter((e) => e.type === 'launchFire');
                const shellHp = total(sim.projectiles, (p) => p.hp);
                const impact = total(sim.projectiles, (p) => p.splashBuildingDamage);
                check(
                    sim.projectiles.length === shotCount &&
                        fires.length === shotCount &&
                        fires.every((e) => participantIds.includes(e.cannonId)) &&
                        sim.projectiles.every(
                            (p) =>
                                p.payload.count > 0 &&
                                p.hp > 0 &&
                                !!p.payload.sharedVolley === participantIds.length > 1,
                        ) &&
                        counts.join(',') === expectedCounts.join(',') &&
                        shellHp === grain.shellHp * shotCount &&
                        impact === total(pattern, (p) => p.impact) * participantIds.length &&
                        sim.wallet[0] === wallet - grain.cost &&
                        sim.launchStats.launches[0] === 1 &&
                        sim.launchStats.sent[0] === sent &&
                        LaunchRules.population(sim, 0).reserved === sent &&
                        participantIds.every(
                            (id) => sim.buildingById.get(id).launchReadyTick > 0,
                        ) &&
                        sim.buildingById.get('spare-ready').launchReadyTick ===
                            (unavailable.includes('spare-ready') ? 60 : 0) &&
                        sim.buildingById.get('reloading').launchReadyTick === 60,
                    'shared rice boosts cargo only for participating cannons at one cost',
                    { counts, shellHp, impact, fires: fires.map((e) => e.cannonId) },
                );
                rows.push({
                    scenario: 'rice reinforcement follows the number of participating cannons',
                    counts,
                    sent,
                    shotCount,
                    shellHp,
                    impact,
                });
            }
            {
                const { sim, home, action } = sharedVolleyArena('watermelon');
                check(
                    sim.applyCommand('host', action),
                    'launch a hero near multiple ready cannons',
                );
                check(
                    sim.projectiles.length === 1 &&
                        sim.projectiles[0].owner === home.id &&
                        sim.projectiles[0].payload.count === 1 &&
                        sim.launchStats.sent[0] === 1 &&
                        LaunchRules.population(sim, 0).reserved === 1 &&
                        sim.buildingById.get('support-a').launchReadyTick === 0,
                    'heroes still use a single cannon and do not receive reinforcements',
                );
                rows.push({ scenario: 'hero launch stays single next to ready supports' });
            }
            {
                const { sim, home, action } = sharedVolleyArena('acorn');
                const grain = LaunchRules.grain('acorn'),
                    wallet = sim.wallet[0],
                    premiumWallet = (sim.premiumWallet[0] = LaunchRules.premiumWalletCap);
                check(sim.applyCommand('host', action), 'launch the three-passenger acorn carrier');
                check(
                    sim.events.filter((e) => e.type === 'launchFire').length === 1 &&
                        sim.projectiles.length === 1 &&
                        sim.projectiles[0].owner === home.id &&
                        sim.projectiles[0].pattern?.kind === 'bounce' &&
                        sim.projectiles[0].hp === grain.shellHp &&
                        sim.projectiles[0].payload.count === 3 &&
                        !sim.projectiles[0].payload.sharedVolley &&
                        sim.wallet[0] === wallet - grain.cost &&
                        sim.premiumWallet[0] === premiumWallet - grain.premiumCost &&
                        sim.launchStats.sent[0] === 3 &&
                        LaunchRules.population(sim, 0).reserved === 3 &&
                        sim.buildingById.get('support-a').launchReadyTick === 0,
                    'three impacts require all three passengers in the primary carrier',
                );
                const copy = restored(sim);
                check(
                    JSON.stringify(trace(sim, 60)) === JSON.stringify(trace(copy, 60)),
                    'remaining bounce cargo restores deterministically',
                );
                check(
                    sim.unitResultStats[0].acorn.deployed === 3 &&
                        !sim.launchDeployments.some((group) => group.type === 'acorn'),
                    'all three passengers deploy once even next to ready support cannons',
                );
                rows.push({
                    scenario: 'three-passenger acorn remains solo and delivers three troops',
                });
            }
            {
                const { sim } = arena();
                const tower = sim.buildingById.get('base0'),
                    definition = BuildingDefinition.get(tower.type);
                tower.cooldownUntil = 0;
                tower.attacksSinceMortar = definition.mortar.attackInterval - 1;
                const foe = sim.spawnUnit(1, 'rice', tower.x + 155, tower.y + 30);
                sim.spawnUnit(0, 'rice', tower.x + definition.range, tower.y - 140);
                const hostile = interceptionShell(sim, tower.x + 150, tower.y - 20, {
                        hp: definition.atk + 1,
                    }),
                    ally = interceptionShell(sim, tower.x + 80, tower.y + 80, { side: 0 }),
                    distant = interceptionShell(sim, tower.x + definition.range + 1, tower.y);
                const foeHp = foe.hp;
                step(sim, 1);
                const first = sim.events.find((e) => e.type === 'antiAirHit');
                check(
                    sim.canSeeCombatTarget(tower.side, distant, sim.visionSources(tower.side)) &&
                        first?.sourceId === tower.id &&
                        first.projectileId === hostile.id &&
                        first.amount === definition.atk &&
                        !first.destroyed &&
                        hostile.alive &&
                        hostile.hp === 1 &&
                        foe.hp === foeHp &&
                        tower.attacksSinceMortar === definition.mortar.attackInterval - 1,
                    'the ready tower prioritizes the in-range hostile shell and retains its ground mortar',
                    { first, hostileHp: hostile.hp, foeHp: foe.hp },
                );
                const copy = restored(sim);
                const cooldown = sim.time.ceilTicks(definition.cooldownMs);
                function throughInterception(world) {
                    const timeline = [];
                    step(world, cooldown, (s) =>
                        timeline.push({ tick: s.tick, checksum: s.checksum(), events: s.events }),
                    );
                    return timeline;
                }
                const timeline = throughInterception(sim),
                    replay = throughInterception(copy);
                const last = timeline.at(-1),
                    downed = last.events.find((e) => e.type === 'antiAirHit'),
                    retire = last.events.find(
                        (e) => e.type === 'projectileRetire' && e.projectileId === hostile.id,
                    );
                check(
                    JSON.stringify(timeline) === JSON.stringify(replay) &&
                        timeline
                            .slice(0, -1)
                            .every((f) => f.events.every((e) => e.type !== 'antiAirHit')) &&
                        downed?.projectileId === hostile.id &&
                        downed.destroyed &&
                        downed.amount === 1 &&
                        retire?.x === downed.x &&
                        retire.y === downed.y &&
                        !sim.projectiles.some((p) => p.id === hostile.id) &&
                        ally.hp === LaunchRules.grain('pea').shellHp &&
                        distant.hp === LaunchRules.grain('pea').shellHp &&
                        foe.hp === foeHp &&
                        !last.events.some(
                            (e) => e.type === 'launchImpact' && e.projectileId === hostile.id,
                        ),
                    'the damaged shell restores, drops once at the interception, and causes no blast',
                    { downed, retire, allyHp: ally.hp, distantHp: distant.hp, foeHp: foe.hp },
                );
                const queued = sim.launchDeployments.find((p) => p.projectileId === hostile.id);
                check(
                    downed.heightFP > LaunchImpactRules.interceptFall.safeHeight * FP &&
                        queued?.x === downed.x &&
                        queued.y === downed.y &&
                        queued.heightFP > 0 &&
                        !last.events.some(
                            (e) => e.type === 'launchLand' && e.projectileId === hostile.id,
                        ),
                    'the high interception starts a fall at the horizontal interception point',
                    { downed, queued },
                );
                const midFall = restored(sim);
                function observeLanding(world) {
                    let count = 0,
                        mortar = false,
                        firstLandingTick = null;
                    const fallDamage = [],
                        checksums = [];
                    step(world, world.tps * 2, (s) => {
                        checksums.push(s.checksum());
                        for (const e of s.events) {
                            if (e.type === 'mortarFire' && e.cannonId === tower.id) mortar = true;
                            if (e.type === 'launchLand' && e.projectileId === hostile.id) {
                                count += e.count;
                                fallDamage.push(e.fallDamage);
                                firstLandingTick ??= s.tick;
                            }
                        }
                    });
                    return { count, mortar, firstLandingTick, fallDamage, checksums };
                }
                const { checksums, ...landing } = observeLanding(sim);
                const { safeHeight, maxDamageHeight, maxDamageRatio } =
                    LaunchImpactRules.interceptFall;
                const fraction = Math.min(
                    1,
                    (downed.heightFP / FP - safeHeight) / (maxDamageHeight - safeHeight),
                );
                const damagePerUnit = Math.floor(
                    UnitDefinition.get('pea').hp * fraction * maxDamageRatio,
                );
                check(
                    JSON.stringify({ ...landing, checksums }) ===
                        JSON.stringify(observeLanding(midFall)) &&
                        landing.count === hostile.payload.count &&
                        landing.firstLandingTick > last.tick &&
                        damagePerUnit > 0 &&
                        landing.fallDamage.every((amount) => amount === damagePerUnit) &&
                        !sim.launchDeployments.some((p) => p.projectileId === hostile.id) &&
                        landing.mortar,
                    'a high emergency fall restores, damages but deploys every soldier, and preserves the ground mortar',
                    landing,
                );
                rows.push({
                    scenario: 'tower intercepts with normal cadence and deploys the full cargo',
                    firstTick: timeline[0].tick - 1,
                    interceptTick: last.tick,
                    ...landing,
                });
            }
            {
                const { sim } = arena();
                const tower = sim.buildingById.get('base0');
                tower.cooldownUntil = 0;
                const hostile = interceptionShell(sim, tower.x + 160, tower.y, {
                    hp: 1,
                    remaining: 20,
                });
                step(sim, 1);
                const downed = sim.events.find((e) => e.type === 'antiAirHit');
                check(
                    downed?.destroyed &&
                        downed.projectileId === hostile.id &&
                        downed.heightFP <= LaunchImpactRules.interceptFall.safeHeight * FP,
                    'low fixture intercepts at a safe height',
                    downed,
                );
                tower.cooldownUntil = Number.MAX_SAFE_INTEGER;
                const landings = [];
                const observe = (s) =>
                    landings.push(
                        ...s.events.filter(
                            (e) => e.type === 'launchLand' && e.projectileId === hostile.id,
                        ),
                    );
                observe(sim);
                step(sim, sim.tps * 2, observe);
                check(
                    landings.reduce((sum, e) => sum + e.count, 0) === hostile.payload.count &&
                        landings.every((e) => e.fallDamage === 0) &&
                        sim.units.filter((u) => u.side === 1).every((u) => u.hp === u.maxHp),
                    'a low emergency fall releases the full payload without HP loss',
                    landings,
                );
                rows.push({
                    scenario: 'safe-height interception preserves all passenger HP',
                    heightFP: downed.heightFP,
                    count: hostile.payload.count,
                });
            }
            {
                const { sim, x, y } = arena();
                const ranged = sim.spawnUnit(0, 'chestnut', x, y),
                    melee = sim.spawnUnit(0, 'rice', x + 118, y + 90),
                    ground = sim.spawnUnit(1, 'rice', x + 90, y - 80),
                    hostile = interceptionShell(sim, x + 125, y + 90),
                    distant = interceptionShell(sim, x + 450, y + 90);
                const definition = UnitDefinition.get(ranged.type),
                    initialHp = hostile.hp,
                    hits = [],
                    groundShots = [];
                step(sim, sim.attackWindupTicksFor(definition) + 2, (s) => {
                    hits.push(...s.events.filter((e) => e.type === 'antiAirHit'));
                    groundShots.push(...s.events.filter((e) => e.type === 'unitThornLaunch'));
                });
                check(
                    hits.length === 1 &&
                        hits[0].sourceId === ranged.id &&
                        hits[0].projectileId === hostile.id &&
                        hostile.hp === initialHp - definition.atk &&
                        distant.hp === initialHp &&
                        !groundShots.length &&
                        ranged.combat.cooldownActive(sim),
                    'ranged windup and cooldown give the shell priority while nearby melee cannot target it',
                    { hits, groundShots, ground: ground.id, melee: melee.id },
                );
                rows.push({
                    scenario: 'ranged attack opportunity prioritizes a visible shell',
                    hits,
                });
            }
            // A carrier owns every remaining passenger until split, bounce or emergency release.
            {
                const launch = (type) => {
                    const { sim } = arena({ deck: [type] });
                    const home = sim.launchCannons(0)[0],
                        grain = LaunchRules.grain(type);
                    sim.creditResources(0, grain.premiumCost || 0, 'premium');
                    check(
                        sim.applyCommand('host', {
                            type: 'LAUNCH',
                            cannonId: home.id,
                            unitType: type,
                            holdMs: LaunchRules.chargeMs,
                            x: home.x + 1000,
                            y: home.y,
                        }),
                        'carrier launch is accepted',
                        type,
                    );
                    check(
                        sim.projectiles.length === 1 &&
                            sim.projectiles[0].payload.count === grain.count &&
                            sim.events.filter((e) => e.type === 'launchFire').length === 1 &&
                            LaunchRules.population(sim, 0).reserved === grain.count,
                        'a single carrier leaves the muzzle with the complete payload',
                        type,
                    );
                    return { sim, home, grain };
                };
                {
                    const { sim, grain } = launch('popcorn');
                    const copy = restored(sim);
                    let split = null;
                    let initialHp = 0;
                    let childCount = 0;
                    let sameOrigin = false;
                    let impacts = 0;
                    step(sim, 60, (world) => {
                        const event = world.events.find((e) => e.type === 'launchSplit');
                        if (event) {
                            check(!split, 'the carrier splits exactly once');
                            split = event;
                            childCount = world.projectiles.length;
                            initialHp = world.projectiles.reduce((sum, p) => sum + p.hp, 0);
                            sameOrigin = world.projectiles.every(
                                (p) =>
                                    p.launchX === event.x &&
                                    p.launchY === event.y &&
                                    p.flightArc.startHeight > 0 &&
                                    p.payload.count === 2,
                            );
                        }
                        impacts += world.events.filter((e) => e.type === 'launchImpact').length;
                    });
                    step(copy, 60);
                    check(
                        split &&
                            split.impactHeightFP > 0 &&
                            childCount === 5 &&
                            initialHp === grain.shellHp &&
                            sameOrigin &&
                            impacts === 5 &&
                            sim.unitResultStats[0].popcorn.deployed === grain.count &&
                            copy.checksum() === sim.checksum(),
                        'one airborne split conserves HP and passengers and restores to five impacts',
                        { split, childCount, initialHp, sameOrigin, impacts },
                    );
                    rows.push({
                        scenario: 'airborne popcorn split',
                        childCount,
                        initialHp,
                        impacts,
                    });
                }
                {
                    const { sim, grain, home } = launch('acorn');
                    const aim = { x: home.x + LaunchRules.maxReachOf('acorn'), y: home.y };
                    const predicted = LaunchRules.volley('acorn', aim, home, sim.world);
                    check(
                        sim.projectiles.every((p) => !p.payload?.sharedVolley),
                        'solo bounce has no shared cargo marker',
                    );
                    const copy = restored(sim),
                        hits = [],
                        speeds = [];
                    let firstBounce = null;
                    step(sim, 60, (world) => {
                        for (const e of world.events) {
                            if (e.type !== 'launchImpact' || e.unit !== 'acorn') continue;
                            hits.push({ x: e.x, y: e.y, tick: world.tick });
                            if (world.projectiles.length) {
                                speeds.push(world.projectiles[0].speed);
                                if (!firstBounce) firstBounce = restored(world);
                            }
                        }
                    });
                    step(copy, 60);
                    const firstDistance = hits[1]?.x - hits[0]?.x,
                        secondDistance = hits[2]?.x - hits[1]?.x,
                        ratio = secondDistance / firstDistance;
                    check(
                        hits.length === 3 &&
                            ratio >= 0.55 &&
                            ratio <= 0.75 &&
                            hits[0].x < hits[1].x &&
                            hits[1].x < hits[2].x &&
                            hits[0].tick < hits[1].tick &&
                            hits[1].tick < hits[2].tick &&
                            speeds.length === 2 &&
                            speeds[0] > speeds[1] &&
                            hits.every(
                                (hit, i) =>
                                    Math.abs(
                                        hit.x - hits[0].x - (predicted[i].x - predicted[0].x),
                                    ) <= 2,
                            ) &&
                            sim.unitResultStats[0].acorn.deployed === grain.count &&
                            sim.checksum() === copy.checksum(),
                        'ground contact produces two real damped rebounds and three deployments',
                        { hits, speeds },
                    );
                    check(firstBounce, 'a mid-rebound checkpoint was observed');
                    step(firstBounce, sim.tick - firstBounce.tick);
                    check(
                        firstBounce.checksum() === sim.checksum(),
                        'mid-rebound checkpoint retains the remaining payload and trajectory',
                    );
                    rows.push({
                        scenario: 'physical acorn rebound',
                        hits,
                        speeds,
                        firstDistance,
                        secondDistance,
                        ratio,
                    });
                }
                {
                    const { LaunchInterception } = await import(
                        new URL('./src/sim/launch-interception.js', location.href)
                    );
                    for (const type of ['popcorn', 'acorn']) {
                        const { sim, grain } = launch(type);
                        step(sim, 1);
                        const carrier = sim.projectiles[0],
                            attacker = sim.buildings.find((b) => b.side === 1);
                        LaunchInterception.hit(sim, attacker, carrier, carrier.hp);
                        check(
                            carrier.alive === false &&
                                LaunchRules.population(sim, 0).reserved === grain.count &&
                                sim.launchDeployments.length === 1,
                            'interception transfers the entire remaining cargo exactly once',
                            type,
                        );
                        let continuations = 0;
                        step(sim, 60, (world) => {
                            continuations += world.events.filter(
                                (e) => e.type === 'launchSplit' || e.type === 'launchImpact',
                            ).length;
                        });
                        check(
                            !continuations && sim.unitResultStats[0][type].deployed === grain.count,
                            'a destroyed carrier never splits or rebounds',
                            type,
                        );
                        rows.push({ scenario: type + ' carrier interception' });
                    }
                }
            }
            // All ordinary cards still spend one order and deliver their declared cargo.
            {
                const cards = [];
                for (const type of LaunchRules.deck) {
                    const { sim } = arena({ deck: [type] });
                    const cannon = sim.launchCannons(0)[0],
                        grain = LaunchRules.grain(type),
                        aim = LaunchRules.target(
                            cannon,
                            cannon.x,
                            cannon.y + 1000,
                            LaunchRules.chargeMs,
                            sim.world,
                            sim.flags[0],
                            type,
                        ),
                        plan = LaunchRules.volley(type, aim, cannon, sim.world);
                    const near = Math.min(
                        ...plan.map((p) => Math.hypot(p.x - cannon.x, p.y - cannon.y)),
                    );
                    check(
                        Math.abs(near - LaunchRules.maxReachOf(type)) <= 1 &&
                            plan.reduce((sum, p) => sum + p.count, 0) === grain.count,
                        'the card preserves its declared nearest range and cargo',
                        { type, near, count: grain.count },
                    );
                    sim.creditResources(0, grain.premiumCost || 0, 'premium');
                    const wallet = sim.wallet[0];
                    check(
                        sim.applyCommand('host', {
                            type: 'LAUNCH',
                            cannonId: cannon.id,
                            unitType: type,
                            holdMs: LaunchRules.chargeMs,
                            ...aim,
                        }) &&
                            sim.wallet[0] === wallet - grain.cost &&
                            LaunchRules.population(sim, 0).reserved === grain.count,
                        'one order spends once and reserves the full cargo',
                        type,
                    );
                    let flew = false,
                        rolled = false,
                        impacts = 0;
                    step(sim, 70, (world) => {
                        impacts += world.events.filter((e) => e.type === 'launchImpact').length;
                        flew ||= world.units.some((u) => u.flight?.phase === 'fly');
                        rolled ||= world.units.some((u) => u.rolling?.kicked);
                    });
                    check(
                        sim.unitResultStats[0][type].deployed === grain.count &&
                            (type !== 'dandelion' || flew) &&
                            (type !== 'coconut' || rolled),
                        'all cargo deploys with its special movement',
                        { type, flew, rolled, impacts },
                    );
                    cards.push({ type, count: grain.count, near, impacts });
                }
                rows.push({ scenario: 'every ordinary artillery card', cards });
            }
            {
                const { sim } = arena({ deck: ['plum'] }),
                    cannon = sim.launchCannons(0)[0],
                    aim = { x: cannon.x, y: cannon.y + 350 },
                    enemy = defender(sim, aim.x, aim.y);
                enemy.combat.cooldownUntil = enemy.combat.moveRecoveryUntil =
                    Number.MAX_SAFE_INTEGER;
                sim.creditResources(0, LaunchRules.grain('plum').premiumCost, 'premium');
                check(
                    sim.applyCommand('host', {
                        type: 'LAUNCH',
                        cannonId: cannon.id,
                        unitType: 'plum',
                        holdMs: LaunchRules.holdFor(350, 'plum'),
                        ...aim,
                    }),
                    'launch an acid shell at a grounded target',
                );
                let marked = false;
                step(sim, 25, (world) => {
                    if (world.events.some((e) => e.type === 'launchImpact' && e.unit === 'plum'))
                        marked ||= !!world.plumAcid?.[enemy.id]?.expires.length;
                });
                check(marked, 'the impact itself applies acid before troops attack');
                rows.push({ scenario: 'acid shell marks a grounded direct hit' });
            }
            // One ordinary launch must produce its promised pattern in the authoritative world.
            {
                const cases = [
                    [
                        'rice',
                        175,
                        0,
                        [
                            [0, -200, 126, 6, 4],
                            [0, -100, 126, 6, 4],
                            [0, 0, 126, 6, 4],
                            [0, 100, 126, 6, 4],
                            [0, 200, 126, 6, 4],
                        ],
                        0,
                    ],
                    ['pea', 225, 0, [[0, 0, 120, 40, 12]], 0, 600, 133],
                    [
                        'redbean',
                        300,
                        0,
                        [
                            [0, 0, 95, 20, 4],
                            [110, 0, 95, 20, 3],
                            [220, 0, 95, 20, 3],
                        ],
                        300,
                    ],
                    [
                        'millet',
                        200,
                        0,
                        [
                            [0, 0, 45, 5, 5],
                            [70, 0, 45, 5, 5],
                            [140, 0, 45, 5, 5],
                            [210, 0, 45, 5, 5],
                        ],
                        200,
                    ],
                    [
                        'corn',
                        100,
                        100,
                        [
                            [0, 0, 65, 8, 2],
                            [90, 0, 65, 8, 2],
                            [180, 0, 65, 9, 2],
                        ],
                        400,
                        440,
                        191,
                    ],
                    ['chestnut', 125, 50, [[0, 0, 50, 10, 10]], 0, 1000, 62],
                ];
                const flights = {};
                for (const [type, cost, oil, expected, gapMs, speed, midHeight] of cases) {
                    const { sim } = arena({ deck: [type] });
                    const cannon = sim.launchCannons(0)[0];
                    const aim = { x: cannon.x + 350, y: cannon.y };
                    sim.creditResources(0, oil, 'premium');
                    check(
                        sim.applyCommand('host', {
                            type: 'LAUNCH',
                            cannonId: cannon.id,
                            unitType: type,
                            holdMs: LaunchRules.holdFor(350, type, 0),
                            ...aim,
                        }) &&
                            sim.wallet[0] === LaunchRules.startingWallet - cost &&
                            sim.premiumWallet[0] === 0,
                        'one artillery order charges the proposed price exactly once',
                        type,
                    );

                    const shots = [];
                    const impacts = new Map();
                    const landings = [];
                    const observe = () => {
                        for (const event of sim.events) {
                            if (event.type === 'launchFire') {
                                const p = sim.projectiles.find(
                                    (shell) => shell.id === event.projectileId,
                                );
                                const midX = (p.launchX + p.lockedAimX) / 2;
                                const midY = (p.launchY + p.lockedAimY) / 2;
                                shots.push({
                                    id: p.id,
                                    tick: sim.tick,
                                    offsetX: p.lockedAimX - aim.x,
                                    offsetY: p.lockedAimY - aim.y,
                                    radius: p.splash,
                                    impact: p.splashBuildingDamage,
                                    count: p.payload.count,
                                    speed: p.speed,
                                    height: LaunchImpact.projectileHeight(sim, p, midX, midY),
                                });
                            } else if (event.type === 'launchImpact') {
                                impacts.set(event.projectileId, { ...event, tick: sim.tick });
                            } else if (event.type === 'launchLand') {
                                landings.push({ ...event, tick: sim.tick });
                            }
                        }
                    };
                    observe();
                    step(sim, sim.tps * 4, observe);
                    const pattern = shots.map((p) => [
                        p.offsetX,
                        p.offsetY,
                        p.radius,
                        p.impact,
                        p.count,
                    ]);
                    check(
                        Math.abs(
                            Math.min(...shots.map((p) => Math.hypot(350 + p.offsetX, p.offsetY))) -
                                350,
                        ) <= 1,
                        'the nearest nominal shell centre is the charged range',
                        { type, pattern },
                    );
                    check(
                        JSON.stringify(pattern) === JSON.stringify(expected),
                        'actual ordered projectiles match the artillery profile',
                        { type, pattern, expected },
                    );
                    check(
                        shots.every(
                            (p, i) => p.tick === Math.round((i * gapMs * sim.tps) / 1000),
                        ) &&
                            shots.every((p) => {
                                const hit = impacts.get(p.id);
                                return (
                                    hit?.radius === p.radius &&
                                    Math.hypot(
                                        hit.x - aim.x - p.offsetX,
                                        hit.y - aim.y - p.offsetY,
                                    ) < 35
                                );
                            }),
                        'projectiles leave on schedule and carry their radius to the intended ground',
                        { type, shots, impacts: [...impacts.values()] },
                    );
                    check(
                        type === 'rice' ||
                            gapMs !== 0 ||
                            new Set([...impacts.values()].map((e) => e.tick)).size === 1,
                        'simultaneous pattern reaches unobstructed ground on one tick',
                        { type, impacts: [...impacts.values()] },
                    );
                    check(
                        shots.every(
                            (p) =>
                                landings
                                    .filter((event) => event.projectileId === p.id)
                                    .reduce((count, event) => count + event.count, 0) === p.count,
                        ),
                        'each shell deploys exactly its share of the launch',
                        type,
                    );
                    if (speed)
                        check(
                            shots[0].speed === speed && shots[0].height === midHeight,
                            'the player cannon uses the authored flight speed and midpoint height',
                            { type, speed, midHeight, shot: shots[0] },
                        );
                    flights[type] = {
                        speed: shots[0].speed,
                        height: shots[0].height,
                        tick: impacts.get(shots[0].id).tick,
                    };
                    if (type === 'corn') {
                        check(
                            landings.every((event) =>
                                event.units.every(
                                    (unit) =>
                                        Math.hypot(unit.x - event.x, unit.y - event.y) <=
                                        shots[0].radius,
                                ),
                            ),
                            'corn deploys a compact group around its landing point',
                            landings,
                        );
                    }
                    if (type === 'chestnut') {
                        check(
                            landings.length === shots[0].count &&
                                new Set(landings.map((event) => event.tick)).size === 1,
                            'chestnut bursts its whole squad out of the shell on one tick',
                            landings,
                        );
                    }
                    rows.push({
                        scenario: 'artillery profile ' + type,
                        pattern,
                        fireTicks: shots.map((p) => p.tick),
                        landingTicks: shots.map((p) => impacts.get(p.id).tick),
                        flight: flights[type],
                    });
                }
                check(
                    flights.corn.height > flights.pea.height &&
                        flights.pea.height > flights.chestnut.height &&
                        flights.corn.tick > flights.pea.tick &&
                        flights.pea.tick > flights.chestnut.tick,
                    'corn flies higher and slower while chestnut flies lower and faster',
                    flights,
                );
            }
            {
                function fight(type) {
                    const { sim, x, y } = arena();
                    const source = sim.spawnUnit(0, type, x - 120, y);
                    const target = defender(sim, x, y);
                    target.combat.cooldownUntil = sim.tick + 3 * sim.tps;
                    const landings = [];
                    let apex = 0;
                    let checkpoint;
                    for (let i = 0; i < 28; i++) {
                        sim.stepSimulation();
                        apex = Math.max(apex, (source.impactMotion?.heightFP || 0) / FP);
                        if (!checkpoint && apex > 0 && type === 'popcorn')
                            checkpoint = restored(sim);
                        else if (checkpoint) {
                            checkpoint.stepSimulation();
                            check(
                                checkpoint.checksum() === sim.checksum(),
                                'popcorn leap restores through detonation',
                            );
                        }
                        for (const event of sim.events) {
                            if (event.sourceId !== source.id) continue;
                            if (event.type === 'unitSelfDestruct' || event.type === 'leapLand')
                                landings.push({
                                    type: event.type,
                                    tick: sim.tick,
                                    height: source.impactMotion?.heightFP || 0,
                                });
                        }
                    }
                    return { apex, landings, alive: source.alive, damage: 10000 - target.hp };
                }

                const redbean = fight('redbean');
                const popcorn = fight('popcorn');
                const ratio = popcorn.apex / redbean.apex;
                check(
                    ratio >= 0.45 && ratio <= 0.55,
                    'popcorn jumps to about half the redbean height',
                    { popcorn, redbean, ratio },
                );
                check(
                    popcorn.landings.length === 1 &&
                        popcorn.landings[0].type === 'unitSelfDestruct' &&
                        !popcorn.alive &&
                        popcorn.damage === 40 &&
                        redbean.landings[0]?.type === 'leapLand',
                    'touching deals one popcorn blast and keeps the redbean shockwave',
                    { popcorn, redbean },
                );

                const { sim, x, y } = arena();
                const airborne = sim.spawnUnit(0, 'popcorn', x - 120, y);
                defender(sim, x, y);
                for (let i = 0; i < 10 && !airborne.impactMotion?.heightFP; i++)
                    sim.stepSimulation();
                check(
                    airborne.impactMotion?.heightFP > 0,
                    'popcorn is airborne before being killed',
                );
                const blasts = (s, id) =>
                    s.events.filter(
                        (event) => event.type === 'unitSelfDestruct' && event.sourceId === id,
                    ).length;
                sim.emitUnitDeath(airborne, 1, 'pea');
                check(blasts(sim, airborne.id) === 1, 'popcorn killed in the air bursts once');
                step(sim, 20, (s) =>
                    check(blasts(s, airborne.id) === 0, 'a dead popcorn does not burst again'),
                );
                const close = arena();
                const grounded = close.sim.spawnUnit(0, 'popcorn', close.x - 45, close.y);
                const closeTarget = defender(close.sim, close.x, close.y);
                closeTarget.combat.cooldownUntil = close.sim.tick + 3 * close.sim.tps;
                const contact = close.sim.unitRadius(grounded) + close.sim.unitRadius(closeTarget);
                let gap = closeTarget.x - grounded.x,
                    bursts = 0;
                for (let i = 0; i < 20 && grounded.alive; i++) {
                    close.sim.stepSimulation();
                    bursts += blasts(close.sim, grounded.id);
                    if (grounded.alive) gap = closeTarget.x - grounded.x;
                }
                check(
                    gap > contact &&
                        !grounded.alive &&
                        bursts === 1 &&
                        Math.hypot(closeTarget.x - grounded.x, closeTarget.y - grounded.y) <=
                            contact + 1 &&
                        closeTarget.hp === 10000 - 40,
                    'a popcorn in reach walks into the body and bursts as it touches',
                    { gap, contact, bursts, hp: closeTarget.hp },
                );
                rows.push({
                    scenario: 'popcorn leaps at half height and detonates on contact',
                    popcorn,
                    redbean,
                    ratio,
                });
            }
            {
                function measure(type, offset) {
                    const { sim } = arena();
                    const home = sim.launchCannons(0)[0];
                    const aim = { x: home.x + 350, y: home.y };
                    const targetPosition = { x: aim.x, y: aim.y + offset };
                    let target;
                    if (type === 'base') {
                        const state = sim.exportState();
                        const base = state.buildings.find((b) => b.id === 'base1');
                        Object.assign(base, targetPosition);
                        sim.importState(state);
                        target = sim.buildingById.get(base.id);
                    } else {
                        sim.flags[1] = { ...targetPosition, forced: false };
                        target = sim.spawnUnit(1, type, targetPosition.x, targetPosition.y);
                        target.hp = target.maxHp = 10000;
                    }
                    check(
                        sim.applyCommand('host', {
                            type: 'LAUNCH',
                            cannonId: home.id,
                            unitType: 'pea',
                            holdMs: LaunchRules.holdFor(350, 'pea', 0),
                            ...aim,
                        }),
                        'the normal player cannon fires a pea shell at the marked ground',
                    );
                    const initial = target.hp;
                    let impact;
                    for (let i = 0; !impact && i < sim.tps * 2; i++) {
                        sim.stepSimulation();
                        impact = sim.events.find((event) => event.type === 'launchImpact');
                    }
                    check(
                        impact?.directHitId === 'low-ground' &&
                            impact.y === aim.y &&
                            Math.abs(impact.x - aim.x) < 20,
                        'the shell hits the same ground point in each size fixture',
                        impact,
                    );
                    return initial - target.hp;
                }
                const radius = LaunchRules.grain('pea').splash;
                const offCenter = ['rice', 'pea', 'acorn'].map((type) => measure(type, 50));
                const edge = measure('rice', radius);
                const building = measure(
                    'base',
                    BuildingDefinition.get('base').size + radius * 0.45,
                );
                check(
                    offCenter.every((damage) => damage === 60) && edge === 30,
                    'artillery scales with distance, without a light, medium or heavy multiplier',
                    { offCenter, edge },
                );
                check(
                    building === 64,
                    'the same off-center shell still deals the old building damage',
                    building,
                );
                rows.push({
                    scenario: 'artillery damage follows the landing point without size bonuses',
                    offCenter,
                    edge,
                    building,
                });
            }
            {
                const { sim, x, y } = arena();
                const acorn = sim.spawnUnit(0, 'acorn', x, y);
                const targets = [
                    defender(sim, x + 45, y),
                    defender(sim, x - 52, y),
                    defender(sim, x, y - 58),
                    defender(sim, x, y + 64),
                ];
                for (const target of targets) target.combat.cooldownUntil = sim.tps * 4;
                const pulses = [];
                let checkpoint;
                for (let i = 0; pulses.length < 5 && i < sim.tps * 3; i++) {
                    sim.stepSimulation();
                    const pulse = sim.events.find(
                        (event) => event.type === 'spinPulse' && event.sourceId === acorn.id,
                    );
                    if (!pulse) continue;
                    const damage = targets.map((target) => target.maxHp - target.hp);
                    const knockback = targets.filter(
                        (target) =>
                            target.impactMotion?.kind === 'knockback' &&
                            target.impactMotion.sourceId === acorn.id,
                    ).length;
                    pulses.push({
                        tick: sim.tick,
                        hits: pulse.hits,
                        damage,
                        knockback,
                        finisher: pulse.finisher,
                    });
                    if (pulses.length === 1) checkpoint = restored(sim);
                }
                check(
                    pulses.length === 5 &&
                        pulses[0].damage.join(',') === '13,13,13,0' &&
                        pulses.every(
                            (pulse, i) =>
                                pulse.hits === 3 &&
                                pulse.finisher === (i === 4) &&
                                pulse.knockback === (i === 4 ? 3 : 0) &&
                                pulse.damage.reduce((sum, dealt) => sum + dealt, 0) ===
                                    39 * (i + 1) &&
                                pulse.tick === pulses[0].tick + (i * sim.tps) / 5,
                        ) &&
                        acorn.maxHp === 300 &&
                        UnitDefinition.get('acorn').speed === 75 &&
                        sim.unitRadius('acorn') === 2 * sim.unitRadius('rice'),
                    'five 0.2s pulses hit at most three enemies, with knockback only on the last',
                    pulses,
                );
                step(checkpoint, sim.tick - checkpoint.tick);
                check(
                    checkpoint.checksum() === sim.checksum(),
                    'spin finisher survives mid-spin restore',
                );
                rows.push({ scenario: 'acorn five-hit finisher', pulses });
            }
            // Approach from outside the former false in-range band while the tower returns fire.
            for (const type of ['base', 'outpost']) {
                const { sim, x, y } = arena();
                if (type === 'outpost') {
                    sim.buildings.push(
                        new Building({
                            id: 'spin-tower',
                            type,
                            side: 1,
                            x: x + 240,
                            y,
                            hp: 500,
                            maxHp: 500,
                            alive: true,
                        }),
                    );
                    sim.markBuildingSpatialDirty();
                    sim.rebuildRuntimeIndexes();
                }
                const tower = sim.buildingById.get(type === 'base' ? 'base1' : 'spin-tower');
                tower.cooldownUntil = 0;
                const acorn = sim.spawnUnit(0, 'acorn', tower.x - 180, tower.y),
                    initialHp = tower.hp,
                    pulses = [];
                let firstDistance = null;
                for (let i = 0; pulses.length < 5 && i < sim.tps * 5; i++) {
                    sim.stepSimulation();
                    const pulse = sim.events.find(
                        (event) => event.type === 'spinPulse' && event.sourceId === acorn.id,
                    );
                    if (!pulse) continue;
                    firstDistance ??= Math.hypot(acorn.x - tower.x, acorn.y - tower.y);
                    pulses.push({ tick: sim.tick, hits: pulse.hits });
                }
                const result = {
                    type,
                    firstDistance,
                    distance: Math.hypot(acorn.x - tower.x, acorn.y - tower.y),
                    damage: initialHp - tower.hp,
                    hp: acorn.hp,
                    pulses,
                };
                console.log('ACORN_TOWER ' + JSON.stringify(result));
                check(
                    pulses.length === 5 &&
                        pulses.every((pulse) => pulse.hits === 1) &&
                        result.damage === 65 &&
                        acorn.hp < acorn.maxHp &&
                        acorn.alive &&
                        firstDistance <=
                            UnitDefinition.get('acorn').spinAttack.radius +
                                BuildingDefinition.get(type).size &&
                        result.distance >=
                            sim.unitRadius(acorn) +
                                BuildingDefinition.get(type).size +
                                NAV_BUILDING_MARGIN -
                                0.1,
                    'acorn approaches and damages a firing tower without penetrating it',
                    result,
                );
                rows.push({ scenario: 'acorn attacks ' + type, ...result });
            }
            function clearOfTerrain(sim, units) {
                for (const u of units.filter((u) => u.alive))
                    check(
                        sim.world.terrain.field.polygonCircleClear(
                            u.x,
                            u.y,
                            sim.unitRadius(u.type) - 0.03,
                        ),
                        'impulse cannot enter wall',
                        { id: u.id, x: u.x, y: u.y },
                    );
            }
            function clearOfBuildings(sim, units) {
                for (const u of units.filter((u) => u.alive))
                    for (const b of sim.buildings.filter((b) => b.alive !== false)) {
                        const required =
                            sim.unitRadius(u.type) +
                            (BuildingDefinition.get(b.type)?.size || 35) +
                            NAV_BUILDING_MARGIN;
                        check(
                            Math.hypot(u.x - b.x, u.y - b.y) >= required - 0.1,
                            'impulse cannot enter building',
                            {
                                id: u.id,
                                building: b.id,
                                distance: Math.hypot(u.x - b.x, u.y - b.y),
                                required,
                            },
                        );
                    }
            }
            // A real shell shock throws a grounded body off the ground; a second shock in the same tick, same or opposite,
            // finds it in the air and does not throw it again (KnockbackRules: area hits only throw grounded bodies).
            {
                const run = (directions) => {
                    const { sim, x, y } = arena(),
                        u = defender(sim, x + 30, y);
                    for (const [i, direction] of directions.entries())
                        LaunchImpact.blast(
                            sim,
                            {
                                id: 'impulse-hit-' + i,
                                side: 0,
                                payload: { type: 'rice', count: 1 },
                            },
                            direction > 0 ? x : x + 60,
                            y,
                            100,
                            0,
                        );
                    const before = u.x;
                    sim.stepSimulation();
                    const measured = {
                        travel: u.x - before,
                        vxFP: u.impactMotion?.vxFP || 0,
                        peakHeightFP: u.impactMotion?.heightFP || 0,
                    };
                    step(sim, 8, () => {
                        measured.peakHeightFP = Math.max(
                            measured.peakHeightFP,
                            u.impactMotion?.heightFP || 0,
                        );
                    });
                    return measured;
                };
                const single = run([1]),
                    doubled = run([1, 1]),
                    cancelled = run([1, -1]);
                check(
                    single.travel > 0 && single.peakHeightFP > 0,
                    'a shell shock throws a grounded body up and away',
                    single,
                );
                check(
                    JSON.stringify(doubled) === JSON.stringify(single) &&
                        JSON.stringify(cancelled) === JSON.stringify(single),
                    'a second shock, same or opposite, does not throw a body already in the air',
                    { single, doubled, cancelled },
                );
                rows.push({
                    scenario:
                        'a shell shock throws a grounded body once; a body in the air is not thrown again',
                    single,
                    doubled,
                    cancelled,
                });
            }
            // Identical impulses change velocity by inverse mass without teleporting either soldier.
            {
                const measurements = [];
                for (const type of ['rice', 'pea']) {
                    const { sim, x, y } = arena(),
                        u = sim.spawnUnit(1, type, x, y);
                    u.hp = u.maxHp = 10000;
                    const initial = [u.x, u.y],
                        impulse = 22500;
                    sim.navigation.motion.applyImpulse(
                        u,
                        { x: impulse, y: 0, z: 0 },
                        { sourceId: 'equal-impulse', originX: x - 10, originY: y },
                    );
                    check(
                        u.x === initial[0] && u.y === initial[1],
                        'applying an impulse changes momentum without moving the body immediately',
                        { type },
                    );
                    const mass = sim.mass(u),
                        vxFP = u.impactMotion.vxFP;
                    sim.stepSimulation();
                    check(
                        u.x > initial[0],
                        'the physics step integrates impulse velocity into actual movement',
                        { type },
                    );
                    measurements.push({ type, mass, vxFP, travel: u.x - initial[0] });
                }
                const [light, heavy] = measurements;
                check(
                    light.mass < heavy.mass && light.vxFP > heavy.vxFP,
                    'the same impulse accelerates the lighter body more',
                );
                check(
                    Math.abs(light.vxFP * light.mass - heavy.vxFP * heavy.mass) <=
                        Math.max(light.mass, heavy.mass),
                    'the same impulse produces equal mass-weighted velocity change',
                    { measurements },
                );
                check(
                    Math.abs(light.travel * light.mass - heavy.travel * heavy.mass) <=
                        Math.max(light.mass, heavy.mass) * 0.05,
                    'inverse mass appears in actual integrated displacement',
                    { measurements },
                );
                rows.push({
                    scenario: 'identical impulse changes velocity and movement by inverse mass',
                    measurements,
                });
            }
            // A wall removes only inward normal velocity; the same body keeps sliding along the wall.
            {
                const { sim, x, y } = arena({ wall: true }),
                    u = defender(sim, x + 70, y),
                    mass = sim.mass(u),
                    beforeY = u.y;
                sim.navigation.motion.applyImpulse(
                    u,
                    { x: 300 * mass, y: 100 * mass, z: 0 },
                    { sourceId: 'oblique-wall-hit', originX: x, originY: y },
                );
                let contact = null;
                step(sim, 8, () => {
                    clearOfTerrain(sim, [u]);
                    if (!contact && u.x >= x + 100 - sim.unitRadius(u.type) - 0.5)
                        contact = {
                            vxFP: u.impactMotion?.vxFP || 0,
                            vyFP: u.impactMotion?.vyFP || 0,
                            x: u.x,
                            y: u.y,
                        };
                });
                check(
                    contact && contact.vxFP <= 0 && contact.vyFP > 0,
                    'wall contact resolves normal momentum while retaining tangential momentum',
                    { contact },
                );
                check(
                    u.y > beforeY + 5 && u.x <= x + 100 - sim.unitRadius(u.type) + 0.03,
                    'the soldier physically slides without entering the wall',
                );
                rows.push({
                    scenario: 'oblique impulse slides with normal velocity resolved',
                    contact,
                    final: [u.x, u.y],
                });
            }
            // A moving hostile body transfers momentum to the struck body rather than merely clipping its own position.
            {
                const { sim, x, y } = arena(),
                    moving = defender(sim, x - 40, y),
                    struck = defender(sim, x + 15, y, 0),
                    initialX = struck.x;
                sim.navigation.motion.applyImpulse(
                    moving,
                    { x: 400 * sim.mass(moving), y: 0, z: 0 },
                    { sourceId: 'body-contact-shot', originX: x - 100, originY: y },
                );
                let transmitted = false,
                    minimumGap = Infinity;
                step(sim, 12, () => {
                    const gap =
                        Math.hypot(moving.x - struck.x, moving.y - struck.y) -
                        sim.unitRadius(moving.type) -
                        sim.unitRadius(struck.type);
                    minimumGap = Math.min(minimumGap, gap);
                    check(
                        gap >= -0.05,
                        'momentum-transferring hostile bodies remain nonpenetrating',
                        { gap },
                    );
                    transmitted ||=
                        struck.impactMotion?.sourceId === moving.id && struck.impactMotion.vxFP > 0;
                });
                check(
                    transmitted && struck.x > initialX + 1,
                    'contact transfers observable momentum and actual movement to the struck body',
                    { transmitted, initialX, finalX: struck.x },
                );
                rows.push({
                    scenario: 'hostile body contact transfers momentum and remains nonpenetrating',
                    minimumGap,
                    finalStruckX: struck.x,
                });
            }
            // A checkpoint during overlapping impulses must preserve accumulated momentum, not recreate a one-shot push.
            {
                const { sim, x, y } = arena(),
                    u = defender(sim, x, y),
                    mass = sim.mass(u);
                sim.navigation.motion.applyImpulse(
                    u,
                    { x: 100 * mass, y: 50 * mass, z: 150 * mass },
                    { sourceId: 'first-shock', originX: x - 10, originY: y },
                );
                step(sim, 2);
                sim.navigation.motion.applyImpulse(
                    u,
                    { x: -25 * mass, y: 75 * mass, z: 100 * mass },
                    { sourceId: 'second-shock', originX: x, originY: y - 10 },
                );
                const copy = restored(sim),
                    before = { ...u.impactMotion };
                check(
                    JSON.stringify(trace(sim, 100)) === JSON.stringify(trace(copy, 100)),
                    'overlapping impulse checkpoint restores the exact future trajectory',
                );
                rows.push({
                    scenario: 'overlapping impulse checkpoint preserves future trajectory',
                    before,
                    checksum: sim.checksum(),
                });
            }
            // The deployment's ejection impulse is applied once, not once as inherited velocity and again as a new kick.
            {
                const { sim, x, y } = arena();
                sim.spawnProjectile({
                    id: 'single-rice-ejection',
                    owner: 'base0',
                    side: 0,
                    type: 'rice',
                    x: x - 10,
                    y,
                    launchX: x - 600,
                    launchY: y,
                    lockedAimX: x,
                    lockedAimY: y,
                    trajectoryPolicy: 'lockedPoint',
                    speed: 750,
                    damage: 1,
                    splash: 100,
                    splashUnitDamage: 1,
                    splashBuildingDamage: 1,
                    damageClass: 'normal',
                    sourceDamageResolved: true,
                    payload: { type: 'rice', count: 1 },
                });
                sim.stepSimulation();
                const event = sim.events.find((e) => e.type === 'launchLand'),
                    u = sim.units.find((u) => u.id === event?.unitIds[0]);
                check(u && sim.mass(u) === 100, 'ejection fixture uses the reference-mass soldier');
                check(
                    u.impactMotion?.vzFP ===
                        ((LaunchImpactRules.referenceMass * LaunchImpactRules.deploymentLift) /
                            sim.mass(u)) *
                            FP,
                    'ground packet gives exactly one authored ejection impulse',
                    { vzFP: u.impactMotion?.vzFP },
                );
                rows.push({
                    scenario: 'deployment applies exactly one vertical ejection impulse',
                    vzFP: u.impactMotion.vzFP,
                });
            }
            // An earlier body contact stops the original sweep; a later candidate must not receive a ghost impulse.
            {
                const { sim, x, y } = arena(),
                    a = sim.spawnUnit(1, 'rice', x - 100, y),
                    radius = sim.unitRadius('rice') + sim.unitRadius('pea');
                a.hp = a.maxHp = 10000;
                const b = defender(sim, a.x + radius + 5, y, 0),
                    c = defender(sim, a.x + radius + 55, y, 0);
                for (const u of [b, c])
                    u.impactMotion = {
                        kind: 'knockback',
                        startTick: 0,
                        endTick: 100,
                        recoverUntilTick: 101,
                        heightFP: 0,
                        vzFP: 0,
                        vxFP: 0,
                        vyFP: 0,
                        originX: u.x,
                        originY: u.y,
                        sourceId: 'existing-rest-state',
                    };
                const beforeC = [c.x, c.y];
                sim.navigation.motion.applyImpulse(
                    a,
                    { x: 600 * sim.mass(a), y: 0, z: 0 },
                    { sourceId: 'first-body-shot', originX: a.x, originY: y },
                );
                sim.stepSimulation();
                check(
                    b.impactMotion.vxFP > 0,
                    'first reachable body receives actual contact momentum',
                );
                const gapBC =
                    Math.hypot(b.x - c.x, b.y - c.y) -
                    sim.unitRadius(b.type) -
                    sim.unitRadius(c.type);
                check(
                    gapBC > 0.1,
                    'the struck body has not physically reached the later body in this tick',
                    { gapBC },
                );
                check(
                    c.impactMotion.vxFP === 0 &&
                        c.impactMotion.vyFP === 0 &&
                        c.x === beforeC[0] &&
                        c.y === beforeC[1],
                    'a later unreachable candidate receives neither ghost momentum nor movement',
                    {
                        velocity: [c.impactMotion.vxFP, c.impactMotion.vyFP],
                        beforeC,
                        afterC: [c.x, c.y],
                    },
                );
                rows.push({
                    scenario: 'first body contact excludes unreachable later candidates',
                    gapBC,
                    velocityC: [c.impactMotion.vxFP, c.impactMotion.vyFP],
                });
            }
            // A collision within one tick integrates the post-impact velocities through the tick's remaining time.
            {
                const { sim, x, y } = arena(),
                    a = sim.spawnUnit(1, 'rice', x - 100, y),
                    radius = sim.unitRadius('rice') + sim.unitRadius('pea');
                a.hp = a.maxHp = 10000;
                const b = defender(sim, a.x + radius + 10, y, 0),
                    startA = a.x,
                    startB = b.x,
                    speed = 600,
                    dt = 1 / sim.tps;
                b.impactMotion = {
                    kind: 'knockback',
                    startTick: 0,
                    endTick: 100,
                    recoverUntilTick: 101,
                    heightFP: 0,
                    vzFP: 0,
                    vxFP: 0,
                    vyFP: 0,
                    originX: b.x,
                    originY: b.y,
                    sourceId: 'existing-rest-state',
                };
                sim.navigation.motion.applyImpulse(
                    a,
                    { x: speed * sim.mass(a), y: 0, z: 0 },
                    { sourceId: 'remaining-time-shot', originX: startA, originY: y },
                );
                const massA = sim.mass(a),
                    massB = sim.mass(b),
                    restitution = LaunchImpactRules.restitution,
                    remaining = dt - 10 / speed;
                const velocityA = (speed * (massA - restitution * massB)) / (massA + massB),
                    velocityB = (speed * (1 + restitution) * massA) / (massA + massB);
                const expectedA = startA + 10 + velocityA * remaining,
                    expectedB = startB + velocityB * remaining;
                sim.stepSimulation();
                check(
                    Math.abs(a.x - expectedA) < 0.1 && Math.abs(b.x - expectedB) < 0.1,
                    'both bodies move with post-impact velocity during the same tick remainder',
                    {
                        actual: [a.x, b.x],
                        expected: [expectedA, expectedB],
                        remaining,
                        velocityA,
                        velocityB,
                    },
                );
                check(
                    b.x - a.x >= radius - 0.05,
                    'post-impact integration retains contact nonpenetration',
                );
                const drag = Math.max(0, 1 - LaunchImpactRules.groundDrag / sim.tps);
                check(
                    Math.abs(a.impactMotion.vxFP - velocityA * FP * drag) < 3 &&
                        Math.abs(b.impactMotion.vxFP - velocityB * FP * drag) < 3,
                    'drag is applied once after contact integration',
                    {
                        actual: [a.impactMotion.vxFP, b.impactMotion.vxFP],
                        expected: [velocityA * FP * drag, velocityB * FP * drag],
                    },
                );
                rows.push({
                    scenario:
                        'same-tick contact integrates both post-impact velocities before drag',
                    actual: [a.x, b.x],
                    expected: [expectedA, expectedB],
                });
            }
            // Three moving bodies share one chronological collision timeline: B-C contact changes the later A-B contact.
            {
                const { sim, x, y } = arena(),
                    units = [
                        sim.spawnUnit(0, 'rice', x - 100, y),
                        sim.spawnUnit(1, 'rice', x - 20, y),
                        sim.spawnUnit(0, 'rice', x + 20, y),
                    ];
                for (const u of units) {
                    u.hp = u.maxHp = 10000;
                    u.impactMotion = {
                        kind: 'knockback',
                        startTick: 0,
                        endTick: 100,
                        recoverUntilTick: 101,
                        heightFP: 0,
                        vzFP: 0,
                        vxFP: 0,
                        vyFP: 0,
                        originX: u.x,
                        originY: u.y,
                        sourceId: 'stationary-contact-fixture',
                    };
                }
                sim.navigation.motion.applyImpulse(
                    units[0],
                    { x: 1000 * sim.mass(units[0]), y: 0, z: 0 },
                    { sourceId: 'left-moving-shot' },
                );
                sim.navigation.motion.applyImpulse(
                    units[2],
                    { x: -800 * sim.mass(units[2]), y: 0, z: 0 },
                    { sourceId: 'right-moving-shot' },
                );
                const before = units.map((u) => ({ id: u.id, x: u.x, vxFP: u.impactMotion.vxFP }));
                const initialMomentum = units.reduce(
                    (sum, u) => sum + (sim.mass(u) * u.impactMotion.vxFP) / FP,
                    0,
                );
                sim.stepSimulation();
                const [a, b, c] = units,
                    gaps = [
                        b.x - a.x - sim.unitRadius(a.type) - sim.unitRadius(b.type),
                        c.x - b.x - sim.unitRadius(b.type) - sim.unitRadius(c.type),
                    ];
                const after = units.map((u) => ({
                    id: u.id,
                    x: u.x,
                    vxFP: u.impactMotion?.vxFP || 0,
                }));
                check(
                    a.x < b.x && b.x < c.x && gaps.every((gap) => gap >= -0.05),
                    'chronological three-body contact preserves order and hostile nonpenetration',
                    { before, after, gaps },
                );
                const expectedMomentum =
                        initialMomentum * Math.max(0, 1 - LaunchImpactRules.groundDrag / sim.tps),
                    actualMomentum = units.reduce(
                        (sum, u) => sum + (sim.mass(u) * (u.impactMotion?.vxFP || 0)) / FP,
                        0,
                    );
                check(
                    Math.abs(actualMomentum - expectedMomentum) < 5,
                    'three-body collision conserves momentum apart from the authored once-per-step drag',
                    { before, after, expectedMomentum, actualMomentum },
                );
                rows.push({
                    scenario: 'chronological three-body contact preserves order, gap and momentum',
                    before,
                    after,
                    gaps,
                    expectedMomentum,
                    actualMomentum,
                });
            }
            // A contact-iteration budget must not discard physical time for an unrelated moving soldier.
            {
                const { sim, x, y } = arena(),
                    pairs = [],
                    rest = (u) => {
                        u.hp = u.maxHp = 10000;
                        u.impactMotion = {
                            kind: 'knockback',
                            startTick: 0,
                            endTick: 100,
                            recoverUntilTick: 101,
                            heightFP: 0,
                            vzFP: 0,
                            vxFP: 0,
                            vyFP: 0,
                            originX: u.x,
                            originY: u.y,
                            sourceId: 'fixed-contact-rest',
                        };
                    };
                for (let i = 0; i < 33; i++) {
                    const px = x - 450 + (i % 6) * 150,
                        py = y - 450 + Math.floor(i / 6) * 150;
                    const a = sim.spawnUnit(1, 'rice', px, py),
                        radius = sim.unitRadius('rice') * 2,
                        b = sim.spawnUnit(0, 'rice', px + radius + (i + 1) * 0.5, py);
                    rest(a);
                    rest(b);
                    pairs.push([a, b]);
                    sim.navigation.motion.applyImpulse(
                        a,
                        { x: 200 * sim.mass(a), y: 0, z: 0 },
                        { sourceId: 'separate-pair-' + i },
                    );
                }
                const probe = sim.spawnUnit(0, 'rice', x + 700, y + 700);
                rest(probe);
                const initialX = probe.x,
                    expectedTravel = 100 / sim.tps;
                sim.navigation.motion.applyImpulse(
                    probe,
                    { x: 100 * sim.mass(probe), y: 0, z: 0 },
                    { sourceId: 'independent-clock-probe' },
                );
                sim.stepSimulation();
                const actualTravel = probe.x - initialX;
                check(
                    Math.abs(actualTravel - expectedTravel) < 0.03,
                    'many distinct contact times cannot discard the unrelated probe remaining timestep',
                    { expectedTravel, actualTravel, pairs: pairs.length },
                );
                for (const [a, b] of pairs) {
                    const gap = b.x - a.x - sim.unitRadius(a.type) - sim.unitRadius(b.type);
                    check(gap >= -0.05, 'each independent contact pair remains nonpenetrating', {
                        pair: [a.id, b.id],
                        gap,
                    });
                    check(
                        b.impactMotion?.vxFP > 0,
                        'every reachable pair resolves its contact within the same physical tick',
                        { pair: [a.id, b.id] },
                    );
                }
                rows.push({
                    scenario:
                        'many distinct contact times preserve full tick duration and resolve every pair',
                    pairs: pairs.length,
                    expectedTravel,
                    actualTravel,
                });
            }
            // A soldier moved by impulse crosses a low shell between authority samples; relative sweep must observe that motion.
            {
                const { sim, x, y } = arena(),
                    victim = defender(sim, x - 30, y - 40),
                    initialY = victim.y;
                sim.navigation.motion.applyImpulse(
                    victim,
                    { x: 0, y: 800 * sim.mass(victim), z: 0 },
                    { sourceId: 'crossing-impulse' },
                );
                shell(sim, x, y, { startX: x - 60, count: 1 });
                sim.stepSimulation();
                const impact = sim.events.find((e) => e.type === 'launchImpact');
                check(
                    victim.y > y && initialY < y,
                    'the soldier actually crosses the projectile line during this physical tick',
                    { initialY, finalY: victim.y, projectileY: y },
                );
                check(
                    impact?.directHitId === victim.id,
                    'a low shell hits the impulse-driven crossing rather than treating the soldier as stationary',
                    { impact, victim: victim.id },
                );
                rows.push({
                    scenario:
                        'relative projectile sweep includes impulse movement in the current tick',
                    initialY,
                    finalY: victim.y,
                    directHitId: impact.directHitId,
                });
            }
            // A one-at-a-time bundle (land 'bundle': black bean) opens over several ticks; its twelve soldiers
            // recover on the ground.
            {
                const { sim, x, y } = arena();
                shell(sim, x, y, { type: 'black-bean' });
                sim.stepSimulation();
                const firstCount = sim.units.filter((u) => u.side === 0).length;
                check(firstCount < 12, 'bundle must not instantly materialize its entire squad', {
                    firstCount,
                });
                check(sim.launchDeployments?.length > 0, 'landing leaves pending deployment');
                const copy = restored(sim),
                    a = trace(sim, 60),
                    b = trace(copy, 60);
                check(
                    JSON.stringify(a) === JSON.stringify(b),
                    'pending deployment and airborne soldiers restore deterministically',
                );
                const squad = sim.units.filter((u) => u.side === 0);
                check(
                    squad.length === 12 && squad.every((u) => u.alive),
                    'all twelve soldiers deploy exactly once',
                    { count: squad.length },
                );
                check(
                    squad.every(
                        (u) =>
                            !u.impactMotion ||
                            (u.impactMotion.heightFP === 0 &&
                                sim.tick >= u.impactMotion.recoverUntilTick),
                    ),
                    'deployed soldiers land and recover',
                );
                clearOfBuildings(sim, squad);
                rows.push({
                    scenario: 'bundle opens, deploys and recovers; mid-deployment restore',
                    firstCount,
                    finalCount: squad.length,
                    checksum: sim.checksum(),
                });
            }
            // Center impact launches a defender farther/higher than a defender near the splash edge.
            {
                const { sim, x, y } = arena(),
                    center = defender(sim, x + 30, y),
                    edge = defender(sim, x + 90, y);
                shell(sim, x, y, { count: 1 });
                const initial = [center.x, edge.x],
                    peaks = [0, 0],
                    maxTravel = [0, 0];
                let airborneCopy,
                    edgeShoved = false;
                step(sim, 20, (s) => {
                    edgeShoved ||=
                        edge.impactMotion?.kind === 'knockback' && edge.impactMotion.vxFP > 0;
                    [center, edge].forEach((u, i) => {
                        peaks[i] = Math.max(peaks[i], u.impactMotion?.heightFP || 0);
                        maxTravel[i] = Math.max(maxTravel[i], u.x - initial[i]);
                    });
                    if (s.tick === 2) {
                        check(
                            center.impactMotion?.heightFP > 0,
                            'checkpoint is captured during actual flight',
                        );
                        airborneCopy = restored(s);
                    }
                });
                check(
                    peaks[0] > 0 && maxTravel[0] > 5,
                    'center defender is physically launched and displaced',
                    { peaks, maxTravel },
                );
                check(edgeShoved, 'edge defender receives a real outward shove');
                check(maxTravel[0] > maxTravel[1], 'center impulse exceeds edge shove', {
                    maxTravel,
                });
                check(peaks[0] > peaks[1], 'center launch exceeds edge lift', { peaks });
                step(airborneCopy, 18);
                check(
                    airborneCopy.checksum() === sim.checksum(),
                    'airborne checkpoint preserves impulse integration',
                );
                check(
                    JSON.stringify(trace(sim, 60)) === JSON.stringify(trace(airborneCopy, 60)),
                    'knockback restore follows same trajectory',
                );
                check(
                    !center.impactMotion || center.impactMotion.heightFP === 0,
                    'launched defender returns to ground',
                );
                rows.push({
                    scenario: 'center launch versus edge shove',
                    peaks,
                    maxTravel,
                    checksum: sim.checksum(),
                });
            }
            // Contact solvers must clip blast impulses against a wall and a building, rather than teleporting through.
            for (const obstacle of ['wall', 'building']) {
                const { sim, x, y } = arena({ wall: obstacle === 'wall' });
                if (obstacle === 'building') {
                    sim.buildings.push(
                        new Building({
                            id: 'impact-outpost',
                            type: 'outpost',
                            side: 1,
                            x: x + 170,
                            y,
                            hp: 100000,
                            maxHp: 100000,
                            alive: true,
                        }),
                    );
                    sim.rebuildRuntimeIndexes();
                }
                const u = defender(sim, x + 65, y);
                shell(sim, x + 15, y, { count: 1 });
                let moved = false,
                    previous = u.x;
                step(sim, 15, () => {
                    moved ||= Math.abs(u.x - previous) > 0.01;
                    previous = u.x;
                    clearOfTerrain(sim, [u]);
                    clearOfBuildings(sim, [u]);
                });
                check(moved, obstacle + ': blast actually attempts movement');
                rows.push({ scenario: 'impact clipped by ' + obstacle, x: u.x, y: u.y });
            }
            // A blast-driven enemy cannot cross a friendly body; the friendly receives no blast impulse.
            {
                const { sim, x, y } = arena(),
                    enemy = defender(sim, x + 30, y),
                    ally = defender(sim, x + 90, y, 0);
                shell(sim, x, y, { count: 1 });
                let minimumGap = Infinity,
                    observedImpulse = false;
                step(sim, 15, () => {
                    observedImpulse ||= !!enemy.impactMotion;
                    const gap =
                        Math.hypot(enemy.x - ally.x, enemy.y - ally.y) -
                        (sim.radiusFP(enemy) + sim.radiusFP(ally)) / FP;
                    minimumGap = Math.min(minimumGap, gap);
                    check(gap >= -0.05, 'blast-driven hostile bodies remain nonpenetrating', {
                        gap,
                        enemy: [enemy.x, enemy.y],
                        ally: [ally.x, ally.y],
                    });
                    check(
                        !ally.impactMotion ||
                            !String(ally.impactMotion.sourceId).startsWith('qa-shell-'),
                        'friendly unit does not directly receive its own shell blast impulse; body contact may transfer momentum',
                    );
                });
                check(observedImpulse, 'contact scenario exercises a real blast impulse');
                rows.push({ scenario: 'hostile contact and friendly blast policy', minimumGap });
            }
            // An enemy standing under the high part of an arc is passed; one near the low approach causes contact.
            for (const altitude of ['high', 'low']) {
                const { sim, x, y } = arena(),
                    victimX = altitude === 'high' ? x - 300 : x - 5;
                const u = defender(sim, victimX, y);
                shell(sim, x, y, { startX: altitude === 'high' ? victimX - 30 : x - 25, count: 1 });
                const initialHP = u.hp;
                sim.stepSimulation();
                if (altitude === 'high')
                    check(
                        sim.projectiles.length === 1 && u.hp === initialHP && !u.impactMotion,
                        'high arc passes over a grounded unit',
                    );
                else
                    check(
                        sim.projectiles.length === 0 && u.impactMotion?.sourceId,
                        'low approach directly hits instead of crossing a unit',
                        { projectiles: sim.projectiles.length, unit: u.toState() },
                    );
                rows.push({
                    scenario: altitude + ' arc contact',
                    projectiles: sim.projectiles.length,
                    hp: u.hp,
                });
            }
            // Planar overlap alone is not a hit: a low shell passes below an airborne body's bottom.
            {
                const contacts = [];
                for (const bottom of [100, 0]) {
                    const { sim, x, y } = arena(),
                        victim = defender(sim, x - 5, y);
                    if (bottom)
                        victim.impactMotion = {
                            kind: 'knockback',
                            startTick: 0,
                            endTick: 40,
                            recoverUntilTick: 45,
                            heightFP: bottom * FP,
                            vzFP: 0,
                            vxFP: 0,
                            vyFP: 0,
                            originX: victim.x,
                            originY: victim.y,
                            sourceId: 'qa-existing-flight',
                        };
                    shell(sim, x, y, { startX: x - 14, count: 1 });
                    const shot = sim.projectiles.at(-1),
                        projectileHeight = LaunchImpact.projectileHeight(sim, shot, shot.x, shot.y);
                    check(
                        projectileHeight >= 18 && projectileHeight <= 22,
                        'underflight fixture actually places the shell near height twenty',
                        { projectileHeight },
                    );
                    sim.stepSimulation();
                    const impact = sim.events.find((e) => e.type === 'launchImpact');
                    check(
                        impact,
                        'low projectile reaches its landing point in the height-slab scenario',
                    );
                    if (bottom)
                        check(
                            impact.directHitId !== victim.id,
                            'a roughly twenty-high shell must pass below the airborne body bottom at one hundred',
                            { directHitId: impact.directHitId, victim: victim.id, bottom },
                        );
                    else
                        check(
                            impact.directHitId === victim.id,
                            'the same shell directly hits a body occupying its height interval',
                            { directHitId: impact.directHitId, victim: victim.id },
                        );
                    contacts.push({
                        bodyBottom: bottom,
                        projectileHeight,
                        directHitId: impact.directHitId,
                    });
                }
                rows.push({
                    scenario:
                        'vertical body slab rejects underflight and accepts matching-height contact',
                    contacts,
                });
            }
            // Even a one-unit-wide raised floor is solid to a low shot, while an arc above it passes. The released
            // packet is a one-at-a-time bundle (black bean), so it stays pending while it falls.
            {
                const contacts = [];
                for (const altitude of ['low', 'high']) {
                    const { sim, x, y } = arena(),
                        state = sim.exportState(),
                        ridgeX = x - (altitude === 'low' ? 55 : 300);
                    state.mapDescriptor = structuredClone(state.mapDescriptor);
                    state.mapDescriptor.terrain.layers = [
                        {
                            id: 'thin-raised-floor',
                            level: 2,
                            points: [
                                { x: ridgeX, y: y - 80 },
                                { x: ridgeX + 1, y: y - 80 },
                                { x: ridgeX + 1, y: y + 80 },
                                { x: ridgeX, y: y + 80 },
                            ],
                        },
                    ];
                    sim.importState(state);
                    shell(sim, x, y, {
                        startX: altitude === 'low' ? x - 80 : x - 330,
                        count: altitude === 'low' ? 12 : 0,
                        type: 'black-bean',
                    });
                    const shot = sim.projectiles.at(-1);
                    sim.stepSimulation();
                    const impact = sim.events.find((e) => e.type === 'launchImpact');
                    if (altitude === 'low') {
                        check(
                            impact?.directHitId === 'thin-raised-floor',
                            'low shot hits the thin raised floor before crossing it',
                            { impact },
                        );
                        const expectedHeightFP = Math.round(
                            LaunchImpact.projectileHeight(sim, shot, impact.x, impact.y) * FP,
                        );
                        check(
                            Math.abs(impact.impactHeightFP - expectedHeightFP) <= 3 &&
                                impact.impactHeightFP < 96 * FP,
                            'cliff-face contact keeps actual projectile altitude instead of teleporting to plateau height',
                            { actual: impact.impactHeightFP, expected: expectedHeightFP },
                        );
                        check(
                            impact.x <= ridgeX - 1 / FP + 0.001 &&
                                impact.x >= ridgeX - 2 / FP - 0.001,
                            'cliff contact stays one fixed-point step outside the raised floor',
                            { impactX: impact.x, ridgeX },
                        );
                        const packet = sim.launchDeployments[0];
                        check(
                            packet &&
                                Math.round(
                                    sim.world.terrain.surfaces.heightAt(packet.x, packet.y) * FP,
                                ) +
                                    packet.heightFP ===
                                    impact.impactHeightFP,
                            'cliff-face packet starts at actual contact height',
                        );
                        let released = 0;
                        const packetHeights = [packet.heightFP];
                        const observeReleases = (world) => {
                            for (const group of world.launchDeployments)
                                packetHeights.push(group.heightFP);
                            for (const event of world.events.filter((e) => e.type === 'launchLand'))
                                for (const id of event.unitIds) {
                                    const birth = event.units.find((unit) => unit.id === id);
                                    check(
                                        birth && birth.x < ridgeX,
                                        'a packet below the ridge cannot instantly release a soldier on the opposite side',
                                        { birth, ridgeX },
                                    );
                                    const unit = world.units.find((u) => u.id === id),
                                        floorFP = Math.round(
                                            world.world.terrain.surfaces.heightAt(unit.x, unit.y) *
                                                FP,
                                        );
                                    released++;
                                    check(
                                        floorFP <= event.impactHeightFP &&
                                            event.impactHeightFP < 96 * FP,
                                        'cliff-face soldier releases below the plateau without a height jump',
                                        { floorFP, height: event.impactHeightFP },
                                    );
                                    check(
                                        floorFP + unit.impactMotion.heightFP ===
                                            event.impactHeightFP,
                                        'cliff-face soldier and falling packet share the same release altitude',
                                    );
                                }
                        };
                        observeReleases(sim);
                        step(sim, 60, observeReleases);
                        check(
                            released === 12 && sim.launchDeployments.length === 0,
                            'cliff-face packet finds safe space and releases every soldier',
                            { released, pending: sim.launchDeployments.length },
                        );
                        check(
                            packetHeights.some((height) => height < packetHeights[0]),
                            'cliff-face packet falls from contact altitude before emptying',
                        );
                    } else
                        check(
                            !impact && sim.projectiles.length === 1,
                            'high arc crosses the same thin raised floor without impact',
                        );
                    contacts.push({
                        altitude,
                        directHitId: impact?.directHitId || null,
                        impactHeightFP: impact?.impactHeightFP || null,
                    });
                }
                rows.push({
                    scenario: 'thin raised terrain catches low shots and allows high arcs',
                    contacts,
                });
            }
            // An airborne direct hit opens its packet at contact height; pending and released grains stay continuous
            // (a one-at-a-time bundle: black bean).
            {
                const { sim, x, y } = arena(),
                    victim = defender(sim, x - 100, y);
                victim.impactMotion = {
                    kind: 'knockback',
                    startTick: 0,
                    endTick: 40,
                    recoverUntilTick: 45,
                    heightFP: 100 * FP,
                    vzFP: 0,
                    vxFP: 0,
                    vyFP: 0,
                    originX: victim.x,
                    originY: victim.y,
                    sourceId: 'qa-existing-flight',
                };
                shell(sim, x, y, { startX: x - 130, type: 'black-bean' });
                sim.stepSimulation();
                const impact = sim.events.find((e) => e.type === 'launchImpact'),
                    first = sim.events.find((e) => e.type === 'launchLand');
                check(
                    impact?.directHitId === victim.id && impact.impactHeightFP > 90 * FP,
                    'direct hit records actual airborne contact height',
                    { impact },
                );
                check(
                    first?.impactHeightFP === impact.impactHeightFP,
                    'first released soldier starts at packet contact height',
                    { impact, first },
                );
                const born = sim.units.find((u) => u.id === first.unitIds[0]);
                check(
                    Math.round(sim.world.terrain.surfaces.heightAt(born.x, born.y) * FP) +
                        born.impactMotion.heightFP ===
                        impact.impactHeightFP,
                    'released soldier authority height matches airborne packet',
                );
                const group = sim.launchDeployments[0],
                    firstHeight = group.heightFP;
                check(
                    group.heightFP +
                        Math.round(sim.world.terrain.surfaces.heightAt(group.x, group.y) * FP) ===
                        impact.impactHeightFP,
                    'pending packet retains relative contact height',
                );
                const releasedIds = new Set(first.unitIds),
                    releaseCounts = new Map(first.unitIds.map((id) => [id, 1]));
                const copy = restored(sim),
                    a = [],
                    b = [],
                    heights = [firstHeight];
                step(sim, 60, (world) => {
                    a.push(world.checksum());
                    if (world.launchDeployments.length)
                        heights.push(world.launchDeployments[0].heightFP);
                    for (const event of world.events.filter((e) => e.type === 'launchLand'))
                        for (const id of event.unitIds) {
                            releasedIds.add(id);
                            releaseCounts.set(id, (releaseCounts.get(id) || 0) + 1);
                            const unit = world.units.find((u) => u.id === id);
                            check(
                                unit &&
                                    Math.round(
                                        world.world.terrain.surfaces.heightAt(unit.x, unit.y) * FP,
                                    ) +
                                        unit.impactMotion.heightFP ===
                                        event.impactHeightFP,
                                'each later release uses current falling packet height',
                            );
                        }
                });
                step(copy, 60, (world) => b.push(world.checksum()));
                check(
                    JSON.stringify(a) === JSON.stringify(b),
                    'airburst packet falling and release queue restore exactly',
                );
                check(
                    heights.some((height) => height < firstHeight),
                    'remaining packet physically falls after airborne contact',
                );
                check(
                    releasedIds.size === 12 &&
                        [...releaseCounts.values()].every((n) => n === 1) &&
                        sim.launchDeployments.length === 0,
                    'airburst releases its complete squad exactly once before subsequent combat deaths',
                    {
                        released: [...releasedIds],
                        releaseCounts: [...releaseCounts],
                        pending: sim.launchDeployments,
                    },
                );
                rows.push({
                    scenario: 'airborne impact preserves packet and released soldier height',
                    impactHeightFP: impact.impactHeightFP,
                    firstHeight,
                    lowestPendingHeight: Math.min(...heights),
                    checksum: sim.checksum(),
                });
            }
            // A ground burst cannot damage or re-launch a body far above its three-dimensional reach.
            {
                const contacts = [];
                for (const bottom of [300, 0]) {
                    const { sim, x, y } = arena(),
                        victim = defender(sim, x + 30, y);
                    if (bottom)
                        victim.impactMotion = {
                            kind: 'knockback',
                            startTick: 0,
                            endTick: 40,
                            recoverUntilTick: 45,
                            heightFP: bottom * FP,
                            vzFP: 0,
                            vxFP: 0,
                            vyFP: 0,
                            originX: victim.x,
                            originY: victim.y,
                            sourceId: 'qa-existing-flight',
                        };
                    const hp = victim.hp;
                    shell(sim, x, y, { count: 1 });
                    sim.stepSimulation();
                    if (bottom)
                        check(
                            victim.hp === hp &&
                                victim.impactMotion.sourceId === 'qa-existing-flight' &&
                                victim.impactMotion.vxFP === 0 &&
                                victim.impactMotion.vyFP === 0,
                            'ground burst misses the vertically separated body in both damage and impulse',
                        );
                    else
                        check(
                            victim.hp < hp &&
                                victim.impactMotion?.sourceId !== 'qa-existing-flight',
                            'overlapping ground body receives both blast damage and impulse',
                        );
                    contacts.push({
                        bodyBottom: bottom,
                        hpLost: hp - victim.hp,
                        sourceId: victim.impactMotion?.sourceId,
                    });
                }
                rows.push({
                    scenario: 'blast damage and impulse share three-dimensional body distance',
                    contacts,
                });
            }
            // Lethal damage ends combat immediately, while the corpse completes its physical trajectory.
            {
                const { sim, x, y } = arena(),
                    victim = defender(sim, x + 30, y),
                    observer = defender(sim, x - 200, y, 0);
                victim.hp = 1;
                observer.target = victim.id;
                shell(sim, x, y, { count: 1 });
                sim.stepSimulation();
                check(!victim.alive && victim.hp <= 0, 'lethal shell immediately ends target life');
                check(
                    sim.units.some((u) => u.id === victim.id) && victim.impactMotion,
                    'lethal shell preserves a flying corpse until its motion finishes',
                );
                const initialHeight = victim.impactMotion.heightFP;
                sim.stepSimulation();
                check(
                    victim.impactMotion?.heightFP > initialHeight,
                    'dead victim continues rising after the lethal tick',
                );
                check(
                    observer.target !== victim.id,
                    'combat stops targeting the dead victim on the next authority update',
                );
                const copy = restored(sim),
                    a = trace(sim, 100),
                    b = trace(copy, 100);
                check(
                    JSON.stringify(a) === JSON.stringify(b),
                    'flying corpse restores with the same authority trajectory',
                );
                check(
                    !sim.units.some((u) => u.id === victim.id),
                    'finished corpse is removed by scheduled cleanup',
                );
                rows.push({
                    scenario:
                        'lethal impact keeps corpse motion, ends targeting, restores and cleans up',
                    initialHeight,
                    checksum: sim.checksum(),
                });
            }
            // Both direct roof hits and terrain hits inside a friendly footprint must release before destruction.
            for (const side of [0, 1]) {
                const { LaunchRules } = await import(
                    new URL('./src/sim/launch-rules.js', location.href)
                );
                const sim = new StrategySim(12345);
                const site = sim.capturePoints.find((point) => point.id === 'natural-2');
                const cannon = sim.spawnOutpost(site, side);
                cannon.hp = cannon.maxHp;
                sim.completeConstruction(cannon);
                const base = sim.buildings.find((building) => building.id === 'base1');
                base.hp = base.maxHp = 100000;
                // Isolate the landing contact with the base from interception by that base.
                base.cooldownUntil = Number.MAX_SAFE_INTEGER;
                const actor = side === 0 ? 'host' : 'guest';
                check(
                    sim.applyCommand(actor, { type: 'UPGRADE_LAUNCH_RANGE' }) &&
                        sim.applyCommand(actor, {
                            type: 'LAUNCH',
                            cannonId: cannon.id,
                            unitType: 'rice',
                            holdMs: LaunchRules.holdFor(side === 0 ? 550 : 460, 'rice', 1),
                            x: base.x,
                            y: base.y,
                        }),
                    'first upgraded rice volley launches from the captured natural',
                );
                const radius = BuildingDefinition.get(base.type).size;
                const distance = (point) => Math.hypot(point.x - base.x, point.y - base.y);
                let impact;
                for (let i = 0; i < sim.tps * 2 && !impact; i++) {
                    sim.stepSimulation();
                    impact = sim.events.find(
                        (event) =>
                            event.type === 'launchImpact' &&
                            event.directHitId === (side === 0 ? base.id : 'base-high-1') &&
                            distance(event) < radius,
                    );
                }
                check(impact, 'central pellet impacts inside the base footprint');
                // A burst releases on the impact tick (its launchLand carries the release point); a pending
                // group keeps it until the next release.
                const release =
                    sim.launchDeployments.find(
                        (pending) => pending.projectileId === impact.projectileId,
                    ) ||
                    sim.events.find(
                        (event) =>
                            event.type === 'launchLand' &&
                            event.projectileId === impact.projectileId,
                    );
                check(
                    release && distance(release) > radius,
                    'roof hit releases from outside the base',
                    {
                        impact,
                        release,
                    },
                );
                const initial = sim.events.filter(
                    (event) =>
                        event.type === 'launchLand' && event.projectileId === impact.projectileId,
                ).length;
                const copy = restored(sim);
                const finish = (world) => {
                    const released = [];
                    step(world, world.tps * 2, () => {
                        for (const event of world.events)
                            if (
                                event.type === 'launchLand' &&
                                event.projectileId === impact.projectileId
                            )
                                released.push(world.tick);
                    });
                    return released;
                };
                const released = finish(sim);
                check(
                    JSON.stringify(released) === JSON.stringify(finish(copy)) &&
                        sim.checksum() === copy.checksum(),
                    'roof-hit deployment is deterministic across restore',
                );
                check(
                    base.alive !== false &&
                        base.hp > 0 &&
                        initial + released.length === 4 &&
                        !sim.launchDeployments.some(
                            (pending) => pending.projectileId === impact.projectileId,
                        ),
                    'all four soldiers deploy while the base remains standing',
                    { baseHp: base.hp, initial, released, pending: sim.launchDeployments },
                );
                sim.applyDamage(0, 'rice', base, true, base.hp, null, {
                    sourceDamageResolved: true,
                });
                check(
                    base.alive === false && finish(sim).length === 0,
                    'base destruction cannot release old rice',
                );
                rows.push({
                    scenario: 'rice landing inside the base deploys outside while it stands',
                    firingSide: side,
                    impactId: impact.directHitId,
                    impactDistance: distance(impact),
                    deploymentDistance: distance(release),
                    released: initial + released.length,
                    releasedAfterDestruction: 0,
                });
            }
            // A sealed landing area must retain the entire squad instead of silently losing it after a timeout.
            {
                const { sim, x, y } = arena(),
                    sealed = sim.exportState();
                sealed.mapDescriptor = structuredClone(sealed.mapDescriptor);
                sealed.mapDescriptor.terrain.blockers = [
                    {
                        id: 'sealed-landing',
                        kind: 'wall',
                        points: [
                            { x: x - 1000, y: y - 1000 },
                            { x: x + 1000, y: y - 1000 },
                            { x: x + 1000, y: y + 1000 },
                            { x: x - 1000, y: y + 1000 },
                        ],
                    },
                ];
                sim.importState(sealed);
                shell(sim, x, y);
                step(sim, sim.time.ceilTicks(2000));
                const pending = () =>
                    sim.launchDeployments.reduce(
                        (total, group) => total + group.count - group.index,
                        0,
                    );
                check(
                    sim.units.length === 0 && pending() === 12,
                    'two seconds of blocked terrain preserves all twelve pending soldiers',
                    { units: sim.units.length, pending: pending() },
                );
                const before = sim.checksum(),
                    view = sim.snapshot();
                check(
                    view.launchDeployments?.length > 0,
                    'snapshot exposes the pending landing bundle',
                );
                view.launchDeployments[0].index = view.launchDeployments[0].count;
                view.launchDeployments[0].x += 500;
                check(
                    sim.checksum() === before && pending() === 12,
                    'mutating a snapshot cannot change authority deployment queue',
                );
                const copy = restored(sim);
                for (const world of [sim, copy]) {
                    const open = world.exportState();
                    open.mapDescriptor = structuredClone(open.mapDescriptor);
                    open.mapDescriptor.terrain.blockers = [];
                    world.importState(open);
                }
                check(
                    JSON.stringify(trace(sim, 100)) === JSON.stringify(trace(copy, 100)),
                    'blocked queue restores and retries deterministically after opening terrain',
                );
                check(
                    sim.units.filter((u) => u.side === 0).length === 12 && pending() === 0,
                    'opening space releases every preserved soldier exactly once',
                );
                rows.push({
                    scenario:
                        'blocked deployment retains squad, snapshot is isolated, opening terrain releases all',
                    finalCount: sim.units.length,
                    checksum: sim.checksum(),
                });
            }
            // Repeated black-bean volleys used to create dozens of simultaneous riders when a target vanished.
            {
                const type = 'black-bean',
                    rules = GameRuleRuntime.resolveMatchRules({ presetId: 'standard' }),
                    sim = new StrategySim(1, rules, [[type], ['rice']]);
                const cannon = sim.buildings.find((building) => building.id === 'base0'),
                    enemyBase = sim.buildings.find((building) => building.id === 'base1'),
                    distance = Math.hypot(enemyBase.x - cannon.x, enemyBase.y - cannon.y),
                    dx = (enemyBase.x - cannon.x) / distance,
                    dy = (enemyBase.y - cannon.y) / distance;
                const action = {
                    type: 'LAUNCH',
                    cannonId: cannon.id,
                    unitType: type,
                    x: Math.round(cannon.x + dx * 290),
                    y: Math.round(cannon.y + dy * 290),
                    holdMs: Math.round(LaunchRules.holdFor(290, type, 0)),
                };
                sim.wallet[0] = sim.premiumWallet[0] = 1000000;
                for (let i = 0; i < 8; i++) {
                    const enemy = sim.spawnUnit(
                        1,
                        'walnut',
                        cannon.x + dx * 335 - i * dy * 8,
                        cannon.y + dy * 335 + i * dx * 8,
                    );
                    enemy.combat.cooldownUntil = enemy.combat.moveRecoveryUntil =
                        Number.MAX_SAFE_INTEGER;
                }
                let commands = 0,
                    fired = 0,
                    landed = 0;
                for (let tick = 0; tick < 520; tick++) {
                    if (tick < 300 && tick % 5 === 0 && sim.applyCommand('host', action))
                        commands++;
                    sim.stepSimulation();
                    const riders = sim.units.filter(
                        (unit) =>
                            unit.alive &&
                            unit.cannonRide?.cannonId === cannon.id &&
                            ['board', 'wait'].includes(unit.cannonRide.phase),
                    );
                    const shots = sim.events.filter(
                        (event) =>
                            event.type === 'launchFire' &&
                            event.cannonId === cannon.id &&
                            event.rider,
                    );
                    const returns = sim.events.filter(
                        (event) =>
                            event.type === 'launchLand' &&
                            event.unit === type &&
                            event.side === 0 &&
                            event.totalCount === 1,
                    );
                    check(riders.length <= 1, 'only one black bean occupies the muzzle', {
                        tick,
                        riders: riders.length,
                    });
                    check(shots.length <= 1, 'only one black bean refires per cannon per tick', {
                        tick,
                        shots: shots.length,
                    });
                    check(
                        returns.length <= 1,
                        'riders using the same cannon do not land as a burst',
                        { tick, returns: returns.length },
                    );
                    fired += shots.length;
                    landed += returns.length;
                }
                check(
                    commands === 7 && fired >= 10 && landed >= 10,
                    'black beans continue cycling through the queue',
                    { commands, fired, landed },
                );
                const copy = restored(sim);
                check(
                    JSON.stringify(trace(sim, 30)) === JSON.stringify(trace(copy, 30)),
                    'the rider queue survives snapshot restore',
                );
                rows.push({
                    scenario: 'black bean repeated volleys release one rider at a time',
                    commands,
                    fired,
                    landed,
                });
            }

            // Identical mission inputs repeat exactly, including in-flight checkpoint restoration.
            const repeat = () => {
                const { sim, x, y } = arena();
                defender(sim, x + 30, y);
                shell(sim, x, y, { startX: x - 600 });
                step(sim, 4);
                const copy = restored(sim);
                const a = trace(sim, 140),
                    b = trace(copy, 140);
                check(JSON.stringify(a) === JSON.stringify(b), 'mid-flight restoration');
                return a;
            };
            check(
                JSON.stringify(repeat()) === JSON.stringify(repeat()),
                'fixed seed and inputs repeat exactly',
            );
            rows.push({ scenario: 'in-flight restore and repeated fixed input', pass: true });
            return { seed: 12345, rows };
        });
        assert.deepEqual(pageErrors, [], 'scenario browser page errors');
        const output = path.join(root, '.qa', 'launch-impact');
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(result, null, 2));
        console.log(JSON.stringify({ pass: true, ...result }, null, 2));
    } finally {
        await browser.close();
        await server.close();
    }
})().catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
});
