import { PRODUCT_VERSION } from '../core/product-version.js';
import { msg, t } from '../i18n/locale.js';

const GAME_CODE = 'ssalkongpang';
const MATCHMAKING_URL = 'wss://bloom-matchmaking.dragonlake-bae.workers.dev/matchmaking';
const CONNECTION_TIMEOUT_MS = 25_000;
const COUNTDOWN_SECONDS = 3;
const SECOND_MS = 1000;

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
            searching: '상대 찾는 중…',
            connecting: '상대와 연결 중…',
            syncing: '게임 상태를 맞추는 중…',
            countdown: '곧 전투가 시작돼요!',
            failed: failure,
        };
        this.render({
            text: phase === 'countdown' ? msg('전투 시작까지 {0}초', countdown) : t(text[phase]),
            showVersus: phase === 'syncing' || phase === 'countdown',
            countdown: phase === 'countdown' ? countdown : 0,
            canSearch: phase === 'idle' || phase === 'failed',
            failed: phase === 'failed',
        });
    }

    release({ dispose = true } = {}) {
        const attempt = this.attempt;
        this.attempt = null;
        if (!attempt) return;
        clearTimeout(attempt.timer);
        attempt.controller.abort();
        if (dispose && attempt.session) this.dispose(attempt.session);
    }

    cancel() {
        this.release();
        this.update('idle');
    }

    fail(attempt, reason) {
        if (this.attempt !== attempt) return;
        this.release();
        this.failure = reason;
        this.update('failed');
    }

    async start() {
        if (this.attempt) return;
        const attempt = { controller: new AbortController(), until: 0 };
        this.attempt = attempt;
        this.update('searching');
        try {
            const invite = await this.findRoom({
                url: MATCHMAKING_URL,
                gameCode: GAME_CODE,
                version: PRODUCT_VERSION,
                signal: attempt.controller.signal,
            });
            if (this.attempt !== attempt) return;
            this.update('connecting');
            const failConnection = () =>
                this.fail(attempt, '상대와 연결하지 못했어요. 다시 찾아보세요.');
            attempt.timer = setTimeout(failConnection, CONNECTION_TIMEOUT_MS);
            this.join(invite, {
                attach: (session) => {
                    attempt.session = session;
                },
                syncing: () => {
                    if (this.attempt === attempt && this.phase === 'connecting')
                        this.update('syncing');
                },
                advance: (now, ready) => {
                    if (this.attempt !== attempt) return true;
                    if (!ready) {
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
            this.fail(
                attempt,
                error?.code === 'queue-timeout' || error?.code === 'client-timeout'
                    ? '지금은 상대가 없어요. 잠시 후 다시 찾아보세요.'
                    : error?.code === 'peer-left'
                      ? '상대가 먼저 나갔어요. 다시 찾아보세요.'
                      : '온라인 대전을 시작할 수 없어요. 잠시 후 다시 시도해 주세요.',
            );
        }
    }
}
