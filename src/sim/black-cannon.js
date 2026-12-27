import { fixedMath } from '../core/simulation-math.js';
// The blight's black cannons (검은 대포): temporary forward cannons the enemy grows and keeps firing from. A blighted
// stage declares them (campaign.js):
//     blackCannons: { max: 2, againMs: 8_000, shotDownMs: 15_000, startMs: [5_000, 20_000], warnMs: 3_000,
//                     firstMs: 2_000, everyMs: 8_000, reach: 300,
//                     volleys: [{ type: 'rice', count: 8 }, { type: 'millet', count: 8 }],
//                     sites: [{ x: 450, y: 1420, way: 'north' }, { x: 1450, y: 2420, way: 'east' }] }
// - Raising one: the next site is chosen and its landing planned, then the enemy's main base fires one potato shell at
//   it, an ordinary shell in the air (StrategySim.fireScriptedVolley: it can be seen and shot down). The potato that
//   lands roots (ForwardCannon, after the black cannon's own `rootMs`) and stands up as a 'black-cannon' (the shell's
//   `rootsAs`): cut down before that, it leaves nothing. With the main base gone there are no more, and a landing
//   still only planned is dropped.
// - The landing is announced `warnMs` before it. A shell that flies for less than that is fired late enough, so the
//   announcement comes before the shot.
// - `way` names the direction a site lies in from the cannons the player keeps. Two black cannons (planned, in the
//   air, rooting or standing) never share a way. Sites are taken in the declared order, over and over, skipping the
//   ways in use. At most `max` exist at once; the n-th one of the match is not planned before `startMs[n]` (mission
//   clock). After one is lost (broken, worn away, or its potato killed) the next waits `againMs`.
// - The seed's shell is seated and lost when shot down (BuildingDefinition 'black-cannon' `seedShell`): it comes down
//   only at its site and the potato roots fixed there, so the cannon stands exactly where declared. Shot out of the
//   air it leaves nothing, its landing is announced no more, and its direction is not raised in for `shotDownMs`.
// - Standing, it wears away like a forward cannon (Building Definition decay), spreads a small blight field of its own
//   (BlightField.spread) and fires: `volleys` in turn, the first `firstMs` after it stands and one every `everyMs`,
//   as real shells `reach` toward where its soldiers march (the stage's target cannon, CampaignDefense). A muzzle
//   held by sticky rice waits. Soldier counts follow the stage's pace as a wave's do.
// Every time is converted from the declared ms on the mission's clock (CampaignMission.clock).
// `sim.blackCannon { raised, cursor, owned, readyClock, held, raising: [{ site, fire, land, shot, down }],
// standing: [{ id, born, shots, site }] }` is the only state (`fire`, `land` and `held`, one per site, are mission
// clock ticks), and exists only in a stage that declares black cannons. A raised potato carries its site's index (`rootSite`) through its shell,
// its landing and the cannon it becomes.
// Events: `blackCannonWarn { x, y, landTick }` when a landing is announced, `blackCannonFired { x, y }` at the shot,
// `blackCannonShotDown { x, y }` when its shell is lost in the air.
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { CampaignPace } from '../definitions/campaign-pace.js';
import { Blight } from './blight.js';
import { BlightField } from './blight-field.js';
import { CampaignMission } from './campaign-mission.js';
import { LaunchRules } from './launch-rules.js';

const SIDE = Blight.ENEMY_SIDE,
    BUILDING = 'black-cannon',
    // The card whose shell and rooting raise one.
    SEED = 'potato',
    // A shell without an arc comes down once it is this near its aim (StrategySim.updateProjectiles).
    ARRIVAL = 20,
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
        const {
            max,
            againMs,
            shotDownMs,
            startMs,
            warnMs,
            firstMs,
            everyMs,
            reach,
            volleys,
            sites,
        } = spec;
        if (
            !Number.isSafeInteger(max) ||
            max < 1 ||
            !(
                againMs >= 0 &&
                shotDownMs >= 0 &&
                warnMs >= 0 &&
                firstMs > 0 &&
                everyMs > 0 &&
                reach > 0
            ) ||
            !Array.isArray(startMs) ||
            startMs.length !== max ||
            startMs.some((ms) => !(ms >= 0))
        )
            throw new Error(
                '검은 대포 선언의 max·againMs·shotDownMs·startMs·warnMs·firstMs·everyMs·reach가 잘못되었습니다.',
            );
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
                ({ x, y, way }) =>
                    !(x >= 0 && y >= 0 && x <= sim.world.width && y <= sim.world.height) ||
                    typeof way !== 'string' ||
                    !way,
            ) ||
            new Set(sites.map(({ way }) => way)).size < max
        )
            throw new Error(
                '검은 대포 선언에는 방향(way)이 max가지 이상인 맵 안의 sites 목록이 필요합니다.',
            );
        return spec;
    }

    // Match start (StrategySim constructor): nothing raised yet.
    static initialize(sim) {
        if (this.declared(sim))
            sim.blackCannon = {
                raised: 0,
                cursor: 0,
                owned: 0,
                readyClock: 0,
                held: sim.rules.campaign.blackCannons.sites.map(() => 0),
                raising: [],
                standing: [],
            };
    }

    // One tick (StrategySim.stepSimulation, before the tick's commands).
    static beforeCommands(sim) {
        const state = sim.blackCannon;
        if (!state || CampaignMission.startTick(sim) === null) return;
        const spec = sim.rules.campaign.blackCannons,
            clock = CampaignMission.clock(sim),
            base = this.mainBase(sim);
        this.adopt(sim, state, clock);
        this.prune(sim, state, spec, base, clock);
        const owned = state.raising.length + state.standing.length;
        if (owned < state.owned) state.readyClock = clock + sim.time.ceilTicks(spec.againMs);
        if (base && owned < spec.max && clock >= state.readyClock)
            this.plan(sim, state, spec, base, clock);
        this.shoot(sim, state, spec, base, clock);
        state.owned = state.raising.length + state.standing.length;
        this.volleys(sim, state, spec, clock);
    }

    // A black cannon that has stood up since the last tick joins the list and spreads its field.
    static adopt(sim, state, clock) {
        const buildings = sim.buildings,
            { raising, standing } = state;
        for (let i = 0; i < buildings.length; i++) {
            const building = buildings[i];
            if (building.type !== BUILDING || building.alive === false) continue;
            let known = false;
            for (let k = 0; k < standing.length; k++)
                if (standing[k].id === building.id) {
                    known = true;
                    break;
                }
            if (known) continue;
            standing.push({ id: building.id, born: clock, shots: 0, site: building.rootSite });
            for (let k = raising.length - 1; k >= 0; k--)
                if (raising[k].site === building.rootSite) raising.splice(k, 1);
            BlightField.spread(sim, building, BuildingDefinition.get(BUILDING).blightPatch);
        }
    }

    // What is gone leaves the lists: a fallen cannon, a potato that will not stand any more, and with the main base
    // gone every landing still only planned. A potato gone before it came down was shot out of the air: its direction
    // is held back.
    static prune(sim, state, spec, base, clock) {
        const { raising, standing } = state;
        let kept = 0;
        for (let i = 0; i < standing.length; i++) {
            const building = sim.buildingById.get(standing[i].id);
            if (building && building.alive !== false) standing[kept++] = standing[i];
        }
        standing.length = kept;
        kept = 0;
        for (let i = 0; i < raising.length; i++) {
            const entry = raising[i],
                potato = entry.shot ? this.potato(sim, entry.site) : null;
            if (potato && !potato.shell) entry.down = true;
            if (entry.shot ? potato : base) raising[kept++] = entry;
            else if (entry.shot && !entry.down) this.shotDown(sim, state, spec, entry.site, clock);
        }
        raising.length = kept;
    }

    static shotDown(sim, state, spec, site, clock) {
        const { sites } = spec,
            { x, y, way } = sites[site],
            until = clock + sim.time.ceilTicks(spec.shotDownMs);
        for (let i = 0; i < sites.length; i++) if (sites[i].way === way) state.held[i] = until;
        sim.events.push({ type: 'blackCannonShotDown', x, y });
    }

    // The potato raised for `site` as it is now: the soldier rooting (`unit`), the landing still to set it down
    // (`group`) or the shell in the air (`shell`). Null once it is none of these.
    static potato(sim, site) {
        const { units, projectiles, launchDeployments } = sim;
        for (let i = 0; i < units.length; i++)
            if (units[i].alive && units[i].rootsAs === BUILDING && units[i].rootSite === site)
                return { unit: units[i] };
        for (let i = 0; i < launchDeployments.length; i++) {
            const group = launchDeployments[i];
            if (group.rootsAs === BUILDING && group.rootSite === site && group.index < group.count)
                return { group };
        }
        for (let i = 0; i < projectiles.length; i++) {
            const payload = projectiles[i].payload;
            if (
                projectiles[i].alive !== false &&
                payload?.rootsAs === BUILDING &&
                payload.rootSite === site
            )
                return { shell: projectiles[i] };
        }
        return null;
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

    // Is a black cannon, raised or standing, already in the direction `way`?
    static taken(state, sites, way) {
        for (let i = 0; i < state.raising.length; i++)
            if (sites[state.raising[i].site].way === way) return true;
        for (let i = 0; i < state.standing.length; i++)
            if (sites[state.standing[i].site].way === way) return true;
        return false;
    }

    // The next site, in a direction no other black cannon is in, with the ticks of its shot and its landing.
    static plan(sim, state, spec, base, clock) {
        const { max, sites, startMs, warnMs } = spec;
        if (state.raised < max && clock < sim.time.ceilTicks(startMs[state.raised])) return;
        for (let k = 0; k < sites.length; k++) {
            const site = (state.cursor + k) % sites.length;
            if (clock < state.held[site] || this.taken(state, sites, sites[site].way)) continue;
            const flight = this.flightTicks(sim, base, sites[site]),
                fire = clock + Math.max(0, sim.time.ceilTicks(warnMs) - flight);
            state.raising.push({ site, fire, land: fire + flight, shot: false, down: false });
            state.cursor = (site + 1) % sites.length;
            state.raised++;
            return;
        }
    }

    // Ticks from the tick the shell leaves `base` to the tick it comes down at `aim` with nothing in its way: the
    // shell moves one step a tick from the muzzle, starting on the tick it is fired.
    static flightTicks(sim, base, aim) {
        const distance = Math.max(
                0,
                fixedMath.hypot(aim.x - base.x, aim.y - base.y) - LaunchRules.muzzleReach(base),
            ),
            step = LaunchRules.shellSpeed(SEED) / sim.tps,
            arrival = Math.max(ARRIVAL, step);
        return distance <= arrival ? 0 : Math.ceil((distance - arrival) / step);
    }

    // The announcements and the shots that are due now.
    static shoot(sim, state, spec, base, clock) {
        const { raising } = state,
            warn = sim.time.ceilTicks(spec.warnMs);
        for (let i = 0; i < raising.length; i++) {
            const entry = raising[i],
                { x, y } = spec.sites[entry.site];
            if (clock === Math.max(0, entry.land - warn))
                sim.events.push({
                    type: 'blackCannonWarn',
                    x,
                    y,
                    landTick: sim.tick - clock + entry.land,
                });
            if (entry.shot || clock < entry.fire) continue;
            const grows = { rootsAs: BUILDING, rootSite: entry.site };
            if (sim.fireScriptedVolley(SIDE, base, SEED, spec.sites[entry.site], 1, grows)) {
                entry.shot = true;
                sim.events.push({ type: 'blackCannonFired', x, y });
            } else raising.splice(i--, 1);
        }
    }

    // What the battle screen reads (StrategySim.snapshot): the announced landings not yet down, each at its site. A
    // soldier already down shows itself.
    static view(sim) {
        const state = sim.blackCannon;
        if (!state) return undefined;
        const spec = sim.rules.campaign.blackCannons,
            clock = CampaignMission.clock(sim),
            warn = sim.time.ceilTicks(spec.warnMs),
            coming = [];
        for (let i = 0; i < state.raising.length; i++) {
            const entry = state.raising[i];
            if (clock < entry.land - warn) continue;
            const place = spec.sites[entry.site];
            if (entry.shot) {
                const potato = this.potato(sim, entry.site);
                if (!potato || potato.unit) continue;
            }
            coming.push({
                x: place.x,
                y: place.y,
                landTick: sim.tick - clock + entry.land,
            });
        }
        return { coming };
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
                { count } = CampaignPace.scaleFormations([volley], sim.rules.campaign.pace)[0];
            sim.fireScriptedVolley(SIDE, cannon, volley.type, this.aim(sim, cannon, spec), count);
            entry.shots++;
        }
    }

    static aim(sim, cannon, spec) {
        const to = sim.unitRallyPoint({ side: SIDE }),
            dx = to.x - cannon.x,
            dy = to.y - cannon.y,
            length = fixedMath.hypot(dx, dy) || 1,
            reach = Math.max(LEAST_REACH, Math.min(spec.reach, length - SHORT_OF_TARGET));
        return {
            x: Math.round(cannon.x + (dx / length) * reach),
            y: Math.round(cannon.y + (dy / length) * reach),
        };
    }
}
