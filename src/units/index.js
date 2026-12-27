// Every card in the game. Adding a unit: create its folder (see ./define-unit.js) and list it here.
// Order is the deck order (heroes first), the starter deck, the result-stat rows and the sprite atlas order.
import { Watermelon } from './watermelon/index.js';
import { Banana } from './banana/index.js';
import { Grape } from './grape/index.js';
import { Melon } from './melon/index.js';
import { Rice } from './rice/index.js';
import { Pea } from './pea/index.js';
import { Corn } from './corn/index.js';
import { Popcorn } from './popcorn/index.js';
import { Millet } from './millet/index.js';
import { Chestnut } from './chestnut/index.js';
import { Redbean } from './redbean/index.js';
import { Acorn } from './acorn/index.js';
import { SunflowerSeed } from './sunflower-seed/index.js';
import { Peanut } from './peanut/index.js';
import { StickyRice } from './sticky-rice/index.js';
import { Potato } from './potato/index.js';
import { BlackBean } from './black-bean/index.js';
import { Coconut } from './coconut/index.js';
import { Dandelion } from './dandelion/index.js';
import { Chili } from './chili/index.js';
import { Cotton } from './cotton/index.js';
import { Sesame } from './sesame/index.js';
import { Buckwheat } from './buckwheat/index.js';
import { Walnut } from './walnut/index.js';
import { Ginkgo } from './ginkgo/index.js';
import { Plum } from './plum/index.js';
import { PineNut } from './pine-nut/index.js';

export const UNITS = Object.freeze([
    Watermelon,
    Banana,
    Grape,
    Melon,
    Rice,
    Pea,
    Corn,
    Popcorn,
    Millet,
    Chestnut,
    Redbean,
    Acorn,
    SunflowerSeed,
    Peanut,
    StickyRice,
    Potato,
    BlackBean,
    Coconut,
    Dandelion,
    Chili,
    Cotton,
    Sesame,
    Buckwheat,
    Walnut,
    Ginkgo,
    Plum,
    PineNut,
]);

// Presentation catalog. The authored records remain the read-only unit definition DTOs.
export class UnitCatalog {
    static #cards = new Map();
    static {
        for (const card of UNITS) {
            if (UnitCatalog.#cards.has(card.id)) throw new Error('병종 id가 겹칩니다: ' + card.id);
            UnitCatalog.#cards.set(card.id, card);
        }
    }
    static card(id) {
        return UnitCatalog.#cards.get(id) || null;
    }
}
