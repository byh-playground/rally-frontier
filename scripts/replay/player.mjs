import { installReplayPlayer } from '../../.cache/gamekit/replay.js';
import { PRODUCT_VERSION } from '../../src/core/product-version.js';
import { StrategySim } from '../../src/sim/strategy-sim.js';
import { ReplayPolicy } from '../../src/session/replay-recording.js';
import { RallyNetcode } from '../../src/core/gamekit.js';
import { draw, frame } from './view.mjs';

const actions = new Map([
    ['LAUNCH', '발사'],
    ['TOGGLE_HERO', '영웅 출격 전환'],
    ['UPGRADE_LAUNCH_RANGE', '사거리 강화'],
    ['MATCH_SURRENDER', '항복'],
]);

function timeline({ build, replay: r }) {
    ReplayPolicy.validateReplayPayload(r);
    if (
        !Number.isInteger(r.seed) ||
        r.seed < 0 ||
        r.seed > 0xffffffff ||
        build !== PRODUCT_VERSION ||
        r.mathVersion !== RallyNetcode.DETERMINISTIC_MATH_VERSION ||
        !Number.isSafeInteger(r.endTick) ||
        r.endTick < 1 ||
        r.endTick > 1000000 ||
        !Number.isInteger(r.tps) ||
        r.tps < 10 ||
        r.tps > 30 ||
        !Array.isArray(r.checks) ||
        r.checks.length < 2 ||
        r.checks[0].tick !== 0 ||
        r.checks.at(-1).tick !== r.endTick ||
        r.commands.length > 149998 ||
        typeof r.interrupted !== 'boolean' ||
        r.interrupted !== (r.reason === 'disconnect-timeout')
    )
        throw Error('range');
    const events = [{ tick: 0, time: 0, label: '경기 시작', action: false }];
    let previous = 0;
    for (const { tick, seq, actor, action } of r.commands) {
        if (
            !Number.isSafeInteger(tick) ||
            tick < 1 ||
            tick > r.endTick ||
            !Number.isSafeInteger(seq) ||
            seq <= previous ||
            !['host', 'guest'].includes(actor) ||
            !actions.has(action?.type)
        )
            throw Error('command');
        previous = seq;
        events.push({
            tick,
            time: tick / r.tps,
            action: true,
            label: (actor === 'host' ? '파랑' : '빨강') + ' · ' + actions.get(action.type),
        });
    }
    const seconds = r.endTick / r.tps;
    events.push({
        tick: r.endTick,
        time: seconds,
        action: false,
        label: r.interrupted
            ? '연결 종료 · 마지막 확정 지점'
            : r.winner === null
              ? '무승부'
              : r.winner === 'host'
                ? '파랑 승리'
                : '빨강 승리',
    });
    return { seconds, events, truncated: false };
}

function simulate({ replay: r }) {
    const sim = StrategySim.createForMatch({
        seed: r.seed,
        rules: r.rules,
        decks: r.decks,
        campaignUpgrades: r.campaignUpgrades,
    });
    try {
        if (sim.tps !== r.tps || sim.seed !== r.seed) throw Error('hash');
        let next = 0,
            check = 0,
            winner;
        const frames = [];
        // Keep at most 2401 samples. Re-simulate every tick regardless of presentation stride.
        const stride = Math.max(1, Math.ceil(r.endTick / 2400));
        for (let tick = 0; tick <= r.endTick; tick++) {
            if (tick) {
                while (r.commands[next]?.tick === tick) sim.queueCommand(r.commands[next++]);
                winner = sim.step({ maintenance: true });
                if (sim.tick !== tick || (winner && tick < r.endTick)) throw Error('hash');
            }
            if (r.checks[check]?.tick === tick) {
                const actual = ReplayPolicy.replayChecksumForState(sim.exportState());
                if (actual !== r.checks[check++].checksum) throw Error('hash');
            }
            if (tick % stride === 0 || tick === r.endTick) frames.push(frame(sim));
        }
        const reason =
            sim.netcodeMatchResult?.reason || (winner === 'draw' ? 'draw' : 'base-destroyed');
        if (
            next !== r.commands.length ||
            check !== r.checks.length ||
            (r.interrupted
                ? winner || r.winner !== null
                : !winner ||
                  (winner === 'draw' ? null : winner) !== r.winner ||
                  reason !== r.reason)
        )
            throw Error('hash');
        return {
            frames,
            stride,
            tps: r.tps,
            endTick: r.endTick,
            width: sim.world.width,
            height: sim.world.height,
            terrain: sim.mapDescriptor.terrain,
        };
    } finally {
        sim.dispose('world-replay');
    }
}
installReplayPlayer({
    timeline,
    simulate,
    draw,
    width: 1200,
    height: 880,
    legend: '쌀콩팡! · 파랑은 방장, 빨강은 상대 · 원은 병력, 네모는 건물, 노랑은 포탄',
});
