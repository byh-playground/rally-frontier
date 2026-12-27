// Builds a map's ground (map-look-layout.js) as ONE static triangle mesh, once when the map loads: grass, dirt, roads,
// water, bridge decks, yards, the boundary bank, the paddies outside, low decoration and the shadows of standing
// props. Every shape is flat-coloured or shaded by its vertex colours: hard edges stay sharp at any zoom, soft things
// (colour drift, shadows, highlights) are gradients between vertices, and nothing is rasterised into a texture.
// A source vertex is [x, y, ox, oy, r, g, b, a, nx, ny, material]: a WORLD ground point plus an offset in SCREEN space (world units, x right,
// y down). The offset is how height, shadow direction and highlights stay the same way up for both players: the
// renderer turns the ground point for the guest and adds the offset afterwards.
// Ground off the field's level (the layout's `terrain`) is the same picture lifted or lowered: everything painted on
// the field is cut along the tops, floors, decks, ramps and banks and each piece is offset on the screen by the height
// of the ground under it, so a road or a yard runs on over a hill and up a ramp, and a river lies on the floor of
// its bed. Surfaces are painted from the lowest to the highest with the walls between them: a higher surface hides
// what lies behind its far edge, and a wall is hidden by the top it carries unless it faces the viewer. That order
// holds for both players, so the mesh is still built once.
import { PROP_SHADOWS } from './map-look-props.js';
import { LandscapeLayout } from './map-look-layout.js';
import { PADDY_ATLAS_HALF_SIZE, PaddyArt } from './paddy-atlas.js';
import { GROUND_GPU_FLOATS, SurfaceMaterial as M } from './world-cel.js';

const TAU = Math.PI * 2;

const GROUND_VERTEX_FLOATS = 11;
const TRIANGLE_FLOATS = GROUND_VERTEX_FLOATS * 3;

// Numbers collected in a typed array that grows as they arrive: `array` holds `length` of them. The field is
// collected as doubles (it is cut again before it is final); what is final goes straight into 32-bit floats, so no
// second copy of the mesh is ever held as plain numbers.
class Floats {
    constructor(Type, capacity = 1 << 16) {
        this.array = new Type(capacity);
        this.length = 0;
    }
    reserve(count) {
        if (this.length + count <= this.array.length) return;
        const grown = new this.array.constructor(
            Math.max(this.array.length * 2, this.length + count),
        );
        grown.set(this.array.subarray(0, this.length));
        this.array = grown;
    }
    // Three vertices, each GROUND_VERTEX_FLOATS numbers.
    triangle(a, b, c) {
        this.reserve(TRIANGLE_FLOATS);
        this.array.set(a, this.length);
        this.array.set(b, this.length + GROUND_VERTEX_FLOATS);
        this.array.set(c, this.length + GROUND_VERTEX_FLOATS * 2);
        this.length += TRIANGLE_FLOATS;
    }
    vertex(x, y, ox, oy, r, g, b, a, nx, ny, material) {
        this.reserve(GROUND_VERTEX_FLOATS);
        const array = this.array,
            at = this.length;
        array[at] = x;
        array[at + 1] = y;
        array[at + 2] = ox;
        array[at + 3] = oy;
        array[at + 4] = r;
        array[at + 5] = g;
        array[at + 6] = b;
        array[at + 7] = a;
        array[at + 8] = nx;
        array[at + 9] = ny;
        array[at + 10] = material;
        this.length = at + GROUND_VERTEX_FLOATS;
    }
    // The numbers `from`..`to` of another typed array.
    copy(source, from, to) {
        this.reserve(to - from);
        this.array.set(source.subarray(from, to), this.length);
        this.length += to - from;
    }
    take(other) {
        this.copy(other.array, 0, other.length);
    }
}

class GroundMesh {
    static channels(hex) {
        return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    }
    static rgba(hex, alpha = 1) {
        return [...GroundMesh.channels(hex), alpha];
    }
    static mix(from, to, t, alpha = 1) {
        const a = GroundMesh.channels(from),
            b = GroundMesh.channels(to);
        return [
            LandscapeLayout.lerp(a[0], b[0], t),
            LandscapeLayout.lerp(a[1], b[1], t),
            LandscapeLayout.lerp(a[2], b[2], t),
            alpha,
        ];
    }
    static clear(color) {
        return [color[0], color[1], color[2], 0];
    }
    // A closed curve through the midpoints of `points`, as a polyline.
    static smooth(points, steps = 4) {
        const n = points.length,
            out = [];
        for (let i = 0; i < n; i++) {
            const before = points[(i + n - 1) % n],
                p = points[i],
                after = points[(i + 1) % n],
                ax = (before[0] + p[0]) / 2,
                ay = (before[1] + p[1]) / 2,
                bx = (p[0] + after[0]) / 2,
                by = (p[1] + after[1]) / 2;
            for (let k = 0; k < steps; k++) {
                const t = k / steps,
                    u = 1 - t;
                out.push([
                    u * u * ax + 2 * u * t * p[0] + t * t * bx,
                    u * u * ay + 2 * u * t * p[1] + t * t * by,
                ]);
            }
        }
        return out;
    }
    static centroid(points) {
        return [
            points.reduce((sum, p) => sum + p[0], 0) / points.length,
            points.reduce((sum, p) => sum + p[1], 0) / points.length,
        ];
    }
    // `points` scaled about (cx, cy).
    static scaled(points, cx, cy, k) {
        return points.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
    }
    // The part of a polygon where nx·x + ny·y <= limit.
    static clipHalfPlane(points, nx, ny, limit) {
        const out = [];
        for (let i = 0; i < points.length; i++) {
            const a = points[i],
                b = points[(i + 1) % points.length],
                da = nx * a[0] + ny * a[1] - limit,
                db = nx * b[0] + ny * b[1] - limit;
            if (da <= 0) out.push(a);
            if (da <= 0 !== db <= 0) {
                const t = da / (da - db);
                out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            }
        }
        return out;
    }
    // A closed outline moved `distance` outward along its normals (inward when negative), mitred at every corner.
    static grown(points, distance) {
        const n = points.length;
        let area = 0;
        for (let i = 0; i < n; i++) {
            const a = points[i],
                b = points[(i + 1) % n];
            area += a[0] * b[1] - b[0] * a[1];
        }
        const sign = area >= 0 ? 1 : -1;
        return points.map((p, i) => {
            const before = points[(i + n - 1) % n],
                after = points[(i + 1) % n],
                al = Math.hypot(p[0] - before[0], p[1] - before[1]) || 1,
                bl = Math.hypot(after[0] - p[0], after[1] - p[1]) || 1,
                // The outward normals of the two edges at this corner.
                ax = (sign * (p[1] - before[1])) / al,
                ay = (-sign * (p[0] - before[0])) / al,
                bx = (sign * (after[1] - p[1])) / bl,
                by = (-sign * (after[0] - p[0])) / bl,
                length = Math.hypot(ax + bx, ay + by) || 1,
                nx = (ax + bx) / length,
                ny = (ay + by) / length,
                mitre = Math.min(2, 1 / Math.max(0.2, nx * ax + ny * ay));
            return [p[0] + nx * distance * mitre, p[1] + ny * distance * mitre];
        });
    }
    static arcPoints(cx, cy, rx, ry, start, end, rotation = 0, step = 0.12) {
        const count = Math.max(2, Math.ceil(Math.abs(end - start) / step)),
            cos = Math.cos(rotation),
            sin = Math.sin(rotation),
            out = [];
        for (let i = 0; i <= count; i++) {
            const a = start + ((end - start) * i) / count,
                x = Math.cos(a) * rx,
                y = Math.sin(a) * ry;
            out.push([cx + x * cos - y * sin, cy + x * sin + y * cos]);
        }
        return out;
    }
    // Cuts the field's triangles (`ranges` of `field`) along the terrain's surfaces. The triangles left on the field go
    // to `low` (one wholly on a surface is dropped, it would never be seen); returned are, per surface height in rising
    // order, the pieces on ramps reaching that height and on tops at that height, each vertex offset on the screen by
    // the height of the surface under it. Pieces keep the paint order of the triangles they were cut from.
    static raiseField(field, ranges, surfaces, heightScale, low) {
        const data = field.array;
        const CELL = 128,
            grid = new Map(),
            tiers = new Map();
        const tierOf = (height) => {
            if (!tiers.has(height)) tiers.set(height, GroundMesh.emptyTier(height));
            return tiers.get(height);
        };
        for (const surface of surfaces) {
            const [[x0, y0], [x1, y1], [x2, y2]] = surface.points,
                [h0, h1, h2] = surface.heights,
                den = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0),
                tier = tierOf(Math.max(h0, h1, h2)),
                plane = {
                    points: surface.points,
                    // Which way round the corners go: a point inside is on this side of every edge.
                    side: Math.sign(den),
                    x0,
                    y0,
                    h0,
                    gx: ((h1 - h0) * (y2 - y0) - (h2 - h0) * (y1 - y0)) / den,
                    gy: ((x1 - x0) * (h2 - h0) - (x2 - x0) * (h1 - h0)) / den,
                    flat: !surface.ramp,
                    out: surface.ramp ? tier.ramps : tier.tops,
                    stamp: -1,
                };
            const xs = surface.points.map((q) => q[0]),
                ys = surface.points.map((q) => q[1]);
            plane.bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
            for (let cx = Math.floor(plane.bounds[0] / CELL); cx <= plane.bounds[2] / CELL; cx++)
                for (
                    let cy = Math.floor(plane.bounds[1] / CELL);
                    cy <= plane.bounds[3] / CELL;
                    cy++
                ) {
                    const key = cx * 4096 + cy;
                    if (!grid.has(key)) grid.set(key, []);
                    grid.get(key).push(plane);
                }
        }
        const edgeSide = (plane, i, x, y) => {
            const a = plane.points[i],
                b = plane.points[(i + 1) % 3];
            return plane.side * ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
        };
        const emit = (plane, vertex) => {
            const height =
                plane.h0 + plane.gx * (vertex[0] - plane.x0) + plane.gy * (vertex[1] - plane.y0);
            plane.out.vertex(
                vertex[0],
                vertex[1],
                vertex[2],
                vertex[3] - heightScale * height,
                vertex[4],
                vertex[5],
                vertex[6],
                vertex[7],
                vertex[8] - plane.gx * 0.7,
                vertex[9] - plane.gy * 0.7,
                vertex[10],
            );
        };
        let at = 0,
            stamp = 0;
        const keep = (to) => {
            low.copy(data, at, to);
            at = to;
        };
        for (const [from, to] of ranges) {
            keep(from);
            for (let offset = from; offset < to; offset += TRIANGLE_FLOATS) {
                const corners = [0, 1, 2].map((k) =>
                        data.slice(
                            offset + k * GROUND_VERTEX_FLOATS,
                            offset + (k + 1) * GROUND_VERTEX_FLOATS,
                        ),
                    ),
                    [a, b, c] = corners,
                    minX = Math.min(a[0], b[0], c[0]),
                    maxX = Math.max(a[0], b[0], c[0]),
                    minY = Math.min(a[1], b[1], c[1]),
                    maxY = Math.max(a[1], b[1], c[1]),
                    area =
                        Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
                // The pieces of this triangle as [surface, corner, corner, corner], and the one flat top they all lie
                // on (null once they lie on a ramp or on two tops).
                const pieces = [];
                let covered = 0,
                    top;
                stamp++;
                for (let cx = Math.floor(minX / CELL); cx <= maxX / CELL; cx++)
                    for (let cy = Math.floor(minY / CELL); cy <= maxY / CELL; cy++)
                        for (const plane of grid.get(cx * 4096 + cy) || []) {
                            if (plane.stamp === stamp) continue;
                            plane.stamp = stamp;
                            const bounds = plane.bounds;
                            if (
                                maxX < bounds[0] ||
                                minX > bounds[2] ||
                                maxY < bounds[1] ||
                                minY > bounds[3]
                            )
                                continue;
                            // An upright shape stands on one ground point: it goes with the surface under that point.
                            if (area < 1e-6) {
                                if ([0, 1, 2].every((i) => edgeSide(plane, i, a[0], a[1]) >= 0)) {
                                    for (const vertex of corners) emit(plane, vertex);
                                    covered = Infinity;
                                }
                                continue;
                            }
                            let polygon = corners;
                            for (let i = 0; i < 3 && polygon.length >= 3; i++) {
                                const out = [];
                                for (let k = 0; k < polygon.length; k++) {
                                    const v = polygon[k],
                                        w = polygon[(k + 1) % polygon.length],
                                        dv = edgeSide(plane, i, v[0], v[1]),
                                        dw = edgeSide(plane, i, w[0], w[1]);
                                    if (dv >= 0) out.push(v);
                                    if (dv >= 0 !== dw >= 0) {
                                        const t = dv / (dv - dw);
                                        out.push(v.map((value, n) => value + (w[n] - value) * t));
                                    }
                                }
                                polygon = out;
                            }
                            for (let k = 1; k < polygon.length - 1; k++) {
                                const [p, q, r] = [polygon[0], polygon[k], polygon[k + 1]];
                                covered +=
                                    Math.abs(
                                        (q[0] - p[0]) * (r[1] - p[1]) -
                                            (r[0] - p[0]) * (q[1] - p[1]),
                                    ) / 2;
                                pieces.push([plane, p, q, r]);
                            }
                            if (polygon.length >= 3)
                                top =
                                    plane.flat && (top === undefined || top === plane.out)
                                        ? plane.out
                                        : null;
                        }
                const whole = covered >= area * (1 - 1e-6);
                // A triangle wholly on one flat top is lifted as it is; one that crosses an edge goes in pieces.
                if (whole && top && pieces.length)
                    for (const vertex of corners) emit(pieces[0][0], vertex);
                else
                    for (const [plane, ...piece] of pieces)
                        for (const vertex of piece) emit(plane, vertex);
                if (!whole || !covered) low.copy(data, offset, offset + TRIANGLE_FLOATS);
            }
            at = to;
        }
        keep(field.length);
        return [...tiers.values()].sort((u, v) => u.height - v.height);
    }
    // One stage of the terrain's painting: the pieces of the field on ramps reaching `height` and on tops at it.
    static emptyTier(height) {
        return {
            height,
            ramps: new Floats(Float32Array),
            tops: new Floats(Float32Array),
        };
    }
    // Pack two signed 8-bit normal components and a material ID into one exactly
    // representable float, once at map load. The existing RGB/UV and geometry are untouched.
    static packGround({ array, length }) {
        const out = new Float32Array((length / GROUND_VERTEX_FLOATS) * GROUND_GPU_FLOATS);
        for (let i = 0, j = 0; i < length; i += GROUND_VERTEX_FLOATS, j += GROUND_GPU_FLOATS) {
            for (let k = 0; k < 8; k++) out[j + k] = array[i + k];
            const nx = Math.round(LandscapeLayout.clamp(array[i + 8], -1, 1) * 127) + 127;
            const ny = Math.round(LandscapeLayout.clamp(array[i + 9], -1, 1) * 127) + 127;
            out[j + 8] = nx + ny * 256 + array[i + 10] * 65536;
        }
        return out;
    }
    // The ground mesh of a map: Float32Array of GROUND_VERTEX_FLOATS per vertex, three vertices a triangle,
    // in paint order.
    static buildGroundMesh(
        look,
        theme,
        projection,
        seedText,
        paddyRegions,
        paddyRelief = false,
        paddyHeight = false,
    ) {
        const GS = projection.groundScale,
            HS = projection.heightScale,
            pal = theme.palette,
            terrain = look.terrain,
            mesh = new GroundMesh(HS),
            { width: W, height: H } = look,
            { side, far } = look.margin,
            map = [0, 0, W, H];
        const exterior = { first: 0, end: 0, bounds: [] };
        const includeExterior = (from, x, y) => {
            const sides = [-x, x - W, -y, y - H];
            const side = sides.indexOf(Math.max(...sides));
            const bounds = (exterior.bounds[side] ??= [Infinity, Infinity, -Infinity, -Infinity]);
            const vertices = mesh.data.array;
            for (let i = from; i < mesh.data.length; i += GROUND_VERTEX_FLOATS) {
                // Screen-facing offsets stay upright in both camera orientations. Include either sign
                // of those offsets in the world bounds so the same box works when the map turns.
                const dx = Math.abs(vertices[i + 2]),
                    dy = Math.abs(vertices[i + 3]) / GS;
                bounds[0] = Math.min(bounds[0], vertices[i] - dx);
                bounds[1] = Math.min(bounds[1], vertices[i + 1] - dy);
                bounds[2] = Math.max(bounds[2], vertices[i] + dx);
                bounds[3] = Math.max(bounds[3], vertices[i + 1] + dy);
            }
        };
        // Aerial perspective beyond the boundary: the further out, the closer to the haze colour.
        const hazeAt = (x, y) =>
            LandscapeLayout.clamp(
                Math.hypot(Math.max(0, -x, x - W), Math.max(0, -y, y - H)) / 3000,
                0,
                0.72,
            );
        const hazed = (hex, x, y, alpha = 1) => GroundMesh.mix(hex, pal.haze, hazeAt(x, y), alpha);
        // The rectangle `mx` beyond the map's sides and `my` beyond its top and bottom, clockwise from the top left.
        const around = (mx, my) => [
            [-mx, -my],
            [W + mx, -my],
            [W + mx, H + my],
            [-mx, H + my],
        ];
        // The frame between two such rectangles, shaded from the inner colour to the outer one.
        const frame = (inner, outer, innerColor, outerColor) => {
            for (let i = 0; i < 4; i++) {
                const j = (i + 1) % 4;
                mesh.quad(
                    inner[i],
                    inner[j],
                    outer[j],
                    outer[i],
                    innerColor,
                    innerColor,
                    outerColor,
                    outerColor,
                );
            }
        };

        // ---- beyond the boundary: the haze the far distance dissolves into, grass, then the paddies ----
        const haze = GroundMesh.rgba(pal.haze),
            reach = 1e5;
        mesh.quad(...around(reach, reach), haze);
        let ringColor = GroundMesh.rgba(pal.outside.grass),
            ringAt = 0;
        mesh.quad(...around(0, 0), ringColor);
        for (let ring = 0; ring < 6; ring++) {
            const m = 200 + ring * 380,
                color = GroundMesh.mix(
                    pal.outside.ring,
                    pal.haze,
                    LandscapeLayout.clamp(m / 2200, 0, 0.6),
                );
            frame(around(ringAt, ringAt), around(m, m), ringColor, color);
            ringColor = color;
            ringAt = m;
        }
        frame(
            around(ringAt, ringAt),
            around(Math.max(side, ringAt) + 40, far + 40),
            ringColor,
            ringColor,
        );
        exterior.first = mesh.data.length / GROUND_VERTEX_FLOATS;
        for (const paddy of look.paddies) {
            const from = mesh.data.length;
            const { x0, x1, y0, y1, kind, inner } = paddy,
                mx = (x0 + x1) / 2,
                my = (y0 + y1) / 2,
                o = pal.outside,
                face = hazed(
                    kind === 'water' ? o.water : kind === 'fallow' ? o.fallow : o.green,
                    mx,
                    my,
                );
            mesh.material = M.soil;
            const bund = hazed(o.bund, mx, my);
            if (!paddyRelief) mesh.quad(...paddy.quad, bund);
            else {
                // Trapezoids share the real outer and inner boundaries of the painted bund.
                const mix = (a, b, t) => [
                    LandscapeLayout.lerp(a[0], b[0], t),
                    LandscapeLayout.lerp(a[1], b[1], t),
                ];
                for (let i = 0; i < 4; i++) {
                    const j = (i + 1) % 4,
                        a = paddy.quad[i],
                        b = paddy.quad[j];
                    const dx = b[0] - a[0],
                        dy = b[1] - a[1],
                        len = Math.hypot(dx, dy) || 1;
                    const crestA = mix(a, inner[i], 0.42),
                        crestB = mix(b, inner[j], 0.42);
                    const nx = dy / len,
                        ny = -dx / len;
                    mesh.relief([a, b, crestB, crestA], bund, (k) =>
                        k < 2 ? [nx * 0.36, ny * 0.36] : [0, 0],
                    );
                    mesh.relief([crestA, crestB, inner[j], inner[i]], bund, (k) =>
                        k >= 2 ? [-nx * 0.29, -ny * 0.29] : [0, 0],
                    );
                }
            }
            // Flooded paddies carry the sky, brighter towards one corner.
            mesh.material = kind === 'water' ? M.water : M.paddy;
            if (kind === 'water') {
                const glint = hazed(o.waterGlint, mx, my);
                mesh.quad(
                    ...inner,
                    face.map((v, i) => LandscapeLayout.lerp(v, glint[i], 0.55)),
                    face,
                    face,
                    face,
                );
            } else mesh.quad(...inner, face);
            // Rows: unbroken stripes, so they never read as dots.
            const row =
                    kind === 'fallow'
                        ? hazed(o.fallowRow, mx, my, 0.45)
                        : kind === 'water'
                          ? hazed(o.waterRow, mx, my, 0.42)
                          : hazed(o.greenRow, mx, my, 0.5),
                width = kind === 'fallow' ? 17 : kind === 'water' ? 8 : 22,
                gap = kind === 'fallow' ? 76 : kind === 'water' ? 40 : 65,
                // The inner quad, as the half planes a stripe is cut to.
                cut = (stripe) => {
                    for (let i = 0; i < 4 && stripe.length >= 3; i++) {
                        const a = inner[i],
                            b = inner[(i + 1) % 4],
                            nx = b[1] - a[1],
                            ny = a[0] - b[0];
                        stripe = GroundMesh.clipHalfPlane(stripe, nx, ny, nx * a[0] + ny * a[1]);
                    }
                    return stripe;
                };
            const paintRow = (stripe, axis, center) => {
                const outline = cut(stripe);
                if (outline.length < 3) return;
                // Water carries the wave normal rather than raised crop ridges.
                if (!paddyRelief || kind === 'water') {
                    mesh.fill(outline, row);
                    return;
                }
                const normal = (gain) => (axis === 0 ? [gain, 0] : [0, gain]);
                const [nx, ny] = normal(1);
                for (const sign of [-1, 1]) {
                    const half = GroundMesh.clipHalfPlane(
                        outline,
                        sign * nx,
                        sign * ny,
                        sign * center,
                    );
                    if (half.length < 3) continue;
                    mesh.relief(half, row, (k) =>
                        normal(((half[k][axis] - center) / width) * 0.98),
                    );
                }
            };
            if (paddy.rowsAcross)
                for (let y = y0 + gap; y < y1 - 24; y += gap)
                    paintRow(
                        [
                            [x0 - 30, y - width / 2],
                            [x1 + 30, y - width / 2],
                            [x1 + 30, y + width / 2],
                            [x0 - 30, y + width / 2],
                        ],
                        1,
                        y,
                    );
            else
                for (let x = x0 + gap; x < x1 - 24; x += gap)
                    paintRow(
                        [
                            [x - width / 2, y0 - 30],
                            [x + width / 2, y0 - 30],
                            [x + width / 2, y1 + 30],
                            [x - width / 2, y1 + 30],
                        ],
                        0,
                        x,
                    );
            // A shaded strip under the bund's far edge gives it a little height.
            mesh.stroke(
                [
                    [inner[0][0], inner[0][1] + 4],
                    [inner[1][0], inner[1][1] + 4],
                ],
                6,
                hazed(o.bundShade, mx, my, 0.35),
            );
            includeExterior(from, mx, my);
        }
        // Exterior treetops: separate projected contact shade and pigment shapes.
        mesh.material = M.leaf;
        for (const top of look.canopy) {
            const from = mesh.data.length;
            const o = pal.outside,
                { x, y, r } = top,
                ring = (k, dx, dy) =>
                    Array.from({ length: 18 }, (_, i) => {
                        const a = top.turn + (i / 18) * TAU,
                            bump = 1 + Math.sin(a * 3 + top.turn * 5) * 0.09;
                        return [
                            dx + Math.cos(a) * r * k * bump,
                            dy + Math.sin(a) * r * k * bump * 0.8,
                        ];
                    });
            mesh.upright(x, y, () => {
                // This offset is the crown’s ground shadow, independent of its pigment.
                mesh.material = M.shadow;
                mesh.fill(ring(1, r * 0.1, r * 0.17), hazed(o.canopyShade, x, y, 0.75));
                mesh.material = M.leaf;
                const crown = hazed(o.canopy[Math.floor(top.tone * o.canopy.length)], x, y);
                mesh.fill(ring(1, 0, 0), crown);
                // Leaf clumps have different pigment; light is applied by the world pass.
                for (let i = 0; i < 5; i++) {
                    const a = top.turn + (i / 5) * TAU + top.tone,
                        lx = Math.cos(a) * r * 0.5,
                        ly = Math.sin(a) * r * 0.5 * 0.8,
                        lobe = (k, dx, dy) =>
                            Array.from({ length: 10 }, (_, j) => {
                                const b = (j / 10) * TAU;
                                return [
                                    lx + dx + Math.cos(b) * r * k,
                                    ly + dy + Math.sin(b) * r * k * 0.8,
                                ];
                            });
                    const tone = (Math.floor(top.tone * o.canopy.length) + i) % o.canopy.length;
                    mesh.fill(lobe(0.34, 0, 0), hazed(o.canopy[tone], x, y));
                }
            });
            includeExterior(from, x, y);
        }
        exterior.end = mesh.data.length / GROUND_VERTEX_FLOATS;
        frame(around(side * 0.45, far * 0.3), around(side, far), GroundMesh.clear(haze), haze);
        frame(around(side, far), around(reach, reach), haze, haze);

        // ---- the field: grass, slow colour drift, a few brushed blades ----
        // Everything from here on lies on the field (but the boundary bank) and is lifted onto raised ground at the end.
        mesh.material = M.grass;
        const field = [[mesh.data.length, 0]];
        mesh.quad(...around(0, 0), GroundMesh.rgba(pal.grass.base));
        mesh.clipped(map, () => {
            for (const blotch of look.blotches)
                mesh.soft(
                    GroundMesh.smooth(blotch.points, 2),
                    blotch.light
                        ? GroundMesh.rgba(pal.grass.light, 0.42)
                        : GroundMesh.rgba(pal.grass.dark, 0.36),
                    110,
                );
        });
        // Blades are upright on the screen for both players: drawn above their ground point, not on the ground plane.
        mesh.material = M.leaf;
        for (const { x, y, light, size: k } of look.blades) {
            const color = light
                ? GroundMesh.rgba(pal.grass.bladeLight, 0.22)
                : GroundMesh.rgba(pal.grass.bladeDark, 0.18);
            mesh.upright(x, y, () => {
                for (const [fx, cx, cy, tx, ty] of [
                    [-10, -8, -20, -16, -34],
                    [2, 4, -22, 12, -38],
                ]) {
                    const blade = [[fx * k, 0]];
                    for (let i = 1; i <= 3; i++) {
                        const t = i / 3,
                            u = 1 - t;
                        blade.push([
                            (u * u * fx + 2 * u * t * cx + t * t * tx) * k,
                            (2 * u * t * cy + t * t * ty) * k * GS,
                        ]);
                    }
                    mesh.stroke(blade, 3.6 * k * GS, color);
                }
            });
        }

        // ---- patches beside the roads, by the theme's kind ----
        mesh.material = theme.dirt.kind === 'earth' ? M.soil : M.leaf;
        mesh.clipped(map, { earth: earthPatches, leaves: leafLitter }[theme.dirt.kind]);
        // Dry dirt: separate ground pigments and flecks; the material supplies the lighting.
        function earthPatches() {
            const rim = GroundMesh.mix(pal.grass.base, pal.dirt.rim, 0.6),
                fill = GroundMesh.rgba(pal.dirt.fill);
            for (const parts of look.dirt) {
                // Every lobe's rim first, then every fill: overlapping lobes read as one shape.
                for (const part of parts)
                    mesh.fill(GroundMesh.smooth(part.rim), rim, [part.x, part.y]);
                for (const part of parts)
                    mesh.fill(GroundMesh.smooth(part.fill), fill, [part.x, part.y]);
                for (const part of parts) {
                    for (const fleck of part.flecks)
                        mesh.fill(
                            GroundMesh.arcPoints(
                                fleck.x,
                                fleck.y,
                                fleck.size,
                                fleck.size * 0.6,
                                0,
                                TAU,
                                0,
                                TAU / 8,
                            ).slice(0, -1),
                            fleck.light
                                ? GroundMesh.rgba(pal.dirt.light, 0.75)
                                : GroundMesh.rgba(pal.dirt.rim, 0.5),
                        );
                }
            }
        }
        // Fallen leaves: a faint warm bed, then the leaves lying on it, each a pointed oval with a rib.
        function leafLitter() {
            const c = pal.litter;
            for (const parts of look.dirt) {
                for (const part of parts)
                    mesh.soft(GroundMesh.smooth(part.fill), GroundMesh.rgba(c.bed, 0.4), 34, [
                        part.x,
                        part.y,
                    ]);
                for (const part of parts)
                    for (const leaf of part.leaves) {
                        const cos = Math.cos(leaf.angle),
                            sin = Math.sin(leaf.angle),
                            s = leaf.size,
                            at = (u, v) => [
                                leaf.x + (u * cos - v * sin) * s,
                                leaf.y + (u * sin + v * cos) * s,
                            ];
                        mesh.fill(
                            [
                                at(-0.5, 0),
                                at(-0.16, 0.3),
                                at(0.24, 0.25),
                                at(0.6, 0),
                                at(0.24, -0.25),
                                at(-0.16, -0.3),
                            ],
                            GroundMesh.rgba(c.leaves[Math.floor(leaf.tone * c.leaves.length)]),
                            at(0, 0),
                        );
                        mesh.stroke([at(-0.64, 0), at(0.46, 0)], 2, GroundMesh.rgba(c.rib, 0.5));
                    }
            }
        }

        // ---- terrain: lighter grass on the tops, damper grass on sunken floors and down their banks, bare earth on
        // the ramps and at their feet ----
        mesh.material = M.soil;
        const rise = pal.terrain,
            rampRule = theme.terrain.ramp;
        const topTint = GroundMesh.rgba(rise.top, theme.terrain.topTint),
            lowTint = GroundMesh.rgba(rise.low, theme.terrain.lowTint);
        for (const surface of terrain.triangles) {
            // A surface at the field's own level (the field itself, a bridge deck) keeps the field's grass.
            if (surface.ramp || !surface.heights[0]) continue;
            const tint = surface.heights[0] > 0 ? topTint : lowTint;
            mesh.triangle(...surface.points.map(([x, y]) => mesh.vertex(x, y, tint)));
        }
        for (const bank of terrain.banks) {
            const [a, b] = bank.low,
                [c, d] = bank.high,
                foot = GroundMesh.rgba(rise.bank, 0.8),
                head = GroundMesh.rgba(rise.bank, 0);
            mesh.quad(a, b, d, c, foot, foot, head, head);
        }
        for (const ramp of terrain.ramps) {
            const [a, b] = ramp.low,
                [c, d] = ramp.high,
                width = Math.hypot(b[0] - a[0], b[1] - a[1]),
                run = Math.hypot(c[0] - a[0], c[1] - a[1]),
                // Out of the hill, from the ramp's head to its foot.
                ox = (a[0] - c[0]) / run,
                oy = (a[1] - c[1]) / run,
                reach = rampRule.mouth;
            mesh.soft(
                GroundMesh.arcPoints(
                    (a[0] + b[0]) / 2 + ox * reach * 0.6,
                    (a[1] + b[1]) / 2 + oy * reach * 0.6,
                    width / 2 + 24,
                    reach,
                    0,
                    TAU,
                    Math.atan2(b[1] - a[1], b[0] - a[0]),
                    TAU / 20,
                ).slice(0, -1),
                GroundMesh.rgba(rise.rampMouth, 0.62),
                28,
            );
            mesh.quad(
                a,
                b,
                d,
                c,
                GroundMesh.rgba(rise.rampLow),
                GroundMesh.rgba(rise.rampLow),
                GroundMesh.rgba(rise.rampHigh),
                GroundMesh.rgba(rise.rampHigh),
            );
        }

        // ---- roads: soft shoulder, edge, dirt, a lighter crown, the theme's marks ----
        mesh.material = M.soil;
        const road = pal.road,
            lanes = look.lanes;
        for (const lane of lanes)
            mesh.stroke(lane.points, lane.width, GroundMesh.rgba(road.shoulder, 0.5), {
                feather: theme.lanes.shoulder / 2,
            });
        for (const lane of lanes)
            mesh.stroke(lane.points, lane.width + 14, GroundMesh.rgba(road.edge));
        for (const lane of lanes) mesh.stroke(lane.points, lane.width, GroundMesh.rgba(road.fill));
        for (const lane of lanes)
            mesh.stroke(lane.points, lane.width * 0.2, GroundMesh.rgba(road.crown, 0.6), {
                feather: lane.width * 0.2,
            });
        ({ ruts: wheelRuts, roots: pathRoots })[theme.lanes.marks]();
        // Two wheel ruts along every road.
        function wheelRuts() {
            for (const lane of lanes) for (const rutSide of [-0.2, 0.2]) rutLine(lane, rutSide);
        }
        function rutLine(lane, rutSide) {
            mesh.stroke(
                lane.points.map((p, i) => {
                    const a = lane.points[Math.max(0, i - 1)],
                        b = lane.points[Math.min(lane.points.length - 1, i + 1)],
                        tx = b[0] - a[0],
                        ty = b[1] - a[1],
                        length = Math.hypot(tx, ty) || 1;
                    return [
                        p[0] - (ty / length) * rutSide * lane.width,
                        p[1] + (tx / length) * rutSide * lane.width,
                    ];
                }),
                5,
                GroundMesh.rgba(road.rut, 0.28),
            );
        }
        // Roots reaching into a path from its edges, here and there along it.
        function pathRoots() {
            const R = LandscapeLayout.randomSource(seedText)('roots');
            for (const lane of lanes) {
                let walked = 0,
                    next = 60 + R() * 120;
                for (let i = 0; i < lane.points.length - 1; i++) {
                    const a = lane.points[i],
                        b = lane.points[i + 1],
                        length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
                        tx = (b[0] - a[0]) / length,
                        ty = (b[1] - a[1]) / length;
                    for (; next <= walked + length; next += 130 + R() * 190) {
                        const t = (next - walked) / length,
                            half = lane.width / 2,
                            from = (R() < 0.5 ? -1 : 1) * (half + 8),
                            to = from * (0.6 - R() * 0.4),
                            lean = (R() - 0.5) * 44,
                            at = (across, along) => [
                                LandscapeLayout.lerp(a[0], b[0], t) - ty * across + tx * along,
                                LandscapeLayout.lerp(a[1], b[1], t) + tx * across + ty * along,
                            ];
                        mesh.stroke(
                            [at(from, 0), at((from + to) / 2, lean * 0.7), at(to, lean)],
                            5,
                            GroundMesh.rgba(road.root, 0.42),
                        );
                    }
                    walked += length;
                }
            }
        }

        // ---- ramp treads: logs laid across the slope, over the road that climbs it ----
        for (const ramp of terrain.ramps) {
            const [a, b] = ramp.low,
                [c, d] = ramp.high,
                run = Math.hypot(c[0] - a[0], c[1] - a[1]),
                steps = Math.max(4, Math.round(run / rampRule.treadSpacing)),
                at = (t, v) => [
                    LandscapeLayout.lerp(
                        LandscapeLayout.lerp(a[0], b[0], t),
                        LandscapeLayout.lerp(c[0], d[0], t),
                        v,
                    ),
                    LandscapeLayout.lerp(
                        LandscapeLayout.lerp(a[1], b[1], t),
                        LandscapeLayout.lerp(c[1], d[1], t),
                        v,
                    ),
                ];
            for (let k = 1; k < steps; k++) {
                const v = k / steps,
                    edge = 0.25 / steps;
                mesh.stroke([at(0.04, v), at(0.96, v)], 9, GroundMesh.rgba(rise.tread, 0.6));
                mesh.stroke(
                    [at(0.04, v + edge), at(0.96, v + edge)],
                    4,
                    GroundMesh.rgba(rise.treadLight, 0.6),
                );
            }
        }

        // ---- water: a wet shore, the deep middle, shallows in from the shore, a bright water line, ripples; a road
        // that wades through shows as paler shallows ----
        mesh.material = M.water;
        const waterRule = theme.water,
            wet = pal.water;
        mesh.clipped(map, () => {
            for (const { outline, triangles, ripples } of look.water) {
                mesh.stroke(outline, waterRule.shore.width, GroundMesh.rgba(wet.shore), {
                    closed: true,
                    feather: waterRule.shore.feather,
                });
                mesh.triangles(outline, triangles, GroundMesh.rgba(wet.deep));
                mesh.fringe(outline, -waterRule.shallows, GroundMesh.rgba(wet.shallow));
                mesh.stroke(GroundMesh.grown(outline, -3), 5, GroundMesh.rgba(wet.edge, 0.55), {
                    closed: true,
                });
                for (const { x, y, angle, length } of ripples) {
                    const hx = (Math.cos(angle) * length) / 2,
                        hy = (Math.sin(angle) * length) / 2;
                    // A darker line under a lighter one, on the screen for both players.
                    mesh.offset(0, 5 * GS, () =>
                        mesh.stroke(
                            [
                                [x - hx * 0.7, y - hy * 0.7],
                                [x + hx * 0.7, y + hy * 0.7],
                            ],
                            3,
                            GroundMesh.rgba(wet.rippleShade, 0.3),
                        ),
                    );
                    mesh.stroke(
                        [
                            [x - hx, y - hy],
                            [x + hx, y + hy],
                        ],
                        3.5,
                        GroundMesh.rgba(wet.ripple, 0.5),
                    );
                }
            }
            for (const ford of look.fords)
                mesh.stroke(ford.points, ford.width * 0.5, GroundMesh.rgba(wet.ford, 0.6), {
                    feather: waterRule.ford.feather,
                });
        });

        // ---- bridge decks: a shadow on what lies under and beside the deck, planks across it, a beam along each
        // side ----
        mesh.material = M.timber;
        const bridgeRule = theme.bridges,
            timber = pal.bridge,
            plankRandom = LandscapeLayout.randomSource(seedText)('planks');
        for (const bridge of look.bridges) {
            const [p0, p1, p2, p3] = bridge.corners,
                // The part of the deck between `t0` and `t1` of the way along it and `v0` and `v1` of the way across.
                strip = (t0, t1, v0, v1, color) => {
                    const at = (t, v) => [
                        LandscapeLayout.lerp(
                            LandscapeLayout.lerp(p0[0], p1[0], t),
                            LandscapeLayout.lerp(p3[0], p2[0], t),
                            v,
                        ),
                        LandscapeLayout.lerp(
                            LandscapeLayout.lerp(p0[1], p1[1], t),
                            LandscapeLayout.lerp(p3[1], p2[1], t),
                            v,
                        ),
                    ];
                    mesh.quad(at(t0, v0), at(t1, v0), at(t1, v1), at(t0, v1), color);
                },
                planks = Math.max(1, Math.round(bridge.length / bridgeRule.plank)),
                beam = bridgeRule.beam / bridge.width,
                { offset, feather, alpha } = bridgeRule.shadow;
            mesh.material = M.shadow;
            mesh.offset(offset[0], offset[1] * GS, () =>
                mesh.soft(bridge.corners, GroundMesh.rgba(timber.shadow, alpha), feather),
            );
            mesh.material = M.timber;
            strip(0, 1, 0, 1, GroundMesh.rgba(timber.gap));
            for (let k = 0; k < planks; k++)
                strip(
                    (k + 0.07) / planks,
                    (k + 0.93) / planks,
                    0,
                    1,
                    GroundMesh.rgba(
                        timber.planks[Math.floor(plankRandom() * timber.planks.length)],
                    ),
                );
            for (const v of [0, 1 - beam]) {
                strip(0, 1, v, v + beam, GroundMesh.rgba(timber.beam));
            }
        }
        mesh.material = M.soil;
        field[0][1] = mesh.data.length;

        // ---- the boundary: a low earth bank, its top raised above its side on screen ----
        {
            const { offset: o, width, height } = theme.boundary.bank,
                bank = pal.bank;
            const rounded = (inset, radius) => [
                ...GroundMesh.arcPoints(
                    W + inset - radius,
                    -inset + radius,
                    radius,
                    radius,
                    -Math.PI / 2,
                    0,
                ),
                ...GroundMesh.arcPoints(
                    W + inset - radius,
                    H + inset - radius,
                    radius,
                    radius,
                    0,
                    Math.PI / 2,
                ),
                ...GroundMesh.arcPoints(
                    -inset + radius,
                    H + inset - radius,
                    radius,
                    radius,
                    Math.PI / 2,
                    Math.PI,
                ),
                ...GroundMesh.arcPoints(
                    -inset + radius,
                    -inset + radius,
                    radius,
                    radius,
                    Math.PI,
                    Math.PI * 1.5,
                ),
            ];
            const closed = { closed: true };
            mesh.offset(0, 30 * GS, () =>
                mesh.stroke(rounded(o + 40, 120), 30, GroundMesh.rgba(bank.shadow, 0.22), {
                    closed: true,
                    feather: 30,
                }),
            );
            mesh.stroke(rounded(o, 90), width + 8, GroundMesh.rgba(bank.side), closed);
            mesh.offset(0, -HS * height, () => {
                mesh.stroke(rounded(o, 90), width, GroundMesh.rgba(bank.top), closed);
                mesh.stroke(rounded(o + 12, 100), 22, GroundMesh.rgba(bank.lip, 0.85), closed);
                mesh.stroke(rounded(o - 14, 80), 12, GroundMesh.rgba(bank.light, 0.55), closed);
            });
            // The bank's faint shadow on the field at its foot.
            mesh.clipped(map, () =>
                mesh.stroke(around(0, 0), 0, GroundMesh.rgba(bank.foot, 0.25), {
                    closed: true,
                    feather: 44,
                }),
            );
        }

        field.push([mesh.data.length, 0]);
        // ---- capture point yards: under the base yards, so a yard that reaches into a base's yard is cut by it ----
        for (const yard of look.yards) paintPaddy(yard);
        // ---- base yards: a food paddy on the packed earth inside the base ----
        mesh.material = M.soil;
        for (const base of look.bases) {
            const c = pal.base,
                centre = [base.x, base.y],
                outline = GroundMesh.smooth(base.fill);
            mesh.soft(GroundMesh.smooth(base.rim), GroundMesh.rgba(c.rim, 0.5), 14, centre);
            mesh.fill(outline, GroundMesh.rgba(c.fill), centre);
            for (const rut of base.ruts)
                mesh.stroke(
                    GroundMesh.arcPoints(
                        base.x + rut.ring * 4,
                        base.y - rut.ring * 3,
                        rut.radius,
                        rut.radius * 0.97,
                        rut.start,
                        rut.end,
                        0.2 * rut.ring,
                    ),
                    6,
                    GroundMesh.rgba(c.rut, rut.ring === 2 ? 0.18 : 0.3),
                );
            paintPaddy(base.paddy, 'home');
            if (theme.base.border) logBorder(base, theme.base.border);
        }
        // A border of logs laid end to end round a base yard, along the stretches its band runs (open at the exits):
        // each log has a separate ground shadow, bark, and two cut ends.
        function logBorder(base, { log, width }) {
            const c = pal.base,
                radius = base.radius + width * 0.4;
            for (const arc of base.borderArcs) {
                const count = Math.max(1, Math.round(((arc.end - arc.start) * radius) / log)),
                    gap = 5 / radius;
                for (let i = 0; i < count; i++) {
                    const ends = [i, i + 1].map((k, n) => {
                        const a =
                            LandscapeLayout.lerp(arc.start, arc.end, k / count) + (n ? -gap : gap);
                        return [base.x + Math.cos(a) * radius, base.y + Math.sin(a) * radius];
                    });
                    mesh.offset(5, 6 * GS, () =>
                        mesh.stroke(ends, width, GroundMesh.rgba(c.logLine, 0.3)),
                    );
                    mesh.stroke(ends, width, GroundMesh.rgba(c.log));
                    for (const [ex, ey] of ends)
                        mesh.fill(
                            GroundMesh.arcPoints(
                                ex,
                                ey,
                                width * 0.5,
                                width * 0.5,
                                0,
                                TAU,
                                0,
                                TAU / 8,
                            ).slice(0, -1),
                            GroundMesh.rgba(c.logEnd),
                        );
                }
            }
        }
        // The atlas keeps paths and plants in the top-down art. Its quad follows the same surface
        // clipping and paint order as the surrounding ground, including a yard crossing a ramp.
        function paintPaddy({ x, y, entry, resourceType }, region = resourceType) {
            const half = PADDY_ATLAS_HALF_SIZE,
                sin = Math.sin(entry),
                cos = Math.cos(entry),
                [u0, v0, u1, v1] = paddyRegions[region],
                point = (dx, dy) => [x + dx * cos - dy * sin, y + dx * sin + dy * cos];
            const before = mesh.material;
            mesh.material = M.paddy;
            // Textured ground vertices use the color lanes for UV, local rotation, and a negative alpha tag.
            if (paddyHeight) {
                // CPU-bake a displaced surface once; the two texture coordinates follow the lifted triangles.
                // This touches render offsets only, never the simulation's surface elevation.
                const sample = PaddyArt.resources.paddyHeightSampler(region);
                const cells = 60,
                    step = (2 * half) / cells,
                    slopeDelta = 1 / cells;
                const row = (j) => {
                    const v = j / cells;
                    return Array.from({ length: cells + 1 }, (_, i) => {
                        const u = i / cells;
                        const [wx, wy] = point(-half + i * step, -half + j * step);
                        const nx =
                            (sample(u - slopeDelta, v) - sample(u + slopeDelta, v)) / (2 * step);
                        const ny =
                            (sample(u, v - slopeDelta) - sample(u, v + slopeDelta)) / (2 * step);
                        return mesh.lifted(
                            wx,
                            wy,
                            sample(u, v),
                            [
                                LandscapeLayout.lerp(u0, u1, u),
                                LandscapeLayout.lerp(v0, v1, v),
                                entry,
                                -1,
                            ],
                            nx * cos - ny * sin,
                            nx * sin + ny * cos,
                        );
                    });
                };
                const flat = (v) => v[3] === 0 && v[8] === 0 && v[9] === 0;
                let top = row(0);
                for (let j = 0; j < cells; j++) {
                    const bottom = row(j + 1);
                    for (let i = 0; i < cells;) {
                        let end = i + 1;
                        // Outlying flat spans need only a quad; preserve the full grid on slopes.
                        if (
                            flat(top[i]) &&
                            flat(bottom[i]) &&
                            flat(top[end]) &&
                            flat(bottom[end])
                        ) {
                            while (end < cells && flat(top[end + 1]) && flat(bottom[end + 1]))
                                end++;
                        }
                        mesh.triangle(top[i], top[end], bottom[end]);
                        mesh.triangle(top[i], bottom[end], bottom[i]);
                        i = end;
                    }
                    top = bottom;
                }
            } else {
                mesh.quad(
                    point(-half, -half),
                    point(half, -half),
                    point(half, half),
                    point(-half, half),
                    [u0, v0, entry, -1],
                    [u1, v0, entry, -1],
                    [u1, v1, entry, -1],
                    [u0, v1, entry, -1],
                );
            }
            mesh.material = before;
        }

        // ---- blockers: a bed of bare earth, and the stone pile's shadow towards the lower right of the screen ----
        mesh.material = M.stone;
        for (const rock of look.rocks) {
            const centre = GroundMesh.centroid(rock.points),
                bed = GroundMesh.rgba(pal.rock.bed, 0.55),
                shadow = GroundMesh.rgba(pal.rock.shadow, 0.34);
            if (rock.bed) {
                mesh.soft(GroundMesh.smooth(rock.bed), bed, 26, centre);
                mesh.offset(30, 26 * GS, () =>
                    mesh.soft(
                        GroundMesh.scaled(rock.points, centre[0], centre[1], 0.92),
                        shadow,
                        22,
                        centre,
                    ),
                );
            } else {
                // A polygon that is not convex: its own outline, fading outward.
                mesh.triangles(rock.points, rock.triangles, bed);
                mesh.fringe(rock.points, 40, bed);
                mesh.offset(30, 26 * GS, () => {
                    mesh.triangles(rock.points, rock.triangles, shadow);
                    mesh.fringe(rock.points, 22, shadow);
                });
            }
        }

        // ---- low decoration lying on the ground, and the shadows of the standing props ----
        for (const item of [...look.small].sort((a, b) => a.y - b.y)) {
            const s = item.size * 0.75,
                tone = item.tone < 0.5 ? 0 : 1,
                d = pal.decor;
            mesh.material = item.kind === 'pebble' ? M.stone : M.leaf;
            mesh.upright(item.x, item.y, () => {
                if (item.kind === 'tuft') {
                    const color = hazed(d.tuft[tone], item.x, item.y);
                    for (const [dx, h] of [
                        [-6, 14],
                        [0, 20],
                        [6, 15],
                        [-2, 11],
                    ])
                        mesh.stroke(
                            [
                                [dx * 0.4 * s, 0],
                                [dx * 0.75 * s, -h * 0.55 * s],
                                [dx * 1.3 * s, -h * s],
                            ],
                            2.4 * s,
                            color,
                        );
                } else if (item.kind === 'mushroom') {
                    const cap = hazed(d.mushroomCap[tone], item.x, item.y);
                    mesh.fill(
                        [
                            [-2.2 * s, 0],
                            [2.2 * s, 0],
                            [1.8 * s, -8 * s],
                            [-1.8 * s, -8 * s],
                        ],
                        hazed(d.mushroomStem, item.x, item.y),
                    );
                    mesh.fill(
                        GroundMesh.arcPoints(0, -7 * s, 8 * s, 7 * s, Math.PI, TAU, 0, 0.4),
                        cap,
                        [0, -9 * s],
                    );
                    for (const [dx, dy] of [
                        [-3.4, -9.4],
                        [2.6, -10.6],
                    ])
                        mesh.fill(
                            GroundMesh.arcPoints(
                                dx * s,
                                dy * s,
                                1.5 * s,
                                1.2 * s,
                                0,
                                TAU,
                                0,
                                TAU / 6,
                            ).slice(0, -1),
                            hazed(d.mushroomSpot, item.x, item.y, 0.85),
                        );
                } else if (item.kind === 'acorn') {
                    const oval = (cx, cy, rx, ry, color) =>
                        mesh.fill(
                            GroundMesh.arcPoints(cx, cy, rx, ry, 0, TAU, 0, TAU / 10).slice(0, -1),
                            color,
                        );
                    oval(2 * s, 0.6 * s, 5.5 * s, 2.4 * s, GroundMesh.rgba(pal.rock.shadow, 0.22));
                    oval(0, -5 * s, 4.6 * s, 5.6 * s, hazed(d.acorn[tone], item.x, item.y));
                    oval(-1.4 * s, -5.4 * s, 1.3 * s, 2.2 * s, GroundMesh.rgba(d.acornLight, 0.6));
                    mesh.fill(
                        GroundMesh.arcPoints(0, -7.6 * s, 5.2 * s, 3.8 * s, Math.PI, TAU, 0, 0.4),
                        hazed(d.acornCap, item.x, item.y),
                        [0, -9 * s],
                    );
                } else if (item.kind === 'straw') {
                    const color = hazed(d.straw[tone], item.x, item.y);
                    for (let k = 0; k < 3; k++) {
                        const a = item.tone * 6 + k * 0.7;
                        mesh.stroke(
                            [
                                [-Math.cos(a) * 10 * s, -Math.sin(a) * 4 * s],
                                [Math.cos(a) * 10 * s, Math.sin(a) * 4 * s],
                            ],
                            2.2 * s,
                            color,
                        );
                    }
                } else {
                    const oval = (cx, cy, rx, ry, color) =>
                        mesh.fill(
                            GroundMesh.arcPoints(cx, cy, rx, ry, 0, TAU, 0, TAU / 10).slice(0, -1),
                            color,
                        );
                    oval(2 * s, 1.2 * s, 6 * s, 3 * s, GroundMesh.rgba(pal.rock.shadow, 0.25));
                    oval(0, -1.5 * s, 6 * s, 4 * s, hazed(d.pebble[tone], item.x, item.y));
                    oval(-1.6 * s, -3 * s, 2.4 * s, 1.4 * s, GroundMesh.rgba(d.pebbleLight, 0.6));
                }
            });
        }
        for (const prop of [
            ...look.props,
            ...look.bases.flatMap((base) => base.flags.map((flag) => ({ kind: 'flag', ...flag }))),
        ]) {
            mesh.material = M.shadow;
            const shadow = PROP_SHADOWS[prop.kind];
            if (!shadow) continue;
            const k = prop.scale,
                w = shadow.width * k;
            mesh.upright(prop.x, prop.y, () =>
                mesh.softEllipse(
                    shadow.dx * k + w * 0.22,
                    shadow.dy * GS + w * 0.06,
                    w * 0.68,
                    w * 0.27,
                    GroundMesh.rgba(pal.prop.shadow, shadow.alpha * 1.25),
                    0.45,
                ),
            );
        }
        field[1][1] = mesh.data.length;
        if (!terrain.triangles.length)
            return {
                vertices: GroundMesh.packGround(mesh.data),
                exterior,
            };

        // ---- terrain: the field laid onto its surfaces, between their walls, cap stones and shadows ----
        // Everything from here on is final and is written straight into the mesh's own floats, in paint order.
        const out = new Floats(Float32Array, mesh.data.length),
            tiers = GroundMesh.raiseField(mesh.data, field, terrain.triangles, HS, out),
            wallRule = theme.terrain.wall,
            shadowRule = theme.terrain.shadow,
            R = LandscapeLayout.randomSource(seedText)('terrain');
        // The field has been cut and copied: its doubles are not needed any more.
        mesh.data = null;
        // The field's own level is a stage of the painting even when nothing was cut onto it: walls stand on it and
        // their shadows fall on it.
        if (!tiers.some((tier) => tier.height === 0)) {
            tiers.push(GroundMesh.emptyTier(0));
            tiers.sort((u, v) => u.height - v.height);
        }
        tiers.forEach((tier, index) => {
            out.take(tier.ramps);
            tier.ramps = null;
            // The walls up to this height: earth, courses of stone, a dark foot. A wall has a course of stones per
            // `courseHeight` of the step up from the surface below.
            const walls = new GroundMesh(HS, out),
                courses = Math.max(
                    1,
                    Math.round(
                        (tier.height - (tiers[index - 1]?.height ?? tier.height)) /
                            wallRule.courseHeight,
                    ),
                );
            for (const face of terrain.faces) {
                if (Math.max(...face.high) !== tier.height) continue;
                const { a, b } = face,
                    length = Math.hypot(b[0] - a[0], b[1] - a[1]),
                    at = (distance, v) => {
                        const t = distance / length;
                        return [
                            LandscapeLayout.lerp(a[0], b[0], t),
                            LandscapeLayout.lerp(a[1], b[1], t),
                            LandscapeLayout.lerp(
                                LandscapeLayout.lerp(face.low[0], face.low[1], t),
                                LandscapeLayout.lerp(face.high[0], face.high[1], t),
                                v,
                            ),
                        ];
                    },
                    earthLow = GroundMesh.rgba(rise.earth[0]),
                    earthHigh = GroundMesh.rgba(rise.earth[1]);
                walls.material = face.bridge ? M.timber : M.stone;
                // The side of a bridge: timber on piles, a beam under the deck.
                if (face.bridge) {
                    walls.liftedQuad(
                        at(0, 0),
                        at(length, 0),
                        at(length, 1),
                        at(0, 1),
                        GroundMesh.rgba(timber.side),
                    );
                    for (
                        let d = bridgeRule.pileSpacing / 2;
                        d < length;
                        d += bridgeRule.pileSpacing
                    )
                        walls.liftedQuad(
                            at(d - 5, 0),
                            at(d + 5, 0),
                            at(d + 5, 1),
                            at(d - 5, 1),
                            GroundMesh.rgba(timber.pile),
                        );
                    walls.liftedQuad(
                        at(0, 0.7),
                        at(length, 0.7),
                        at(length, 1),
                        at(0, 1),
                        GroundMesh.rgba(timber.beam),
                    );
                    continue;
                }
                walls.liftedQuad(
                    at(0, 0),
                    at(length, 0),
                    at(length, 1),
                    at(0, 1),
                    earthLow,
                    earthLow,
                    earthHigh,
                    earthHigh,
                );
                for (let course = 0; course < courses; course++) {
                    const v0 = (course + 0.1) / courses,
                        v1 = (course + 0.94) / courses,
                        tones = rise.courses[Math.min(course, rise.courses.length - 1)];
                    // Every other course starts half a stone back.
                    let from = course % 2 ? -wallRule.stone[0] / 2 : 0;
                    while (from < length) {
                        const width = LandscapeLayout.lerp(
                                wallRule.stone[0],
                                wallRule.stone[1],
                                R(),
                            ),
                            t0 = Math.max(0, from + 3),
                            t1 = Math.min(length, from + width - 3),
                            tone = GroundMesh.rgba(tones[Math.floor(R() * tones.length)]);
                        if (t1 > t0 + 8) {
                            walls.liftedQuad(
                                at(t0, v0),
                                at(t1, v0),
                                at(t1 - 3, v1),
                                at(t0 + 3, v1),
                                tone,
                            );
                            walls.liftedQuad(
                                at(t0 + 3, v1 - 0.12 / courses),
                                at(t1 - 3, v1 - 0.12 / courses),
                                at(t1 - 3, v1),
                                at(t0 + 3, v1),
                                GroundMesh.rgba(rise.stoneLight, 0.5),
                            );
                        }
                        from += width;
                    }
                }
                walls.liftedQuad(
                    at(0, 0),
                    at(length, 0),
                    at(length, 0.12),
                    at(0, 0.12),
                    GroundMesh.rgba(rise.foot, 0.55),
                );
            }
            out.take(tier.tops);
            tier.tops = null;
            // Along every rim: a low stone parapet, seen from outside over a wall facing the viewer and from inside
            // over one facing away, and a row of cap stones on it.
            const caps = new GroundMesh(HS, out),
                capRule = theme.terrain.cap,
                capHeight = tier.height + wallRule.parapet;
            caps.material = M.stone;
            for (const rim of terrain.rims) {
                if (rim.height !== tier.height) continue;
                for (let i = 0; i < rim.points.length - 1; i++) {
                    const [x0, y0] = rim.points[i],
                        [x1, y1] = rim.points[i + 1];
                    caps.liftedQuad(
                        [x0, y0, tier.height],
                        [x1, y1, tier.height],
                        [x1, y1, capHeight],
                        [x0, y0, capHeight],
                        GroundMesh.rgba(rise.parapet),
                    );
                }
                // Stones follow the rim by distance, each lying along the stretch it sits on.
                let next = capRule.length[0] / 2,
                    walked = 0;
                for (let i = 0; i < rim.points.length - 1; i++) {
                    const [x0, y0] = rim.points[i],
                        [x1, y1] = rim.points[i + 1],
                        length = Math.hypot(x1 - x0, y1 - y0),
                        // The stretch as it lies on the screen.
                        sx = (x1 - x0) / (length || 1),
                        sy = ((y1 - y0) / (length || 1)) * GS,
                        angle = Math.atan2(sy, sx),
                        squash = Math.hypot(sx, sy);
                    while (next <= walked + length) {
                        const t = (next - walked) / length,
                            size = LandscapeLayout.lerp(capRule.length[0], capRule.length[1], R()),
                            rx = Math.max(capRule.thickness, (size / 2) * squash),
                            ry = capRule.thickness,
                            tone = rise.caps[Math.floor(R() * rise.caps.length)],
                            up = -HS * capHeight,
                            oval = (dx, dy, kx, ky, color) =>
                                caps.fill(
                                    GroundMesh.arcPoints(
                                        dx,
                                        up + dy,
                                        rx * kx,
                                        ry * ky,
                                        0,
                                        TAU,
                                        angle,
                                        TAU / 10,
                                    ).slice(0, -1),
                                    color,
                                );
                        caps.upright(
                            LandscapeLayout.lerp(x0, x1, t),
                            LandscapeLayout.lerp(y0, y1, t),
                            () => {
                                oval(3, 5, 1, 1, GroundMesh.rgba(rise.capShade, 0.5));
                                oval(0, 0, 1, 1, GroundMesh.rgba(tone));
                                oval(-2, -3, 0.5, 0.42, GroundMesh.rgba(rise.capLight, 0.6));
                            },
                        );
                        next += size + capRule.gap;
                    }
                    walked += length;
                }
            }
            // On this surface: the shadow of each wall standing on it, towards the lower right of the screen, and a
            // shade along the wall's top line that shows on the ground behind a wall seen from its back.
            const shadows = new GroundMesh(HS, out),
                above = tiers[index + 1]?.height ?? Infinity;
            shadows.material = M.shadow;
            for (const rim of terrain.rims) {
                if (rim.low < tier.height || rim.low >= above) continue;
                // A soft band cannot follow a rounded corner's short steps without folding over itself: the corner
                // is taken as one bend.
                const line = rim.points.filter(
                    ([x, y], i, points) =>
                        i === points.length - 1 ||
                        !i ||
                        Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) >= shadowRule.width,
                );
                shadows.offset(
                    shadowRule.offset[0],
                    shadowRule.offset[1] * GS - HS * tier.height,
                    () =>
                        shadows.stroke(
                            line,
                            shadowRule.width,
                            GroundMesh.rgba(rise.shadow, shadowRule.alpha),
                            {
                                feather: shadowRule.feather,
                            },
                        ),
                );
                shadows.offset(0, -HS * rim.height, () =>
                    shadows.stroke(line, 0, GroundMesh.rgba(rise.shade, shadowRule.backAlpha), {
                        feather: shadowRule.backFeather,
                    }),
                );
            }
        });
        // Terrain clipping copies the exterior prefix verbatim before lifting the on-map ranges.
        return { vertices: GroundMesh.packGround(out), exterior };
    }

    // `heightScale`: how far up the screen one unit of height is drawn. `data`: where the triangles go.
    constructor(heightScale, data = new Floats(Float64Array)) {
        this.heightScale = heightScale;
        this.data = data;
        // Screen-space offset of the vertices being added, and the world rectangle they are clipped to.
        this.ox = 0;
        this.oy = 0;
        this.clip = null;
        // Upright mode: every vertex sits on this ground point and the shape's own coordinates are its offset.
        this.anchor = null;
        this.material = M.grass;
    }
    vertex(x, y, color) {
        const meta = [0, this.anchor && this.material === M.leaf ? -0.28 : 0, this.material];
        return this.anchor
            ? [this.anchor[0], this.anchor[1], x, y, ...color, ...meta]
            : [x, y, this.ox, this.oy, ...color, ...meta];
    }
    // A vertex standing `height` above the ground point (x, y).
    lifted(x, y, height, color, nx, ny) {
        return [x, y, 0, -this.heightScale * height, ...color, nx, ny, this.material];
    }
    // A quad of [x, y, height] corners.
    liftedQuad(a, b, c, d, ca, cb = ca, cc = cb, cd = ca) {
        const dx = b[0] - a[0],
            dy = b[1] - a[1],
            length = Math.hypot(dx, dy) || 1;
        const nx = (dy / length) * 0.88,
            ny = (-dx / length) * 0.88;
        const va = this.lifted(...a, ca, nx, ny),
            vc = this.lifted(...c, cc, nx, ny);
        this.triangle(va, this.lifted(...b, cb, nx, ny), vc);
        this.triangle(va, vc, this.lifted(...d, cd, nx, ny));
    }
    triangle(a, b, c) {
        if (!this.clip) return this.data.triangle(a, b, c);
        // Clip to the rectangle, carrying colour across each cut.
        let polygon = [a, b, c];
        const [x0, y0, x1, y1] = this.clip;
        for (const [axis, sign, limit] of [
            [0, -1, -x0],
            [0, 1, x1],
            [1, -1, -y0],
            [1, 1, y1],
        ]) {
            const out = [];
            for (let i = 0; i < polygon.length; i++) {
                const p = polygon[i],
                    q = polygon[(i + 1) % polygon.length],
                    dp = sign * p[axis] - limit,
                    dq = sign * q[axis] - limit;
                if (dp <= 0) out.push(p);
                if (dp <= 0 !== dq <= 0) {
                    const t = dp / (dp - dq);
                    out.push(p.map((value, k) => value + (q[k] - value) * t));
                }
            }
            polygon = out;
            if (polygon.length < 3) return 0;
        }
        for (let i = 1; i < polygon.length - 1; i++)
            this.data.triangle(polygon[0], polygon[i], polygon[i + 1]);
        return 0;
    }
    // Runs `build` with every vertex offset on screen by (ox, oy).
    offset(ox, oy, build) {
        const px = this.ox,
            py = this.oy;
        this.ox = ox;
        this.oy = oy;
        build();
        this.ox = px;
        this.oy = py;
    }
    clipped(rect, build) {
        this.clip = rect;
        build();
        this.clip = null;
    }
    // Runs `build` in upright coordinates above the ground point (x, y): shapes there are not squashed.
    upright(x, y, build) {
        this.anchor = [x, y];
        build();
        this.anchor = null;
    }
    quad(a, b, c, d, ca, cb = ca, cc = cb, cd = ca) {
        const va = this.vertex(a[0], a[1], ca),
            vc = this.vertex(c[0], c[1], cc);
        this.triangle(va, this.vertex(b[0], b[1], cb), vc);
        this.triangle(va, vc, this.vertex(d[0], d[1], cd));
    }
    // A closed outline filled from a point it is star-shaped about (its centroid unless given); `centre` may
    // carry its own colour, which shades the fill from the middle out.
    fill(points, color, centre = GroundMesh.centroid(points), centreColor = color) {
        const middle = this.vertex(centre[0], centre[1], centreColor);
        for (let i = 0; i < points.length; i++) {
            const a = points[i],
                b = points[(i + 1) % points.length];
            this.triangle(middle, this.vertex(a[0], a[1], color), this.vertex(b[0], b[1], color));
        }
    }
    // A surface normal, not a geometric lift. The same polygon keeps its color and footprint.
    relief(points, color, normal) {
        const vertices = points.map(([x, y], index) => {
            const v = this.vertex(x, y, color);
            [v[8], v[9]] = normal(index);
            return v;
        });
        for (let i = 1; i + 1 < vertices.length; i++)
            this.triangle(vertices[0], vertices[i], vertices[i + 1]);
    }
    // A blurred shape: solid inside `points` shrunk by `feather`, fading to nothing as far outside.
    soft(points, color, feather, centre = GroundMesh.centroid(points)) {
        const radius =
                points.reduce((sum, p) => sum + Math.hypot(p[0] - centre[0], p[1] - centre[1]), 0) /
                points.length,
            k = LandscapeLayout.clamp(feather / (radius || 1), 0, 0.95),
            inner = GroundMesh.scaled(points, centre[0], centre[1], 1 - k),
            outer = GroundMesh.scaled(points, centre[0], centre[1], 1 + k),
            none = GroundMesh.clear(color);
        this.fill(inner, color, centre);
        for (let i = 0; i < points.length; i++) {
            const j = (i + 1) % points.length;
            this.quad(inner[i], inner[j], outer[j], outer[i], color, color, none, none);
        }
    }
    softEllipse(x, y, rx, ry, color, core = 0.35) {
        const none = GroundMesh.clear(color),
            ring = GroundMesh.arcPoints(x, y, rx, ry, 0, TAU, 0, TAU / 20).slice(0, -1),
            inner = GroundMesh.scaled(ring, x, y, core);
        this.fill(inner, color, [x, y]);
        for (let i = 0; i < ring.length; i++) {
            const j = (i + 1) % ring.length;
            this.quad(inner[i], inner[j], ring[j], ring[i], color, color, none, none);
        }
    }
    // A line of `width` along `points`, mitred at every bend; `feather` adds a fade to nothing on both sides.
    stroke(points, width, color, { closed = false, feather = 0 } = {}) {
        const n = points.length,
            half = width / 2,
            left = [],
            right = [],
            farLeft = [],
            farRight = [];
        for (let i = 0; i < n; i++) {
            const before = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)],
                after = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)],
                p = points[i];
            let ax = p[0] - before[0],
                ay = p[1] - before[1],
                bx = after[0] - p[0],
                by = after[1] - p[1];
            const al = Math.hypot(ax, ay),
                bl = Math.hypot(bx, by);
            if (!al) [ax, ay] = [bx / (bl || 1), by / (bl || 1)];
            else [ax, ay] = [ax / al, ay / al];
            if (!bl) [bx, by] = [ax, ay];
            else [bx, by] = [bx / bl, by / bl];
            let nx = -(ay + by),
                ny = ax + bx;
            const length = Math.hypot(nx, ny) || 1;
            nx /= length;
            ny /= length;
            // The mitre grows with the bend; capped so a hairpin cannot spike.
            const mitre = Math.min(2, 1 / Math.max(0.2, nx * -ay + ny * ax));
            left.push([p[0] + nx * half * mitre, p[1] + ny * half * mitre]);
            right.push([p[0] - nx * half * mitre, p[1] - ny * half * mitre]);
            if (feather) {
                farLeft.push([
                    p[0] + nx * (half + feather) * mitre,
                    p[1] + ny * (half + feather) * mitre,
                ]);
                farRight.push([
                    p[0] - nx * (half + feather) * mitre,
                    p[1] - ny * (half + feather) * mitre,
                ]);
            }
        }
        const none = GroundMesh.clear(color);
        for (let i = 0; i < (closed ? n : n - 1); i++) {
            const j = (i + 1) % n;
            if (half) this.quad(left[i], left[j], right[j], right[i], color);
            if (feather) {
                this.quad(farLeft[i], farLeft[j], left[j], left[i], none, none, color, color);
                this.quad(right[i], right[j], farRight[j], farRight[i], color, color, none, none);
            }
        }
    }
    // A polygon of any shape, by its triangles (index triples into `points`).
    triangles(points, triangles, color) {
        for (const [a, b, c] of triangles)
            this.triangle(
                this.vertex(points[a][0], points[a][1], color),
                this.vertex(points[b][0], points[b][1], color),
                this.vertex(points[c][0], points[c][1], color),
            );
    }
    // The band between a closed outline and the same outline moved `reach` outward (inward when negative),
    // shaded from `color` on the outline to `far`.
    fringe(points, reach, color, far = GroundMesh.clear(color)) {
        const other = GroundMesh.grown(points, reach);
        for (let i = 0; i < points.length; i++) {
            const j = (i + 1) % points.length;
            this.quad(points[i], points[j], other[j], other[i], color, color, far, far);
        }
    }
    // The part of a ring between two radii and two angles.
    band(x, y, inner, outer, start, end, color) {
        const a = GroundMesh.arcPoints(x, y, inner, inner, start, end),
            b = GroundMesh.arcPoints(x, y, outer, outer, start, end);
        for (let i = 0; i < a.length - 1; i++) this.quad(a[i], a[i + 1], b[i + 1], b[i], color);
    }
}

export { GroundMesh };
