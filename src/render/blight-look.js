// How a living unit under the blight (깜부기, a black smut; sim/blight.js `unit.blighted`) is marked. The body,
// silhouette and face stay as authored. The mark is particles: a few near-black violet soot motes rise from the head
// and shoulders, sway and fade, and every few seconds a small puff bursts from one shoulder. A broken dark violet
// ring lies outside the team ring. Nothing sticks to the body. When the unit is freed (`freeing` 0..1 over
// `freeMs`) the soot is blown off to one side and the ring widens and fades.
// Presentation only: every mote is a function of (unit id hash, display time), so the same tick draws the same
// picture and nothing is stored per mote. Not the corpse paint (dead-unit-look.js) and not a faction colour.
// Motes reuse the shared tintable atlas particle (effect art `thorn`) and the ring is one mesh on the team ring's
// pipeline, both prepared at boot: no new art, atlas, program or shader during a match.
// Standing on creep (감염 밭, BlightField.shelteredBy) is a buff and is marked apart from the blight itself: a soft
// bright violet ring of light under the team ring (`creep.glow`), and, only while that soldier is hurt and so
// healing, small green plus signs rising off its body (`creep.plus`). The ring is one more mesh of the same pipeline,
// drawn in one stretch, so the draws do not follow the number of soldiers; the plus signs are flat rectangles on the
// 2D layer, drawn after the health bars so the bars never hide them.
import { HashUtil } from '../sim/map-generation.js';

const BLIGHT_LOOK = Object.freeze({
    // The black cannon and the potato it is raised from (sim/black-cannon.js): the forward cannon's and the potato's
    // own art under a flat dark violet wash (a unit paint, dead-unit-look.js drawUnitQuads).
    black: Object.freeze({
        alpha: 1,
        wash: Object.freeze([0.34, 0.2, 0.46, 1]),
        washAlpha: 0.5,
    }),
    colors: Object.freeze({
        // Motes: mostly soot, some dark violet, a rare dull magenta glint.
        soot: '#1a0f22',
        violet: '#3b2152',
        glint: '#8a4a96',
        ring: '#2a1140',
    }),
    // Being freed takes this long (the soot leaves, the ring widens and fades).
    freeMs: 700,
    // A unit whose state is already free keeps its mark this long at most while its `blightFreed` event has not
    // reached the display yet.
    eventWaitMs: 300,
    ringAlpha: 0.9,
    ringHalfPx: 1.25,
    creep: Object.freeze({
        // The ring of light, in team ring radii: nothing at `from`, brightest at `peak`, gone at `to`. It breathes
        // between the two alphas every `pulseMs`.
        glow: Object.freeze({
            color: '#b65cff',
            core: '#e6c2ff',
            from: 0.9,
            peak: 1.4,
            to: 2,
            alpha: Object.freeze([0.78, 1]),
            pulseMs: 1100,
            segments: 28,
        }),
        // One plus per soldier (two on a body at least `largeHalf` view units half high), `size` body half heights
        // from middle to tip with a floor in CSS pixels. Each starts low on one side of the body, rises `rise` half
        // heights over `lifeMs` and fades. Drawn on the 2D layer, over the health bars.
        plus: Object.freeze({
            fill: '#7dff6b',
            edge: '#0d3a14',
            size: 0.51,
            minSizePx: 8.25,
            sizeHalfCap: 48,
            rise: 1.3,
            minRisePx: 14,
            lifeMs: 900,
            largeHalf: 32,
        }),
    }),
    // The ring's radius over the team ring's, how much wider it ends when freed, and its arcs (start, length in
    // degrees): three unequal dashes.
    ringScale: 1.42,
    ringFreeGrow: 0.35,
    arcs: Object.freeze([
        [8, 78],
        [128, 52],
        [222, 96],
    ]),
    // The emitting width of a body, in body half-heights (a species may give its own).
    width: Object.freeze({ default: 0.7, rice: 0.6, chestnut: 1, walnut: 0.85, dandelion: 0.4 }),
    motes: Object.freeze({
        // Motes rising at once, by the body's half height in view units (the 1x view is VIEW_W of them wide): 4 on
        // a soldier, more on a large body (walnut, coconut) and on a hero.
        counts: Object.freeze([
            [0, 4],
            [32, 6],
            [55, 8],
        ]),
        // One mote's life.
        lifeMs: Object.freeze([1500, 2300]),
        // Sizes are a share of the body's half height with a floor in CSS pixels, so a small soldier's soot is
        // never too small to see.
        size: 0.24,
        minSizePx: 4.5,
        // A body taller than this half height (view units) gets more motes, not larger ones: soot stays a powder.
        sizeHalfCap: 48,
        rise: 0.9,
        minRisePx: 14,
        sway: 0.12,
        minSwayPx: 2,
        alpha: 0.92,
        // The puff: every `everyMs` (each unit at its own moment) `count` motes burst from one shoulder for `ms`.
        puff: Object.freeze({ everyMs: 3200, ms: 600, count: 4, reach: 0.7, minReachPx: 11 }),
        // Freed: this many motes are swept off sideways and up, as far as `reach`. Units freed on one tick (a spore
        // sac's captives) share `crowd` units' worth of motes, never fewer than `minCount` each, so a freed crowd
        // is not covered in soot.
        free: Object.freeze({ count: 9, crowd: 4, minCount: 3, reach: 1.7, minReachPx: 26 }),
    }),
    // The spore sac (sim/spore-sac.js), a placeholder: a lumpy near-black violet pouch. Each lump is a disc
    // (x, y, radius in sac radii from the sac's middle, colour); the blight's soot rises from it like from a body.
    sac: Object.freeze({
        // The sac's middle stands this many radii above its ground point.
        lift: 0.8,
        shadow: Object.freeze([0.06, 0.03, 0.09, 0.32]),
        // The thread from the sac to each captive's feet (colour, width in view units).
        tether: Object.freeze([0.165, 0.067, 0.251, 0.6]),
        tetherWidth: 2,
        lumps: Object.freeze([
            [0, 0, 1.08, '#1a0f22'],
            [-0.62, 0.34, 0.6, '#1a0f22'],
            [0.66, 0.3, 0.56, '#1a0f22'],
            [0.1, -0.7, 0.52, '#1a0f22'],
            [0, 0, 1, '#2a1140'],
            [-0.6, 0.32, 0.52, '#2a1140'],
            [0.64, 0.28, 0.48, '#2a1140'],
            [0.1, -0.68, 0.44, '#2a1140'],
            [0.42, 0.18, 0.14, '#3b2152'], // Violet growth, not a painted specular spot.
        ]),
    }),
    // The blight field's ground (sim/blight-field.js), a placeholder. Radii are in cells, colours are RGBA.
    field: Object.freeze({
        // The stain is drawn on a grid of this many world units.
        cellSize: 25,
        // Every cell on a field is one dark blot wide enough to close over its neighbours, with a smaller violet lump
        // and, on some cells, a dull glint: at a hashed place in the cell, so the ground reads as one stain.
        blot: 0.9,
        blotColor: Object.freeze([0.115, 0.055, 0.16, 0.94]),
        lump: Object.freeze({
            radius: 0.34,
            spread: 0.3,
            color: Object.freeze([0.23, 0.13, 0.32, 0.9]),
        }),
        glint: Object.freeze({
            chance: 0.22,
            radius: 0.11,
            spread: 0.36,
            color: Object.freeze([0.54, 0.29, 0.59, 0.85]),
        }),
        // A field's edge moves to its new radius over this long, widening or drying.
        moveMs: 900,
        // A broken root's field turns this dry colour, its outer `rim` cells paler still, and leaves ash where it
        // has gone; what is left when the field is gone fades over `fadeMs`.
        dry: Object.freeze({
            blot: Object.freeze([0.27, 0.22, 0.2, 0.82]),
            rimBlot: Object.freeze([0.5, 0.44, 0.36, 0.8]),
            crack: Object.freeze([0.12, 0.09, 0.09, 0.85]),
            rim: 1.4,
        }),
        ash: Object.freeze({
            radius: 0.4,
            spread: 0.2,
            color: Object.freeze([0.45, 0.41, 0.35, 0.42]),
        }),
        fadeMs: 900,
    }),
    // A black fog gathering (sim/fog-arrival.js), a placeholder: soot drifting in on the wind to where the fog is
    // about to stand. Distances are world units.
    cloud: Object.freeze({
        // The wind blows along this unit vector on the ground (toward the player's end of the map and across it),
        // and the cloud starts `drift` upwind of its place and `lift` above the ground.
        wind: Object.freeze([-0.5, 0.866]),
        drift: 420,
        lift: 70,
        // Its body is `puffs` large dim motes and its soot `motes` small ones when it is thickest, `thin` of them
        // when it first shows. Each lives `lifeMs` and streams `streak` downwind while it does; sizes are a share
        // of the cloud's radius, alphas run from the thin cloud's to the thick one's.
        thin: 0.35,
        streak: 110,
        puffs: Object.freeze({
            count: 22,
            lifeMs: Object.freeze([2200, 3400]),
            size: Object.freeze([0.7, 1.25]),
            alpha: Object.freeze([0.22, 0.6]),
        }),
        motes: Object.freeze({
            count: 70,
            lifeMs: Object.freeze([1300, 2100]),
            size: Object.freeze([0.14, 0.42]),
            alpha: Object.freeze([0.4, 0.9]),
        }),
        // The ground it will settle on: a stain that darkens, inside a ring that closes in from `ringFrom` radii
        // as the arrival nears.
        stain: Object.freeze([0.115, 0.055, 0.16]),
        stainAlpha: Object.freeze([0.22, 0.6]),
        ring: Object.freeze([0.54, 0.29, 0.59]),
        ringAlpha: Object.freeze([0.45, 0.95]),
        ringFrom: 2,
        ringWidth: 4,
        ringSegments: 40,
    }),
});

class BlightLook {
    static rgb(hex, alpha = 1) {
        return [
            parseInt(hex.slice(1, 3), 16) / 255,
            parseInt(hex.slice(3, 5), 16) / 255,
            parseInt(hex.slice(5, 7), 16) / 255,
            alpha,
        ];
    }
    static mesh(vertices, indices) {
        return {
            vertices: new Float32Array(vertices),
            indices: new Uint16Array(indices),
            strideFloats: 11,
            partCount: 1,
            morphCount: 0,
            nonScalingStroke: true,
        };
    }
    // The broken ring on a unit circle; the stroke width is in CSS pixels (as the team ring's).
    static buildRing() {
        const vertices = [],
            indices = [];
        for (const [start, length] of BLIGHT_LOOK.arcs) {
            const steps = Math.max(2, Math.round(length / 14));
            for (let i = 0; i <= steps; i++) {
                const angle = ((start + (length * i) / steps) * Math.PI) / 180,
                    x = Math.cos(angle),
                    y = Math.sin(angle),
                    at = vertices.length / 11;
                for (const offset of [BLIGHT_LOOK.ringHalfPx, -BLIGHT_LOOK.ringHalfPx])
                    vertices.push(x, y, 1, 1, 1, 1, -y, x, 0, offset, 0);
                if (i) indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1);
            }
        }
        return BlightLook.mesh(vertices, indices);
    }
    // The creep ring of light on a unit circle scaled by the team ring: soft on both sides of a bright middle.
    static buildCreepGlow() {
        const { color, core, from, peak, to, segments } = BLIGHT_LOOK.creep.glow,
            bands = [
                [from, BlightLook.rgb(color, 0)],
                [peak - 0.22, BlightLook.rgb(color, 0.65)],
                [peak, BlightLook.rgb(core, 0.95)],
                [peak + 0.22, BlightLook.rgb(color, 0.65)],
                [to, BlightLook.rgb(color, 0)],
            ],
            vertices = [],
            indices = [];
        for (let i = 0; i <= segments; i++) {
            const angle = (i / segments) * Math.PI * 2,
                x = Math.cos(angle),
                y = Math.sin(angle);
            for (const [radius, band] of bands)
                vertices.push(x * radius, y * radius, ...band, 0, 0, 0, 0, 0);
            if (!i) continue;
            for (let k = 0; k < bands.length - 1; k++) {
                const a = (i - 1) * bands.length + k,
                    b = i * bands.length + k;
                indices.push(a, b, b + 1, a, b + 1, a + 1);
            }
        }
        return BlightLook.mesh(vertices, indices);
    }
    // Three integers to a number in [0, 1), without building a string.
    static chance(a, b, c) {
        const h = HashUtil.word(HashUtil.word(HashUtil.word(HashUtil.OFFSET, a), b), c);
        return HashUtil.finish(h) / 4294967296;
    }
    static easeOut(t) {
        return 1 - (1 - t) * (1 - t);
    }

    static freeMs = BLIGHT_LOOK.freeMs;
    static eventWaitMs = BLIGHT_LOOK.eventWaitMs;
    // How many motes each of `together` units freed on one tick blows off.
    static freeMotes(together) {
        const { count, crowd, minCount } = BLIGHT_LOOK.motes.free;
        return together <= crowd
            ? count
            : Math.max(minCount, Math.round((count * crowd) / together));
    }
    constructor(context) {
        this.sacLumps = BLIGHT_LOOK.sac.lumps.map(([x, y, r, color]) => [
            x,
            y,
            r,
            BlightLook.rgb(color),
        ]);
        const { soot, violet, glint, ring } = BLIGHT_LOOK.colors;
        this.ringColor = BlightLook.rgb(ring);
        this.moteColors = [BlightLook.rgb(soot), BlightLook.rgb(violet), BlightLook.rgb(glint)];
        this.ring = context.createMesh(BlightLook.buildRing());
        this.matrix = new Float32Array(6);
        // One options record for every ring draw (nothing is allocated per ring).
        this.ringDraw = { transform: this.matrix };
        this.glow = context.createMesh(BlightLook.buildCreepGlow());
    }
    // Boot: the meshes are uploaded and drawn once, so a match never prepares them.
    prepare(C) {
        C.drawMesh(this.ring);
        C.drawMesh(this.glow);
    }
    // The creep ring of light around a team ring's place (rx, ry: the team ring's radii on screen) at `timeMs`.
    drawCreepGlow(C, x, y, rx, ry, timeMs) {
        const { alpha, pulseMs } = BLIGHT_LOOK.creep.glow,
            m = this.matrix;
        m[0] = rx;
        m[1] = 0;
        m[2] = 0;
        m[3] = ry;
        m[4] = x;
        m[5] = y;
        C.forceColor = null;
        C.globalAlpha =
            alpha[0] +
            (alpha[1] - alpha[0]) * (0.5 + 0.5 * Math.sin((timeMs / pulseMs) * Math.PI * 2));
        C.drawMesh(this.glow, this.ringDraw);
    }
    // The plus signs rising off a healing body at `timeMs`, on the 2D layer (a dark plus with a bright one inside
    // it). (cx, cy), `half`, `px`, `unit` as in drawMotes.
    drawPluses(ctx, seed, cx, cy, half, px, unit, timeMs) {
        const spec = BLIGHT_LOOK.creep.plus,
            count = half >= spec.largeHalf * unit ? 2 : 1,
            size = Math.max(
                spec.minSizePx * px,
                Math.min(half, spec.sizeHalfCap * unit) * spec.size,
            ),
            rise = Math.max(spec.minRisePx * px, half * spec.rise);
        for (let i = 0; i < count; i++) {
            const at = timeMs / spec.lifeMs + BlightLook.chance(seed, 70, 0) + i / count,
                cycle = Math.floor(at),
                u = at - cycle,
                // Left or right of the face, at least a plus's own half width out.
                away = BlightLook.chance(seed, 71 + i, cycle) * 2 - 1,
                side = Math.sign(away) * Math.max(size, half * (0.45 + 0.3 * Math.abs(away)));
            const x = cx + side,
                y = cy + half * 0.8 - rise * u;
            ctx.globalAlpha = Math.max(0, Math.min(1, u / 0.12, (1 - u) / 0.35));
            for (let layer = 0; layer < 2; layer++) {
                const grow = layer ? 0 : 0.22,
                    thin = (0.28 + grow) * size,
                    long = (0.84 + grow) * size;
                ctx.fillStyle = layer ? spec.fill : spec.edge;
                ctx.fillRect(x - thin, y - long, thin * 2, long * 2);
                ctx.fillRect(x - long, y - thin, long * 2, thin * 2);
            }
        }
        ctx.globalAlpha = 1;
    }
    // The emitting half width of a body whose half height is `half`.
    static halfWidth(type, half) {
        return half * (BLIGHT_LOOK.width[type] ?? BLIGHT_LOOK.width.default);
    }
    // The broken ring around the team ring (rx, ry: the team ring's radii on screen). `freeing` 0: whole.
    drawRing(C, x, y, rx, ry, seed, freeing) {
        const m = this.matrix,
            turn = BlightLook.chance(seed, 1, 0) * Math.PI * 2,
            grow = BLIGHT_LOOK.ringScale * (1 + BLIGHT_LOOK.ringFreeGrow * freeing),
            cos = Math.cos(turn),
            sin = Math.sin(turn);
        m[0] = rx * grow * cos;
        m[1] = ry * grow * sin;
        m[2] = -rx * grow * sin;
        m[3] = ry * grow * cos;
        m[4] = x;
        m[5] = y;
        C.forceColor = this.ringColor;
        C.globalAlpha = BLIGHT_LOOK.ringAlpha * (1 - freeing);
        C.drawMesh(this.ring, this.ringDraw);
    }
    // The motes of one body at `timeMs`. `art` is the shared particle (drawParticle(matrix, depth, color, alpha)).
    // (cx, cy): the body's middle on screen, half: its half height in canvas pixels, px: one CSS pixel, unit: one
    // view unit (so a threshold means the same body at any zoom and canvas size). `freeMotes`: the motes a freed
    // unit blows off (BlightLook.freeMotes).
    drawMotes(
        art,
        depth,
        type,
        seed,
        cx,
        cy,
        half,
        px,
        unit,
        timeMs,
        freeing,
        freeMotes = BLIGHT_LOOK.motes.free.count,
    ) {
        const spec = BLIGHT_LOOK.motes,
            halfW = BlightLook.halfWidth(type, half),
            base = Math.max(
                spec.minSizePx * px,
                Math.min(half, spec.sizeHalfCap * unit) * spec.size,
            );
        if (freeing > 0) {
            if (freeing >= 1) return;
            // Blown off: every mote leaves sideways and up in the unit's own wind direction.
            const wind = BlightLook.chance(seed, 3, 0) < 0.5 ? -1 : 1,
                reach = Math.max(spec.free.minReachPx * px, half * spec.free.reach),
                go = BlightLook.easeOut(freeing);
            for (let i = 0; i < freeMotes; i++) {
                const r1 = BlightLook.chance(seed, 4, i),
                    r2 = BlightLook.chance(seed, 5, i),
                    r3 = BlightLook.chance(seed, 6, i),
                    angle = ((-38 + (r1 * 2 - 1) * 46) * Math.PI) / 180,
                    far = reach * (0.45 + 0.75 * r2) * go,
                    // It leaves from the body's upper outline, never from over the face.
                    from = ((-165 + 150 * r3) * Math.PI) / 180;
                this.mote(
                    art,
                    depth,
                    cx + Math.cos(from) * halfW * 0.9 + wind * Math.cos(angle) * far,
                    cy + Math.sin(from) * half * 0.85 + Math.sin(angle) * far,
                    base * (0.8 + 0.6 * r2) * (1 + 0.3 * freeing),
                    spec.alpha * (1 - freeing) ** 1.3,
                    r1,
                );
            }
            return;
        }
        let count = spec.counts[0][1];
        for (const [fromHalf, motes] of spec.counts) if (half >= fromHalf * unit) count = motes;
        const rise = Math.max(spec.minRisePx * px, half * spec.rise),
            sway = Math.max(spec.minSwayPx * px, half * spec.sway);
        for (let i = 0; i < count; i++) {
            const life =
                    spec.lifeMs[0] +
                    (spec.lifeMs[1] - spec.lifeMs[0]) * BlightLook.chance(seed, 7, i),
                at = timeMs + BlightLook.chance(seed, 8, i) * life,
                cycle = Math.floor(at / life),
                u = at / life - cycle,
                r1 = BlightLook.chance(seed, 10 + i, cycle),
                r2 = BlightLook.chance(seed, 20 + i, cycle),
                r3 = BlightLook.chance(seed, 30 + i, cycle),
                // Born on the body's upper outline (head and shoulders), never over the face.
                from = ((-165 + 150 * r1) * Math.PI) / 180,
                fadeOut = Math.min(1, Math.max(0, (u - 0.55) / 0.45));
            this.mote(
                art,
                depth,
                cx + Math.cos(from) * halfW * 0.9 + Math.sin(u * 7 * (0.7 + r2) + r1 * 6.28) * sway,
                cy + Math.sin(from) * half * 0.85 - rise * (0.75 + 0.5 * r3) * u,
                base * (0.6 + 0.75 * r3 * r3) * (0.9 + 0.25 * u),
                spec.alpha * Math.min(1, u / 0.12) * (1 - fadeOut * fadeOut),
                r3,
            );
        }
        // The puff.
        const puff = spec.puff,
            when = timeMs + BlightLook.chance(seed, 9, 0) * puff.everyMs,
            burst = Math.floor(when / puff.everyMs),
            t = (when - burst * puff.everyMs) / puff.ms;
        if (t >= 1) return;
        const side = BlightLook.chance(seed, 40, burst) < 0.5 ? -1 : 1,
            reach = Math.max(puff.minReachPx * px, half * puff.reach) * BlightLook.easeOut(t),
            ox = cx + side * halfW * 0.55,
            oy = cy - half * 0.55;
        for (let i = 0; i < puff.count; i++) {
            const r1 = BlightLook.chance(seed, 41 + i, burst),
                r2 = BlightLook.chance(seed, 51 + i, burst),
                angle = ((-90 + side * 25 + (r1 * 2 - 1) * 60) * Math.PI) / 180;
            this.mote(
                art,
                depth,
                ox + Math.cos(angle) * reach * (0.5 + 0.6 * r2),
                oy + Math.sin(angle) * reach * (0.5 + 0.6 * r2),
                base * (0.8 + 0.5 * r2) * (0.9 + 0.3 * t),
                spec.alpha * (1 - t * t),
                r1,
            );
        }
    }
    // A spore cloud at `timeMs`, `thick` 0..1 (0 as its warning begins, 1 as its soldiers appear). (cx, cy): its
    // middle on screen now, (rx, ry): its radii in canvas pixels, (sx, sy): how far a mote streams downwind over
    // its life, in canvas pixels. Every mote is a function of (seed, time), as a body's soot is.
    drawCloud(art, depth, seed, cx, cy, rx, ry, sx, sy, timeMs, thick) {
        const spec = BLIGHT_LOOK.cloud,
            share = spec.thin + (1 - spec.thin) * thick;
        // The large dim motes first, so the small ones lie over them. A large one is never the glint colour.
        this.cloudLayer(
            art,
            depth,
            seed,
            cx,
            cy,
            rx,
            ry,
            sx,
            sy,
            timeMs,
            thick,
            share,
            spec.puffs,
            0.9,
        );
        this.cloudLayer(
            art,
            depth,
            seed + 1,
            cx,
            cy,
            rx,
            ry,
            sx,
            sy,
            timeMs,
            thick,
            share,
            spec.motes,
            1,
        );
    }
    cloudLayer(art, depth, seed, cx, cy, rx, ry, sx, sy, timeMs, thick, share, layer, colors) {
        const count = Math.round(layer.count * share),
            alpha = layer.alpha[0] + (layer.alpha[1] - layer.alpha[0]) * thick;
        for (let i = 0; i < count; i++) {
            const life =
                    layer.lifeMs[0] +
                    (layer.lifeMs[1] - layer.lifeMs[0]) * BlightLook.chance(seed, 60, i),
                at = timeMs + BlightLook.chance(seed, 61, i) * life,
                cycle = Math.floor(at / life),
                u = at / life - cycle,
                r1 = BlightLook.chance(seed, 62 + i, cycle),
                r2 = BlightLook.chance(seed, 162 + i, cycle),
                r3 = BlightLook.chance(seed, 262 + i, cycle),
                // Its home in the cloud: even over the disc.
                far = Math.sqrt(r1) * 0.95,
                angle = r2 * Math.PI * 2,
                fadeOut = Math.min(1, Math.max(0, (u - 0.6) / 0.4));
            this.mote(
                art,
                depth,
                cx + Math.cos(angle) * far * rx + sx * (u - 0.6),
                cy + Math.sin(angle) * far * ry + sy * (u - 0.6) - ry * 0.6 * r3,
                rx * (layer.size[0] + (layer.size[1] - layer.size[0]) * r3 * r3),
                alpha * Math.min(1, u / 0.15) * (1 - fadeOut * fadeOut),
                r3 * colors,
            );
        }
    }
    // The spore sac at (x, y) on screen, `radius` canvas pixels: `disc(x, y, radius, colour)` draws one lump.
    drawSac(disc, x, y, radius) {
        for (const [dx, dy, r, color] of this.sacLumps)
            disc(x + dx * radius, y + dy * radius, r * radius, color);
    }
    mote(art, depth, x, y, size, alpha, pick) {
        if (alpha <= 0.02) return;
        const m = this.matrix;
        m[0] = size;
        m[1] = 0;
        m[2] = 0;
        m[3] = size;
        m[4] = x;
        m[5] = y;
        art.drawParticle(m, depth, this.moteColors[pick < 0.62 ? 0 : pick < 0.93 ? 1 : 2], alpha);
    }
}

// The blight fields' ground on screen (sim/blight-field.js, the snapshot's `blightField`), a placeholder made of
// plain discs. Per field it keeps the radius last shown and when it changed (the tick's time), so the edge moves
// smoothly, and the widest it has been, so a drying field leaves ash. A cell's lump, glint and ash places are hashes
// of its grid position, so the same tick draws the same stain. A cell two fields cover is drawn once. Nothing is
// drawn per cell on its own: every disc goes into the ground pass's one triangle stream.
class BlightFieldLook {
    constructor() {
        // Field id -> { x, y, from, to, changedAt, peak, broken, goneAt }.
        this.fields = new Map();
        this.list = null;
        // Which draw last stained each cell of the map's grid.
        this.stamp = new Uint32Array(0);
        this.pass = 0;
        this.cols = 0;
        this.color = [0, 0, 0, 0];
    }
    // The next fields followed start unchanged (a match restarted or wound back).
    reset() {
        this.fields.clear();
        this.list = null;
    }
    // The map the stain is drawn on (world units).
    size(width, height) {
        const size = BLIGHT_LOOK.field.cellSize,
            cols = Math.ceil(width / size),
            cells = cols * Math.ceil(height / size);
        if (cols === this.cols && this.stamp.length === cells) return;
        this.cols = cols;
        this.stamp = new Uint32Array(cells);
    }
    // Each new snapshot: notes the fields that changed since the last one, at `now` (the snapshot's own time on the
    // display clock). The first fields seen are shown as they are.
    follow(patches, now) {
        if (patches === this.list) return;
        const first = this.list === null;
        this.list = patches;
        for (const { id, x, y, radius, broken } of patches) {
            let field = this.fields.get(id);
            if (!field) {
                field = { x, y, from: first ? radius : 0, to: radius, peak: radius, goneAt: null };
                field.changedAt = first ? -Infinity : now;
                this.fields.set(id, field);
            } else if (field.to !== radius) {
                field.from = this.radius(field, now);
                field.to = radius;
                field.changedAt = now;
            }
            field.broken = broken;
            field.peak = Math.max(field.peak, radius);
        }
        for (const [id, field] of this.fields) {
            if (patches.some((patch) => patch.id === id)) continue;
            if (field.goneAt === null) {
                field.from = this.radius(field, now);
                field.to = 0;
                field.changedAt = field.goneAt = now;
                field.broken = true;
            } else if (now - field.goneAt > BLIGHT_LOOK.field.fadeMs * 2) this.fields.delete(id);
        }
    }
    radius(field, now) {
        const share = Math.min(1, Math.max(0, now - field.changedAt) / BLIGHT_LOOK.field.moveMs);
        return field.from + (field.to - field.from) * BlightLook.easeOut(share);
    }
    tint(color, alpha) {
        const c = this.color;
        c[0] = color[0];
        c[1] = color[1];
        c[2] = color[2];
        c[3] = color[3] * alpha;
        return c;
    }
    // `disc(wx, wy, radius, colour)` draws a disc lying on the ground at a world point, `radius` world units;
    // `visible(x, y, radius)` says whether a circle of the ground is on screen.
    draw(now, disc, visible) {
        // The blots first, so no lump is covered by the next cell's blot; standing fields before drying ones, so a
        // cell both cover looks alive.
        this.cover(now, disc, visible, false, 0);
        this.cover(now, disc, visible, true, 0);
        this.cover(now, disc, visible, false, 1);
        this.cover(now, disc, visible, true, 1);
    }
    cover(now, disc, visible, broken, layer) {
        const look = BLIGHT_LOOK.field,
            size = look.cellSize,
            cols = this.cols,
            rows = this.stamp.length / cols;
        // One stamp value per layer of one frame, shared by the standing and the drying pass of that layer.
        if (!broken) this.pass++;
        const pass = this.pass;
        for (const field of this.fields.values()) {
            if (field.broken !== broken || !visible(field.x, field.y, field.peak + size)) continue;
            const radius = this.radius(field, now),
                reach = broken ? field.peak : radius,
                fade =
                    field.goneAt === null ? 1 : 1 - Math.min(1, (now - field.goneAt) / look.fadeMs);
            if (fade <= 0) continue;
            const fromCol = Math.max(0, Math.floor((field.x - reach) / size)),
                toCol = Math.min(cols - 1, Math.floor((field.x + reach) / size)),
                fromRow = Math.max(0, Math.floor((field.y - reach) / size)),
                toRow = Math.min(rows - 1, Math.floor((field.y + reach) / size));
            for (let row = fromRow; row <= toRow; row++)
                for (let col = fromCol; col <= toCol; col++) {
                    const dx = (col + 0.5) * size - field.x,
                        dy = (row + 0.5) * size - field.y,
                        distance = Math.sqrt(dx * dx + dy * dy),
                        index = row * cols + col;
                    if (distance > reach || this.stamp[index] === pass) continue;
                    const on = distance <= radius;
                    // Ash lies only under the first layer.
                    if (!on && layer) continue;
                    this.stamp[index] = pass;
                    if (!on) {
                        disc(
                            (col + 0.5 + (BlightLook.chance(col, row, 6) - 0.5) * look.ash.spread) *
                                size,
                            (row + 0.5 + (BlightLook.chance(col, row, 7) - 0.5) * look.ash.spread) *
                                size,
                            size * look.ash.radius,
                            this.tint(look.ash.color, fade),
                        );
                        continue;
                    }
                    // A cell the edge has just reached is still small.
                    const grown = Math.min(1, 0.45 + (radius - distance) / size);
                    if (!layer) {
                        const color = !broken
                            ? look.blotColor
                            : distance > radius - size * look.dry.rim
                              ? look.dry.rimBlot
                              : look.dry.blot;
                        disc(
                            (col + 0.5) * size,
                            (row + 0.5) * size,
                            size * look.blot * grown,
                            this.tint(color, fade),
                        );
                        continue;
                    }
                    disc(
                        (col + 0.5 + (BlightLook.chance(col, row, 1) - 0.5) * look.lump.spread) *
                            size,
                        (row + 0.5 + (BlightLook.chance(col, row, 2) - 0.5) * look.lump.spread) *
                            size,
                        size * look.lump.radius * grown * (broken ? 0.45 : 1),
                        this.tint(broken ? look.dry.crack : look.lump.color, fade),
                    );
                    if (!broken && BlightLook.chance(col, row, 3) < look.glint.chance)
                        disc(
                            (col +
                                0.5 +
                                (BlightLook.chance(col, row, 4) - 0.5) * look.glint.spread) *
                                size,
                            (row +
                                0.5 +
                                (BlightLook.chance(col, row, 5) - 0.5) * look.glint.spread) *
                                size,
                            size * look.glint.radius,
                            look.glint.color,
                        );
                }
        }
    }
}

export { BLIGHT_LOOK, BlightFieldLook, BlightLook };
