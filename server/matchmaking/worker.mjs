import { DurableObject } from 'cloudflare:workers';
import { createCloudflareMatchmakingAdapter } from '../../.cache/matchmaking/game-server-cloudflare.mjs';
import {
    ONLINE_GAME_CODE,
    MATCHMAKING_ORIGIN,
    MATCHMAKING_PROTOCOL,
} from '../../src/net/matchmaking-config.js';

const { MatchmakingPool, worker } = createCloudflareMatchmakingAdapter({
    durableObjectBase: DurableObject,
    binding: 'MATCHMAKING',
    origins: [MATCHMAKING_ORIGIN],
    games: [ONLINE_GAME_CODE, 'numori'],
});

export { MatchmakingPool };
export default {
    fetch(request, env) {
        if (request.method === 'GET' && new URL(request.url).pathname === '/health') {
            return Response.json(
                {
                    protocol: MATCHMAKING_PROTOCOL,
                    available: Boolean(env.MATCHMAKING),
                    commit: env.BLOOM_RELAY_COMMIT,
                },
                { headers: { 'Cache-Control': 'no-store' } },
            );
        }
        return worker.fetch(request, env);
    },
};
