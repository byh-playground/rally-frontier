import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { checkOneToOneQueue, findOneToOneRoom } from '../../.cache/matchmaking/transport.mjs';
import {
    MATCHMAKING_GAMES,
    MATCHMAKING_ORIGIN,
    MATCHMAKING_URL,
} from '../../src/net/matchmaking-config.js';

const health = new URL(process.env.RELAY_HEALTH_URL);
const local = ['127.0.0.1', 'localhost'].includes(health.hostname);
assert.equal(health.pathname, '/health');
assert.ok(
    local || health.href === new URL('/health', MATCHMAKING_URL.replace('wss:', 'https:')).href,
);
const url = new URL(MATCHMAKING_URL);
if (local) {
    url.host = health.host;
    if (health.protocol === 'http:') url.protocol = 'ws:';
}

async function verifyQueue(gameCode) {
    // Non-product version isolates this run from real players and concurrent deployments.
    const queue = {
        url: url.href,
        gameCode,
        version: 'ci-' + crypto.randomUUID(),
        WebSocketImpl: class extends WebSocket {
            constructor(endpoint) {
                super(endpoint, { origin: MATCHMAKING_ORIGIN });
            }
        },
        fetchImpl: (endpoint, options) =>
            fetch(endpoint, {
                ...options,
                headers: { Origin: MATCHMAKING_ORIGIN },
            }),
        waitTimeoutMs: 15000,
        signal: AbortSignal.timeout(30000),
    };

    assert.equal(await checkOneToOneQueue(queue), 'empty');
    const cancel = new AbortController();
    const queued = Promise.withResolvers();
    const search = findOneToOneRoom({
        ...queue,
        signal: AbortSignal.any([cancel.signal, queue.signal]),
        onQueued: queued.resolve,
    });
    try {
        await Promise.race([queued.promise, search]);
        assert.equal(await checkOneToOneQueue(queue), 'waiting');
    } finally {
        cancel.abort();
        await assert.rejects(search, { code: 'cancelled' });
    }
    for (let attempt = 0; attempt < 10; attempt++) {
        const state = await checkOneToOneQueue(queue);
        if (state === 'empty') break;
        assert.equal(state, 'waiting');
        if (attempt === 9) throw Error('Cancelled search stayed in queue');
        await delay(200);
    }

    const [a, b] = await Promise.all([findOneToOneRoom(queue), findOneToOneRoom(queue)]);
    assert.equal(a.matchId, b.matchId);
    assert.equal(a.room, b.room);
    assert.deepEqual([a.role, b.role].sort(), ['host', 'join']);
    assert.equal(await checkOneToOneQueue(queue), 'empty');
    console.log('Matchmaking passed:', gameCode, 'presence, cancellation, pairing and release');
}

for (const gameCode of MATCHMAKING_GAMES) await verifyQueue(gameCode);
