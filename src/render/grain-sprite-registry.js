// Every unit's sprite contract, in UNITS order (the atlas allocation order,
// also used by the initial GPU layer estimator). The contracts are static
// imports of this page-realm registry only: the simulation Worker reads
// UNITS but never this module, so it never loads art, and the browser
// bundle carries all sprites in its shared chunks instead of one dynamic
// chunk request per unit at boot.
import { UNITS } from '../units/index.js';
import { BlackFogLook } from './black-fog-look.js';
import { BowlingBallArt } from './bowling-ball-image.js';
import { PaintedShells } from './painted-shells.js';

// The other boot art loaders ride this module's chunk: gamekit.js imports
// the registry once instead of four separate dynamic chunks at boot.

import { SPRITE as WatermelonSprite } from '../units/watermelon/sprite.js';
import { SPRITE as BananaSprite } from '../units/banana/sprite.js';
import { SPRITE as GrapeSprite } from '../units/grape/sprite.js';
import { SPRITE as MelonSprite } from '../units/melon/sprite.js';
import { SPRITE as RiceSprite } from '../units/rice/sprite.js';
import { SPRITE as PeaSprite } from '../units/pea/sprite.js';
import { SPRITE as CornSprite } from '../units/corn/sprite.js';
import { SPRITE as PopcornSprite } from '../units/popcorn/sprite.js';
import { SPRITE as MilletSprite } from '../units/millet/sprite.js';
import { SPRITE as ChestnutSprite } from '../units/chestnut/sprite.js';
import { SPRITE as RedbeanSprite } from '../units/redbean/sprite.js';
import { SPRITE as AcornSprite } from '../units/acorn/sprite.js';
import { SPRITE as SunflowerSeedSprite } from '../units/sunflower-seed/sprite.js';
import { SPRITE as PeanutSprite } from '../units/peanut/sprite.js';
import { SPRITE as StickyRiceSprite } from '../units/sticky-rice/sprite.js';
import { SPRITE as PotatoSprite } from '../units/potato/sprite.js';
import { SPRITE as BlackBeanSprite } from '../units/black-bean/sprite.js';
import { SPRITE as CoconutSprite } from '../units/coconut/sprite.js';
import { SPRITE as DandelionSprite } from '../units/dandelion/sprite.js';
import { SPRITE as ChiliSprite } from '../units/chili/sprite.js';
import { SPRITE as CottonSprite } from '../units/cotton/sprite.js';
import { SPRITE as SesameSprite } from '../units/sesame/sprite.js';
import { SPRITE as BuckwheatSprite } from '../units/buckwheat/sprite.js';
import { SPRITE as WalnutSprite } from '../units/walnut/sprite.js';
import { SPRITE as GinkgoSprite } from '../units/ginkgo/sprite.js';
import { SPRITE as PlumSprite } from '../units/plum/sprite.js';
import { SPRITE as PineNutSprite } from '../units/pine-nut/sprite.js';
class GrainSpriteRegistry {
    contracts = {};
    // `boot` is the GameKit startup progress: one item per sprite source. Sources load concurrently;
    // cards that share a loader (the two beans) share one canvas and one atlas allocation.
    async loadGrainSpriteCanvases(boot) {
        UNITS.forEach((card, index) => (this.contracts[card.id] = SPECS[index]));
        Object.freeze(this.contracts);
        const loaders = [...new Set(SPECS.map((spec) => spec.load))];
        boot.begin('sprites', loaders.length);
        const canvases = new Map(
            await Promise.all(
                loaders.map(async (load) => {
                    const canvas = await load();
                    boot.advance('sprites');
                    return [load, canvas];
                }),
            ),
        );
        return Object.freeze(
            Object.fromEntries(
                UNITS.map((card, index) => [card.id, canvases.get(SPECS[index].load)]),
            ),
        );
    }
}

const SPECS = Object.freeze([
    WatermelonSprite,
    BananaSprite,
    GrapeSprite,
    MelonSprite,
    RiceSprite,
    PeaSprite,
    CornSprite,
    PopcornSprite,
    MilletSprite,
    ChestnutSprite,
    RedbeanSprite,
    AcornSprite,
    SunflowerSeedSprite,
    PeanutSprite,
    StickyRiceSprite,
    PotatoSprite,
    BlackBeanSprite,
    CoconutSprite,
    DandelionSprite,
    ChiliSprite,
    CottonSprite,
    SesameSprite,
    BuckwheatSprite,
    WalnutSprite,
    GinkgoSprite,
    PlumSprite,
    PineNutSprite,
]);
if (SPECS.length !== UNITS.length) throw new Error('Sprite registry must cover every unit');

// Filled once by loadGrainSpriteCanvases before any renderer, portrait or showcase reads it.
export const grainSprites = new GrainSpriteRegistry();
export const GRAIN_SPRITES = grainSprites.contracts;

export { BlackFogLook, BowlingBallArt, PaintedShells };
