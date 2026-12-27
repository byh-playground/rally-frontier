import { CAPTURE_RADIUS } from '../definitions/combat-rules.js';
import { UnitDefinition } from '../definitions/units.js';
import { CampaignPractice } from './campaign-practice.js';
import { ImpactPoise } from './capabilities/impact-poise.js';
import { StickyCling } from './capabilities/sticky-cling.js';
import { IndexList } from './index-list.js';
import { LaunchRules } from './launch-rules.js';
import { InteractionGeometry, NavigationGoal, UnitMotion } from './navigation.js';
import { SporeSac } from './spore-sac.js';

const GROWTH_PRECISION = 100;
const PICKUP_REACH = 12;
const SUPPLY_CANDIDATES = new IndexList();
// The centres of the two inner paddy rows, in world coordinates. The fallback
// angles let the same field produce on maps where one side meets an obstacle.
const CROP_OFFSETS = [
    [95, 0],
    [53, 93],
    [-47, 82],
    [-107, 0],
    [-47, -82],
    [53, -93],
    [93, 53],
    [0, 95],
    [-93, 53],
    [-82, -47],
    [0, -107],
    [82, -47],
];

const cropValue = LaunchRules.harvestPickupValue;

export class OutpostHarvest {
    static whole(number) {
        return Number.isSafeInteger(number) && number >= 0;
    }
    static growthCost(tps) {
        return cropValue * GROWTH_PRECISION * tps;
    }
    static cropMultiple(amount) {
        return OutpostHarvest.whole(amount) && amount % cropValue === 0;
    }
    static distanceSquared(a, b) {
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    }
    static cropPosition(point, dx, dy) {
        const facing = point.cropHalfTurn ? -1 : 1;
        return { x: point.x + dx * facing, y: point.y + dy * facing };
    }
    static price(unit) {
        const payload = LaunchRules.grain(unit.type);
        const cost = (payload?.cost ?? 0) + (payload?.premiumCost ?? 0);
        // A body with no price (a hero, for example) can help, but gives paid recruits priority.
        return cost > 0 ? cost : Infinity;
    }
    static order(a, b) {
        const sizeA = LaunchRules.grain(a.type)?.count || 1;
        const sizeB = LaunchRules.grain(b.type)?.count || 1;
        return (
            OutpostHarvest.price(a) * sizeB - OutpostHarvest.price(b) * sizeA ||
            (a.id < b.id ? -1 : a.id === b.id ? 0 : 1)
        );
    }

    static create() {
        return {
            growthCredit: 0,
            generatedAmount: 0,
            deliveredAmount: 0,
            nextPickupId: 1,
            pickups: [],
        };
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
            const { x, y } = OutpostHarvest.cropPosition(point, dx, dy);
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

    static available(sim, unit, keepingLoad = false) {
        if (
            !unit?.alive ||
            unit.holdPost ||
            SporeSac.bound(unit) ||
            CampaignPractice.target(unit) ||
            sim.constructionSite(unit) ||
            (!unit.harvestJob && (ImpactPoise.committed(unit) || unit.combat.burstAttack))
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
            (keepingLoad || UnitMotion.isGrounded(unit)) &&
            !StickyCling.heldBuilding(sim, unit) &&
            (!unit.cannonRide || unit.cannonRide.phase === 'march') &&
            sim.heroes[unit.side]?.[unit.type]?.mode !== 'return'
        );
    }

    static grow(sim, point) {
        const { harvest, resourceType: resource } = point;
        if (harvest.pickups.length >= LaunchRules.outpostCarrierLimit) return;
        // Hundredths of a resource per second, accumulated against the integer tick rate.
        // The rate sets how often a crop spawns. The crop itself is always worth one load.
        harvest.growthCredit += Math.round(
            LaunchRules.productionRate(point, resource) * GROWTH_PRECISION,
        );
        const cost = OutpostHarvest.growthCost(sim.tps);
        while (harvest.growthCredit >= cost) {
            if (
                harvest.pickups.length >= LaunchRules.outpostCarrierLimit ||
                !this.sprout(sim, point)
            ) {
                // Full or blocked fields don't build a backlog of crops.
                harvest.growthCredit %= cost;
                break;
            }
            harvest.growthCredit -= cost;
        }
    }

    static sprout(sim, point) {
        const { harvest, resourceType: resource } = point;
        const field = sim.world.terrain.field;
        const index = (harvest.nextPickupId - 1) % CROP_OFFSETS.length;
        for (let i = 0; i < CROP_OFFSETS.length; i++) {
            const [dx, dy] = CROP_OFFSETS[(index + i) % CROP_OFFSETS.length];
            const { x, y } = OutpostHarvest.cropPosition(point, dx, dy);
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
            harvest.pickups.push({ id: harvest.nextPickupId++, x, y, resource });
            harvest.generatedAmount += cropValue;
            return true;
        }
        return false;
    }

    static update(sim) {
        const sites = sim.capturePoints.filter((point) => point.harvest);
        if (!sites.length) return;
        const assigned = new Set();
        const sitesById = new Map(sites.map((point) => [point.id, point]));
        const heldWorkers = new Map();
        const field = sim.world.terrain.field;
        // A load keeps its slot until delivery. An interrupted pickup keeps its
        // reservation until its worker can move again.
        for (const unit of sim.units) {
            const job = unit.harvestJob;
            if (
                !job ||
                (job.phase !== 'returning' &&
                    (job.phase !== 'toPickup' || UnitMotion.canCommit(unit, sim.tick)))
            )
                continue;
            const point = sitesById.get(job.pointId);
            if (point?.owner !== unit.side || !this.available(sim, unit, true)) continue;
            if (
                job.phase === 'toPickup' &&
                !point.harvest.pickups.some((crop) => crop.id === job.pickupId)
            )
                continue;
            assigned.add(unit);
            if (!heldWorkers.has(point.id)) heldWorkers.set(point.id, []);
            heldWorkers.get(point.id).push(unit);
        }
        for (const point of sites) {
            this.grow(sim, point);
            const held = heldWorkers.get(point.id) ?? [];
            const capacity = LaunchRules.outpostCarrierLimit - held.length;
            if (capacity <= 0) continue;
            const nearby = sim.nearbyUnits(
                point.x,
                point.y,
                CAPTURE_RADIUS,
                point.owner,
                SUPPLY_CANDIDATES,
            );
            const candidates = [];
            for (let i = 0; i < nearby; i++) {
                const unit = sim.units[SUPPLY_CANDIDATES.items[i]];
                if (
                    assigned.has(unit) ||
                    OutpostHarvest.distanceSquared(unit, point) > CAPTURE_RADIUS ** 2
                )
                    continue;
                if (unit.harvestJob?.phase === 'returning') continue;
                if (
                    !this.available(sim, unit) ||
                    !field.polygonSegmentClear(unit.x, unit.y, point.x, point.y, 0)
                )
                    continue;
                candidates.push(unit);
            }
            const workers = candidates.sort(OutpostHarvest.order).slice(0, capacity);
            this.assign(point, [...held, ...workers], assigned);
        }
        for (const unit of sim.units)
            if (unit.harvestJob && !assigned.has(unit)) delete unit.harvestJob;
    }

    static setJob(unit, next) {
        const before = unit.harvestJob;
        if (before?.pointId === next.pointId && before.retaliateId != null)
            next.retaliateId = before.retaliateId;
        unit.harvestJob = next;
    }

    static waitForPickup(unit, point) {
        this.setJob(unit, { pointId: point.id, phase: 'waiting', missedTurns: 0 });
    }

    static assign(point, workers, assigned) {
        const { pickups } = point.harvest;
        const taken = new Set();
        const ready = new Set();
        for (const unit of workers) {
            assigned.add(unit);
            const job = unit.harvestJob;
            if (job?.pointId === point.id && job.phase === 'returning') continue;
            if (
                job?.pointId === point.id &&
                job.phase === 'toPickup' &&
                pickups.some((crop) => crop.id === job.pickupId)
            ) {
                taken.add(job.pickupId);
                continue;
            }
            if (job?.pointId !== point.id || job.phase !== 'waiting')
                this.waitForPickup(unit, point);
            ready.add(unit);
        }
        // Price selects the crew. Waited turns rank the crew, and distance breaks a tie.
        let turns = 0;
        for (const crop of pickups) {
            if (!ready.size) break;
            if (taken.has(crop.id)) continue;
            let next = null;
            let mostMissed = -1;
            let bestDistance = Infinity;
            for (const unit of ready) {
                const { missedTurns } = unit.harvestJob;
                const distance = OutpostHarvest.distanceSquared(unit, crop);
                if (
                    missedTurns < mostMissed ||
                    (missedTurns === mostMissed && distance >= bestDistance)
                )
                    continue;
                mostMissed = missedTurns;
                bestDistance = distance;
                next = unit;
            }
            ready.delete(next);
            this.setJob(next, { pointId: point.id, phase: 'toPickup', pickupId: crop.id });
            turns++;
        }
        // Every worker still waiting saw the same turns pass, even when several crops appeared.
        for (const unit of ready) unit.harvestJob.missedTurns += turns;
    }

    // Cargo phase describes the load or reservation. A retaliation pauses that job but
    // keeps the cargo and its field; a valid attacker is its only new combat target.
    static localAggressor(sim, unit, point, id) {
        const ref = sim.liveEntityRefById(id);
        if (
            !ref ||
            OutpostHarvest.distanceSquared(point, ref.entity) > CAPTURE_RADIUS ** 2 ||
            !sim.canAttackEntity(unit.type, ref.entity, ref.isBuilding)
        )
            return null;
        const hostile = ref.isBuilding
            ? sim.isHostileCombatBuilding(unit.side, ref.entity)
            : sim.isHostileCombatUnit(unit.side, ref.entity) &&
              sim.canSoldierTarget(unit, ref.entity);
        return hostile ? ref : null;
    }

    static onDamaged(sim, unit, sourceSide, sourceId) {
        const job = unit.harvestJob;
        if (!job || sourceSide !== 1 - unit.side || sourceId == null) return;
        const point = sim.capturePoints.find((site) => site.id === job.pointId);
        if (!this.deliveryBuilding(sim, unit, point)) return;
        if (job.retaliateId != null && this.localAggressor(sim, unit, point, job.retaliateId))
            return;
        if (this.localAggressor(sim, unit, point, sourceId)) job.retaliateId = sourceId;
    }

    static defenseTarget(sim, unit, vision) {
        const job = unit.harvestJob;
        if (!job || job.retaliateId == null) return null;
        const point = sim.capturePoints.find((site) => site.id === job.pointId);
        const found =
            this.deliveryBuilding(sim, unit, point) &&
            OutpostHarvest.distanceSquared(unit, point) <= CAPTURE_RADIUS ** 2 &&
            this.localAggressor(sim, unit, point, job.retaliateId) &&
            sim.retainedCombatTarget(unit, vision, job.retaliateId);
        if (found) return found;
        delete job.retaliateId;
        return null;
    }

    // A live field and its completed cannon receive the crop.
    static deliveryBuilding(sim, unit, point) {
        if (!point?.harvest || point.owner !== unit.side) return null;
        const outpost = sim.buildingById.get(point.outpostId);
        return outpost && outpost.alive !== false && !outpost.construction ? outpost : null;
    }

    static hasRoom(sim, side, resource) {
        const wallet = resource === 'premium' ? sim.premiumWallet : sim.wallet;
        return LaunchRules.walletLimit(resource) - wallet[side] >= cropValue;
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
                this.waitForPickup(unit, point);
                return true;
            }
            const pickup = harvest.pickups[index];
            if (
                OutpostHarvest.distanceSquared(unit, pickup) <= PICKUP_REACH ** 2 &&
                field.polygonSegmentClear(unit.x, unit.y, pickup.x, pickup.y, 0)
            ) {
                harvest.pickups.splice(index, 1);
                this.setJob(unit, {
                    pointId: point.id,
                    phase: 'returning',
                    resource: pickup.resource,
                });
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
            const { resource } = job;
            // The next arrival sees the updated wallet. A full wallet needs no contact query.
            if (!this.hasRoom(sim, unit.side, resource)) continue;
            const point = sim.capturePoints.find((candidate) => candidate.id === job.pointId);
            const outpost = this.deliveryBuilding(sim, unit, point);
            if (!outpost || !terrain.polygonSegmentClear(unit.x, unit.y, outpost.x, outpost.y, 0))
                continue;
            const contact = sim.navigation.motion.contactWithBuilding(unit, outpost);
            if (!contact) continue;
            const { harvest } = point;
            sim.creditResources(unit.side, cropValue, resource);
            point.extractedResources += cropValue;
            harvest.deliveredAmount += cropValue;
            harvest.lastDeliveredBy = unit.id;
            sim.harvestIncome[resource][unit.side] += cropValue;
            this.waitForPickup(unit, point);
            sim.events.push({
                type: 'harvestDelivered',
                side: unit.side,
                pointId: point.id,
                unitId: unit.id,
                x: outpost.x,
                y: outpost.y,
                contactX: outpost.x + contact.nx * contact.obstacle.r,
                contactY: outpost.y + contact.ny * contact.obstacle.r,
                resource,
                amount: cropValue,
                credited: cropValue,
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
            if (
                !Array.isArray(paid) ||
                paid.length !== 2 ||
                !paid.every(OutpostHarvest.cropMultiple)
            )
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
                !OutpostHarvest.whole(harvest.growthCredit) ||
                harvest.growthCredit >= OutpostHarvest.growthCost(state.tps) ||
                !OutpostHarvest.whole(harvest.generatedAmount) ||
                !OutpostHarvest.cropMultiple(harvest.deliveredAmount) ||
                !OutpostHarvest.whole(harvest.nextPickupId) ||
                harvest.nextPickupId < 1 ||
                harvest.generatedAmount !== (harvest.nextPickupId - 1) * cropValue ||
                !Array.isArray(harvest.pickups) ||
                harvest.pickups.length > LaunchRules.outpostCarrierLimit
            )
                invalid();
            const pickups = new Set();
            let accounted = harvest.deliveredAmount;
            for (const item of harvest.pickups) {
                if (
                    !OutpostHarvest.whole(item.id) ||
                    item.id === 0 ||
                    item.id >= harvest.nextPickupId ||
                    pickups.has(item.id) ||
                    !CROP_OFFSETS.some(([dx, dy]) => {
                        const { x, y } = OutpostHarvest.cropPosition(point, dx, dy);
                        return item.x === x && item.y === y;
                    }) ||
                    item.resource !== point.resourceType ||
                    Object.hasOwn(item, 'amount')
                )
                    invalid();
                pickups.add(item.id);
                accounted += cropValue;
            }
            sites.set(point.id, { point, pickups, reserved: new Set(), workers: 0, accounted });
        }
        for (const unit of state.units) {
            const job = unit.harvestJob;
            if (!job) continue;
            const site = sites.get(job.pointId);
            if (!site || !unit.alive || site.point.owner !== unit.side) invalid();
            if (++site.workers > LaunchRules.outpostCarrierLimit) invalid();
            const retaliating = Object.hasOwn(job, 'retaliateId');
            if (retaliating && (typeof job.retaliateId !== 'string' || !job.retaliateId)) invalid();
            const fields = Object.keys(job).length - Number(retaliating);
            switch (job.phase) {
                case 'waiting':
                    if (
                        fields !== 3 ||
                        !OutpostHarvest.whole(job.missedTurns) ||
                        job.missedTurns >= LaunchRules.outpostCarrierLimit
                    )
                        invalid();
                    break;
                case 'toPickup':
                    if (
                        fields !== 3 ||
                        !site.pickups.has(job.pickupId) ||
                        site.reserved.has(job.pickupId)
                    )
                        invalid();
                    site.reserved.add(job.pickupId);
                    break;
                case 'returning':
                    if (fields !== 3 || job.resource !== site.point.resourceType) invalid();
                    site.accounted += cropValue;
                    break;
                default:
                    invalid();
            }
        }
        for (const { point, accounted } of sites.values())
            if (accounted > point.harvest.generatedAmount) invalid();
    }
}
