export class SoldierUpgrade {
    constructor(state) {
        Object.assign(this, state);
    }
    spendCharge() {
        this.charges--;
    }
    countHeavy(every) {
        if (++this.attacks < every) return false;
        this.attacks = 0;
        return true;
    }
    armFollow(tick, target, isBuilding) {
        this.followTick = tick;
        this.followId = target;
        this.followBuilding = !!isBuilding;
    }
    clearFollow() {
        this.followTick = 0;
        this.followId = null;
        this.followBuilding = false;
    }
    recordImpact(amount) {
        this.taken += amount;
    }
    dischargeShard(step) {
        if (!(this.taken >= step)) return false;
        this.taken -= step;
        return true;
    }
}
