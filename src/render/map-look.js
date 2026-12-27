// How the battlefield renderer shows a map's ground and scenery. Every map names a theme (definitions/map-themes.js)
// and gets a MapLook: its ground is one static mesh and its standing props are triangle fans, both built once in
// world coordinates when the map loads. A frame draws the mesh with the camera as uniforms and copies the visible
// props' vertices; turning the view for the guest or a replay rebuilds nothing. Terrain (the map's layers, ramps,
// water and bridges) is painted into that same mesh by the theme; the renderer only adds the depth of its surfaces,
// so a hill still hides what stands behind it. Before a map's first snapshot the renderer has no map and draws none.
import { MAP_THEMES } from '../definitions/map-themes.js';
import { BattlefieldProjection } from '../sim/terrain.js';
import { LandscapeLayout } from './map-look-layout.js';
import { GroundMesh } from './map-look-ground.js';
import { MapMaterialAtlas } from './map-material-atlas.js';
import { GROUND_GPU_FLOATS } from './world-cel.js';
import { MapPropMaterials } from './map-prop-materials.js';
import { MapPropLayout } from './map-look-props.js';
import { PaddyArt } from './paddy-atlas.js';

// The fog beyond the map reaches farther than any camera shows, at a depth between the baked ground (0.97) and
// everything standing on it.
const OUTSIDE_FOG_REACH = 100000;
const OUTSIDE_FOG_DEPTH = 0.96;

// The renderer before any map has arrived: nothing to draw.
// The no-map presentation implements the same renderer contract without allocating a world.
class EmptyMapLook {
    cameraMargin = 0;
    fogReach = 0;
    unseenFogMask() {
        return 0;
    }
    drawGround() {}
    drawGroundMarks() {}
    drawProps() {}
    drawOutsideFog() {}
    dispose() {}
}
const NO_MAP = Object.freeze(new EmptyMapLook());

class MapLook {
    static mapLookFor(r, descriptor) {
        return descriptor ? new MapLook(r, descriptor) : NO_MAP;
    }

    constructor(r, descriptor) {
        const theme = MAP_THEMES[descriptor.theme];
        if (!theme) throw new Error(`Unknown map theme: ${descriptor.theme}`);
        // Decoration follows the map and the theme only, never the match seed.
        const seed = `${descriptor.topology}:${descriptor.theme}`,
            look = LandscapeLayout.buildMapLook(
                LandscapeLayout.mapGeometry(descriptor),
                theme,
                seed,
            );
        this.cameraMargin = theme.camera.margin;
        // Sight circles go on this far beyond the map's edge: the reach of the scenery to its sides.
        this.fogReach = theme.outside.margin.side;
        this.outsideFog = theme.outside.fog;
        this.width = look.width;
        this.height = look.height;
        this.props = MapPropLayout.buildMapProps(look, theme, BattlefieldProjection, seed);
        // The ground mesh stays in memory: the GPU copy is lost with the context and uploaded again from here.
        const { canvas, regions } = PaddyArt.buildPaddyAtlas(theme);
        const params = new URLSearchParams(location.search);
        const useRelief =
            r.worldMaterials?.mapTextures &&
            (!params.has('debug') || params.get('paddy-relief') !== '0');
        const usePaddyHeight = params.has('debug') && params.get('paddy-height') === '1';
        const { vertices, exterior } = GroundMesh.buildGroundMesh(
            look,
            theme,
            BattlefieldProjection,
            seed,
            regions,
            useRelief,
            usePaddyHeight,
        );
        this.ground = vertices;
        this.exterior = exterior;
        this.paddyTexture = r.device.createTexture(canvas);
        this.materialTexture = r.worldMaterials
            ? r.device.createTexture(MapMaterialAtlas.resources.mapMaterialAtlasSource())
            : null;
        this.paddyNormalTexture =
            useRelief && !usePaddyHeight
                ? r.device.createTexture(PaddyArt.resources.paddyReliefAtlas())
                : null;
        this.groundTextures = [
            this.paddyTexture,
            this.materialTexture ?? this.paddyTexture,
            this.paddyNormalTexture ?? this.paddyTexture,
        ];
        const bridge = descriptor.terrain?.bridges?.[0];
        const angle = bridge?.angle ?? 0;
        this.woodAxis = [Math.cos(angle), Math.sin(angle)];
        this.uploaded = false;
        this.onContextRestored = () => (this.uploaded = false);
        r.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
        this.upload(r);
        this.world = { x: 0, y: 0, z: 0, groundY: 0 };
        this.point = {};
        this.color = [0, 0, 0, 1];
        this.stats = {
            theme: descriptor.theme,
            groundVertices: this.ground.length / GROUND_GPU_FLOATS,
            groundBytes: this.ground.byteLength,
            exteriorDetailVertices: exterior.end - exterior.first,
            submittedGroundVertices: 0,
            paddyHeightMode: usePaddyHeight,
            paddyAtlasBytes: canvas.width * canvas.height * 4,
            paddyQuads: look.yards.length + look.bases.length,
            props: this.props.length,
            propKinds: [...new Set(this.props.map((prop) => prop.kind))].sort(),
            shadedPropKinds: new Set(),
            layout: look.counts,
        };
    }
    upload(r) {
        r.device.uploadVertices(r.groundMeshBuffer, this.ground);
        this.uploaded = true;
    }
    // A world point on the screen: a ground point, `height` above the level ground.
    project(r, x, y, height = 0) {
        const world = this.world;
        world.x = x;
        world.y = height;
        world.z = y;
        return r.projectRenderWorldPosition(world, this.point);
    }
    // The camera arrives as the screen positions of the origin and one unit along each world axis.
    // Exterior ornaments are one contiguous span in paint order. Skip it only when every side is offscreen.
    drawGround(r) {
        if (!this.uploaded) this.upload(r);
        let p = this.project(r, 0, 0);
        const ox = p.x,
            oy = p.y;
        p = this.project(r, 1, 0);
        const ex = [p.x - ox, p.y - oy];
        p = this.project(r, 0, 1);
        const ey = [p.x - ox, p.y - oy],
            width = r.canvas.width,
            height = r.canvas.height,
            uniforms = {
                r: [width, height],
                o: [ox, oy],
                ex,
                ey,
                sc: r.sc(),
                depth: r._renderDepth,
                paddyAtlas: 0,
                paddyNormals: 2,
                paddyRelief: Number(!!this.paddyNormalTexture),
                mapMaterialAtlas: 1,
                sceneTextures: r.worldMaterials?.mapTextures ? 1 : 0,
                sceneWoodAxis: this.woodAxis,
                mapScale: r.sc(),
                sceneSun: r.worldMaterials?.groundLight() ?? [0, 0, 0],
                sceneCel: r.worldMaterials?.groundCel() ?? 0,
                sceneMaterialTime: r.worldMaterials?.groundCel()
                    ? (r.worldMaterials.mapTextureTime?.() ??
                      (r.renderState.frame(r.presentationNow())?.timeMs ?? 0) * 0.001)
                    : 0,
            },
            count = this.stats.groundVertices,
            { first, end, bounds } = this.exterior;
        const exteriorVisible = bounds.some(([x0, y0, x1, y1]) => {
            const left = ox + Math.min(x0 * ex[0], x1 * ex[0]) + Math.min(y0 * ey[0], y1 * ey[0]);
            const right = ox + Math.max(x0 * ex[0], x1 * ex[0]) + Math.max(y0 * ey[0], y1 * ey[0]);
            const top = oy + Math.min(x0 * ex[1], x1 * ex[1]) + Math.min(y0 * ey[1], y1 * ey[1]);
            const bottom = oy + Math.max(x0 * ex[1], x1 * ex[1]) + Math.max(y0 * ey[1], y1 * ey[1]);
            return left <= width + 1 && right >= -1 && top <= height + 1 && bottom >= -1;
        });
        this.stats.submittedGroundVertices = count;
        if (first < end && !exteriorVisible) {
            this.submitGround(r, uniforms, 0, first);
            this.submitGround(r, uniforms, end, count - end);
            this.stats.submittedGroundVertices -= end - first;
        } else this.submitGround(r, uniforms, 0, count);
        r.drawTerrainDepth();
    }
    submitGround(r, uniforms, first, count) {
        r.drawBatch(
            r.groundMeshPipeline,
            r.groundMeshBuffer,
            first,
            count,
            uniforms,
            this.groundTextures,
        );
        r.perfStats.recordDraws(1);
    }
    // Ground marks guide capture and construction. Completed cannons show their faction.
    drawGroundMarks(r) {
        r.drawCapturePointMarks();
    }
    // Standing props, far to near, each at the depth of its foot: units behind one are hidden, units in front
    // of it cover it. A prop on fogged ground is darkened like the ground under it (beyond the map too,
    // where drawOutsideFog darkens the ground).
    drawProps(r) {
        const sc = r.sc(),
            width = r.canvas.width,
            height = r.canvas.height,
            previous = r._renderDepth,
            fog = r.fogColor(),
            mixed = this.color;
        const guest = r.orientationRole() === 'guest',
            cel = r.worldMaterials?.groundCel(),
            props = this.props;
        const textured =
            cel &&
            this.materialTexture &&
            r.worldMaterials?.mapTextures &&
            (this.propMaterialPass ??= new MapPropMaterials(r.device));
        textured && textured.reset();
        this.stats.shadedPropTriangles = 0;
        this.stats.shadedPropKinds.clear();
        // The fog's masks for this frame, before any prop reads them.
        r.prepareFogAmount();
        for (let index = 0; index < props.length; index++) {
            // Far to near: the list is in the host's order.
            const prop = props[guest ? props.length - 1 - index : index],
                p = this.project(r, prop.x, prop.y, prop.height),
                x = p.x,
                y = p.y;
            if (
                x + prop.right * sc < 0 ||
                x + prop.left * sc > width ||
                y + prop.bottom * sc < 0 ||
                y + prop.top * sc > height
            )
                continue;
            // Depth at the prop's draw-order line: its foot moved towards the viewer (on a bridge, a row of the
            // deck: the soldiers crossing are ordered with its railings).
            r.setRenderDepth(
                r.propDepth(guest ? prop.y - prop.front[1] : prop.y + prop.front[0], prop.bridgeId),
            );
            const shade = r.fogAmountAt(prop.x, prop.y);
            for (const part of prop.parts) {
                let color =
                    part.team == null
                        ? cel
                            ? part.litColor
                            : part.color
                        : r.factionColor(part.team);
                const gain = cel && part.team != null ? part.litGain : null;
                if (shade > 0 || gain) {
                    for (let i = 0; i < 3; i++) {
                        const lit = gain ? Math.min(1, color[i] * gain[i]) : color[i];
                        mixed[i] = lit + (fog[i] - lit) * shade;
                    }
                    mixed[3] = color[3];
                    color = mixed;
                }
                const points = part.points,
                    ax = x + points[0] * sc,
                    ay = y + points[1] * sc;
                for (let i = 2; i < points.length - 2; i += 2) {
                    if (textured) {
                        this.stats.shadedPropTriangles++;
                        this.stats.shadedPropKinds.add(prop.kind);
                        textured.triangle(
                            x,
                            y,
                            sc,
                            r._renderDepth,
                            color,
                            points,
                            0,
                            i,
                            i + 2,
                            part,
                            shade,
                        );
                        continue;
                    }
                    r.v(ax, ay, color);
                    r.v(x + points[i] * sc, y + points[i + 1] * sc, color);
                    r.v(x + points[i + 2] * sc, y + points[i + 3] * sc, color);
                }
            }
        }
        textured && textured.draw(r, this.materialTexture);
        r._renderDepth = previous;
    }
    // The fog mask value (0..255, the fog shader's visibility) of an unseen point: full fog on the map, easing over
    // the theme's fade distance to the thinner fog of the scenery outside. The mask's own filtering and transition
    // carry it, so the ground and the props standing beyond the map thin out together.
    unseenFogMask(x, y) {
        const { strength, fadeDistance } = this.outsideFog,
            distance = Math.hypot(
                Math.max(0, -x, x - this.width),
                Math.max(0, -y, y - this.height),
            ),
            t = Math.min(1, distance / fadeDistance),
            // The share of the fog taken away here, and the visibility whose smoothstep(0.12, 0.88) is that share.
            cleared = (1 - strength) * t * t * (3 - 2 * t),
            edge = 0.5 - Math.sin(Math.asin(1 - 2 * cleared) / 3);
        return Math.round((0.12 + 0.76 * edge) * 255 * Math.sign(cleared));
    }
    // The fog over the scenery beyond the map, inside the renderer's fog pass. The ground-level fog mask reaches
    // `r.fogPad()` beyond the map (sight circles go on across the edge), so the ground there is covered with that
    // mask as the field is; past the mask's reach nothing is ever seen and its dark edge goes on.
    drawOutsideFog(r, color) {
        const W = r.world.width,
            H = r.world.height,
            pad = r.fogPad(),
            xs = [-OUTSIDE_FOG_REACH, -pad, 0, W, W + pad, W + OUTSIDE_FOG_REACH],
            ys = [-OUTSIDE_FOG_REACH, -pad, 0, H, H + pad, H + OUTSIDE_FOG_REACH],
            vertex = (x, y) => {
                const p = this.project(r, x, y);
                r.fogFrame.push5(
                    p.x,
                    p.y,
                    OUTSIDE_FOG_DEPTH,
                    Math.min(1, Math.max(0, (x + pad) / (W + pad * 2))),
                    Math.min(1, Math.max(0, (y + pad) / (H + pad * 2))),
                );
            };
        // Every rectangle of the 5 x 5 around the map but the map itself.
        for (let i = 0; i < 5; i++)
            for (let j = 0; j < 5; j++) {
                if (i === 2 && j === 2) continue;
                vertex(xs[i], ys[j]);
                vertex(xs[i + 1], ys[j]);
                vertex(xs[i + 1], ys[j + 1]);
                vertex(xs[i], ys[j]);
                vertex(xs[i + 1], ys[j + 1]);
                vertex(xs[i], ys[j + 1]);
            }
        r.flushFog(r.fogTextures.get('level:0'), color, r.fogPreviousTextures.get('level:0'));
    }
    dispose(r) {
        r.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
        r.device.deleteTexture(this.paddyTexture);
        if (this.paddyNormalTexture) r.device.deleteTexture(this.paddyNormalTexture);
        if (this.materialTexture) r.device.deleteTexture(this.materialTexture);
        this.propMaterialPass?.dispose();
    }
}

export { MapLook };
