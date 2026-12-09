import { DurableObject } from 'cloudflare:workers';
import { createCloudflareMatchmakingAdapter } from '../../.cache/matchmaking/game-server-cloudflare.mjs';

const { MatchmakingPool, worker } = createCloudflareMatchmakingAdapter({
    durableObjectBase: DurableObject,
    binding: 'MATCHMAKING',
    origins: ['https://byh-playground.github.io'],
    games: ['ssalkongpang'],
});

export { MatchmakingPool };
export default worker;
