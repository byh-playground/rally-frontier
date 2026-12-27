// The whisper (속삭임, capability `whisper`: radius, companionRadius, delayMs; a unit's own `whisperRadius` replaces
// the radius, and its `whisperDelayMs` the delay). A soldier of the other side inside a whisperer's radius with no living ground ally within
// `companionRadius` is being whispered to; after `delayMs` of that in a row it joins the whisperer's side
// (StrategySim.changeUnitSide, the rule a spore sac's freed captive follows) and is blighted where the stage's enemy
// is. An ally arriving, or leaving the radius, ends the progress. Heroes, bound captives, practice targets, flying
// soldiers and a soldier on a muzzle or rolling are not whispered to; buildings never are. A turned soldier stays
// turned, whatever becomes of the whisperer.
// State: `unit.whispered { since, due }` (the tick it began and the tick the soldier turns, exactly while it goes on)
// and `sim.whispering` (a whisperer has been created in this match). Neither exists in a match without one.
import { UnitDefinition } from '../../definitions/units.js';
import { Blight } from '../blight.js';
import { CampaignPractice } from '../campaign-practice.js';
import { IndexList } from '../index-list.js';
import { LaunchRules } from '../launch-rules.js';
import { SporeSac } from '../spore-sac.js';
import { CannonRider } from './cannon-rider.js';
import { RollingBody } from './rolling-body.js';

const HEARING = new IndexList(),
    COMPANIONS = new IndexList();
// Scratch of one update, by unit index: the delay (ticks) of the whisper the unit hears now, 0 for none.

export class UnitWhisper {
    // Reusable scratch, never serialized: one synchronous resolver operates at a time.
    static #heard = new Int32Array(256);
    // A unit created now (StrategySim.spawnUnit).
    static created(sim, definition) {
        if (definition.whisper) sim.whispering = true;
    }

    static canHear(unit) {
        return (
            !LaunchRules.isHeroType(unit.type) &&
            !UnitDefinition.get(unit.type).whisper &&
            !SporeSac.bound(unit) &&
            !CampaignPractice.target(unit) &&
            !(unit.cannonRide && CannonRider.occupiesMuzzle(unit.cannonRide)) &&
            unit.stickyCling?.buildingId == null &&
            !RollingBody.rolling(unit)
        );
    }

    // Is a living ground ally of `unit` within `radius`?
    static accompanied(sim, unit, radius) {
        const found = sim.nearbyUnits(unit.x, unit.y, radius, unit.side, COMPANIONS);
        for (let k = 0; k < found; k++) {
            const ally = sim.units[COMPANIONS.items[k]];
            if (ally === unit || !ally.alive) continue;
            const dx = ally.x - unit.x,
                dy = ally.y - unit.y;
            if (dx * dx + dy * dy <= radius * radius) return true;
        }
        return false;
    }

    // Once per tick, on the tick's final positions (StrategySim.stepSimulation). Everyone is judged first and turned
    // after, so the order of the units does not decide who was alone.
    static update(sim) {
        if (!sim.whispering) return;
        const units = sim.units,
            count = units.length;
        if (UnitWhisper.#heard.length < count) UnitWhisper.#heard = new Int32Array(count * 2);
        UnitWhisper.#heard.fill(0, 0, count);
        for (let i = 0; i < count; i++) {
            const source = units[i];
            if (!source.alive) continue;
            const spec = UnitDefinition.get(source.type).whisper;
            if (!spec) continue;
            const radius = source.whisperRadius ?? spec.radius,
                // The ground layer only: a flying soldier is in another one.
                found = sim.nearbyUnits(source.x, source.y, radius, 1 - source.side, HEARING);
            for (let k = 0; k < found; k++) {
                const index = HEARING.items[k],
                    unit = units[index];
                if (UnitWhisper.#heard[index] || !unit.alive || !this.canHear(unit)) continue;
                const dx = unit.x - source.x,
                    dy = unit.y - source.y;
                if (
                    dx * dx + dy * dy > radius * radius ||
                    this.accompanied(sim, unit, spec.companionRadius)
                )
                    continue;
                UnitWhisper.#heard[index] = sim.time.ceilTicks(
                    source.whisperDelayMs ?? spec.delayMs,
                );
            }
        }
        for (let i = 0; i < count; i++) {
            const unit = units[i];
            if (!UnitWhisper.#heard[i]) {
                if (unit.whispered !== undefined) unit.silenceWhisper();
            } else if (unit.whispered === undefined)
                unit.hearWhisper(sim.tick, UnitWhisper.#heard[i]);
            else if (sim.tick >= unit.whispered.due) this.turn(sim, unit);
        }
    }

    static turn(sim, unit) {
        unit.silenceWhisper();
        sim.changeUnitSide(unit, 1 - unit.side);
        Blight.mark(sim, unit);
        sim.events.push({
            type: 'whisperTurn',
            id: unit.id,
            unitType: unit.type,
            side: unit.side,
            x: unit.x,
            y: unit.y,
        });
    }
}
