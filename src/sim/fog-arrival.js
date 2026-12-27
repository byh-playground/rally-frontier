// A black fog's announced arrival (안개 등장): the soot gathers over a place and the fog stands there. A blighted stage
// declares them (campaign.js):
//     fogArrivals: [{ atMs: 10_000, warnMs: 5_000,
//                     formation: { type: 'black-fog', x: 590, y: 1500, count: 1, hp: 6_000 } }]
// Each comes once, `atMs` on the mission's clock (CampaignMission.clock, held while a practice runs), announced
// `warnMs` before it. The formation is a wave's (CampaignMission.spawnFormations) without `side` and `hold`, and never
// a hero. Both ticks are taken from the declared ms on a wave's rule (`ceilTicks`).
// The gathering soot is presentation only and judges nothing.
// `sim.fogArrival { arrived }` (one flag per declaration) is the only state, and exists only in a stage that declares
// arrivals. Events: `fogArrivalWarn { arrival, x, y, arriveTick }` and `fogArrive { x, y, radius }`.
import { UnitDefinition } from '../definitions/units.js';
import { Blight } from './blight.js';
import { CampaignPace } from '../definitions/campaign-pace.js';
import { CampaignMission } from './campaign-mission.js';
import { LaunchRules } from './launch-rules.js';

export class FogArrival {
    // The stage's declared arrivals, checked, or null: only a blighted stage has them.
    static declared(sim) {
        const arrivals = sim.rules.campaign?.fogArrivals;
        if (arrivals === undefined) return null;
        if (!Blight.declared(sim))
            throw new Error('안개 등장은 감염(blight: true)을 선언한 판에만 둘 수 있습니다.');
        if (!Array.isArray(arrivals) || !arrivals.length)
            throw new Error('안개 등장 선언은 비어 있지 않은 목록이어야 합니다.');
        for (const arrival of arrivals) {
            const { atMs, warnMs, formation } = arrival ?? {},
                { type, x, y, count, side, hold } = formation ?? {};
            if (!(warnMs > 0 && atMs >= warnMs))
                throw new Error('안개 등장에는 양수 warnMs와 그 이상인 atMs가 필요합니다.');
            if (
                !UnitDefinition.get(type) ||
                LaunchRules.isHeroType(type) ||
                !Number.isSafeInteger(count) ||
                count < 1 ||
                side !== undefined ||
                hold !== undefined ||
                !(x >= 0 && y >= 0 && x <= sim.world.width && y <= sim.world.height)
            )
                throw new Error(`안개 등장으로 나올 수 없는 선언입니다: ${type} × ${count}`);
        }
        return arrivals;
    }

    // Match start (StrategySim constructor): none has arrived.
    static initialize(sim) {
        const arrivals = this.declared(sim);
        if (arrivals) sim.fogArrival = { arrived: arrivals.map(() => false) };
    }

    static arriveTick(sim, arrival) {
        return Math.max(1, sim.time.ceilTicks(arrival.atMs));
    }
    static warnTick(sim, arrival) {
        return Math.max(1, sim.time.ceilTicks(arrival.atMs - arrival.warnMs));
    }

    // One tick (StrategySim.stepSimulation, with the mission's waves, before the tick's commands).
    static beforeCommands(sim) {
        const state = sim.fogArrival;
        if (!state) return;
        const arrivals = sim.rules.campaign.fogArrivals,
            clock = CampaignMission.clock(sim),
            start = CampaignMission.startTick(sim);
        for (let i = 0; i < arrivals.length; i++) {
            if (state.arrived[i]) continue;
            const arrival = arrivals[i],
                arriveTick = this.arriveTick(sim, arrival),
                { x, y } = arrival.formation;
            if (clock < arriveTick) {
                if (clock === this.warnTick(sim, arrival))
                    sim.events.push({
                        type: 'fogArrivalWarn',
                        arrival: i,
                        x,
                        y,
                        arriveTick: start + arriveTick,
                    });
                continue;
            }
            CampaignMission.spawnFormations(
                sim,
                CampaignPace.scaleFormations([arrival.formation], sim.rules.campaign.pace),
            );
            state.arrived[i] = true;
            sim.events.push({
                type: 'fogArrive',
                side: Blight.ENEMY_SIDE,
                x,
                y,
                radius: CampaignMission.formationRadius(arrival.formation),
            });
        }
    }

    // What the renderer reads (StrategySim.snapshot): the fogs gathering now.
    static view(sim) {
        const state = sim.fogArrival;
        if (!state) return undefined;
        const coming = [],
            arrivals = sim.rules.campaign.fogArrivals,
            clock = CampaignMission.clock(sim),
            start = CampaignMission.startTick(sim);
        for (let i = 0; i < arrivals.length; i++) {
            if (state.arrived[i]) continue;
            const arrival = arrivals[i],
                warnTick = this.warnTick(sim, arrival);
            if (clock < warnTick) continue;
            coming.push({
                x: arrival.formation.x,
                y: arrival.formation.y,
                radius: CampaignMission.formationRadius(arrival.formation),
                warnTick: start + warnTick,
                arriveTick: start + this.arriveTick(sim, arrival),
            });
        }
        return { coming };
    }
}
