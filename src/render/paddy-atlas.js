import { BuildingDefinition } from '../definitions/buildings.js';
import { BattlefieldProjection } from '../sim/terrain.js';
import { PADDY_RADIUS } from './map-look-layout.js';
class PaddyRelief {
    #reliefSource;
    #heightField;
    #smoothGeometryHeight;
    paddyReliefAtlas() {
        if (this.#reliefSource) return this.#reliefSource;
        const width = RELIEF_TILE * ART.length,
            height = RELIEF_TILE;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('논 높이 아틀라스를 생성할 수 없습니다.');
        ctx.fillStyle = '#181818';
        ctx.fillRect(0, 0, width, height);
        for (const [i, spec] of ART.entries()) {
            ctx.save();
            ctx.translate((i + 0.5) * RELIEF_TILE, height / 2);
            ctx.scale(RELIEF_TILE / ART_SIZE, RELIEF_TILE / ART_SIZE);
            PaddyArt.paintPaddy(ctx, undefined, spec, true);
            ctx.restore();
        }
        const heights = ctx.getImageData(0, 0, width, height).data;
        const data = new Uint8Array(width * height * 4);
        this.#heightField = Uint8Array.from({ length: width * height }, (_, i) => heights[i * 4]);
        const heightAt = (x, y) => heights[(y * width + x) * 4] / 255;
        for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
                const tileX = x % RELIEF_TILE;
                const nx =
                    heightAt(tileX === 0 ? x : x - 1, y) -
                    heightAt(tileX === RELIEF_TILE - 1 ? x : x + 1, y);
                const ny =
                    heightAt(x, Math.max(0, y - 1)) - heightAt(x, Math.min(height - 1, y + 1));
                const length = Math.hypot(nx, ny, 1);
                const i = (y * width + x) * 4;
                data[i] = Math.round(127.5 * (1 + nx / length));
                data[i + 1] = Math.round(127.5 * (1 + ny / length));
                data[i + 2] = Math.round(127.5 * (1 + 1 / length));
                data[i + 3] = 255;
            }
        return (this.#reliefSource = { width, height, data });
    }
    paddyReliefTile(name) {
        const { width, data } = this.paddyReliefAtlas();
        const tile = ART.findIndex(({ name: label }) => label === name);
        if (tile < 0) throw new Error('Unknown paddy relief: ' + name);
        const normal = new Uint8ClampedArray(RELIEF_TILE * RELIEF_TILE * 4);
        const height = new Uint8ClampedArray(normal.length);
        for (let y = 0; y < RELIEF_TILE; y++) {
            const start = y * width + tile * RELIEF_TILE;
            normal.set(data.subarray(start * 4, (start + RELIEF_TILE) * 4), y * RELIEF_TILE * 4);
            for (let x = 0; x < RELIEF_TILE; x++) {
                const i = (y * RELIEF_TILE + x) * 4;
                height.fill(this.#heightField[start + x], i, i + 3);
                height[i + 3] = 255;
            }
        }
        return { normal, height, size: RELIEF_TILE };
    }
    paddyHeightSampler(name) {
        const tile = ART.findIndex((spec) => spec.name === name);
        if (tile < 0) throw new Error('Unknown paddy height: ' + name);
        const { width } = this.paddyReliefAtlas();
        const clamp = (x) => Math.max(0, Math.min(RELIEF_TILE - 1, x));
        // Filter micro-detail before subsampling the mesh: individual blades belong to color,
        // not to geometry triangles on a footprint of several world units.
        if (!this.#smoothGeometryHeight) {
            const tmp = new Float32Array(width * RELIEF_TILE);
            const out = new Float32Array(tmp.length);
            const taps = [1, 4, 6, 4, 1];
            for (let y = 0; y < RELIEF_TILE; y++)
                for (let x = 0; x < width; x++) {
                    const origin = x - (x % RELIEF_TILE);
                    const within = x - origin;
                    let sum = 0;
                    for (let k = 0; k < taps.length; k++)
                        sum +=
                            taps[k] *
                            this.#heightField[y * width + origin + clamp(within + (k - 2) * 2)];
                    tmp[y * width + x] = sum / 16;
                }
            for (let y = 0; y < RELIEF_TILE; y++)
                for (let x = 0; x < width; x++) {
                    let sum = 0;
                    for (let k = 0; k < taps.length; k++)
                        sum += taps[k] * tmp[clamp(y + (k - 2) * 2) * width + x];
                    out[y * width + x] = sum / 16;
                }
            this.#smoothGeometryHeight = out;
        }
        const at = (x, y) => this.#smoothGeometryHeight[y * width + tile * RELIEF_TILE + x];
        return (u, v) => {
            const x = clamp(u * RELIEF_TILE - 0.5),
                y = clamp(v * RELIEF_TILE - 0.5);
            const a = Math.floor(x),
                b = Math.floor(y);
            const i = clamp(a + 1),
                j = clamp(b + 1);
            const fx = x - a,
                fy = y - b;
            const top = at(a, b) + (at(i, b) - at(a, b)) * fx;
            const bottom = at(a, j) + (at(i, j) - at(a, j)) * fx;
            return Math.max(0, top + (bottom - top) * fy - 24) * (16 / 208);
        };
    }
}

export class PaddyArt {
    static resources = new PaddyRelief();
    static alpha(color, opacity) {
        return (
            color +
            Math.round(opacity * 255)
                .toString(16)
                .padStart(2, '0')
        );
    }
    static radial(ctx, inner, outer, from, to) {
        const color = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
        color.addColorStop(0, from);
        color.addColorStop(1, to);
        return color;
    }
    static disc(ctx, radius, fill) {
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        ctx.fillStyle = fill;
        ctx.fill();
    }
    static band(ctx, inner, outer, start, end, fill) {
        ctx.beginPath();
        ctx.arc(0, 0, outer, start, end);
        ctx.arc(0, 0, inner, end, start, true);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
    }
    static plantShape(ctx, points, color) {
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
    }
    // Heights are authored with the same geometry as the color art. No albedo-derived edges.
    static reliefBand(ctx, radius, inner, outer, start, end, floor, peak) {
        const gray = (value) => `rgb(${value},${value},${value})`;
        const ramp = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
        // Rounded crown and shoulders: opposite slopes, with a flat derivative at the edges.
        const ridge = (radius - inner) / (outer - inner);
        for (let i = 0; i <= 12; i++) {
            const t = i / 12;
            const offset = t <= 0.5 ? 2 * t * ridge : ridge + (2 * t - 1) * (1 - ridge);
            ramp.addColorStop(
                offset,
                gray(Math.round(floor + (peak - floor) * Math.sin(Math.PI * t) ** 2)),
            );
        }
        PaddyArt.band(ctx, inner, outer, start, end, ramp);
    }
    static paintPaddy(ctx, { base, rock } = {}, spec, relief = false) {
        const soil = SOILS[spec.soil],
            oil = spec.soil === 'premium',
            crops = relief
                ? null
                : PaddyArt.radial(ctx, 72, PADDY_RADIUS - 8, soil.inner, soil.outer);
        const bermInner = BERM.radius - BERM.half,
            bermOuter = BERM.radius + BERM.half;
        if (relief) {
            PaddyArt.reliefBand(ctx, BERM.radius, bermInner, bermOuter, 0, TAU, 24, 232);
        } else {
            PaddyArt.disc(
                ctx,
                PADDY_RADIUS + 19,
                PaddyArt.radial(
                    ctx,
                    PADDY_RADIUS - 15,
                    PADDY_RADIUS + 19,
                    PaddyArt.alpha(base.rim, 0.44),
                    PaddyArt.alpha(base.rim, 0),
                ),
            );
            PaddyArt.disc(ctx, PADDY_RADIUS, base.fill);
            PaddyArt.band(ctx, bermInner, bermOuter, 0, TAU, PaddyArt.alpha(base.rim, 0.76));
        }
        for (const angle of [0, Math.PI]) {
            const start = angle + PLANTING_GAP,
                end = angle + Math.PI - PLANTING_GAP;
            if (!relief) PaddyArt.band(ctx, 76, bermInner, start, end, crops);
            for (const [index, { radius, half }] of RIDGES.entries()) {
                if (relief)
                    PaddyArt.reliefBand(
                        ctx,
                        radius,
                        radius - half,
                        radius + half,
                        start,
                        end,
                        24,
                        224,
                    );
                else PaddyArt.band(ctx, radius - half, radius + half, start, end, soil.row);
                const step = (oil ? 53 : 46) / radius;
                for (
                    let a = start + step * (0.51 + index * 0.15);
                    a < end - step * 0.36;
                    a += step
                ) {
                    ctx.save();
                    ctx.translate(radius * Math.cos(a), radius * Math.sin(a));
                    ctx.scale(1, 1 / BattlefieldProjection.groundScale);
                    if (relief) {
                        // Use a softly raised crown on the same planted footprint, not speckled leaf normals.
                        PaddyArt.plantShape(
                            ctx,
                            SPROUT,
                            PaddyArt.radial(ctx, 0, 11, '#e2e2e2', '#ababab00'),
                        );
                        if (oil) PaddyArt.plantShape(ctx, BLOSSOM, '#d0d0d0');
                    } else {
                        PaddyArt.plantShape(ctx, SPROUT, soil.stem);
                        PaddyArt.plantShape(ctx, LEAF, soil.leaf);
                        if (oil) PaddyArt.plantShape(ctx, BLOSSOM, soil.leaf);
                    }
                    ctx.restore();
                }
            }
        }

        const plinth = BuildingDefinition.collisionRadius(
            BuildingDefinition.forRole(spec.buildingRole),
        );
        if (relief) {
            PaddyArt.reliefBand(ctx, 70, 65.75, 74.25, 0, TAU, 24, 112);
            PaddyArt.reliefBand(ctx, plinth - 2, plinth - 9, plinth + 3, 0, TAU, 24, 144);
            return;
        }
        const ring = ctx.createRadialGradient(0, 0, 65.75, 0, 0, 74.25);
        ring.addColorStop(0, PaddyArt.alpha(base.rut, 0));
        ring.addColorStop(3 / 8.5, PaddyArt.alpha(base.rut, 0.35));
        ring.addColorStop(5.5 / 8.5, PaddyArt.alpha(base.rut, 0.35));
        ring.addColorStop(1, PaddyArt.alpha(base.rut, 0));
        PaddyArt.band(ctx, 65.75, 74.25, 0, TAU, ring);
        PaddyArt.disc(ctx, 65, PaddyArt.alpha(base.fill, 0.88));

        PaddyArt.disc(ctx, plinth, rock.warm[0]);
        PaddyArt.disc(ctx, plinth - 3, rock.warm[1]);
    }
    // One transparent atlas per map theme. Each tile includes the feathered outline and its clear gutter.
    static buildPaddyAtlas(theme) {
        const canvas = document.createElement('canvas');
        canvas.width = TILE * ART.length;
        canvas.height = TILE;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('논밭 아틀라스를 그릴 수 없습니다.');
        const regions = {};
        const scale = TILE / (2 * PADDY_ATLAS_HALF_SIZE);
        for (const [i, spec] of ART.entries()) {
            ctx.save();
            ctx.translate((i + 0.5) * TILE, TILE / 2);
            ctx.scale(scale, scale);
            PaddyArt.paintPaddy(ctx, theme.palette, spec);
            ctx.restore();
            regions[spec.name] = [(i * TILE) / canvas.width, 0, ((i + 1) * TILE) / canvas.width, 1];
        }
        return { canvas, regions };
    }
    // Three theme-independent height fields, sampled once per process at the atlas UVs.
    // Heights are not used by terrain elevation, collision, or navigation.

    // Copy only the selected tile for the existing debug panel; production binds the shared atlas.

    // Bilinear sample of the same height bytes shown in the inspector, in the tile's own UV space.
    // Lazy and used only by the geometry experiment; no per-frame height lookup.
}

export const PADDY_ATLAS_HALF_SIZE = 180;

const TILE = 416;
const RELIEF_TILE = TILE / 2;
const ART_SIZE = 2 * PADDY_ATLAS_HALF_SIZE;

const TAU = 2 * Math.PI;
// Two wide earth ridges with enough separation to survive the normal camera.
const RIDGES = [
    { radius: 99, half: 9 },
    { radius: 130, half: 10 },
];
const BERM = { radius: PADDY_RADIUS - 3, half: 7 };
const PLANTING_GAP = 0.2;
const SOILS = {
    basic: { outer: '#768d6a', inner: '#899e80', row: '#a6ad84', stem: '#536c3e', leaf: '#becd8b' },
    premium: {
        outer: '#968151',
        inner: '#a99360',
        row: '#c3ac76',
        stem: '#8b7b3c',
        leaf: '#e1c575',
    },
};
const ART = [
    { name: 'basic', soil: 'basic', buildingRole: 'outpost' },
    { name: 'premium', soil: 'premium', buildingRole: 'outpost' },
    { name: 'home', soil: 'basic', buildingRole: 'mainBase' },
];
const SPROUT = [
    [-1, 2],
    [-7, -2],
    [-9, -7],
    [-4, -6],
    [-1, -3],
    [-2, -9],
    [0, -12],
    [3, -8],
    [2, -3],
    [6, -7],
    [10, -6],
    [7, -1],
    [3, 2],
];
const LEAF = [
    [0, 0],
    [-1, -7],
    [0, -11],
    [2, -7],
    [2, -3],
    [7, -6],
    [8, -5],
    [4, -1],
    [2, 1],
];
const BLOSSOM = [
    [-2, -6],
    [-3, -8],
    [-1, -10],
    [2, -9],
    [2, -7],
    [0, -6],
];
