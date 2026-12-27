import { SpriteActor } from '../../render/sprite-actor.js';
import { RequiredAsset } from '../../core/required-asset.js';
import { DeadUnitLook } from '../../render/dead-unit-look.js';
import { MuzzleEmission } from '../../render/muzzle-emission.js';

class PineNutPose {
    static key(timeMs, parts = {}) {
        return { timeMs, parts, easing: 'inOutSine' };
    }

    static clip(durationMs, loop, keyframes) {
        return { durationMs, loop, keyframes };
    }
}

class PineNutSpriteAssets {
    static async load() {
        const manifestUrl = new URL('manifest.json', ROOT);
        const entry = await RequiredAsset.requireAsset(manifestUrl, async () => {
            const response = await RequiredAsset.fetchAsset(manifestUrl, { cache: 'no-cache' });
            const manifest = await response.json();
            const asset = manifest?.assets?.['parts.svg'];
            if (
                manifest?.schemaVersion !== 1 ||
                !Number.isSafeInteger(asset?.bytes) ||
                !/^[a-f0-9]{64}$/.test(asset?.sha256 || '')
            )
                throw new Error('잣 스프라이트 목록이 올바르지 않습니다.');
            return asset;
        });
        const sheetUrl = new URL('parts.svg', ROOT);
        return RequiredAsset.requireAsset(sheetUrl, async () => {
            const response = await RequiredAsset.fetchAsset(sheetUrl, { cache: 'no-cache' });
            const bytes = await response.arrayBuffer();
            const hash = Array.from(
                new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
                (value) => value.toString(16).padStart(2, '0'),
            ).join('');
            if (entry.bytes !== bytes.byteLength || entry.sha256 !== hash)
                throw new Error('잣 스프라이트 무결성 오류');
            const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
            try {
                const image = new Image();
                image.src = url;
                await image.decode();
                const [width, height] = SHEET;
                if (image.naturalWidth !== width || image.naturalHeight !== height)
                    throw new Error('잣 스프라이트 시트 크기가 다릅니다.');
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(image, 0, 0);
                MuzzleEmission.resources.bakeMuzzleWeapon(
                    canvas,
                    cells.carbine.slot,
                    cells.carbineEmitting.slot,
                    [136.7, 37, 4.6, 8],
                );
                return canvas;
            } finally {
                URL.revokeObjectURL(url);
            }
        });
    }

    static portrait(source, width) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = width;
        const scale = width / 225;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(scale, 0, 0, scale, width / 2 - 27 * scale, width - 22 * scale);
        for (const { cell = 'neutral', point, scale: size = 1, rotation = 0, flip = false } of [
            ...bodyParts,
            ...frontParts,
        ]) {
            const {
                slot,
                pivot: [px, py],
            } = cells[cell];
            ctx.save();
            ctx.translate(...point);
            ctx.rotate(rotation);
            ctx.scale(flip ? -size : size, size);
            ctx.drawImage(source, ...slot, -px, -py, slot[2], slot[3]);
            ctx.restore();
        }
        return canvas.toDataURL('image/png');
    }
}

const ROOT = new URL('../../../assets/sprites/pine-nut/', import.meta.url);
const SHEET = [512, 272];
const FIRE_MS = 145;
const CARBINE = [43, -65];
const cells = {
    body: { slot: [8, 8, 147, 194], pivot: [70, 187] },
    foot: { slot: [174, 12, 52, 42], pivot: [25, 27] },
    hand: { slot: [239, 13, 51, 55], pivot: [26, 23] },
    carbine: { slot: [304, 11, 144, 90], pivot: [59, 44] },
    carbineEmitting: { slot: [300, 170, 144, 90], pivot: [59, 44] },
    neutral: { slot: [163, 107, 100, 44], pivot: [50, 22] },
    attack: { slot: [267, 107, 100, 44], pivot: [50, 22] },
    hurt: { slot: [371, 107, 100, 44], pivot: [50, 22] },
};

const bodyParts = [
    { id: 'leftFoot', cell: 'foot', point: [-24, -5], flip: true },
    { id: 'rightFoot', cell: 'foot', point: [24, -5] },
    { id: 'body', cell: 'body', point: [0, 0] },
];
const frontParts = [
    { id: 'face', point: [-8, -96], scale: 0.91 },
    { id: 'carbine', cell: 'carbine', point: CARBINE },
    {
        id: 'grip',
        cell: 'hand',
        point: [CARBINE[0] - 14, CARBINE[1] + 6],
        parent: 'carbine',
        rotation: -0.31,
        scale: 0.76,
    },
    {
        id: 'support',
        cell: 'hand',
        point: [CARBINE[0] + 43, CARBINE[1] + 6],
        parent: 'carbine',
        rotation: -0.6,
        scale: 0.58,
    },
];
const parts = [...bodyParts, ...frontParts];
const partIds = new Map(parts.map(({ id }, index) => [id, index]));

const rig = {
    parts: parts.map(({ id, parent, point }) => ({
        id,
        parent: id === 'body' ? null : (parent ?? 'body'),
        pivot: point,
    })),
    clips: {
        idle: PineNutPose.clip(1300, 'repeat', [
            PineNutPose.key(0),
            PineNutPose.key(650, { body: { y: -1.5, scaleY: 1.01 }, carbine: { rotation: 0.018 } }),
            PineNutPose.key(1300),
        ]),
        walk: PineNutPose.clip(680, 'repeat', [
            PineNutPose.key(0, {
                body: { rotation: -0.035 },
                leftFoot: { y: -10, rotation: 0.13 },
            }),
            PineNutPose.key(170, { body: { y: -3 }, carbine: { rotation: 0.055 } }),
            PineNutPose.key(340, {
                body: { rotation: 0.036 },
                rightFoot: { y: -10, rotation: -0.13 },
            }),
            PineNutPose.key(510, { body: { y: -3 }, carbine: { rotation: -0.046 } }),
            PineNutPose.key(680, {
                body: { rotation: -0.035 },
                leftFoot: { y: -10, rotation: 0.13 },
            }),
        ]),
        fire: PineNutPose.clip(FIRE_MS, 'once', [
            PineNutPose.key(0, {
                body: { x: -3, rotation: -0.026 },
                carbine: { x: -8, rotation: -0.035 },
            }),
            PineNutPose.key(38, {
                body: { x: -2, rotation: -0.02 },
                carbine: { x: -5, rotation: -0.015 },
            }),
            PineNutPose.key(FIRE_MS),
        ]),
        hit: PineNutPose.clip(240, 'once', [
            PineNutPose.key(0, { body: { y: 4, rotation: -0.12, scaleX: 1.06, scaleY: 0.91 } }),
            PineNutPose.key(240),
        ]),
    },
};

class PineNutSpriteActor extends SpriteActor {
    #owner;
    #instance;
    #basePoses;
    #visible;

    constructor(owner) {
        super();
        const instance = owner.mesh.createPoseInstance(owner.source);
        const basePoses = parts.map(({ rotation = 0, scale = 1, flip = false }) => ({
            x: 0,
            y: 0,
            rotation,
            scaleX: flip ? -scale : scale,
            scaleY: scale,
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
        if (!this.pose) throw new Error('잣 GPU 포즈를 준비하지 못했습니다.');
        return this.pose;
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        this.#owner.removeActor(this);
        return this.#owner.mesh.deletePoseInstance(this.#instance);
    }
}

class PineNutSpriteRenderer {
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
        const build = (pieces, sheetUnits = 1) => {
            const uvRects = [],
                localRects = [],
                channels = [];
            for (const {
                cell,
                id,
                point: [x, y],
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
                localRects.push(
                    (x - px) / sheetUnits,
                    (y - py) / sheetUnits,
                    w / sheetUnits,
                    h / sheetUnits,
                );
                if (id) channels.push(partIds.get(id));
            }
            return {
                uvRects: Float32Array.from(uvRects),
                localRects: Float32Array.from(localRects),
                ...(channels.length ? { parts: Float32Array.from(channels) } : {}),
            };
        };
        this.body = build(bodyParts);
        this.faces = Object.fromEntries(
            ['neutral', 'attack', 'hurt'].map((face) => [
                face,
                build(frontParts.map((part) => ({ ...part, cell: part.cell || face }))),
            ]),
        );
        this.emittingFront = Object.fromEntries(
            ['neutral', 'attack', 'hurt'].map((face) => [
                face,
                build(
                    frontParts.map((part) => ({
                        ...part,
                        cell: part.id === 'carbine' ? 'carbineEmitting' : part.cell || face,
                    })),
                ),
            ]),
        );
        context.onDispose(() => this.dispose());
    }

    createActor() {
        const actor = new PineNutSpriteActor(this);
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
        // The hitscan sprite's fire clip is driven by the actual shot age in prepareWorldSpriteFrame.
        const emitting =
            actor.currentClip === 'fire' && MuzzleEmission.muzzleEmissionAlpha(actor.elapsed) > 0;
        const front = emitting && !this.paint ? this.emittingFront : this.faces;
        this.draw(front[face] || front.neutral, matrix, depth, actor);
    }

    dispose() {
        if (this.disposed) return false;
        this.disposed = true;
        for (const actor of [...this.actors]) actor.dispose();
        this.mesh.deletePoseSource(this.source);
        this.context.device.textureAtlas.release(this.region);
        return true;
    }
}

export const SPRITE = Object.freeze({
    load: PineNutSpriteAssets.load,
    renderer: PineNutSpriteRenderer,
    portrait: PineNutSpriteAssets.portrait,
    muzzleEmissionMap: () => MuzzleEmission.resources.muzzleEmissionMap(),
    groundY: 0,
    // Drawn at 0.8 of the grain height: between a rice or pea soldier and a sunflower seed.
    artScale: (343.5 / 177) * 0.8,
    hitscanMuzzle: Object.freeze({ x: CARBINE[0] + 81, y: CARBINE[1] - 3 }),
    fireHoldMs: FIRE_MS,
    // The shot itself (lengths in world units): a dark-edged bright streak and a muzzle flash that read on grass.
    hitscanLook: Object.freeze({
        core: '#fff6d2',
        edge: '#6a3f1d',
        width: 1.9,
        length: 38,
        flash: 6.5,
    }),
    motion: Object.freeze({
        juice: [0.86, 0.69, 0.45],
        stain: [0.59, 0.44, 0.3],
        spark: [1, 0.88, 0.56],
        impact: 'pellet',
        walkMs: 680,
    }),
});
