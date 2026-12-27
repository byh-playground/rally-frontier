import {
    BALANCE_HISTORY_EVERY_MS,
    BALANCE_HISTORY_MAX,
    BALANCE_SAMPLE_EVERY_MS,
} from '../definitions/world-rules.js';
export class SimulationTelemetry {
    static emptyPerformance() {
        return new SimulationPerformanceStats();
    }
    static emptyBalance() {
        return new MatchBalanceStats();
    }

    static snapshot(sim) {
        if (!sim) return null;
        const b = structuredClone(sim.balanceStats || SimulationTelemetry.emptyBalance());
        b.tick = sim.tick;
        b.seconds = sim.tick / sim.tps;
        b.averageArmy = [0, 1].map((side) => (b.samples ? b.armyTotal[side] / b.samples : 0));
        b.currentWallet = sim.wallet.slice();
        b.checksum = sim.checksum();
        return b;
    }
}
// Prototype methods do not become wire fields. Structured clone and exported JSON carry only timing rows.
export class TimingLedger {
    record(key, ms) {
        const row =
            this[key] ||
            (this[key] = { samples: 0, currentMs: 0, cumulativeMs: 0, ewmaMs: 0, maxMs: 0 });
        row.currentMs = Math.max(0, ms);
        row.cumulativeMs = (row.cumulativeMs || 0) + row.currentMs;
        row.ewmaMs = row.samples ? row.ewmaMs * 0.85 + row.currentMs * 0.15 : row.currentMs;
        row.maxMs = Math.max(row.maxMs, row.currentMs);
        row.samples++;
    }
}
export class SessionPerformance {
    #iceConnection;
    timings = new TimingLedger();
    lastPulseAt = null;
    icePending = false;
    iceRequestedAt = -1000;
    iceRttMs = null;
    iceFetchedAt = null;
    iceError = null;
    replacePublishedTimings(rows) {
        this.timings = Object.assign(new TimingLedger(), rows);
    }
    async sampleConnection(session) {
        const pc = session.transport?.room?.peerConnection,
            now = performance.now();
        if (this.#iceConnection !== pc) {
            this.#iceConnection = pc;
            this.iceRttMs = null;
            this.iceFetchedAt = null;
            this.iceError = null;
            this.iceRequestedAt = -1000;
        }
        if (
            !pc?.getStats ||
            this.icePending ||
            now - this.iceRequestedAt < 1000 ||
            session.disposed
        )
            return;
        this.iceRequestedAt = now;
        this.icePending = true;
        try {
            const report = await pc.getStats();
            if (session.disposed || session.transport?.room?.peerConnection !== pc) return;
            let pair = null;
            for (const row of report.values())
                if (row.type === 'transport' && row.selectedCandidatePairId)
                    pair = report.get(row.selectedCandidatePairId) || pair;
            if (!pair)
                for (const row of report.values())
                    if (
                        row.type === 'candidate-pair' &&
                        row.state === 'succeeded' &&
                        row.nominated
                    ) {
                        pair = row;
                        break;
                    }
            this.iceRttMs = Number.isFinite(pair?.currentRoundTripTime)
                ? pair.currentRoundTripTime * 1000
                : null;
            this.iceFetchedAt = performance.now();
            this.iceError = null;
        } catch (error) {
            if (!session.disposed && session.transport?.room?.peerConnection === pc) {
                this.iceRttMs = null;
                this.iceFetchedAt = performance.now();
                this.iceError = String(error.message || error);
            }
        } finally {
            this.icePending = false;
        }
    }
    pulse(session, now, options) {
        if (!session.sim || session.simEnded || session.simulationFatal)
            return session.advanceSimulation(now, options);
        const started = performance.now();
        if (this.lastPulseAt !== null) this.timings.record('pulseGap', started - this.lastPulseAt);
        this.lastPulseAt = started;
        try {
            return session.advanceSimulation(now, options);
        } finally {
            this.timings.record('pulse', performance.now() - started);
        }
    }
}

class SimulationPerformanceStats {
    constructor() {
        Object.assign(this, {
            sampleTick: 0,
            totalMs: 0,
            indexMs: 0,
            worldMs: 0,
            visionMs: 0,
            combatMs: 0,
            projectileMs: 0,
            collisionMs: 0,
            collisionSolveMs: 0,
            collisionOtherMs: 0,
            contactSurface: 0,
            contactPairs: 0,
            contactSkippedPairs: 0,
            contactGroups: 0,
            contactCasts: 0,
            contactSoftMoves: 0,
            contactHardMoves: 0,
            combatTargetPickMs: 0,
            combatTargetPickCalls: 0,
            combatOtherMs: 0,
            postMs: 0,
            snapshotMs: 0,
            snapshotCumulativeMs: 0,
            maxSnapshotMs: 0,
            snapshotSamples: 0,
            lastStepMs: 0,
            stepSamples: 0,
            stepCumulativeMs: 0,
            maxStepMs: 0,
            ewmaStepMs: 0,
            aliveUnits: 0,
            combatUnits: 0,
            projectiles: 0,
            peakAliveUnits: 0,
            peakBuildings: 0,
            peakProjectiles: 0,
            spatialQueries: 0,
            spatialCandidates: 0,
            targetQueries: 0,
            targetVisibilityRejects: 0,
            sideSpatialQueries: 0,
            visibilityChecks: 0,
            buildingCollisionCandidates: 0,
        });
    }
    recordStep(ms) {
        this.lastStepMs = ms;
        this.stepSamples = (this.stepSamples || 0) + 1;
        this.stepCumulativeMs = (this.stepCumulativeMs || 0) + ms;
        this.maxStepMs = Math.max(this.maxStepMs || 0, ms);
        this.ewmaStepMs = this.stepSamples > 1 ? this.ewmaStepMs * 0.8 + ms * 0.2 : ms;
    }
    recordSnapshot(ms) {
        this.snapshotMs = ms;
        this.snapshotCumulativeMs = (this.snapshotCumulativeMs || 0) + this.snapshotMs;
        this.maxSnapshotMs = Math.max(this.maxSnapshotMs, this.snapshotMs);
        this.snapshotSamples++;
    }
    recordSample(
        sim,
        c,
        aliveUnits,
        total,
        indexMs,
        worldMs,
        visionMs,
        combatMs,
        projectileMs,
        collisionMs,
        postMs,
    ) {
        this.sampleTick = sim.tick;
        this.totalMs = total;
        this.indexMs = indexMs;
        this.worldMs = worldMs;
        this.visionMs = visionMs;
        this.combatMs = combatMs;
        this.projectileMs = projectileMs;
        this.collisionMs = collisionMs;
        this.postMs = postMs;
        this.collisionSolveMs = c.collisionSolveMs;
        this.collisionOtherMs = Math.max(0, collisionMs - c.collisionSolveMs);
        for (const key of [
            'contactSurface',
            'contactPairs',
            'contactSkippedPairs',
            'contactGroups',
            'contactCasts',
            'contactSoftMoves',
            'contactHardMoves',
            'combatTargetPickMs',
            'combatTargetPickCalls',
        ])
            this[key] = c[key];
        this.combatOtherMs = Math.max(0, combatMs - c.combatTargetPickMs);
        this.aliveUnits = aliveUnits;
        this.projectiles = sim.projectiles.length;
        this.peakAliveUnits = Math.max(this.peakAliveUnits || 0, aliveUnits);
        this.peakBuildings = Math.max(this.peakBuildings || 0, sim.buildings.length);
        this.peakProjectiles = Math.max(this.peakProjectiles || 0, sim.projectiles.length);
        this.spatialQueries = c.spatialQueries;
        this.spatialCandidates = c.spatialCandidates;
        this.targetQueries = c.targetQueries;
        this.targetVisibilityRejects = c.targetVisibilityRejects;
        this.sideSpatialQueries = c.sideSpatialQueries;
        this.visibilityChecks = c.visibilityChecks;
        this.buildingCollisionCandidates = c.buildingCollisionCandidates || 0;
    }
}
class MatchBalanceStats {
    constructor() {
        Object.assign(this, {
            startedTick: 0,
            lastSampleTick: 0,
            firstCombatTick: null,
            firstCaptureTick: [null, null],
            captures: [0, 0],
            buildingLosses: [0, 0],
            outpostLosses: [0, 0],
            samples: 0,
            armyTotal: [0, 0],
            armyPeak: [0, 0],
            currentArmy: [0, 0],
            gameEndTick: null,
            winner: null,
            history: [],
        });
    }
    record(sim, winner) {
        // Events are presentation/runtime data, not exported authoritative state. Consume them
        // once here to build local match diagnostics without influencing any gameplay decision.
        for (const e of sim.events) {
            const side = Number(e?.side);
            if (e?.type === 'captureComplete' && (side === 0 || side === 1)) {
                this.captures[side]++;
                if (this.firstCaptureTick[side] == null) this.firstCaptureTick[side] = sim.tick;
            } else if (e?.type === 'buildingDeath' && (side === 0 || side === 1)) {
                this.buildingLosses[side]++;
                if (e.isOutpost) this.outpostLosses[side]++;
            } else if (
                e?.type === 'hit' &&
                (e.sourceSide === 0 || e.sourceSide === 1) &&
                (side === 0 || side === 1) &&
                e.sourceSide !== side &&
                this.firstCombatTick == null
            ) {
                this.firstCombatTick = sim.tick;
            }
        }

        if (winner && this.gameEndTick == null) {
            this.gameEndTick = sim.tick;
            this.winner = winner;
        }

        if (sim.tick % sim.time.ceilTicks(BALANCE_SAMPLE_EVERY_MS) !== 0) return;

        const army = [0, 0];
        for (const u of sim.units) if (u?.alive && (u.side === 0 || u.side === 1)) army[u.side]++;
        for (const side of [0, 1]) {
            this.currentArmy[side] = army[side];
            this.armyTotal[side] += army[side];
            this.armyPeak[side] = Math.max(this.armyPeak[side], army[side]);
        }
        this.samples++;
        this.lastSampleTick = sim.tick;

        if (sim.tick % sim.time.ceilTicks(BALANCE_HISTORY_EVERY_MS) === 0) {
            this.history.push({
                tick: sim.tick,
                tps: sim.tps,
                wallet: sim.wallet.slice(),
                army: army.slice(),
                captures: this.captures.slice(),
            });
            if (this.history.length > BALANCE_HISTORY_MAX)
                this.history.splice(0, this.history.length - BALANCE_HISTORY_MAX);
        }
    }
}
