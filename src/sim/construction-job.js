// One worker's authoritative approach/strike/recovery cycle. The world decides contact and funding.
export class ConstructionJob {
    constructor(state) {
        Object.assign(this, state);
    }
    static start(targetId, tick, nextHitTick) {
        return new ConstructionJob({
            targetId,
            phase: 'approach',
            phaseStartedAtTick: tick,
            phaseEndsAtTick: null,
            cycleStartedAtTick: null,
            nextHitTick,
            lastHitTick: null,
        });
    }
    enter(phase, start, end = null) {
        this.phase = phase;
        this.phaseStartedAtTick = start;
        this.phaseEndsAtTick = end;
    }
    reset(phase, tick, nextHitTick = null) {
        this.cycleStartedAtTick = null;
        this.nextHitTick = nextHitTick;
        this.enter(phase, tick);
    }
    retreatTo(x, y) {
        this.retreatX = x;
        this.retreatY = y;
    }
    resumeAt(tick) {
        this.nextHitTick = tick;
    }
    beginCycle(tick) {
        this.cycleStartedAtTick = tick;
    }
    attemptStrike(fx, fy, tick) {
        this.strikeFromFx = fx;
        this.strikeFromFy = fy;
        this.strikeAttemptTick = tick;
    }
    creditHit(tick, next) {
        this.lastHitTick = tick;
        this.cycleStartedAtTick = tick;
        this.nextHitTick = next;
    }
}
