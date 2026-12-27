import { StrategySim } from '../src/sim/strategy-sim.js';
import { ReplayPolicy } from '../src/session/replay-recording.js';
import { GameRuleDefinition } from '../src/core/game-rules.js';
// Real sim and rollback; no render, random clock or external replay fixture.
globalThis.runCapabilityMatchups = () => {
    const rules = { ...GameRuleDefinition.resolve({ presetId: 'wind-ravines' }), roundNumber: 1 };
    const pairs = [
        ['sticky-rice', 'millet'],
        ['peanut', 'sticky-rice'],
        ['redbean', 'popcorn'],
        ['dandelion', 'chili'],
        ['chili', 'cotton'],
        ['sunflower-seed', 'acorn'],
        ['watermelon', 'banana'],
        ['melon', 'grape'],
        ['pine-nut', 'ginkgo'],
        ['plum', 'walnut'],
        ['chestnut', 'buckwheat'],
        ['sesame', 'rice'],
        ['potato', 'black-bean'],
        ['corn', 'pea'],
    ];
    const rows = [];
    for (let i = 0; i < pairs.length; i++) {
        const [a, b] = pairs[i],
            opts = {
                seed: 135 + i,
                rules,
                decks: [
                    ['watermelon', 'rice'],
                    ['banana', 'pea'],
                ],
            };
        const sim = StrategySim.createForMatch(opts);
        let restored;
        const record = (s) => ({
            hash: ReplayPolicy.replayChecksumForState(s.exportState()),
            events: s.events.map((e) => [e.type, e.sourceId, e.targetId]),
            states: s.units
                .filter((u) => u.type === a || u.type === b)
                .map((u) => [
                    u.type,
                    u.hp,
                    u.contactAttack?.phase,
                    u.stickyCling?.buildingId,
                    u.flight?.phase,
                    u.leapAttack?.phase,
                    u.sustain?.ticks,
                    u.sustain?.uses,
                ]),
        });
        try {
            sim.spawnUnit(0, a, 1400, 2800);
            sim.spawnUnit(1, b, 1430, 2800);
            sim.spawnUnit(0, 'rice', 1415, 2810);
            sim.spawnUnit(1, 'rice', 1425, 2810);
            const samples = [];
            for (let tick = 1; tick <= 46; tick++) {
                sim.step({ maintenance: true });
                if (restored) {
                    restored.step({ maintenance: true });
                    const a = record(sim),
                        b = record(restored);
                    if (JSON.stringify(a) !== JSON.stringify(b))
                        throw Error('restored diverged ' + i + '/' + tick);
                }
                samples.push(record(sim));
                if (tick === 14) {
                    restored = StrategySim.createForMatch(opts);
                    restored.importState(sim.exportState(), { rollback: true });
                }
            }
            rows.push(samples);
        } finally {
            sim.dispose?.();
            restored?.dispose?.();
        }
    }
    return rows;
};
