import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { findGroupRoom } from '../../.cache/matchmaking/group-transport.mjs';
import { GROUP_ORIGIN, GROUP_PATH, GROUP_PROFILES } from './group-config.mjs';

class GroupSocket extends WebSocket {
    constructor(url) {
        super(url, { origin: GROUP_ORIGIN, handshakeTimeout: 10000 });
    }
}

// Match a real group in a unique version. No game room is opened by this probe.
export class GroupQueueProbe {
    constructor(base) {
        this.url = new URL(GROUP_PATH, base);
    }

    async verify(duelOrigin) {
        const { gameCode, mode, capacity, countdownMs } = GROUP_PROFILES.find(
            (p) => p.gameCode === 'comon',
        );
        const queue = { gameCode, mode, version: 'ci-' + crypto.randomUUID() };
        const status = new URL(this.url);
        status.protocol = status.protocol === 'wss:' ? 'https:' : 'http:';
        status.pathname += '/status';
        status.search = new URLSearchParams(queue);
        const cancel = new AbortController();
        const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(30000)]);
        const get = (origin) => fetch(status, { headers: { Origin: origin }, signal });
        const count = async (n) => {
            const response = await get(GROUP_ORIGIN);
            assert.equal(response.status, 200);
            assert.equal(response.headers.get('Access-Control-Allow-Origin'), GROUP_ORIGIN);
            assert.equal(response.headers.get('Cache-Control'), 'no-store');
            assert.deepEqual(await response.json(), { waiting: n > 0, count: n, capacity });
        };
        const clients = [];
        const ready = Promise.withResolvers();
        const playerCount = capacity - 1;
        try {
            assert.equal((await get(duelOrigin)).status, 403);
            await count(0);
            // Wait for each arrival before adding the next to fix FIFO order.
            for (let seat = 0; seat < playerCount; seat++) {
                const joined = Promise.withResolvers();
                clients.push(
                    findGroupRoom({
                        ...queue,
                        signal,
                        url: this.url.href,
                        WebSocketImpl: GroupSocket,
                        onWaiting(offer) {
                            if (seat === 0 && offer?.count === playerCount) ready.resolve(offer);
                            if (offer?.count === seat + 1) joined.resolve(offer);
                        },
                    }),
                );
                const offer = await Promise.race([joined.promise, ...clients]);
                assert.equal(offer.leader, seat === 0);
                assert.equal(offer.canFill, seat === 0);
            }
            await count(playerCount);
            const leader = await Promise.race([ready.promise, ...clients]);
            assert.ok(leader.fill());
            const matches = await Promise.all(clients);
            const { matchId, room, namespace } = matches[0];
            assert.match(room, /^[0-9]{4}$/);
            assert.ok(matchId && namespace);
            for (const [seat, match] of matches.entries()) {
                assert.equal(match.playerCount, playerCount);
                assert.equal(match.capacity, capacity);
                assert.equal(match.countdownMs, countdownMs);
                assert.equal(match.role, seat === 0 ? 'host' : 'join');
                assert.equal(match.matchId, matchId);
                assert.equal(match.namespace, namespace);
                assert.equal(match.room, room);
            }
            await count(0);
            console.log(
                'Group matchmaking passed:',
                gameCode,
                'leader, fill, shared invite and handoff',
            );
        } finally {
            cancel.abort();
            await Promise.allSettled(clients);
        }
    }
}
