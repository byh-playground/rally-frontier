// Poise owns action resistance, not HP or the contact solver. Values are
// velocity deltas after the target's mass has been applied, in fixed-point units.
import { FP } from '../../core/config.js';
import { KnockbackRules } from '../../definitions/knockback-rules.js';

export class ImpactPoise {
    static initialState() {
        return { spentFP: 0, lastTick: 0, guardUntilTick: 0 };
    }

    static validateDefinition(id, spec) {
        if (
            !spec ||
            !['capacity', 'resetMs', 'guardMs', 'pushPct', 'committedPct'].every(
                (key) => Number.isSafeInteger(spec[key]) && spec[key] > 0,
            ) ||
            spec.pushPct > 100 ||
            spec.committedPct < 100
        )
            throw new Error(`병종 ${id}의 poise 설정이 잘못되었습니다.`);
    }

    // Action commitment adds super armor during a windup or an active skill.
    // Committed travel (roll/dash) already has its own collision immunity.
    static committed(unit) {
        return (
            unit.combat.windupPending() ||
            !!unit.spinAttack ||
            !!unit.sustain?.active ||
            unit.heroRoll?.phase === 'hop' ||
            ['windup', 'swing', 'pickup'].includes(unit.heroBowl?.action?.phase)
        );
    }

    static validateState(unit, spec, tick, time) {
        const state = unit.poise;
        if (!spec && state === undefined) return;
        if (
            !spec ||
            !state ||
            Object.keys(state).sort().join(',') !== 'guardUntilTick,lastTick,spentFP' ||
            !Number.isSafeInteger(state.spentFP) ||
            state.spentFP < 0 ||
            state.spentFP >= Math.round((spec.capacity * FP * spec.committedPct) / 100) ||
            !Number.isSafeInteger(state.lastTick) ||
            state.lastTick < 0 ||
            state.lastTick > tick ||
            (state.guardUntilTick === null
                ? state.spentFP !== 0 ||
                  !unit.impactMotion ||
                  !(unit.impactMotion.heightFP > 0 || unit.impactMotion.vzFP > 0)
                : !Number.isSafeInteger(state.guardUntilTick) ||
                  state.guardUntilTick < 0 ||
                  state.guardUntilTick > tick + time.ceilTicks(spec.guardMs))
        )
            throw new Error('게임 snapshot의 강인함 상태가 잘못되었습니다.');
    }
}

// Live capability transitions; the matching static rules still accept plain snapshot DTOs.
export const WithImpactPoise = (Base) =>
    class PoisedUnit extends Base {
        // Zero lift means a resisted shove. A broken posture has a bounded
        // interruption: no additional lift until actual landing and its guard end.
        absorbImpactLift(sim, spec, speedFP, liftFP) {
            const state = this.poise;
            if (
                liftFP <= 0 ||
                state.guardUntilTick === null ||
                sim.tick < state.guardUntilTick ||
                this.impactMotion?.heightFP > 0 ||
                this.impactMotion?.vzFP > 0
            )
                return 0;
            const capacityFP = spec.capacity * FP;
            const decay = Math.floor(
                (capacityFP * Math.max(0, sim.tick - state.lastTick)) /
                    Math.max(1, sim.time.ceilTicks(spec.resetMs)),
            );
            const limit = ImpactPoise.committed(this)
                ? Math.round((capacityFP * spec.committedPct) / 100)
                : capacityFP;
            state.spentFP = Math.max(0, state.spentFP - decay) + Math.max(0, speedFP);
            state.lastTick = sim.tick;
            if (state.spentFP < limit) return 0;
            state.spentFP = 0;
            state.guardUntilTick = null;
            return Math.max(liftFP, Math.round(capacityFP * KnockbackRules.liftRatio));
        }

        recoverLandingPoise(sim, spec) {
            const state = this.poise;
            if (state?.guardUntilTick !== null) return;
            state.spentFP = 0;
            state.lastTick = sim.tick;
            state.guardUntilTick = sim.tick + sim.time.ceilTicks(spec.guardMs);
        }
    };
