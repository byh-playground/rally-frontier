import { SpriteActor } from '../../render/sprite-actor.js';
import { RequiredAsset } from '../../core/required-asset.js';
import { DeadUnitLook } from '../../render/dead-unit-look.js';

class PeanutPose {
    static key(timeMs, parts = {}) {
        return { timeMs, parts, easing: 'inOutSine' };
    }

    static clip(durationMs, loop, keyframes) {
        return { durationMs, loop, keyframes };
    }
}

class PeanutSpriteAssets {
    static async readAsset(name) {
        const response = await RequiredAsset.fetchArt(new URL(name, ROOT), { cache: 'no-cache' });
        if (!response.ok) throw new Error('땅콩 스프라이트를 불러오지 못했습니다: ' + name);
        return response;
    }

    static async load() {
        const [manifest, bytes] = await Promise.all([
            PeanutSpriteAssets.readAsset('manifest.json').then((response) => response.json()),
            PeanutSpriteAssets.readAsset('parts.svg').then((response) => response.arrayBuffer()),
        ]);
        const spec = manifest?.assets?.['parts.svg'];
        const hash = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
            (value) => value.toString(16).padStart(2, '0'),
        ).join('');
        if (
            manifest?.schemaVersion !== 1 ||
            spec?.bytes !== bytes.byteLength ||
            spec.sha256 !== hash
        )
            throw new Error('땅콩 SVG 무결성 오류');
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const [width, height] = SHEET_SIZE;
            if (image.naturalWidth !== width || image.naturalHeight !== height)
                throw new Error('땅콩 스프라이트 시트 크기가 다릅니다.');
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d').drawImage(image, 0, 0);
            return canvas;
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    static portrait(source, width) {
        const canvas = document.createElement('canvas');
        const scale = width / 250;
        canvas.width = width;
        canvas.height = width;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(scale, 0, 0, scale, width / 2, width - 14 * scale);
        for (const { cell = 'neutral', position, mirror } of parts) {
            const {
                slot,
                pivot: [px, py],
            } = cells[cell];
            ctx.save();
            ctx.translate(...position);
            if (mirror) ctx.scale(-1, 1);
            ctx.drawImage(source, ...slot, -px, -py, slot[2], slot[3]);
            ctx.restore();
        }
        return canvas.toDataURL('image/png');
    }
}

const ROOT = new URL('../../../assets/sprites/peanut/', import.meta.url);
const SHEET_SIZE = [500, 248];
const STANDING_HEIGHT = 228;
export const PEANUT_ART_SCALE = 343.5 / STANDING_HEIGHT;

const cells = {
    body: { slot: [12, 8, 165, 228], pivot: [82, 222] },
    foot: { slot: [190, 16, 64, 46], pivot: [30, 16] },
    arm: { slot: [267, 12, 64, 66], pivot: [30, 14] },
    neutral: { slot: [189, 91, 98, 45], pivot: [48, 22] },
    attack: { slot: [292, 91, 98, 45], pivot: [48, 22] },
    hurt: { slot: [395, 91, 98, 45], pivot: [48, 22] },
};
const bodyParts = [
    { cell: 'foot', id: 'leftFoot', position: [-32, -16], mirror: true },
    { cell: 'foot', id: 'rightFoot', position: [32, -16] },
    { cell: 'body', id: 'body', position: [0, 0] },
];
const frontParts = [
    { id: 'face', position: [0, -166] },
    { cell: 'arm', id: 'leftArm', position: [-47, -106], mirror: true },
    { cell: 'arm', id: 'rightArm', position: [47, -106] },
];
const parts = [...bodyParts, ...frontParts];

const rig = {
    parts: parts.map(({ id, position }) => ({
        id,
        parent: id === 'body' ? null : 'body',
        pivot: position,
    })),
    clips: {
        idle: PeanutPose.clip(1200, 'repeat', [
            PeanutPose.key(0),
            PeanutPose.key(600, { body: { y: -2, scaleY: 1.02 } }),
            PeanutPose.key(1200),
        ]),
        walk: PeanutPose.clip(600, 'repeat', [
            PeanutPose.key(0, { body: { rotation: -0.045 }, leftFoot: { y: -11, rotation: 0.16 } }),
            PeanutPose.key(150, { body: { y: -5 } }),
            PeanutPose.key(300, {
                body: { rotation: 0.045 },
                rightFoot: { y: -11, rotation: -0.16 },
            }),
            PeanutPose.key(450, { body: { y: -5 } }),
            PeanutPose.key(600, {
                body: { rotation: -0.045 },
                leftFoot: { y: -11, rotation: 0.16 },
            }),
        ]),
        fire: PeanutPose.clip(280, 'once', [
            PeanutPose.key(0, { body: { y: 5, scaleX: 1.07, scaleY: 0.92 } }),
            PeanutPose.key(85, { body: { y: -13, scaleX: 0.96, scaleY: 1.1 } }),
            PeanutPose.key(180, { body: { y: 5, scaleX: 1.05, scaleY: 0.93 } }),
            PeanutPose.key(280),
        ]),
        hit: PeanutPose.clip(240, 'once', [
            PeanutPose.key(0, { body: { rotation: -0.12, y: 4, scaleX: 1.06, scaleY: 0.92 } }),
            PeanutPose.key(240),
        ]),
    },
};

class PeanutSpriteActor extends SpriteActor {
    #owner;
    #instance;
    #basePoses;
    #visible;

    constructor(owner) {
        super();
        const instance = owner.mesh.createPoseInstance(owner.source);
        const basePoses = parts.map(({ mirror }) => ({
            x: 0,
            y: 0,
            rotation: 0,
            scaleX: mirror ? -1 : 1,
            scaleY: 1,
            opacity: 1,
        }));
        const visible = parts.map(() => true);
        this.#owner = owner;
        this.#instance = instance;
        this.#basePoses = basePoses;
        this.#visible = visible;
        this.currentClip = 'idle';
        this.startedAt = 0;
        this.elapsed = 0;
        this.pose = null;
        this.disposed = false;
    }

    play(name) {
        this.currentClip = Object.hasOwn(rig.clips, name) ? name : 'idle';
        this.startedAt = name === 'idle' || name === 'walk' ? 0 : null;
        return this;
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
        this.pose = this.#owner.mesh.preparePose(this.#instance, {
            clipName: this.currentClip,
            elapsedMs: this.elapsed,
            basePoses: this.#basePoses,
            visible: this.#visible,
            morph: [0, 0],
        });
        if (!this.pose) throw new Error('땅콩 GPU 포즈를 준비하지 못했습니다.');
        return this.pose;
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        this.#owner.removeActor(this);
        return this.#owner.mesh.deletePoseInstance(this.#instance);
    }
}

export class PeanutSpriteRenderer {
    constructor(context, canvas, gamekit) {
        this.context = context;
        this.mesh = context.acquireMeshRenderer();
        this.actors = new Set();
        const region = context.device.textureAtlas.allocate(canvas.width, canvas.height, {
            filter: 'linear',
        });
        try {
            context.device.textureAtlas.upload(region, canvas);
            this.source = this.mesh.createPoseSource(gamekit.compilePoseChannels(rig));
        } catch (error) {
            context.device.textureAtlas.release(region);
            throw error;
        }
        this.region = region;

        const build = (pieces) => {
            const uvRects = [],
                localRects = [],
                channels = [];
            for (const {
                cell,
                id,
                position: [x, y],
            } of pieces) {
                const {
                    slot: [sx, sy, w, h],
                    pivot: [px, py],
                } = cells[cell];
                uvRects.push(
                    (region.x + sx) / region.atlas.width,
                    (region.y + sy) / region.atlas.height,
                    w / region.atlas.width,
                    h / region.atlas.height,
                );
                localRects.push(x - px, y - py, w, h);
                channels.push(parts.findIndex((part) => part.id === id));
            }
            return {
                uvRects: Float32Array.from(uvRects),
                localRects: Float32Array.from(localRects),
                parts: Float32Array.from(channels),
            };
        };
        this.body = build(bodyParts);
        this.front = Object.fromEntries(
            ['neutral', 'attack', 'hurt'].map((face) => [
                face,
                build(frontParts.map((part) => ({ ...part, cell: part.cell || face }))),
            ]),
        );
        context.onDispose(() => this.dispose());
    }

    createActor() {
        const actor = new PeanutSpriteActor(this);
        this.actors.add(actor);
        return actor;
    }

    removeActor(actor) {
        this.actors.delete(actor);
    }

    draw(data, matrix, depth, actor = null, depthWriteAlphaThreshold = 0) {
        this.context.depth = depth;
        DeadUnitLook.drawUnitQuads(this.context, this.paint, {
            layer: this.region.layer,
            filter: this.region.filter,
            ...data,
            ...(actor ? { pose: actor.pose } : {}),
            matrix,
            depthWriteAlphaThreshold,
        });
    }

    drawBody(actor, matrix, depth) {
        this.draw(this.body, matrix, depth, actor, 0.05);
    }

    drawFace(actor, matrix, depth, face) {
        this.draw(this.front[face] || this.front.neutral, matrix, depth, actor);
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        for (const actor of this.actors) actor.dispose();
        this.mesh.deletePoseSource(this.source);
        this.context.device.textureAtlas.release(this.region);
    }
}

// This unit's sprite contract (src/units/define-unit.js), loaded only by the page, never the Worker.
export const SPRITE = Object.freeze({
    load: PeanutSpriteAssets.load,
    renderer: PeanutSpriteRenderer,
    portrait: PeanutSpriteAssets.portrait,
    groundY: 0,
    artScale: PEANUT_ART_SCALE,
    motion: Object.freeze({
        juice: [0.86, 0.64, 0.36],
        stain: [0.62, 0.4, 0.18],
        spark: [1, 0.74, 0.5],
        walkMs: 600,
        lunge: 1.4,
        swing: 'smash',
        siege: true,
    }),
});
