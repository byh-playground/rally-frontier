import { FP } from '../core/config.js';
// A fired round survives its source. Only enumerable flat fields cross the replay/Worker boundary.
class UnitShot {
    constructor(data) {
        Object.assign(this, data);
    }
    transferSourceSide(side) {
        this.side = side;
    }
}
export class ThornShot extends UnitShot {
    advanceTo(position) {
        this.x = position.x;
        this.y = position.y;
        this.zFP = position.zFP;
    }
    applyHeavyUpgrade(spec) {
        this.radius *= spec.radiusScale;
        this.damage = Math.floor(this.damage * spec.damageScale);
        this.heavy = spec.radiusScale;
    }
}
export class LobShot extends UnitShot {
    armFuse(sim, spec, elapsed) {
        if (this.landedAtTick !== null) return false;
        this.landedAtTick = sim.tick;
        this.landedAtSubtick = Math.max(0, Math.min(1000000, Math.round(elapsed * 1000000)));
        this.explodeTick = sim.tick + sim.time.ceilTicks(spec.fuseMs);
        return true;
    }
    acceptSupport() {
        this.grounded = true;
    }
    leaveSupport() {
        this.grounded = false;
    }
    settleVertically() {
        this.vzFP = 0;
        this.grounded = true;
    }
    clearLauncher() {
        this.clearedSource = true;
    }
    expire() {
        this.expired = true;
    }
    freezeHorizontal() {
        this.vxFP = this.vyFP = 0;
    }
    resolveVelocity(vx, vy, vz) {
        this.vxFP = Math.round(vx * FP);
        this.vyFP = Math.round(vy * FP);
        this.vzFP = Math.round(vz * FP);
    }
    separateAlong(nx, ny) {
        this.x = Math.round((this.x + nx / FP) * FP) / FP;
        this.y = Math.round((this.y + ny / FP) * FP) / FP;
    }
    separateHeight(nz) {
        this.zFP += Math.round(nz);
    }
    retainFloorHeight(heightFP) {
        this.zFP = Math.max(this.zFP, heightFP);
    }
    placeResolved(point) {
        this.x = Math.round(point.x * FP) / FP;
        this.y = Math.round(point.y * FP) / FP;
    }
    slideAlong(surface, n) {
        this.vxFP = Math.round((this.vxFP / FP - n * surface.nx) * FP);
        this.vyFP = Math.round((this.vyFP / FP - n * surface.ny) * FP);
    }
    freezeContactMass() {
        this.spec = { ...this.spec, mass: Infinity };
    }
    restoreContactSpec(spec) {
        this.spec = spec;
    }
    finishOnFloor(floor, sim) {
        if (this.zFP / FP > floor + 1 / FP) this.grounded = false;
        else {
            this.zFP = Math.round(floor * FP);
            const drag = Math.max(0, 1 - this.spec.groundFriction / sim.tps);
            this.vxFP = Math.round(this.vxFP * drag);
            this.vyFP = Math.round(this.vyFP * drag);
        }
    }
    advance(dt) {
        const gravity = this.grounded ? 0 : this.spec.gravity;
        const quantum = 10000;
        const advance = (value, remainder) => {
            const whole = Math.trunc(value + (remainder || 0) / quantum);
            return [whole, Math.round((value + (remainder || 0) / quantum - whole) * quantum)];
        };
        let dx, dy, dz, dv;
        [dx, this.remainderX] = advance(this.vxFP * dt, this.remainderX);
        [dy, this.remainderY] = advance(this.vyFP * dt, this.remainderY);
        [dz, this.remainderZ] = advance(
            this.vzFP * dt - (gravity * FP * dt * dt) / 2,
            this.remainderZ,
        );
        [dv, this.remainderVz] = advance(-gravity * FP * dt, this.remainderVz);
        this.x = Math.round(this.x * FP + dx) / FP;
        this.y = Math.round(this.y * FP + dy) / FP;
        this.zFP += dz;
        this.vzFP += dv;
    }
}
