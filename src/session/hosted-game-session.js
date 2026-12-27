import { RallyGamekit, simulationWorkerUrl } from '../core/gamekit.js';
import { CONFIG } from '../core/config.js';
import {
    attachPublishedVisibility,
    configureFramePresentationJournal,
    createFramePresentationJournal,
    emitFramePresentationEvents,
} from '../core/presentation-frame-event.js';
import { SessionViewFrame } from './session-view-frame.js';

// The session runtime is a lazy bundle entry (scripts/browser.json): it is
// not preloaded with the document, and its chunk URL comes from the release
// manifest when a match actually starts. Source checkouts have no manifest
// and load the module directly.
let sessionRuntimeUrl = null;
function resolveSessionRuntimeUrl() {
    sessionRuntimeUrl ??= fetch(new URL('../../gamekit-release.json', import.meta.url))
        .then(async (response) => {
            const manifest = response.ok ? await response.json() : null;
            const chunk = manifest?.entries?.['src/session/session-runtime.js'];
            return new URL(chunk ? '../../' + chunk : './session-runtime.js', import.meta.url);
        })
        .catch(() => new URL('./session-runtime.js', import.meta.url));
    return sessionRuntimeUrl;
}

// Live session view on the window: no worker creation or simulation state.
// The same domain factory runs for the player and AI, in any GameKit mode.
export class HostedGameSession {
    static nextId = 0;
    static transportCalls = new Set(['prepareRecoveryHost', 'rebuildRecoveryGuest', 'onError']);

    constructor(role, transport, roomCode, config, deck, deckOptions = {}, options = {}) {
        Object.assign(this, { role, transport, roomCode, matchConfig: config });
        this.id = String(++HostedGameSession.nextId);
        this.pendingNetcodeCommands = new Map();
        this.pending = new Map();
        this.nextCall = 0;
        this.presentationPending = [];
        this.presentationImmediate = [];
        this.presentationView = null;
        this.localVisible = document.visibilityState === 'visible';
        this.synctestReport = null;
        this.netcodeSession = null;
        this.sim = null; // Diagnostic projection only; never a StrategySim or a mutation API.
        this.performanceStats = {
            timings: {},
            lastPulseAt: null,
            icePending: false,
            iceRequestedAt: -1000,
            iceRttMs: null,
            iceFetchedAt: null,
            iceError: null,
        };
        this.simEnded = false;
        this.disposed = false;
        this.syncHold = true;
        this.recoveryPhase = 'idle';
        this.startupReady = false;
        this.frameHandle = 0;
        this.presentationEpoch = -1;
        this.mapDescriptor = null;
        this.snapshotId = -1;
        this.frameAppliedTick = -1;
        this.outbox = [];
        this.onSnapshot = () => {};
        this.onRenderTargets = () => {};
        this.onLog = () => {};
        this.onResult = () => {};
        this.onNetworkHealth = () => {};
        this.onSimulationStarted = () => {};
        this.onSimulationFatal = () => {};
        this.journal = createFramePresentationJournal({
            getView: () => this.presentationView,
            onImmediate: (record) => {
                if (record.kind !== 'audio' || this.localVisible)
                    this.presentationImmediate.push({
                        ...record.payload,
                        presentationTick: record.tick,
                        presentationAudio: record.kind === 'audio',
                    });
            },
        });
        if (transport) transport.onMessage = (value) => this.relay('message', value);
        this.ready = this.open(config, deck, deckOptions, options).catch((error) => {
            this.onSimulationFatal({
                message: error.message,
                stack: error.stack,
                source: 'host-open',
            });
            return false;
        });
    }

    async open(config, deck, deckOptions, { solo = null, startHeld = false } = {}) {
        const host = await RallyGamekit.createSimulationHost({
            runtimeModuleUrl: await resolveSessionRuntimeUrl(),
            workerUrl: simulationWorkerUrl(),
            frameBytes: SessionViewFrame.frameBytes,
            startupTimeoutMs: 20_000,
            init: {
                id: this.id,
                role: this.role,
                roomCode: this.roomCode,
                signalMode: this.transport?.signalMode ?? 'local',
                config,
                deck,
                deckOptions,
                mode: CONFIG.netcode.mode,
                solo,
                startHeld,
            },
            onEvent: (event) => this.onEvent(event),
            onError: (error) =>
                this.onSimulationFatal({
                    message: error.message,
                    stack: error.stack,
                    source: 'simulation-host',
                }),
        });
        if (this.disposed) {
            await host.close();
            return false;
        }
        this.host = host;
        const { transport } = this;
        const packetState = (state) =>
            state !== 'closed' && state !== 'failed'
                ? state
                : transport.everOpened
                  ? 'interrupted'
                  : 'connecting';
        this.packet =
            transport &&
            RallyGamekit.bindSimulationPacketTransport({
                id: this.id,
                transport: {
                    send: (bytes) => transport.sendNetcode(bytes),
                    subscribe: (listener) => transport.subscribeNetcode(listener),
                    subscribeStatus: (listener) =>
                        transport.subscribeNetcodeStatus((state) => listener(packetState(state))),
                    get state() {
                        return packetState(transport.netcodeState);
                    },
                },
                post: (message) => host.send(message),
                onError: (error) => transport.onError(error),
            });
        for (const message of this.outbox.splice(0)) host.send(message);
        this.scheduleFrame();
        return true;
    }

    startSolo() {
        return this.send({ type: 'session-solo-start' });
    }

    send(message) {
        if (this.disposed) return false;
        if (this.host) return this.host.send(message);
        this.outbox.push(message);
        return true;
    }

    relay(operation, value) {
        return this.send({ type: 'session-transport', operation, value });
    }

    onTransportOpen() {
        return this.relay('open', { visible: this.localVisible });
    }

    onTransportClosed() {
        return this.relay('close');
    }

    inputAvailable() {
        return !!this.inputReady && !this.simEnded && !this.disposed;
    }

    command(action) {
        return this.inputAvailable() && this.send({ type: 'session-command', action });
    }

    request(method, ...args) {
        const id = ++this.nextCall;
        if (this.disposed) return Promise.resolve(null);
        return new Promise((resolve) => {
            this.pending.set(id, resolve);
            if (!this.send({ type: 'session-call', id, method, args })) {
                this.pending.delete(id);
                resolve(null);
            }
        });
    }

    call(method, ...args) {
        return this.send({ type: 'session-call', method, args });
    }

    async requestSynctest() {
        if (this.synctestReport?.status === 'running') return;
        const running = (this.synctestReport = { status: 'running' });
        const report = await this.request('requestSynctest');
        if (this.synctestReport === running) this.synctestReport = report;
    }

    clearSynctest() {
        this.synctestReport = null;
        return this.call('clearSynctest');
    }

    setLocalVisibility(visible) {
        this.localVisible = !!visible;
        if (this.presentationDisplayConfigured)
            this.journal.setPresentationActive(this.localVisible);
        if (!visible && this.presentationDisplayConfigured) {
            this.flushPresentationEvents(null);
            this.presentationImmediate = this.presentationImmediate.filter(
                (event) => !event.presentationAudio,
            );
        }
        return this.call('setLocalVisibility', this.localVisible);
    }

    markManualRecoveryNeeded(reason) {
        return this.call('markManualRecoveryNeeded', reason);
    }

    prepareSimpleRecovery(token, reason) {
        return this.call('prepareSimpleRecovery', token, reason);
    }

    startSimpleRecovery(reason) {
        return this.call('startSimpleRecovery', reason);
    }

    startDisconnectGrace(reason) {
        return this.call('startDisconnectGrace', reason);
    }

    surrender() {
        return this.call('surrender');
    }

    balanceTelemetry() {
        return this.request('balanceTelemetry');
    }

    replayPayload() {
        return this.request('replayPayload');
    }

    presentFrame(frame) {
        if (this.presentationDisplayConfigured && !this.disposed) this.journal.present(frame);
    }

    flushPresentationEvents(snapshot) {
        if (!this.presentationView) return;
        for (const { tick, events, visible } of this.presentationPending.splice(0)) {
            if (tick <= this.journal.confirmedTick) continue;
            // Do not replay a stale audio batch received during background catch-up.
            const view = visible && this.localVisible ? this.presentationView : null;
            emitFramePresentationEvents(
                this.journal,
                view,
                tick,
                view ? attachPublishedVisibility(events, view) : events,
            );
        }
        if (snapshot) snapshot.events.push(...this.presentationImmediate.splice(0));
    }

    finishPresentationEvent(record) {
        return this.journal.finish(record);
    }

    scheduleFrame() {
        if (this.disposed || this.frameHandle) return;
        this.frameHandle = requestAnimationFrame((now) => {
            this.frameHandle = 0;
            this.readFrame();
            if (this.startupGate && this.startupGate(now, this.startupReady)) {
                this.startupGate = null;
                this.send({ type: 'session-release-start' });
            }
            if (!this.simEnded || this.pendingResult) this.scheduleFrame();
        });
    }

    readFrame() {
        this.host?.readFrame((bytes) => {
            const { epoch, pose, snapshot, snapshotId } = SessionViewFrame.read(bytes);
            const reset = epoch !== this.presentationEpoch;
            this.presentationEpoch = epoch;
            this.frameAppliedTick = pose.tick;
            this.sim ||= {};
            this.sim.tick = pose.tick;
            this.sim.tps = pose.tps;
            if (!this.presentationDisplayConfigured)
                this.presentationDisplayConfigured = configureFramePresentationJournal(
                    this.journal,
                    this.presentationView,
                    pose.tps,
                    this.localVisible,
                );
            this.onRenderTargets(pose, reset);
            if (snapshot && snapshotId !== this.snapshotId) {
                this.snapshotId = snapshotId;
                if (!this.mapDescriptor) throw Error('시뮬레이션 지형 경계가 등록되지 않았습니다.');
                this.onSnapshot({ ...snapshot, mapDescriptor: this.mapDescriptor });
                this.send({ type: 'session-view-applied', snapshotId });
            }
            this.journal.update(performance.now());
        });
        if (this.pendingResult && this.snapshotId >= this.pendingResult.snapshotId)
            this.finishResult();
    }

    finishResult() {
        const { winner, reason } = this.pendingResult;
        this.pendingResult = null;
        this.journal.dispose();
        this.onResult(winner, reason);
    }

    applyStatus(status) {
        if (!status) return;
        const {
            tick,
            tps,
            seed,
            timeOrigin,
            perfStats,
            navigation,
            balanceStats,
            netcode,
            pending,
            timings,
            replayReady,
            replayResult,
            roundTps,
            inputAvailable,
            ...lifecycle
        } = status;
        Object.assign(this, lifecycle);
        this.roundRules = { simulation: { tps: roundTps } };
        this.performanceStats.timings = timings;
        this.netcodeSession = netcode;
        this.replayRecorder = replayReady ? { result: replayResult } : null;
        this.inputReady = inputAvailable;
        for (const ticket of pending) ticket.submittedAt += timeOrigin - performance.timeOrigin;
        this.pendingNetcodeCommands = new Map(pending.map((ticket) => [ticket.sequence, ticket]));
        if (tick !== null) {
            this.sim ||= { tick, tps };
            if (!this.presentationView) this.sim.tick = tick;
            Object.assign(this.sim, {
                tps,
                seed,
                perfStats,
                navigation: { metrics: navigation },
                balanceStats,
            });
        }
    }

    onEvent(event) {
        if (this.disposed || this.packet?.receive(event)) return;
        const { type, status } = event;
        this.applyStatus(status);
        if (type === 'session-transport') {
            const { operation, value } = event;
            if (operation === 'send') this.transport?.send(value);
            else if (operation === 'send-start') {
                const { ticket, message } = value;
                this.relay('start-ack', { ticket, sent: this.transport?.send(message) === true });
            } else if (operation === 'close') this.transport?.close();
            else if (HostedGameSession.transportCalls.has(operation))
                this.transport?.[operation](value);
        } else if (type === 'session-view-epoch') {
            if (event.mapDescriptor) this.mapDescriptor = Object.freeze(event.mapDescriptor);
        } else if (type === 'session-presentation') this.presentationPending.push(event);
        else if (type === 'session-start-ready') this.startupReady = event.ready;
        else if (type === 'session-started') this.onSimulationStarted(this);
        else if (type === 'session-network') this.onNetworkHealth(event.info);
        else if (type === 'session-log') this.onLog(event.text);
        else if (type === 'session-fatal') this.onSimulationFatal(event.info);
        else if (type === 'session-result') {
            this.worldReplay = event.worldReplay;
            this.pendingResult = {
                winner: event.winner,
                reason: event.reason,
                snapshotId: event.snapshotId || -1,
            };
            if (!this.presentationView) this.finishResult();
            else {
                this.readFrame();
                if (this.pendingResult) this.scheduleFrame();
            }
        } else if (type === 'session-response') {
            this.pending.get(event.id)?.(event.result);
            this.pending.delete(event.id);
        }
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        cancelAnimationFrame(this.frameHandle);
        this.journal.dispose();
        this.packet?.close();
        for (const resolve of this.pending.values()) resolve(null);
        this.pending.clear();
        this.outbox.length = 0;
        this.transport?.close();
        void this.host?.close();
        return true;
    }
}
