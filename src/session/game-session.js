import { CampaignCatalog } from '../definitions/campaign.js';
import { CampaignPace } from '../definitions/campaign-pace.js';
// Command lockstep session around the simulation.
import { GameRuleRuntime, RangeUtil, SIM_TPS } from '../core/game-rules.js';
import { StrategySim } from '../sim/strategy-sim.js';
import { CampaignMission } from '../sim/campaign-mission.js';
import { Building, Projectile, Unit } from '../sim/entities.js';
import { HeroDeployment } from '../sim/hero-deployment.js';
import { CardAmmo } from '../sim/card-ammo.js';
import { HeroRollAttack } from '../sim/capabilities/hero-roll-attack.js';
import { ImpactPoise } from '../sim/capabilities/impact-poise.js';
import { FruitHeroAttack } from '../sim/capabilities/fruit-hero-attack.js';
import { HeroAllyAura } from '../sim/capabilities/hero-ally-aura.js';
import { HeroPassive } from '../sim/capabilities/hero-passive.js';
import { HeroBowling } from '../sim/capabilities/hero-bowling.js';
import { HeroUltimate } from '../sim/capabilities/hero-ultimate.js';
import { CannonRider } from '../sim/capabilities/cannon-rider.js';
import { RollingBody } from '../sim/capabilities/rolling-body.js';
import { GinkgoCloud } from '../sim/capabilities/ginkgo-cloud.js';
import { PlumAcid } from '../sim/capabilities/plum-acid.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { LaunchShellPattern } from '../sim/capabilities/launch-shell-pattern.js';
import { StateValue } from '../sim/components.js';
import { ReplayRecorder } from './replay-recording.js';
import {
    matchesDeckSelection,
    normalizeDeckSelection,
    resolveDeckSelection,
} from './friend-decks.js';
import { recordRecovery } from '../diagnostics/recovery-flight-recorder.js';
import { StableSerializationUtil } from '../net/lobby-codec.js';
import { HashUtil } from '../sim/map-generation.js';
import { MatchSeed } from './match-seed.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { balanceTelemetrySnapshot, recordTiming } from '../diagnostics/simulation-stats.js';
import {
    DISCONNECT_GRACE_MS,
    MAX_CATCHUP_STEPS_PER_PULSE,
    NETWORK_HEALTH_POLL_MS,
    SIM_SUSPENSION_THRESHOLD_MS,
    SNAPSHOT_EMIT_INTERVAL_MS,
} from '../core/session-timing.js';
import { sessionNetcode, SessionNetcodePreference } from '../core/config.js';
import { PRODUCT_VERSION } from '../core/product-version.js';
import { msg, t } from '../i18n/locale.js';
import { RallyStateCodec } from '../core/rally-state-codec.js';
import {
    FramePresentationEvent,
    FramePresentationJournal,
} from '../core/presentation-frame-event.js';
import { UnitResultStats } from '../sim/unit-result-stats.js';
import { RallyGamekit, RallyNetcode } from '../core/gamekit.js';

/* =========================
   4. Session / command lockstep
   ========================= */
// The SDK owns command resolution and rollback timelines. These codecs expose
// only opaque game data; they never inspect SDK queues, checkpoints or internals.
class RallyCommandCodec {
    static maxBytes = 16 * 1024;
    static fields = Object.freeze({
        MATCH_SURRENDER: [],
        UPGRADE_LAUNCH_RANGE: [],
        TOGGLE_HERO: ['sortieId'],
        LAUNCH: ['cannonId', 'x', 'y', 'holdMs', 'unitType'],
    });
    static validate(action) {
        RallyStateCodec.assertData(action, { maxNodes: 2048, maxArray: 512, maxString: 4096 });
        if (
            !action ||
            Array.isArray(action) ||
            typeof action !== 'object' ||
            typeof action.type !== 'string' ||
            !action.type ||
            action.type.length > 80
        )
            throw new Error('올바른 게임 action이 필요합니다.');
        const fields = this.fields[action.type];
        if (!fields) throw new Error('지원하지 않는 게임 명령입니다.');
        if (Object.keys(action).some((key) => key !== 'type' && !fields.includes(key)))
            throw new Error('게임 명령에 권위 계약 밖의 필드가 있습니다.');
        if (
            action.type === 'LAUNCH' &&
            (['cannonId', 'unitType'].some(
                (key) => typeof action[key] !== 'string' || !action[key],
            ) ||
                ['x', 'y', 'holdMs'].some((key) => !Number.isFinite(action[key])))
        )
            throw new Error('발사 명령의 필드가 잘못되었습니다.');
        if (action.type === 'TOGGLE_HERO' && !HeroDeployment.validSortieId(action.sortieId))
            throw new Error('영웅 명령의 출격 식별자가 잘못되었습니다.');
        return action;
    }
    static encode(action) {
        const bytes = RallyStateCodec.encode(this.validate(action));
        if (bytes.byteLength > this.maxBytes) throw new Error('게임 명령이 너무 큽니다.');
        return bytes;
    }
    static decode(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.byteLength > this.maxBytes)
            throw new Error('올바른 게임 command bytes가 필요합니다.');
        return this.validate(RallyStateCodec.decode(bytes));
    }
    static encodeLocal(actor, action) {
        if (actor !== 'host' && actor !== 'guest')
            throw new Error('올바른 로컬 진영이 필요합니다.');
        return RallyStateCodec.encode({ actor, action: this.validate(action) });
    }
    static decodeLocal(bytes) {
        const { actor, action } = RallyStateCodec.decode(bytes);
        if (actor !== 'host' && actor !== 'guest')
            throw new Error('올바른 로컬 진영이 필요합니다.');
        return { actor, action: this.validate(action) };
    }
}
class RallySimulationAdapter {
    static commandsPerFrame = 4096;
    static maxFrameTick = Math.floor(Number.MAX_SAFE_INTEGER / this.commandsPerFrame) - 1;
    constructor(session) {
        if (!(session?.sim instanceof StrategySim))
            throw new Error('StrategySim 경기 session이 필요합니다.');
        this.session = session;
        const sim = session.sim;
        this.identity = { seed: sim.seed, rules: sim.rules, mapDescriptor: sim.mapDescriptor };
        StateValue.freeze(this.identity.rules);
        this.deckSignature = JSON.stringify(LaunchRules.normalizeDeckPair(sim.decks));
        this.upgradeSignature = JSON.stringify(sim.campaignUpgrades);
        const encoded = StableSerializationUtil.stableStringify({
            ...this.identity,
            decks: sim.decks,
            campaignUpgrades: sim.campaignUpgrades,
        });
        this.matchId = `${PRODUCT_VERSION}:${encoded.length}:${HashUtil.hash(encoded)}:${HashUtil.hash('ssalkongpang-state|' + encoded)}`;
        this.mapFingerprint = sim.mapFingerprint();
        const state = this.stateData();
        // Required root fields come from the authoritative owner, not another save list.
        const kind = (value) =>
            value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
        this.rootShape = Object.fromEntries(
            Object.entries(state).map(([key, value]) => [
                key,
                {
                    kind: kind(value),
                    items:
                        Array.isArray(value) &&
                        value.length === 2 &&
                        ![
                            'units',
                            'buildings',
                            'projectiles',
                            'capturePoints',
                            'scheduled',
                        ].includes(key)
                            ? value.map(kind)
                            : null,
                },
            ]),
        );
    }
    stateData() {
        const sim = this.session.sim;
        if (
            sim.seed !== this.identity.seed ||
            sim.rules !== this.identity.rules ||
            sim.mapDescriptor !== this.identity.mapDescriptor
        )
            throw new Error('경기 정의가 변경되면 새 simulation Adapter가 필요합니다.');
        return sim.exportState({ includeIdentity: false });
    }
    // The value that save bytes encode (saveInto for the netcode core, terminal frames as bytes).
    saveValue() {
        return {
            gameVersion: PRODUCT_VERSION,
            matchId: this.matchId,
            mapFingerprint: this.mapFingerprint,
            state: this.stateData(),
        };
    }
    saveInto(out) {
        const started = performance.now();
        try {
            RallyStateCodec.encodeInto(this.saveValue(), out);
        } finally {
            if (this.session.performanceStats)
                recordTiming(
                    this.session.performanceStats.timings,
                    'save',
                    performance.now() - started,
                );
        }
    }
    readSnapshot(bytes, { tick } = {}) {
        const budget = {},
            envelope = RallyStateCodec.decode(bytes, { budget }),
            state = envelope?.state;
        if (
            envelope.gameVersion !== PRODUCT_VERSION ||
            envelope.matchId !== this.matchId ||
            envelope.mapFingerprint !== this.mapFingerprint ||
            !state ||
            Array.isArray(state) ||
            typeof state !== 'object'
        )
            throw new Error('게임 snapshot의 경기 정의가 다릅니다.');
        if (budget.nodes > budget.maxNodes) throw new Error('Snapshot exceeds the state budget');
        if (
            !Number.isSafeInteger(state.tick) ||
            state.tick < 0 ||
            state.tick > RallySimulationAdapter.maxFrameTick ||
            (tick !== undefined && state.tick !== tick) ||
            !Number.isSafeInteger(state.seq) ||
            state.seq < 0 ||
            state.seed !== this.identity.seed
        )
            throw new Error('게임 snapshot의 tick/seed가 잘못되었습니다.');
        if (JSON.stringify(LaunchRules.normalizeDeckPair(state.decks)) !== this.deckSignature)
            throw new Error('게임 snapshot의 덱이 경기 시작과 다릅니다.');
        if (JSON.stringify(state.campaignUpgrades) !== this.upgradeSignature)
            throw new Error('게임 snapshot의 병종 강화가 경기 시작과 다릅니다.');
        UnitResultStats.validate(state.unitResultStats);
        GinkgoCloud.validate(state);
        PlumAcid.validate(state);
        for (const [key, shape] of Object.entries(this.rootShape)) {
            if (!Object.prototype.hasOwnProperty.call(state, key))
                throw new Error(`게임 snapshot의 ${key} 필드가 없습니다.`);
            const value = state[key],
                kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
            if (
                (shape.kind !== 'null' && kind !== shape.kind) ||
                (shape.items &&
                    (value.length !== 2 ||
                        shape.items.some(
                            (type, i) =>
                                type !== 'null' &&
                                (type === 'array'
                                    ? !Array.isArray(value[i])
                                    : type === 'object'
                                      ? !value[i] ||
                                        Array.isArray(value[i]) ||
                                        typeof value[i] !== 'object'
                                      : typeof value[i] !== type),
                        )))
            )
                throw new Error(`게임 snapshot의 ${key} 형식이 잘못되었습니다.`);
        }
        for (const key of Object.keys(state))
            if (
                StrategySim.stateContract.derived.has(key) ||
                StrategySim.stateContract.presentation.has(key) ||
                (Object.prototype.hasOwnProperty.call(this.identity, key) && key !== 'seed')
            )
                throw new Error(`게임 snapshot에 runtime 필드 ${key}가 있습니다.`);
        const occupiedMuzzles = new Set();
        for (const key of ['units', 'buildings', 'projectiles']) {
            const ids = new Set();
            for (const entity of state[key]) {
                if (
                    !entity ||
                    Array.isArray(entity) ||
                    typeof entity !== 'object' ||
                    typeof entity.id !== 'string' ||
                    !entity.id ||
                    entity.id.length > 256 ||
                    ids.has(entity.id) ||
                    ![0, 1].includes(entity.side) ||
                    typeof entity.type !== 'string' ||
                    !Number.isFinite(entity.x) ||
                    !Number.isFinite(entity.y) ||
                    (typeof entity.alive !== 'boolean' &&
                        !(key === 'buildings' && entity.alive === undefined))
                )
                    throw new Error(`게임 snapshot의 ${key} 엔티티가 잘못되었습니다.`);
                ids.add(entity.id);
                if (key === 'units') {
                    if (
                        !Object.prototype.hasOwnProperty.call(UnitDefinition.all, entity.type) ||
                        !Number.isFinite(entity.fx) ||
                        !Number.isFinite(entity.fy) ||
                        !Number.isFinite(entity.hp) ||
                        !Number.isFinite(entity.maxHp)
                    )
                        throw new Error('게임 snapshot의 유닛 정의가 잘못되었습니다.');
                    const rhythm = UnitDefinition.get(entity.type).spinAttack?.rhythm;
                    const basicHits = entity.spinAttackBasicHits;
                    if (
                        rhythm &&
                        (!Number.isSafeInteger(basicHits) ||
                            basicHits < 0 ||
                            basicHits > rhythm.basicsPerSweep)
                    )
                        throw new Error('게임 snapshot의 회전 공격 횟수가 잘못되었습니다.');
                    RallyStateCodec.assertContract(entity, Unit.stateContract);
                    if (
                        ![null, 'unit', 'building', 'projectile'].includes(
                            entity.combat.attackWindupTargetKind,
                        ) ||
                        (entity.combat.attackWindupTargetKind === null) !==
                            (entity.combat.attackWindupTargetId === null)
                    )
                        throw new Error('게임 snapshot의 공격 준비 표적이 잘못되었습니다.');
                    ImpactPoise.validateState(
                        entity,
                        UnitDefinition.get(entity.type).poise,
                        state.tick,
                        this.session.sim.time,
                    );
                    HeroRollAttack.validateState(entity, state, this.session.sim.tps);
                    FruitHeroAttack.validateState(entity, state, this.session.sim.tps);
                    HeroPassive.validateState(entity, state);
                    HeroAllyAura.validateState(entity, state);
                    HeroUltimate.validateState(entity, state);
                    HeroBowling.validateState(entity, state);
                    CannonRider.validateState(entity, occupiedMuzzles);
                    RollingBody.validateState(entity, state);
                }
                if (key === 'projectiles') {
                    LaunchShellPattern.validate(entity, this.session.sim.world);
                    if (
                        [...Projectile.stateContract.presentation].some((field) =>
                            Object.prototype.hasOwnProperty.call(entity, field),
                        )
                    )
                        throw new Error('게임 projectile snapshot에 렌더 필드가 있습니다.');
                    if (entity.payload) {
                        const shellHp = LaunchRules.grain(entity.payload.type)?.shellHp;
                        if (
                            entity.payload.type !== entity.type ||
                            (entity.payload.sharedVolley !== undefined &&
                                entity.payload.sharedVolley !== true) ||
                            !Number.isSafeInteger(shellHp) ||
                            !Number.isSafeInteger(entity.hp) ||
                            entity.hp < (entity.alive ? 1 : 0) ||
                            entity.hp > shellHp ||
                            (entity.payload.passengerHp !== undefined &&
                                (entity.payload.count !== 1 ||
                                    !UnitDefinition.get(entity.payload.type)?.cannonRider ||
                                    !Number.isFinite(entity.payload.passengerHp) ||
                                    entity.payload.passengerHp <= 0 ||
                                    !CannonRider.FLIGHTS.includes(entity.payload.ride))) ||
                            (entity.payload.passengerHp === undefined &&
                                entity.payload.ride !== undefined)
                        )
                            throw new Error('게임 snapshot의 투입탄 체력이 잘못되었습니다.');
                    } else if (entity.hp !== undefined) {
                        throw new Error('게임 snapshot의 투사체에 불필요한 체력이 있습니다.');
                    }
                }
                if (key === 'buildings') {
                    if (
                        !Object.prototype.hasOwnProperty.call(
                            BuildingDefinition.all,
                            entity.type,
                        ) ||
                        !Number.isFinite(entity.hp) ||
                        !Number.isFinite(entity.maxHp)
                    )
                        throw new Error('게임 snapshot의 건물 정의가 잘못되었습니다.');
                    RallyStateCodec.assertContract(entity, Building.stateContract);
                    const mortar = BuildingDefinition.get(entity.type).mortar;
                    if (
                        !Number.isSafeInteger(entity.attacksSinceMortar) ||
                        entity.attacksSinceMortar < 0 ||
                        entity.attacksSinceMortar >= (mortar?.attackInterval ?? 1)
                    )
                        throw new Error('게임 snapshot의 박격포 공격 횟수가 잘못되었습니다.');
                }
                if (
                    key === 'projectiles' &&
                    entity.mortar !== undefined &&
                    (entity.mortar !== true ||
                        entity.payload ||
                        !BuildingDefinition.get(entity.type)?.mortar)
                )
                    throw new Error('게임 snapshot의 박격포 투사체가 잘못되었습니다.');
            }
        }
        for (const group of state.launchDeployments) {
            if (
                group?.airRelease !== undefined &&
                (group.airRelease !== true ||
                    !LaunchRules.grain(group.type)?.airReleaseHeight ||
                    group.emergencyDropHeightFP !== undefined)
            )
                throw new Error('게임 snapshot의 공중 방출 상태가 잘못되었습니다.');
            const dropHeight = group?.emergencyDropHeightFP;
            if (
                dropHeight !== undefined &&
                (!Number.isSafeInteger(dropHeight) ||
                    dropHeight < 0 ||
                    !Number.isSafeInteger(group.heightFP) ||
                    group.heightFP < 0 ||
                    group.heightFP > dropHeight)
            )
                throw new Error('게임 snapshot의 비상 착지 높이가 잘못되었습니다.');
        }
        StrategySim.validateCaptureCooldowns(state, this.session.sim.time);
        HeroDeployment.validate(state, this.session.sim.time);
        CardAmmo.validate(state);
        CampaignMission.validate(state, this.session.sim.rules.campaign?.mission);
        if (
            state.netcodeMatchResult !== undefined &&
            (!state.netcodeMatchResult ||
                !['host', 'guest'].includes(state.netcodeMatchResult.winner) ||
                state.netcodeMatchResult.reason !== 'surrender' ||
                !Number.isSafeInteger(state.netcodeMatchResult.tick) ||
                state.netcodeMatchResult.tick < 0 ||
                state.netcodeMatchResult.tick > state.tick)
        )
            throw new Error('게임 snapshot의 경기 결과가 잘못되었습니다.');
        const scheduledTicks = new Set();
        for (const entry of state.scheduled) {
            if (
                !Array.isArray(entry) ||
                entry.length !== 2 ||
                !Number.isSafeInteger(entry[0]) ||
                entry[0] <= state.tick ||
                scheduledTicks.has(entry[0]) ||
                !Array.isArray(entry[1]) ||
                entry[1].length > RallySimulationAdapter.commandsPerFrame
            )
                throw new Error('게임 snapshot의 예약 명령이 잘못되었습니다.');
            scheduledTicks.add(entry[0]);
            for (const command of entry[1]) {
                if (
                    !command ||
                    command.tick !== entry[0] ||
                    !Number.isSafeInteger(command.seq) ||
                    command.seq < 1 ||
                    !['host', 'guest'].includes(command.actor) ||
                    (command.netcodeSequence !== undefined &&
                        (!Number.isSafeInteger(command.netcodeSequence) ||
                            command.netcodeSequence < 1))
                )
                    throw new Error('게임 snapshot의 command가 잘못되었습니다.');
                RallyCommandCodec.validate(command.action);
            }
        }
        return { ...state, ...this.identity };
    }
    validateSnapshot(bytes, context) {
        try {
            this.readSnapshot(bytes, context);
            return true;
        } catch {
            return false;
        }
    }
    load(bytes, { maintenance = false } = {}) {
        const state = this.readSnapshot(bytes);
        this.session.sim.importState(state, { rollback: true, maintenance });
    }
    step({
        tick,
        tickRate,
        inputs = [],
        resimulating = false,
        recovering = false,
        synctesting = false,
        maintenance = false,
    }) {
        const sim = this.session.sim;
        if (
            !Number.isSafeInteger(tick) ||
            tick < 0 ||
            tick > RallySimulationAdapter.maxFrameTick ||
            sim.tick !== tick ||
            tickRate !== sim.tps ||
            !Array.isArray(inputs)
        )
            throw new Error('SDK frame과 게임 simulation tick이 다릅니다.');
        const commands = [];
        // Decode the entire resolved frame before mutating the simulation.
        for (const input of inputs) {
            if (
                !input ||
                !['host', 'guest'].includes(input.playerId) ||
                !Array.isArray(input.commands)
            )
                throw new Error('SDK 플레이어 입력이 잘못되었습니다.');
            for (const command of input.commands) {
                if (
                    commands.length >= RallySimulationAdapter.commandsPerFrame ||
                    !Number.isSafeInteger(command.sequence) ||
                    command.sequence < 1 ||
                    !Number.isSafeInteger(command.executeTick) ||
                    command.executeTick !== tick
                )
                    throw new Error('SDK resolved command가 잘못되었습니다.');
                const resolved = this.session.localMatch
                    ? RallyCommandCodec.decodeLocal(command.payload)
                    : { actor: input.playerId, action: RallyCommandCodec.decode(command.payload) };
                commands.push({
                    tick: tick + 1,
                    seq: tick * RallySimulationAdapter.commandsPerFrame + commands.length + 1,
                    netcodeSequence: command.sequence,
                    actor: resolved.actor,
                    action: resolved.action,
                });
            }
        }
        // Peer Core orders the role frames by player id. A solo Core carries
        // both logical roles in one frame and must use the same fixed ordering.
        if (this.session.localMatch) {
            commands.sort((a, b) => (a.actor === b.actor ? 0 : a.actor < b.actor ? -1 : 1));
            commands.forEach((command, index) => {
                command.seq = tick * RallySimulationAdapter.commandsPerFrame + index + 1;
            });
        }
        for (const command of commands) sim.queueCommand(command);
        const winner = sim.step({ maintenance });
        // 확정 저장 경계 재구성과 과거 해시 조회는 이미 실행한 입력을 읽기만 한다.
        // 표시 이벤트·AI용 스냅샷·종료 기록은 기존 프레임을 유지한다.
        if (!synctesting && !maintenance)
            this.session.onNetcodeFrameApplied?.({
                frameTick: tick,
                gameTick: sim.tick,
                commands: StateValue.copy(commands),
                events: StateValue.copy(sim.events),
                winner,
                resimulating,
                recovering,
            });
        return winner;
    }
}

class RallySynctestDiagnostics {
    static reports = new WeakMap();
    static maxFrames = 32;
    static report(session) {
        return this.reports.get(session) || null;
    }
    static clear(session) {
        const report = this.reports.get(session);
        report?.controller?.abort();
        if (session) this.reports.delete(session);
    }
    static async run(session) {
        const core = session?.netcodeSession;
        if (!core || core.resimulating || session.disposed)
            throw new Error('활성 경기가 안정된 뒤 검사해 주세요.');
        const replay = core.exportSyncTestFrames({ maxFrames: this.maxFrames }),
            frames = replay.frames;
        if (!frames.length) throw new Error('검사할 확정 입력이 없습니다.');
        const record = { status: 'running', metrics: null, controller: new AbortController() };
        this.reports.set(session, record);
        let sim, report;
        try {
            sim = StrategySim.createForMatch({
                seed: session.sim.seed,
                rules: session.sim.rules,
                decks: session.sim.decks,
                campaignUpgrades: session.sim.campaignUpgrades,
            });
            const adapter = new RallySimulationAdapter({ sim, localMatch: session.localMatch });
            adapter.load(replay.initialState);
            const result = await RallyNetcode.runSyncTestAsync({
                adapter,
                players: replay.players,
                inputSize: replay.inputSize,
                tickRate: replay.tickRate,
                initialTick: 0,
                checkDistance: Math.max(1, Math.min(6, core.profile.rollbackWindowTicks)),
                maxSnapshotBytes: RallyStateCodec.maxBytes,
                maxHistoryBytes: core.profile.maxHistoryBytes,
                frames,
                signal: record.controller.signal,
            });
            report = { status: 'passed', metrics: result.metrics };
        } catch (error) {
            report = {
                status: 'failed',
                metrics: error.syncTestMetrics || null,
                error: String(error.message || error),
            };
        } finally {
            try {
                sim?.dispose('synctest-complete');
            } catch (error) {
                report = {
                    status: 'failed',
                    metrics: report?.metrics || null,
                    error: '진단 시뮬레이션 정리 실패: ' + String(error.message || error),
                };
            }
        }
        if (this.reports.get(session) === record && !session.disposed)
            this.reports.set(session, report);
        return report;
    }
    static request(session, onUpdate) {
        if (!session || this.report(session)?.status === 'running') return;
        const queued = { status: 'running', metrics: null };
        this.reports.set(session, queued);
        onUpdate();
        setTimeout(async () => {
            if (this.reports.get(session) !== queued || session.disposed) return;
            try {
                await this.run(session);
            } catch (error) {
                if (!session.disposed && this.reports.get(session) === queued)
                    this.reports.set(session, {
                        status: 'failed',
                        metrics: error.syncTestMetrics || null,
                        error: String(error.message || error),
                    });
            }
            onUpdate();
        }, 0);
    }
}

class GameSession {
    // Is-a 경기 Coordinator. Has-a Core/Simulation Adapter/Transport.
    // tick, command executeTick, prediction, pacing, rollback, recovery는 Core의 책임이다.
    constructor(
        role,
        transport,
        roomCode,
        matchConfig = null,
        localDeck,
        { deckMode = 'own' } = {},
    ) {
        if (!['host', 'guest'].includes(role))
            throw new Error('경기 플레이어 역할이 잘못되었습니다.');
        this.role = role;
        this.localMatch = false;
        this.transport = transport;
        this.roomCode = roomCode;
        this.deckSelection = normalizeDeckSelection(
            deckMode,
            deckMode === 'own' && localDeck === undefined ? LaunchRules.starterDeck : localDeck,
        );
        this.guestDeckMode = null;
        this.matchDecks = null;
        this.netcodeMode = sessionNetcode.mode;
        this.matchConfig = GameRuleRuntime.normalizeMatchConfig(matchConfig);
        this.matchPresetId = this.matchConfig.presetId;
        this.matchRuleOverrides = this.matchConfig.overrides;
        this.roundRules = GameRuleRuntime.resolveMatchRules({
            presetId: this.matchPresetId,
            matchOverrides: GameRuleRuntime.mergeGameRules(this.matchRuleOverrides || {}, {
                simulation: { tps: this.matchConfig.simulationTps },
            }),
        });
        if (this.matchConfig.campaignStage) {
            const stage = CampaignCatalog.campaignStage(this.matchConfig.campaignStage);
            if (!stage) throw new Error('알 수 없는 캠페인 스테이지입니다.');
            this.roundRules.campaign = CampaignPace.stageRules(
                stage,
                this.matchConfig.campaignPace,
            );
        }
        this.runtimeSeq = 0;
        this.sim = null;
        this.simulationAdapter = null;
        this.netcodeSession = null;
        this.detachNetcodeTransport = null;
        this.netcodeNow = performance.now();
        this.neutralInput = new Uint8Array(1);
        this.replayRecorder = null;
        this.pendingNetcodeCommands = new Map();
        this.lastCommandTicket = null;
        this.frameOutputs = new Map();
        this.candidateFrameOutputs = new Map();
        this.publishedGameTick = 0;
        this.publishConfirmedSnapshots = false;
        this.latestConfirmedSnapshot = null;
        this.pendingTerminalFrame = null;
        this.remoteTerminalReceipt = null;
        this.lastTerminalReceiptAt = 0;
        this.terminalRecoveryKey = '';
        this.recoveredJournalFrom = null;
        this.transportConnected = false;
        this.everTransportOpened = false;
        this.syncHold = true;
        this.deferredActions = [];
        this.recoveryPhase = 'idle';
        this.simpleRecoveryNeedsManual = false;
        this.simpleRecoveryToken = '';
        this.simpleRecoverySeq = 0;
        this.recoveryAttempt = 0;
        this.fullConnectionResetCount = 0;
        this.postRecoveryResumeAt = 0;
        this.postRecoveryTimer = 0;
        this.pendingResumeProbeToken = '';
        this.lastResumeProbeAckAt = 0;
        this.localVisible = true;
        this.netcodeLoop = null;
        this.last = 0;
        this.raf = 0;
        this.lastDriverPulseAt = performance.now();
        this.lastSnapshotEmitAt = 0;
        this.lastRenderedSimulationTick = -1;
        this.presentationStartPending = true;
        this.performanceStats = {
            timings: {},
            lastPulseAt: null,
            icePending: false,
            iceRequestedAt: -1000,
            iceRttMs: null,
            iceFetchedAt: null,
            iceError: null,
        };
        this.presentationEventBuffer = [];
        this.presentationPending = [];
        this.presentationEventsBuffered = 0;
        this.presentationEventsPublished = 0;
        this.presentationView = null;
        this.presentationDisplayConfigured = false;
        this.presentationJournal = new FramePresentationJournal({
            getView: () => this.presentationView,
            onImmediate: (record) => {
                if (record.kind === 'audio' && !this.localVisible) return;
                this.presentationEventBuffer.push({
                    ...record.payload,
                    presentationTick: record.tick,
                    presentationAudio: record.kind === 'audio',
                });
                this.presentationEventsBuffered++;
            },
        });
        this.simEnded = false;
        this.matchResult = null;
        // Game metrics id of this match: the host makes it in GAME_START, the guest takes it from there.
        this.metricsMatchId = null;
        this.simulationFatal = false;
        this.simulationFatalInfo = null;
        this.disconnectGraceDeadlineAt = 0;
        this.disconnectGraceReason = '';
        this.disconnectGraceTimer = 0;
        this.onSimulationStarted = null;
        this.startupGate = null;
        this.onSimulationStopped = null;
        this.onSimulationFatal = null;
        this.onSnapshot = () => {};
        this.onRenderTargets = () => {};
        this.onLog = () => {};
        this.onResult = () => {};
        this.onNetworkHealth = () => {};
        this.onConfirmedPresentation = null;
        this.networkOpened = false;
        this.heartbeatTimer = 0;
        this.lastPingAt = 0;
        this.lastPongAt = 0;
        this.lastRtt = null;
        this.networkState = 'hidden';
        transport.onMessage = (m) => this.handle(m);
    }
    get confirmedGameTick() {
        return this.netcodeSession
            ? Math.min(this.sim?.tick || 0, this.netcodeSession.confirmedTick + 1)
            : 0;
    }
    getPendingCommandTickets() {
        return [...this.pendingNetcodeCommands.values()].map((ticket) => StateValue.copy(ticket));
    }
    cancelScheduledWork() {
        this.clearDisconnectGrace();
        this.clearPostRecoveryCountdown();
        this.stopHeartbeat(false);
        this.netcodeLoop?.stop();
        this.onSimulationStopped?.(this);
    }
    dispose(reason = 'session-replaced') {
        this.presentationJournal?.dispose();
        this.presentationPending.length = 0;
        if (this.disposed) return false;
        this.disposed = true;
        RallySynctestDiagnostics.clear(this);
        this.simEnded = true;
        this.syncHold = true;
        this.cancelScheduledWork();
        this.netcodeSession?.close();
        this.detachNetcodeTransport?.();
        this.detachNetcodeTransport = null;
        this.deferredActions.length = 0;
        this.pendingNetcodeCommands.clear();
        this.frameOutputs.clear();
        this.candidateFrameOutputs.clear();
        try {
            this.sim?.dispose(reason);
        } finally {
            this.transport.onMessage = () => {};
            this.transport.onOpen = () => {};
            this.transport.onClose = () => {};
            this.transport.onPeerReady = () => {};
            this.transport.onError = () => {};
            this.transport.close();
        }
        return true;
    }
    resolveDisconnectGrace() {
        if (this.simEnded || !this.disconnectGraceDeadlineAt) {
            this.clearDisconnectGrace();
            return false;
        }
        const remain = this.disconnectGraceDeadlineAt - Date.now();
        if (remain > 20) {
            this.disconnectGraceTimer = setTimeout(
                () => this.resolveDisconnectGrace(),
                remain + 20,
            );
            return false;
        }
        this.clearDisconnectGrace();
        // 연결 만료는 로컬 경기 중단이다. wall-clock으로 simulation 승자를 만들지 않는다.
        return this.endMatch(null, 'disconnect-timeout');
    }
    endMatch(winner, reason = 'base-destroyed') {
        if (this.simEnded) return false;
        this.simEnded = true;
        this.presentationJournal?.dispose();
        this.presentationDisplayConfigured = false;
        this.presentationPending.length = 0;
        this.matchResult = { winner: winner || null, reason, tick: this.sim?.tick || 0 };
        this.cancelScheduledWork();
        this.syncHold = true;
        this.netcodeLoop?.resetTiming();
        this.replayRecorder?.finalize(winner, this.sim, reason);
        this.netcodeSession?.close();
        this.sim?.dispose('match-ended');
        this.onResult(winner, reason);
        return true;
    }
    surrender() {
        if (this.simEnded) return false;
        if (!this.sim) {
            this.transport.send({ type: 'LOBBY_LEAVE' });
            return this.endMatch(this.role === 'host' ? 'guest' : 'host', 'surrender');
        }
        return this.command({ type: 'MATCH_SURRENDER' });
    }
    onTransportOpen() {
        if (this.disposed) return;
        const reconnect = this.everTransportOpened;
        this.transportConnected = true;
        this.everTransportOpened = true;
        this.syncHold = this.simEnded || !!this.sim;
        if (!reconnect || !this.sim) {
            this.simpleRecoveryNeedsManual = false;
            this.recoveryPhase = 'idle';
            this.clearDisconnectGrace();
        }
        this.netcodeLoop?.resetTiming();
        this.startHeartbeat();
        if (!reconnect) this.start();
        else if (!this.sim) {
            if (this.role === 'guest') this.start();
        } else this.onLog('P2P 재연결 · 공통 코어의 입력 이력으로 재개');
        this.flushDeferredActions();
    }
    onTransportClosed() {
        if (this.disposed || this.simulationFatal || !this.everTransportOpened || this.simEnded)
            return;
        if (this.netcodeSession) return; // Core transport status events own in-game liveness.
        this.markManualRecoveryNeeded('transport-close');
        this.startDisconnectGrace('transport-close');
        this.onLog('P2P 연결 끊김 · 입력 대기 · 60초 안에 재접속 필요');
    }
    markManualRecoveryNeeded(reason = 'connection-lost') {
        if (this.simEnded) return false;
        this.transportConnected = false;
        this.syncHold = true;
        this.netcodeLoop?.resetTiming();
        this.simpleRecoveryReason = reason;
        this.simpleRecoveryNeedsManual = true;
        this.recoveryPhase = 'needs-manual';
        this.stopHeartbeat(true);
        recordRecovery('netcode.connection-lost', this, this.transport, {
            reason,
        });
        return true;
    }
    prepareSimpleRecovery(token, reason = 'manual-reconnect') {
        if (!this.sim || this.simEnded) return false;
        this.simpleRecoveryToken = String(token || '');
        this.simpleRecoveryReason = reason;
        this.transportConnected = false;
        this.syncHold = true;
        this.netcodeLoop?.resetTiming();
        this.simpleRecoveryNeedsManual = false;
        this.recoveryPhase = 'reconnecting';
        this.stopHeartbeat(false);
        return true;
    }
    startSimpleRecovery(reason = 'manual-reconnect') {
        if (!this.sim || this.simEnded) return false;
        if (this.transportConnected && this.transport.isNetcodeOpen?.()) {
            if (this.role === 'guest')
                return this.netcodeSession.requestResync(Math.max(0, this.confirmedGameTick - 1));
            return this.transport.send({
                type: 'NETCODE_RESYNC_REQUEST',
                gameVersion: PRODUCT_VERSION,
            });
        }
        this.prepareSimpleRecovery(String(++this.simpleRecoverySeq), reason);
        const ok =
            this.role === 'host'
                ? this.transport.prepareRecoveryHost?.(reason)
                : this.transport.rebuildRecoveryGuest?.(reason);
        if (!ok) {
            this.simpleRecoveryNeedsManual = true;
            this.recoveryPhase = 'needs-manual';
        }
        return !!ok;
    }
    balanceTelemetry() {
        return balanceTelemetrySnapshot(this.sim);
    }
    replayPayload() {
        const recorder = this.replayRecorder;
        if (!recorder) return null;
        if (!recorder.result && this.simEnded)
            recorder.finalize(
                this.matchResult?.winner || null,
                this.sim,
                this.matchResult?.reason || 'base-destroyed',
            );
        if (!recorder.result && this.sim) recorder.captureCheckpoint(this.sim, true);
        return recorder.payload(this.simEnded ? null : this.sim);
    }
    presentFrame(frame) {
        if (this.presentationDisplayConfigured && !this.disposed)
            this.presentationJournal.present(frame);
    }
    flushPresentationEvents(snapshot) {
        if (!this.presentationView) return;
        for (const frame of this.presentationPending.splice(0))
            this.presentationJournal.emitFrame(
                this.presentationView,
                frame.tick,
                FramePresentationEvent.attachVisibility(frame.events, this.presentationView),
            );
        if (snapshot) {
            const immediate = this.presentationEventBuffer.splice(0);
            this.presentationEventsPublished += immediate.length;
            snapshot.events.push(...immediate);
        }
    }
    finishPresentationEvent(record) {
        return this.presentationJournal.finish(record);
    }
    setLocalVisibility(visible) {
        const resumed = !this.localVisible && !!visible;
        this.localVisible = !!visible;
        if (this.presentationDisplayConfigured)
            this.presentationJournal.setPresentationActive(this.localVisible);
        if (!this.localVisible && this.presentationDisplayConfigured) {
            this.flushPresentationEvents(null);
            this.presentationEventBuffer = this.presentationEventBuffer.filter(
                (event) => !event.presentationAudio,
            );
        }
        if (!visible) this.netcodeSession?.releaseInput();
        else if (resumed && this.sim?.tick > 0) this.renderTimelineChanged = true;
    }
    onBacklogDrop({
        elapsedMs = 0,
        droppedMs = 0,
        droppedTicks = 0,
        timestamp = performance.now(),
        reason = 'backlog-overflow',
    } = {}) {
        // This discards wall-clock debt, not confirmed simulation ticks. The Core's
        // authoritative tick sequence and recovery history remain untouched.
        this.lastDriverPulseAt = timestamp;
        this.netcodeNow = Math.max(this.netcodeNow, timestamp);
        // The authoritative tick is unchanged, but the delayed display clock must
        // rebase after discarded wall time instead of remaining ahead of every target.
        if (this.sim?.tick > 0) this.renderTimelineChanged = true;
        const activeSession =
            !!this.netcodeSession?.ready &&
            this.transportConnected &&
            this.sim?.tick > 0 &&
            this.confirmedGameTick > 0;
        recordRecovery('simulation.backlog-drop', this, this.transport, {
            elapsedMs,
            droppedMs,
            droppedTicks,
            reason,
            phase: activeSession ? 'timing-rebase' : 'bootstrap',
        });
    }
    emitNetworkHealth(state = this.networkState) {
        if (this.simulationFatal) state = 'fatal';
        this.networkState = state;
        this.lastRtt = this.netcodeSession?.metrics.smoothedRTT ?? this.lastRtt;
        this.onNetworkHealth({
            state,
            simulationFatal: this.simulationFatal,
            simulationFatalInfo: this.simulationFatalInfo,
            rtt: this.lastRtt,
            silence: this.sim ? 0 : this.lastPongAt ? Date.now() - this.lastPongAt : 0,
            recoveryPhase: this.recoveryPhase,
            recoveryAttempt: this.recoveryAttempt,
            connectionSerial: this.transport?.connectionSerial || 0,
            acceptedConnectionSerial: this.transport?.lastAcceptedConnectionSerial || 0,
            transportLastDataAt: this.transport?.lastDataAt || 0,
        });
    }
    startHeartbeat() {
        this.stopHeartbeat(false);
        if (this.sim) return;
        this.networkOpened = true;
        this.lastPongAt = Date.now();
        this.emitNetworkHealth('connected');
        this.heartbeatTimer = setInterval(() => {
            if (!this.networkOpened || this.simEnded || this.sim) return;
            const silence = Date.now() - this.lastPongAt;
            this.emitNetworkHealth(silence >= 4000 ? 'unstable' : 'connected');
            // 로비 생존 확인일 뿐 simulation clock과 입력 지연은 Core가 측정한다.
            if (Date.now() - this.lastPingAt >= 1000) {
                this.lastPingAt = Date.now();
                // A guest that has not received GAME_START repeats its idempotent HELLO.
                if (this.role === 'guest') this.start();
                this.transport.send({ type: 'LOBBY_PING', ts: this.lastPingAt });
            }
        }, NETWORK_HEALTH_POLL_MS);
    }
    inputAvailable() {
        return (
            !this.disposed &&
            !this.simEnded &&
            !this.simulationFatal &&
            !this.pendingTerminalFrame &&
            this.transportConnected &&
            !this.syncHold
        );
    }
    command(action) {
        return this.commandFor(this.role, action);
    }
    commandFor(actor, action) {
        if (
            (!this.localMatch && actor !== this.role) ||
            !this.inputAvailable() ||
            !this.sim ||
            !this.netcodeSession ||
            this.netcodeSession.resimulating ||
            this.pendingNetcodeCommands.size >= 128
        )
            return false;
        try {
            this.netcodeNow = Math.max(this.netcodeNow, performance.now());
            const payload = this.localMatch
                ? RallyCommandCodec.encodeLocal(actor, action)
                : RallyCommandCodec.encode(action);
            const sequence = this.netcodeSession.queueCommand(payload);
            const ticket = {
                sequence,
                actor,
                key: StableSerializationUtil.stableStringify(action),
                submittedTick: this.sim.tick,
                submittedAt: performance.now(),
                action: StateValue.copy(action),
            };
            this.lastCommandTicket = ticket;
            this.pendingNetcodeCommands.set(sequence, ticket);
            return true;
        } catch (error) {
            this.onLog('명령 접수 실패 · ' + error.message);
            return false;
        }
    }
    handle(m) {
        if (this.disposed || !m || typeof m !== 'object') return;
        if (
            m.type === 'VERSION_MISMATCH' ||
            (['HELLO', 'GAME_START', 'NETCODE_RESYNC_REQUEST', 'MATCH_TERMINAL_ACK'].includes(
                m.type,
            ) &&
                m.gameVersion !== PRODUCT_VERSION)
        ) {
            if (m.type !== 'VERSION_MISMATCH')
                this.transport.send({ type: 'VERSION_MISMATCH', gameVersion: PRODUCT_VERSION });
            this.syncHold = true;
            this.transport.onError({
                type: 'version-mismatch',
                nonFatal: true,
                expectedVersion: PRODUCT_VERSION,
                remoteVersion: m.gameVersion,
                message: msg(
                    '게임 버전이 달라요. 내 v{0} / 상대 {1}. 양쪽 모두 같은 최신 게임으로 새로고침하세요.',
                    PRODUCT_VERSION,
                    m.gameVersion ?? t('확인 불가'),
                ),
            });
            return;
        }
        if (!this.sim) this.lastPongAt = Date.now();
        if (m.type === 'SIMULATION_FATAL') {
            this.enterSimulationFatal(new Error(m.message || '상대 simulation 오류'), {
                source: 'peer-simulation-fatal',
                notifyPeer: false,
                remoteInfo: m,
            });
            return;
        }
        if (m.type === 'LOBBY_PING') {
            this.transport.send({ type: 'LOBBY_PONG', ts: m.ts });
            return;
        }
        if (m.type === 'LOBBY_PONG') {
            if (!this.sim) this.lastRtt = Math.max(0, Date.now() - Number(m.ts));
            return;
        }
        if (m.type === 'LOBBY_LEAVE' && !this.sim) {
            this.endMatch(this.role, 'surrender');
            return;
        }
        if (m.type === 'MATCH_TERMINAL_ACK' && this.sim && !this.simEnded) {
            if (
                !Number.isSafeInteger(m.tick) ||
                m.tick < 1 ||
                !Number.isInteger(m.hash) ||
                m.hash < 0 ||
                m.hash > 0xffffffff ||
                !['host', 'guest', 'draw'].includes(m.winner)
            )
                return;
            this.remoteTerminalReceipt = {
                tick: m.tick,
                hash: m.hash,
                winner: m.winner,
                reason: String(m.reason || ''),
            };
            this.tryFinishTerminalBarrier();
            return;
        }
        if (m.type === 'NETCODE_RESYNC_REQUEST' && this.role === 'guest' && this.netcodeSession) {
            this.netcodeSession.requestResync(Math.max(0, this.confirmedGameTick - 1));
            return;
        }
        if (m.type === 'GAME_START' && this.role === 'guest') {
            if (this.sim || this.simEnded) return;
            let decks;
            try {
                decks = LaunchRules.normalizeDeckPair(m.decks);
            } catch {
                return;
            }
            if (!matchesDeckSelection(this.deckSelection, decks[1])) return;
            this.matchDecks = decks;
            if (m.matchConfig) this.applyMatchConfig(m.matchConfig, { authoritative: true });
            if (m.roundRules && typeof m.roundRules === 'object') {
                // Only a campaign stage match carries campaign rules (and its pace); any other start is refused.
                if (m.roundRules.campaign && !this.matchConfig.campaignStage) return;
                this.roundRules = StateValue.copy(m.roundRules);
            }
            this.netcodeMode =
                m.netcodeMode === undefined
                    ? sessionNetcode.mode
                    : SessionNetcodePreference.validate(m.netcodeMode);
            if (typeof m.matchId === 'string' && /^[\w-]{1,64}$/.test(m.matchId))
                this.metricsMatchId = m.matchId;
            this.startSim(m.seed);
            return;
        }
        if (m.type === 'HELLO' && this.role === 'host') {
            let guestSelection;
            try {
                guestSelection = normalizeDeckSelection(m.deckMode, m.deck);
            } catch {
                return;
            }
            if (!this.matchDecks) {
                this.matchDecks = [
                    resolveDeckSelection(this.deckSelection),
                    resolveDeckSelection(guestSelection),
                ];
                this.guestDeckMode = guestSelection.deckMode;
            } else if (
                guestSelection.deckMode !== this.guestDeckMode ||
                !matchesDeckSelection(guestSelection, this.matchDecks[1])
            )
                return;
            // Resolve once so an interrupted START or a reconnect receives the same decks.
            if (this.sim) this.sendGameStart();
            else this.beginGame();
        }
    }
    sendGameStart(waitForCarrier = false) {
        // One id per match for game metrics, shared with the guest so the server counts the match once.
        this.metricsMatchId ??= globalThis.crypto?.randomUUID?.() ?? null;
        const message = {
            type: 'GAME_START',
            matchId: this.metricsMatchId,
            gameVersion: PRODUCT_VERSION,
            seed: this.roundRules.campaign?.seed ?? MatchSeed.forRoom(this.roomCode),
            matchConfig: this.matchConfig,
            roundRules: this.roundRules,
            netcodeMode: this.netcodeMode,
            decks: this.matchDecks,
        };
        return waitForCarrier
            ? this.transport.sendStartAndWait(message)
            : this.transport.send(message);
    }
    beginGame() {
        if (this.sim || this.pendingGameStart) return false;
        this.pendingGameStart = true;
        // Enqueueing a Window message is not proof of send: RTC can close before
        // the Window receives it. Until it accepts START, retain the lobby for HELLO retry.
        void this.sendGameStart(true)
            .then((sent) => {
                if (sent && !this.disposed && this.transportConnected && !this.sim)
                    this.startSim(
                        this.roundRules.campaign?.seed ?? MatchSeed.forRoom(this.roomCode),
                    );
            })
            .catch((error) => this.enterSimulationFatal(error, { source: 'peer-game-start' }))
            .finally(() => {
                this.pendingGameStart = false;
            });
        return true;
    }
    startLocal(seed, decks) {
        if (this.disposed || this.sim) return false;
        this.localMatch = true;
        this.matchDecks = LaunchRules.normalizeDeckPair(decks);
        this.netcodeMode = 'lockstep';
        this.transportConnected = true;
        return this.startSim(seed);
    }
    startSim(seed) {
        if (this.disposed || this.sim) return false;
        if (!globalThis.RallyNetcode) throw new Error('URL Netcode가 로딩되지 않았습니다.');
        this.clearDisconnectGrace();
        this.clearPostRecoveryCountdown();
        this.sim = StrategySim.createForMatch({
            seed,
            rules: this.roundRules,
            decks: this.matchDecks,
            campaignUpgrades: this.matchConfig.campaignUpgrades ?? undefined,
        });
        this.presentationDisplayConfigured = this.presentationJournal.configureView(
            this.presentationView,
            this.sim.tps,
            this.localVisible,
        );
        this.simulationAdapter = new RallySimulationAdapter(this);
        this.replayRecorder = new ReplayRecorder({
            seed,
            roomCode: this.roomCode,
            sim: this.sim,
            rules: this.roundRules,
        });
        this.simEnded = false;
        this.matchResult = null;
        this.publishedGameTick = 0;
        this.netcodeLoop?.resetTiming();
        this.emitSnapshot(this.sim.snapshot());
        this.emitRenderTargets(this.sim, true);
        this.netcodeNow = performance.now();
        const limits = {
            maxCommandBytes: 12 * 1024,
            maxSnapshotBytes: RallyStateCodec.maxBytes,
        };
        // Lobby negotiation determines TPS and mode. GameKit owns strict lockstep timing.
        const multiplayer =
            !this.localMatch && this.netcodeMode === 'lockstep'
                ? new RallyNetcode.MultiplayerController({
                      protocol: PRODUCT_VERSION,
                      tickRate: this.sim.tps,
                      topology: 'peer-lockstep',
                      lockstep: limits,
                  })
                : null;
        const sessionOptions = {
            localPlayerId: this.role,
            sessionId: String(this.roomCode),
            seed: seed >>> 0,
            inputSize: 1,
            adapter: this.simulationAdapter,
            clock: () => this.netcodeNow,
            onEvent: (event) => this.onNetcodeEvent(event),
        };
        this.netcodeSession = multiplayer
            ? multiplayer.createPeerSession(sessionOptions)
            : RallyNetcode.createSession({
                  ...sessionOptions,
                  players: this.localMatch ? [this.role] : ['host', 'guest'],
                  authorityPlayerId: this.localMatch ? this.role : 'host',
                  simulationVersion: PRODUCT_VERSION,
                  profile: this.localMatch
                      ? { ...RallyNetcode.profiles.lockstep, tickRate: this.sim.tps, ...limits }
                      : {
                            ...RallyNetcode.profiles.rts,
                            mode: 'rollback',
                            // 20틱 체크섬 경계도 포함한다. 예측이나 기존 입력 재실행은 저장하지 않는다.
                            confirmedSnapshotIntervalTicks: 5,
                            tickRate: this.sim.tps,
                            maxCatchupSteps: MAX_CATCHUP_STEPS_PER_PULSE,
                            ...limits,
                        },
              });
        const statusTransport = this.transport;
        if (!this.localMatch)
            this.detachNetcodeTransport = this.netcodeSession.attachTransport(
                this.role === 'host' ? 'guest' : 'host',
                {
                    send: (bytes) => this.transport.sendNetcode(bytes),
                    // Stamp arrivals with the current time; the loop's frame clock may not have run yet.
                    subscribe: (listener) =>
                        this.transport.subscribeNetcode((bytes) => {
                            this.netcodeNow = Math.max(this.netcodeNow, performance.now());
                            listener(bytes);
                        }),
                    ...(typeof statusTransport.subscribeNetcodeStatus === 'function'
                        ? {
                              subscribeStatus: (listener) =>
                                  statusTransport.subscribeNetcodeStatus(listener),
                              get state() {
                                  return statusTransport.netcodeState;
                              },
                          }
                        : {}),
                },
            );
        this.netcodeNow = performance.now();
        this.lastDriverPulseAt = this.netcodeNow;
        this.lastSnapshotEmitAt = this.netcodeNow;
        this.stopHeartbeat(false);
        // A slow CPU pulse is not a suspended page. Core runs fixed ticks in order,
        // within the per-pulse budget, and retains at most three seconds of debt.
        let holdingStartup = false;
        const loopOptions = {
            session: this.netcodeSession,
            getInput: () => this.neutralInput,
            onBacklogDrop: (event) => this.onBacklogDrop(event),
            beforeFrame: (now) => {
                // Keep presentation history through recoverable rAF/CPU gaps. Core's
                // accumulator preserves their ordered fixed ticks; discarded debt is
                // rebased by onBacklogDrop. Only a real page suspension needs this guard.
                const gap = Math.max(0, now - this.lastDriverPulseAt);
                if (this.sim.tick > 0 && gap >= SIM_SUSPENSION_THRESHOLD_MS)
                    this.renderTimelineChanged = true;
                this.lastDriverPulseAt = now;
                this.netcodeNow = Math.max(this.netcodeNow, now);
                if (!multiplayer) {
                    this.driverPulseStartedAt = performance.now();
                    this.driverPulseAdvances = 0;
                }
                if (this.startupGate) {
                    holdingStartup = !this.startupGate(
                        now,
                        this.netcodeSession.ready && !this.syncHold,
                    );
                    if (!holdingStartup) this.startupGate = null;
                    // Advance never repays lobby time as simulation ticks.
                    this.netcodeLoop.resetTiming();
                }
            },
            // Poll/rollback remains synchronous and atomic inside Core. Always permit
            // the first due ordinary step. The lockstep controller budgets the rest.
            canAdvance: () => {
                if (
                    this.simEnded ||
                    this.simulationFatal ||
                    holdingStartup ||
                    this.pendingTerminalFrame ||
                    this.syncHold ||
                    this.frameOutputs.get(this.sim.tick)?.winner
                )
                    return false;
                // Yielding ordinary catchup defers a fixed tick; it does not reset presentation history.
                if (
                    !multiplayer &&
                    this.driverPulseAdvances > 0 &&
                    performance.now() - this.driverPulseStartedAt >= 12
                )
                    return false;
                return true;
            },
            onAdvance: () => {
                if (!multiplayer) this.driverPulseAdvances++;
                this.reconcileNetcodeProgress();
            },
            // Display interpolation is the presentation timeline (emitRenderTargets), not alpha.
            render: () => {
                this.reconcileNetcodeProgress();
                this.publishNetcodeSnapshot(this.netcodeNow);
            },
            onError: (error) => this.enterSimulationFatal(error, { source: 'netcode-loop' }),
        };
        this.netcodeLoop = multiplayer
            ? multiplayer.createPeerLoop(loopOptions)
            : RallyNetcode.createLoop({
                  ...loopOptions,
                  backlogPolicy: 'defer',
                  maxBacklogTicks: Math.ceil(this.sim.tps * 3),
              });
        this.syncHold = !this.transportConnected;
        this.onSimulationStarted?.(this);
        return true;
    }
    onNetcodeFrameApplied(frame) {
        frame.presentationEvents = this.presentationView
            ? FramePresentationEvent.capture(frame.events, this.sim)
            : frame.events;
        // Candidate resimulation은 commit 전까지 UI/AI/replay/VFX에 공개하지 않는다.
        if (frame.winner) {
            frame.terminalState = RallyStateCodec.encode(this.simulationAdapter.saveValue());
            frame.reason =
                this.sim.netcodeMatchResult?.reason ||
                (frame.winner === 'draw' ? 'draw' : 'base-destroyed');
        }
        if (
            this.publishConfirmedSnapshots &&
            frame.gameTick %
                Math.max(1, Math.round((this.sim.tps * SNAPSHOT_EMIT_INTERVAL_MS) / 1000)) ===
                0
        )
            frame.snapshot = this.sim.snapshot();
        (frame.recovering ? this.candidateFrameOutputs : this.frameOutputs).set(
            frame.gameTick,
            frame,
        );
    }
    onNetcodeEvent(event) {
        if (event.type === 'peer-interrupted') {
            this.syncHold = true;
            this.recoveryPhase = 'interrupted';
            this.emitNetworkHealth('unstable');
            this.onLog('공통 코어 입력 통신 중단 · 유효 패킷 수신을 기다립니다.');
        } else if (['peer-timeout', 'peer-disconnected'].includes(event.type)) {
            this.markManualRecoveryNeeded(event.type);
            this.startDisconnectGrace(event.type);
            this.onLog('공통 코어 연결 끊김 · 60초 안에 재접속 필요');
        } else if (event.type === 'peer-resumed') {
            this.transportConnected = true;
            this.simpleRecoveryNeedsManual = false;
            this.recoveryPhase = 'idle';
            this.clearDisconnectGrace();
            this.syncHold = !!this.pendingTerminalFrame || this.simEnded || this.simulationFatal;
            // Rebase if the presentation clock advanced while simulation was held.
            if (this.sim?.tick > 0) this.renderTimelineChanged = true;
            this.netcodeLoop?.resetTiming();
            this.emitNetworkHealth('connected');
            this.flushDeferredActions();
        } else if (event.type === 'rollback') {
            if (event.maintenance) return;
            for (const tick of this.frameOutputs.keys())
                if (tick > event.from) this.frameOutputs.delete(tick);
            this.renderTimelineChanged = true;
        } else if (event.type === 'reconciled') {
            if (!event.maintenance) this.renderTimelineChanged = true;
            this.reconcileNetcodeProgress();
        } else if (event.type === 'desync') {
            this.onLog('상태 해시 불일치 · 공통 코어의 과거 snapshot 검증/재실행');
        } else if (event.type === 'recovered') {
            const terminal = [...this.candidateFrameOutputs.values()]
                .filter((frame) => frame.winner)
                .sort((a, b) => a.gameTick - b.gameTick)[0];
            if (terminal || this.pendingTerminalFrame) this.recoveredJournalFrom = event.from;
            for (const [tick, frame] of this.candidateFrameOutputs)
                this.frameOutputs.set(tick, frame);
            this.candidateFrameOutputs.clear();
            this.terminalRecoveryKey = '';
            this.recoveryAttempt = 0;
            this.renderTimelineChanged = true;
            this.recoveryPhase = 'idle';
        } else if (['recovery-rejected', 'recovery-timeout'].includes(event.type)) {
            this.candidateFrameOutputs.clear();
            this.terminalRecoveryKey = '';
            this.onLog('Snapshot 복구 후보 거부 · ' + (event.reason || '시간 초과'));
        } else if (
            ['version-mismatch', 'handshake-mismatch'].includes(event.type) ||
            (event.type === 'protocol-error' && !this.netcodeSession?.ready)
        ) {
            this.enterSimulationFatal(
                new Error(
                    '게임 버전 또는 동기화 설정이 다릅니다. 양쪽 모두 새로고침하고 같은 동기화 모드를 선택하세요. (' +
                        event.type +
                        ')',
                ),
                { source: 'netcode-handshake' },
            );
        } else if (event.type === 'desync-unrecoverable')
            this.enterSimulationFatal(new Error('공통 넷코드 복구 시도를 소진했습니다.'), {
                source: 'netcode-recovery',
            });
        else if (event.type === 'fatal')
            this.enterSimulationFatal(event.error, { source: 'netcode-adapter' });
    }
    publishConfirmedFrames() {
        if (!this.netcodeSession || this.netcodeSession.resimulating) return;
        if (this.recoveredJournalFrom !== null) {
            const from = this.recoveredJournalFrom;
            this.recoveredJournalFrom = null;
            this.publishedGameTick = Math.min(this.publishedGameTick, from);
            // Recovered frames replace only batches that have not reached the
            // presentation journal yet. Its confirmed watermark still owns events
            // already delivered before this rollback.
            this.presentationPending = this.presentationPending.filter(
                (frame) => frame.tick <= from,
            );
            this.replayRecorder.commands = this.replayRecorder.commands.filter(
                (command) => command.tick <= from,
            );
            this.replayRecorder.checkpoints = this.replayRecorder.checkpoints.filter(
                (checkpoint) => checkpoint.tick <= from,
            );
            // 복구가 잘못된 조기 승패를 제거할 수도 있다. 정확한 frame journal을
            // 다시 확정하며, 승패가 없다면 같은 Core의 정상 진행으로 복귀한다.
            this.pendingTerminalFrame = null;
            this.syncHold = !this.transportConnected || this.simulationFatal || this.simEnded;
        }
        if (this.pendingTerminalFrame) return;
        const through = this.confirmedGameTick;
        while (this.publishedGameTick < through) {
            const tick = this.publishedGameTick + 1,
                frame = this.frameOutputs.get(tick);
            if (!frame) throw new Error('확정 frame journal 누락: ' + tick);
            for (const command of frame.commands) {
                // 기존 replay 파일의 command schema에만 변환한다. 이 메시지는 네트워크로 보내지 않는다.
                this.replayRecorder?.recordCommand({
                    type: 'RUNTIME_COMMIT',
                    ...command,
                    authorityTick: frame.frameTick,
                });
                this.runtimeSeq++;
                if (this.localMatch || command.actor === this.role) {
                    const ticket = this.pendingNetcodeCommands.get(command.netcodeSequence);
                    if (Number.isFinite(ticket?.submittedAt))
                        recordTiming(
                            this.performanceStats.timings,
                            'commandConfirm',
                            performance.now() - ticket.submittedAt,
                        );
                    this.pendingNetcodeCommands.delete(command.netcodeSequence);
                }
            }
            if (this.onConfirmedPresentation)
                this.onConfirmedPresentation(tick, frame.presentationEvents, this.localVisible);
            else {
                this.presentationJournal.update(performance.now());
                // Recovery may republish the authoritative journal, but already heard timeline
                // intervals must stay silent even when corrected events have different identities.
                if (tick > this.presentationJournal.confirmedTick) {
                    if (this.presentationView && this.localVisible)
                        this.presentationPending.push({ tick, events: frame.presentationEvents });
                    else
                        this.presentationJournal.emitFrame(
                            this.presentationView,
                            tick,
                            frame.presentationEvents,
                        );
                }
            }
            if (frame.snapshot) this.latestConfirmedSnapshot = frame.snapshot;
            this.publishedGameTick = tick;
            if (frame.winner) {
                this.beginTerminalBarrier(frame);
                break;
            }
        }
        // History는 Core가 소유한다. 이 작은 journal은 외부 효과 중복 방지용이다.
        const before = this.publishedGameTick - 2;
        for (const tick of this.frameOutputs.keys())
            if (tick < before) this.frameOutputs.delete(tick);
        if (this.sim.tick <= through && !this.simEnded)
            this.replayRecorder?.captureCheckpoint(this.sim);
    }
    beginTerminalBarrier(frame) {
        if (this.localMatch) return this.finishConfirmedOutcome(frame);
        // 이 ACK는 상대의 동일한 확정 판정 확인이다. 수신 메시지로 승자를 정하지 않는다.
        this.pendingTerminalFrame = frame;
        this.syncHold = true;
        this.netcodeLoop?.resetTiming();
        this.sendTerminalReceipt();
        this.tryFinishTerminalBarrier();
    }
    sendTerminalReceipt() {
        const frame = this.pendingTerminalFrame;
        if (!frame || this.simEnded) return;
        if (
            this.transport.send({
                type: 'MATCH_TERMINAL_ACK',
                gameVersion: PRODUCT_VERSION,
                tick: frame.gameTick,
                hash: RallyNetcode.hashBytes(frame.terminalState),
                winner: frame.winner,
                reason: frame.reason,
            })
        )
            this.lastTerminalReceiptAt = this.netcodeNow;
    }
    tryFinishTerminalBarrier() {
        const frame = this.pendingTerminalFrame,
            receipt = this.remoteTerminalReceipt;
        if (!receipt || this.simEnded || this.netcodeSession.resimulating) return;
        if (!frame) {
            if (this.role === 'guest' && this.confirmedGameTick >= receipt.tick)
                this.requestTerminalResync(receipt);
            return;
        }
        if (
            receipt.tick !== frame.gameTick ||
            receipt.hash !== RallyNetcode.hashBytes(frame.terminalState) ||
            receipt.winner !== frame.winner ||
            receipt.reason !== frame.reason
        ) {
            // 종료 경계의 실제 DESYNC도 동일 public snapshot 복구를 사용한다.
            // Host는 ACK를 계속 전송하며, Guest는 과거 state를 검증·재실행한다.
            if (this.role === 'guest') this.requestTerminalResync(receipt);
            return;
        }
        this.finishConfirmedOutcome(frame);
    }
    requestTerminalResync(receipt) {
        const key = receipt.tick + ':' + receipt.hash;
        if (this.terminalRecoveryKey === key) return;
        if (this.recoveryAttempt >= 3) {
            this.enterSimulationFatal(new Error('확정 종료 상태를 복구하지 못했습니다.'), {
                source: 'terminal-recovery-exhausted',
            });
            return;
        }
        const past = Math.max(0, Math.min(receipt.tick - 1, this.confirmedGameTick - 1));
        if (this.netcodeSession.requestResync(past)) {
            this.terminalRecoveryKey = key;
            this.recoveryAttempt++;
            this.onLog('종료 상태 해시 불일치 · 과거 snapshot 검증/재실행');
        }
    }
    finishConfirmedOutcome(frame) {
        if (this.simEnded) return;
        // 늦은 실제 입력의 승패가 rollback target보다 이른 경우에도 양쪽 모두
        // 동일한 종료 frame을 보존한다. Core를 종료한 뒤에만 terminal state를 복원한다.
        this.netcodeSession.close();
        this.simulationAdapter.load(frame.terminalState);
        this.emitRenderTargets(this.sim, true);
        const snapshot = this.sim.snapshot();
        // Confirmed journal batches are the sole owner of presentation events.
        // The restored terminal state can still contain an already-published sim event.
        snapshot.events = StateValue.copy(this.presentationEventBuffer.splice(0));
        this.presentationEventsPublished += snapshot.events.length;
        this.emitSnapshot(snapshot);
        this.endMatch(frame.winner === 'draw' ? null : frame.winner, frame.reason);
    }
    reconcileNetcodeProgress() {
        if (this.simEnded || this.simulationFatal) return;
        this.publishConfirmedFrames();
        if (this.pendingTerminalFrame && this.netcodeNow - this.lastTerminalReceiptAt >= 500)
            this.sendTerminalReceipt();
        this.tryFinishTerminalBarrier();
    }
    reconcileNetcodePresentation(unitSnapshot) {
        if (this.simEnded || this.simulationFatal) return;
        // The first capture can predate peer readiness, so reanchor on the first advancing tick.
        const startPresentationTimeline = this.presentationStartPending && this.sim.tick > 0;
        if (
            !this.netcodeSession.resimulating &&
            !this.simEnded &&
            (this.renderTimelineChanged ||
                this.lastRenderedSimulationTick !== this.sim.tick ||
                startPresentationTimeline)
        ) {
            this.emitRenderTargets(
                this.sim,
                !!this.renderTimelineChanged || startPresentationTimeline,
                unitSnapshot,
            );
            this.lastRenderedSimulationTick = this.sim.tick;
            this.renderTimelineChanged = false;
            if (startPresentationTimeline) this.presentationStartPending = false;
        }
    }
    emitSnapshot(snapshot) {
        const started = performance.now();
        try {
            const result = this.onSnapshot(snapshot);
            this.lastSnapshotPublication = {
                sim: this.sim,
                tick: this.sim?.tick,
                epoch: this.sim?.runtimeEpoch,
                publishedTick: this.publishedGameTick,
                confirmed: this.latestConfirmedSnapshot,
            };
            return result;
        } finally {
            // Presentation batches are consumed at most once, not persistent world state.
            // The renderer, audio and HUD synchronously consume them in onSnapshot.
            snapshot.events = [];
            recordTiming(this.performanceStats.timings, 'snapshotUi', performance.now() - started);
        }
    }
    emitRenderTargets(sim, snap, unitSnapshot) {
        const started = performance.now();
        try {
            return this.onRenderTargets(sim, snap, unitSnapshot);
        } finally {
            recordTiming(
                this.performanceStats.timings,
                'renderTargets',
                performance.now() - started,
            );
        }
    }
    publishNetcodeSnapshot(now = this.netcodeNow) {
        const previous = this.lastSnapshotPublication;
        const presentationChanged =
            !previous ||
            previous.sim !== this.sim ||
            previous.tick !== this.sim.tick ||
            previous.epoch !== this.sim.runtimeEpoch ||
            previous.publishedTick !== this.publishedGameTick ||
            this.presentationEventBuffer.length > 0 ||
            this.presentationPending.length > 0 ||
            (this.publishConfirmedSnapshots && previous.confirmed !== this.latestConfirmedSnapshot);
        const livePeer =
            this.netcodeMode === 'lockstep' &&
            this.transport.signalMode !== 'local' &&
            !this.publishConfirmedSnapshots &&
            !!this.presentationView;
        // At the HUD rate a slightly early tick must not wait another wall-clock interval.
        // A catch-up pulse still publishes only its final state.
        const newHudTick =
            livePeer &&
            previous?.tick !== this.sim.tick &&
            1000 / this.sim.tps >= SNAPSHOT_EMIT_INTERVAL_MS;
        const due =
            presentationChanged &&
            !this.netcodeSession.resimulating &&
            (newHudTick || now - this.lastSnapshotEmitAt >= SNAPSHOT_EMIT_INTERVAL_MS);
        const snapshot = due
            ? this.publishConfirmedSnapshots
                ? this.latestConfirmedSnapshot
                : this.sim.snapshot()
            : null;
        // Only an owned copy may outlive this pulse. A tick without a UI snapshot stays synchronous.
        const unitSnapshot = livePeer ? (snapshot?.units ?? null) : undefined;
        this.reconcileNetcodePresentation(unitSnapshot);
        if (due) this.lastSnapshotEmitAt = now;
        if (snapshot) {
            snapshot.events = StateValue.copy(this.presentationEventBuffer.splice(0));
            this.presentationEventsPublished += snapshot.events.length;
            this.emitSnapshot(snapshot);
        }
    }
    // simloop owns pacing, accumulation, bounded catchup and polling during holds. The page's
    // rAF calls `frame` (observe input → due ticks → publish); the background ticker and the
    // AI Worker call `pulse` on the same accumulator, so ticks are never run twice.
    advanceSimulation(now = performance.now(), { frame = false } = {}) {
        if (!this.sim || this.simEnded || this.simulationFatal) return;
        if (frame) this.netcodeLoop.frame(now);
        else this.netcodeLoop.pulse(now);
    }
    enterSimulationFatal(
        err,
        { source = 'simulation', notifyPeer = true, remoteInfo = null } = {},
    ) {
        if (this.simulationFatal) return false;

        const wasConnected = !!this.transportConnected;
        const localTick = this.sim?.tick ?? null;
        const localChecksum = this.simulationChecksumSafe();
        const message = String(
            remoteInfo?.message || err?.message || err || 'Unknown simulation error',
        );
        const stack = String(err?.stack || '').slice(0, 12000);
        const info = {
            message,
            stack,
            source: String(remoteInfo?.source || source || 'simulation'),
            tick: Number.isFinite(Number(remoteInfo?.tick)) ? Number(remoteInfo.tick) : localTick,
            localTick,
            role: this.role,
            originRole: String(remoteInfo?.originRole || this.role),
            roomCode: this.roomCode,
            runtimeSeq: Number.isFinite(Number(remoteInfo?.runtimeSeq))
                ? Number(remoteInfo.runtimeSeq)
                : this.runtimeSeq,
            localRuntimeSeq: this.runtimeSeq,
            checksum: remoteInfo?.checksum != null ? String(remoteInfo.checksum) : localChecksum,
            localChecksum,
            recoveryPhase: this.recoveryPhase,
            syncHold: !!this.syncHold,
            transportConnected: wasConnected,
            remote: !!remoteInfo,
            at: new Date().toISOString(),
        };

        this.simulationFatal = true;
        this.simulationFatalInfo = info;
        this.syncHold = true;
        this.transportConnected = false;
        this.netcodeLoop?.resetTiming();

        this.recoveryPhase = 'simulation-fatal';
        this.deferredActions.length = 0;
        this.pendingNetcodeCommands.clear();
        this.clearDisconnectGrace();
        this.clearPostRecoveryCountdown();
        this.netcodeSession?.close();
        this.stopHeartbeat(false);
        this.onSimulationStopped?.(this);

        recordRecovery('simulation.fatal', this, this.transport, {
            fatal: { ...info, stack: undefined },
            error: { message, stack },
        });
        this.onSimulationFatal?.(info, err);
        console.error('simulation fatal', info, err);
        this.onLog(`시뮬레이션 오류로 중단 · tick ${localTick ?? '-'} · ${message}`);

        if (notifyPeer && wasConnected) {
            try {
                this.transport.send({
                    type: 'SIMULATION_FATAL',
                    source: info.source,
                    message,
                    tick: localTick,
                    runtimeSeq: this.runtimeSeq,
                    checksum: localChecksum,
                    originRole: this.role,
                });
            } catch {}
        }

        this.emitNetworkHealth('fatal');

        // Closing the channel is a second safety barrier: even an older peer that does
        // not understand SIMULATION_FATAL will enter its existing transport sync hold.
        if (wasConnected) {
            queueMicrotask(() => {
                try {
                    this.transport?.close?.();
                } catch {}
            });
        }
        return true;
    }
    applyMatchConfig(config, { authoritative = false } = {}) {
        if (this.sim) return false;
        if (this.role === 'host' && !authoritative && config == null) return false;
        this.matchConfig = GameRuleRuntime.normalizeMatchConfig(config);
        this.matchPresetId = this.matchConfig.presetId;
        this.matchRuleOverrides = this.matchConfig.overrides;
        this.roundRules = GameRuleRuntime.resolveMatchRules({
            presetId: this.matchPresetId,
            matchOverrides: GameRuleRuntime.mergeGameRules(this.matchRuleOverrides || {}, {
                simulation: { tps: this.matchConfig.simulationTps },
            }),
        });
        return true;
    }
    // The host waits for a real guest HELLO; a guest can repeat it after reconnect.
    start() {
        if (this.role === 'guest')
            return this.transport.send({
                type: 'HELLO',
                gameVersion: PRODUCT_VERSION,
                ...this.deckSelection,
            });
        return true;
    }
    simulationChecksumSafe() {
        try {
            return this.sim?.checksum?.() ?? null;
        } catch {
            return null;
        }
    }
    clearDisconnectGrace() {
        if (this.disconnectGraceTimer) {
            clearTimeout(this.disconnectGraceTimer);
            this.disconnectGraceTimer = 0;
        }
        this.disconnectGraceDeadlineAt = 0;
        this.disconnectGraceReason = '';
    }
    startDisconnectGrace(reason = 'connection-lost') {
        if (this.simEnded) return false;
        if (!this.disconnectGraceDeadlineAt)
            this.disconnectGraceDeadlineAt = Date.now() + DISCONNECT_GRACE_MS;
        this.disconnectGraceReason = reason;
        if (this.disconnectGraceTimer) clearTimeout(this.disconnectGraceTimer);
        const delay = Math.max(0, this.disconnectGraceDeadlineAt - Date.now());
        this.disconnectGraceTimer = setTimeout(() => this.resolveDisconnectGrace(), delay + 20);
        this.emitNetworkHealth('disconnected');
        return true;
    }
    clearPostRecoveryCountdown() {
        if (this.postRecoveryTimer) {
            clearTimeout(this.postRecoveryTimer);
            this.postRecoveryTimer = 0;
        }
        this.postRecoveryResumeAt = 0;
    }
    flushDeferredActions() {
        if (!this.transportConnected || this.syncHold || !this.sim || !this.deferredActions.length)
            return;

        const queued = this.deferredActions.splice(0, 16);
        for (const action of queued) this.command(action);
    }
    stopHeartbeat(markDisconnected = true) {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = 0;
        }
        const hadConnection = this.networkOpened;
        this.networkOpened = false;
        if (markDisconnected && hadConnection) this.emitNetworkHealth('disconnected');
    }
    simulationTps() {
        return RangeUtil.clamp(
            Math.round(
                Number(
                    this.sim?.tps ||
                        this.roundRules?.simulation?.tps ||
                        this.matchConfig?.simulationTps,
                ) || SIM_TPS,
            ),
            10,
            30,
        );
    }
}

export { GameSession, RallySynctestDiagnostics };
