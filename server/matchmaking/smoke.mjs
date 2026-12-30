import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { GROUP_ORIGIN } from './group-config.mjs';
import { GroupQueueProbe } from './group-smoke.mjs';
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

class PublicQueueProbe {
    constructor(url) {
        this.url = url;
    }
    async verify(gameCode) {
        const { url } = this;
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

        const embedOrigins = ['https://future.opengamesandbox.com', 'https://future.itch.zone'];
        const status = new URL(url);
        status.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
        status.pathname += '/status';
        status.search = new URLSearchParams({
            gameCode: queue.gameCode,
            version: queue.version,
            mode: 'default',
        }).toString();

        for (const origin of [MATCHMAKING_ORIGIN, ...embedOrigins]) {
            const response = await fetch(status, { headers: { Origin: origin } });
            assert.equal(response.status, 200);
            assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
            assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
            assert.equal(response.headers.get('Vary'), 'Origin');
            assert.equal(response.headers.get('Cache-Control'), 'no-store');
        }
        for (const origin of [
            null,
            'null',
            GROUP_ORIGIN,
            'https://example.com',
            'https://opengamesandbox.com',
            'https://itch.zone',
            'https://future-opengamesandbox.com',
            'https://future.itch.zone.example.com',
            'https://future..itch.zone',
            'https://future.itch.zone:8443',
            'http://future.itch.zone',
            'https://future.itch.zone/path',
        ]) {
            const response = await fetch(status, { headers: origin ? { Origin: origin } : {} });
            assert.equal(response.status, 403);
            assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
        }

        // Status is a credential-free simple GET; no preflight contract is introduced.
        assert.equal(
            (await fetch(status, { method: 'OPTIONS', headers: { Origin: embedOrigins[0] } }))
                .status,
            405,
        );
        await new Promise((resolve, reject) => {
            const ws = new WebSocket(url, { origin: 'null', handshakeTimeout: 5000 });
            ws.once('open', () => {
                ws.close();
                reject(new Error('Opaque websocket origin unexpectedly connected'));
            });
            // Let ws abort its handshake itself rather than taking ownership of the HTTP socket.
            ws.once('error', (error) => {
                if (error.message === 'Unexpected server response: 403') resolve();
                else reject(error);
            });
        });

        const [a, b] = await Promise.all(
            embedOrigins.map((origin) =>
                findOneToOneRoom({
                    ...queue,
                    WebSocketImpl: class extends WebSocket {
                        constructor(endpoint) {
                            super(endpoint, { origin });
                        }
                    },
                }),
            ),
        );
        assert.equal(a.matchId, b.matchId);
        assert.equal(a.room, b.room);
        assert.deepEqual([a.role, b.role].sort(), ['host', 'join']);
        assert.equal(await checkOneToOneQueue(queue), 'empty');
        console.log('Matchmaking passed:', gameCode, 'presence, cancellation, pairing and release');
    }
}
const probe = new PublicQueueProbe(url);
for (const gameCode of MATCHMAKING_GAMES) await probe.verify(gameCode);
await new GroupQueueProbe(url).verify(MATCHMAKING_ORIGIN);
