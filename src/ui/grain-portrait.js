import { RallyGamekit } from '../core/gamekit.js';
import { GRAIN_SPRITES } from '../render/grain-sprite-registry.js';
class GrainPortrait {
    #images = new Map();
    grainPortrait(type, compiled, width = 160) {
        const KEY = type + ':' + width;
        if (!this.#images.has(KEY)) {
            this.#images.set(KEY, GrainPortrait.renderPortrait(type, compiled, width));
        }
        return this.#images.get(KEY);
    }
    static async renderPortrait(type, compiled, width) {
        const sprite = GRAIN_SPRITES[type];
        if (sprite) return sprite.portrait(globalThis.RallySpriteCanvases[type], width);
        const [VX, VY, VW, VH] = compiled.viewBox,
            SCALE = width / VW,
            BODY = new Image();
        BODY.src = new URL('../../assets/units/' + type + '.svg', import.meta.url).href;
        await BODY.decode();
        const CANVAS = document.createElement('canvas');
        CANVAS.width = width;
        CANVAS.height = Math.round(VH * SCALE);
        const C = CANVAS.getContext('2d');
        C.drawImage(BODY, 0, 0, CANVAS.width, CANVAS.height);
        C.setTransform(SCALE, 0, 0, SCALE, -VX * SCALE, -VY * SCALE);
        drawFacePaths(C, compiled, 'neutral');
        return CANVAS.toDataURL('image/png');
    }
}

const { drawFacePaths } = RallyGamekit;

// Title and card portraits use the same artwork as the battlefield.
export const grainPortraits = new GrainPortrait();
