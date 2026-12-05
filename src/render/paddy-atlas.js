import { BuildingDefinition } from '../definitions/buildings.js';
import { BattlefieldProjection } from '../sim/terrain.js';
import { PADDY_RADIUS } from './map-look-layout.js';

export const PADDY_ATLAS_HALF_SIZE = 180;

const TILE = 416;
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

function paintPaddy(ctx, { base, rock }, spec) {
    const soil = SOILS[spec.soil],
        oil = spec.soil === 'premium',
        crops = radial(ctx, 72, PADDY_RADIUS - 8, soil.inner, soil.outer),
        glint = alpha('#c8d1ae', 0.48),
        furrow = alpha(soil.row, 0.65),
        leaf = alpha(soil.leaf, 0.92);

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
    for (const angle of [0, Math.PI]) {
        const from = angle + 0.15,
            to = angle + Math.PI - 0.15;
        band(ctx, 72, PADDY_RADIUS - 8, from, to, crops);
        for (const [row, radius] of FURROWS.entries()) {
            const start = from + 0.03 * (row + 1),
                finish = to - 0.02 * (3 - row);
            band(ctx, radius - 2, radius + 3, start, finish, furrow);
            if (!oil)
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
                plantShape(ctx, SPROUT[0], soil.stem);
                plantShape(ctx, SPROUT[1], soil.stem);
                plantShape(ctx, SPROUT[2], leaf);
                if (oil) plantShape(ctx, BLOSSOM, soil.leaf);
                ctx.restore();
            }
        }
    }

    const ring = ctx.createRadialGradient(0, 0, 65.75, 0, 0, 74.25);
    ring.addColorStop(0, alpha(base.rut, 0));
    ring.addColorStop(3 / 8.5, alpha(base.rut, 0.35));
    ring.addColorStop(5.5 / 8.5, alpha(base.rut, 0.35));
    ring.addColorStop(1, alpha(base.rut, 0));
    band(ctx, 65.75, 74.25, 0, TAU, ring);
    disc(ctx, 65, radial(ctx, 0, 65, alpha(base.light, 0.8), alpha(base.fill, 0.88)));

    const plinth = BuildingDefinition.collisionRadius(
        BuildingDefinition.forRole(spec.buildingRole),
    );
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
