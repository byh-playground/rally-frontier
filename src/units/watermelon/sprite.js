import { HeroBasicMotion } from '../../render/hero-basic-motion.js';
import { HeroDashMotion } from '../../render/hero-dash-look.js';

import { WATERMELON_RIND_RADIUS_X } from './index.js';
import { DeadUnitLook } from '../../render/dead-unit-look.js';

class WatermelonPose {
    static key(timeMs, parts = {}) {
        return { timeMs, parts, easing: 'inOutSine' };
    }

    static clip(durationMs, loop, keyframes) {
        return { durationMs, loop, keyframes };
    }

    static walkPose(swing) {
        const body = { x: swing * 12, y: swing ? -14 : 5, rotation: swing * 0.12 };
        const sin = Math.sin(body.rotation),
            cos = Math.cos(body.rotation);
        const foot = (side, [px, py]) => {
            const lifted = side === swing;
            const x = px - body.x + (lifted ? side * 8 : 0),
                y = py - body.y - (lifted ? 23 : 0);
            // Feet are children of the body. Keep the planted foot at ground height while the rind rocks.
            return {
                x: x * cos + y * sin - px,
                y: y * cos - x * sin - py,
                rotation: (lifted ? side * 0.28 : 0) - body.rotation,
            };
        };
        return {
            body,
            leftFoot: foot(-1, PARTS[1].pivot),
            rightFoot: foot(1, PARTS[2].pivot),
            leftHand: { y: -swing * 8 },
            rightHand: { y: swing * 8 },
        };
    }

    // Watermelon's limbs are children of the rind. Map the shared dash pose back
    // into its local body space so the ground line and hand attachments stay intact.
    static dashPose(profile) {
        const body = HeroDashMotion.heroDashPartPose(profile, [0, -STANDING_GROUND_Y]),
            cos = Math.cos(body.rotation),
            sin = Math.sin(body.rotation),
            result = { body };
        for (const [id, x, y, limb] of [
            ['leftFoot', -46, 93, 'footL'],
            ['rightFoot', 46, 93, 'footR'],
            ['leftHand', -HAND_REST_X, HAND_REST_Y, 'handL'],
            ['rightHand', HAND_REST_X, HAND_REST_Y, 'handR'],
        ]) {
            const p = HeroDashMotion.heroDashPartPose(profile, [x, y - STANDING_GROUND_Y], limb),
                dx = x + p.x - body.x,
                dy = y + p.y - body.y;
            result[id] = {
                x: (dx * cos + dy * sin) / body.scaleX - x,
                y: (-dx * sin + dy * cos) / body.scaleY - y,
                rotation: p.rotation - body.rotation,
                scaleX: p.scaleX / body.scaleX,
                scaleY: p.scaleY / body.scaleY,
            };
        }
        return result;
    }

    static rollProgress(roll, renderTick) {
        if (roll.phase === 'roll') return 0;
        const duration = Math.max(1, roll.phaseEndTick - roll.phaseStartTick);
        return Math.min(1, Math.max(0, (renderTick - roll.phaseStartTick) / duration));
    }

    static rollTuck(phase, progress) {
        if (phase === 'roll') return 1;
        const p =
            phase === 'hop' ? Math.min(1, Math.max(0, (progress - 0.18) / 0.5)) : 1 - progress;
        return p * p * (3 - 2 * p);
    }

    static setRollMatrix(matrix, x, groundY, scale, heading, turns, tuck = 1, unfoldProgress = 0) {
        let angle = heading * turns * 2 * Math.PI;
        if (unfoldProgress > 0) {
            // Resolve the nearest upright angle so the body does not unwind through past turns.
            angle = Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - unfoldProgress);
        }
        const cos = Math.cos(angle),
            sin = Math.sin(angle);
        matrix[0] = cos * scale;
        matrix[1] = sin * scale;
        matrix[2] = -sin * scale;
        matrix[3] = cos * scale;
        matrix[4] = x - matrix[2] * ROLL_CENTER_Y;
        // The short side and long side of the rind both rest on the same ground line.
        const rind = Math.hypot(WATERMELON_RIND_RADIUS_X * sin, ROLL_RADIUS_Y * cos);
        const standing = STANDING_GROUND_Y - ROLL_CENTER_Y;
        const support = (standing + (rind - standing) * tuck) * scale;
        matrix[5] = groundY - support - matrix[3] * ROLL_CENTER_Y;
    }
}

class WatermelonSpriteAssets {
    static async load() {
        const image = new Image();
        image.src = new URL('../../../assets/sprites/watermelon/parts.svg', import.meta.url).href;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image, 0, 0);
        return canvas;
    }

    static portrait(source, width) {
        const canvas = document.createElement('canvas'),
            scale = width / 320;
        canvas.width = width;
        canvas.height = Math.round(265 * scale);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(scale, 0, 0, scale, width / 2, 130 * scale);
        for (const foot of FEET) ctx.drawImage(source, ...foot.slot, ...foot.rect);
        const [handX, handY, handWidth, handHeight] = HAND.rect;
        for (const x of [-HAND_REST_X, HAND_REST_X])
            ctx.drawImage(
                source,
                ...HAND.slot,
                x + handX,
                HAND_REST_Y + handY,
                handWidth,
                handHeight,
            );
        ctx.drawImage(source, ...BODY.slot, ...BODY.rect);
        ctx.drawImage(source, ...FACES.neutral.slot, ...FACES.neutral.rect);
        return canvas.toDataURL('image/png');
    }
}

const PARTS = [
    { id: 'body', parent: null, pivot: [0, 0] },
    { id: 'leftFoot', parent: 'body', pivot: [-46, 93] },
    { id: 'rightFoot', parent: 'body', pivot: [46, 93] },
    { id: 'leftHand', parent: 'body', pivot: [0, 0] },
    { id: 'rightHand', parent: 'body', pivot: [0, 0] },
];

const BODY = { slot: [2, 2, 240, 214], rect: [-120, -116, 240, 214], part: 0 };
// Rind bounds around the roll pivot in source pixels.
const ROLL_CENTER_Y = -9;
const ROLL_RADIUS_Y = 108;
const STANDING_GROUND_Y = 121;
const FOOT = { slot: [320, 2, 46, 58], rect: [-23, -29, 46, 58] };
const HAND = { slot: [246, 2, 70, 70], rect: [-35, -35, 70, 70] };
const HAND_REST_X = 110;
const HAND_REST_Y = 48;
const FEET = [
    { ...FOOT, rect: [-69, 64, 46, 58], part: 1 },
    { ...FOOT, rect: [23, 64, 46, 58], part: 2 },
];
const LEFT = { ...HAND, part: 3 };
const RIGHT = { ...HAND, part: 4 };
const FACES = Object.fromEntries(
    ['neutral', 'attack', 'hurt'].map((name, index) => [
        name,
        { slot: [244, 75 + index * 47, 112, 45], rect: [-56, -39, 112, 45], part: 0 },
    ]),
);

const PLANTED_WALK_POSE = WatermelonPose.walkPose(0);

const RIG = {
    parts: PARTS,
    clips: {
        idle: WatermelonPose.clip(1200, 'repeat', [
            WatermelonPose.key(0),
            WatermelonPose.key(600, { body: { y: -3, scaleX: 0.99, scaleY: 1.025 } }),
            WatermelonPose.key(1200),
        ]),
        walk: WatermelonPose.clip(680, 'repeat', [
            WatermelonPose.key(0, PLANTED_WALK_POSE),
            WatermelonPose.key(170, WatermelonPose.walkPose(-1)),
            WatermelonPose.key(340, PLANTED_WALK_POSE),
            WatermelonPose.key(510, WatermelonPose.walkPose(1)),
            WatermelonPose.key(680, PLANTED_WALK_POSE),
        ]),
        fire: HeroBasicMotion.createHeroBasicAttackClip({
            windup: {
                body: { x: -8, y: -3, rotation: -0.07, scaleX: 0.96, scaleY: 1.05 },
                leftHand: { x: 8, y: 6 },
                rightHand: { x: -24, y: -27, rotation: -0.48 },
            },
            strike: {
                body: { x: 12, y: 6, rotation: 0.08, scaleX: 1.08, scaleY: 0.94 },
                leftHand: { x: 12, y: 9 },
                rightHand: { x: 37, y: -12, rotation: 0.32, scaleX: 1.12, scaleY: 1.12 },
            },
            followThrough: {
                body: { x: 6, y: 4, rotation: 0.035, scaleX: 1.03, scaleY: 0.97 },
                rightHand: { x: 16, y: 8, rotation: 0.18 },
            },
        }),
        hit: WatermelonPose.clip(260, 'once', [
            WatermelonPose.key(0, { body: { scaleX: 1.08, scaleY: 0.9, rotation: -0.09 } }),
            WatermelonPose.key(260),
        ]),
        ...HeroDashMotion.heroDashClips(WatermelonPose.dashPose),
        roll: WatermelonPose.clip(1, 'once', [WatermelonPose.key(0), WatermelonPose.key(1)]),
        spin: WatermelonPose.clip(4000, 'once', [
            WatermelonPose.key(0),
            WatermelonPose.key(850, { body: { y: 7, scaleX: 1.08, scaleY: 0.91 } }),
            WatermelonPose.key(1000),
            WatermelonPose.key(1850, { body: { y: -7, scaleX: 0.985, scaleY: 1.05 } }),
            WatermelonPose.key(3000, { body: { y: 4, scaleX: 1.06, scaleY: 0.95 } }),
            WatermelonPose.key(4000),
        ]),
    },
};

// The original SVG is sampled once into the shared sprite atlas. The same pieces
// serve the battlefield, card portrait and artillery shell.
class WatermelonSpriteActor {
    #owner;
    #instance;
    #basePoses;

    constructor(owner) {
        const instance = owner.mesh.createPoseInstance(owner.source);
        const basePoses = PARTS.map(() => ({
            x: 0,
            y: 0,
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
            opacity: 1,
        }));
        this.#owner = owner;
        this.#instance = instance;
        this.#basePoses = basePoses;
        this.currentClip = 'idle';
        this.startedAt = 0;
        this.elapsed = 0;
        this.pose = null;
        this.frontHand = false;
        this.rollTuck = 0;
        this.disposed = false;
    }

    clearGhost() {
        this.ghost = null;
    }

    setGhostOffset(x, y) {
        const step = (this.ghostStep ??= [0, 0]);
        step[0] = x;
        step[1] = y;
        this.ghost = step;
    }

    setRollTuck(value) {
        this.rollTuck = value;
    }

    play(name) {
        this.currentClip = name in RIG.clips ? name : 'idle';
        this.startedAt = name === 'idle' || name === 'walk' ? 0 : null;
        return this;
    }

    seekFrom(startedAt, time) {
        this.startedAt = startedAt;
        return this.seek(time);
    }

    seek(time) {
        if (this.startedAt === null) this.startedAt = time;
        return this.seekElapsed(time - this.startedAt);
    }

    seekElapsed(elapsed) {
        this.elapsed = Math.max(0, elapsed);
        return this;
    }

    preparePose() {
        const spin = this.currentClip === 'spin',
            tuck = this.currentClip === 'roll' ? this.rollTuck : 0,
            windup = spin ? Math.min(1, this.elapsed / 1000) : 0,
            recovery = spin ? Math.max(0, 1 - (this.elapsed - 3000) / 1000) : 0,
            reach = Math.min(windup, recovery),
            angle =
                spin && this.elapsed < 3000
                    ? Math.max(0, (this.elapsed - 1000) / 2000) * Math.PI
                    : 0;
        // The identical hands exchange sides at the end of the half-turn.
        // Recover from the nearest rest positions on the new sides.
        for (const index of [1, 2]) {
            const foot = this.#basePoses[index];
            foot.y = -45 * tuck;
            foot.scaleX = foot.scaleY = 1 - 0.45 * tuck;
        }
        for (const index of [3, 4]) {
            const pose = this.#basePoses[index],
                side = index === 3 ? -1 : 1;
            pose.x =
                side * ((HAND_REST_X - 51 * tuck) * (1 - reach) + 144 * Math.cos(angle) * reach);
            pose.y =
                (HAND_REST_Y - 24 * tuck) * (1 - reach) + (4 + side * 76 * Math.sin(angle)) * reach;
            pose.rotation = side * 0.19 * Math.cos(angle) + Math.sin(angle) * reach;
            pose.scaleX = 1 + 0.22 * reach - 0.45 * tuck;
            pose.scaleY = pose.scaleX;
        }
        this.frontHand =
            this.currentClip === 'fire' || (spin && this.elapsed > 1000 && this.elapsed < 3000);
        this.pose = this.#owner.mesh.preparePose(this.#instance, {
            clipName: this.currentClip,
            elapsedMs: this.elapsed,
            basePoses: this.#basePoses,
            visible: this.#owner.visible,
            morph: this.#owner.morph,
        });
        if (!this.pose) throw new Error('수박에 GPU 포즈를 사용할 수 없습니다.');
        return this.pose;
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        this.#owner.removeActor(this);
        return this.#owner.mesh.deletePoseInstance(this.#instance);
    }
}

export class WatermelonSpriteRenderer {
    constructor(context, canvas, gamekit) {
        this.context = context;
        this.mesh = context.acquireMeshRenderer();
        this.actors = new Set();
        this.disposed = false;
        const region = context.device.textureAtlas.allocate(canvas.width, canvas.height, {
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
        this.visible = PARTS.map(() => true);
        this.morph = [0, 0];
        const build = (pieces) => {
            const uv = [],
                local = [],
                parts = [];
            for (const { slot, rect, part } of pieces) {
                const [x, y, w, h] = slot;
                const atlas = region.atlas;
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
        this.body = [build([...FEET, LEFT, RIGHT, BODY]), build([...FEET, LEFT, BODY])];
        this.rollBody = build([BODY]);
        this.faces = Object.fromEntries(
            Object.entries(FACES).map(([name, part]) => [
                name,
                [build([part]), build([part, RIGHT])],
            ]),
        );
        context.onDispose(() => this.dispose());
    }

    createActor() {
        const actor = new WatermelonSpriteActor(this);
        this.actors.add(actor);
        return actor;
    }

    removeActor(actor) {
        this.actors.delete(actor);
    }

    draw(data, matrix, depth, actor = null, depthWriteAlphaThreshold = 0, alpha = 1) {
        this.context.depth = depth;
        DeadUnitLook.drawUnitQuads(this.context, this.paint, {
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
        const body =
            actor.currentClip === 'roll' && actor.rollTuck >= 1
                ? this.rollBody
                : this.body[Number(actor.frontHand)];
        HeroDashMotion.drawHeroDashGhosts(this, body, actor, matrix, depth);
        this.draw(body, matrix, depth, actor, 0.05);
    }

    drawFace(actor, matrix, depth, face) {
        const expression =
            face === 'neutral' && ['dash', 'dashRest'].includes(actor.currentClip)
                ? 'attack'
                : face;
        this.draw(
            (this.faces[expression] || this.faces.neutral)[Number(actor.frontHand)],
            matrix,
            depth,
            actor,
        );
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

// This unit's sprite contract (src/units/define-unit.js), loaded only by the page, never the Worker.
export const SPRITE = Object.freeze({
    load: WatermelonSpriteAssets.load,
    renderer: WatermelonSpriteRenderer,
    portrait: WatermelonSpriteAssets.portrait,
    heroBasic: true,
    groundY: 121,
    // The hero roll (HeroRollAttack): phase progress, body tuck and the rolling body matrix.
    roll: Object.freeze({
        progress: WatermelonPose.rollProgress,
        tuck: WatermelonPose.rollTuck,
        setMatrix: WatermelonPose.setRollMatrix,
    }),
    motion: Object.freeze({
        juice: [0.9, 0.28, 0.32],
        stain: [0.65, 0.12, 0.18],
        spark: [1, 0.24, 0.68],
        ownFacing: true,
        walkMs: 680,
        swing: 'smash',
    }),
});
