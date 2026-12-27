// The cannons a survival defence keeps, and the one the enemy is after. A stage declares them (campaign.js):
//     mission: { surviveMs: 120_000,
//                guard: { everyMs: 30_000, warnMs: 5_000,
//                         cannons: [{ point: 'west-1', name: '서쪽 대포' }, { point: 'base', name: '본진' }] } }
// `point` is 'base' (the player's main base) or a capture point the player holds at the start (its outpost). Losing any
// one of them loses the stage. The enemy's rally point is one of them at a time, in the declared order, changing every
// `everyMs` on the mission's clock (CampaignMission.clock): every enemy soldier that has no post of its own marches
// there and fights whatever it meets on the way (StrategySim.unitRallyPoint). `warnMs` before a change the next one
// is announced. The target is a function of the clock alone, so there is no state of its own to save: the only record
// is `campaignMission.lostPoint`, the cannon whose fall lost the stage.
// Events: `assaultWarn { point, x, y, switchTick }` on the warning's first tick and `assaultSwitch { point, x, y }` on
// the change's.
import { BuildingDefinition } from '../definitions/buildings.js';

const PLAYER = 0,
    ENEMY = 1;
// Each declaration's rally points, one record per cannon, built once so a tick never allocates one.

export class CampaignDefense {
    static #places = new WeakMap();
    static BASE = 'base';

    // The mission's declared guard, or null. A loop-free read: it runs for every marching enemy soldier.
    static spec(sim) {
        return sim.rules.campaign?.mission?.guard ?? null;
    }

    // Match start (CampaignMission.initialize, once the stage's outposts stand): the declaration, checked.
    static check(sim, spec) {
        const { everyMs, warnMs, cannons } = spec;
        if (!(warnMs > 0 && everyMs > warnMs))
            throw new Error('지킬 대포 선언에는 0 < warnMs < everyMs가 필요합니다.');
        if (
            !Array.isArray(cannons) ||
            !cannons.length ||
            new Set(cannons.map(({ point }) => point)).size !== cannons.length ||
            cannons.some(({ name }) => typeof name !== 'string' || !name)
        )
            throw new Error('지킬 대포 선언에는 이름이 있는 서로 다른 cannons 목록이 필요합니다.');
        for (const { point } of cannons)
            if (point !== this.BASE && !this.holds(sim, point))
                throw new Error(`캠페인 지킬 거점은 아군 시작 거점이어야 합니다: ${point}`);
    }

    static holds(sim, pointId) {
        const points = sim.capturePoints;
        for (let i = 0; i < points.length; i++)
            if (points[i].id === pointId) return points[i].owner === PLAYER;
        return false;
    }

    static places(sim, spec) {
        let places = CampaignDefense.#places.get(spec);
        if (!places) {
            places = spec.cannons.map(({ point }) => {
                // The player's main base is where the enemy side's flag already stands.
                if (point === this.BASE) return sim.flags[ENEMY];
                const found = sim.capturePoints.find((candidate) => candidate.id === point);
                return Object.freeze({ x: found.x, y: found.y, forced: false });
            });
            CampaignDefense.#places.set(spec, places);
        }
        return places;
    }

    // The tick of the mission's clock on which target number `change` (0 the first) takes over.
    static changeTick(sim, spec, change) {
        return sim.time.ceilTicks(change * spec.everyMs);
    }

    // How many changes have happened at `clock`: the n-th (n >= 1) happens on changeTick(n).
    static changes(sim, spec, clock) {
        let n = Math.floor((clock * 1000) / (sim.tps * spec.everyMs));
        while (this.changeTick(sim, spec, n + 1) <= clock) n++;
        return n;
    }

    // Where an enemy soldier with no post of its own marches now.
    static rally(sim, spec, clock) {
        return this.places(sim, spec)[this.changes(sim, spec, clock) % spec.cannons.length];
    }

    // The first declared cannon that has fallen, or null.
    static lost(sim, spec) {
        for (let i = 0; i < spec.cannons.length; i++) {
            const { point } = spec.cannons[i];
            if (point === this.BASE) {
                if (!this.mainBaseStands(sim)) return point;
            } else if (!this.holds(sim, point)) return point;
        }
        return null;
    }

    static mainBaseStands(sim) {
        const buildings = sim.buildings;
        for (let i = 0; i < buildings.length; i++) {
            const building = buildings[i];
            if (
                building.side === PLAYER &&
                building.alive !== false &&
                building.hp > 0 &&
                BuildingDefinition.isMainBase(building.type)
            )
                return true;
        }
        return false;
    }

    // One tick (CampaignMission.beforeCommands): the warning of the next target and the change itself, as events.
    static announce(sim, spec, clock) {
        if (clock <= 0 || spec.cannons.length < 2) return;
        const done = this.changes(sim, spec, clock),
            next = done + 1,
            index = next % spec.cannons.length;
        if (clock === sim.time.ceilTicks(next * spec.everyMs - spec.warnMs)) {
            const place = this.places(sim, spec)[index];
            sim.events.push({
                type: 'assaultWarn',
                point: spec.cannons[index].point,
                x: place.x,
                y: place.y,
                switchTick: sim.tick - clock + this.changeTick(sim, spec, next),
            });
        }
        if (done && clock === this.changeTick(sim, spec, done)) {
            const now = done % spec.cannons.length,
                place = this.places(sim, spec)[now];
            sim.events.push({
                type: 'assaultSwitch',
                point: spec.cannons[now].point,
                x: place.x,
                y: place.y,
            });
        }
    }

    // What the battle screen reads (StrategySim.snapshot): every cannon to keep, which is the target now (`target`),
    // which comes next, and the match ticks the next one is announced (`warnTick`) and takes over (`switchTick`;
    // both null while a practice holds the mission's clock).
    static view(sim, clock, startTick) {
        const spec = this.spec(sim);
        if (!spec) return undefined;
        const places = this.places(sim, spec),
            done = this.changes(sim, spec, clock),
            count = spec.cannons.length,
            next = done + 1,
            running = startTick !== null && count > 1;
        return {
            cannons: spec.cannons.map(({ point, name }, i) => ({
                point,
                name,
                x: places[i].x,
                y: places[i].y,
                held: point === this.BASE ? this.mainBaseStands(sim) : this.holds(sim, point),
            })),
            target: done % count,
            next: next % count,
            warnTick: running
                ? startTick + sim.time.ceilTicks(next * spec.everyMs - spec.warnMs)
                : null,
            switchTick: running ? startTick + this.changeTick(sim, spec, next) : null,
        };
    }
}
