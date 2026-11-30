import { scaleFormations } from '../definitions/campaign-pace.js';
import { CampaignDefense } from './campaign-defense.js';
// The gap between the soldiers of a formation that names none.
const FORMATION_SPACING = 34;

// Authored campaign beats issue ordinary spawns, captures and launch commands.
// Their progress belongs to the authoritative simulation and rolls back with it.
export class CampaignMission {
    static initialize(sim) {
        const mission = sim.rules.campaign?.mission;
        if (!mission) return null;

        if (mission.startingPremium)
            for (const [side, amount] of mission.startingPremium.entries())
                sim.creditResources(side, amount, 'premium');
        this.spawnFormations(sim, mission.formations);
        if (mission.guard) CampaignDefense.check(sim, mission.guard);

        // A survival defence keeps every timing in ticks of the mission's clock (`clock`) converted once from the
        // stage's ms.
        return {
            firstCaptureComplete:
                !mission.firstCapture || this.point(sim, mission.firstCapture).owner === 0,
            waveIndex: -1,
            phase: mission.surviveMs ? 'defend' : 'complete',
            nextWaveTick: mission.waves?.length ? this.waveTick(sim, mission.waves[0]) : null,
            endTick: mission.surviveMs ? Math.max(1, sim.time.ceilTicks(mission.surviveMs)) : null,
            // The cannon whose fall lost the stage (CampaignDefense), null while all stand.
            lostPoint: null,
        };
    }

    static point(sim, id) {
        const point = sim.capturePoints.find((candidate) => candidate.id === id);
        if (!point) throw new Error(`캠페인 임무 거점이 없습니다: ${id}`);
        return point;
    }

    static spawnFormations(sim, formations = []) {
        const enemies = [];
        for (const formation of formations) {
            const {
                type,
                x,
                y,
                count,
                columns = count,
                spacing = FORMATION_SPACING,
                side = 1,
                hold,
                hp,
                whisperRadius,
                whisperDelayMs,
                maxRoots,
            } = formation;
            const rows = Math.ceil(count / columns);
            for (let i = 0; i < count; i++) {
                const row = Math.floor(i / columns),
                    rowCount = Math.min(columns, count - row * columns),
                    dx = ((i % columns) - (rowCount - 1) / 2) * spacing,
                    dy = (row - (rows - 1) / 2) * spacing;
                const unit = sim.spawnUnit(side, type, x + dx, y + dy);
                // A weaker one than its Definition (a stage's small black fog).
                if (hp) unit.hp = unit.maxHp = hp;
                if (whisperRadius) unit.whisperRadius = whisperRadius;
                if (whisperDelayMs) unit.whisperDelayMs = whisperDelayMs;
                // A fog's own limit on its roots (BlightField), 0 for none.
                if (maxRoots !== undefined) unit.maxRoots = maxRoots;
                // A garrison keeps its post and fights what comes into reach; it does not march on the base.
                if (hold) unit.holdPost = { x: unit.x, y: unit.y };
                if (side === 1) enemies.push(unit.id);
            }
        }
        return enemies;
    }

    // An attack wave arrives the way every attack in the game does: the enemy's main cannon fires it at the
    // formation's place (StrategySim.fireScriptedVolley), so the player sees where it comes from and can shoot the
    // shells down. A garrison (`hold`), a hero, a formation of the player's side, or any formation when the enemy has
    // no cannon left, is placed on the ground as before.
    static launchWave(sim, formations = []) {
        const cannon = sim.launchCannons(1)[0],
            placed = [];
        for (const formation of formations) {
            const { type, x, y, count, side = 1, hold } = formation;
            if (
                !cannon ||
                hold ||
                side !== 1 ||
                !sim.fireScriptedVolley(1, cannon, type, { x, y }, count)
            )
                placed.push(formation);
        }
        return this.spawnFormations(sim, placed);
    }

    // The ground one formation stands on, as a circle around its middle (what a gathering fog covers, FogArrival).
    static formationRadius({ count, columns = count, spacing = FORMATION_SPACING }) {
        return (Math.hypot(Math.min(columns, count), Math.ceil(count / columns)) * spacing) / 2;
    }

    // The mission's clock, the one place every mission timing a stage declares in ms reads its tick from (defence
    // waves, the survival countdown, fog arrivals, black cannons, the enemy's target, blight field growth and root
    // planting, the enemy AI's start, a side goal's time).
    // `startTick` is the match tick the mission started: 0, or in a stage with a practice (CampaignPractice) the tick
    // the practice ended, null while it runs. `clock` is the ticks since then: the match tick itself in every match
    // without a practice, held at 0 while a practice runs. Both read `tick` and `campaignPractice` only, so they take
    // the simulation, its saved state or its snapshot alike.
    static startTick(sim) {
        return sim.campaignPractice ? sim.campaignPractice.doneTick : 0;
    }
    static clock(sim) {
        const start = this.startTick(sim);
        return start === null ? 0 : sim.tick - start;
    }

    // A wave's tick on the mission's clock.
    static waveTick(sim, wave) {
        return Math.max(1, sim.time.ceilTicks(wave.atMs));
    }

    // Attacks arrive on the clock: each wave spawns at its own `atMs` whether or not the earlier ones still stand.
    static beforeCommands(sim) {
        const state = sim.campaignMission;
        if (!state) return;
        const { waves, guard } = sim.rules.campaign.mission,
            clock = this.clock(sim);
        if (guard) CampaignDefense.announce(sim, guard, clock);
        while (state.nextWaveTick !== null && clock >= state.nextWaveTick) {
            state.waveIndex++;
            this.launchWave(
                sim,
                scaleFormations(waves[state.waveIndex].formations, sim.rules.campaign.pace),
            );
            const next = waves[state.waveIndex + 1];
            state.nextWaveTick = next ? this.waveTick(sim, next) : null;
        }
    }

    static resolve(sim, winner) {
        const state = sim.campaignMission;
        if (!state) return winner;
        const campaign = sim.rules.campaign,
            mission = campaign.mission;
        // Losing any one of the cannons it keeps loses the defence, the main base among them.
        if (state.phase === 'defend' && mission.guard) {
            const lost = CampaignDefense.lost(sim, mission.guard);
            if (lost !== null) {
                state.lostPoint = lost;
                return winner === 'draw' ? winner : 'guest';
            }
        }
        if (winner === 'guest' || winner === 'draw') return winner;
        if (!state.firstCaptureComplete && this.point(sim, mission.firstCapture).owner === 0)
            state.firstCaptureComplete = true;

        if (state.phase === 'defend') {
            // The enemy base falling does not end a defence early.
            if (this.clock(sim) < state.endTick) return null;
            state.phase = 'complete';
        }
        if (mission.surviveMs) return 'host';

        if (!state.firstCaptureComplete) return null;
        return winner;
    }

    static snapshot(state) {
        if (!state) return null;
        const { firstCaptureComplete, waveIndex, phase, nextWaveTick, endTick, lostPoint } = state;
        return {
            firstCaptureComplete,
            waveIndex,
            phase,
            nextWaveTick,
            endTick,
            lostPoint,
        };
    }

    static validate(state, mission) {
        const value = state.campaignMission;
        if (!mission) {
            if (value == null) return;
            throw new Error('게임 snapshot에 캠페인 임무 상태가 있습니다.');
        }
        const waveCount = mission.waves?.length ?? 0;
        const survive = !!mission.surviveMs;
        if (
            !value ||
            typeof value.firstCaptureComplete !== 'boolean' ||
            (!mission.firstCapture && !value.firstCaptureComplete) ||
            !Number.isSafeInteger(value.waveIndex) ||
            value.waveIndex < -1 ||
            value.waveIndex >= waveCount ||
            !['defend', 'complete'].includes(value.phase) ||
            (!survive && value.phase !== 'complete') ||
            (value.waveIndex + 1 < waveCount
                ? !Number.isSafeInteger(value.nextWaveTick) ||
                  value.nextWaveTick <= this.clock(state)
                : value.nextWaveTick !== null) ||
            (survive
                ? !Number.isSafeInteger(value.endTick) || value.endTick < 1
                : value.endTick !== null) ||
            (value.lostPoint !== null &&
                (value.phase !== 'defend' ||
                    !mission.guard?.cannons.some(({ point }) => point === value.lostPoint)))
        )
            throw new Error('게임 snapshot의 캠페인 임무 상태가 잘못되었습니다.');
    }
}
