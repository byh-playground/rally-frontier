import { DurableObject } from 'cloudflare:workers';
import { createCloudflareGroupMatchmakingAdapter } from '../../.cache/matchmaking/group-game-server-cloudflare.mjs';
import { GROUP_PATH, GROUP_ORIGIN, GROUP_PROFILES } from './group-config.mjs';
import { createCloudflareMatchmakingAdapter } from '../../.cache/matchmaking/game-server-cloudflare.mjs';
import {
    MATCHMAKING_GAMES,
    MATCHMAKING_ORIGIN,
    MATCHMAKING_PROTOCOL,
} from '../../src/net/matchmaking-config.js';

// GameKit's pinned adapter only accepts an exact origin. This token is internal to
// the Worker-to-Durable Object call, after checking the browser origin here.
const ADAPTER_ORIGIN = 'https://matchmaker.internal';
const QUEUE_PATH = '/matchmaking';
const STATUS_PATH = QUEUE_PATH + '/status';
const EMBED_HOST_SUFFIXES = ['.opengamesandbox.com', '.itch.zone'];
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;

class PublicMatchmakingEndpoint {
    constructor(adapter) {
        this.adapter = adapter;
    }
    static publicWebOrigin(value) {
        if (!value) return null;
        try {
            const origin = new URL(value);
            if (origin.protocol !== 'https:' || origin.port || origin.origin !== value) return null;
            if (value === MATCHMAKING_ORIGIN) return value;
            const hostname = origin.hostname;
            if (!hostname.split('.').every((label) => HOST_LABEL.test(label))) return null;
            return EMBED_HOST_SUFFIXES.some(
                (suffix) => hostname.length > suffix.length && hostname.endsWith(suffix),
            )
                ? value
                : null;
        } catch {
            return null;
        }
    }

    async servePublicQueue(request, env, pathname) {
        const origin = PublicMatchmakingEndpoint.publicWebOrigin(request.headers.get('Origin'));
        if (!origin) return new Response('Origin not allowed', { status: 403 });

        const adapterRequest = new Request(request);
        adapterRequest.headers.set('Origin', ADAPTER_ORIGIN);
        adapterRequest.headers.delete('Cookie');
        adapterRequest.headers.delete('Authorization');

        const response = await this.adapter.fetch(adapterRequest, env);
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
            return this.servePublicQueue(request, env, pathname);
        return new Response('Not found', { status: 404 });
    }
}

const { MatchmakingPool, worker } = createCloudflareMatchmakingAdapter({
    durableObjectBase: DurableObject,
    binding: 'MATCHMAKING',
    origins: [ADAPTER_ORIGIN],
    path: QUEUE_PATH,
    games: MATCHMAKING_GAMES,
});

const { GroupMatchmakingPool, worker: groupWorker } = createCloudflareGroupMatchmakingAdapter({
    durableObjectBase: DurableObject,
    binding: 'GROUP_MATCHMAKING',
    origins: [GROUP_ORIGIN],
    path: GROUP_PATH,
    profiles: GROUP_PROFILES,
});

export { MatchmakingPool, GroupMatchmakingPool };

const endpoint = new PublicMatchmakingEndpoint(worker);
export default {
    fetch(request, env) {
        const path = new URL(request.url).pathname;
        if (path === GROUP_PATH || path === GROUP_PATH + '/status') {
            const admission = new Request(request);
            admission.headers.delete('Cookie');
            admission.headers.delete('Authorization');
            return groupWorker.fetch(admission, env);
        }
        return endpoint.fetch(request, env);
    },
};
