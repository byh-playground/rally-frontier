class TerrainMaterialMaps {
    #source;
    mapMaterialAtlasSource() {
        if (this.#source) return this.#source;
        const [width, height] = MAP_ATLAS_SIZE;
        const data = new Uint8Array(width * height * 4);
        const write = (x, y, row, k, r, g, b) => {
            const off = ((row * CELL + y) * width + k * CELL + x) * 4;
            data.set(
                [MapMaterialAtlas.byte(r), MapMaterialAtlas.byte(g), MapMaterialAtlas.byte(b), 255],
                off,
            );
        };
        const step = 1 / MAP_TILE;
        for (let k = 0; k < MAP_MATERIAL_COUNT; k++) {
            for (let j = 0; j < CELL; j++) {
                for (let i = 0; i < CELL; i++) {
                    // One wrapped texel on every edge keeps linear sampling seamless.
                    const x = (i - 1 + 0.5) * step,
                        y = (j - 1 + 0.5) * step;
                    const [tone, , rough, ao, metal = 0] = MapMaterialAtlas.material(k, x, y);
                    const dx =
                        (MapMaterialAtlas.material(k, x - step, y)[1] -
                            MapMaterialAtlas.material(k, x + step, y)[1]) *
                        0.68;
                    const dy =
                        (MapMaterialAtlas.material(k, x, y - step)[1] -
                            MapMaterialAtlas.material(k, x, y + step)[1]) *
                        0.68;
                    const len = Math.hypot(dx, dy, 1);
                    write(i, j, 0, k, tone, tone, tone);
                    write(
                        i,
                        j,
                        1,
                        k,
                        0.5 + (dx / len) * 0.5,
                        0.5 + (dy / len) * 0.5,
                        0.5 + 0.5 / len,
                    );
                    write(i, j, 2, k, ao, rough, metal);
                }
            }
        }
        return (this.#source = { width, height, data });
    }
    mapMaterialPlanes(id) {
        const { width, data } = this.mapMaterialAtlasSource();
        return Object.fromEntries(
            ['albedo', 'normal', 'ormh'].map((name, row) => {
                const pixels = new Uint8Array(MAP_TILE * MAP_TILE * 4);
                for (let y = 0; y < MAP_TILE; y++) {
                    const start = ((row * CELL + 1 + y) * width + id * CELL + 1) * 4;
                    pixels.set(data.subarray(start, start + MAP_TILE * 4), y * MAP_TILE * 4);
                }
                return [name, { width: MAP_TILE, height: MAP_TILE, data: pixels }];
            }),
        );
    }
}

export class MapMaterialAtlas {
    static resources = new TerrainMaterialMaps();
    static mix(a, b, t) {
        return a + (b - a) * t;
    }
    static smooth(t) {
        return t * t * (3 - 2 * t);
    }
    static byte(x) {
        return Math.round(Math.min(1, Math.max(0, x)) * 255);
    }
    static hash(x, y, salt) {
        let h = Math.imul(x + 12345, 0x45d9f3b) ^ Math.imul(y + 23456, 0x119de1f3) ^ salt;
        h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
        return ((h ^ (h >>> 15)) >>> 0) / 4294967295;
    }
    static field(x, y, w, h, salt) {
        const a = Math.floor(x * w),
            b = Math.floor(y * h);
        const dx = MapMaterialAtlas.smooth(x * w - a),
            dy = MapMaterialAtlas.smooth(y * h - b);
        const at = (i, j) => MapMaterialAtlas.hash(((i % w) + w) % w, ((j % h) + h) % h, salt);
        return (
            MapMaterialAtlas.mix(
                MapMaterialAtlas.mix(at(a, b), at(a + 1, b), dx),
                MapMaterialAtlas.mix(at(a, b + 1), at(a + 1, b + 1), dx),
                dy,
            ) - 0.5
        );
    }
    static material(k, x, y) {
        const f = (w, h, s = 0) => MapMaterialAtlas.field(x, y, w, h, k * 8179 + s);
        const large = f(4, 4),
            medium = f(11, 11, 4),
            fine = f(26, 26, 8);
        if (k === 0) {
            // Turf: quiet colour plus sparse, tiny upright blades.
            const gx = Math.floor(x * 9),
                gy = Math.floor(y * 9);
            const wrap = (i) => ((i % 9) + 9) % 9;
            const a = MapMaterialAtlas.hash(wrap(gx), wrap(gy), 417);
            const b = MapMaterialAtlas.hash(wrap(gx), wrap(gy), 913);
            const u = x * 9 - gx,
                v = y * 9 - gy - (0.25 + 0.42 * b);
            const shift = u - (0.27 + 0.46 * a);
            const tip = (lean) =>
                Math.abs(shift - lean * (0.12 - v)) < 0.031 * (1 - Math.abs(v + 0.025) * 3);
            const blade = v > -0.15 && v < 0.13 && a > 0.42 && (tip(-0.41) || tip(0.27)) ? 1 : 0;
            return [
                0.5 + large * 0.068 + medium * 0.021 + blade * 0.042,
                medium * 0.065 + blade * 0.034,
                0.92 + fine * 0.055,
                0.97,
            ];
        }
        if (k === 1) {
            // Packed earth: quieter wear variation and sparse mineral grains.
            const grit = Math.max(0, fine - 0.2) * 2.7;
            return [
                0.5 + large * 0.09 + medium * 0.047 + grit * 0.065,
                medium * 0.082 + grit * 0.1,
                0.93 + grit * 0.045,
                0.96 - medium * 0.035,
            ];
        }
        if (k === 2) {
            // Stone: continuous cleaved faces, rather than another dirt noise.
            const cut = Math.abs(Math.sin(tau * (x * 3 + y * 2 + large * 0.64 + medium * 0.07)));
            const fissure = Math.max(0, 0.25 - cut) * 4;
            return [
                0.52 + large * 0.2 + medium * 0.12 - fissure * 0.1,
                large * 0.22 + medium * 0.17 - fissure * 0.12,
                0.79 + fissure * 0.11 + fine * 0.12,
                0.97 - fissure * 0.16,
            ];
        }
        if (k === 3) {
            // Wood: elongated growth rings, with long fibres and occasional knots.
            const fibre = Math.sin(tau * (x * 10 + f(5, 3, 19) * 1.24 + Math.sin(y * tau) * 0.22));
            const knots = f(6, 2, 17);
            const grain = f(17, 3, 31);
            return [
                0.5 + fibre * 0.063 + knots * 0.15 + grain * 0.09,
                fibre * 0.055 + grain * 0.24,
                0.73 + fibre * 0.07,
                0.96 + knots * 0.07,
            ];
        }
        if (k === 4) {
            // Water: near-neutral albedo; animated cross waves come from the normal.
            const wave = Math.sin(tau * (x * 2 + y * 5 + f(5, 4, 18) * 0.3));
            const cross = Math.sin(tau * (x * 3 - y * 2 + large * 0.18));
            return [
                0.5 + wave * 0.013 + cross * 0.009,
                wave * 0.044 + cross * 0.023,
                0.28 + wave * 0.035,
                1,
            ];
        }
        if (k === 5) {
            // Ground foliage: soft leaf clusters with darker contact seams.
            const leaves = Math.max(0, f(15, 18, 8) + medium * 0.36) * 2;
            return [
                0.51 + large * 0.075 + leaves * 0.075,
                leaves * 0.09 + medium * 0.085,
                0.78 + fine * 0.13,
                0.9 + leaves * 0.1,
            ];
        }
        if (k === 7) return [0.5, 0, 1, 1, 0]; // Shadow tile is neutral; the shadow shader owns its opacity.
        if (k === 8) {
            const brush = f(4, 27, 123);
            return [0.5 + brush * 0.1, brush * 0.06, 0.4 + fine * 0.075, 0.97, 0.64];
        }
        if (k === 9) {
            // Woven banners: a broad fold reads at normal size; the weave is only a highlight.
            const fold = Math.sin(tau * (x + y * 0.32 + large * 0.13));
            const weave = Math.sin(tau * x * 20) * Math.sin(tau * y * 21);
            return [0.5 + fold * 0.042 + weave * 0.014, fold * 0.07 + weave * 0.008, 0.9, 0.98, 0];
        }
        // Paddy soil and growth: subtle parallel rows, retain the painted crop positions.
        const rows = Math.sin(tau * (x * 8 + y + f(4, 4, 9) * 0.15));
        return [
            0.51 + rows * 0.052 + large * 0.11,
            rows * 0.048 + medium * 0.16,
            0.77 + fine * 0.13,
            0.95 + rows * 0.045,
        ];
    }

    // The exact interior bytes the material atlas provides; exclude the wrapped gutters from the board.
}
// One repeatable, packed Albedo / normal XY / ORM atlas for all battlefields.
// Albedo is a detail multiplier around neutral grey so theme palettes remain authoritative.
export const MAP_TILE = 96;
export const SurfaceMaterial = Object.freeze({
    grass: 0,
    soil: 1,
    stone: 2,
    timber: 3,
    water: 4,
    leaf: 5,
    paddy: 6,
    shadow: 7,
    metal: 8,
    cloth: 9,
});
const M = SurfaceMaterial;
export const MAP_PROP_MATERIALS = Object.freeze({
    rock: M.stone,
    beacon: M.stone,
    silo: M.stone,
    tree: M.leaf,
    pine: M.leaf,
    reeds: M.leaf,
    hollowTree: M.leaf,
    log: M.timber,
    stump: M.timber,
    cabin: M.timber,
    cottage: M.timber,
    stack: M.paddy,
    cart: M.timber,
    scarecrow: M.cloth,
    hoe: M.metal,
    windmill: M.timber,
    barn: M.timber,
    fence: M.timber,
    flag: M.timber,
});
const MAP_MATERIAL_COUNT = Object.keys(SurfaceMaterial).length;
const CELL = MAP_TILE + 2;
export const MAP_ATLAS_SIZE = Object.freeze([CELL * MAP_MATERIAL_COUNT, CELL * 3]);

const tau = Math.PI * 2;
