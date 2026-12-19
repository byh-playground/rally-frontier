import { DurableObject } from 'cloudflare:workers';
import { createCloudflareMatchmakingAdapter } from '../../.cache/matchmaking/game-server-cloudflare.mjs';
import { MATCHMAKING_GAMES, MATCHMAKING_PROTOCOL } from '../../src/net/matchmaking-config.js';

// GameKit's pinned adapter only accepts an exact origin. This token is internal to
// the Worker-to-Durable Object call, after checking the browser origin here.
const ADAPTER_ORIGIN = 'https://matchmaker.internal';
const QUEUE_PATH = '/matchmaking';
const STATUS_PATH = QUEUE_PATH + '/status';

function publicWebOrigin(value) {
    if (!value) return null;
    try {
        const origin = new URL(value);
        return ['https:', 'http:'].includes(origin.protocol) && origin.origin === value
            ? value
            : null;
    } catch {
        return null;
    }
}

async function servePublicQueue(request, env, pathname) {
    const origin = publicWebOrigin(request.headers.get('Origin'));
    if (!origin) return new Response('Origin not allowed', { status: 403 });

    const adapterRequest = new Request(request);
    adapterRequest.headers.set('Origin', ADAPTER_ORIGIN);
    adapterRequest.headers.delete('Cookie');
    adapterRequest.headers.delete('Authorization');

    const response = await worker.fetch(adapterRequest, env);
    // Return the 101 response directly: replacing it would drop the WebSocket.
    if (pathname !== STATUS_PATH || !response.headers.has('Access-Control-Allow-Origin'))
        return response;

    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', origin);
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

const { MatchmakingPool, worker } = createCloudflareMatchmakingAdapter({
    durableObjectBase: DurableObject,
    binding: 'MATCHMAKING',
    origins: [ADAPTER_ORIGIN],
    path: QUEUE_PATH,
    games: MATCHMAKING_GAMES,
});

export { MatchmakingPool };
export default {
    fetch(request, env) {
        const pathname = new URL(request.url).pathname;
        if (request.method === 'GET' && pathname === '/health') {
            return Response.json(
                {
                    protocol: MATCHMAKING_PROTOCOL,
                    available: Boolean(env.MATCHMAKING),
                    commit: env.BLOOM_RELAY_COMMIT,
                },
                { headers: { 'Cache-Control': 'no-store' } },
            );
        }
        if (pathname === QUEUE_PATH || pathname === STATUS_PATH)
            return servePublicQueue(request, env, pathname);
        return new Response('Not found', { status: 404 });
    },
};
