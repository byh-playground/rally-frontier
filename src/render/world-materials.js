import { MAP_ATLAS_SIZE, MAP_TILE, SurfaceMaterial } from './map-material-atlas.js';
import { BLACK_FOG_SLOTS } from './black-fog-look.js';
import { SpriteMaterialMaps } from './sprite-material-planes.js';
import { WORLD_SUN } from './world-cel.js';

export const SPRITE_SUN = [
    {
        type: 'directional',
        direction: WORLD_SUN.direction,
        color: WORLD_SUN.color,
        intensity: 0.9,
    },
];
const MAX_UNIT_SHEET = 384;

export const BUILDING_MATERIALS = Object.freeze({
    base: [SurfaceMaterial.timber, SurfaceMaterial.metal],
    outpost: [SurfaceMaterial.timber, SurfaceMaterial.metal],
    'forward-cannon': [SurfaceMaterial.timber, SurfaceMaterial.metal],
    'black-cannon': [SurfaceMaterial.timber, SurfaceMaterial.metal],
    'spore-sac': [SurfaceMaterial.leaf],
    'blight-root': [],
});
const FOG_KEYS = ['root', 'normal', 'small'];

class BakedWorldMaps {
    #unitData = new WeakMap();
    #fogData = new WeakMap();
    fogMaterialPlanes(sheet, key) {
        let maps = this.#fogData.get(sheet);
        if (!maps) this.#fogData.set(sheet, (maps = new Map()));
        if (!maps.has(key)) {
            const [x, y, w, h] = BLACK_FOG_SLOTS[key];
            const source = document.createElement('canvas');
            source.width = w;
            source.height = h;
            source.getContext('2d').drawImage(sheet, x, y, w, h, 0, 0, w, h);
            maps.set(key, SpriteMaterialMaps.spriteMaterialPlanes(source, [[0, 0, w, h]]));
        }
        return maps.get(key);
    }
    collectUnitMaterial(type, sprite, sheet) {
        let byType = this.#unitData.get(sheet);
        if (!byType) this.#unitData.set(sheet, (byType = new Map()));
        if (byType.has(type)) return byType.get(type);
        const region = WorldMaterials.spriteRegion(sprite);
        if (!region) throw new Error('World material has no sprite region: ' + type);
        const context = sprite.context;
        const original = context.drawQuads;
        const frames = new Map();
        context.drawQuads = (options) => {
            if (options.layer !== region.layer) return;
            for (let i = 0; i < options.uvRects.length; i += 4) {
                const frame = WorldMaterials.frameOf(options.uvRects, i, region);
                frames.set(frame.join(','), frame);
            }
        };
        let actor;
        try {
            actor = sprite.createActor();
            actor.seek(0);
            actor.preparePose();
            sprite.drawBody(actor, [1, 0, 0, 1, 0, 0], 0);
            // Alternate body frames (e.g. watermelon rolling) use the same atlas.
            for (const data of [
                sprite.rollBody,
                sprite.body,
                ...(Array.isArray(sprite.body) ? sprite.body : []),
                ...Object.values(sprite.atlas?.back ?? {}),
                ...Object.values(sprite.stages ?? {}).map((stage) => stage.body),
                ...Array.from(sprite.variants?.values?.() ?? [], (look) => look.body),
            ]) {
                for (let i = 0; i < (data?.uvRects?.length ?? 0); i += 4) {
                    const frame = WorldMaterials.frameOf(data.uvRects, i, region);
                    frames.set(frame.join(','), frame);
                }
            }
        } finally {
            context.drawQuads = original;
            actor?.dispose();
        }
        if (!frames.size) throw new Error('World material has no drawable body: ' + type);
        const crops = [...frames]
            .map(([key, [x, y, w, h]]) => {
                const scale = Math.min(1, MAX_UNIT_SHEET / Math.max(w, h));
                return {
                    key,
                    x,
                    y,
                    w,
                    h,
                    width: Math.max(1, WorldMaterials.boundary(w, scale)),
                    height: Math.max(1, WorldMaterials.boundary(h, scale)),
                };
            })
            .sort((a, b) => b.height - a.height);
        let best = null;
        for (const shelfWidth of [128, 192, 256, 384, 512, 640, 768, 1020]) {
            if (crops.some((c) => c.width + 2 > shelfWidth)) continue;
            const placements = [];
            let x = 1,
                y = 1,
                row = 0,
                width = 0;
            for (const crop of crops) {
                if (x + crop.width + 1 > shelfWidth) {
                    x = 1;
                    y += row + 2;
                    row = 0;
                }
                placements.push([crop, [x, y, crop.width, crop.height]]);
                row = Math.max(row, crop.height);
                width = Math.max(width, x + crop.width + 1);
                x += crop.width + 2;
            }
            const height = y + row + 1;
            if (height <= 1020 && (!best || width * height < best.width * best.height))
                best = { width, height, placements };
        }
        if (!best) throw new Error('Unit material atlas does not fit: ' + type);
        const source = document.createElement('canvas');
        source.width = best.width;
        source.height = best.height;
        const pixels = source.getContext('2d');
        for (const [crop, placed] of best.placements) {
            pixels.drawImage(sheet, crop.x, crop.y, crop.w, crop.h, ...placed);
        }
        const mapped = new Map(best.placements.map(([crop, placed]) => [crop.key, placed]));
        const swatches = [...mapped.values()];
        const profile = sprite.materialLobes;
        const lobes = new Map();
        if (profile) {
            const frame = mapped.get(profile.frame);
            if (!frame) throw new Error('Sprite normal profile has no body frame: ' + type);
            const [, , w, h] = profile.frame.split(',').map(Number);
            const sx = frame[2] / w,
                sy = frame[3] / h;
            lobes.set(
                frame,
                profile.ellipses.map(([x, y, rx, ry]) => [x * sx, y * sy, rx * sx, ry * sy]),
            );
        }
        const value = {
            frames: swatches,
            planes: SpriteMaterialMaps.spriteMaterialPlanes(source, swatches, lobes),
            mapped,
        };
        byType.set(type, value);
        return value;
    }
}

export class WorldMaterials {
    static resources = new BakedWorldMaps();
    static boundary(value, scale) {
        return Math.round(value * scale);
    }

    static spriteRegion(sprite) {
        return sprite.region ?? sprite.atlas?.region;
    }
    static frameOf(rects, i, { atlas, x, y }) {
        return [
            Math.round(rects[i] * atlas.width - x),
            Math.round(rects[i + 1] * atlas.height - y),
            Math.round(rects[i + 2] * atlas.width),
            Math.round(rects[i + 3] * atlas.height),
        ];
    }
    // Read the normal idle/body renderer's real art binding. No cards, screenshots, or separate crop manifest.

    // PBR static instances map a unit square. Posed instances already take art-space localRect.
    static spriteMatrix(out, matrix, rect) {
        const [x, y, w, h] = rect;
        out[0] = matrix[0] * w;
        out[1] = matrix[1] * w;
        out[2] = matrix[2] * h;
        out[3] = matrix[3] * h;
        out[4] = matrix[0] * x + matrix[2] * y + matrix[4];
        out[5] = matrix[1] * x + matrix[3] * y + matrix[5];
    }

    constructor(device, gamekit, enabled) {
        this.device = device;
        this.gamekit = gamekit;
        this.enabled = enabled;
        this.mapTextures = enabled;
        this.records = [];
        this.instances = [];
        this.sprites = new WeakMap();
        this.projection = Float32Array.of(1, 0, 0, 0, -1, 0, -1, 1, 1);
        this.canvasDepth = { write: true, func: 'lequal', alphaCutoff: 0.05 };
        this.activeTypes = new Set();
        this.activeBuildings = new Set();
        this.meshMaps = new WeakMap();
        this.special = {};
        this.fogInstance = { matrix: new Float32Array(6) };
    }
    groundLight() {
        return this.enabled ? WORLD_SUN.direction : [0, 0, 0];
    }
    groundCel() {
        return Number(this.enabled);
    }
    prepare(specs, sprites, sheets, fogSheet) {
        if (this.pbr || !this.enabled) return;
        const entries = Object.keys(specs).map((type) => ({
            type,
            sprite: sprites[type],
            material: WorldMaterials.resources.collectUnitMaterial(
                type,
                sprites[type],
                sheets[type],
            ),
        }));
        const special = FOG_KEYS.map((key) => [
            key,
            WorldMaterials.resources.fogMaterialPlanes(fogSheet, key),
        ]);
        const registrations = [
            ...entries,
            ...special.map(([type, planes]) => ({ type, material: { planes } })),
        ].sort(
            (a, b) =>
                b.material.planes.albedo.height - a.material.planes.albedo.height ||
                b.material.planes.albedo.width - a.material.planes.albedo.width,
        );
        const materials = registrations.map(({ material }) => material.planes.albedo);
        let atlas = null;
        for (const width of [640, 768, 896, 1024])
            for (const height of [640, 768, 896, 1024]) {
                if (materials.some((m) => m.width + 2 > width || m.height + 2 > height)) continue;
                const size = { width, height, gutter: 1 };
                const colorLayers = this.gamekit.estimateTextureAtlasLayers(materials, size);
                const dataLayers = this.gamekit.estimateTextureAtlasLayers(
                    materials.flatMap((m) => [m, m]),
                    size,
                );
                if (Math.max(colorLayers, dataLayers) > this.device.maxArrayTextureLayers) continue;
                const bytes = width * height * (colorLayers + dataLayers) * 4;
                if (!atlas || bytes < atlas.bytes)
                    atlas = { ...size, colorLayers, dataLayers, bytes };
            }
        if (!atlas) throw new Error('World material atlas is outside device limits');
        this.atlasBytes = atlas.bytes;
        this.pbr = new this.gamekit.Pbr2DRenderer(this.device, {
            canvasComposite: true,
            lightingProfile: 'sprite',
            gpuPoses: true,
            maxLights: 1,
            maxInstances: 4096,
            materialCapacity: materials.length,
            atlas,
        });
        for (const { type, sprite, material } of registrations) {
            const handle = this.pbr.createMaterial({
                textures: material.planes,
                factors: {
                    normalStrength: sprite ? 0.82 : 0.65,
                    occlusionStrength: 0.48,
                    metallic: 1,
                },
            });
            if (!sprite) this.special[type] = handle;
            else
                this.sprites.set(sprite, {
                    type,
                    region: WorldMaterials.spriteRegion(sprite),
                    material: handle,
                    frames: material.mapped,
                    quads: new WeakMap(),
                });
        }
    }
    begin() {
        this.instances.length = 0;
        this.activeTypes.clear();
    }
    body(sprite, actor, matrix, depth) {
        const entry = this.sprites.get(sprite);
        if (!entry || sprite.paint) return sprite.drawBody(actor, matrix, depth);
        const context = sprite.context,
            draw = context.drawQuads;
        context.drawQuads = (options) => {
            if (
                options.layer !== entry.region.layer ||
                (options.alpha !== undefined && options.alpha !== 1)
            ) {
                draw.call(context, options);
                return;
            }
            let quads = entry.quads.get(options.uvRects);
            if (quads === undefined) {
                quads = [];
                for (let i = 0; i < options.uvRects.length; i += 4) {
                    const frame = entry.frames.get(
                        WorldMaterials.frameOf(options.uvRects, i, entry.region).join(','),
                    );
                    if (!frame) {
                        quads = null;
                        break;
                    }
                    quads.push({
                        frame,
                        localRect: options.localRects.subarray(i, i + 4),
                        part: options.parts?.[i / 4],
                    });
                }
                entry.quads.set(options.uvRects, quads);
            }
            if (!quads) {
                draw.call(context, options);
                return;
            }
            this.activeTypes.add(entry.type);
            // Posed parts share the actor transform. Copy it once before the sprite reuses its matrix.
            let poseMatrix;
            for (const quad of quads) {
                const i = this.instances.length,
                    instance = (this.records[i] ??= {});
                instance.frame = quad.frame;
                instance.localRect = quad.localRect;
                instance.part = quad.part;
                instance.material = entry.material;
                instance.pose = options.pose;
                if (options.pose) {
                    if (!poseMatrix) {
                        poseMatrix = instance.transform ??= new Float32Array(6);
                        poseMatrix.set(options.matrix);
                    }
                    instance.matrix = poseMatrix;
                } else {
                    instance.matrix = instance.transform ??= new Float32Array(6);
                    WorldMaterials.spriteMatrix(instance.matrix, options.matrix, quad.localRect);
                }
                instance.z = context.depth;
                this.instances.push(instance);
            }
        };
        try {
            sprite.drawBody(actor, matrix, depth);
        } finally {
            context.drawQuads = draw;
        }
    }
    end(canvas, func) {
        if (!this.instances.length) return;
        this.projection[0] = 2 / canvas.width;
        this.projection[4] = -2 / canvas.height;
        this.canvasDepth.func = func;
        this.pbr.draw(this.instances, {
            canvasDepth: this.canvasDepth,
            projection: this.projection,
            lights: SPRITE_SUN,
        });
    }
    applyMesh(context, texture, kind, draw) {
        if (!this.enabled || !texture || kind == null) return draw();
        let details = this.meshMaps.get(texture);
        if (!details) this.meshMaps.set(texture, (details = new Map()));
        let detail = details.get(kind);
        if (!detail) {
            const [width, height] = MAP_ATLAS_SIZE,
                cell = MAP_TILE + 2;
            detail = {
                texture,
                rect: [(cell * kind + 1) / width, 1 / height, MAP_TILE / width, MAP_TILE / height],
                rowStep: cell / height,
                repeat:
                    kind === SurfaceMaterial.leaf
                        ? [1.8, 2.4]
                        : kind === SurfaceMaterial.metal
                          ? [110, 84]
                          : [120, 170],
                sun: WORLD_SUN.direction,
            };
            details.set(kind, detail);
        }
        return context.withMeshDetail(detail, draw);
    }
    drawFogPart(canvas, look, key, x, y, scale, depth, depthTest, func) {
        if (!this.special[key]) return look.draw(key, x, y, scale, scale, depth);
        const quad = look.quads[key],
            instance = this.fogInstance;
        quad.matrix[0] = quad.matrix[3] = scale;
        quad.matrix[4] = x;
        quad.matrix[5] = y;
        instance.localRect = quad.localRects;
        WorldMaterials.spriteMatrix(instance.matrix, quad.matrix, quad.localRects);
        instance.z = depth;
        instance.material = this.special[key];
        this.projection[0] = 2 / canvas.width;
        this.projection[4] = -2 / canvas.height;
        this.pbr.draw([instance], {
            canvasDepth: { test: depthTest, write: false, func, alphaCutoff: 0 },
            projection: this.projection,
            lights: SPRITE_SUN,
        });
    }
    dispose() {
        this.pbr?.dispose();
        this.pbr = null;
        this.sprites = new WeakMap();
        this.special = {};
    }
}
