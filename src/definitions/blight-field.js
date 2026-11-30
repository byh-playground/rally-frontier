// The blight field (감염 밭, sim/blight-field.js): the ground around a blight root. Distances are world units,
// times are ms. All numbers are first drafts. The root's own health and size are BuildingDefinition 'blight-root'.
export const BlightFieldDefinition = Object.freeze({
    // A root's field starts this wide and widens by `growStep` every `growEveryMs`, up to `maxRadius`.
    startRadius: 50,
    growStep: 25,
    growEveryMs: 3000,
    maxRadius: 200,
    // The field of a broken root dries up from its edge: it narrows by `witherStep` every `witherEveryMs`.
    witherStep: 25,
    witherEveryMs: 1000,
    // Each of the player's ground soldiers and heroes standing on a field loses this every `damageEveryMs`.
    damage: 5,
    damageEveryMs: 1000,
    // The blight's own ground soldiers, heroes and the fog standing on a field: they walk at `movePct`, take
    // `damageTakenScale` of every hit and, while hurt, heal `regenPctPerSec` percent of their whole health a second
    // (paid on every field pulse, `damageEveryMs`).
    onCreep: Object.freeze({ movePct: 125, damageTakenScale: 0.75, regenPctPerSec: 2 }),
    // A planted root keeps at least these distances from another living root and from a capture point, and this
    // much open ground between its body and any building's.
    plant: Object.freeze({ rootSpacing: 100, captureSpacing: 150, buildingGap: 40 }),
});
