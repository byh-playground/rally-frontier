// The melon's art: its SVG parts (assets/sprites/melon, verified against the manifest) on a small rig with the held
// melon ball. Poses face +x; main.js mirrors the whole body toward the other side.
import { BOWLING_BALLS } from '../../definitions/bowling-balls.js';
import { msg, t } from '../../i18n/locale.js';
import { drawUnitQuads } from '../../render/dead-unit-look.js';
import { createHeroBasicAttackClip } from '../../render/hero-basic-motion.js';
import { GRAIN_SPRITE_BASE_SCALE, UNIT_RENDER_RADIUS_SCALE } from '../baseline.js';

const ROOT = new URL('../../../assets/sprites/melon/', import.meta.url);
const layouts = new WeakMap();
// Body centre to the ground, in sheet units.
const GROUND = 120;
const MELON_SIZE = 30;
// World units of one sheet unit at the melon's size.
const WORLD_PER_UNIT = MELON_SIZE * UNIT_RENDER_RADIUS_SCALE * GRAIN_SPRITE_BASE_SCALE;
// The ball picture's own diameter in its slot, outline included.
const BALL_ART_DIAMETER = 227;
// A held ball is as large as the one that will roll.
const heldDiameter = (kind) => (BOWLING_BALLS[kind].radius * 2) / WORLD_PER_UNIT;
const HELD = Object.freeze({ '': heldDiameter('melon'), Giant: heldDiameter('melonGiant') });

// Rest positions (sheet units around the body centre).
const REST = Object.freeze({
    body: { pivot: [0, 80], r: 0 },
    stem: { pivot: [2, -93], r: 0 },
    footL: { pivot: [-45, 90], r: 0 },
    footR: { pivot: [45, 90], r: 0 },
    handL: { pivot: [-108, 36], r: 0.2 },
    handR: { pivot: [108, 36], r: -0.2 },
    ball: { pivot: [0, 0], r: 0 },
    shine: { pivot: [0, 0], r: 0 },
});
const IDS = Object.keys(REST);
const PARTS = IDS.map((id) => ({
    id,
    parent: id === 'stem' ? 'body' : null,
    pivot: REST[id].pivot,
}));
const INDEX = Object.fromEntries(IDS.map((id, i) => [id, i]));

// A pose as channel offsets from rest. `body` { x, y, r, sx, sy }, `stem` angle, feet and hands { x, y, r, s } at
// their absolute places, `ball` { x, y, a }.
function pose({ body = {}, stem = 0, footL, footR, handL, handR, ball } = {}) {
    const out = {
        body: {
            x: body.x ?? 0,
            y: body.y ?? 0,
            rotation: body.r ?? 0,
            scaleX: body.sx ?? 1,
            scaleY: body.sy ?? 1,
        },
        stem: { x: 0, y: 0, rotation: stem * 0.6, scaleX: 1, scaleY: 1 },
    };
    for (const [id, at] of Object.entries({ footL, footR, handL, handR }))
        out[id] = {
            x: at ? at.x - REST[id].pivot[0] : 0,
            y: at ? at.y - REST[id].pivot[1] : 0,
            rotation: at ? at.r - REST[id].r : 0,
            scaleX: at?.s ?? 1,
            scaleY: at?.s ?? 1,
        };
    out.ball = {
        x: ball?.x ?? 0,
        y: ball?.y ?? 0,
        rotation: ball?.a ?? 0,
        scaleX: 1,
        scaleY: 1,
    };
    out.shine = { ...out.ball, rotation: 0 };
    return out;
}
const key = (timeMs, parts, easing = 'inOutSine') => ({ timeMs, parts, easing });
const clip = (durationMs, loop, keyframes) => ({ durationMs, loop, keyframes });

const IDLE = pose();
const walkPose = (swing) => {
    const lifted = (side, x) =>
        swing === side ? { x: x + side * 8, y: 66, r: side * 0.28 } : { x, y: 90, r: 0 };
    return pose({
        body: { x: swing * 10, y: swing ? -13 : 5, r: swing * 0.11 },
        stem: -swing * 0.2,
        footL: lifted(-1, -45),
        footR: lifted(1, 45),
        handL: { x: -108 + swing * 6, y: 36 - swing * 9, r: 0.2 },
        handR: { x: 108 + swing * 6, y: 36 + swing * 9, r: -0.2 },
    });
};

const SWING_BACK = {
    body: { x: -8, y: -3, r: -0.1, sx: 0.96, sy: 1.05 },
    stem: 0.12,
    handR: { x: 92, y: -58, r: -0.9, s: 1.08 },
    handL: { x: -104, y: 44, r: 0.4 },
};
const PUNCH = {
    body: { x: 16, y: 6, r: 0.13, sx: 1.08, sy: 0.93 },
    stem: -0.25,
    handR: { x: 150, y: 14, r: 0.35, s: 1.3 },
    handL: { x: -100, y: 20, r: -0.4 },
    footL: { x: -52, y: 88, r: -0.2 },
    footR: { x: 54, y: 91, r: 0 },
};
// The basic attack's channels as offsets (createHeroBasicAttackClip returns every named channel to rest).
const strikeParts = (spec) => {
    const full = pose(spec);
    return { body: full.body, stem: full.stem, handL: full.handL, handR: full.handR };
};

// The delivery poses with a ball `d` across.
function deliveryPoses(d) {
    const half = d / 2;
    const windup = pose({
        body: { x: -6, y: 4, r: -0.17, sx: 0.98, sy: 1.02 },
        stem: 0.2,
        handL: { x: -128, y: -36, r: 0.9, s: 1.05 },
        handR: { x: 108, y: 14, r: -0.7 },
        footL: { x: -58, y: 80, r: -0.35 },
        footR: { x: 56, y: 91, r: 0.05 },
        ball: { x: -(92 + half * 0.8), y: -(20 + half), a: -0.9 },
    });
    const low = pose({
        body: { x: 4, y: 20, r: 0.1, sx: 1.08, sy: 0.9 },
        stem: -0.1,
        handL: { x: -4, y: 92, r: -0.2, s: 1.1 },
        handR: { x: -112, y: 6, r: 0.5, s: 0.95 },
        footL: { x: -66, y: 72, r: -0.5 },
        footR: { x: 54, y: 91, r: 0 },
        ball: { x: -4, y: GROUND - half - 8, a: 1.2 },
    });
    const release = pose({
        body: { x: 18, y: 16, r: 0.25, sx: 1.05, sy: 0.94 },
        stem: -0.35,
        handL: { x: 118, y: 78, r: -0.9, s: 1.12 },
        handR: { x: -100, y: 0, r: 0.9, s: 0.95 },
        footL: { x: -72, y: 66, r: -0.7 },
        footR: { x: 52, y: 91, r: 0 },
        ball: { x: 80 + half, y: GROUND - half, a: 3 },
    });
    const pickup = pose({
        body: { x: 4, y: 24, r: 0.24, sx: 1.1, sy: 0.84 },
        stem: -0.2,
        handL: { x: 90, y: 90, r: -0.6, s: 1.05 },
        handR: { x: 164, y: 74, r: 0.5, s: 1.05 },
        footL: { x: -56, y: 92, r: -0.1 },
        footR: { x: 36, y: 93, r: 0.1 },
        ball: { x: 66 + half, y: GROUND - half, a: -0.35 },
    });
    return { windup, low, release, pickup };
}
const DASH = pose({
    body: { x: 14, y: 18, r: 0.36, sx: 1.12, sy: 0.88 },
    stem: -0.6,
    handL: { x: -110, y: 10, r: 1.3, s: 0.95 },
    handR: { x: -58, y: 62, r: 1.1 },
    footL: { x: -82, y: 64, r: -0.9 },
    footR: { x: 54, y: 90, r: 0.15 },
});
const DASH_REST = pose({
    body: { x: -4, y: 14, r: -0.06, sx: 1.1, sy: 0.9 },
    stem: 0.3,
    handL: { x: -112, y: 52, r: 0.2 },
    handR: { x: 104, y: 52, r: -0.2 },
    footL: { x: -62, y: 90, r: -0.1 },
    footR: { x: 56, y: 90, r: 0.1 },
});

// The action clips are 1000 ms long and driven by the share of their phase gone by.
function deliveryClips(suffix, d) {
    const p = deliveryPoses(d);
    return {
        ['windup' + suffix]: clip(1000, 'once', [
            key(0, IDLE),
            key(650, p.windup, 'outQuad'),
            key(1000, p.windup),
        ]),
        ['swing' + suffix]: clip(1000, 'once', [
            key(0, p.windup),
            key(560, p.low, 'linear'),
            key(1000, p.release, 'linear'),
        ]),
        ['follow' + suffix]: clip(1000, 'once', [
            key(0, p.release),
            key(420, p.release),
            key(1000, IDLE),
        ]),
        ['pickup' + suffix]: clip(1000, 'once', [
            key(0, p.pickup),
            key(450, p.pickup),
            key(1000, p.windup),
        ]),
    };
}

const RIG = {
    parts: PARTS,
    clips: {
        idle: clip(1200, 'repeat', [
            key(0, IDLE),
            key(600, pose({ body: { y: -3, sx: 0.99, sy: 1.025 }, stem: 0.08 })),
            key(1200, IDLE),
        ]),
        walk: clip(640, 'repeat', [
            key(0, walkPose(0)),
            key(160, walkPose(-1)),
            key(320, walkPose(0)),
            key(480, walkPose(1)),
            key(640, walkPose(0)),
        ]),
        fire: createHeroBasicAttackClip({
            windup: strikeParts(SWING_BACK),
            strike: strikeParts(PUNCH),
            followThrough: strikeParts({ body: { x: 7, y: 3, r: 0.05 } }),
        }),
        hit: clip(260, 'once', [
            key(0, pose({ body: { r: -0.1, sx: 1.08, sy: 0.9 }, stem: 0.35 })),
            key(260, IDLE),
        ]),
        dash: clip(1000, 'once', [key(0, DASH_REST), key(180, DASH, 'outQuad'), key(1000, DASH)]),
        dashRest: clip(1000, 'once', [key(0, DASH), key(1000, DASH_REST)]),
        ...deliveryClips('', HELD['']),
        ...deliveryClips('Giant', HELD.Giant),
    },
};

async function readAsset(name) {
    const response = await fetch(new URL(name, ROOT), { cache: 'no-cache' });
    if (!response.ok) throw new Error(msg('멜론 스프라이트를 불러오지 못했습니다: {0}', name));
    return response;
}

export async function loadMelonSpriteCanvas() {
    const [manifest, layout, bytes] = await Promise.all([
        readAsset('manifest.json').then((r) => r.json()),
        readAsset('layout.json').then((r) => r.json()),
        readAsset('parts.svg').then((r) => r.arrayBuffer()),
    ]);
    const spec = manifest?.assets?.['parts.svg'];
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (value) =>
        value.toString(16).padStart(2, '0'),
    ).join('');
    if (
        manifest?.schemaVersion !== 1 ||
        !spec ||
        spec.bytes !== bytes.byteLength ||
        spec.sha256 !== hash
    )
        throw new Error(t('멜론 SVG 무결성 오류'));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = layout.sheet[0];
        canvas.height = layout.sheet[1];
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        layouts.set(canvas, layout);
        return canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// A sheet part placed with its pivot at (x, y): its slot and its model rect.
function placed(layout, name, x, y, part) {
    const {
        slot,
        pivot: [px, py],
    } = layout.parts[name];
    return { slot, rect: [x - px, y - py, slot[2], slot[3]], part };
}

export function melonSpritePortrait(source, width) {
    const layout = layouts.get(source),
        canvas = document.createElement('canvas'),
        scale = width / 320;
    canvas.width = width;
    canvas.height = Math.round(285 * scale);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, width / 2, 157 * scale);
    const draw = (name, x, y, rotation = 0, mirror = false) => {
        const {
            slot,
            pivot: [px, py],
        } = layout.parts[name];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rotation);
        if (mirror) ctx.scale(-1, 1);
        ctx.drawImage(source, ...slot, -px, -py, slot[2], slot[3]);
        ctx.restore();
    };
    draw('foot', ...REST.footL.pivot, 0, true);
    draw('foot', ...REST.footR.pivot);
    draw('hand', ...REST.handL.pivot, REST.handL.r);
    draw('hand', ...REST.handR.pivot, REST.handR.r);
    draw('stem', ...REST.stem.pivot);
    draw('body', 0, 0);
    draw('neutral', 0, -7);
    return canvas.toDataURL('image/png');
}

// How far behind each dash ghost stands (world units) and how strong it is.
export const MELON_GHOSTS = Object.freeze({ count: 3, spacing: 34, alpha: 0.45 });

export class MelonSpriteRenderer {
    constructor(context, canvas, gamekit) {
        this.context = context;
        this.mesh = context.acquireMeshRenderer();
        this.actors = new Set();
        this.disposed = false;
        const layout = layouts.get(canvas),
            region = context.device.textureAtlas.allocate(canvas.width, canvas.height, {
                filter: 'linear',
            });
        try {
            context.device.textureAtlas.upload(region, canvas);
            this.source = this.mesh.createPoseSource(gamekit.compilePoseChannels(RIG));
        } catch (error) {
            context.device.textureAtlas.release(region);
            throw error;
        }
        this.region = region;
        this.layout = layout;
        this.morph = [0, 0];
        const build = (pieces) => {
            const uv = [],
                local = [],
                parts = [];
            for (const { slot, rect, part } of pieces) {
                const [x, y, w, h] = slot,
                    atlas = region.atlas;
                uv.push(
                    (region.x + x) / atlas.width,
                    (region.y + y) / atlas.height,
                    w / atlas.width,
                    h / atlas.height,
                );
                local.push(...rect);
                parts.push(part);
            }
            return {
                uvRects: Float32Array.from(uv),
                localRects: Float32Array.from(local),
                parts: Float32Array.from(parts),
            };
        };
        const at = (name, id) => placed(layout, name, ...REST[id].pivot, INDEX[id]);
        const body = placed(layout, 'body', 0, 0, INDEX.body),
            stem = at('stem', 'stem'),
            feet = [at('foot', 'footL'), at('foot', 'footR')],
            hands = [at('hand', 'handL'), at('hand', 'handR')];
        // The held ball: three quads of the ball art, `d` across.
        const ball = (d) =>
            ['ballGreen', 'spinGreen', 'shine'].map((name) => {
                const { slot } = layout.parts[name],
                    size = (slot[2] * d) / BALL_ART_DIAMETER;
                return {
                    slot,
                    rect: [-size / 2, -size / 2, size, size],
                    part: name === 'shine' ? INDEX.shine : INDEX.ball,
                };
            });
        // Variants: which hands are in front (bit 1 left, bit 2 right) and the held ball ('' none, size, in front).
        const balls = { '': ball(HELD['']), Giant: ball(HELD.Giant) };
        const held = (variant, front) =>
            variant.ball !== null && variant.ballFront === front ? balls[variant.ball] : [];
        this.variant = (bits, size, ballFront) => {
            const id = `${bits}|${size}|${ballFront ? 1 : 0}`;
            let entry = this.variants.get(id);
            if (!entry) {
                const variant = { ball: size, ballFront };
                const left = !!(bits & 1),
                    right = !!(bits & 2);
                const bodyMesh = build([
                    ...feet,
                    ...held(variant, false),
                    ...(left ? [] : [hands[0]]),
                    ...(right ? [] : [hands[1]]),
                    stem,
                    body,
                ]);
                const faces = Object.fromEntries(
                    ['neutral', 'aim', 'attack', 'hurt'].map((name) => [
                        name,
                        build([
                            placed(layout, name, 0, -7, INDEX.body),
                            ...held(variant, true),
                            ...(left ? [hands[0]] : []),
                            ...(right ? [hands[1]] : []),
                        ]),
                    ]),
                );
                entry = { body: bodyMesh, faces };
                this.variants.set(id, entry);
            }
            return entry;
        };
        this.variants = new Map();
        for (const bits of [0, 1, 2, 3])
            for (const size of [null, '', 'Giant'])
                for (const front of [false, true]) this.variant(bits, size, front);
        context.onDispose(() => this.dispose());
    }

    createActor() {
        const owner = this,
            instance = this.mesh.createPoseInstance(this.source),
            basePoses = IDS.map((id) => ({
                x: 0,
                y: 0,
                rotation: REST[id].r,
                scaleX: id === 'footL' ? -1 : 1,
                scaleY: 1,
                opacity: 1,
            })),
            visible = IDS.map(() => true);
        const actor = {
            currentClip: 'idle',
            startedAt: 0,
            elapsed: 0,
            pose: null,
            look: null,
            expression: null,
            // Screen offset (x, y) of one dash ghost step, or null.
            ghost: null,
            disposed: false,
            play(name) {
                this.currentClip = name in RIG.clips ? name : 'idle';
                this.startedAt = name === 'idle' || name === 'walk' ? 0 : null;
                return this;
            },
            seek(time) {
                if (this.startedAt === null) this.startedAt = time;
                return this.seekElapsed(time - this.startedAt);
            },
            seekElapsed(elapsed) {
                this.elapsed = Math.max(0, elapsed);
                return this;
            },
            preparePose() {
                const name = this.currentClip,
                    size = name.endsWith('Giant') ? 'Giant' : '',
                    phase = size ? name.slice(0, -5) : name,
                    share = Math.min(1, this.elapsed / 1000);
                let bits = 0,
                    ball = null,
                    front = false;
                if (phase === 'fire') bits = this.elapsed > 190 && this.elapsed < 400 ? 2 : 0;
                else if (phase === 'windup') ball = share > 0.15 ? size : null;
                else if (phase === 'swing') {
                    ball = size;
                    front = share > 0.35;
                    bits = front ? 1 : 0;
                } else if (phase === 'follow') bits = share < 0.7 ? 1 : 0;
                else if (phase === 'pickup') {
                    ball = size;
                    front = share < 0.75;
                    bits = front ? 3 : 0;
                } else if (phase === 'dash') bits = 2;
                this.look = owner.variant(bits, ball, front);
                this.expression =
                    phase === 'windup' || phase === 'dash' || phase === 'dashRest'
                        ? 'aim'
                        : phase === 'swing' || phase === 'follow'
                          ? 'attack'
                          : null;
                visible[INDEX.ball] = visible[INDEX.shine] = ball !== null;
                this.pose = owner.mesh.preparePose(instance, {
                    clipName: name,
                    elapsedMs: this.elapsed,
                    basePoses,
                    visible,
                    morph: owner.morph,
                });
                if (!this.pose) throw new Error(t('멜론에 GPU 포즈를 사용할 수 없습니다.'));
                return this.pose;
            },
            dispose() {
                if (this.disposed) return false;
                this.disposed = true;
                owner.actors.delete(this);
                return owner.mesh.deletePoseInstance(instance);
            },
        };
        this.actors.add(actor);
        return actor;
    }

    draw(data, matrix, depth, actor = null, depthWriteAlphaThreshold = 0, alpha = 1) {
        this.context.depth = depth;
        drawUnitQuads(this.context, this.paint, {
            layer: this.region.layer,
            filter: this.region.filter,
            ...data,
            ...(actor ? { pose: actor.pose } : {}),
            matrix,
            alpha,
            depthWriteAlphaThreshold,
        });
    }

    drawBody(actor, matrix, depth) {
        const look = actor.look ?? this.variant(0, null, false);
        if (actor.ghost && !this.paint) {
            // Faint copies where the dash just was, farthest first.
            // They write no depth, so the body is drawn over them.
            const copy = (this.ghostMatrix ??= new Float32Array(6)),
                write = this.context.depthWrite;
            this.context.depthWrite = false;
            for (let k = MELON_GHOSTS.count; k >= 1; k--) {
                copy.set(matrix);
                copy[4] += actor.ghost[0] * k;
                copy[5] += actor.ghost[1] * k;
                this.draw(
                    look.body,
                    copy,
                    depth,
                    actor,
                    0,
                    (MELON_GHOSTS.alpha * (MELON_GHOSTS.count + 1 - k)) / MELON_GHOSTS.count,
                );
            }
            this.context.depthWrite = write;
        }
        this.draw(look.body, matrix, depth, actor, 0.05);
    }

    // The cannon shell (sprite.shell): the melon itself, stem trailing. The matrix unit is the shell length.
    drawAmmo(matrix, depth) {
        if (!this.ammo) {
            const { width, height } = this.region.atlas,
                quad = (name, size) => {
                    const {
                        slot: [x, y, w, h],
                    } = this.layout.parts[name];
                    return {
                        uvRects: Float32Array.of(
                            (this.region.x + x) / width,
                            (this.region.y + y) / height,
                            w / width,
                            h / height,
                        ),
                        localRects: Float32Array.of(
                            -size / 2,
                            (-size * h) / w / 2,
                            size,
                            (size * h) / w,
                        ),
                    };
                };
            this.ammo = { body: quad('body', 1.15), stem: quad('stem', 0.55) };
            this.stemMatrix = new Float32Array(6);
        }
        // The stem stands off the back end, turned to point backwards.
        const m = this.stemMatrix,
            back = -0.62;
        m[0] = -matrix[2];
        m[1] = -matrix[3];
        m[2] = matrix[0];
        m[3] = matrix[1];
        m[4] = matrix[4] + matrix[0] * back;
        m[5] = matrix[5] + matrix[1] * back;
        this.draw({ ...this.ammo.stem }, m, depth);
        this.draw({ ...this.ammo.body }, matrix, depth);
    }

    drawFace(actor, matrix, depth, face) {
        const look = actor.look ?? this.variant(0, null, false),
            name = face === 'hurt' ? face : (actor.expression ?? face);
        this.draw(look.faces[name] || look.faces.neutral, matrix, depth, actor);
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        for (const actor of this.actors) actor.dispose();
        this.mesh.deletePoseSource(this.source);
        this.context.device.textureAtlas.release(this.region);
        return true;
    }
}

const GIANT_CLIPS = Object.freeze({
    windup: 'windupGiant',
    swing: 'swingGiant',
    follow: 'followGiant',
    pickup: 'pickupGiant',
});
// Reused by melonAction: read before the next call.
const ACTION = { clip: '', elapsed: 0, dx: 0, dy: 0, ghost: 0 };

// The pose of a delivery or dash (HeroBowling) at the display tick: the clip, how far into it (ms of its 1000), the
// direction it faces and the dash ghosts' strength (0..1). Null when the melon is doing neither.
export function melonAction(entity, renderTick) {
    const action = entity.heroBowl?.action;
    // A held delivery (knocked down) has no pose of its own.
    if (!action || action.phase === 'held') return null;
    const share = Math.min(
            1,
            Math.max(
                0,
                (renderTick - action.startTick) / Math.max(1, action.endTick - action.startTick),
            ),
        ),
        moving = action.phase === 'dash' || action.phase === 'dashRest',
        giant = !moving && BOWLING_BALLS[action.ball].radius > BOWLING_BALLS.melon.radius;
    ACTION.clip = giant ? GIANT_CLIPS[action.phase] : action.phase;
    ACTION.elapsed = share * 1000;
    ACTION.dx = action.dx;
    ACTION.dy = action.dy;
    ACTION.ghost = action.phase === 'dash' ? 1 : action.phase === 'dashRest' ? 1 - share : 0;
    return ACTION;
}

// This unit's sprite contract (src/units/define-unit.js), loaded only by the page, never the Worker.
export const SPRITE = Object.freeze({
    load: loadMelonSpriteCanvas,
    renderer: MelonSpriteRenderer,
    portrait: melonSpritePortrait,
    heroBasic: true,
    groundY: GROUND,
    shell: { draw: 'drawAmmo', depthTest: true },
    action: melonAction,
    ghostSpacing: MELON_GHOSTS.spacing,
    motion: Object.freeze({
        juice: [0.82, 0.93, 0.45],
        stain: [0.55, 0.68, 0.2],
        spark: [0.7, 1, 0.45],
        ownFacing: true,
        walkMs: 640,
        swing: 'smash',
    }),
});
