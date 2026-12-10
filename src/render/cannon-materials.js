import { BuildingDefinition } from '../definitions/buildings.js';
import { WORLD_SUN } from './world-cel.js';

// Measurements are local to the two existing SVG viewBoxes, not world weapon dimensions.
const SHAPES = Object.freeze({
    cannon: {
        size: [460, 410],
        base: [222, 285, 123, 62],
        mount: [218, 226, 22, 58],
        shaft: [187, 48],
        seams: [264, 305, 345],
        front: [376, 187, 43, 31],
        back: [164, 187, 43],
    },
    'forward-cannon': {
        size: [400, 360],
        base: [200, 253, 86, 37],
        mount: [206, 226, 17, 51],
        shaft: [190, 45],
        seams: [269],
        front: [292, 191, 44, 22],
        back: [126, 190, 40],
    },
});
export const CANNON_MATERIAL_PARTS = ['base', 'cradle', 'barrel', 'barrel-front', 'barrel-back'];
const PART_INDEX = Object.fromEntries(CANNON_MATERIAL_PARTS.map((name, i) => [name, i]));
const TILE = 116,
    CELL = TILE + 2;
const WIDTH = CELL * CANNON_MATERIAL_PARTS.length,
    HEIGHT = CELL * 3;
const cache = new Map();

export function cannonAssetId(type) {
    return BuildingDefinition.get(type)?.visualCategory === 'forward-cannon'
        ? 'forward-cannon'
        : 'cannon';
}

const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};
const bump = (x) => Math.max(0, 1 - x * x) ** 1.5;
const localRadius = (x, y, [cx, cy, rx, ry]) => Math.hypot((x - cx) / rx, (y - cy) / ry);
function height(shape, part, x, y) {
    if (part === 'base') {
        const r = localRadius(x, y, shape.base);
        return 14 * bump(r) + 3 * bump((r - 0.91) / 0.14);
    }
    if (part === 'cradle') return 12 * bump(localRadius(x, y, shape.mount));
    if (part === 'barrel') {
        const py = (y - shape.shaft[0]) / shape.shaft[1];
        let z = 25 * bump(py);
        for (const seam of shape.seams) {
            const bend = 7 * bump(py);
            z -= 2.7 * bump((x - seam - bend) / 8) * bump(py);
        }
        return z;
    }
    if (part === 'barrel-back') {
        const [cx, cy, r] = shape.back;
        return 12 * bump(Math.hypot(x - cx, y - cy) / r);
    }
    const [cx, cy, r, bore] = shape.front,
        d = Math.hypot(x - cx, y - cy);
    // The painted bore stays flat inside; only its rim is a raised ring.
    return 8 * smooth(bore - 3, bore + 7, d) * (1 - smooth(r - 12, r + 5, d));
}
function roughness(part, forward, x, y, shape) {
    if (part === 'barrel-front') {
        const [cx, cy, , bore] = shape.front;
        const open = smooth(bore - 2, bore + 4, Math.hypot(x - cx, y - cy));
        return [0.7 + 0.27 * (1 - open), 0.81 + 0.16 * open];
    }
    return [part === 'barrel' ? (forward ? 0.82 : 0.71) : part === 'base' ? 0.87 : 0.81, 0.97];
}
function cannonAtlas(id) {
    if (cache.has(id)) return cache.get(id);
    const shape = SHAPES[id],
        [w, h] = shape.size,
        data = new Uint8Array(WIDTH * HEIGHT * 4);
    const byte = (v) => Math.round(clamp(v) * 255);
    const write = (i, r, g, b) => {
        data[i] = byte(r);
        data[i + 1] = byte(g);
        data[i + 2] = byte(b);
        data[i + 3] = 255;
    };
    for (const [k, part] of CANNON_MATERIAL_PARTS.entries()) {
        for (let j = 0; j < CELL; j++)
            for (let i = 0; i < CELL; i++) {
                const x = clamp((i - 0.5) / TILE) * w,
                    y = clamp((j - 0.5) / TILE) * h;
                const nx = (height(shape, part, x - 4, y) - height(shape, part, x + 4, y)) / 8;
                const ny = (height(shape, part, x, y - 4) - height(shape, part, x, y + 4)) / 8;
                const length = Math.hypot(nx, ny, 1),
                    at = (j * WIDTH + k * CELL + i) * 4;
                const [rough, ao] = roughness(part, id === 'forward-cannon', x, y, shape);
                write(at, 0.5, 0.5, 0.5); // Preserve the exact SVG pigment and paint regions.
                write(
                    at + CELL * WIDTH * 4,
                    0.5 + (0.5 * nx) / length,
                    0.5 + (0.5 * ny) / length,
                    0.5 + 0.5 / length,
                );
                write(at + CELL * WIDTH * 8, ao, rough, 0); // Bamboo, potato, timber and soil are not metal.
            }
    }
    const src = { width: WIDTH, height: HEIGHT, data };
    cache.set(id, src);
    return src;
}

// Transpose the submitted part's visible axes. Keeping a world light in SVG space
// without this step makes the apparent light turn with the shaft or mirrored cradle.
export function cannonLocalSun(matrix, out = [0, 0, 0]) {
    const [a, b, c, d] = matrix,
        x = Math.hypot(a, b) || 1,
        y = Math.hypot(c, d) || 1;
    const [lx, ly, lz] = WORLD_SUN.direction;
    out[0] = (a * lx + b * ly) / x;
    out[1] = (c * lx + d * ly) / y;
    out[2] = lz;
    return out;
}

export class CannonMaterials {
    constructor(device) {
        this.device = device;
        this.textures = new Map();
        this.details = new Map();
    }
    apply(context, id, part, matrix, draw) {
        let texture = this.textures.get(id);
        if (!texture) {
            texture = this.device.createTexture(cannonAtlas(id));
            this.textures.set(id, texture);
            this.details.set(
                id,
                CANNON_MATERIAL_PARTS.map((_, k) => ({
                    texture,
                    rect: [(k * CELL + 1) / WIDTH, 1 / HEIGHT, TILE / WIDTH, TILE / HEIGHT],
                    rowStep: CELL / HEIGHT,
                    repeat: SHAPES[id].size,
                    sun: [0, 0, 0],
                })),
            );
        }
        const k = PART_INDEX[part === 'cradle-back' ? 'cradle' : part];
        const detail = this.details.get(id)[k];
        // withMeshDetail flushes its scope synchronously; each part can reuse these uniforms.
        cannonLocalSun(matrix, detail.sun);
        return context.withMeshDetail(detail, draw);
    }
    dispose() {
        for (const texture of this.textures.values()) this.device.deleteTexture(texture);
        this.textures.clear();
        this.details.clear();
    }
}

export function cannonMaterialPlanes(id, part) {
    const { data } = cannonAtlas(id),
        k = PART_INDEX[part];
    return Object.fromEntries(
        ['albedo', 'normal', 'ormh'].map((name, row) => {
            const result = new Uint8Array(TILE * TILE * 4);
            for (let y = 0; y < TILE; y++) {
                const start = ((row * CELL + y + 1) * WIDTH + k * CELL + 1) * 4;
                result.set(data.subarray(start, start + TILE * 4), y * TILE * 4);
            }
            return [name, { width: TILE, height: TILE, data: result }];
        }),
    );
}
