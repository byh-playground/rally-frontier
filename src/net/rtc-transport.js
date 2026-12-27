// Rally's session-facing peer transport, on GameKit's reconnecting room.
// GameKit owns Nostr discovery, SDP/ICE, the three data channels, reconnect and version checks.
// This class only maps the room onto what GameSession expects: lobby messages, Netcode packets and callbacks.
import { recoveryFlight } from '../diagnostics/recovery-flight-recorder.js';
import { LobbyControlCodec } from './lobby-codec.js';
import { P2P_CONNECT_ATTEMPT_TIMEOUT_MS } from '../core/session-timing.js';
import { PRODUCT_VERSION } from '../core/product-version.js';
import { RallyLocale } from '../i18n/locale.js';
export class RtcTransport {
    // A local (same page) match is addressed by a four-digit code derived from its token.
    static localRoomCode(token) {
        let h = 2166136261 >>> 0;
        const text = String(token);
        for (let i = 0; i < text.length; i++) {
            h ^= text.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return String(h % 10000).padStart(4, '0');
    }
}

const RALLY_NOSTR_NAMESPACE = 'ssalkongpang';
const RALLY_NOSTR_RELAYS = ['wss://nos.lol', 'wss://relay.damus.io', 'wss://relay.snort.social'];
const RALLY_ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:3478' },
];
// A host waits as long as the room allows for a guest; a guest gives up on an unknown code sooner.
const HOST_WAIT_MS = 3600000;
const GUEST_FIND_MS = 20000;
// The session's own 60 s disconnect grace ends a match first; this only bounds a lost link's retries.
const RECONNECT_BUDGET_MS = 120000;
const DISCONNECT_GRACE_MS = 2500;
const SIGNAL_RETRY_MS = 800;
const ONLINE_EXIT_KIND = 'online-lobby-exit';
const GUEST_PROFILE_KIND = 'guest-profile';
const GUEST_PROFILE_TIMEOUT_MS = 1500;
// Give the reliable app channel a short window to deliver a deliberately sent exit before closing the peer.
const ONLINE_EXIT_FLUSH_MS = 500;

class RoomTransport {
    constructor(
        role,
        roomCode,
        { signalMode = 'nostr', matchNamespace, signalerFactory, collisionCheckMs } = {},
    ) {
        this.role = role;
        this.roomCode = roomCode;
        this.signalMode = signalerFactory ? 'community' : signalMode;
        this.matchNamespace = matchNamespace;
        this.signalerFactory = signalerFactory;
        this.collisionCheckMs = collisionCheckMs;
        this.room = null;
        this.unsubscribers = [];
        this.openController = null;
        this.intentionalClose = false;
        this.lastVersionMismatchKey = '';
        // Subscribers outlive the room: a Worker-hosted session subscribes before the link exists.
        this.netcodeListeners = new Set();
        this.netcodeStatusListeners = new Set();
        this.profileListeners = new Set();
        this.onMessage = () => {};
        this.onPeerReady = () => {};
        this.onOnlineExit = null;
        this.onlineExitSent = false;
        this.onOpen = () => {};
        this.onClose = () => {};
        this.onError = () => {};
    }
    get everOpened() {
        return (this.room?.generation || 0) > 0;
    }
    trace(type, extra = {}) {
        recoveryFlight.record(type, null, this, extra);
    }

    // Resolves once discovery is ready (a host also after its room-code check). The link itself opens later.
    async open() {
        if (this.openController && !this.openController.signal.aborted) return false;
        const controller = new AbortController();
        this.openController = controller;
        this.intentionalClose = false;
        this.trace('transport.open');
        const netcode = globalThis.RallyNetcode,
            local = this.signalMode === 'local';
        if (
            typeof netcode?.createNostrRoom !== 'function' ||
            (local && typeof netcode.createLocalSignaler !== 'function')
        ) {
            this.onError({
                type: 'nostr-module-unavailable',
                message: RallyLocale.t('온라인 연결을 준비하지 못했어요.'),
            });
            return false;
        }
        let room;
        try {
            room = await netcode.createNostrRoom({
                signal: controller.signal,
                role: this.role === 'guest' ? 'join' : 'host',
                room: local ? RtcTransport.localRoomCode(this.roomCode) : String(this.roomCode),
                namespace: this.matchNamespace ?? RALLY_NOSTR_NAMESPACE,
                version: PRODUCT_VERSION,
                relays: this.signalerFactory ? [] : RALLY_NOSTR_RELAYS,
                rtcConfig: { iceServers: local ? [] : RALLY_ICE_SERVERS },
                signalerFactory: local ? netcode.createLocalSignaler : this.signalerFactory,
                timeoutMs: this.role === 'host' ? HOST_WAIT_MS : GUEST_FIND_MS,
                reconnectTimeoutMs: RECONNECT_BUDGET_MS,
                peerTimeoutMs: P2P_CONNECT_ATTEMPT_TIMEOUT_MS,
                disconnectGraceMs: DISCONNECT_GRACE_MS,
                retryMs: SIGNAL_RETRY_MS,
                // Local pairs and authenticated hall pairs do not share public discovery.
                collisionCheckMs: local ? 0 : this.collisionCheckMs,
            });
        } catch (error) {
            if (!controller.signal.aborted && !this.intentionalClose)
                this.onError({
                    type: error?.code || 'room-create-failed',
                    message:
                        error?.code === 'room-in-use'
                            ? RallyLocale.t(
                                  '이미 사용 중인 방 코드예요. 다른 코드로 다시 만들어 주세요.',
                              )
                            : String(error?.message || error),
                    error,
                });
            return false;
        }
        if (controller.signal.aborted || this.intentionalClose) {
            room.close();
            return false;
        }
        this.room = room;
        this.unsubscribers.push(
            room.subscribe((event) => this.handleRoomEvent(event)),
            room.transport.subscribe((packet) => {
                for (const listener of this.netcodeListeners) {
                    try {
                        listener(packet.slice());
                    } catch (error) {
                        this.onError(error);
                    }
                }
            }),
            room.transport.subscribeStatus(() => this.emitNetcodeStatus()),
            room.app.subscribe((bytes) => {
                if (this.intentionalClose) return;
                try {
                    const message = LobbyControlCodec.decodeRtcMessage(bytes);
                    if (message?.type === ONLINE_EXIT_KIND) {
                        if (this.matchNamespace) this.onOnlineExit?.();
                        return;
                    }
                    if (message?.type === GUEST_PROFILE_KIND) {
                        for (const listener of this.profileListeners) listener(message.packet);
                        return;
                    }
                    this.onMessage(message);
                } catch (error) {
                    this.onError(error);
                }
            }),
        );
        this.trace('signal.ready', { mode: this.signalMode });
        if (this.role === 'host') this.onPeerReady();
        return true;
    }
    handleRoomEvent(event) {
        if (this.intentionalClose) return;
        if (event.type === 'state') {
            this.trace('room.' + event.state, {
                reason: event.reason,
                generation: event.generation,
            });
            this.emitNetcodeStatus();
            if (event.state === 'open')
                this.onOpen({ reconnect: event.reconnect ?? event.generation > 1 });
            else if (event.state === 'interrupted')
                this.onClose({ recovering: true, reason: event.reason, forced: !!event.forced });
            else if (event.state === 'failed') this.handleFailure();
        } else if (event.type === 'version-mismatch') this.reportVersionMismatch(event);
        else if (event.type === 'error')
            this.onError({
                type: event.code || 'room-error',
                nonFatal: true,
                message: RallyLocale.t(
                    String(event.error?.message || event.message || event.code || '연결 오류'),
                ),
                error: event.error,
            });
    }
    handleFailure() {
        const reason = this.room?.failure?.reason;
        if (reason === 'version-mismatch') return; // already reported with both versions
        if (reason === 'timeout') {
            // A host keeps waiting for its guest; a guest that never found the room reports it.
            if (this.role === 'host') {
                this.room.reconnect({ reason: 'wait-for-guest' });
                return;
            }
            this.onError({ type: 'signal-timeout', message: 'signal-timeout' });
            return;
        }
        this.onClose({ recovering: false, reason: reason || 'failed' });
    }
    reportVersionMismatch(event) {
        const remote = typeof event.remote === 'string' ? event.remote : null,
            key = `${event.peerId}:${remote}`;
        if (this.lastVersionMismatchKey === key) return;
        this.lastVersionMismatchKey = key;
        this.trace('signal.version-mismatch', {
            expectedVersion: PRODUCT_VERSION,
            remoteVersion: remote,
            peer: event.peerId,
        });
        this.onError({
            type: 'version-mismatch',
            nonFatal: true,
            expectedVersion: PRODUCT_VERSION,
            remoteVersion: remote,
            message: RallyLocale.msg(
                '게임 버전이 달라요. 내 v{0} / 상대 {1}. 양쪽 모두 같은 최신 게임으로 새로고침하세요.',
                PRODUCT_VERSION,
                remote ?? RallyLocale.t('확인 불가'),
            ),
        });
    }

    isOpen() {
        return this.room?.state === 'open';
    }
    send(message) {
        if (!this.isOpen()) return false;
        let frame;
        try {
            frame = new Uint8Array(LobbyControlCodec.encodeRtcMessage(message));
        } catch (error) {
            this.onError(error);
            return false;
        }
        return this.room.app.send(frame);
    }

    exchangeProfile(profile) {
        return globalThis.RallyNetcode.exchangeGuestProfiles({
            profile,
            signal: this.openController?.signal,
            timeoutMs: GUEST_PROFILE_TIMEOUT_MS,
            send: (packet) => this.send({ type: GUEST_PROFILE_KIND, packet }),
            subscribe: (listener) => {
                this.profileListeners.add(listener);
                return () => this.profileListeners.delete(listener);
            },
        });
    }

    // Netcode packets ride the room's input/control channels; the same transport object survives reconnects.
    get netcodeState() {
        return this.room?.transport.state || 'closed';
    }
    get netcodeBufferedAmount() {
        return this.room?.transport.bufferedAmount || 0;
    }
    isNetcodeOpen() {
        return this.netcodeState === 'open';
    }
    sendNetcode(packet) {
        if (!(packet instanceof Uint8Array) || !this.room) return false;
        try {
            return this.room.transport.send(packet);
        } catch (error) {
            this.onError(error);
            return false;
        }
    }
    subscribeNetcode(listener) {
        if (typeof listener !== 'function') throw new TypeError('넷코드 수신 함수가 필요합니다.');
        this.netcodeListeners.add(listener);
        return () => this.netcodeListeners.delete(listener);
    }
    subscribeNetcodeStatus(listener) {
        if (typeof listener !== 'function') throw new TypeError('netcode status subscriber');
        this.netcodeStatusListeners.add(listener);
        return () => this.netcodeStatusListeners.delete(listener);
    }
    emitNetcodeStatus() {
        for (const listener of this.netcodeStatusListeners) {
            try {
                listener(this.netcodeState);
            } catch (error) {
                this.onError(error);
            }
        }
    }

    forceReconnect(reason = 'transport-stall') {
        return !!this.room?.reconnect({ reason });
    }
    // Manual recovery rebuilds the pairing: a fresh peer on both sides, then the host snapshot resyncs the match.
    prepareRecoveryHost(reason = 'manual-host-snapshot') {
        return this.role === 'host' && !!this.room?.reconnect({ reason, newPeer: true });
    }
    rebuildRecoveryGuest(reason = 'manual-host-snapshot') {
        return this.role === 'guest' && !!this.room?.reconnect({ reason, newPeer: true });
    }

    announceOnlineExit() {
        if (this.matchNamespace && !this.intentionalClose)
            this.onlineExitSent = this.send({ type: ONLINE_EXIT_KIND });
    }

    close() {
        if (this.intentionalClose) return;
        this.intentionalClose = true;
        const finish = () => {
            this.openController?.abort();
            this.room?.close();
        };
        for (const unsubscribe of this.unsubscribers.splice(0))
            try {
                unsubscribe();
            } catch {}
        if (this.onlineExitSent) setTimeout(finish, ONLINE_EXIT_FLUSH_MS);
        else finish();
        this.onOnlineExit = null;
        this.profileListeners.clear();
        this.netcodeListeners.clear();
        this.netcodeStatusListeners.clear();
    }
}

export { RoomTransport };
