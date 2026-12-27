import { fixedMath } from '../../core/simulation-math.js';
// Retreating to a blight root (the black fog, Unit Definition `retreat { retreatHp, advanceHp }`): the soldier is
// played as a player plays a hero, switching between walking on and going back. At `retreatHp` of its whole health or
// less it turns to the nearest living root, walks there and stands, healing on the field (BlightField `onCreep`),
// until it has `advanceHp` again; then it walks on. With no living root it does not retreat. A root broken on the way
// makes it take the next nearest. `unit.retreating` is the only state and exists only while it retreats; it neither
// attacks nor plants then (its whisper goes on).
import { NavigationGoal, UnitMotion } from '../navigation.js';

// It stops this far outside the root's body.
const ARRIVAL_GAP = 10;

export class FieldRetreat {
    // The nearest living root's field, or null.
    static nearestRoot(sim, unit) {
        const patches = sim.blightField?.patches;
        let best = null,
            bestDistance = Infinity;
        if (patches)
            for (let i = 0; i < patches.length; i++) {
                const patch = patches[i];
                // A building's own small field (`minor`, BlightField.spread) is no root to go back to.
                if (patch.broken || patch.minor !== undefined) continue;
                const distance = fixedMath.hypot(patch.x - unit.x, patch.y - unit.y);
                if (distance < bestDistance) {
                    best = patch;
                    bestDistance = distance;
                }
            }
        return best;
    }
}
// Available only on a retreat-capable definition; route/mode belong to this unit.
export const WithFieldRetreat = (Base) =>
    class extends Base {
        // One turn of the soldier (StrategySim.updateCombat): true while it retreats, which replaces its fighting.
        retreatFromBattle(sim, d) {
            const unit = this;
            const { retreatHp, advanceHp } = d.retreat;
            if (!unit.retreating && unit.hp > unit.maxHp * retreatHp) return false;
            const root =
                unit.hp < unit.maxHp * advanceHp ? FieldRetreat.nearestRoot(sim, unit) : null;
            if (!root) {
                if (unit.retreating) {
                    delete unit.retreating;
                    unit.route = null;
                }
                return false;
            }
            unit.retreating = true;
            unit.combat.cancelWindup();
            unit.clearCombatTarget();
            if (!UnitMotion.isGrounded(unit)) return true;
            const building = sim.buildingById.get(root.id),
                reach = sim.buildingClearanceDistance(unit, building) + ARRIVAL_GAP;
            if (fixedMath.hypot(root.x - unit.x, root.y - unit.y) <= reach) return true;
            sim.moveToGoal(
                unit,
                NavigationGoal.range(root.x, root.y, reach - ARRIVAL_GAP / 2, 0, true, true),
                (d.speed * sim.timedModifierPct(unit, 'movePct')) / 100,
                { path: 'route' },
            );
            return true;
        }
    };
