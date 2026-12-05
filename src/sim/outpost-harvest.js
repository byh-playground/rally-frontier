import { CAPTURE_RADIUS } from '../definitions/combat-rules.js';
import { UnitDefinition } from '../definitions/units.js';
import { CampaignPractice } from './campaign-practice.js';
import { StickyCling } from './capabilities/sticky-cling.js';
import { IndexList } from './index-list.js';
import { LaunchRules } from './launch-rules.js';
import { InteractionGeometry, NavigationGoal, UnitMotion } from './navigation.js';
import { SporeSac } from './spore-sac.js';

const GROWTH_MS = 1000;
const PICKUP_REACH = 12;
const SUPPLY_CANDIDATES = new IndexList();
// The centres of the paddy's inner and outer rows, in world coordinates. The fallback
// angles let the same field produce on maps where one side meets an obstacle.
const CROP_OFFSETS = [
    [106, 0],
    [64, 111],
    [-53, 92],
    [-128, 0],
    [-53, -92],
    [64, -111],
    [111, 64],
    [0, 106],
    [-111, 64],
    [-92, -53],
    [0, -128],
    [92, -53],
];
const whole = (number) => Number.isSafeInteger(number) && number >= 0;
const distanceSquared = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

function cropPosition(point, dx, dy) {
    const facing = point.cropHalfTurn ? -1 : 1;
    return { x: point.x + dx * facing, y: point.y + dy * facing };
}

function price(unit) {
    const payload = LaunchRules.grain(unit.type);
    const cost = (payload?.cost ?? 0) + (payload?.premiumCost ?? 0);
    // A body with no price (a hero, for example) can help, but gives paid recruits priority.
    return cost > 0 ? cost : Infinity;
}

function order(a, b) {
    const sizeA = LaunchRules.grain(a.type)?.count || 1;
    const sizeB = LaunchRules.grain(b.type)?.count || 1;
    return price(a) * sizeB - price(b) * sizeA || (a.id < b.id ? -1 : a.id === b.id ? 0 : 1);
}

export class OutpostHarvest {
    static create() {
        return { clock: 0, generatedAmount: 0, deliveredAmount: 0, nextPickupId: 1, pickups: [] };
    }

    static release(sim, point) {
        point.harvest = null;
        for (const unit of sim.units)
            if (unit.harvestJob?.pointId === point.id) delete unit.harvestJob;
    }

    // Starting soldiers occupy the same field as later recruits. Search its crop rows first, then
    // the rest of the ground within assignment radius. Turning candidate order keeps mirrored maps fair.
    static seedBaseRice(sim, point) {
        const type = 'rice';
        const radius = sim.unitRadius(type);
        const tower = sim.buildingById.get(point.outpostId);
        const workers = [];
        const terrain = sim.world.terrain.field;
        const canReach = (x, y) => terrain.polygonSegmentClear(x, y, point.x, point.y, 0);
        const count = LaunchRules.startingBaseRiceCount;
        for (const [dx, dy] of CROP_OFFSETS) {
            if (workers.length === count) break;
            const { x, y } = cropPosition(point, dx, dy);
            if (sim.pointClearForUnit(type, x, y) && canReach(x, y))
                workers.push(sim.spawnUnit(point.owner, type, x, y));
        }
        while (workers.length < count) {
            const spot = sim.findOpenSpawnAround(tower, type, {
                baseRadius: InteractionGeometry.buildingClearance(type, tower) + radius,
                maxRadius: CAPTURE_RADIUS - radius,
                angleSlots: 32,
                seedKey: point.id,
                canReach,
            });
            if (!spot) throw new Error(`본진 시작 병력을 놓을 공간이 부족합니다: ${point.id}`);
            workers.push(sim.spawnUnit(point.owner, type, spot.x, spot.y));
        }
        this.assign(point, workers, new Set());
    }

    static available(sim, unit) {
        if (
            !unit?.alive ||
            unit.holdPost ||
            SporeSac.bound(unit) ||
            CampaignPractice.target(unit) ||
            sim.constructionSite(unit)
        )
            return false;
        if (
            unit.launchHoldPointId &&
            sim.capturePoints.some(
                (point) =>
                    point.id === unit.launchHoldPointId && point.owner == null && point.enabled,
            )
        )
            return false;
        const definition = UnitDefinition.get(unit.type);
        return (
            definition?.speed > 0 &&
            !definition.growsCannon &&
            !definition.rolling &&
            UnitMotion.isGrounded(unit) &&
            !StickyCling.heldBuilding(sim, unit) &&
            (!unit.cannonRide || unit.cannonRide.phase === 'march') &&
            sim.heroes[unit.side]?.[unit.type]?.mode !== 'return'
        );
    }

    static grow({ sim, point }) {
        const { harvest, resourceType: resource } = point;
        if (harvest.pickups.length >= LaunchRules.outpostCarrierLimit) return;
        const channel = point.production[resource];
        const available = channel.miningCarry + Math.round(channel.incomePerSecond * 100);
        const amount = Math.floor(available / 100);
        if (amount <= 0) {
            channel.miningCarry = available;
            return;
        }
        const field = sim.world.terrain.field;
        const index = (harvest.nextPickupId - 1) % CROP_OFFSETS.length;
        for (let i = 0; i < CROP_OFFSETS.length; i++) {
            const [dx, dy] = CROP_OFFSETS[(index + i) % CROP_OFFSETS.length];
            const { x, y } = cropPosition(point, dx, dy);
            if (
                x < PICKUP_REACH ||
                y < PICKUP_REACH ||
                x > sim.world.width - PICKUP_REACH ||
                y > sim.world.height - PICKUP_REACH ||
                harvest.pickups.some((crop) => crop.x === x && crop.y === y) ||
                !field.polygonCircleClear(x, y, PICKUP_REACH) ||
                !field.polygonSegmentClear(point.x, point.y, x, y, 0)
            )
                continue;
            channel.miningCarry = available % 100;
            harvest.pickups.push({ id: harvest.nextPickupId++, x, y, resource, amount });
            harvest.generatedAmount += amount;
            return;
        }
    }

    static update(sim) {
        const sites = sim.capturePoints.filter((point) => point.harvest);
        if (!sites.length) return;
        const assigned = new Set();
        const field = sim.world.terrain.field;
        for (const point of sites) {
            const { harvest } = point;
            harvest.clock = sim.time.every(harvest.clock, GROWTH_MS, this.grow, { sim, point });
            const nearby = sim.nearbyUnits(
                point.x,
                point.y,
                CAPTURE_RADIUS,
                point.owner,
                SUPPLY_CANDIDATES,
            );
            const candidates = [];
            let capacity = LaunchRules.outpostCarrierLimit;
            for (let i = 0; i < nearby; i++) {
                const unit = sim.units[SUPPLY_CANDIDATES.items[i]];
                if (assigned.has(unit) || distanceSquared(unit, point) > CAPTURE_RADIUS ** 2)
                    continue;
                const job = unit.harvestJob;
                if (job?.phase === 'returning' && job.pointId !== point.id) continue;
                if (
                    !this.available(sim, unit) ||
                    !field.polygonSegmentClear(unit.x, unit.y, point.x, point.y, 0)
                )
                    continue;
                if (job?.phase === 'returning') {
                    // A worker already carrying has one place until it finishes this trip.
                    capacity--;
                    assigned.add(unit);
                    continue;
                }
                candidates.push(unit);
            }
            const workers = candidates.sort(order).slice(0, Math.max(0, capacity));
            this.assign(point, workers, assigned);
        }
        for (const unit of sim.units)
            if (unit.harvestJob && !assigned.has(unit)) delete unit.harvestJob;
    }

    static assign(point, workers, assigned) {
        const { pickups } = point.harvest;
        const taken = new Set();
        const continuing = new Set();
        for (const unit of workers) {
            const job = unit.harvestJob;
            if (
                job?.pointId === point.id &&
                job.phase === 'toPickup' &&
                pickups.some((crop) => crop.id === job.pickupId)
            ) {
                continuing.add(unit);
                taken.add(job.pickupId);
            }
        }
        for (const unit of workers) {
            assigned.add(unit);
            if (continuing.has(unit)) continue;
            let pickup = null;
            let best = Infinity;
            for (const crop of pickups) {
                if (taken.has(crop.id)) continue;
                const distance = distanceSquared(unit, crop);
                if (distance >= best) continue;
                best = distance;
                pickup = crop;
            }
            if (pickup) {
                taken.add(pickup.id);
                unit.harvestJob = { pointId: point.id, phase: 'toPickup', pickupId: pickup.id };
            } else if (
                unit.harvestJob?.pointId !== point.id ||
                unit.harvestJob.phase !== 'waiting'
            ) {
                unit.harvestJob = { pointId: point.id, phase: 'waiting' };
            }
        }
    }

    // Combat and construction call this only when they have no action to take.
    static deliveryBuilding(sim, unit, point) {
        if (!point?.harvest || point.owner !== unit.side) return null;
        const outpost = sim.buildingById.get(point.outpostId);
        return outpost && outpost.alive !== false && !outpost.construction ? outpost : null;
    }

    static work(sim, unit, speed, deliveries) {
        const job = unit.harvestJob;
        if (!job) return false;
        const point = sim.capturePoints.find((candidate) => candidate.id === job.pointId);
        const harvest = point?.harvest;
        const outpost = this.deliveryBuilding(sim, unit, point);
        if (!outpost) {
            delete unit.harvestJob;
            return false;
        }
        if (job.phase === 'waiting' || !UnitMotion.canCommit(unit, sim.tick)) return true;
        const field = sim.world.terrain.field;
        if (job.phase === 'toPickup') {
            const index = harvest.pickups.findIndex((item) => item.id === job.pickupId);
            if (index < 0) {
                unit.harvestJob = { pointId: point.id, phase: 'waiting' };
                return true;
            }
            const pickup = harvest.pickups[index];
            if (
                distanceSquared(unit, pickup) <= PICKUP_REACH ** 2 &&
                field.polygonSegmentClear(unit.x, unit.y, pickup.x, pickup.y, 0)
            ) {
                harvest.pickups.splice(index, 1);
                unit.harvestJob = {
                    pointId: point.id,
                    phase: 'returning',
                    resource: pickup.resource,
                    amount: pickup.amount,
                };
            } else {
                sim.moveToGoal(
                    unit,
                    NavigationGoal.range(pickup.x, pickup.y, PICKUP_REACH, 0, true, true),
                    speed,
                );
            }
            return true;
        }
        sim.moveToGoal(unit, InteractionGeometry.buildingContactGoal(unit, outpost), speed);
        deliveries.push(unit);
        return true;
    }

    static resolveDeliveries(sim, deliveries) {
        const terrain = sim.world.terrain.field;
        for (const unit of deliveries) {
            const job = unit.harvestJob;
            if (!unit.alive || job?.phase !== 'returning' || !UnitMotion.canCommit(unit, sim.tick))
                continue;
            const point = sim.capturePoints.find((candidate) => candidate.id === job.pointId);
            const outpost = this.deliveryBuilding(sim, unit, point);
            if (!outpost || !terrain.polygonSegmentClear(unit.x, unit.y, outpost.x, outpost.y, 0))
                continue;
            const contact = sim.navigation.motion.contactWithBuilding(unit, outpost);
            if (!contact) continue;
            const { harvest } = point;
            const wallet = job.resource === 'premium' ? sim.premiumWallet : sim.wallet;
            const before = wallet[unit.side];
            sim.creditResources(unit.side, job.amount, job.resource);
            const credited = wallet[unit.side] - before;
            // Storage is shared by all outposts. A full wallet leaves the load
            // on its carrier so it can be offered at contact again after spending.
            if (credited === 0) continue;
            point.extractedResources += credited;
            harvest.deliveredAmount += credited;
            harvest.lastDeliveredBy = unit.id;
            sim.harvestIncome[job.resource][unit.side] += credited;
            if (credited === job.amount) unit.harvestJob = { pointId: point.id, phase: 'waiting' };
            else job.amount -= credited;
            sim.events.push({
                type: 'harvestDelivered',
                side: unit.side,
                pointId: point.id,
                unitId: unit.id,
                x: outpost.x,
                y: outpost.y,
                contactX: outpost.x + contact.nx * contact.obstacle.r,
                contactY: outpost.y + contact.ny * contact.obstacle.r,
                resource: job.resource,
                amount: credited,
                credited,
            });
        }
    }

    static validate(state) {
        const invalid = () => {
            throw new Error('게임 snapshot의 거점 수확 상태가 잘못되었습니다.');
        };
        const income = state.harvestIncome;
        if (!income || Object.keys(income).length !== 2) invalid();
        for (const resource of ['basic', 'premium']) {
            const paid = income[resource];
            if (!Array.isArray(paid) || paid.length !== 2 || !whole(paid[0]) || !whole(paid[1]))
                invalid();
        }
        const sites = new Map();
        const buildings = new Map(state.buildings.map((building) => [building.id, building]));
        for (const point of state.capturePoints) {
            const harvest = point.harvest;
            const tower = buildings.get(point.outpostId);
            const operating =
                tower?.alive !== false &&
                tower &&
                !tower.construction &&
                tower.side === point.owner;
            if (!harvest) {
                if (operating) invalid();
                continue;
            }
            if (
                !operating ||
                (point.resourceType !== 'basic' && point.resourceType !== 'premium') ||
                !whole(harvest.clock) ||
                !whole(harvest.generatedAmount) ||
                !whole(harvest.deliveredAmount) ||
                !whole(harvest.nextPickupId) ||
                harvest.nextPickupId < 1 ||
                !Array.isArray(harvest.pickups) ||
                harvest.pickups.length > LaunchRules.outpostCarrierLimit
            )
                invalid();
            const pickups = new Set();
            let accounted = harvest.deliveredAmount;
            for (const item of harvest.pickups) {
                if (
                    !whole(item.id) ||
                    item.id === 0 ||
                    item.id >= harvest.nextPickupId ||
                    pickups.has(item.id) ||
                    !CROP_OFFSETS.some(([dx, dy]) => {
                        const { x, y } = cropPosition(point, dx, dy);
                        return item.x === x && item.y === y;
                    }) ||
                    item.resource !== point.resourceType ||
                    !whole(item.amount) ||
                    item.amount === 0
                )
                    invalid();
                pickups.add(item.id);
                accounted += item.amount;
            }
            sites.set(point.id, { point, pickups, reserved: new Set(), workers: 0, accounted });
        }
        for (const unit of state.units) {
            const job = unit.harvestJob;
            if (!job) continue;
            const site = sites.get(job.pointId);
            if (!site || !unit.alive || site.point.owner !== unit.side) invalid();
            if (++site.workers > LaunchRules.outpostCarrierLimit) invalid();
            switch (job.phase) {
                case 'waiting':
                    if (Object.keys(job).length !== 2) invalid();
                    break;
                case 'toPickup':
                    if (
                        Object.keys(job).length !== 3 ||
                        !site.pickups.has(job.pickupId) ||
                        site.reserved.has(job.pickupId)
                    )
                        invalid();
                    site.reserved.add(job.pickupId);
                    break;
                case 'returning':
                    if (
                        Object.keys(job).length !== 4 ||
                        job.resource !== site.point.resourceType ||
                        !whole(job.amount) ||
                        job.amount === 0
                    )
                        invalid();
                    site.accounted += job.amount;
                    break;
                default:
                    invalid();
            }
        }
        for (const { point, accounted } of sites.values())
            if (accounted > point.harvest.generatedAmount) invalid();
    }
}
