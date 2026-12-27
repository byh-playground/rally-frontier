import { BotController } from '../ai/bot-controller.js';
import { SessionNetcodePreference, sessionNetcode } from '../core/config.js';
import { RallyGamekit } from '../core/gamekit.js';
import { BACKGROUND_TICK_PULSE_MS } from '../core/session-timing.js';
import { measureSessionPulse } from '../diagnostics/simulation-stats.js';
import { GameSession, RallySynctestDiagnostics } from './game-session.js';
import { SessionViewFrame } from './session-view-frame.js';
import { MatchSeed } from './match-seed.js';
import { LaunchRules } from '../sim/launch-rules.js';

// App-channel and lifecycle messages belong to Rally. GameKit owns the reliable
// byte lane used by the rollback/lockstep controller.
class SessionRuntimeTransport {
    constructor(io, { id, role, roomCode, signalMode, solo }) {
        Object.assign(this, { io, role, roomCode, signalMode });
        this.connected = false;
        this.startSent = null;
        this.nextStart = 0;
        this.packet =
            !solo &&
            RallyGamekit.createSimulationPacketTransport({
                id,
                post: (message) => this.io.emit(message),
            });
        this.onMessage = () => {};
    }

    get netcodeState() {
        return this.packet.state;
    }

    get netcodeBufferedAmount() {
        return this.packet.bufferedAmount;
    }

    isOpen() {
        return this.connected;
    }

    isNetcodeOpen() {
        return this.netcodeState === 'open';
    }

    subscribeNetcode(listener) {
        return this.packet.subscribe(listener);
    }

    subscribeNetcodeStatus(listener) {
        return this.packet.subscribeStatus(listener);
    }

    sendNetcode(bytes) {
        return this.packet.send(bytes);
    }

    send(value) {
        if (!this.connected) return false;
        this.emit('send', value);
        return true;
    }

    emit(operation, value) {
        this.io.emit({ type: 'session-transport', operation, value });
    }

    sendStartAndWait(message) {
        if (!this.connected || this.startSent) return Promise.resolve(false);
        const ticket = ++this.nextStart;
        return new Promise((resolve) => {
            this.startSent = { ticket, resolve };
            this.emit('send-start', { ticket, message });
        });
    }

    acknowledgeStart({ ticket, sent }) {
        const pending = this.startSent;
        if (!pending || pending.ticket !== ticket) return;
        this.startSent = null;
        pending.resolve(sent);
    }

    disconnect() {
        this.connected = false;
        if (this.startSent) this.acknowledgeStart({ ticket: this.startSent.ticket, sent: false });
    }

    prepareRecoveryHost(reason) {
        if (this.role !== 'host') return false;
        this.emit('prepareRecoveryHost', reason);
        return true;
    }

    rebuildRecoveryGuest(reason) {
        if (this.role !== 'guest') return false;
        this.emit('rebuildRecoveryGuest', reason);
        return true;
    }

    onError(event) {
        this.emit('onError', event);
    }

    close() {
        this.disconnect();
        this.packet?.close?.();
        this.emit('close');
    }
}

class SessionRuntime {
    static methods = new Set([
        'setLocalVisibility',
        'markManualRecoveryNeeded',
        'prepareSimpleRecovery',
        'startSimpleRecovery',
        'startDisconnectGrace',
        'surrender',
        'balanceTelemetry',
        'replayPayload',
        'simulationChecksumSafe',
    ]);

    constructor(io, init) {
        const transport = new SessionRuntimeTransport(io, init);
        const session = new GameSession(
            init.role,
            transport,
            init.roomCode,
            init.config,
            init.deck,
            init.deckOptions,
        );
        // This is per session; an inline fallback must not mutate the page's CONFIG.
        session.netcodeMode =
            init.mode === undefined
                ? sessionNetcode.mode
                : SessionNetcodePreference.validate(init.mode);
        this.io = io;
        this.session = session;
        this.transport = transport;
        this.solo = init.solo ?? null;
        this.startHeld = !!init.startHeld;
        this.startReady = false;
        this.epoch = 0;
        this.mapDescriptor = null;
        this.snapshotId = 0;
        this.snapshot = null;
        this.pose = null;
        this.pendingFrame = false;
        this.pulseTimer = 0;
        this.closed = false;
        this.started = false;

        if (this.startHeld)
            session.startupGate = (_now, ready) => {
                if (ready !== this.startReady) {
                    this.startReady = ready;
                    this.io.emit({ type: 'session-start-ready', ready });
                }
                return !this.startHeld;
            };
        session.onSimulationStarted = () => {
            this.started = true;
            this.io.emit({ type: 'session-started', status: this.status() });
            this.schedulePulse();
        };
        session.onSimulationFatal = (info) => {
            this.flushFrame();
            this.io.emit({ type: 'session-fatal', info, status: this.status() });
        };
        session.onLog = (text) => this.io.emit({ type: 'session-log', text });
        session.onNetworkHealth = (info) =>
            this.io.emit({ type: 'session-network', info, status: this.status() });
        session.onResult = (winner, reason) => {
            this.bot?.stop();
            this.flushFrame();
            this.io.emit({
                type: 'session-result',
                worldReplay:
                    session.localMatch || session.role === 'host'
                        ? session.replayRecorder?.worldReplay(session.publishedGameTick)
                        : null,
                winner,
                reason,
                status: this.status(),
                snapshotId: this.snapshotId,
            });
        };

        {
            session.onConfirmedPresentation = (tick, events, visible) => {
                // Every confirmed tick travels on the ordered lane, even with no frame slot.
                this.io.emit({ type: 'session-presentation', tick, events, visible });
            };
            session.onRenderTargets = (sim, reset, units) => {
                if (reset) {
                    this.epoch += 1;
                    // Map geometry is immutable per match. Do not serialize the
                    // descriptor on every view tick or invalidate the renderer's
                    // identity-keyed world, terrain and fog caches.
                    const newMap = this.mapDescriptor !== sim.mapDescriptor;
                    if (newMap) this.mapDescriptor = sim.mapDescriptor;
                    this.io.emitFrameBoundary({
                        type: 'session-view-epoch',
                        epoch: this.epoch,
                        ...(newMap && { mapDescriptor: this.mapDescriptor }),
                    });
                }
                this.pose = SessionViewFrame.pose(sim, units);
                this.pendingFrame = true;
            };
            session.onSnapshot = (snapshot) => {
                // Absent campaign fields are omitted by the view wire contract.
                this.snapshot = Object.fromEntries(
                    Object.entries(snapshot).filter(
                        ([key, value]) => key !== 'mapDescriptor' && value !== undefined,
                    ),
                );
                this.snapshotId += 1;
                this.pendingFrame = true;
                this.bot?.handleSnapshot(snapshot);
            };
        }
        this.statusTimer = setInterval(
            () => this.io.emit({ type: 'session-status', status: this.status() }),
            250,
        );
    }

    status() {
        const s = this.session,
            core = s.netcodeSession;
        return {
            tick: s.sim?.tick ?? null,
            seed: s.sim?.seed ?? null,
            timeOrigin: performance.timeOrigin,
            runtimeSeq: s.runtimeSeq,
            dueSimulationTicks:
                s.netcodeLoop?.simulationTimeMs == null
                    ? null
                    : Math.floor(
                          Math.max(0, s.lastDriverPulseAt - s.netcodeLoop.simulationTimeMs) /
                              (1000 / s.sim.tps),
                      ),
            disconnectGraceDeadlineAt: s.disconnectGraceDeadlineAt,
            postRecoveryResumeAt: s.postRecoveryResumeAt,
            tps: s.sim?.tps ?? null,
            perfStats: s.sim?.perfStats ?? null,
            navigation: s.sim?.navigation?.metrics ?? null,
            balanceStats: s.sim?.balanceStats ? { ...s.sim.balanceStats, history: [] } : null,
            roundTps: s.roundRules.simulation.tps,
            matchConfig: s.matchConfig,
            netcodeMode: s.netcodeMode,
            transportConnected: s.transportConnected,
            simEnded: s.simEnded,
            simulationFatal: s.simulationFatal,
            simulationFatalInfo: s.simulationFatalInfo,
            recoveryPhase: s.recoveryPhase,
            recoveryAttempt: s.recoveryAttempt,
            simpleRecoveryNeedsManual: s.simpleRecoveryNeedsManual,
            simpleRecoveryToken: s.simpleRecoveryToken,
            simpleRecoverySeq: s.simpleRecoverySeq,
            syncHold: s.syncHold,
            matchResult: s.matchResult,
            replayReady: !!s.replayRecorder,
            replayResult: s.replayRecorder?.result ?? null,
            metricsMatchId: s.metricsMatchId,
            inputAvailable: s.inputAvailable(),
            pending: s.getPendingCommandTickets(),
            confirmedGameTick: s.confirmedGameTick,
            timings: s.performanceStats.timings,
            netcode: core
                ? {
                      ready: core.ready,
                      status: core.status,
                      metrics: core.metrics,
                      confirmedTick: core.confirmedTick,
                      resimulating: core.resimulating,
                      profile: { mode: core.profile.mode },
                  }
                : null,
        };
    }

    flushFrame() {
        if (!this.pendingFrame || !this.pose) return;
        if (
            this.io.publish((bytes) =>
                SessionViewFrame.write(
                    {
                        epoch: this.epoch,
                        pose: this.pose,
                        snapshotId: this.snapshotId,
                        snapshot: this.snapshot,
                    },
                    bytes,
                ),
            )
        )
            this.pendingFrame = false;
    }

    schedulePulse() {
        if (!this.started || this.closed || this.pulseTimer) return;
        const pulse = () => {
            this.pulseTimer = 0;
            if (this.closed) return;
            const began = performance.now();
            try {
                measureSessionPulse(this.session, began);
                this.flushFrame();
            } catch (error) {
                this.session.enterSimulationFatal(error, { source: 'session-transport-pulse' });
            }
            if (!this.closed && (!this.session.simEnded || this.pendingFrame))
                this.pulseTimer = setTimeout(
                    pulse,
                    Math.max(1, BACKGROUND_TICK_PULSE_MS - (performance.now() - began)),
                );
        };
        this.pulseTimer = setTimeout(pulse, BACKGROUND_TICK_PULSE_MS);
    }

    command(message) {
        if (this.closed || this.transport.packet?.receive?.(message)) return;
        const s = this.session;
        let result;
        switch (message?.type) {
            case 'session-solo-start': {
                if (!this.solo || this.started) break;
                const { botRole, botDeck, profileId } = this.solo;
                const humanDeck = s.deckSelection.deck;
                const decks =
                    s.role === 'host'
                        ? [humanDeck, botDeck ?? LaunchRules.starterDeck]
                        : [botDeck ?? LaunchRules.starterDeck, humanDeck];
                this.bot = new BotController(s, { role: botRole, profileId });
                s.startLocal(s.roundRules.campaign?.seed ?? MatchSeed.forRoom(s.roomCode), decks);
                break;
            }
            case 'session-transport':
                if (message.operation === 'open') {
                    this.transport.connected = true;
                    s.setLocalVisibility(message.value.visible);
                    s.onTransportOpen();
                } else if (message.operation === 'close') {
                    this.transport.disconnect();
                    s.onTransportClosed();
                } else if (message.operation === 'message') this.transport.onMessage(message.value);
                else if (message.operation === 'start-ack')
                    this.transport.acknowledgeStart(message.value);
                break;
            case 'session-release-start':
                this.startHeld = false;
                break;
            case 'session-command':
                result = s.command(message.action);
                break;
            case 'session-call':
                if (message.method === 'requestSynctest') result = RallySynctestDiagnostics.run(s);
                else if (message.method === 'clearSynctest') RallySynctestDiagnostics.clear(s);
                else if (SessionRuntime.methods.has(message.method))
                    result = s[message.method](...message.args);
                break;
            case 'session-view-applied':
                if (message.snapshotId === this.snapshotId) this.snapshot = null;
                return;
            default:
                return;
        }
        if (message.id != null)
            void Promise.resolve(result).then(
                (value) => this.respond(message.id, value),
                (error) =>
                    this.respond(message.id, {
                        status: 'failed',
                        error: String(error.message || error),
                    }),
            );
        this.flushFrame();
    }

    respond(id, result) {
        this.io.emit({
            type: 'session-response',
            id,
            result: result ?? null,
            status: this.status(),
        });
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        clearTimeout(this.pulseTimer);
        clearInterval(this.statusTimer);
        this.bot?.stop();
        this.session.dispose();
    }
}

export function createSimulationRuntime(io, init) {
    return new SessionRuntime(io, init);
}
