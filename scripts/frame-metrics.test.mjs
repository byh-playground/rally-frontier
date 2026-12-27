import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SimulationTelemetry } from '../src/diagnostics/simulation-stats.js';
import { RenderFrameStats } from '../src/diagnostics/render-frame-stats.js';
test('owned timing and balance ledgers retain independent plain publishable rows', () => {
    const perf = SimulationTelemetry.emptyPerformance();
    perf.recordStep(4);
    perf.recordStep(8);
    perf.recordSnapshot(3);
    perf.recordSnapshot(2);
    assert.deepEqual(
        [
            perf.stepSamples,
            perf.stepCumulativeMs,
            perf.maxStepMs,
            perf.ewmaStepMs,
            perf.snapshotSamples,
            perf.snapshotCumulativeMs,
            perf.maxSnapshotMs,
        ],
        [2, 12, 8, 4 * 0.8 + 8 * 0.2, 2, 5, 3],
    );
    const balance = SimulationTelemetry.emptyBalance(),
        sim = {
            tick: 9,
            tps: 30,
            events: [
                { type: 'captureComplete', side: 1 },
                { type: 'hit', side: 0, sourceSide: 1 },
            ],
            units: [
                { alive: true, side: 0 },
                { alive: false, side: 1 },
            ],
            wallet: [3, 7],
            time: { ceilTicks: () => 3 },
        };
    balance.record(sim, 'guest');
    const snap = structuredClone(balance);
    assert.deepEqual(
        [snap.firstCombatTick, snap.captures, snap.armyTotal, snap.history[0].wallet, snap.winner],
        [9, [0, 1], [1, 0], [3, 7], 'guest'],
    );
    assert.equal(snap.record, undefined);
    assert.notEqual(balance.history, snap.history);
    const frame = new RenderFrameStats();
    frame.beginFrame();
    frame.recordUpload(2, 32);
    frame.recordGrowth(3);
    frame.recordDraws(4);
    frame.recordSort(5, 8);
    frame.endFrame(performance.now(), []);
    assert.deepEqual(
        [
            frame.drawCalls,
            frame.bufferUploadBytes,
            frame.vertexBufferGrows,
            frame.cpuDepthSortMs,
            frame.visibleSprites,
            frame.frames,
        ],
        [6, 32, 3, 5, 8, 1],
    );
    frame.beginFrame();
    assert.deepEqual([frame.drawCalls, frame.bufferUploadBytes, frame.cpuDepthSortMs], [0, 0, 0]);
});
