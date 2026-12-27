import { BUILDING_MATERIALS } from './world-materials.js';
import { CannonMaterials } from './cannon-materials.js';
import { RallyGamekit } from '../core/gamekit.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { ConstructionRules } from '../sim/construction-rules.js';
import { BLIGHT_LOOK } from './blight-look.js';
import { MUZZLE_MAP_SIZE, MuzzleEmission } from './muzzle-emission.js';

const PARTS = ['base', 'cradle', 'cradle-back', 'barrel', 'barrel-front', 'barrel-back'];
// Each launch building draws one SVG. Its wear parts ride inside the drawn part they belong to,
// and the expression picks which of them show.
const ASSETS = Object.freeze({
    cannon: Object.freeze({}),
    'forward-cannon': Object.freeze({
        base: ['base-wear'],
        cradle: ['cradle-wilt'],
        barrel: ['wear-1', 'wear-2'],
    }),
});

const TEAM = Object.freeze({
    team: [48 / 255, 122 / 255, 240 / 255],
});
const ENEMY = Object.freeze({
    team: [240 / 255, 69 / 255, 69 / 255],
});
const ART_SCALE = 90 / 360;
// The lower rim of the base sits 32 SVG units below the ground socket.
const BASE_RIM_OFFSET = 32 * ART_SCALE;
const CONTACT_SHADOW = Object.freeze({
    cannon: [137, 55, -2],
    'forward-cannon': [98, 36, -4],
});
const CONTACT_COLOR = [39 / 255, 60 / 255, 38 / 255, 0.16];
const CONTACT_STEPS = 20;
const CONTACT_OUTLINE = Array.from({ length: CONTACT_STEPS }, (_, i) => {
    const a = (i / CONTACT_STEPS) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
});

const FLASH_WHITE = Object.freeze([1, 1, 1, 1]);

// One compiled SVG, independent ground/mount/shaft projections. The ground never turns or recoils.
// Shaft direction and reach match the simulation's physical muzzle origin.
// A near-facing shaft shows its bore, a far-facing shaft shows its closed rear cap instead.
class BuildingArt {
    static #exclusions = new Map();
    static #shownWear = new WeakMap();
    static excludeFor(assetId, asset) {
        let table = BuildingArt.#exclusions.get(assetId);
        if (table) return table;
        const all = asset.metadata.parts.map(({ id }) => id),
            extras = ASSETS[assetId];
        table = Object.fromEntries(
            PARTS.map((part) => {
                const own = new Set([part, ...(extras[part] || [])]);
                return [part, new Set(all.filter((id) => !own.has(id)))];
            }),
        );
        BuildingArt.#exclusions.set(assetId, table);
        return table;
    }
    static assetFor(type) {
        const id = CannonMaterials.cannonAssetId(type),
            asset = globalThis.RallyVectorAssets?.[id];
        if (!asset) throw new Error(`${id} vector asset is missing`);
        return { id, asset };
    }
    // Wear stages: two thirds of health left shows the first wear, one third the failing art.
    static wearExpression(building, asset) {
        const expressions = asset.metadata.expressions || {},
            hp = Number(building.hp) || 0,
            maxHp = Number(building.maxHp) || 1;
        if (expressions.failing && hp * 3 <= maxHp) return 'failing';
        if (expressions.worn && hp * 3 <= maxHp * 2) return 'worn';
        return 'default';
    }
    static matrixAt(a, b, c, d, sx, sy, x, y) {
        return [a, b, c, d, x - a * sx - c * sy, y - b * sx - d * sy];
    }
    // An affine matrix [a, b, c, d, e, f] turned and scaled about a screen point, then moved.
    static moved(m, pivot, turn, sx, sy, dx, dy) {
        const cos = Math.cos(turn),
            sin = Math.sin(turn),
            a = cos * sx,
            b = sin * sx,
            c = -sin * sy,
            d = cos * sy,
            tx = m[4] - pivot.x,
            ty = m[5] - pivot.y;
        return [
            a * m[0] + c * m[1],
            b * m[0] + d * m[1],
            a * m[2] + c * m[3],
            b * m[2] + d * m[3],
            a * tx + c * ty + pivot.x + dx,
            b * tx + d * ty + pivot.y + dy,
        ];
    }
    // The same authored channel drives the actor and the projected muzzle. No independent VFX kick curve.
    static recoilAt(age, asset) {
        const clip = asset.metadata.clips.fire;
        if (!(age >= 0 && age < clip.durationMs)) return 0;
        const keys = clip.keyframes;
        for (let i = 1; i < keys.length; i++) {
            if (age > keys[i].timeMs) continue;
            const a = keys[i - 1],
                b = keys[i],
                t = (age - a.timeMs) / (b.timeMs - a.timeMs);
            return a.parts.barrel.x + (b.parts.barrel.x - a.parts.barrel.x) * t;
        }
        return 0;
    }

    constructor(renderer) {
        this.renderer = renderer;
        this.actors = new Map();
        this.liveIds = new Set();
        this.materials = new CannonMaterials(renderer.device);
        const params = new URLSearchParams(location.search);
        this.legacyMaterials = params.has('debug') && params.get('cannon-legacy') === '1';
        // One small shared texture in the existing RGBA atlas, with the same cap transform as the SVG.
        const atlas = renderer.vectorContext.device.textureAtlas;
        const region = atlas.allocate(MUZZLE_MAP_SIZE, MUZZLE_MAP_SIZE, { filter: 'linear' });
        try {
            atlas.upload(region, MuzzleEmission.resources.muzzleEmissionMap());
        } catch (error) {
            atlas.release(region);
            throw error;
        }
        this.muzzleEmission = {
            layer: region.layer,
            filter: region.filter,
            uvRects: Float32Array.from(region.uvRect),
            localRects: new Float32Array(4),
        };
        renderer.vectorContext.onDispose(() => atlas.release(region));
    }
    // Contact shade belongs to the ground triangle stream, never to the base's albedo.
    static drawGroundContact(r, building) {
        const [rx, ry, dy] = CONTACT_SHADOW[CannonMaterials.cannonAssetId(building.type)];
        const opacity = building.construction
            ? Math.max(
                  0,
                  Math.min(1, (ConstructionRules.progress(building.construction) - 0.15) / 0.25),
              )
            : 1;
        if (!opacity) return;
        const world = r.resolveRenderWorldPosition(building, 'building');
        const base = r.projectRenderWorldPosition(world);
        const scale = r.sc() * ART_SCALE;
        const y = base.y + dy * scale;
        const tint =
            opacity === 1
                ? CONTACT_COLOR
                : [...CONTACT_COLOR.slice(0, 3), CONTACT_COLOR[3] * opacity];
        const depth = r._renderDepth;
        r.setRenderDepth(r.spriteDepthForWorld(world, 0.00045));
        for (let i = 0; i < CONTACT_STEPS; i++) {
            const [ax, ay] = CONTACT_OUTLINE[i],
                [bx, by] = CONTACT_OUTLINE[(i + 1) % CONTACT_STEPS];
            r.v(base.x, y, tint);
            r.v(base.x + ax * rx * scale, y + ay * ry * scale, tint);
            r.v(base.x + bx * rx * scale, y + by * ry * scale, tint);
        }
        r.setRenderDepth(depth);
    }
    static baseBottomY(groundY, scale) {
        return groundY + BASE_RIM_OFFSET * scale;
    }
    // type picks the building's SVG; every launch cannon shares one projection.
    static pose({ x, y, sc, aim, type, fireAgeMs = Infinity }, matrices = false) {
        const { asset } = BuildingArt.assetFor(type);
        const sockets = asset.metadata.sockets,
            GROUND = sockets.ground.point,
            TRUNNION = sockets.trunnion.point,
            MUZZLE = sockets.muzzle.point,
            BACK = sockets.breech.point;
        const length = Math.hypot(aim.dx, aim.dy),
            dx = length > 0 ? aim.dx / length : 1,
            dy = length > 0 ? aim.dy / length : 0;
        const scale = ART_SCALE * sc,
            ax = dx * scale,
            ay = dy * scale;
        // The cross section stays round while its end face narrows to an edge at a side-on yaw.
        const nx = -dy * scale,
            ny = dx * scale,
            faceWidth = Math.abs(dy) * 0.84;
        const pivot = {
            x: x + (TRUNNION[0] - GROUND[0]) * scale,
            y: y + (TRUNNION[1] - GROUND[1]) * scale,
        };
        const recoil = BuildingArt.recoilAt(fireAgeMs, asset),
            along = (point) => ({
                x: pivot.x + ax * (point[0] - TRUNNION[0] + recoil) + nx * (point[1] - TRUNNION[1]),
                y: pivot.y + ay * (point[0] - TRUNNION[0] + recoil) + ny * (point[1] - TRUNNION[1]),
            });
        const muzzle = along(MUZZLE),
            back = along(BACK),
            muzzleEnd = along(sockets['muzzle-dir'].point),
            muzzleLength = Math.hypot(muzzleEnd.x - muzzle.x, muzzleEnd.y - muzzle.y) || 1;
        // Mount width varies with yaw; it remains upright and keeps its pin at the same trunnion.
        const mountScale = (dx < 0 ? -1 : 1) * (0.65 + 0.35 * Math.abs(dx)) * scale;
        return {
            muzzle,
            muzzleDir: {
                x: (muzzleEnd.x - muzzle.x) / muzzleLength,
                y: (muzzleEnd.y - muzzle.y) / muzzleLength,
            },
            trunnion: pivot,
            ground: { x, y },
            // Screen pixels per cannon SVG unit.
            scale,
            recoil,
            face: dy >= 0 ? 'barrel-front' : 'barrel-back',
            ...(matrices
                ? {
                      base: BuildingArt.matrixAt(scale, 0, 0, scale, GROUND[0], GROUND[1], x, y),
                      cradle: BuildingArt.matrixAt(
                          mountScale,
                          0,
                          0,
                          scale,
                          TRUNNION[0],
                          TRUNNION[1],
                          pivot.x,
                          pivot.y,
                      ),
                      barrel: BuildingArt.matrixAt(
                          ax,
                          ay,
                          nx,
                          ny,
                          TRUNNION[0],
                          TRUNNION[1],
                          pivot.x,
                          pivot.y,
                      ),
                      // The cap has a different affine map. Anchor its posed source centre so inherited recoil agrees with the shaft.
                      cap: BuildingArt.matrixAt(
                          dx * faceWidth * scale,
                          dy * faceWidth * scale,
                          nx,
                          ny,
                          (dy >= 0 ? MUZZLE[0] : BACK[0]) + recoil,
                          (dy >= 0 ? MUZZLE : BACK)[1],
                          (dy >= 0 ? muzzle : back).x,
                          (dy >= 0 ? muzzle : back).y,
                      ),
                  }
                : {}),
            capVisible: faceWidth > 0.001,
        };
    }
    draw(building, options) {
        const r = this.renderer,
            { id: assetId, asset: source } = BuildingArt.assetFor(building.type),
            EXCLUDE = BuildingArt.excludeFor(assetId, source),
            expression = BuildingArt.wearExpression(building, source);
        let actors = this.actors.get(building.id);
        if (!actors) {
            actors = Object.fromEntries(
                PARTS.map((part) => [
                    part,
                    RallyGamekit.createVectorActor(r.vectorContext, source, {
                        clip: 'idle',
                        startedAtMs: 0,
                    }),
                ]),
            );
            this.actors.set(building.id, actors);
        }
        const firing =
                options.fireAgeMs >= 0 && options.fireAgeMs < source.metadata.clips.fire.durationMs,
            clip = firing ? 'fire' : 'idle';
        const pose = BuildingArt.pose({ ...options, type: building.type }, true),
            context = r.vectorContext,
            paintRegions = options.own ? TEAM : ENEMY;
        const progress = building.construction
            ? ConstructionRules.progress(building.construction)
            : 1;
        const reveal = (start, end) => Math.max(0, Math.min(1, (progress - start) / (end - start)));
        const opacity = {
            base: reveal(0.15, 0.25),
            cradle: reveal(0.4, 0.5),
            barrel: reveal(0.7, 0.8),
        };
        const partOpacity = (part) =>
            part === 'base'
                ? opacity.base
                : part.startsWith('cradle')
                  ? opacity.cradle
                  : opacity.barrel;
        // Each fixed exclusion owns a pose row. Reusing one row for all parts forces a GPU pose pass on every draw.
        for (const part of PARTS) {
            if (partOpacity(part) <= 0) continue;
            if (
                (part === 'barrel-front' || part === 'barrel-back') &&
                (!pose.capVisible || part !== pose.face)
            )
                continue;
            const actor = actors[part];
            if (BuildingArt.#shownWear.get(actor) !== expression) {
                actor.setExpression(expression);
                BuildingArt.#shownWear.set(actor, expression);
            }
            if (actor.currentClip !== clip) actor.play(clip, 0);
            actor.seek(firing ? options.fireAgeMs : 0);
            actor.preparePose({ excludeParts: EXCLUDE[part] });
        }
        context.preparePoses();
        if (r.frame.length) {
            r.flushVectorMesh('frame-to-cannon');
            r.flush(r.frame, true);
            r.begin();
        }
        // `body` moves the whole building about its ground point; `fling` throws its parts apart (SiegeLook).
        const { body, fling, flash = 0, alpha: whole = 1 } = options,
            unit = options.sc;
        const placed = (part, matrix) => {
            if (fling) {
                const thrownPart = part.startsWith('cradle')
                        ? fling.cradle
                        : part === 'base'
                          ? fling.base
                          : fling.barrel,
                    pivot = part === 'base' ? pose.ground : pose.trunnion;
                return BuildingArt.moved(
                    matrix,
                    pivot,
                    thrownPart.turn,
                    1,
                    1,
                    thrownPart.x * unit,
                    thrownPart.y * unit,
                );
            }
            if (!body) return matrix;
            return BuildingArt.moved(
                matrix,
                pose.ground,
                body.lean,
                1 + body.squash,
                1 - body.squash,
                body.x * unit,
                0,
            );
        };
        const draw = (part, partMatrix, dx = 0, dy = 0) => {
            const alpha = partOpacity(part) * whole,
                at = placed(part, partMatrix),
                matrix = dx || dy ? [at[0], at[1], at[2], at[3], at[4] + dx, at[5] + dy] : at;
            if (alpha <= 0) return;
            const submit = () =>
                context.drawVectorActor(actors[part], {
                    matrix,
                    excludeParts: EXCLUDE[part],
                    paintRegions,
                    alpha,
                    depth: r._renderDepth ?? 0,
                    depthTest: !!r.passState.depthEnabled,
                    depthWrite: false,
                    depthFunc: r.passState.depthFunc || 'lequal',
                });
            if (context.forceColor || !r.worldMaterials?.enabled) return submit();
            r.worldMaterials.activeBuildings.add(building.type);
            if (this.legacyMaterials) {
                const index =
                    BUILDING_MATERIALS[building.type]?.[part.startsWith('barrel') ? 1 : 0];
                return r.worldMaterials.applyMesh(
                    context,
                    r.mapLook.materialTexture,
                    index,
                    submit,
                );
            }
            return this.materials.apply(context, assetId, part, matrix, submit);
        };
        // options.rider(pose, part) draws a soldier sitting in the muzzle. Its body goes in front of the
        // barrel when the muzzle faces the viewer and behind the barrel and front cradle when it faces
        // away; its hands always grip the rim last.
        const rider = options.rider;
        const form = BuildingDefinition.get(building.type);
        const drawMuzzle = () => {
            const alpha =
                MuzzleEmission.muzzleEmissionAlpha(options.fireAgeMs) *
                partOpacity('barrel-front') *
                whole;
            if (alpha <= 0 || fling || !pose.capVisible || pose.face !== 'barrel-front') return;
            const boreRadius = assetId === 'cannon' ? 28 : 20;
            const [x, y] = source.metadata.sockets.muzzle.point;
            const quad = this.muzzleEmission;
            quad.localRects[0] = x + pose.recoil - boreRadius;
            quad.localRects[1] = y - boreRadius + (assetId === 'cannon' ? 0 : 1);
            quad.localRects[2] = quad.localRects[3] = boreRadius * 2;
            quad.matrix = placed('barrel-front', pose.cap);
            quad.alpha = alpha;
            r.flushVectorMesh('cannon-bore-underlay');
            const depth = context.depth,
                test = context.depthTest,
                write = context.depthWrite,
                func = context.depthFunc;
            context.depth = r._renderDepth ?? 0;
            context.depthTest = !!r.passState.depthEnabled;
            context.depthWrite = false;
            context.depthFunc = r.passState.depthFunc || 'lequal';
            try {
                context.drawQuads(quad);
            } finally {
                context.depth = depth;
                context.depthTest = test;
                context.depthWrite = write;
                context.depthFunc = func;
            }
        };
        // A `beacon` building (the black cannon) gets a bright outline: its parts' silhouette in that colour,
        // shifted eight ways under the art. A wreck has none.
        const beacon = BuildingDefinition.get(building.type)?.beacon;
        if (beacon && !fling) {
            const color = context.forceColor,
                width = Math.max(2, 3 * unit);
            context.forceColor = beacon.outline;
            for (let i = 0; i < 8; i++) {
                const dx = Math.cos((i * Math.PI) / 4) * width,
                    dy = Math.sin((i * Math.PI) / 4) * width;
                draw('base', pose.base, dx, dy);
                draw('cradle-back', pose.cradle, dx, dy);
                draw('barrel', pose.barrel, dx, dy);
                if (pose.capVisible) draw(pose.face, pose.cap, dx, dy);
                draw('cradle', pose.cradle, dx, dy);
            }
            context.forceColor = color;
        }
        draw('base', pose.base);
        draw('cradle-back', pose.cradle);
        // The pin and wooden support move behind the shaft when its muzzle faces the viewer.
        if (options.aim.dy > 0) draw('cradle', pose.cradle);
        if (rider && options.aim.dy <= 0) rider(pose, 'body');
        draw('barrel', pose.barrel);
        if (pose.capVisible) draw(pose.face, pose.cap);
        if (!form?.blackened) drawMuzzle();
        if (options.aim.dy <= 0) draw('cradle', pose.cradle);
        if (rider) {
            if (options.aim.dy > 0) rider(pose, 'body');
            rider(pose, 'hands');
        }
        // The blight's black cannon: the same parts once more under the black paint.
        if (form?.blackened) {
            const color = context.forceColor,
                opacity = context.globalAlpha;
            context.forceColor = BLIGHT_LOOK.black.wash;
            context.globalAlpha = BLIGHT_LOOK.black.washAlpha;
            draw('base', pose.base);
            draw('cradle-back', pose.cradle);
            draw('barrel', pose.barrel);
            if (pose.capVisible) draw(pose.face, pose.cap);
            draw('cradle', pose.cradle);
            context.forceColor = color;
            context.globalAlpha = opacity;
            drawMuzzle();
        }
        if (flash > 0) {
            const color = context.forceColor,
                opacity = context.globalAlpha;
            context.forceColor = FLASH_WHITE;
            context.globalAlpha = flash;
            draw('base', pose.base);
            draw('barrel', pose.barrel);
            draw('cradle', pose.cradle);
            context.forceColor = color;
            context.globalAlpha = opacity;
        }
        r.flushVectorMesh('cannon-art');
        return pose;
    }
    prune(buildings) {
        const ids = this.liveIds;
        ids.clear();
        for (const building of buildings) ids.add(building.id);
        for (const [id, actors] of this.actors)
            if (!ids.has(id)) {
                for (const actor of Object.values(actors)) actor.dispose();
                this.actors.delete(id);
            }
    }
    dispose() {
        this.materials.dispose();
        for (const actors of this.actors.values())
            for (const actor of Object.values(actors)) actor.dispose();
        this.actors.clear();
        this.liveIds.clear();
    }
}

export { BuildingArt };
