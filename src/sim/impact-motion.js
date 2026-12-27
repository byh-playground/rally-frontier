import { FP } from '../core/config.js';
import { LaunchImpactRules } from '../definitions/launch-impact-rules.js';
// A unit HAS-A transient authoritative impact. Snapshot/readers keep the original plain record.
export class ImpactMotion {
    constructor(state) {
        Object.assign(this, state);
    }
    static atRest(unit, tick, initialHeightFP = 0) {
        return new ImpactMotion({
            kind: 'knockback',
            startTick: tick,
            endTick: tick,
            recoverUntilTick: tick,
            heightFP: Math.max(0, Math.round(initialHeightFP)),
            vzFP: 0,
            vxFP: 0,
            vyFP: 0,
            remainderX: 0,
            remainderY: 0,
            remainderZ: 0,
            originX: unit.x,
            originY: unit.y,
            sourceId: null,
        });
    }
    pushHorizontal(x, y) {
        this.vxFP += x;
        this.vyFP += y;
    }
    lift(z) {
        this.vzFP += z;
    }
    driveRoll(x, y) {
        this.vxFP = x;
        this.vyFP = y;
        this.kind = 'roll';
    }
    acceptContact(x, y, rx, ry) {
        this.vxFP = x;
        this.vyFP = y;
        this.remainderX = rx;
        this.remainderY = ry;
    }
    applyDrag(factor) {
        this.vxFP = Math.trunc(this.vxFP * factor);
        this.vyFP = Math.trunc(this.vyFP * factor);
        return this.vxFP === 0 && this.vyFP === 0 && this.vzFP === 0 && this.heightFP === 0;
    }
    shove(sim, sourceId, originX, originY) {
        Object.assign(this, {
            kind: 'shove',
            sourceId,
            originX,
            originY,
            startTick: sim.tick,
            endTick: sim.tick,
            recoverUntilTick: sim.tick,
        });
    }
    beginRecovery(sim, kind, sourceId, originX, originY, flightSeconds) {
        this.kind = kind;
        this.sourceId = sourceId;
        this.originX = originX;
        this.originY = originY;
        this.startTick = sim.tick;
        this.endTick =
            sim.tick + sim.time.ceilTicks(Math.max(250, Math.round(flightSeconds * 1000)));
        this.recoverUntilTick = this.endTick + sim.time.ceilTicks(LaunchImpactRules.recoveryMs);
    }
    integrateVertical(sim) {
        let landed = false;
        const flying = this.heightFP > 0 || this.vzFP > 0;
        if (flying) {
            const numerator = this.vzFP + (this.remainderZ || 0),
                step = Math.trunc(numerator / sim.tps);
            this.remainderZ = numerator - step * sim.tps;
            this.heightFP = Math.max(0, this.heightFP + step);
            this.vzFP -= Math.round((LaunchImpactRules.gravity * FP) / sim.tps);
            if (this.heightFP === 0 && this.vzFP < 0) {
                this.vzFP = 0;
                this.remainderZ = 0;
                this.endTick = sim.tick;
                this.recoverUntilTick = sim.tick + sim.time.ceilTicks(LaunchImpactRules.recoveryMs);
                landed = true;
            }
        }
        if (this.heightFP === 0 && this.vzFP < 0) {
            this.vzFP = 0;
            this.remainderZ = 0;
        }
        return landed;
    }
}
