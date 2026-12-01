// Bowling balls on screen (sim/capabilities/bowling-ball.js, the snapshot's `bowling`). The ball is three quads of one
// image (assets/sprites/melon-ball/ball.svg: base, stripes that turn with the spin, a still shine) rasterized at boot
// (bowling-ball-image.js) into the shared sprite atlas; its marks on the ground and its sparks are vertex-coloured triangles of the streams
// already used for ground marks and effects. Nothing is compiled or uploaded during a match.
// Presentation only: the curve is drawn from each tick's `path` samples at the display clock, so the ball bends and
// bounces between ticks as it did in the simulation; a hit or bounce shows at the moment inside its tick (`at`).
import { BOWLING_BALLS } from '../definitions/bowling-balls.js';
import { PATH_STRIDE } from '../sim/capabilities/bowling-ball.js';
import { BALL_PICTURE_SLOT as SLOT } from './bowling-ball-image.js';

// The ball's radius in the picture, its outline included.
const ART_RADIUS = 113.5;
// Ticks of path kept per ball: the longest trail at the fastest tick rate in use.
const HISTORY_TICKS = 40;
const EFFECT_MS = Object.freeze({
    bowlingThrow: 280,
    bowlingHit: 260,
    bowlingChain: 220,
    bowlingBounce: 360,
});
const LIFT = 0.85;
const BOTH_EDGES = Object.freeze([-1, 1]);
// A stopped ball fades out over this long before it goes.
const FADE_MS = 900;

const TRAIL = [0.96, 1, 0.78];
const SCRATCH = [0.34, 0.47, 0.17];
const SHADOW = [0.12, 0.16, 0.06, 0.26];
const SPIN = [0.9, 1, 0.55];
const HIT = [1, 0.98, 0.82];
const BOUNCE = [0.86, 1, 0.5];
const DUST = [0.74, 0.66, 0.44];

export class BowlingLook {
    #tracks = new Map();
    #effects = [];
    #eventTick = -1;
    #shown = [];
    #pool = [];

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
        this.quads = [0, 1, 2].map((slot) => ({
            layer: region.layer,
            filter: region.filter,
            uvRects: Float32Array.of(
                (region.x + slot * SLOT) / width,
                region.y / height,
                SLOT / width,
                SLOT / height,
            ),
            localRects: Float32Array.of(-SLOT / 2, -SLOT / 2, SLOT, SLOT),
            matrix: new Float32Array([1, 0, 0, 1, 0, 0]),
        }));
        context.onDispose(() => this.dispose());
    }

    reset() {
        this.#tracks.clear();
        this.#effects.length = 0;
        this.#shown.length = 0;
        this.#eventTick = -1;
    }

    // The balls and events of the tick `tick`; a tick already seen is ignored. Events are taken here, ahead of the
    // delayed display clock, so each shows when the drawn ball gets there.
    observe(balls, events, tick) {
        if (tick > this.#eventTick) {
            this.#eventTick = tick;
            for (const event of events || []) {
                const life = EFFECT_MS[event.type];
                if (life) this.#effects.push({ ...event, tick, life });
            }
        }
        for (const ball of balls || []) {
            let track = this.#tracks.get(ball.id);
            if (!track) {
                const spec = BOWLING_BALLS[ball.kind];
                this.#tracks.set(
                    ball.id,
                    (track = {
                        id: ball.id,
                        radius: spec.radius,
                        trailMs: spec.trailMs,
                        giant: spec.radius > BOWLING_BALLS.melon.radius,
                        spin: Math.sign(ball.spin),
                        ticks: [],
                        end: tick,
                    }),
                );
            }
            // A stopped ball goes at `endTick`; the last tick it is published is the one before.
            track.goneTick = ball.mode === 'rest' ? ball.endTick - 0.5 : null;
            const last = track.ticks.at(-1);
            if (last && last.tick >= tick) continue;
            track.ticks.push({ tick, path: Array.from(ball.path) });
            if (track.ticks.length > HISTORY_TICKS) track.ticks.shift();
            track.end = tick;
        }
    }

    // Where each ball is at the display time, into #shown. Returns them.
    sample(timeMs, stepMs) {
        const shown = this.#shown;
        shown.length = 0;
        if (!Number.isFinite(timeMs)) return shown;
        const at = timeMs / stepMs;
        for (const [id, track] of this.#tracks) {
            // The ball is gone once the display passed its last tick, its trail once that faded.
            if (at > track.end + 1 + track.trailMs / stepMs) {
                this.#tracks.delete(id);
                continue;
            }
            if (at > track.end + 0.5) continue;
            let entry = null;
            for (const record of track.ticks)
                if (record.tick >= at) {
                    entry = record;
                    break;
                }
            entry ??= track.ticks.at(-1);
            if (!entry || at < track.ticks[0].tick - 1) continue;
            const path = entry.path,
                count = path.length / PATH_STRIDE - 1,
                along = Math.max(0, Math.min(1, at - (entry.tick - 1))) * count,
                k = Math.min(Math.max(0, count - 1), Math.floor(along)),
                f = count ? along - k : 0,
                a = k * PATH_STRIDE,
                b = count ? a + PATH_STRIDE : a,
                out = (this.#pool[shown.length] ??= {});
            out.id = id;
            out.track = track;
            out.radius = track.radius;
            out.x = path[a] + (path[b] - path[a]) * f;
            out.y = path[a + 1] + (path[b + 1] - path[a + 1]) * f;
            out.phase = path[a + 2] + (path[b + 2] - path[a + 2]) * f;
            out.level = path[a + 3] + (path[b + 3] - path[a + 3]) * f;
            out.alpha =
                track.goneTick === null
                    ? 1
                    : Math.max(0, Math.min(1, ((track.goneTick - at) * stepMs) / FADE_MS));
            shown.push(out);
        }
        return shown;
    }

    // A point on the ground (or `lift` above it) on screen, with its row's depth set on the renderer.
    #place(renderer, x, y, lift, out) {
        const world = (this._world ??= { x: 0, y: 0, z: 0, groundY: 0 }),
            ground = renderer.world.terrain.surfaces.heightAt(x, y);
        world.x = x;
        world.z = y;
        world.y = ground + lift;
        renderer.projectRenderWorldPosition(world, out);
        out.depth = renderer.spriteDepthForWorld(world, 0.0009);
        return out;
    }

    #segment(renderer, ax, ay, bx, by, lift, width, color) {
        const a = this.#place(renderer, ax, ay, lift, (this._a ??= {})),
            fromX = a.x,
            fromY = a.y,
            depth = a.depth,
            b = this.#place(renderer, bx, by, lift, (this._b ??= {}));
        renderer.setRenderDepth(Math.min(depth, b.depth));
        renderer.line(fromX, fromY, b.x, b.y, width, color);
    }

    #arc(renderer, x, y, radius, from, sweep, steps, width, color, lift = 0) {
        let px = x + Math.cos(from) * radius,
            py = y + Math.sin(from) * radius;
        for (let i = 1; i <= steps; i++) {
            const angle = from + (sweep * i) / steps,
                nx = x + Math.cos(angle) * radius,
                ny = y + Math.sin(angle) * radius;
            this.#segment(renderer, px, py, nx, ny, lift, width, color);
            px = nx;
            py = ny;
        }
    }

    // Under every unit: the curved mark each ball leaves, its shadow and the arcs that show the spin left.
    drawGround(renderer, timeMs, stepMs) {
        if (!this.#tracks.size) return;
        const depth = renderer._renderDepth,
            shown = this.sample(timeMs, stepMs);
        for (const track of this.#tracks.values()) this.#drawTrail(renderer, track, timeMs, stepMs);
        const scale = renderer.sc();
        for (const ball of shown) {
            if (!renderer.onScreenAuth(ball.x, ball.y, ball.radius * 3)) continue;
            const centre = this.#place(renderer, ball.x, ball.y, 0, (this._c ??= {}));
            renderer.setRenderDepth(centre.depth);
            const shadow = (this._shadowColor ??= [...SHADOW]);
            shadow[3] = SHADOW[3] * ball.alpha;
            renderer.drawGroundCircle(ball.x, ball.y, ball.radius * 0.98, {
                fill: shadow,
                segments: 18,
            });
            if (ball.level <= 0.04 || !ball.track.spin) continue;
            // Three arcs turning with the stripes: their length is the spin left.
            const sweep = ball.track.spin * (0.25 + 1.45 * ball.level),
                color = (this._spinColor ??= [...SPIN, 1]);
            color[3] = 0.35 + 0.6 * ball.level;
            for (let i = 0; i < 3; i++)
                this.#arc(
                    renderer,
                    ball.x,
                    ball.y,
                    ball.radius * 1.34,
                    ball.phase + (i * Math.PI * 2) / 3,
                    sweep,
                    6,
                    Math.max(1.5, ball.radius * 0.14 * scale),
                    color,
                );
        }
        renderer.setRenderDepth(depth);
    }

    // The mark as one ribbon: neighbouring pieces share their edge, so the translucent fill does not double up.
    #drawTrail(renderer, track, timeMs, stepMs) {
        const color = (this._trailColor ??= [...TRAIL, 0]),
            scratch = (this._scratchColor ??= [...SCRATCH, 0]),
            width = Math.max(1.5, (track.giant ? 6 : 3.5) * renderer.sc()),
            edges = track.giant ? BOTH_EDGES : [track.spin || 1],
            left = (this._left ??= {}),
            right = (this._right ??= {});
        let started = false,
            lx = 0,
            ly = 0,
            rx = 0,
            ry = 0;
        for (const { tick, path } of track.ticks) {
            const count = path.length / PATH_STRIDE - 1;
            for (let k = 0; k < count; k++) {
                const age = timeMs - (tick - 1 + (k + 1) / count) * stepMs;
                if (age < 0 || age >= track.trailMs) {
                    started = false;
                    continue;
                }
                const a = k * PATH_STRIDE,
                    b = a + PATH_STRIDE,
                    x0 = path[a],
                    y0 = path[a + 1],
                    x1 = path[b],
                    y1 = path[b + 1],
                    dx = x1 - x0,
                    dy = y1 - y0,
                    length = Math.hypot(dx, dy);
                if (length < 0.5 || !renderer.onScreenAuth(x1, y1, track.radius * 2)) {
                    started = false;
                    continue;
                }
                const fade = 1 - age / track.trailMs,
                    half = track.radius * 0.6 * (0.35 + 0.65 * fade),
                    nx = (-dy / length) * half,
                    ny = (dx / length) * half;
                if (!started) {
                    started = true;
                    lx = x0 + nx;
                    ly = y0 + ny;
                    rx = x0 - nx;
                    ry = y0 - ny;
                }
                const toLx = x1 + nx,
                    toLy = y1 + ny,
                    toRx = x1 - nx,
                    toRy = y1 - ny;
                color[3] = 0.42 * fade;
                this.#place(renderer, lx, ly, 0, left);
                this.#place(renderer, rx, ry, 0, right);
                const farLeft = this.#place(renderer, toLx, toLy, 0, (this._farLeft ??= {})),
                    farRight = this.#place(renderer, toRx, toRy, 0, (this._farRight ??= {}));
                renderer.setRenderDepth(Math.min(left.depth, farLeft.depth));
                renderer.tri(left.x, left.y, right.x, right.y, farRight.x, farRight.y, color);
                renderer.tri(left.x, left.y, farRight.x, farRight.y, farLeft.x, farLeft.y, color);
                // Scratches along the edges (the spinning side only, both for the giant), darker with more spin.
                scratch[3] = (0.35 + 0.5 * path[b + 3]) * fade;
                for (const side of edges)
                    if (side > 0) this.#segment(renderer, lx, ly, toLx, toLy, 0, width, scratch);
                    else this.#segment(renderer, rx, ry, toRx, toRy, 0, width, scratch);
                lx = toLx;
                ly = toLy;
                rx = toRx;
                ry = toRy;
            }
        }
    }

    // The world sprite pass's ball: base, turning stripes, still shine.
    drawBall(renderer, ball) {
        const lift = ball.radius * LIFT,
            at = this.#place(renderer, ball.x, ball.y, lift, (this._body ??= {})),
            size = (ball.radius * renderer.sc()) / ART_RADIUS,
            cos = Math.cos(ball.phase) * size,
            sin = Math.sin(ball.phase) * size;
        // Tested and written in depth as a soldier's body is: bodies behind it stay behind, those in front cover it,
        // whichever batch is submitted first.
        const context = this.context,
            test = context.depthTest,
            write = context.depthWrite;
        context.depthTest = !!renderer.passState.depthEnabled;
        context.depthWrite = context.depthTest;
        context.depth = renderer._renderDepth ?? 0;
        for (let slot = 0; slot < 3; slot++) {
            const quad = this.quads[slot],
                m = quad.matrix,
                turns = slot === 1;
            m[0] = turns ? cos : size;
            m[1] = turns ? sin : 0;
            m[2] = turns ? -sin : 0;
            m[3] = turns ? cos : size;
            m[4] = at.x;
            m[5] = at.y;
            quad.alpha = ball.alpha;
            quad.depthWriteAlphaThreshold = 0.05;
            this.context.drawQuads(quad);
        }
        context.depthTest = test;
        context.depthWrite = write;
    }

    // Over the units, at the display time `timeMs`: the burst of a hit, the ring and sparks of a bounce, the puff of a
    // throw. Returns whether anything may draw.
    hasEffects(timeMs, stepMs) {
        if (!this.#effects.length || !Number.isFinite(timeMs)) return false;
        let write = 0;
        for (const effect of this.#effects)
            if (timeMs < (effect.tick - 1 + effect.at) * stepMs + effect.life)
                this.#effects[write++] = effect;
        this.#effects.length = write;
        return write > 0;
    }

    drawEffects(renderer, timeMs, stepMs) {
        const depth = renderer._renderDepth,
            scale = renderer.sc();
        for (const effect of this.#effects) {
            const age = timeMs - (effect.tick - 1 + effect.at) * stepMs;
            if (
                age < 0 ||
                !renderer.onScreenAuth(effect.x, effect.y, 160) ||
                !renderer.visibleRaw(effect.x, effect.y)
            )
                continue;
            const t = age / effect.life,
                fade = 1 - t * t,
                out = Math.sqrt(t),
                big = effect.kind === 'melonGiant' ? 1.7 : 1;
            if (effect.type === 'bowlingBounce') {
                const power = Math.min(1, effect.speed / 700),
                    reach = (30 + 55 * power) * big,
                    normal = Math.atan2(effect.ny, effect.nx),
                    color = [...BOUNCE, 0.95 * fade];
                // A half ring opening from the wall, and sparks thrown the way the spin gripped.
                this.#arc(
                    renderer,
                    effect.x,
                    effect.y,
                    reach * (0.35 + 0.65 * out),
                    normal - Math.PI / 2,
                    Math.PI,
                    10,
                    Math.max(2, 7 * fade * scale),
                    color,
                    8,
                );
                const lean = effect.spin * 0.9;
                for (let i = -3; i <= 3; i++) {
                    const angle = normal + i * 0.34 + lean,
                        from = reach * (0.25 + 0.9 * out),
                        to = from + reach * 0.45 * fade;
                    this.#segment(
                        renderer,
                        effect.x + Math.cos(angle) * from,
                        effect.y + Math.sin(angle) * from,
                        effect.x + Math.cos(angle) * to,
                        effect.y + Math.sin(angle) * to,
                        12,
                        Math.max(1.5, 4 * fade * scale),
                        i % 2 ? [...DUST, fade] : color,
                    );
                }
                continue;
            }
            if (effect.type === 'bowlingThrow') {
                this.#arc(
                    renderer,
                    effect.x,
                    effect.y,
                    (20 + 50 * out) * big,
                    0,
                    Math.PI * 2,
                    18,
                    Math.max(1.5, 5 * fade * scale),
                    [...HIT, 0.8 * fade],
                );
                continue;
            }
            const chain = effect.type === 'bowlingChain',
                power = chain ? 0.55 : Math.min(1, effect.speed / 800),
                reach = (16 + 30 * power) * (chain ? 1 : big),
                base = Math.atan2(effect.ny, effect.nx),
                color = [...HIT, fade],
                lift = 18;
            // Spokes bursting forward from the contact; a body that dug in also rings.
            for (let i = 0; i < 6; i++) {
                const angle = base + (i - 2.5) * 0.52,
                    from = reach * (0.2 + 0.8 * out),
                    to = from + reach * 0.75 * fade;
                this.#segment(
                    renderer,
                    effect.x + Math.cos(angle) * from,
                    effect.y + Math.sin(angle) * from,
                    effect.x + Math.cos(angle) * to,
                    effect.y + Math.sin(angle) * to,
                    lift,
                    Math.max(1.5, (chain ? 3 : 5) * fade * scale),
                    color,
                );
            }
            if (effect.braced)
                this.#arc(
                    renderer,
                    effect.x,
                    effect.y,
                    reach * (0.5 + out),
                    0,
                    Math.PI * 2,
                    16,
                    Math.max(2, 6 * fade * scale),
                    [...DUST, 0.9 * fade],
                    lift,
                );
        }
        renderer.setRenderDepth(depth);
    }

    // Every picture once, for the boot's resource preparation.
    prepare() {
        for (const quad of this.quads) {
            quad.matrix.set([0.2, 0, 0, 0.2, 0, 0]);
            this.context.drawQuads(quad);
        }
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        this.context.device.textureAtlas.release(this.region);
        return true;
    }
}
