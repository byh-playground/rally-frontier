const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { serveSource, routePinnedSDK } = require('./netcode-qa-module.cjs');

const mode = process.env.QA_NETCODE_MODE || 'lockstep';
const tps = Number(process.env.QA_TPS || 10);
const group = Number(process.env.QA_GROUP || 0);
const decks = group === 0
    ? [
        ['popcorn','acorn','millet','redbean','corn','chestnut','dandelion','plum'],
        ['popcorn','acorn','sunflower-seed','sticky-rice','black-bean','chili','cotton','sesame'],
    ]
    : [
        ['buckwheat','pine-nut','ginkgo','walnut','potato','peanut','coconut','rice'],
        ['pea','acorn','popcorn','millet','corn','dandelion','plum','sesame'],
    ];

(async () => {
    const server = await serveSource(path.resolve('index.html'), {
        observer: 'globalThis.__cannonPeerQAReady = true; globalThis.__cannonPeerQAApp = AppLifecycle;',
    });
    const browser = await chromium.launch({
        channel: 'chrome',
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') console.log('BROWSER', m.text()); });
    try {
        await routePinnedSDK(page);
        await page.goto(server.url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__cannonPeerQAReady && window.RallyNetcode,
            null, { timeout: 60000 });
        const result = await page.evaluate(async ({ mode, tps, group, decks }) => {
            const { GameSession } = await import('/src/session/game-session.js');
            const { RoomTransport } = await import('/src/net/rtc-transport.js');
            const { StrategySim } = await import('/src/sim/strategy-sim.js');
            const { LaunchRules } = await import('/src/sim/launch-rules.js');
            const { ReplayPlayer } = await import('/src/session/replay.js');
            const { RallyStateCodec } = await import('/src/core/rally-state-codec.js');
            const { setNetcodeMode } = await import('/src/core/config.js');
            const check = (v, message, detail = null) => {
                if (!v) throw Error(message + ' ' + JSON.stringify(detail));
            };
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
            const until = async (fn, label, ms = 25000) => {
                const start = performance.now();
                for (;;) {
                    const v = fn();
                    if (v) return v;
                    if (performance.now() - start > ms) throw Error('timeout: ' + label);
                    await sleep(20);
                }
            };
            setNetcodeMode(mode);
            // Resource-only fixture, identical on both peers, captured by the ordinary tick-zero
            // ReplayRecorder checkpoint. Map, rules, transport, commands, solver and snapshots
            // are unmodified. No AI submits commands in this test.
            const create = StrategySim.createForMatch;
            StrategySim.createForMatch = function(args) {
                const sim = create.call(this, args);
                for (const side of [0, 1]) {
                    sim.creditResources(side, LaunchRules.premiumWalletCap, 'premium');
                }
                for (const producer of sim.baseProducers)
                    producer.production.basic.incomePerSecond = 500;
                return sim;
            };
            const roles = ['host','guest'];
            const token = 'QA-ARTILLERY-183-' + mode + '-' + tps + '-' + group;
            const sessions = {};
            const transports = {};
            const packetBytes = {};
            const logs = [];
            const fatal = [];
            const observed = {};
            const checkpoints = {};
            const events = {};
            const seen = {};
            const publicationErrors = [];
            const phases = [];
            for (const [i, role] of roles.entries()) {
                const tr = new RoomTransport(role, token, { signalMode: 'local' });
                transports[role] = tr;
                packetBytes[role] = { sent: 0, received: 0 };
                // Observe actual bytes, never substitute or modify packets.
                const send = tr.sendNetcode.bind(tr);
                tr.sendNetcode = bytes => { const ok = send(bytes); if (ok) packetBytes[role].sent += bytes.byteLength; return ok; };
                tr.subscribeNetcode(bytes => { packetBytes[role].received += bytes.byteLength; });
                const s = new GameSession(role, tr, token,
                    role === 'host' ? {presetId:'standard',simulationTps:tps} : null,
                    decks[i]);
                sessions[role] = s;
                s.onSimulationStarted = globalThis.__cannonPeerQAApp.registerBackgroundSession;
                s.onSimulationStopped = globalThis.__cannonPeerQAApp.unregisterBackgroundSession;
                observed[role] = [];
                checkpoints[role] = [];
                events[role] = [];
                seen[role] = new Set();
                // Observe each exact confirmed publication before the production journal prunes it.
                // This does not poll or change core frames, and doesn't change the game's publication.
                const publish = s.publishConfirmedFrames.bind(s);
                s.publishConfirmedFrames = () => {
                    const before = s.publishedGameTick;
                    const captured = new Map(s.frameOutputs);
                    const value = publish();
                    for (let tick = before + 1; tick <= s.publishedGameTick; tick++) {
                        const frame = captured.get(tick);
                        if (!frame || seen[role].has(tick)) {
                            publicationErrors.push({role,tick,missing:!frame,duplicate:seen[role].has(tick)});
                            continue;
                        }
                        seen[role].add(tick);
                        for (const e of frame.events || []) {
                            if (['launchFire','launchSplit','launchRebound','launchImpact','launchLand','launchRejected','antiAirHit'].includes(e.type)) {
                                events[role].push({tick,type:e.type,side:e.side,unit:e.unit ?? null,
                                    id:e.projectileId ?? null,children:e.children ?? null,
                                    x:e.x ?? null,y:e.y ?? null,count:e.count ?? null,reason:e.reason ?? null});
                            }
                        }
                    }
                    return value;
                };
                s.onLog = message => logs.push({role,message});
                s.onSimulationFatal = info => fatal.push({role,info});
                tr.onOpen = () => s.onTransportOpen();
                tr.onClose = () => s.onTransportClosed();
                tr.onError = e => logs.push({role,error:String(e.message || e.type || e)});
                const onEvent = s.onNetcodeEvent.bind(s);
                s.onNetcodeEvent = e => {
                    if (['recovered','rollback','desync','recovery-rejected','recovery-timeout','peer-interrupted','peer-resumed','peer-timeout','fatal'].includes(e.type))
                        observed[role].push({type:e.type, tick:s.sim?.tick, from:e.from ?? null});
                    return onEvent(e);
                };
            }
            const collect = () => {
                for (const role of roles) {
                    const s = sessions[role];
                    if (!s.sim) continue;
                    // Encode and validate actual authoritative in-flight state using the production
                    // adapter. This exercises the same binary snapshot contract used by recovery.
                    const kinds = new Set(s.sim.projectiles.filter(p=>p.alive).map(p=>p.pattern?.kind ||
                        (p.flightArc ? 'continued' : 'ordinary')));
                    for (const kind of ['airSplit','bounce','continued']) {
                        if (!kinds.has(kind) || checkpoints[role].some(x=>x.kind===kind)) continue;
                        const bytes = RallyStateCodec.encode(s.simulationAdapter.saveValue());
                        const state = s.simulationAdapter.readSnapshot(bytes, {tick:s.sim.tick});
                        check(state.tick===s.sim.tick, 'snapshot tick mismatch');
                        checkpoints[role].push({kind,tick:s.sim.tick,bytes:bytes.byteLength,
                            projectiles:state.projectiles.length});
                    }
                }
                if (fatal.length || roles.some(r=>sessions[r].simulationFatal))
                    throw Error('simulation fatal ' + JSON.stringify(fatal));
            };
            const telemetry = () => Object.fromEntries(roles.map(r=>[r,{
                tick:sessions[r].sim?.tick ?? 0,
                confirmed:sessions[r].confirmedGameTick,
                phase:sessions[r].recoveryPhase,
                connected:!!sessions[r].transportConnected,
                rtc:transports[r].room?.peerConnection?.connectionState,
                ready:sessions[r].netcodeSession?.ready,
                hold:sessions[r].syncHold,
                generation:transports[r].room?.generation,
                metrics:sessions[r].netcodeSession?.metrics,
            }]));
            globalThis.__cannonPeerQADiagnostics = () => ({telemetry:telemetry(), logs:logs.slice(-15), fatal, checkpoints, phases, publicationErrors, seen:roles.map(r=>seen[r].size), events:events.host.slice(-10)});
            const hashPair = () => {
                const confirmed = Math.min(...roles.map(r=>Math.min(sessions[r].netcodeSession.tick,sessions[r].confirmedGameTick)));
                const tick = Math.floor(confirmed/20)*20;
                if(tick<20)return null;
                const hashes=roles.map(r=>sessions[r].netcodeSession.getStateHash(tick));
                if(!hashes.every(Number.isInteger))return null;
                check(hashes[0]===hashes[1],'peer confirmed hash mismatch',{tick,hashes});
                return {tick,hash:hashes[0]};
            };
            try {
                await transports.host.open();
                await transports.guest.open();
                await until(()=>roles.every(r=>sessions[r].sim && sessions[r].netcodeSession?.ready &&
                    sessions[r].inputAvailable() && sessions[r].confirmedGameTick>=2), 'two real RTC peers', 60000);
                check(roles.every(r=>transports[r].room?.peerConnection?.connectionState==='connected'),
                    'real RTCPeerConnection required',telemetry());
                check(roles.every(r=>sessions[r].sim.tps===tps && sessions[r].netcodeMode===mode),'mode/TPS mismatch');
                StrategySim.createForMatch = create;
                // Choose an aim pointing into the spawn clearance, not outside the map.
                const submitted = [];
                const sendLaunch = (role, type) => {
                    const s=sessions[role], side=role==='host'?0:1, sim=s.sim;
                    const cannon=sim.launchCannons(side).find(b=>LaunchRules.readyToLaunch(sim,b));
                    if(!cannon || !s.inputAvailable() || sim.wallet[side]<LaunchRules.grain(type).cost ||
                        sim.premiumWallet[side]<(LaunchRules.grain(type).premiumCost||0))return false;
                    const center=sim.world.center;
                    const action={type:'LAUNCH',cannonId:cannon.id,unitType:type,
                        x:Math.round(center.x),y:Math.round(center.y),holdMs:LaunchRules.chargeMs};
                    if(!s.command(action))return false;
                    submitted.push({role,type,sequence:s.lastCommandTicket.sequence});
                    return true;
                };
                for(let round=0;round<8;round++){
                    for(const [i,role] of roles.entries()){
                        await until(()=>{collect();return sendLaunch(role,decks[i][round]);},role+' '+decks[i][round]);
                    }
                    const target=Math.max(...roles.map(r=>sessions[r].sim.tick))+Math.ceil(tps*2.5);
                    await until(()=>{collect();return roles.every(r=>sessions[r].confirmedGameTick>=target);},
                        'confirmed artillery round '+round,40000);
                    const h=hashPair();
                    if(h)phases.push({round,...h});
                    if(round===0){
                        // Request actual SDK recovery during the running match, without modifying state.
                        const before=observed.guest.filter(e=>e.type==='recovered').length;
                        check(sessions.guest.startSimpleRecovery('qa-connected-resync'),'resync request accepted');
                        await until(()=>{collect();return observed.guest.filter(e=>e.type==='recovered').length>before;},
                            'guest recovered from production binary snapshot',30000);
                    }
                }
                const settle=Math.max(...roles.map(r=>sessions[r].sim.tick))+tps*4;
                await until(()=>{collect();return roles.every(r=>sessions[r].confirmedGameTick>=settle);},'settle',40000);
                collect();
                const beforeEnd=await until(()=>hashPair(),'final confirmed checksum');
                // Validate same accepted command journal, and same authoritative presentation events
                // up to the common confirmed tick, not speculative events.
                const common=Math.min(...roles.map(r=>sessions[r].publishedGameTick));
                const ev=role=>events[role].filter(e=>e.tick<=common);
                check(!publicationErrors.length,'publication observer errors',publicationErrors);
                check(roles.every(r=>Array.from({length:common},(_,i)=>i+1).every(t=>seen[r].has(t))),
                    'observer must capture every confirmed tick', {common,seen:roles.map(r=>seen[r].size)});
                const hEvents=ev('host'),gEvents=ev('guest');
                const first=hEvents.findIndex((e,i)=>JSON.stringify(e)!==JSON.stringify(gEvents[i]));
                check(JSON.stringify(hEvents)===JSON.stringify(gEvents),'confirmed events differ',
                    {host:hEvents.length,guest:gEvents.length,common,first,hostEvent:hEvents[first],guestEvent:gEvents[first]});
                for(const cmd of submitted){
                    check(roles.every(r=>sessions[r].replayRecorder.commands.some(c=>
                        c.actor===cmd.role && c.action?.type==='LAUNCH' && c.action.unitType===cmd.type)),
                        'command missing on peer',cmd);
                }
                check(!events.host.some(e=>e.type==='launchRejected'),'launch rejected',events.host.filter(e=>e.type==='launchRejected'));
                const counts={};
                for(const e of ev('host')) counts[e.type]=(counts[e.type]||0)+1;
                check(counts.launchSplit>0 && counts.launchRebound>0,'actual split/rebound not observed',counts);
                check(roles.every(r=>sessions[r].netcodeSession.metrics.hashMismatches===0),'hash mismatch metric',telemetry());
                const preSurrender=telemetry();
                check(sessions.host.command({type:'MATCH_SURRENDER'}),'surrender accepted');
                await until(()=>roles.every(r=>sessions[r].simEnded && sessions[r].replayRecorder.result),
                    'both terminal results',30000);
                const results=roles.map(r=>sessions[r].replayRecorder.result);
                check(JSON.stringify(results[0])===JSON.stringify(results[1]),'terminal results disagree',results);
                const replay=[];
                for(const role of roles){
                    const p=new ReplayPlayer(sessions[role].replayRecorder.payload());
                    try{
                        p.seek(results[0].endTick,{render:false});
                        check(p.sim.checksum()===results[0].checksum,'replay checksum mismatch',role);
                        // Force reconstruction from an earlier checkpoint to exercise the actual
                        // recorded cannon commands rather than loading the terminal checkpoint.
                        const data=sessions[role].replayRecorder.payload();
                        data.checkpoints=data.checkpoints.filter(c=>c.tick===0);
                        const rebuilt=new ReplayPlayer(data);
                        try{
                            rebuilt.seek(results[0].endTick,{render:false});
                            check(rebuilt.sim.checksum()===results[0].checksum,'replayed commands diverge',role);
                            replay.push({role,checksum:p.sim.checksum(),fromZero:rebuilt.sim.checksum()});
                        }finally{rebuilt.stop();}
                    }finally{p.stop();}
                }
                return {pass:true,mode,tps,group,submitted,counts,common,phases,beforeEnd,checkpoints,
                    observed,packetBytes,preSurrender,results,replay,publishedTicks:roles.map(r=>seen[r].size),logs:logs.slice(-10)};
            } finally {
                StrategySim.createForMatch=create;
                roles.forEach(r=>sessions[r].dispose('qa-finished'));
            }
        }, {mode,tps,group,decks});
        assert.deepEqual(errors, []);
        fs.mkdirSync('.qa/artillery-peer',{recursive:true});
        fs.writeFileSync('.qa/artillery-peer/result.json',JSON.stringify(result,null,2));
        console.log('QA_RESULT ' + JSON.stringify(result));
    } catch(e) {
        console.log('QA_FAILURE ' + JSON.stringify({message:e.message,
            errors,diagnostics:await page.evaluate(()=>window.__cannonPeerQADiagnostics?.()).catch(()=>null)}));
        throw e;
    } finally { await browser.close(); await server.close(); }
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
