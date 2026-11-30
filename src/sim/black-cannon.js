// The blight's black cannons (검은 대포): temporary forward cannons the enemy grows and keeps firing from. A blighted
// stage declares them (campaign.js):
//     blackCannons: { max: 2, againMs: 8_000, firstMs: 2_000, everyMs: 8_000, reach: 300,
//                     volleys: [{ type: 'rice', count: 8 }, { type: 'millet', count: 8 }],
//                     sites: [{ x: 450, y: 1420, atMs: 5_000 }, { x: 1450, y: 2420 }] }
// - Raising one: the enemy's main base fires one potato shell at the next site, an ordinary shell in the air
//   (StrategySim.fireScriptedVolley: it can be seen and shot down). The potato that lands roots as any potato does
//   (ForwardCannon, Unit Definition growsCannon) and stands up as a 'black-cannon' (the shell's `rootsAs`): cut down
//   before that, it leaves nothing. With the main base gone there are no more.
// - Sites are used in the declared order, over and over. At most `max` exist at once, counting the shells in the air
//   and the potatoes still rooting. A site's `atMs` (mission clock) holds back its first use. After one is lost
//   (broken, worn away, or its potato killed) the next waits `againMs`.
// - Standing, it wears away like a forward cannon (Building Definition decay), spreads a small blight field of its own
//   (BlightField.spread) and fires: `volleys` in turn, the first `firstMs` after it stands and one every `everyMs`,
//   as real shells `reach` toward where its soldiers march (the stage's target cannon, CampaignDefense). A muzzle
//   held by sticky rice waits. Soldier counts follow the stage's pace as a wave's do.
// Every time is converted from the declared ms on the mission's clock (CampaignMission.clock).
// `sim.blackCannon { fired, owned, readyClock, standing: [{ id, born, shots }] }` is the only state, and exists only
// in a stage that declares black cannons.
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { scaleFormations } from '../definitions/campaign-pace.js';
import { Blight } from './blight.js';
import { BlightField } from './blight-field.js';
import { CampaignMission } from './campaign-mission.js';
import { LaunchRules } from './launch-rules.js';

const SIDE = Blight.ENEMY_SIDE,
    BUILDING = 'black-cannon',
    // The card whose shell and rooting raise one.
    SEED = 'potato',
    // A volley lands at least this far short of the target cannon, and at least this far from its own muzzle.
    SHORT_OF_TARGET = 150,
    LEAST_REACH = 80;

export class BlackCannon {
    static BUILDING = BUILDING;

    static declared(sim) {
        const spec = sim.rules.campaign?.blackCannons;
        if (spec === undefined) return null;
        if (!Blight.declared(sim))
            throw new Error('검은 대포는 감염(blight: true)을 선언한 판에만 둘 수 있습니다.');
        const { max, againMs, firstMs, everyMs, reach, volleys, sites } = spec;
        if (
            !Number.isSafeInteger(max) ||
            max < 1 ||
            !(againMs >= 0 && firstMs > 0 && everyMs > 0 && reach > 0)
        )
            throw new Error('검은 대포 선언의 max·againMs·firstMs·everyMs·reach가 잘못되었습니다.');
        if (
            !Array.isArray(volleys) ||
            !volleys.length ||
            volleys.some(
                ({ type, count }) =>
                    !UnitDefinition.get(type) ||
                    LaunchRules.isHeroType(type) ||
                    !Number.isSafeInteger(count) ||
                    count < 1,
            )
        )
            throw new Error('검은 대포 선언에는 영웅이 아닌 병사의 volleys 목록이 필요합니다.');
        if (
            !Array.isArray(sites) ||
            !sites.length ||
            sites.some(
                ({ x, y, atMs }) =>
                    !(x >= 0 && y >= 0 && x <= sim.world.width && y <= sim.world.height) ||
                    (atMs !== undefined && !(atMs >= 0)),
            )
        )
            throw new Error('검은 대포 선언에는 맵 안의 sites 목록이 필요합니다.');
        return spec;
    }

    // Match start (StrategySim constructor): nothing raised yet.
    static initialize(sim) {
        if (this.declared(sim))
            sim.blackCannon = { fired: 0, owned: 0, readyClock: 0, standing: [] };
    }

    // One tick (StrategySim.stepSimulation, before the tick's commands).
    static beforeCommands(sim) {
        const state = sim.blackCannon;
        if (!state || CampaignMission.startTick(sim) === null) return;
        const spec = sim.rules.campaign.blackCannons,
            clock = CampaignMission.clock(sim);
        this.adopt(sim, state, clock);
        const owned = this.count(sim, state);
        if (owned < state.owned) state.readyClock = clock + sim.time.ceilTicks(spec.againMs);
        state.owned = owned;
        if (owned < spec.max && clock >= state.readyClock) this.raise(sim, state, spec, clock);
        this.volleys(sim, state, spec, clock);
    }

    // A black cannon that has stood up since the last tick joins the list and spreads its field.
    static adopt(sim, state, clock) {
        const buildings = sim.buildings;
        for (let i = 0; i < buildings.length; i++) {
            const building = buildings[i];
            if (building.type !== BUILDING || building.alive === false) continue;
            let known = false;
            for (let k = 0; k < state.standing.length; k++)
                if (state.standing[k].id === building.id) {
                    known = true;
                    break;
                }
            if (known) continue;
            state.standing.push({ id: building.id, born: clock, shots: 0 });
            BlightField.spread(sim, building, BuildingDefinition.get(BUILDING).blightPatch);
        }
    }

    // How many there are: standing, rooting, landing and in the air.
    static count(sim, state) {
        let kept = 0;
        const standing = state.standing;
        for (let i = 0; i < standing.length; i++) {
            const building = sim.buildingById.get(standing[i].id);
            if (building && building.alive !== false) standing[kept++] = standing[i];
        }
        standing.length = kept;
        let count = kept;
        const { units, projectiles, launchDeployments } = sim;
        for (let i = 0; i < units.length; i++)
            if (units[i].alive && units[i].rootsAs === BUILDING) count++;
        for (let i = 0; i < projectiles.length; i++)
            if (projectiles[i].alive !== false && projectiles[i].payload?.rootsAs === BUILDING)
                count++;
        for (let i = 0; i < launchDeployments.length; i++) {
            const group = launchDeployments[i];
            if (group.rootsAs === BUILDING && group.index < group.count) count++;
        }
        return count;
    }

    static mainBase(sim) {
        const buildings = sim.buildings;
        for (let i = 0; i < buildings.length; i++) {
            const building = buildings[i];
            if (
                building.side === SIDE &&
                building.alive !== false &&
                BuildingDefinition.isMainBase(building.type)
            )
                return building;
        }
        return null;
    }

    static raise(sim, state, spec, clock) {
        const site = spec.sites[state.fired % spec.sites.length];
        if (
            state.fired < spec.sites.length &&
            site.atMs !== undefined &&
            clock < sim.time.ceilTicks(site.atMs)
        )
            return;
        const base = this.mainBase(sim);
        if (!base || !sim.fireScriptedVolley(SIDE, base, SEED, site, 1, BUILDING)) return;
        state.fired++;
        state.owned++;
        sim.events.push({ type: 'blackCannonFired', x: site.x, y: site.y });
    }

    static volleys(sim, state, spec, clock) {
        const standing = state.standing;
        for (let i = 0; i < standing.length; i++) {
            const entry = standing[i];
            if (clock < entry.born + sim.time.ceilTicks(spec.firstMs + entry.shots * spec.everyMs))
                continue;
            const cannon = sim.buildingById.get(entry.id);
            if (LaunchRules.jammed(sim, cannon)) continue;
            const volley = spec.volleys[entry.shots % spec.volleys.length],
                { count } = scaleFormations([volley], sim.rules.campaign.pace)[0];
            sim.fireScriptedVolley(SIDE, cannon, volley.type, this.aim(sim, cannon, spec), count);
            entry.shots++;
        }
    }

    static aim(sim, cannon, spec) {
        const to = sim.unitRallyPoint({ side: SIDE }),
            dx = to.x - cannon.x,
            dy = to.y - cannon.y,
            length = Math.hypot(dx, dy) || 1,
            reach = Math.max(LEAST_REACH, Math.min(spec.reach, length - SHORT_OF_TARGET));
        return {
            x: Math.round(cannon.x + (dx / length) * reach),
            y: Math.round(cannon.y + (dy / length) * reach),
        };
    }
}
