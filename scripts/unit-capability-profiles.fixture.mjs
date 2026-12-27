import { Unit } from '../src/sim/entities.js';
import { StickyCling } from '../src/sim/capabilities/sticky-cling.js';
import { UnitFlight } from '../src/sim/capabilities/unit-flight.js';
import { SustainedAttack } from '../src/sim/capabilities/sustained-attack.js';
import { SimulationTiming } from '../src/core/simulation-timing.js';
import { BuildingDefinition } from '../src/definitions/buildings.js';
import { UnitDefinition } from '../src/definitions/units.js';

globalThis.testUnitProfiles = () => {
    const mk = (type, id) => new Unit({ id, type, side: 0, alive: true, hp: 10, maxHp: 10 });
    const plain = mk('rice', 'rice'),
        millet = mk('millet', 'm'),
        peanut = mk('peanut', 'p'),
        sticky = mk('sticky-rice', 's'),
        other = mk('sticky-rice', 's2'),
        dandelion = mk('dandelion', 'd'),
        redbean = mk('redbean', 'red'),
        banana = mk('banana', 'b'),
        chili = mk('chili', 'c');
    const building = {
            id: 'tower',
            type: BuildingDefinition.forRole('outpost'),
            side: 1,
            alive: true,
        },
        state = {
            tick: 7,
            tps: 10,
            time: SimulationTiming.time(10),
            units: [sticky, other],
            buildings: [building],
        };
    const results = {
        sameContact:
            millet.constructor === peanut.constructor && sticky instanceof millet.constructor,
        legacyAndFactory: Unit.create({ type: sticky.type }).constructor === sticky.constructor,
        capabilities: [
            plain.chargeContact,
            millet.tryCling,
            redbean.startAttackLeap,
            banana.absorbImpactLift,
            dandelion.setFlightFormation,
        ].map((x) => typeof x),
        inert: typeof structuredClone(sticky.toState()).tryCling === 'undefined',
        started: sticky.tryCling(state, building),
        exclusive: !other.tryCling(state, building),
        plainHolds: StickyCling.clingerOf(
            { ...state, units: state.units.map((x) => x.toState()) },
            building,
        )?.id,
    };
    const restored = Unit.fromState(sticky.toState('save'));
    results.restored =
        restored.constructor === sticky.constructor &&
        restored.stickyCling !== sticky.stickyCling &&
        restored.stickyCling.buildingId === building.id;
    sticky.releaseCling();
    results.released =
        other.tryCling(state, building) && restored.stickyCling.buildingId === building.id;
    dandelion.setFlightFormation(5, 7);
    results.grounded = !UnitFlight.airborne(dandelion.toState());
    const spec = UnitDefinition.get(chili.type).sustain;
    chili.sustain.start(state, spec);
    const copy = Unit.fromState(chili.toState('save'));
    const dto = chili.toState();
    results.timer =
        copy.sustain instanceof SustainedAttack &&
        copy.sustain !== chili.sustain &&
        typeof dto.sustain.takeTick === 'undefined';
    const phased = {};
    SustainedAttack.phases(dto.sustain, spec, state.tps, phased);
    results.active = phased.startTick === state.tick && phased.endTick > state.tick;
    state.tick = copy.sustain.nextTick;
    results.tick =
        copy.sustain.takeTick(state, spec) && copy.sustain.ticks === 1 && chili.sustain.ticks === 0;
    return results;
};
