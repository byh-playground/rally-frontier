import { PRODUCT_VERSION } from '../core/product-version.js';
import { RallyLocale } from '../i18n/locale.js';
import { ONLINE_GAME_CODE, MATCHMAKING_URL } from './matchmaking-config.js';

export { ONLINE_GAME_CODE };
const QUEUE = { gameCode: ONLINE_GAME_CODE, version: PRODUCT_VERSION };
const CONNECTION_TIMEOUT_MS = 25_000;
const COUNTDOWN_SECONDS = 3;
const QUEUE_OPTIONS_MS = 15_000;
const PRESENCE_REFRESH_MS = 10_000;
const PRESENCE_TIMEOUT_MS = PRESENCE_REFRESH_MS / 2;
const SECOND_MS = 1000;
const PEER_LEFT = '상대가 먼저 나갔어요. 다시 찾아보세요.';

export class OnlineQueuePresence {
    constructor(render) {
        this.render = render;
    }

    setActive(active) {
        if (active === Boolean(this.controller)) return;
        if (!active) {
            clearTimeout(this.timer);
            this.controller.abort();
            this.controller = null;
            return;
        }
        this.controller = new AbortController();
        this.render('checking');
        void this.refresh(this.controller.signal);
    }

    async refresh(signal) {
        const url = new URL(MATCHMAKING_URL);
        url.protocol = 'https:';
        url.pathname += '/status';
        url.search = new URLSearchParams(QUEUE).toString();
        let status = 'unknown';
        try {
            const response = await fetch(url, {
                cache: 'no-store',
                signal: AbortSignal.any([signal, AbortSignal.timeout(PRESENCE_TIMEOUT_MS)]),
            });
            if (response.ok) {
                const { waiting } = await response.json();
                if (typeof waiting === 'boolean') status = waiting ? 'waiting' : 'empty';
            }
        } catch {
            // Unreachable is not an empty queue.
        }
        if (signal.aborted) return;
        this.render(status);
        this.timer = setTimeout(() => void this.refresh(signal), PRESENCE_REFRESH_MS);
    }
}

// The queue ends when it hands off an invite. Only the existing RoomTransport speaks to the peer.
export class OnlineMatchSearch {
    constructor({ findRoom, join, dispose, render }) {
        this.findRoom = findRoom;
        this.join = join;
        this.dispose = dispose;
        this.render = render;
        this.phase = 'idle';
    }

    update(phase, countdown = 0) {
        this.phase = phase;
        this.countdown = countdown;
        this.present();
    }

    present() {
        const { phase, countdown, failure } = this;
        const text = {
            idle: '방 코드 없이 다른 플레이어와 대전해요.',
            searching: this.attempt?.retried
                ? '상대가 나갔어요. 새 상대를 찾는 중…'
                : '상대 찾는 중…',
            waiting: '아직 상대를 찾고 있어요.',
            connecting: '상대와 연결 중…',
            syncing: '게임 상태를 맞추는 중…',
            countdown: '곧 전투가 시작돼요!',
            failed: failure,
        };
        this.render({
            text:
                phase === 'countdown'
                    ? RallyLocale.msg('전투 시작까지 {0}초', countdown)
                    : RallyLocale.t(text[phase]),
            opponentProfile: this.attempt?.opponentProfile ?? null,
            showVersus: phase === 'syncing' || phase === 'countdown',
            countdown: phase === 'countdown' ? countdown : 0,
            canSearch: phase === 'idle' || phase === 'failed',
            failed: phase === 'failed',
            showWait: phase === 'waiting',
            showAi: phase === 'waiting' || phase === 'failed',
        });
    }

    keepWaiting() {
        if (this.phase === 'waiting') this.update('searching');
    }

    release({ dispose = true, notifyPeer = false } = {}) {
        const attempt = this.attempt;
        this.attempt = null;
        if (!attempt) return;
        clearTimeout(attempt.timer);
        attempt.controller.abort();
        if (dispose && attempt.session) this.dispose(attempt.session, { notifyPeer });
    }

    cancel() {
        this.release({ notifyPeer: true });
        this.update('idle');
    }

    fail(attempt, reason) {
        if (this.attempt !== attempt) return;
        this.release();
        this.failure = reason;
        this.update('failed');
    }

    peerLeft(attempt) {
        if (this.attempt !== attempt) return;
        if (attempt.retried) {
            this.fail(attempt, PEER_LEFT);
            return;
        }
        this.release();
        void this.search(attempt.deck, true);
    }

    start(deck) {
        return this.search([...deck], false);
    }

    async search(deck, retried) {
        if (this.attempt) return;
        const attempt = { controller: new AbortController(), deck, retried, until: 0 };
        this.attempt = attempt;
        this.update('searching');
        attempt.timer = setTimeout(() => {
            if (this.attempt === attempt) this.update('waiting');
        }, QUEUE_OPTIONS_MS);
        try {
            const invite = await this.findRoom({
                url: MATCHMAKING_URL,
                ...QUEUE,
                signal: attempt.controller.signal,
            });
            if (this.attempt !== attempt) return;
            clearTimeout(attempt.timer);
            this.update('connecting');
            const failConnection = () =>
                this.fail(attempt, '상대와 연결하지 못했어요. 다시 찾아보세요.');
            attempt.timer = setTimeout(failConnection, CONNECTION_TIMEOUT_MS);
            this.join(invite, {
                deck: attempt.deck,
                peerLeft: () => this.peerLeft(attempt),
                attach: (session) => {
                    attempt.session = session;
                },
                syncing: () => {
                    if (this.attempt === attempt && this.phase === 'connecting')
                        this.update('syncing');
                },
                profilePending: () => {
                    if (this.attempt === attempt) attempt.profilePending = true;
                },
                profileReceived: (profile) => {
                    if (this.attempt !== attempt) return;
                    attempt.profilePending = false;
                    attempt.opponentProfile = profile;
                    this.present();
                },
                advance: (now, ready) => {
                    if (this.attempt !== attempt) return false;
                    if (!ready || attempt.profilePending) {
                        attempt.until = 0;
                        if (this.phase !== 'syncing') this.update('syncing');
                        return false;
                    }
                    attempt.until ||= now + COUNTDOWN_SECONDS * SECOND_MS;
                    const seconds = Math.ceil((attempt.until - now) / SECOND_MS);
                    if (seconds <= 0) return true;
                    if (this.phase !== 'countdown' || this.countdown !== seconds)
                        this.update('countdown', seconds);
                    return false;
                },
                started: () => {
                    if (this.attempt === attempt) this.release({ dispose: false });
                },
                failed: failConnection,
            });
        } catch (error) {
            if (error?.code === 'peer-left') {
                this.peerLeft(attempt);
                return;
            }
            this.fail(
                attempt,
                error?.code === 'queue-timeout' || error?.code === 'client-timeout'
                    ? '지금은 상대가 없어요. 잠시 후 다시 찾아보세요.'
                    : '온라인 대전을 시작할 수 없어요. 잠시 후 다시 시도해 주세요.',
            );
        }
    }
}
