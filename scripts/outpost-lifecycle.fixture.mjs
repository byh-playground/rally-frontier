import { StrategySim } from '../src/sim/strategy-sim.js';
import { GameRuleDefinition } from '../src/core/game-rules.js';
import { OutpostHarvest } from '../src/sim/outpost-harvest.js';
import { ReplayPolicy } from '../src/session/replay-recording.js';
globalThis.outpostTrace = () => {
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
    try {
        const cp = sim.capturePoints.find((p) => p.owner == null && !p.outpostId),
            b = sim.spawnOutpost(cp, 0);
        sim.completeConstruction(b);
        if (!OutpostHarvest.sprout(sim, cp)) throw Error('No crop');
        const pickup = cp.harvest.pickups[0],
            worker = sim.spawnUnit(0, 'rice', pickup.x, pickup.y);
        OutpostHarvest.assign(cp, [worker], new Set());
        if (!worker.harvestJob) throw Error('No harvester');
        const rows = [];
        const trace = (s) =>
            JSON.stringify([
                ReplayPolicy.replayChecksumForState(s.exportState()),
                s.capturePoints.find((p) => p.id === cp.id),
                s.units.find((u) => u.id === worker.id)?.harvestJob,
                s.events,
            ]);
        for (let t = 0; t < 60; t++) {
            for (const s of [sim, restored].filter(Boolean)) {
                const site = s.capturePoints.find((p) => p.id === cp.id);
                if (t === 43) OutpostHarvest.release(s, site);
                if (t === 44) s.completeConstruction(s.buildingById.get(site.outpostId));
                s.step({ maintenance: true });
            }
            const original = trace(sim);
            rows.push(original);
            if (restored && trace(restored) !== original)
                throw Error('restored harvest diverged at ' + t);
            if (t === 6) {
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
