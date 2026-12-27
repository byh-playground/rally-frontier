import { FruitSpriteRenderer, FruitSpriteArt } from '../../render/fruit-sprite.js';

class BananaPose {
    // Banana's rig for the shared fruit hero renderer (src/render/fruit-sprite.js).
    static layers(data) {
        const { ground, parts, rest, restAngles, mirrored } = data;
        const shapes = {
            farBoot: 'boot',
            nearBoot: 'boot',
            farArm: 'arm',
            nearArm: 'arm',
            face: 'neutral',
            heldBoomerang: 'boomerang',
            body: 'body',
        };
        const gripOffset = parts.arm.grip.map((value, index) => value - parts.arm.pivot[index]);
        return data.layers.map((id) => ({
            id,
            part: shapes[id],
            parent: id === 'heldBoomerang' ? 'nearArm' : null,
            position: (id === 'heldBoomerang'
                ? rest.nearArm.map((v, i) => v + gripOffset[i])
                : rest[id]
            ).map((v, i) => v - ground[i]),
            rotation: restAngles[id] ?? 0,
            mirror: mirrored.includes(id),
            pivot: id === 'heldBoomerang' ? parts.boomerang.grip : undefined,
        }));
    }
}

export const BANANA_RIG = Object.freeze({
    file: 'rig.json',
    layers: BananaPose.layers,
    arm: 'nearArm',
    combatAmmo: 'boomerang',
});

// This unit's sprite contract (src/units/define-unit.js), loaded only by the page, never the Worker.
export const SPRITE = Object.freeze({
    load: () => FruitSpriteArt.resources.loadFruitSpriteCanvas('banana', BANANA_RIG),
    renderer: FruitSpriteRenderer,
    portrait: (source, width) => FruitSpriteArt.resources.fruitSpritePortrait(source, width),
    heroBasic: true,
    fruitAttack: true,
    groundY: 0,
    motion: Object.freeze({
        juice: [1, 0.88, 0.35],
        stain: [0.86, 0.68, 0.12],
        spark: [0.3, 1, 0.32],
        ownFacing: true,
        walkMs: 600,
    }),
});
