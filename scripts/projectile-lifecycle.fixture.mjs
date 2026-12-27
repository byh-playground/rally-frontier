import { StrategySim } from '../src/sim/strategy-sim.js';
import { ReplayPolicy } from '../src/session/replay-recording.js';
import { GameRuleDefinition } from '../src/core/game-rules.js';
import { UnitDefinition } from '../src/definitions/units.js';
import { UnitLobAttack } from '../src/sim/capabilities/unit-lob-attack.js';
import { UnitThornAttack } from '../src/sim/capabilities/unit-thorn-attack.js';
globalThis.projectileTrace = () => {
    const options = {
        seed: 713,
        rules: { ...GameRuleDefinition.resolve({ presetId: 'wind-ravines' }), roundNumber: 1 },
        decks: [
            ['rice', 'corn'],
            ['pea', 'chestnut'],
        ],
    };
    const sim = StrategySim.createForMatch(options);
    let restored;
    const rows = [];
    try {
        const corn = sim.spawnUnit(0, 'corn', 1400, 2800),
            thorn = sim.spawnUnit(1, 'chestnut', 1450, 2800);
        UnitLobAttack.launch(sim, corn, thorn, UnitDefinition.get('corn').lobAttack, 22);
        UnitThornAttack.launch(sim, thorn, corn, false, {
            ...UnitDefinition.get('chestnut').thornAttack,
            damage: 14,
        });
        const trace = (s) => [
            ReplayPolicy.replayChecksumForState(s.exportState()),
            s.events,
            s.unitLobProjectiles,
            s.unitThornProjectiles,
        ];
        for (let tick = 0; tick < 42; tick++) {
            sim.step({ maintenance: true });
            const row = JSON.stringify(trace(sim));
            rows.push(row);
            if (restored) {
                restored.step({ maintenance: true });
                if (row !== JSON.stringify(trace(restored)))
                    throw Error('restored divergences at ' + tick);
            }
            if (tick === 1) {
                if (!sim.unitLobProjectiles.length) throw Error('missing active lob');
                restored = StrategySim.createForMatch(options);
                restored.importState(sim.exportState(), { rollback: true });
            }
        }
        return rows;
    } finally {
        sim.dispose?.();
        restored?.dispose?.();
    }
};
