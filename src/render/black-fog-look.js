// The black fog (검은 안개, definitions/creatures.js), its whisper and the blight roots (sim/blight-field.js) on screen. Every picture is one rectangle of
// one image (assets/boss/black-fog.svg) rasterized at boot and uploaded with the other game art, so the body, its
// range and every whispered soldier's two marks are quads of one atlas batch: nothing is compiled or uploaded during
// a match, and the draw count does not follow the number of soldiers.
import { RequiredAsset } from '../core/required-asset.js';

const FILE = new URL('../../assets/boss/black-fog.svg', import.meta.url);
const WIDTH = 756,
    HEIGHT = 724;
// [x, y, width, height] in the image, then the picture's anchor inside that rectangle.
export const BLACK_FOG_SLOTS = Object.freeze({
    normal: [0, 0, 360, 290, 180, 252],
    small: [360, 0, 360, 290, 180, 252],
    range: [0, 290, 432, 264, 216, 132],
    ring1: [432, 290, 108, 76, 54, 38],
    ring2: [540, 290, 108, 76, 54, 38],
    ring3: [648, 290, 108, 76, 54, 38],
    // The dots are anchored at the soldier's feet, like its ring: they float 102 art units above them.
    dots1: [432, 366, 108, 76, 54, 140],
    dots2: [540, 366, 108, 76, 54, 140],
    dots3: [648, 366, 108, 76, 54, 140],
    root: [0, 554, 200, 170, 100, 128],
});
const RINGS = Object.freeze(['ring1', 'ring2', 'ring3']),
    DOTS = Object.freeze(['dots1', 'dots2', 'dots3']);

export const BLACK_FOG_LOOK = Object.freeze({
    // World units one art unit takes: the body at about 70% of the approved draft.
    bodyUnit: 0.5,
    // The same for a blight root: its bulb spans its body (BuildingDefinition 'blight-root' `size`).
    rootUnit: 0.675,
    // The same for a whispered soldier's marks.
    markUnit: 0.68,
    // The range picture's half width in art units (its ground ellipse).
    rangeRadius: 208,
    // Below this health share the body is the small picture with its lumps flown off.
    smallBelow: 0.5,
});

export class BlackFogLook {
    static async loadBlackFogImage() {
        return RequiredAsset.requireAsset(FILE, async () => {
            const response = await RequiredAsset.fetchAsset(FILE, { cache: 'no-cache' });
            const url = URL.createObjectURL(
                new Blob([await response.text()], { type: 'image/svg+xml' }),
            );
            try {
                const image = new Image();
                image.src = url;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = WIDTH;
                canvas.height = HEIGHT;
                canvas.getContext('2d').drawImage(image, 0, 0, WIDTH, HEIGHT);
                return canvas;
            } finally {
                URL.revokeObjectURL(url);
            }
        });
    }

    constructor(context, image) {
        this.context = context;
        const atlas = context.device.textureAtlas,
            region = atlas.allocate(image.width, image.height, { filter: 'linear' });
        try {
            atlas.upload(region, image);
        } catch (error) {
            atlas.release(region);
            throw error;
        }
        this.region = region;
        const { width, height } = region.atlas;
        this.quads = Object.fromEntries(
            Object.entries(BLACK_FOG_SLOTS).map(([name, [x, y, w, h, ax, ay]]) => [
                name,
                {
                    layer: region.layer,
                    filter: region.filter,
                    uvRects: Float32Array.of(
                        (region.x + x) / width,
                        (region.y + y) / height,
                        w / width,
                        h / height,
                    ),
                    localRects: Float32Array.of(-ax, -ay, w, h),
                    matrix: new Float32Array([1, 0, 0, 1, 0, 0]),
                },
            ]),
        );
        context.onDispose(() => this.dispose());
    }

    // One picture with its anchor at canvas (x, y), `sx` by `sy` canvas pixels per art unit.
    draw(name, x, y, sx, sy, depth) {
        const quad = this.quads[name],
            m = quad.matrix;
        m[0] = sx;
        m[3] = sy;
        m[4] = x;
        m[5] = y;
        this.context.depth = depth;
        this.context.drawQuads(quad);
    }

    // The body's picture and its size share at this health: it shrinks as it is hit and becomes the scattered
    // picture below half health.
    static body(health) {
        return health < BLACK_FOG_LOOK.smallBelow
            ? { picture: 'small', scale: 0.95 + 0.6 * health, height: 150 }
            : { picture: 'normal', scale: 0.6 + 0.4 * health, height: 220 };
    }

    // How far above its feet the drawn body reaches, in art units (where its health bar goes).
    static bodyHeight(health) {
        const { scale, height } = this.body(health);
        return scale * height;
    }

    // The body with its feet at canvas (x, y), `unit` canvas pixels per art unit at full health.
    drawBody(x, y, unit, health, depth) {
        const { picture, scale } = BlackFogLook.body(health);
        this.draw(picture, x, y, unit * scale, unit * scale, depth);
    }

    // A whispered soldier's marks, `step` 0..2: the ring under its feet and the dots over its head.
    drawRing(step, x, y, unit) {
        this.draw(RINGS[step], x, y, unit, unit, 0);
    }
    drawDots(step, x, y, unit) {
        this.draw(DOTS[step], x, y, unit, unit, 0);
    }

    // Every picture once, for the boot's resource preparation.
    prepare() {
        for (const name of Object.keys(BLACK_FOG_SLOTS)) this.draw(name, 0, 0, 1, 1, 0);
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        this.context.device.textureAtlas.release(this.region);
        return true;
    }
}
