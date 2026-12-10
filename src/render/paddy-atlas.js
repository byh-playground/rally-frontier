import { BuildingDefinition } from '../definitions/buildings.js';
import { BattlefieldProjection } from '../sim/terrain.js';
import { PADDY_RADIUS } from './map-look-layout.js';

export const PADDY_ATLAS_HALF_SIZE = 180;

const TILE = 416;
const RELIEF_TILE = TILE / 2;
const ART_SIZE = 2 * PADDY_ATLAS_HALF_SIZE;
let reliefSource, heightField;
const TAU = 2 * Math.PI;
const FURROWS = [95, 107, 129];
const SOILS = {
    basic: { outer: '#78926c', inner: '#9fb398', row: '#7c8e61', stem: '#627d43', leaf: '#b7c885' },
    premium: {
        outer: '#a28b58',
        inner: '#baa36f',
        row: '#9d8957',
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
    [
        [-5, -1],
        [-5, -4],
        [-2, -4],
        [0, 0],
    ],
    [
        [0, 0],
        [-1, -6],
        [0, -9],
        [1, -6],
        [2, 0],
    ],
    [
        [1, 0],
        [3, -5],
        [6, -5],
        [6, -2],
    ],
];
const BLOSSOM = [
    [-2, -6],
    [-3, -8],
    [-1, -10],
    [2, -9],
    [2, -7],
    [0, -6],
];

function alpha(color, opacity) {
    return (
        color +
        Math.round(opacity * 255)
            .toString(16)
            .padStart(2, '0')
    );
}

function radial(ctx, inner, outer, from, to) {
    const color = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
    color.addColorStop(0, from);
    color.addColorStop(1, to);
    return color;
}

function disc(ctx, radius, fill) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();
}

function band(ctx, inner, outer, start, end, fill) {
    ctx.beginPath();
    ctx.arc(0, 0, outer, start, end);
    ctx.arc(0, 0, inner, end, start, true);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
}

function plantShape(ctx, points, color) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
}

// Heights are authored with the same geometry as the color art. No albedo-derived edges.
function reliefBand(ctx, radius, inner, outer, start, end, floor, peak) {
    const gray = (value) => `rgb(${value},${value},${value})`;
    const ramp = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
    ramp.addColorStop(0, gray(floor));
    ramp.addColorStop((radius - inner) / (outer - inner), gray(peak));
    ramp.addColorStop(1, gray(floor));
    band(ctx, inner, outer, start, end, ramp);
}

function paintPaddy(ctx, { base, rock } = {}, spec, relief = false) {
    const soil = SOILS[spec.soil],
        oil = spec.soil === 'premium',
        crops = relief ? null : radial(ctx, 72, PADDY_RADIUS - 8, soil.inner, soil.outer),
        glint = alpha('#c8d1ae', 0.48),
        furrow = alpha(soil.row, 0.65),
        leaf = alpha(soil.leaf, 0.92);

    if (relief) {
        reliefBand(ctx, PADDY_RADIUS - 4, PADDY_RADIUS - 11, PADDY_RADIUS + 4, 0, TAU, 24, 127);
    } else {
        disc(
            ctx,
            PADDY_RADIUS + 19,
            radial(
                ctx,
                PADDY_RADIUS - 17,
                PADDY_RADIUS + 19,
                alpha(base.rim, 0.44),
                alpha(base.rim, 0),
            ),
        );
        disc(ctx, PADDY_RADIUS, radial(ctx, 0, PADDY_RADIUS, base.fill, alpha(base.rim, 0.78)));
        disc(
            ctx,
            PADDY_RADIUS - 6,
            radial(ctx, 0, PADDY_RADIUS - 6, base.light, alpha(base.fill, 0.92)),
        );
        band(
            ctx,
            PADDY_RADIUS - 6,
            PADDY_RADIUS - 2,
            -Math.PI * 0.94,
            -Math.PI * 0.28,
            alpha(base.light, 0.48),
        );
    }
    for (const angle of [0, Math.PI]) {
        const from = angle + 0.15,
            to = angle + Math.PI - 0.15;
        if (!relief) band(ctx, 72, PADDY_RADIUS - 8, from, to, crops);
        for (const [row, radius] of FURROWS.entries()) {
            const start = from + 0.03 * (row + 1),
                finish = to - 0.02 * (3 - row);
            if (relief)
                reliefBand(ctx, radius + 0.4, radius - 2, radius + 3, start, finish, 24, 86);
            else band(ctx, radius - 2, radius + 3, start, finish, furrow);
            if (!oil && !relief)
                band(
                    ctx,
                    radius + 4,
                    radius + 5.5,
                    start + 0.22,
                    Math.min(start + 0.95, finish),
                    glint,
                );
            for (let a = start + 0.07 + row * 0.05; a <= finish - 0.08; a += 24 / radius) {
                ctx.save();
                ctx.translate(radius * Math.cos(a), radius * Math.sin(a));
                // The old marks were upright on their ground anchors. Compensate for the field's Y foreshortening.
                ctx.scale(1, 1 / BattlefieldProjection.groundScale);
                plantShape(ctx, SPROUT[0], relief ? '#494949' : soil.stem);
                plantShape(ctx, SPROUT[1], relief ? '#656565' : soil.stem);
                plantShape(ctx, SPROUT[2], relief ? '#555555' : leaf);
                if (oil) plantShape(ctx, BLOSSOM, relief ? '#737373' : soil.leaf);
                ctx.restore();
            }
        }
    }

    const plinth = BuildingDefinition.collisionRadius(
        BuildingDefinition.forRole(spec.buildingRole),
    );
    if (relief) {
        reliefBand(ctx, 70, 65.75, 74.25, 0, TAU, 24, 96);
        reliefBand(ctx, plinth - 2, plinth - 9, plinth + 3, 0, TAU, 24, 144);
        return;
    }
    const ring = ctx.createRadialGradient(0, 0, 65.75, 0, 0, 74.25);
    ring.addColorStop(0, alpha(base.rut, 0));
    ring.addColorStop(3 / 8.5, alpha(base.rut, 0.35));
    ring.addColorStop(5.5 / 8.5, alpha(base.rut, 0.35));
    ring.addColorStop(1, alpha(base.rut, 0));
    band(ctx, 65.75, 74.25, 0, TAU, ring);
    disc(ctx, 65, radial(ctx, 0, 65, alpha(base.light, 0.8), alpha(base.fill, 0.88)));

    disc(ctx, plinth, radial(ctx, 0, plinth, rock.warm[1], alpha(rock.warm[0], 0.86)));
    disc(ctx, plinth - 3, radial(ctx, 0, plinth - 3, base.light, alpha(rock.warm[1], 0.74)));
    ctx.beginPath();
    ctx.arc(0, 0, plinth - 4, -Math.PI, -Math.PI / 4);
    ctx.lineWidth = 2;
    ctx.strokeStyle = alpha(base.light, 0.66);
    ctx.stroke();
}

// One transparent atlas per map theme. Each tile includes the feathered outline and its clear gutter.
export function buildPaddyAtlas(theme) {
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
        paintPaddy(ctx, theme.palette, spec);
        ctx.restore();
        regions[spec.name] = [(i * TILE) / canvas.width, 0, ((i + 1) * TILE) / canvas.width, 1];
    }
    return { canvas, regions };
}

// Three theme-independent height fields, sampled once per process at the atlas UVs.
// Heights are not used by terrain elevation, collision, or navigation.
export function paddyReliefAtlas() {
    if (reliefSource) return reliefSource;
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
        paintPaddy(ctx, undefined, spec, true);
        ctx.restore();
    }
    const heights = ctx.getImageData(0, 0, width, height).data;
    const data = new Uint8Array(width * height * 4);
    heightField = Uint8Array.from({ length: width * height }, (_, i) => heights[i * 4]);
    const heightAt = (x, y) => heights[(y * width + x) * 4] / 255;
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const tileX = x % RELIEF_TILE;
            const nx =
                heightAt(tileX === 0 ? x : x - 1, y) -
                heightAt(tileX === RELIEF_TILE - 1 ? x : x + 1, y);
            const ny = heightAt(x, Math.max(0, y - 1)) - heightAt(x, Math.min(height - 1, y + 1));
            const length = Math.hypot(nx, ny, 1);
            const i = (y * width + x) * 4;
            data[i] = Math.round(127.5 * (1 + nx / length));
            data[i + 1] = Math.round(127.5 * (1 + ny / length));
            data[i + 2] = Math.round(127.5 * (1 + 1 / length));
            data[i + 3] = 255;
        }
    return (reliefSource = { width, height, data });
}

// Copy only the selected tile for the existing debug panel; production binds the shared atlas.
export function paddyReliefTile(name) {
    const { width, data } = paddyReliefAtlas();
    const tile = ART.findIndex(({ name: label }) => label === name);
    if (tile < 0) throw new Error('Unknown paddy relief: ' + name);
    const normal = new Uint8ClampedArray(RELIEF_TILE * RELIEF_TILE * 4);
    const height = new Uint8ClampedArray(normal.length);
    for (let y = 0; y < RELIEF_TILE; y++) {
        const start = y * width + tile * RELIEF_TILE;
        normal.set(data.subarray(start * 4, (start + RELIEF_TILE) * 4), y * RELIEF_TILE * 4);
        for (let x = 0; x < RELIEF_TILE; x++) {
            const i = (y * RELIEF_TILE + x) * 4;
            height.fill(heightField[start + x], i, i + 3);
            height[i + 3] = 255;
        }
    }
    return { normal, height, size: RELIEF_TILE };
}
