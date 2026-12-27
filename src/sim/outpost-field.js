import { LaunchRules } from './launch-rules.js';
// A capture site owns its occupation and field; stock, fractional growth and delivery stay together.
export class CaptureSite {
    constructor(state) {
        Object.assign(this, state);
        if (state.harvest && !(state.harvest instanceof HarvestField))
            this.harvest = new HarvestField(state.harvest);
    }
    static create({ miningPerSecond, ...point }, building = null) {
        const resourceType = point.resourceType ?? 'basic';
        return new CaptureSite({
            ...point,
            owner: building?.side ?? (point.owner === 0 || point.owner === 1 ? point.owner : null),
            enabled: point.enabled !== false,
            outpostId: building?.id ?? null,
            resourceType,
            extractedResources: 0,
            harvest: building ? new HarvestField() : null,
            production: LaunchRules.productionChannels(
                miningPerSecond ?? LaunchRules.outpostIncomeFor(resourceType),
                resourceType,
            ),
        });
    }

    releaseField() {
        this.harvest = null;
    }
    loseOutpost() {
        this.owner = null;
        this.outpostId = null;
        this.enabled = false;
    }
    blockUntil(tick) {
        this.rebuildUntilTick = tick;
    }
    startOutpost(id) {
        this.owner = null;
        this.outpostId = id;
        this.enabled = false;
    }
    openField(side) {
        this.owner = side;
        this.harvest = new HarvestField();
    }
    reopen() {
        delete this.rebuildUntilTick;
        this.enabled = true;
    }
    disable() {
        this.enabled = false;
    }
    receiveDelivery(value, carrier) {
        this.extractedResources += value;
        this.harvest.deliver(value, carrier);
    }
}
class HarvestField {
    constructor(state) {
        Object.assign(
            this,
            state ?? {
                growthCredit: 0,
                generatedAmount: 0,
                deliveredAmount: 0,
                nextPickupId: 1,
                pickups: [],
            },
        );
    }
    accrueGrowth(increment) {
        this.growthCredit += Math.round(increment);
    }
    dropBacklog(cost) {
        this.growthCredit %= cost;
    }
    spendGrowth(cost) {
        this.growthCredit -= cost;
    }
    sprout(x, y, resource, value) {
        this.pickups.push({ id: this.nextPickupId++, x, y, resource });
        this.generatedAmount += value;
    }
    claimPickup(index) {
        this.pickups.splice(index, 1);
    }
    deliver(value, carrier) {
        this.deliveredAmount += value;
        this.lastDeliveredBy = carrier;
    }
}
