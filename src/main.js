import { FieldLighting } from './render/field-lighting.js';
import { FieldFxShader } from './render/field-fx-shader.js';
import { WorldMaterials } from './render/world-materials.js';
import { GROUND_GPU_FLOATS, SurfaceMaterial, WORLD_CEL_GLSL } from './render/world-cel.js';
import './i18n/shell.js';
import { locale, msg, t as translate } from './i18n/locale.js';
import { RESOURCES, ResourceDisplay } from './ui/resource-display.js';
import { campaignStage } from './definitions/campaign.js';
import { PVP_MAP_POOL, RangeUtil, SIM_TPS } from './core/game-rules.js';
import { SimulationTiming } from './core/simulation-timing.js';
import {
    createLocalPerfStats,
    createLocalBalanceStats,
    measureSessionPulse,
} from './diagnostics/simulation-stats.js';
import './sim/strategy-sim.js';
import { TerrainQuery, VisibilityPolicy } from './sim/entities.js';
import { BotController } from './ai/bot-controller.js';
import { soloBotProfileForSeed } from './ai/solo-bot-profiles.js';
import { GameSession, RallySynctestDiagnostics } from './session/game-session.js';
import { WorkerSessionProxy } from './session/worker-session-proxy.js';
import { ReplayPlayer } from './session/replay.js';
import { ReplayPolicy } from './session/replay-recording.js';
import {
    ActiveViewState,
    BACKGROUND_TICK_SESSIONS,
    NetworkModuleLoader,
} from './session/runtime-state.js';
import { LaunchRules } from './sim/launch-rules.js';
import { StickyCling } from './sim/capabilities/sticky-cling.js';
import { SustainedAttack } from './sim/capabilities/sustained-attack.js';
import { UnitBreathAttack } from './sim/capabilities/unit-breath-attack.js';
import { UnitChainAttack } from './sim/capabilities/unit-chain-attack.js';
import { HeroPassive } from './sim/capabilities/hero-passive.js';
import { UnitSpinAttack } from './sim/capabilities/unit-spin-attack.js';
import { ForwardCannon } from './sim/capabilities/forward-cannon.js';
import { CampaignDefense } from './sim/campaign-defense.js';
import { BlackCannon } from './sim/black-cannon.js';
import { CannonRider } from './sim/capabilities/cannon-rider.js';
import { CampaignUpgrades } from './sim/campaign-upgrades.js';
import { UpgradeExtraShot } from './sim/capabilities/upgrade-extra-shot.js';
import { UpgradeExtraSoldiers } from './sim/capabilities/upgrade-extra-soldiers.js';
import { ConstructionRules } from './sim/construction-rules.js';
import { LaunchImpactRules } from './definitions/launch-impact-rules.js';
import { fruitProjectilePosition } from './definitions/fruit-hero-trajectory.js';
import { RoomTransport } from './net/rtc-transport.js';
import { ONLINE_GAME_CODE, OnlineMatchSearch, OnlineQueuePresence } from './net/online-match.js';
import { RecoveryTelemetry } from './diagnostics/recovery-telemetry.js';
import { recordRecovery } from './diagnostics/recovery-flight-recorder.js';
import { ConnectionSideUtil } from './net/lobby-codec.js';
import { CloneUtil, HashUtil, MapGeneration } from './sim/map-generation.js';
import { AttackPresentationDefinition } from './definitions/attack-presentation.js';
import { BuildingDefinition } from './definitions/buildings.js';
import { GRAIN_SIZE, GRAIN_SPRITE_BASE_SCALE, UNIT_RENDER_RADIUS_SCALE } from './units/baseline.js';
import {
    GRAIN_FACE_IDS,
    UnitDefinition,
    UnitFactionPalette,
    UnitVisualDefinition,
} from './definitions/units.js';
import { MapGeometry } from './sim/map-geometry.js';
import { CAPTURE_RADIUS, LANE_CONTROL_POINTS } from './definitions/combat-rules.js';
import { PerformanceTelemetry } from './diagnostics/performance-telemetry.js';
import { VIEW_H, VIEW_W, VISION_CELL } from './definitions/world-rules.js';
import { WorldContext } from './sim/world-context.js';
import {
    InteractionGeometry,
    NavigationGoal,
    TerrainNavigation,
    UnitMotion,
} from './sim/navigation.js';
import { HeroGrowth } from './sim/hero-growth.js';
import { CombatFxLook } from './render/combat-fx.js';
import { NumberLook } from './render/number-look.js';
import { SiegeLook } from './render/siege-look.js';
import { BLACK_FOG_LOOK, BlackFogLook } from './render/black-fog-look.js';
import { UnitMotionLook } from './render/unit-motion-look.js';
import { drawUnitHealthBar, UnitHealthLook } from './render/unit-health-look.js';
import { HudOccupancy } from './render/hud-occupancy.js';
import { clampViewZoom, DEFAULT_LIVE_ZOOM, formatViewZoom } from './render/view-zoom.js';
import {
    BattlefieldProjection,
    TerrainSurfaceAtlas,
    TerrainSurfaceProjection,
} from './sim/terrain.js';
import { BACKGROUND_TICK_PULSE_MS } from './core/session-timing.js';
import { RenderStateStore } from './render/render-state-store.js';
import { BuildingArt } from './render/building-art.js';
import {
    createPresentationView,
    EffectObjectFactory,
    FloatingTextPresentationDefinition,
} from './render/presentation-effects.js';
import { GRAIN_SPRITES } from './render/grain-sprite-registry.js';
import { PaintedShells } from './render/painted-shells.js';
import { heroBasicAttackElapsedMs } from './render/hero-basic-motion.js';
import { HERO_DASH_GHOSTS, heroDashAction } from './render/hero-dash-look.js';
import { LaunchImpactArt } from './render/launch-impact-art.js';
import { DEAD_UNIT_LOOK, DeadUnitLook } from './render/dead-unit-look.js';
import { BLIGHT_LOOK, BlightFieldLook, BlightLook } from './render/blight-look.js';
import { BlightField } from './sim/blight-field.js';
import { GinkgoLook } from './render/ginkgo-look.js';
import { BowlingLook } from './render/bowling-look.js';
import { PlumLook } from './render/plum-look.js';
import { mapLookFor } from './render/map-look.js';
import {
    CONFIG,
    FP,
    LAUNCH_HOLD_ARM_MS,
    LAUNCH_HOLD_DRAG_PX,
    STATE_PUBLISH_HZ,
    STATE_PUBLISH_INTERVAL_MS,
    setNetcodeMode,
} from './core/config.js';
import { BUILD_META } from './core/build-info.js';
import { PRODUCT_VERSION } from './core/product-version.js';
import { RallyBoot, RallyBootMarks, RallyGamekit } from './core/gamekit.js';
import { RallyUsageMetrics } from './session/usage-metrics.js';
import { LaunchScreens } from './ui/launch-screens.js';
import { CompactHud } from './ui/compact-hud.js';
import { BattleFtue, chargeFeedback } from './ui/battle-ftue.js';
import { createShowcaseHost } from './ui/showcase-host.js';
import { DeckEditor } from './ui/deck-editor.js';
import { CampaignDeck } from './ui/campaign-deck.js';
import { CampaignUpgradeSheet } from './ui/campaign-upgrades.js';
import { loadPlayerSave, openPlayerSaves, updatePlayerSave } from './ui/player-saves.js';
import { CampaignProgress } from './ui/campaign-progress.js';
import { Roster, clearRecord } from './ui/roster.js';
import { CampaignPresentation, mapAlerts } from './ui/campaign-presentation.js';
import { grainPortrait } from './ui/grain-portrait.js';
import { readDevQuery } from './ui/dev-query.js';
import { CampaignActs } from './ui/campaign-acts.js';
import { AudioSystem } from './audio/audio-system.js';
import { MusicPlayer } from './audio/music.js';
const {
    VisionField,
    VisionMap,
    insetPolygonTowardCenter,
    pointInSimplePolygon,
    polylineToRibbonPolygon,
    triangulatePolygon,
} = RallyGamekit;

/* =========================
   5. WebGL renderer + fog
   ========================= */

// Renderer-only reuse helpers. They never enter StrategySim/checksum/export/recovery.
// The goal is to remove short-lived allocations from 60 fps geometry/VFX, 20 Hz render targets, and 10 Hz full snapshots.
class ReusableFloat32Buffer {
    constructor(initialCapacity = 65536) {
        let cap = 1;
        while (cap < initialCapacity) cap <<= 1;
        this.data = new Float32Array(cap);
        this.length = 0;
        this.grows = 0;
    }
    reset() {
        this.length = 0;
    }
    ensure(extra) {
        const need = this.length + extra;
        if (need <= this.data.length) return;
        let cap = this.data.length || 1;
        while (cap < need) cap <<= 1;
        const next = new Float32Array(cap);
        next.set(this.data.subarray(0, this.length));
        this.data = next;
        this.grows++;
    }
    push5(a, b, c, d, e) {
        this.ensure(5);
        const i = this.length,
            v = this.data;
        v[i] = a;
        v[i + 1] = b;
        v[i + 2] = c;
        v[i + 3] = d;
        v[i + 4] = e;
        this.length = i + 5;
    }
    push7(a, b, c, d, e, f, g) {
        this.ensure(7);
        const i = this.length,
            v = this.data;
        v[i] = a;
        v[i + 1] = b;
        v[i + 2] = c;
        v[i + 3] = d;
        v[i + 4] = e;
        v[i + 5] = f;
        v[i + 6] = g;
        this.length = i + 7;
    }
    view() {
        return this.data.subarray(0, this.length);
    }
}

/* Developer architecture contract:
   Perspective ownership: domain policy/query/presentation helpers belong to cohesive
   owner classes and consumers call Owner.method() directly. Definition data and its
   interpretation stay with the Definition owner. Do not expose this developer-only
   architecture contract in player-facing help UI. */
/* Error ownership invariant:
   window.__RALLY_GLOBAL_ERROR_HANDLER__ / __RALLY_PRESENT_FATAL__ is the single global
   error presentation sink. window error, unhandled rejection, simulation, renderer,
   presentation-contract and watchdog diagnostics all converge there. Domain owners may
   enrich context but must not install competing global error handlers or fatal overlays. */
/* Global diagnostic contract:
   Only concrete failures reach the fatal UI:
   - window error
   - unhandled promise rejection
   - simulation fatal catch
   - renderer fatal catch
   Heuristic "nothing happened for N seconds" presentation errors are forbidden. */
class DiagnosticPresentation {
    static journal = new RallyGamekit.DiagnosticRing({ capacity: 20, release: BUILD_META.id });
    static presentFatalDiagnostic(diag) {
        this.journal.report(new Error(diag.message || diag.kind), {
            kind: diag.kind || 'fatal',
            fatal: true,
            origin: diag.stage || 'game',
        });
        diag = {
            ...diag,
            build: BUILD_META.id,
            buildMetadata: BUILD_META.snapshot(),
            gamekitDiagnostic: this.journal.snapshot(),
        };
        const sink = window.__RALLY_PRESENT_FATAL__;
        if (typeof sink === 'function') {
            sink(diag);
            return;
        }
        window.__RALLY_FATAL_DIAGNOSTIC__ = diag;
        console.error('[쌀콩팡!] diagnostic bootstrap unavailable', diag);
    }
}

// ============================================================
// Unit Visual Registry — species-specific composition boundary.
// IS-A UnitVisual. Shared pipeline is HAS-A. Runtime state remains CAN-BE.
// ============================================================
class GeometryTemplateCache {
    constructor() {
        this.regular = new Map();
        this.outline = new Map();
        this.petals = new Map();
    }
    regularPolygon(n = 10, rot = 0) {
        n = Math.max(3, n | 0);
        const key = n + '|' + Number(rot).toFixed(6);
        let pts = this.regular.get(key);
        if (pts) return pts;
        pts = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
            const a = rot + (i / n) * Math.PI * 2;
            pts[i * 2] = Math.cos(a);
            pts[i * 2 + 1] = Math.sin(a);
        }
        this.regular.set(key, pts);
        return pts;
    }
    outlineCircle(segments = 56) {
        segments = Math.max(3, segments | 0);
        let pts = this.outline.get(segments);
        if (pts) return pts;
        pts = new Float32Array(segments * 2);
        for (let i = 0; i < segments; i++) {
            const a = (i / segments) * Math.PI * 2;
            pts[i * 2] = Math.cos(a);
            pts[i * 2 + 1] = Math.sin(a);
        }
        this.outline.set(segments, pts);
        return pts;
    }
    petalRing(count = 6, rot = 0) {
        count = Math.max(1, count | 0);
        const key = count + '|' + Number(rot).toFixed(6);
        let pts = this.petals.get(key);
        if (pts) return pts;
        pts = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) {
            const a = rot + (i / count) * Math.PI * 2;
            pts[i * 2] = Math.cos(a);
            pts[i * 2 + 1] = Math.sin(a);
        }
        this.petals.set(key, pts);
        return pts;
    }
}
const SHARED_GEOMETRY_TEMPLATES = new GeometryTemplateCache();
// Baked ownership colors keep one batchable footprint per soldier. Angular enemy plates
// remain recognizable at the same zoom as rounded friendly plates, with a dark edge on bright ground.
function buildGrainTeamRing(relation) {
    const segments = 16;
    const palette = UnitFactionPalette.get(relation);
    // The outline is part of the footprint geometry, so both project at the same scale.
    const bandRadii = [0.88, 0.94, 1.06, 1.12];
    const vertices = [];
    const indices = [];
    const stride = 11;
    const vertex = (x, y, color, alpha) =>
        vertices.push(x, y, color[0], color[1], color[2], alpha, 0, 0, 0, 0, 0);
    const outlineCount = segments * bandRadii.length;
    vertex(0, 0, palette.body, 0.38);
    for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        const cx = Math.cos(angle),
            cy = Math.sin(angle);
        const scale = relation === 'enemy' ? 1 / (Math.abs(cx) + Math.abs(cy)) : 1;
        const x = cx * scale,
            y = cy * scale;
        const next = (i + 1) % segments;
        vertex(x, y, palette.body, 0.38);
        indices.push(0, i + 1, next + 1);
    }
    const strokeStart = segments + 1;
    for (let i = 0; i < segments; i++) {
        const point = (i + 1) * stride;
        const x = vertices[point],
            y = vertices[point + 1];
        bandRadii.forEach((radius, band) => {
            const edge = band === 0 || band === bandRadii.length - 1;
            vertex(x * radius, y * radius, edge ? palette.dark : palette.body, 1);
        });
        const a = i * bandRadii.length + strokeStart;
        const b = (((i + 1) * bandRadii.length) % outlineCount) + strokeStart;
        for (let band = 0; band < bandRadii.length - 1; band++)
            indices.push(a + band, b + band, b + band + 1, a + band, b + band + 1, a + band + 1);
    }
    return {
        vertices: new Float32Array(vertices),
        indices: new Uint16Array(indices),
        strideFloats: stride,
        partCount: 1,
        morphCount: 0,
    };
}
// Depth gap between consecutive grains in painter order: a few 24-bit depth steps, so 500 grains shift terrain occlusion by ~2e-4.
const GRAIN_DEPTH_RANK_STEP = 4e-7;
// Bound presentation-only retention while avoiding churn when the camera crosses a unit.
const GRAIN_ACTOR_RETENTION_MS = 2000;
const GRAIN_ACTOR_HIDDEN_LIMIT = 512;
// The spin ring's stages (UnitSpinAttack.phases), filled per unit as the rings are drawn.
const SPIN_RING_STAGES = {};

class RenderPassProfiler {
    constructor() {
        this.names = [
            'prepare',
            'device-begin',
            'ground',
            'shadow',
            'world',
            'overlay',
            'ui-fx',
            'camera-compose',
            'minimap',
        ];
        this.current = Object.create(null);
        this.ewma = Object.create(null);
        this.max = Object.create(null);
    }
    beginFrame() {
        for (const n of this.names) this.current[n] = 0;
    }
    measure(name, fn) {
        const t = performance.now();
        try {
            return fn();
        } finally {
            const ms = performance.now() - t;
            this.current[name] = (this.current[name] || 0) + ms;
            this.ewma[name] = this.ewma[name] ? this.ewma[name] * 0.85 + ms * 0.15 : ms;
            this.max[name] = Math.max(this.max[name] || 0, ms);
        }
    }
    snapshot() {
        const out = {};
        for (const n of this.names)
            out[n] = {
                ms: this.current[n] || 0,
                ewmaMs: this.ewma[n] || 0,
                maxMs: this.max[n] || 0,
            };
        return out;
    }
}
const PROJECTILE_VISUAL_RENDER_FNS = Object.freeze({
    launchAmmo: (rdr, c) => {
        const { p, sc, screenMotion, x, y } = c;
        // Each grain flies as its own shell art, nose along the screen-space flight direction.
        const record = rdr.launchAmmoRecord(p.payload?.type);
        if (!record) return;
        let dx = screenMotion?.valid ? screenMotion.dx : 1,
            dy = screenMotion?.valid ? screenMotion.dy : 0;
        // A shell that flies as the soldier itself (sprite.shell.flight 'soldier'): head first, at its
        // standing size.
        if (record.shell?.flight === 'soldier') {
            if (rdr.frame.length) {
                rdr.flushVectorMesh('frame-to-vector-switch');
                rdr.flush(rdr.frame, true);
                rdr.begin();
            }
            const C = rdr.vectorContext;
            C.depthTest = true;
            C.depthWrite = false;
            record.renderer.drawFlight(
                x,
                y,
                dx,
                dy,
                rdr.grainSpriteScale(p.payload.type),
                rdr.isFriendlySide(p.side),
                rdr._renderDepth ?? 0,
            );
        } else {
            if (
                record.shell?.aimFallback &&
                !screenMotion?.valid &&
                Number.isFinite(p.lockedAimX) &&
                Number.isFinite(p.lockedAimY)
            ) {
                const target = rdr.worldToPx(rdr.viewX(p.lockedAimX), rdr.viewY(p.lockedAimY));
                dx = target[0] - x;
                dy = target[1] - y;
            }
            const length = Math.max(30, 58 * sc);
            const { angle, scaleX, scaleY } = rdr.launchShellVisualPose(p, Math.atan2(dy, dx));
            // A black potato (the black cannon's seed) flies as the potato shell under the black paint.
            if (p.payload.rootsAs) rdr.paintedShells.paint = BLIGHT_LOOK.black;
            rdr.drawVectorBillboard(record, x, y, angle, length / 200, {
                scaleX,
                scaleY,
                depthTest: !!record.shell?.depthTest,
            });
            rdr.paintedShells.paint = null;
        }
        rdr.circle(
            x,
            y,
            Math.max(2, 3 * sc),
            rdr.factionRelation(p.side) === 'friendly' ? [0.3, 0.55, 1, 1] : [1, 0.36, 0.32, 1],
            8,
        );
    },
});
function attackCounterDots(count, required) {
    return '●'.repeat(count) + '○'.repeat(required - count);
}

function fruitShotsAt(attack, tick) {
    if (!attack) return [];
    return attack.projectiles.filter((shot) => tick >= shot.startTick && tick < shot.endTick);
}
const THORN_TRAIL_COLOR = Object.freeze([151 / 255, 93 / 255, 43 / 255, 1]);
const THORN_IMPACT_COLOR = Object.freeze([225 / 255, 157 / 255, 65 / 255, 1]);
const BUILDING_VISUAL_RENDER_FNS = Object.freeze({
    base: (renderer, { b }) => renderer.buildingArt.draw(b, renderer.cannonArtOptions(b)),
    outpost: (renderer, { b }) =>
        renderer.drawStickyWrap(b, renderer.buildingArt.draw(b, renderer.cannonArtOptions(b))),
    'forward-cannon': (renderer, { b }) =>
        renderer.buildingArt.draw(b, renderer.cannonArtOptions(b)),
    'spore-sac': (renderer, { b }) => renderer.drawSporeSac(b),
    'blight-root': (renderer, { b }) => renderer.drawBlightRoot(b),
});
class TerrainPresentation {
    static colors = Object.freeze({
        lowGround: Object.freeze([0.69, 0.81, 0.63, 1]),
        highGround: Object.freeze([0.64, 0.72, 0.47, 1]),
        rampLow: Object.freeze([0.66, 0.62, 0.42, 1]),
        rampHigh: Object.freeze([0.69, 0.69, 0.44, 1]),
    });
    static css(color) {
        return `rgba(${Math.round(color[0] * 255)},${Math.round(color[1] * 255)},${Math.round(color[2] * 255)},${color[3] ?? 1})`;
    }
    static fillPlanarGround(c, w, h) {
        c.fillStyle = this.css(this.colors.lowGround);
        c.fillRect(0, 0, w, h);
    }
    static riverSurfaceCache = new WeakMap();
    static riverSurfaceMesh(map, atlas) {
        let mesh = this.riverSurfaceCache.get(atlas);
        if (mesh) return mesh;
        mesh = [];
        {
            const terrain = MapGeneration.mapTerrainDescriptor(map),
                sources = [];
            const add = (poly) => {
                if (poly?.length >= 3) sources.push(poly);
            };
            if (terrain.riverPolygon?.length >= 3) add(terrain.riverPolygon);
            else if (terrain.riverPath?.length > 1)
                add(polylineToRibbonPolygon(terrain.riverPath, terrain.riverHalfWidth));
            for (const poly of terrain.riverBranchPolygons || []) add(poly);
            if (!terrain.riverBranchPolygons?.length)
                for (const path of terrain.riverBranches || [])
                    if (path.length > 1)
                        add(polylineToRibbonPolygon(path, terrain.riverHalfWidth * 0.72));
            const floors = (atlas.renderSurfaceMesh || atlas.surfaceMesh).filter((p) => {
                if (p.kind !== 'plateau' || p.level > 0) return false;
                const layer = atlas.layers.find((l) => l.id === p.id);
                return !layer || p.level <= (layer.parent?.level ?? 0);
            });
            for (const source of sources)
                for (const [poly, color] of [
                    [source, [0.1, 0.31, 0.39, 0.6]],
                    [insetPolygonTowardCenter(source, 0.12), [0.2, 0.52, 0.64, 0.44]],
                ]) {
                    const triangles = triangulatePolygon(poly).triangles;
                    for (const floor of floors)
                        for (const indices of floor.triangles) {
                            const clip = indices.map((i) => ({
                                x: floor.vertices[i].x,
                                y: floor.vertices[i].z,
                            }));
                            if (NavigationGoal.cross(clip[0], clip[1], clip[2]) < 0) clip.reverse();
                            for (const tri of triangles) {
                                const points = NavigationGoal.clipPolygon(
                                    tri.map((i) => poly[i]),
                                    clip,
                                );
                                for (let i = 1; i < points.length - 1; i++) {
                                    const tri = [points[0], points[i], points[i + 1]],
                                        x = tri.reduce((s, p) => s + p.x, 0) / 3,
                                        y = tri.reduce((s, p) => s + p.y, 0) / 3;
                                    if (
                                        atlas.levelAt(x, y) !== floor.level ||
                                        !TerrainQuery.at(map, x, y, atlas).river
                                    )
                                        continue;
                                    mesh.push({
                                        color,
                                        vertices: tri.map((p) => ({
                                            x: p.x,
                                            y: TerrainSurfaceAtlas.elevationForLevel(floor.level),
                                            z: p.y,
                                            groundY: 0,
                                        })),
                                    });
                                }
                            }
                        }
                }
        }
        this.riverSurfaceCache.set(atlas, mesh);
        return mesh;
    }
    // The depth of the terrain's surfaces (raised and sunken ground, ramps, bridge decks), so a hill hides what
    // stands behind it. Their colours are the map look's: its ground mesh (render/map-look.js) paints the tops,
    // floors, walls, ramps, water and bridges.
    static drawSurfaceDepth(r) {
        const atlas = r.world.terrain.surfaces;
        if (!atlas.layers.length && !atlas.bridges.length) return;
        const surface = r.visibleTerrain(),
            depth = surface.depth;
        if (!depth.length) {
            const previous = r._renderDepth;
            // Depth follows authored order. Fog retains the spatial index's traversal order.
            for (const tri of surface.visible.slice().sort((a, b) => a.order - b.order)) {
                const patch = tri.patch,
                    bridge = patch.bridge ? atlas.bridges.find((b) => b.id === patch.id) : null,
                    deckDepth = bridge ? r.bridgeDepth(bridge) : null;
                for (const v of tri.vertices) {
                    const p = r.projectRenderWorldPosition(v, surface.point);
                    r.setRenderDepth(deckDepth ?? p.depth);
                    depth.push7(p.x, p.y, r._renderDepth, 0, 0, 0, 0);
                }
            }
            r.setRenderDepth(previous);
        }
        r.flush(depth);
    }
    static drawSurfaceMini(c, map, pt, scale) {
        const atlas = TerrainSurfaceAtlas.fromMap(map);
        if (!atlas.layers.length) return;
        const fill = (points, color) => {
            c.fillStyle = color;
            c.beginPath();
            for (let i = 0; i < points.length; i++) {
                const p = pt(points[i]);
                if (i) c.lineTo(...p);
                else c.moveTo(...p);
            }
            c.closePath();
            c.fill();
        };
        for (const layer of atlas.layers
            .slice()
            .sort((a, b) => Math.abs(b.area) - Math.abs(a.area)))
            fill(
                layer.renderTopPoints || layer.topPoints,
                this.css(layer.level === 0 ? this.colors.lowGround : this.colors.highGround),
            );
        for (const ramp of atlas.ramps) {
            const a = pt(TerrainSurfaceAtlas.lerp(ramp.lowA, ramp.lowB, 0.5)),
                b = pt(TerrainSurfaceAtlas.lerp(ramp.highA, ramp.highB, 0.5));
            const gradient = c.createLinearGradient(...a, ...b);
            gradient.addColorStop(0, this.css(this.colors.rampLow));
            gradient.addColorStop(1, this.css(this.colors.rampHigh));
            fill(ramp.points, gradient);
        }
        c.strokeStyle = '#47573b';
        c.lineWidth = Math.max(0.75, 5 * scale);
        for (const f of atlas.renderFaces || atlas.faces) {
            const a = pt(f.a),
                b = pt(f.b);
            c.beginPath();
            c.moveTo(...a);
            c.lineTo(...b);
            c.stroke();
        }
    }
    static miniRiverCache = new WeakMap();
    static drawMiniBridges(c, terrain, pt, style) {
        const origin = pt({ x: 0, y: 0 }),
            xAxis = pt({ x: 1, y: 0 }),
            yAxis = pt({ x: 0, y: 1 });
        const sx = Math.hypot(xAxis[0] - origin[0], xAxis[1] - origin[1]),
            sy = Math.hypot(yAxis[0] - origin[0], yAxis[1] - origin[1]);
        const orientation = Math.atan2(xAxis[1] - origin[1], xAxis[0] - origin[0]);
        for (const br of terrain.bridges || []) {
            const q = pt(br),
                hl = (br.halfLength || 80) * sx,
                hw = (br.halfWidth || 30) * sy;
            c.save();
            c.translate(...q);
            c.rotate((Number(br.angle) || 0) + orientation);
            c.fillStyle = style.fill;
            c.strokeStyle = style.stroke;
            c.lineWidth = style.lineWidth;
            c.fillRect(-hl, -hw, hl * 2, hw * 2);
            c.strokeRect(-hl, -hw, hl * 2, hw * 2);
            c.restore();
        }
    }
    static drawMini(
        c,
        map,
        pt,
        scale,
        bridgeStyle = {
            fill: '#9a7a47',
            stroke: '#d2b477',
            lineWidth: Math.max(0.8, c.canvas.width * 0.0022),
        },
    ) {
        this.drawSurfaceMini(c, map, pt, scale);
        const atlas = TerrainSurfaceAtlas.fromMap(map),
            mesh = this.riverSurfaceMesh(map, atlas);
        if (mesh.length) {
            let cache = this.miniRiverCache.get(atlas);
            if (!cache) this.miniRiverCache.set(atlas, (cache = new Map()));
            const origin = pt({ x: 0, y: 0 }),
                extent = pt({ x: atlas.width, y: atlas.height }),
                key = [c.canvas.width, c.canvas.height, ...origin, ...extent, scale].join(':');
            let image = cache.get(key);
            if (!image) {
                image = document.createElement('canvas');
                image.width = c.canvas.width;
                image.height = c.canvas.height;
                const water = image.getContext('2d');
                for (const tri of mesh) {
                    water.fillStyle = this.css(tri.color);
                    water.beginPath();
                    for (let i = 0; i < tri.vertices.length; i++) {
                        const v = tri.vertices[i],
                            p = pt({ x: v.x, y: v.z });
                        if (i) water.lineTo(...p);
                        else water.moveTo(...p);
                    }
                    water.closePath();
                    water.fill();
                }
                if (cache.size >= 4) cache.delete(cache.keys().next().value);
                cache.set(key, image);
            }
            c.drawImage(image, 0, 0);
        }
        const terrain = map?.terrain || {};
        for (const road of terrain.roads || []) {
            const p = road.points.map(pt);
            if (!p.length) continue;
            c.lineCap = 'round';
            c.lineJoin = 'round';
            c.lineWidth = Math.max(1, road.width * scale);
            c.strokeStyle = '#94896988';
            c.beginPath();
            c.moveTo(...p[0]);
            for (let i = 1; i < p.length; i++) c.lineTo(...p[i]);
            c.stroke();
        }
        for (const b of terrain.blockers || []) {
            const p = b.points.map(pt);
            if (p.length < 3) continue;
            c.fillStyle = b.kind === 'roots' ? '#615b38' : '#4e5c4b';
            c.strokeStyle = '#9aa884';
            c.lineWidth = Math.max(0.7, scale * 10);
            c.beginPath();
            c.moveTo(...p[0]);
            for (let i = 1; i < p.length; i++) c.lineTo(...p[i]);
            c.closePath();
            c.fill();
            c.stroke();
        }
        this.drawMiniBridges(c, terrain, pt, bridgeStyle);
    }
    static drawBarrier(r, b) {
        if (!r.isFriendlySide(b.side) && !r.visibleRaw(b.x, b.y)) return;
        const [x, y] = r.worldToPx(r.viewX(b.x), r.viewY(b.y)),
            rad = BuildingDefinition.get(b.type).size * r.sc();
        r.circle(x, y + rad * 0.18, rad, [0.15, 0.18, 0.12, 0.27], 12);
        r.circle(x, y, rad * 0.95, [0.29, 0.25, 0.16, 1], 10);
        for (let i = -1; i <= 1; i++) {
            const yy = y + i * rad * 0.4;
            r.line(
                x - rad * 0.77,
                yy + rad * 0.24,
                x + rad * 0.77,
                yy - rad * 0.24,
                rad * 0.31,
                [0.6, 0.48, 0.27, 1],
            );
            r.line(
                x - rad * 0.73,
                yy + rad * 0.18,
                x + rad * 0.73,
                yy - rad * 0.3,
                rad * 0.075,
                [0.8, 0.68, 0.42, 1],
            );
        }
        r.line(
            x - rad * 0.25,
            y - rad * 0.78,
            x + rad * 0.32,
            y + rad * 0.78,
            rad * 0.16,
            [0.36, 0.43, 0.23, 1],
        );
        r.circle(x - rad * 0.56, y - rad * 0.37, rad * 0.19, [0.53, 0.6, 0.32, 1], 5);
        if (b.hitFlash > 0) r.circle(x, y, rad * 0.86, [1, 0.8, 0.4, 0.18], 10);
    }
}

// The side vision fields painted again for the fog alone, on the terrain's vision raster widened by `pad` of flat
// open ground on every side: a sight circle that crosses the map's edge goes on over the scenery outside. Combat,
// AI and entity visibility never read these; they keep the fields on the terrain's own raster.
class OutsideFogVision {
    constructor(terrainMap, pad) {
        const cell = terrainMap.cellSize,
            cells = pad / cell,
            cols = terrainMap.cols + cells * 2,
            rows = terrainMap.rows + cells * 2,
            level = new Int8Array(cols * rows),
            blocked = new Uint8Array(cols * rows);
        for (let row = 0; row < terrainMap.rows; row++) {
            const from = row * terrainMap.cols,
                to = (row + cells) * cols + cells;
            level.set(terrainMap.level.subarray(from, from + terrainMap.cols), to);
            blocked.set(terrainMap.blocked.subarray(from, from + terrainMap.cols), to);
        }
        this.terrainMap = terrainMap;
        this.pad = pad;
        const map = new VisionMap({
            width: cols * cell,
            height: rows * cell,
            cellSize: cell,
            level,
            blocked,
        });
        this.fields = [new VisionField(map), new VisionField(map)];
        // VisibilityPolicy.observe names observers in map coordinates.
        this.observers = this.fields.map((field) => ({
            observe: (id, x, y, radius, observerLevel, xray) =>
                field.observe(id, x + pad, y + pad, radius, observerLevel, xray),
        }));
    }
    update(state) {
        for (const side of [0, 1]) {
            this.fields[side].begin();
            VisibilityPolicy.observe(this.observers[side], state, side);
            this.fields[side].end();
        }
    }
}

// Fog visibility sampled on a grid of `step` over the map and `pad` beyond each of its edges.
class FogVisibilityGrid {
    constructor(renderer, step, pad) {
        this.atlas = renderer.world.terrain.surfaces;
        this.width = renderer.world.width;
        this.height = renderer.world.height;
        this.step = step;
        this.pad = pad;
        const spanX = this.width + pad * 2,
            spanY = this.height + pad * 2;
        this.w = Math.max(2, Math.ceil(spanX / step) + 1);
        this.h = Math.max(2, Math.ceil(spanY / step) + 1);
        this.x = Float64Array.from({ length: this.w }, (_, i) => (i / (this.w - 1)) * spanX - pad);
        this.y = Float64Array.from({ length: this.h }, (_, j) => (j / (this.h - 1)) * spanY - pad);
        this.ceilings = new Float64Array(this.w * this.h);
        // What an unseen grid point's mask holds: 0 (full fog) on the map, the map look's thinner fog beyond it.
        this.unseen = Uint8Array.from(this.ceilings, (_, k) =>
            renderer.mapLook.unseenFogMask(this.x[k % this.w], this.y[Math.floor(k / this.w)]),
        );
        this.groundLevels = null;
        this.guestGroundLevels = null;
        this.masks = new Map();
        this.groundMasks = new Map();
        this.generation = 0;
    }
    sameGeometry(renderer, step, pad) {
        return (
            this.atlas === renderer.world.terrain.surfaces &&
            this.width === renderer.world.width &&
            this.height === renderer.world.height &&
            this.step === step &&
            this.pad === pad
        );
    }
    update(renderer) {
        const sides = renderer.replayVisionSides(),
            sideKey = sides.join(','),
            fields = renderer.fogFields(this.pad);
        const revisionKey = sides.map((side) => fields[side]?.revision ?? -1).join(',');
        if (
            this.snapshot === renderer.snapshot &&
            this.tick === renderer.snapshot.tick &&
            this.revisionKey === revisionKey &&
            this.sideKey === sideKey &&
            this.observer === renderer.replayObserverAll
        )
            return this;
        this.snapshot = renderer.snapshot;
        this.tick = renderer.snapshot.tick;
        this.revisionKey = revisionKey;
        this.fields = fields;
        this.sideKey = sideKey;
        this.sides = sides;
        this.observer = renderer.replayObserverAll;
        // Published mask arrays remain immutable while the GPU transition retains them.
        this.masks.clear();
        this.groundMasks.clear();
        this.generation++;
        for (let j = 0; j < this.h; j++)
            for (let i = 0; i < this.w; i++)
                this.ceilings[j * this.w + i] = this.ceilingAt(this.x[i], this.y[j]);
        return this;
    }
    ceilingAt(x, y) {
        if (this.observer) return Infinity;
        let best = -Infinity;
        for (const side of this.sides)
            best = Math.max(
                best,
                this.fields[side]?.ceilingAt(x + this.pad, y + this.pad) ?? -Infinity,
            );
        return best;
    }
    atLevel(level) {
        let mask = this.masks.get(level);
        if (mask) return mask;
        // Fill the published mask directly, without an iterable copy of the grid per level.
        const { ceilings, unseen } = this;
        mask = new Uint8Array(ceilings.length);
        for (let k = 0; k < mask.length; k++) mask[k] = ceilings[k] >= level ? 255 : unseen[k];
        this.masks.set(level, mask);
        return mask;
    }
    atGround(renderer) {
        const role = renderer.orientationRole();
        let mask = this.groundMasks.get(role);
        if (mask) return mask;
        if (!this.groundLevels)
            this.groundLevels = Float64Array.from(this.ceilings, (_, k) =>
                this.atlas.levelAt(this.x[k % this.w], this.y[Math.floor(k / this.w)]),
            );
        mask = new Uint8Array(this.w * this.h);
        if (role !== 'guest')
            for (let k = 0; k < mask.length; k++)
                mask[k] = this.ceilings[k] >= this.groundLevels[k] ? 255 : 0;
        else {
            if (!this.guestGroundLevels) this.guestGroundLevels = new Float64Array(mask.length);
            const buildLevels = !this.guestLevelsReady;
            for (let j = 0; j < this.h; j++)
                for (let i = 0; i < this.w; i++) {
                    const k = j * this.w + i,
                        ri = this.w - 1 - i,
                        rj = this.h - 1 - j,
                        rk = rj * this.w + ri,
                        x = renderer.viewX(this.x[i]),
                        y = renderer.viewY(this.y[j]);
                    // Keep the old reflected-coordinate arithmetic at exact geometry boundaries.
                    const canonical = x === this.x[ri] && y === this.y[rj];
                    if (buildLevels)
                        this.guestGroundLevels[k] = canonical
                            ? this.groundLevels[rk]
                            : this.atlas.levelAt(x, y);
                    const ceiling = canonical ? this.ceilings[rk] : this.ceilingAt(x, y);
                    mask[k] = ceiling >= this.guestGroundLevels[k] ? 255 : 0;
                }
            this.guestLevelsReady = true;
        }
        this.groundMasks.set(role, mask);
        return mask;
    }
}

const FOG_COLOR = Object.freeze({
    live: Object.freeze([0.025, 0.045, 0.048, 0.88]),
    replay: Object.freeze([0.008, 0.012, 0.018, 0.96]),
});
// A declared unit's body flashes white for this long when struck (drawn over its own colours).
// World distance over which a lowered lob (sprite `lobShot.lower`) eases back to its sim path.
const LOB_LOWER_BLEND = 60;
const PELLET_NUDGE_GAP_MS = 240,
    PELLET_NUDGE_STRENGTH = 0.45;
const GRAIN_HIT_FLASH_MS = 60,
    GRAIN_HIT_FLASH = Object.freeze({
        alpha: 1,
        wash: Object.freeze([1, 1, 1, 1]),
        washAlpha: 0.42,
    }),
    // A pale body keeps its hat and face readable under a weaker wash.
    GRAIN_HIT_FLASH_PALE = Object.freeze({ ...GRAIN_HIT_FLASH, washAlpha: 0.3 }),
    // Unit size from which a body is too large to flash (see motionHit).
    LARGE_BODY_SIZE = 18,
    // The sprite scale the combat effect sizes were authored at: scale / this = one effect unit in pixels.
    MOTION_FX_ART_SCALE = 0.18;

// The colours of the cannons' smoke, dust and pieces.
const SIEGE_SMOKE = Object.freeze([0.52, 0.5, 0.46, 1]),
    SIEGE_SMOKE_PALE = Object.freeze([0.87, 0.84, 0.77, 1]),
    SIEGE_DUST = Object.freeze([0.82, 0.74, 0.55, 1]),
    SIEGE_EARTH = Object.freeze([0.6, 0.47, 0.28, 1]),
    SIEGE_SOIL = Object.freeze([0.66, 0.5, 0.29, 1]),
    SIEGE_SAND = Object.freeze([0.93, 0.85, 0.64, 1]),
    SIEGE_STONE = Object.freeze([0.74, 0.68, 0.57, 1]),
    SIEGE_WOOD = Object.freeze([0.58, 0.42, 0.24, 1]);

const MORTAR_COUNTER_HEIGHT = 12;

class GLRenderer {
    // How much depth the rows of one bridge deck are spread over (bridgeRowDepth).
    static BRIDGE_ROW_DEPTH = 0.002;
    static DEPTH_PROJECTION = Object.freeze({
        offset: 0.88,
        viewSpan: 1.72,
        min: -0.94,
        max: 0.94,
    });
    constructor(
        canvas,
        {
            deferLoop = false,
            showcase = false,
            fxCanvas = document.getElementById('fxCanvas'),
        } = {},
    ) {
        this.canvas = canvas;
        this.showcase = showcase;
        // HAS-A immutable topology cache. Unit positions/state stay dynamic; only reusable
        // polygon/circle/petal topology is shared across every instance and frame.
        this.geometryTemplates = SHARED_GEOMETRY_TEMPLATES;
        this.geometryTemplateHits = 0;
        this.passProfiler = new RenderPassProfiler();
        // Cached local-space body meshes for species whose body/equipment is immutable for
        // a visual state key. Movement/facing/depth remain per-entity and are applied on replay.
        this.unitBodyMeshCache = new Map();
        this.unitBodyMeshCacheHits = 0;
        this.unitBodyMeshCacheMisses = 0;

        // 전장 본 렌더는 WebGL 단일 백엔드다.
        // Canvas2D는 미니맵/텍스트/숫자/UI 전용이며 전장 fallback을 구현하지 않는다.
        this.webglAttrs = {
            alpha: false,
            antialias: true,
            stencil: true,
            depth: true,
            preserveDrawingBuffer: false,
            powerPreference: 'high-performance',
            failIfMajorPerformanceCaveat: false,
            // Allow one additional layer for face art, vector gradients, and dynamic atlas regions.
            // Unique canvases match the actual shared sprite uploads and allocation order.
            textureAtlas: {
                width: 2048,
                height: 1024,
                gutter: 1,
                layers:
                    RallyGamekit.estimateTextureAtlasLayers(
                        [
                            ...RallyGamekit.VECTOR_RENDERER_ATLAS_REGIONS,
                            ...new Set(Object.values(globalThis.RallySpriteCanvases)),
                            globalThis.RallyShellImage,
                            globalThis.RallyBlackFogImage,
                            globalThis.RallyBowlingBallImage,
                        ],
                        { width: 2048, height: 1024, gutter: 1 },
                    ) + 1,
            },
        };
        this.device = new RallyGamekit.WebGLDevice(canvas, this.webglAttrs);
        if (this.webglAttrs.textureAtlas.layers > this.device.maxArrayTextureLayers) {
            const limit = this.device.maxArrayTextureLayers;
            this.device.dispose();
            throw new Error(
                msg(
                    '게임 그래픽을 준비하려면 텍스처 레이어 {0}장이 필요하지만 이 기기는 {1}장까지 지원합니다.',
                    this.webglAttrs.textureAtlas.layers,
                    limit,
                ),
            );
        }
        this.vectorContext = new RallyGamekit.VectorContext(this.device, {
            safeAlphaRunBatching: true,
        });
        this.vectorContext.acquireMeshRenderer();
        const debugMaterials = new URLSearchParams(location.search);
        this.fieldLighting = new FieldLighting(
            this.device,
            !debugMaterials.has('debug') || debugMaterials.get('field-lighting') !== '0',
        );
        this.worldMaterials = new WorldMaterials(
            this.device,
            RallyGamekit,
            !debugMaterials.has('debug') || debugMaterials.get('materials') !== '0',
        );
        this.grainTeamRings = Object.fromEntries(
            ['friendly', 'enemy', 'neutral'].map((relation) => [
                relation,
                this.vectorContext.createMesh(buildGrainTeamRing(relation)),
            ]),
        );
        this.grainTeamRingMatrix = new Float32Array(6);
        // The blight mark (BlightLook): units being freed (unit id -> { clock }), this frame's marked grains, and
        // this frame's rings as flat numbers (x, y, rx, ry, depth, seed, freeing) noted while the team rings draw.
        this.blightArt = new BlightLook(this.vectorContext);
        this.combatFxLook = new CombatFxLook(this.vectorContext);
        // Bodies of declared units swelling for a moment before they burst (motionDeath).
        this.poppingUnits = new Map();
        this.blightFreed = new Map();
        this.blightShown = 0;
        this.blightRings = [];
        // Blighted soldiers on a muzzle this frame, as flat records (unit, x, y, half, depth, freeing).
        this.blightMounted = [];
        // The units freed on the newest freeing tick ({ tick, count }), shared by their `blightFreed` records.
        this.blightFreedTogether = null;
        this.sporeSacDisc = (x, y, radius, color) => this.circle(x, y, radius, color, 18);
        // The blight field's ground (BlightFieldLook): which state each cell was last shown in, and the ground
        // disc it draws with.
        this.blightFieldArt = new BlightFieldLook();
        this.blightFieldDisc = (x, y, radius, color) => this.groundDisc(x, y, radius, color, 8);
        this.blightFieldVisible = (x, y, radius) => this.onScreenAuth(x, y, radius);
        this.blightTimeMs = 0;
        // Healing marks of this frame (collectCreepHeals), records reused.
        this.creepHeals = [];
        this.creepHealCount = 0;
        // The silhouette paint and the eight shifted matrices of a beacon's outline (drawBeaconOutline).
        this.beaconPaint = { alpha: 0, wash: null, washAlpha: 1 };
        this.beaconMatrices = Array.from({ length: 8 }, () => [0, 0, 0, 0, 0, 0]);
        // A gathering fog's ground mark (drawFogArrivalGround): one colour record for every one.
        this.fogArrivalColor = [0, 0, 0, 0];
        this.grainFaces = new RallyGamekit.FaceOverlay(this.vectorContext, {
            faces: GRAIN_FACE_IDS,
        }); // 메시 통계가 첫 유닛 그리기 전에도 null이 아니도록 미리 만든다.
        this.vectorUnitAssetCache = new Map();
        this.buildingArt = new BuildingArt(this);
        this.siegeLook = new SiegeLook();
        this.unitHealthLook = new UnitHealthLook();
        // Per snapshot: which outposts a sticky-rice soldier holds, and each held cannon's frozen aim.
        this.stickyClingers = new Map();
        // Cannon riders sitting on a muzzle, by cannon id (CannonRider.boardedCannon).
        this.cannonRiders = new Map();
        this.snapshotUnitsById = new Map();
        this.mountedUnitIds = new Set();
        this.mountedUnitAnchors = new Map();
        this.stickyAims = new Map();
        this.stickyWrapPoses = [];
        this.spriteRenderers = {};
        this.paintedShells = null;
        // The black fog and the whisper's marks (BlackFogLook).
        this.blackFogLook = null;
        this.effectArt = {};
        this.riceBodyGroup = [];
        // One actor per grain: a shared actor re-seeked per grain rewrites its pose row and splits the instanced batch.
        this.grainActors = new Map();
        this.grainActorFrame = 0;
        this.grainBodyGroups = new Map();
        this.grainOpaqueCoverage = new Map();
        this._vectorUnitMatrix = new Float32Array(6);
        this._vectorOcclusionCoords = new Float32Array(0);
        this.gl = this.device.gl;
        this.passState = {
            depthEnabled: true,
            depthWrite: true,
            depthFunc: 'lequal',
            stencil: false,
            colorMask: [true, true, true, true],
        };
        if (!this.gl)
            throw new Error(translate('쌀콩팡! requires WebGL for battlefield rendering.'));
        this.backend = 'WebGL';
        this.canvas.dataset.rendererBackend = this.backend;

        // Render-only visibility spatial cache.
        this.visionFields = [null, null];
        // The fog's own widened fields on a map whose look shows scenery beyond the map (OutsideFogVision).
        this.outsideFogVision = null;
        this.fogVisibilityGrids = new Map();
        this.visibleUnitFrame = [];
        this.unitWorldPositions = new Map();
        // Dead units the simulation still moves (DeadUnitLook): ids drawn as corpses this frame (flying, sliding,
        // or stopped and fading), and per id the time it stopped (renderer-owned, cleared on a seek or new map).
        this.corpseIds = new Set();
        this.corpseTracks = new Map();
        this.corpseGhostPool = [];
        this.corpseFrame = 0;
        this.corpsePaint = { alpha: 1, wash: null, washAlpha: 0 };

        // High-frequency renderer pools. They are presentation-only and deliberately
        // excluded from deterministic state. Sizes are bounded to prevent hidden growth.
        this.renderState = new RenderStateStore(() => {
            const replay = ReplayPresentation.replayPlayer;
            return replay ? (replay.playing ? replay.speed : 0) : 1;
        });
        this.liveRenderTargets = false;
        this.combatFxPool = new RallyGamekit.ObjectPool(
            EffectObjectFactory.makeCombatFx,
            EffectObjectFactory.resetCombatFx,
            256,
        );
        this.floatFxPool = new RallyGamekit.ObjectPool(
            EffectObjectFactory.makeFloatFx,
            EffectObjectFactory.resetFloatFx,
            96,
        );
        this.shakeFxPool = new RallyGamekit.ObjectPool(
            EffectObjectFactory.makeShakeFx,
            EffectObjectFactory.resetShakeFx,
            16,
        );
        // Presentation-only shared hitGuard shield state. All shield sources use the same visual language.

        // Presentation timing is render-only. Full UI snapshots remain 10 Hz, while
        // registered Render State targets can be refreshed every authoritative simulation tick.
        this.perfStats = {
            frameWorkMs: 0,
            ewmaFrameWorkMs: 0,
            maxFrameWorkMs: 0,
            fps: 0,
            frames: 0,
            fpsWindowAt: performance.now(),
            lastFrameAt: performance.now(),
            frameIntervalMs: 0,
            ewmaFrameIntervalMs: 0,
            maxFrameIntervalMs: 0,
            frameIntervalWindowAt: performance.now(),
            cpuDepthSortMs: 0,
            drawCalls: 0,
            bufferUploadBytes: 0,
        };
        this.renderStage = 'init';
        this.renderEntity = null;
        this.renderFatalReported = false;
        // How this map's ground and scenery are drawn (render/map-look.js), rebuilt by syncMapLook.
        this.mapLook = mapLookFor(this, null);
        this.mapLookKey = '';
        // A debug scene may draw its map in another theme (`theme=<name>`): the renderer's choice alone, the
        // simulation and the map descriptor keep the map's own.
        this.mapThemeOverride = null;

        // Game shaders express Rally's terrain/depth/fog policy. Gamekit owns GPU resources and submission.
        const vs = `attribute vec3 a;attribute vec4 ac;uniform vec2 r;varying lowp vec4 vc;void main(){vec2 p=a.xy/r*2.0-1.0;gl_Position=vec4(p.x,-p.y,a.z,1.0);vc=ac;}`,
            fs = `precision lowp float;varying lowp vec4 vc;void main(){gl_FragColor=vc;}`,
            spriteFs = `precision lowp float;varying lowp vec4 vc;uniform lowp float alphaCutoff;void main(){if(vc.a<alphaCutoff)discard;gl_FragColor=vc;}`,
            attributes = [
                { name: 'a', size: 3, offset: 0 },
                { name: 'ac', size: 4, offset: 12 },
            ];
        this.p = this.device.createPipeline({
            vertex: vs,
            fragment: fs,
            stride: 28,
            attributes,
            uniforms: { r: '2f' },
        });
        this.spriteProgram = this.device.createPipeline({
            vertex: vs,
            fragment: spriteFs,
            stride: 28,
            attributes,
            uniforms: { r: '2f', alphaCutoff: '1f' },
        });
        this.buf = this.device.createVertexBuffer({ capacityBytes: 7 * 16384 * 4 });
        const fogVs = `attribute vec3 a;attribute vec2 uv;uniform vec2 r;uniform vec2 maskSize;varying mediump vec2 vuv;void main(){vec2 p=a.xy/r*2.0-1.0;gl_Position=vec4(p.x,-p.y,a.z,1.0);vuv=(uv*(maskSize-1.0)+0.5)/maskSize;}`,
            fogFs = `precision mediump float;varying mediump vec2 vuv;uniform sampler2D tex;uniform sampler2D previousTex;uniform float transition;uniform vec4 fog;void main(){float vis=mix(texture2D(previousTex,vuv).r,texture2D(tex,vuv).r,transition);float edge=smoothstep(.12,.88,vis);gl_FragColor=vec4(fog.rgb,fog.a*(1.0-edge));}`;
        this.fogProgram = this.device.createPipeline({
            vertex: fogVs,
            fragment: fogFs,
            stride: 20,
            attributes: [
                { name: 'a', size: 3, offset: 0 },
                { name: 'uv', size: 2, offset: 12 },
            ],
            uniforms: {
                r: '2f',
                maskSize: '2f',
                tex: '1i',
                previousTex: '1i',
                transition: '1f',
                fog: '4f',
            },
        });
        this.fogBuf = this.device.createVertexBuffer({ capacityBytes: 5 * 8192 * 4 });
        // The solid ground and its paddy atlas quads keep their authored paint order. A negative alpha
        // selects the atlas and uses the first two color lanes for UV. One packed value carries normal/material.
        this.groundMeshPipeline = this.device.createPipeline({
            vertex: `attribute vec2 a;attribute vec2 off;attribute vec4 ac;attribute highp float material;uniform highp vec2 r;uniform vec2 o;uniform vec2 ex;uniform vec2 ey;uniform float sc;uniform float depth;varying lowp vec4 vc;varying highp vec2 vuv;varying highp vec2 groundXY;varying mediump vec3 mtl;varying lowp float subjectFacing;varying mediump float paddyAngle;void main(){vec2 s=o+a.x*ex+a.y*ey+off*sc;vec2 p=s/r*2.0-1.0;gl_Position=vec4(p.x,-p.y,depth,1.0);vc=ac;vuv=ac.xy;groundXY=a;
            float m=floor(material/65536.0);
            vec2 norm=(vec2(mod(material,256.0),mod(floor(material/256.0),256.0))-127.0)/127.0;
            subjectFacing=sign(ex.x);mtl=vec3(norm*subjectFacing,m);paddyAngle=ac.z;}`,
            // GameKit uploads premultiplied canvas pixels. Convert to straight alpha for drawBatch.
            fragment: `precision mediump float;varying lowp vec4 vc;varying highp vec2 vuv;varying highp vec2 groundXY;uniform sampler2D paddyAtlas;uniform sampler2D paddyNormals;uniform float paddyRelief;uniform vec3 sceneSun;uniform float sceneCel;uniform highp float sceneMaterialTime;uniform highp vec2 r;varying mediump vec3 mtl;varying lowp float subjectFacing;varying mediump float paddyAngle;
            ${WORLD_CEL_GLSL}
            void main(){
                vec4 color=vc;
                if(vc.a<0.0){vec4 texel=texture2D(paddyAtlas,vuv);if(texel.a==0.0)discard;color=vec4(texel.rgb/texel.a,texel.a);}
                if(sceneCel>.5){
                    vec3 n=normalize(vec3(mtl.xy,sqrt(max(.10,1.0-dot(mtl.xy,mtl.xy)))));
                    color.rgb=celWorldColor(color.rgb,n,mtl.z,groundXY,sceneSun,sceneMaterialTime,subjectFacing);
                    if(vc.a<0.0 && paddyRelief>.5){
                        vec2 local=(texture2D(paddyNormals,vuv).rg*255.0-128.0)/127.0;
                        float c=cos(paddyAngle),s=sin(paddyAngle);
                        vec2 detail=mat2(c,s,-s,c)*local*subjectFacing;
                        vec3 light=normalize(sceneSun);
                        vec3 ridge=normalize(n+vec3(detail*1.82*smoothstep(.085,.275,mapScale),0.0));
                        // Continuous local light on the broad soil shapes, separate from the terrain cel bands.
                        float response=dot(ridge,light)-dot(n,light);
                        color.rgb=clamp(color.rgb*clamp(1.0+.75*response,.61,1.32),0.0,1.0);
                    }
                    if(mtl.z<6.5 || mtl.z>7.5){
                        float farMist=.052*smoothstep(.64,.98,gl_FragCoord.y/max(r.y,1.0));
                        color.rgb=mix(color.rgb,vec3(.74,.79,.66),farMist);
                    }
                } else if(sceneSun.z>0.0){
                    // Soft top-light and subtle micro-relief on the actual painted surface.
                    vec2 f=groundXY*vec2(.018,.025);
                    vec3 n=normalize(vec3(cos(f.x+sin(f.y))*.105,sin(f.y+cos(f.x))*.135,1.0));
                    float d=dot(n,normalize(sceneSun));
                    float relief=smoothstep(.30,.84,d);
                    color.rgb*=mix(vec3(.86,.90,.96),vec3(1.12,1.07,.97),relief);
                }
                gl_FragColor=color;
            }`,
            stride: GROUND_GPU_FLOATS * 4,
            attributes: [
                { name: 'a', size: 2, offset: 0 },
                { name: 'off', size: 2, offset: 8 },
                { name: 'ac', size: 4, offset: 16 },
                { name: 'material', size: 1, offset: 32 },
            ],
            uniforms: {
                r: '2f',
                o: '2f',
                ex: '2f',
                ey: '2f',
                sc: '1f',
                depth: '1f',
                paddyAtlas: '1i',
                paddyNormals: '1i',
                paddyRelief: '1f',
                mapMaterialAtlas: '1i',
                sceneTextures: '1f',
                sceneWoodAxis: '2f',
                mapScale: '1f',
                sceneSun: '3f',
                sceneCel: '1f',
                sceneMaterialTime: '1f',
            },
        });
        this.groundMeshBuffer = this.device.createVertexBuffer({ capacityBytes: 4 });
        // Only the 24 rectangles beyond the map use the transient fog stream.
        this.fogFrame = new ReusableFloat32Buffer(5 * 6 * 24);
        this.fogTextures = new Map();
        this._fogTextureKey = null;
        this.fogMaskStep = 64;
        this.fogPreviousTextures = new Map();
        this.fogMaskRecords = new Map();
        this.fogTransitionDurationMs = STATE_PUBLISH_INTERVAL_MS;
        this._fogTransitionStartedAt = null;
        this._fogMaskContext = null;

        // Reusable CPU staging buffer + persistent GPU allocation. This removes per-flush
        // frame copies and repeated GPU buffer orphaning.
        this.frame = new ReusableFloat32Buffer(7 * 16384);
        this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
        this.worldSpriteFrame = [];
        this.worldSpritePool = [];
        this.terrainOccludedBodyFrame = new ReusableFloat32Buffer(7 * 4096);
        this.world = WorldContext.standard;
        this.snapshot = null;
        this.role = 'host';
        this.replayObserverAll = false;
        this.replayPerspectiveSide = null;
        this.replayVisionMode = null;
        this.replayOrientationRole = null;
        this.replayZoom = 1;
        this.cameraLeft = 0;
        this.cameraTop = this.clampCameraTop(Infinity);
        this.attackVariantBreathFx = [];
        // Presentation-only facing: never enters StrategySim/checksum/export/recovery.
        this.unitFacingStates = new Map();
        this.launchRecoil = new Map();
        this.projectileTrails = new Map();
        // Presentation-only particles are independent of the projectile image and sim state.
        this.cornTrails = new Map();
        this.cornTrailAnchors = new Map();
        this.cornBursts = [];
        this.ginkgoLook = new GinkgoLook();
        this.plumLook = new PlumLook();
        this.milletBursts = [];
        this.cornQuadMatrix = new Float32Array(6);
        // Reused by the self-destruct burst each frame (renderCornParticles).
        this.selfDestructWorld = { x: 0, y: 0, z: 0, groundY: 0 };
        this.selfDestructPoint = { x: 0, y: 0, depth: 0, world: null };
        this.projectileScreenMotionStates = new Map();
        this.last = performance.now();
        this.particles = [];

        // 전투/경제 숫자는 WebGL과 별개의 투명 Canvas2D에 그린다.
        // 이미지/폰트 리소스를 추가하지 않고 브라우저 기본 폰트만 사용한다.
        this.fxCanvas = fxCanvas;
        this.fxCtx = this.fxCanvas?.getContext('2d') || null;
        this.fieldFx =
            this.fxCtx && (!debugMaterials.has('debug') || debugMaterials.get('field-fx') !== '0')
                ? new FieldFxShader(this.device)
                : null;
        this.floatFx = [];
        this.worldHudSpace = new HudOccupancy();
        this.liftedDamageSpace = new HudOccupancy();
        this.visibleDamageTargets = new Set();
        this.buildingHud = [];
        this.unitHudBars = [];
        this.areaHitGroups = new Map();

        // florr.io-inspired client-only combat feedback.
        // These arrays are renderer-only and never enter StrategySim/checksum/export/recovery.
        this.combatFx = [];
        this.bundleBreakIds = new Set();
        this.shakeFx = [];
        // HAS-A common source-body pulse presentation. Presets own timing/scale; consumers only trigger them.
        this.frameShakeX = 0;
        this.frameShakeY = 0;
        this.cameraShakePresentationMoved = false;
        this.loop = this.loop.bind(this);
        this.loopStarted = false;
        if (!deferLoop) this.startLoop();
    }
    startLoop() {
        if (!this.loopStarted) {
            this.loopStarted = true;
            this.loopFrame = requestAnimationFrame(this.loop);
        }
    }
    stopLoop() {
        this.loopStarted = false;
        cancelAnimationFrame(this.loopFrame);
    }
    playShowcase(onError, onFirstFrame) {
        this.onShowcaseError = onError;
        this.onShowcaseFirstFrame = onFirstFrame;
        this.setSnapshot({ ...this.snapshot, events: [] }, { snapTargets: true });
        this.startLoop();
    }
    disposeShowcase() {
        this.releaseShowcaseScene();
        this.grainFaces.dispose();
        for (const sprites of Object.values(this.spriteRenderers)) sprites.dispose();
        for (const hold of this.gameResourceHolds || []) hold.release();
        this.paintedShells?.dispose();
        this.paintedShells = null;
        this.blackFogLook?.dispose();
        this.blackFogLook = null;
        this.bowlingLook?.dispose();
        this.bowlingLook = null;
        this.spriteRenderers = {};
        this.effectArt = {};
        this.gameResourceHolds = null;
        this.combatFxLook.release();
        this.fieldFx?.dispose();
        this.worldMaterials.dispose();
        this.fieldLighting.dispose();
        this.vectorContext.dispose();
        this.device.dispose();
    }
    releaseShowcaseScene() {
        this.stopLoop();
        if (this.vectorContext.active) this.vectorContext.endFrame();
        this.onPresentationFrame = null;
        this.onShowcaseError = null;
        this.onShowcaseFirstFrame = null;
        this.snapshot = null;
        this.syncMapLook();
        this.world = WorldContext.standard;
        this.renderState.reset();
        this.renderEntity = null;

        this.clearGrainActors();
        this.buildingArt.dispose();
        this.unitFacingStates.clear();
        this.launchRecoil.clear();
        this.visibleUnitFrame.length = 0;
        this.riceBodyGroup.length = 0;
        this.grainBodyGroups.clear();
        this.worldSpriteFrame.length = 0;
        this.worldSpritePool.length = 0;
        this.visionFields.fill(null);
        this.outsideFogVision = null;
        this.fogVisibilityGrids.clear();
        this.terrainView = null;
        this.fogSurfaces = null;
        this._fogSurfaceAtlas = null;
        this.resetFogTransition();
        for (const textures of [this.fogTextures, this.fogPreviousTextures]) {
            for (const texture of textures.values()) this.device.deleteTexture(texture);
            textures.clear();
        }

        this.projectileTrails.clear();
        this.projectileScreenMotionStates.clear();
        this.cornTrails.clear();
        this.cornTrailAnchors.clear();
        this.cornBursts.length = 0;
        this.ginkgoLook.reset();
        this.plumLook.reset();
        this.milletBursts.length = 0;
        this.particles.length = 0;
        this.bundleBreakIds.clear();
        this.attackVariantBreathFx.length = 0;
        for (const fx of this.combatFx) this.combatFxPool.release(fx);
        this.combatFxLook.reset();
        this.poppingUnits.clear();
        this.siegeLook.reset();
        this.unitHealthLook.reset();
        this.snapshotUnitsById.clear();
        for (const fx of this.floatFx) this.floatFxPool.release(fx);
        for (const fx of this.shakeFx) this.shakeFxPool.release(fx);
        this.combatFx.length = 0;
        this.floatFx.length = 0;
        this.areaHitGroups.clear();
        this.shakeFx.length = 0;
        this.frameShakeX = this.frameShakeY = 0;
        this.cameraShakePresentationMoved = false;
        if (this.frameComposition?.texture) {
            this.device.deleteTexture(this.frameComposition.texture);
            this.frameComposition.texture = null;
            this.frameComposition.width = this.frameComposition.height = 0;
        }
        this.fxCanvas.style.transform = '';
        this.canvas.width = this.canvas.height = 1;
        this.fxCanvas.width = this.fxCanvas.height = 1;
    }
    resize() {
        const dpr = Math.min(1.6, devicePixelRatio || 1);
        const cssW = Math.max(
            1,
            this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 360,
        );
        const cssH = Math.max(
            1,
            this.canvas.clientHeight ||
                this.canvas.parentElement?.clientHeight ||
                Math.round((cssW * 5) / 3),
        );
        const w = Math.max(1, Math.floor(cssW * dpr));
        const h = Math.max(1, Math.floor(cssH * dpr));

        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
            this.cameraTop = this.clampCameraTop(this.cameraTop);
            this.cameraLeft = this.clampCameraLeft(this.cameraLeft);
        }
        if (this.fxCanvas && (this.fxCanvas.width !== w || this.fxCanvas.height !== h)) {
            this.fxCanvas.width = w;
            this.fxCanvas.height = h;
        }
    }

    prepareWorldMaterials() {
        if (!this.worldMaterials.enabled || this.worldMaterials.pbr) return;
        const C = this.vectorContext;
        for (const [type, definition] of Object.entries(GRAIN_SPRITES))
            this.spriteRenderers[type] ??= new definition.renderer(
                C,
                globalThis.RallySpriteCanvases[type],
                RallyGamekit,
                definition.art,
            );
        this.worldMaterials.prepare(
            GRAIN_SPRITES,
            this.spriteRenderers,
            globalThis.RallySpriteCanvases,
            globalThis.RallyBlackFogImage,
        );
    }

    prepareGameResources() {
        if (this.gameResourceHolds) return;
        const holds = [],
            actors = [],
            C = this.vectorContext,
            matrix = [1, 0, 0, 1, 0, 0];
        try {
            this.prepareWorldMaterials();
            this.resize();
            for (const [type, definition] of Object.entries(GRAIN_SPRITES)) {
                if (!this.spriteRenderers[type])
                    this.spriteRenderers[type] = new definition.renderer(
                        C,
                        globalThis.RallySpriteCanvases[type],
                        RallyGamekit,
                        definition.art,
                    );
                // Shared effects (shell team markers and trails, blasts, thorns) are drawn by the
                // renderer whose sprite contract declares that effect art.
                for (const role of definition.effectArt || [])
                    this.effectArt[role] = this.spriteRenderers[type];
            }
            this.paintedShells ||= new PaintedShells(C, globalThis.RallyShellImage);
            this.blackFogLook ||= new BlackFogLook(C, globalThis.RallyBlackFogImage);
            this.bowlingLook ||= new BowlingLook(C, globalThis.RallyBowlingBallImage);
            this.grainFaces.prepare();
            this.combatFxLook.prepare();
            if (!C.beginFrame()) throw new Error(translate('그래픽 장치를 준비할 수 없습니다.'));
            // The blight ring's screen-width stroke needs a real CSS viewport.
            if (this.canvas.clientWidth > 0 && this.canvas.clientHeight > 0) {
                for (const ring of Object.values(this.grainTeamRings)) C.drawMesh(ring);
                C.flush('grain-team-ring-preparation');
                this.blightArt.prepare(C);
                C.flush('blight-ring-preparation');
            }
            for (const [id, source] of Object.entries(globalThis.RallyVectorAssets)) {
                holds.push(RallyGamekit.holdVectorAsset(C, source));
                const actor = RallyGamekit.createVectorActor(C, source, {
                    clip: 'idle',
                    startedAtMs: 0,
                });
                actors.push(actor);
                actor.seek(0);
                actor.preparePose();
                C.preparePoses();
                for (const depthWrite of [false, true]) {
                    C.drawVectorActor(actor, { matrix, depthTest: true, depthWrite });
                    C.flush('resource-preparation');
                }
                if (LaunchRules.grain(id)) {
                    this.grainFaces.draw(source, actor, 'neutral', matrix);
                    C.flush('resource-face-preparation');
                }
            }
            for (const type of ['base', 'forward-cannon'])
                for (const own of [true, false])
                    for (const dy of [-1, 1])
                        for (const fireAgeMs of [Infinity, 0]) {
                            this.buildingArt.draw(
                                { id: 'resource-preparation-' + type, type },
                                { x: 0, y: 0, sc: 1, aim: { dx: 1, dy }, own, fireAgeMs },
                            );
                        }
            for (const [type, sprites] of Object.entries(this.spriteRenderers)) {
                const actor = sprites.createActor();
                actors.push(actor);
                actor.seek(0);
                actor.preparePose();
                C.preparePoses();
                C.depthTest = true;
                C.depthWrite = true;
                sprites.drawBody(actor, matrix, 0);
                C.depthWrite = false;
                sprites.drawFace(actor, matrix, 0, 'neutral');
                sprites.drawHeldKernel?.(actor, matrix, 0);
                C.flush('grain-resource-preparation');
                if (UnitDefinition.get(type)?.spinAttack) {
                    actor.play('spin');
                    for (const elapsed of [1250, 1500]) {
                        actor.seekElapsed(elapsed);
                        actor.preparePose();
                        C.preparePoses();
                        C.depthWrite = true;
                        sprites.drawBody(actor, matrix, 0);
                        C.depthWrite = false;
                        sprites.drawFace(actor, matrix, 0, 'attack');
                        C.flush('spin-resource-preparation');
                    }
                }
                C.depthTest = false;
            }
            // Shell art and each renderer's extra effect art (sprite.shell, prepareExtraArt).
            for (const [type, spec] of Object.entries(GRAIN_SPRITES)) {
                const renderer = this.spriteRenderers[type];
                C.depthTest = true;
                if (spec.shell) {
                    renderer[spec.shell.draw]([32, 0, 0, 32, 0, 0], 0);
                }
                renderer.drawCombatAmmo?.([24, 0, 0, 24, 0, 0], 0);
                renderer.prepareExtraArt?.(matrix);
                C.flush('grain-extra-resource-preparation');
            }
            for (const type of PaintedShells.types)
                this.paintedShells.record(type).renderer.drawAmmo([32, 0, 0, 32, 0, 0], 0);
            C.flush('painted-shell-resource-preparation');
            this.blackFogLook.prepare();
            C.flush('black-fog-resource-preparation');
            this.bowlingLook.prepare();
            C.flush('bowling-ball-resource-preparation');
            C.depthTest = false;
            this.buildingArt.prune([]);
            C.endFrame();
            // Warm-up draws raw art in canvas coordinates. Leave a clean backbuffer.
            this.device.clear({ color: [0, 0, 0, 0] });
            this.gl.finish();
            if (this.device.state !== 'ready' || this.gl.isContextLost())
                throw new Error(translate('그래픽 장치 연결이 끊겼습니다.'));
            this.gameResourceHolds = holds;
        } catch (error) {
            if (C.active) C.endFrame();
            this.worldMaterials.dispose();
            this.fieldLighting.dispose();
            this.buildingArt.prune([]);
            for (const hold of holds) hold.release();
            for (const sprites of Object.values(this.spriteRenderers)) sprites.dispose();
            this.paintedShells?.dispose();
            this.paintedShells = null;
            this.blackFogLook?.dispose();
            this.blackFogLook = null;
            this.bowlingLook?.dispose();
            this.bowlingLook = null;
            this.spriteRenderers = {};
            this.effectArt = {};
            throw error;
        } finally {
            for (const actor of actors) actor.dispose();
        }
    }
    baseSc() {
        return Math.min(this.canvas.width / VIEW_W, this.canvas.height / VIEW_H);
    }
    sc() {
        return this.baseSc() * (this.replayZoom || 1);
    }
    viewWorldW() {
        return VIEW_W / (this.replayZoom || 1);
    }
    viewWorldH() {
        return this.canvas.height / this.sc();
    }
    // How far the camera may go. A share of what the canvas shows (the map theme's camera.margin) may lie beyond
    // each map edge, so the scenery outside shows at the edges.
    clampCameraLeft(left) {
        // A canvas wider than the design view already shows `aside` past the map's side edges.
        const view = this.viewWorldW(),
            shown = this.canvas.width / this.sc(),
            aside = (shown - view) / 2,
            min = Math.min(0, aside - this.mapLook.cameraMargin * shown);
        return RangeUtil.clamp(left, min, Math.max(min, this.world.width - view - min));
    }
    clampCameraTop(top) {
        const atlas = this.world.terrain.surfaces,
            view = this.viewWorldH(),
            margin = this.mapLook.cameraMargin * view,
            min = BattlefieldProjection.planarY(0, atlas.maxHeight) - margin;
        const max = Math.max(
            min,
            BattlefieldProjection.planarY(this.world.height, atlas.minHeight) + margin - view,
        );
        return RangeUtil.clamp(top, min, max);
    }
    // The replay's view state (perspective, vision, zoom, frame hook) belongs to the replay alone: a replay leaves
    // none of it for the next match on this renderer.
    endReplay() {
        this.replayObserverAll = false;
        this.replayPerspectiveSide = null;
        this.replayVisionMode = null;
        this.replayOrientationRole = null;
        this.replayZoom = 1;
        this.onPresentationFrame = null;
        this.snapshot = null;
        this.snapshotUnitsById.clear();
        this.resetFogTransition();
    }
    orientationRole() {
        return this.replayOrientationRole || this.role;
    }
    viewX(x) {
        return this.orientationRole() === 'guest' ? this.world.width - x : x;
    }
    viewY(y) {
        return this.orientationRole() === 'guest' ? this.world.height - y : y;
    }
    // Faction ownership, camera orientation and replay perspective are separate contracts.
    // Replay perspective is allowed to override ownership ONLY while actually in replay mode.
    mySide() {
        const replayActive =
            typeof UiRuntimeState.value !== 'undefined' && UiRuntimeState.value.screen === 'replay';
        return replayActive && this.replayPerspectiveSide != null
            ? this.replayPerspectiveSide
            : ConnectionSideUtil.roleSide(this.role);
    }
    isFriendlySide(side) {
        return side === this.mySide();
    }
    factionRelation(side) {
        if (side !== 0 && side !== 1) return 'neutral';
        return this.isFriendlySide(side) ? 'friendly' : 'enemy';
    }
    factionColor(side, { alpha = 1, neutral = [0.95, 0.73, 0.25] } = {}) {
        const relation = this.factionRelation(side);
        const rgb =
            relation === 'friendly'
                ? [0.22, 0.5, 1]
                : relation === 'enemy'
                  ? [1, 0.3, 0.3]
                  : neutral;
        return [rgb[0], rgb[1], rgb[2], alpha];
    }
    worldToPx(x, y, elevation = null) {
        const ax = this.viewX(x),
            az = this.viewY(y),
            height = elevation ?? this.world.terrain.surfaces.heightAt(ax, az);
        const p = this.projectRenderWorldPosition({ x: ax, y: height, z: az, groundY: 0 });
        return [p.x, p.y];
    }
    // Moves the camera so the place (user-view world coordinates) is at the screen's centre.
    focusViewWorld(viewWorldX, viewWorldY) {
        const vw = this.viewWorldW(),
            vh = this.viewWorldH();
        this.cameraLeft = this.clampCameraLeft(viewWorldX - vw / 2);
        const elevation = this.world.terrain.surfaces.heightAt(
            this.viewX(viewWorldX),
            this.viewY(viewWorldY),
        );
        this.cameraTop = this.clampCameraTop(
            BattlefieldProjection.planarY(viewWorldY, elevation) - vh / 2,
        );
    }
    stableCamera() {
        if (this._frameCamera) return this._frameCamera;
        // Rally owns terrain projection/axis meaning. The shared camera owns viewport transforms.
        if (!this.cameraViewport)
            this.cameraViewport = new RallyGamekit.CameraViewport({
                projection: {
                    projectInto: (x, z, height, out) => {
                        out.x = x;
                        out.y = BattlefieldProjection.planarY(z, height);
                        return out;
                    },
                    groundInto: (x, y, out, height = 0) => {
                        out.x = x;
                        out.y = BattlefieldProjection.viewYFromPlane(y, height);
                        out.z = height;
                        return out;
                    },
                },
            });
        const camera = this.cameraViewport,
            sc = this.sc();
        if (camera.width !== this.canvas.width || camera.height !== this.canvas.height)
            camera.setViewport({ width: this.canvas.width, height: this.canvas.height });
        const x = this.cameraLeft + this.viewWorldW() / 2,
            y = this.cameraTop + this.viewWorldH() / 2;
        if (camera.camera.x !== x || camera.camera.y !== y || camera.camera.zoom !== sc)
            camera.setCamera({ x, y, zoom: sc });
        return camera;
    }
    projectedCoordinatesAtScreen(px, py) {
        return (this._frameCamera || this.stableCamera()).screenToPlaneInto(px, py, {});
    }
    surfaceAtScreen(px, py) {
        const p = this.projectedCoordinatesAtScreen(px, py);
        return TerrainSurfaceProjection.forAtlas(this.world.terrain.surfaces).pickSurface(
            p.x,
            p.y,
            this.orientationRole() === 'guest',
        );
    }
    // A hidden battlefield (result screen, closed tab) has no layout box, so its screen points map nowhere.
    hasDisplayArea() {
        const rect = this.canvas.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }
    pxToWorld(cx, cy) {
        const rect = this.canvas.getBoundingClientRect();
        const stable = this.sceneCoordinatesAtDisplay(
            ((cx - rect.left) / rect.width) * this.canvas.width,
            ((cy - rect.top) / rect.height) * this.canvas.height,
            { sampled: true },
        );
        const p = this.surfaceAtScreen(stable.x, stable.y);
        return [this.viewX(p.x), this.viewY(p.z)];
    }
    begin() {
        this.frame.reset();
    }
    setRenderDepth(depth) {
        this._renderDepth = RangeUtil.clamp(Number(depth) || 0, -0.98, 0.98);
    }
    withRenderDepth(depth, fn) {
        const prev = this._renderDepth;
        this.setRenderDepth(depth);
        try {
            return fn();
        } finally {
            this._renderDepth = prev;
        }
    }
    withWorldSpriteDepth(world, fn, bias = 0.0005) {
        return this.withRenderDepth(this.spriteDepthForWorld(world, bias), fn);
    }
    spriteDepthForWorld(world, bias = 0.0005) {
        const bridge = this.renderBridgeAt(world.x, world.z);
        const height = bridge
            ? world.y +
              (world.groundY == null ? this.world.terrain.surfaces.heightAt(world.x, world.z) : 0)
            : 0;
        return (
            (bridge && height >= bridge.elevation - 0.01
                ? this.bridgeRowDepth(bridge, world.z)
                : this.renderDepthForWorld(world)) - bias
        );
    }
    v(x, y, c) {
        this.frame.push7(
            x,
            y,
            this._renderDepth ?? 0,
            c[0],
            c[1],
            c[2],
            RangeUtil.clamp(c[3] ?? 1, 0, 1),
        );
    }
    regularPolygon(x, y, r, c, n = 10, rot = 0) {
        if (n < 3 || r <= 0) return;
        const pts = this.geometryTemplates.regularPolygon(n, rot);
        this.geometryTemplateHits++;
        const ax = x + pts[0] * r,
            ay = y + pts[1] * r;
        for (let i = 1; i < n - 1; i++) {
            const i1 = i * 2,
                i2 = (i + 1) * 2;
            this.v(ax, ay, c);
            this.v(x + pts[i1] * r, y + pts[i1 + 1] * r, c);
            this.v(x + pts[i2] * r, y + pts[i2 + 1] * r, c);
        }
    }
    tri(x1, y1, x2, y2, x3, y3, c) {
        this.v(x1, y1, c);
        this.v(x2, y2, c);
        this.v(x3, y3, c);
    }
    quad(x1, y1, x2, y2, x3, y3, x4, y4, c) {
        this.v(x1, y1, c);
        this.v(x2, y2, c);
        this.v(x3, y3, c);
        this.v(x1, y1, c);
        this.v(x3, y3, c);
        this.v(x4, y4, c);
    }
    petalRing(x, y, r, count, c, rot = 0, stretch = 0.62) {
        const dirs = this.geometryTemplates.petalRing(count, rot);
        this.geometryTemplateHits++;
        const ca = Math.cos(Math.PI * 0.48),
            sa = Math.sin(Math.PI * 0.48),
            rr = r * 0.42;
        for (let i = 0; i < count; i++) {
            const dx = dirs[i * 2],
                dy = dirs[i * 2 + 1],
                cx = x + dx * r,
                cy = y + dy * r;
            const ppx = dx * ca - dy * sa,
                ppy = dx * sa + dy * ca;
            const pmx = dx * ca + dy * sa,
                pmy = -dx * sa + dy * ca;
            this.quad(
                cx + dx * rr,
                cy + dy * rr * stretch,
                cx + ppx * rr * 0.62,
                cy + ppy * rr * 0.62,
                cx - dx * rr * 0.72,
                cy - dy * rr * 0.72 * stretch,
                cx + pmx * rr * 0.62,
                cy + pmy * rr * 0.62,
                c,
            );
        }
    }
    poly(p, c) {
        for (let i = 1; i < p.length - 1; i++) {
            this.v(p[0][0], p[0][1], c);
            this.v(p[i][0], p[i][1], c);
            this.v(p[i + 1][0], p[i + 1][1], c);
        }
    }
    rect(x, y, w, h, c) {
        this.quad(x, y, x + w, y, x + w, y + h, x, y + h, c);
    }
    circle(x, y, r, c, n = 10) {
        this.regularPolygon(x, y, r, c, n, 0);
    }
    // A disc lying on the ground around the world ground point (wx, wz), `radius` world units: flattened by the
    // ground projection, every vertex at its own row's depth so it lies on raised ground as on the plain (a ground
    // mark, just over the terrain surface). Nothing is allocated: the projection writes into two kept records.
    groundDisc(wx, wz, radius, c, n = 10) {
        const world = (this._groundDiscWorld ??= { x: 0, y: 0, z: 0, groundY: 0 }),
            point = (this._groundDiscPoint ??= {});
        world.x = wx;
        world.z = wz;
        world.y = this.world.terrain.surfaces.heightAt(wx, wz);
        this.projectRenderWorldPosition(world, point);
        const r = radius * this.sc(),
            x = point.x,
            y = point.y;
        if (r <= 0 || x < -r || y < -r || x > this.canvas.width + r || y > this.canvas.height + r)
            return;
        const pts = this.geometryTemplates.regularPolygon(n, 0),
            ry = BattlefieldProjection.planarY(r),
            previous = this._renderDepth,
            depth = point.depth - 0.0004,
            // A vertex lower on the screen is nearer: its row's depth is smaller.
            perRow = (radius / this.world.height) * GLRenderer.DEPTH_PROJECTION.viewSpan,
            ax = x + pts[0] * r,
            ay = y + pts[1] * ry,
            ad = depth - pts[1] * perRow;
        this.geometryTemplateHits++;
        for (let i = 1; i < n - 1; i++) {
            const i1 = i * 2,
                i2 = i1 + 2;
            this.setRenderDepth(ad);
            this.v(ax, ay, c);
            this.setRenderDepth(depth - pts[i1 + 1] * perRow);
            this.v(x + pts[i1] * r, y + pts[i1 + 1] * ry, c);
            this.setRenderDepth(depth - pts[i2 + 1] * perRow);
            this.v(x + pts[i2] * r, y + pts[i2 + 1] * ry, c);
        }
        this._renderDepth = previous;
    }
    line(x1, y1, x2, y2, w, c) {
        const dx = x2 - x1,
            dy = y2 - y1,
            l = Math.hypot(dx, dy) || 1,
            nx = ((-dy / l) * w) / 2,
            ny = ((dx / l) * w) / 2;
        this.quad(x1 + nx, y1 + ny, x2 + nx, y2 + ny, x2 - nx, y2 - ny, x1 - nx, y1 - ny, c);
    }
    drawGroundCircle(x, z, radius, { stroke, fill, width = 1, segments = 32, elevation = null }) {
        const directions = this.geometryTemplates.outlineCircle(segments),
            atlas = this.world.terrain.surfaces,
            // Filled circles stay on a local plane so triangles never connect two floor heights.
            plane = elevation ?? (fill ? atlas.heightAt(x, z) : null),
            project = (wx, wz, height) => this.worldToPx(this.viewX(wx), this.viewY(wz), height),
            center = fill ? project(x, z, plane) : null;
        this.geometryTemplateHits++;
        const sample = (i) => {
            const wx = x + directions[i * 2] * radius,
                wz = z + directions[i * 2 + 1] * radius;
            if (plane !== null) return { x: wx, z: wz, height: plane, ramp: false };
            if (wx < 0 || wz < 0 || wx > this.world.width || wz > this.world.height) return null;
            const surface = atlas.sample(wx, wz);
            return { x: wx, z: wz, height: surface.elevation, ramp: !!surface.ramp };
        };
        let previous = sample(0),
            previousProjected = plane === null ? null : project(previous.x, previous.z, plane);
        for (let i = 1; i <= segments; i++) {
            const next = sample(i % segments);
            // An outline can follow a ramp, but must not draw a diagonal through a cliff face.
            if (
                previous &&
                next &&
                (previous.height === next.height || previous.ramp || next.ramp)
            ) {
                const a = previousProjected ?? project(previous.x, previous.z, previous.height),
                    b = project(next.x, next.z, next.height);
                if (fill) this.tri(center[0], center[1], a[0], a[1], b[0], b[1], fill);
                if (stroke) this.line(a[0], a[1], b[0], b[1], width, stroke);
                if (plane !== null) previousProjected = b;
            }
            previous = next;
        }
    }
    drawBatch(pipeline, buffer, first, count, uniforms, textures = []) {
        // Direct regression renders can submit a pass without starting the animation loop.
        if (!this.vectorContext.active && !this.vectorContext.beginFrame()) return;
        const state = this.passState;
        this.device.draw({
            pipeline,
            buffer,
            first,
            count,
            uniforms,
            textures,
            blend: 'straight-alpha',
            depth: state.depthEnabled ? { func: state.depthFunc, write: state.depthWrite } : false,
            stencil: state.stencil,
            colorMask: state.colorMask,
        });
    }
    flush(frame = this.frame, worldDepth = false) {
        if (!frame.length) return;
        const d = frame.view();
        this.device.uploadVertices(this.buf, d);
        let draws = 0;
        const uniforms = { r: [this.canvas.width, this.canvas.height] };
        if (worldDepth) {
            let start = 0,
                solid = null;
            const draw = (end) => {
                if (end <= start) return;
                this.passState.depthWrite = solid;
                this.drawBatch(this.spriteProgram, this.buf, start / 7, (end - start) / 7, {
                    ...uniforms,
                    alphaCutoff: solid ? 0.5 : 0,
                });
                draws++;
                start = end;
            };
            for (let i = 0; i < frame.length; i += 21) {
                const next =
                    Math.min(d[i + 6], d[i + 13], d[i + 20]) >= 0.999 ||
                    Math.max(d[i + 6], d[i + 13], d[i + 20]) <= 0;
                if (solid !== null && next !== solid) draw(i);
                solid = next;
            }
            draw(frame.length);
            this.passState.depthWrite = false;
        } else {
            this.drawBatch(this.p, this.buf, 0, frame.length / 7, uniforms);
            draws = 1;
        }
        this.perfStats.drawCalls = (this.perfStats.drawCalls || 0) + draws;
        this.perfStats.bufferUploadBytes = (this.perfStats.bufferUploadBytes || 0) + d.byteLength;
        this.perfStats.vertexBufferGrows = frame.grows;
    }
    onScreenAuth(x, y, pad = 120) {
        // 최적화 판정은 고정 월드 뷰포트가 아니라
        // 실제 현재 게임 화면(캔버스) 기준으로 계산한다.
        // PC처럼 화면비가 넓거나 DPR/리사이즈가 자주 바뀌는 환경에서도
        // "화면 안인데 컬링되는" 현상을 줄이기 위한 보수적 판정이다.
        const sc = this.sc();
        const padPx = Math.max(12, pad * sc);
        const [sx, sy] = this.worldToPx(this.viewX(x), this.viewY(y));
        return (
            sx >= -padPx &&
            sx <= this.canvas.width + padPx &&
            sy >= -padPx &&
            sy <= this.canvas.height + padPx
        );
    }

    presentationTargetIntervalMs(source = this.snapshot) {
        const tps = Math.max(1, Number(source?.tps || this.snapshot?.tps || SIM_TPS) || SIM_TPS);
        return 1000 / tps;
    }

    updatePresentationTargets(source, snap = false) {
        if (!source) return;
        const now = performance.now();
        const units = source.units || [],
            projectiles = source.projectiles || [];
        const targetIntervalMs = this.presentationTargetIntervalMs(source);
        if (this.renderState.stepMs != null && this.renderState.stepMs !== targetIntervalMs) {
            this.cornTrails.clear();
            this.cornTrailAnchors.clear();
        }

        this.renderState.capture(source, now, snap, targetIntervalMs);
        if (snap) {
            this.bowlingLook?.reset();
            this.ginkgoLook.reset();
            this.plumLook.reset();
        }
        this.ginkgoLook.observe(source.ginkgoClouds ?? source.ginkgoEffect?.clouds);
        // The published snapshot's balls, or the live sim's (BowlingBall).
        this.bowlingLook?.observe(
            source.bowlingBalls ?? source.bowling?.balls,
            source.events,
            source.tick,
        );
        const liveFacingIds = new Set(units.filter((u) => u?.alive !== false).map((u) => u.id));
        for (const id of this.unitFacingStates.keys())
            if (!liveFacingIds.has(id)) this.unitFacingStates.delete(id);
        const liveProjectileIds = new Set(
            projectiles.filter((p) => p?.alive !== false).map((p) => p.id),
        );
        for (const id of this.projectileScreenMotionStates.keys())
            if (!liveProjectileIds.has(id)) this.projectileScreenMotionStates.delete(id);
        for (const id of this.projectileTrails.keys())
            if (!liveProjectileIds.has(id)) this.projectileTrails.delete(id);
    }

    presentationNow(now) {
        return this._framePresentationAt ?? (now === undefined ? performance.now() : now);
    }
    presentationEventTick(event, snapshot) {
        return Number.isFinite(Number(event.presentationTick))
            ? Number(event.presentationTick)
            : snapshot.tick;
    }
    cornPresentationTime() {
        return this.renderState.frame(this.presentationNow())?.timeMs;
    }
    renderTrackedPosition(entity, kind = 'unit') {
        return this.renderState.position(kind, entity.id, entity, this.presentationNow());
    }
    renderTrackedScreenPosition(entity, kind = 'unit') {
        const p = this.renderTrackedPosition(entity, kind);
        const q = this.worldToPx(this.viewX(p.x), this.viewY(p.y));
        return { x: q[0], y: q[1], world: p };
    }
    renderTrackedDelta(entity, kind = 'unit') {
        return this.renderState.delta(kind, entity.id);
    }

    presentationEntityActive(kind, id) {
        return this.renderState.has(kind, id, this.presentationNow());
    }

    resolveArcTravelPresentation({ fromX, fromY, toX, toY, planarX, planarY, arcHeight = 0 } = {}) {
        const sx = Number(fromX),
            sy = Number(fromY),
            tx = Number(toX),
            ty = Number(toY),
            px = Number(planarX),
            py = Number(planarY);
        if (![sx, sy, tx, ty, px, py].every(Number.isFinite))
            return { height: 0, groundHeight: 0, progress: 0, motion: 'ground' };
        const totalDistance = Math.hypot(tx - sx, ty - sy);
        const travelledDistance = Math.hypot(px - sx, py - sy);
        const progress = RangeUtil.clamp(travelledDistance / Math.max(1, totalDistance), 0, 1);
        const atlas = this.world.terrain.surfaces,
            from = atlas.heightAt(sx, sy),
            to = atlas.heightAt(tx, ty);
        const groundHeight = from * (1 - progress) + to * progress;
        return {
            height: Math.sin(progress * Math.PI) * Math.max(0, Number(arcHeight) || 0),
            groundHeight,
            progress,
            motion: 'arc',
        };
    }

    resolveRenderWorldPosition(entity, kind = 'unit', options = null) {
        const useEntityPlanar = !!options?.useEntityPlanar;
        const cache =
            kind === 'unit' && !useEntityPlanar && this._framePresentationAt != null
                ? this.unitWorldPositions
                : null;
        const cached = cache?.get(entity);
        if (cached) return cached;
        const model = useEntityPlanar
            ? null
            : this.renderState.model(kind, entity.id, this.presentationNow());
        const planar = model?.entity || { x: Number(entity.x) || 0, y: Number(entity.y) || 0 };
        const atlas = this.world.terrain.surfaces;
        let groundY = atlas.heightAt(planar.x, planar.y),
            height = 0,
            motion = 'ground',
            progress = 0;
        const motionState = model?.entity || entity;
        if (kind === 'unit') {
            const heightFP = UnitMotion.heightFP(motionState);
            if (Number.isFinite(heightFP)) height = Math.max(0, heightFP) / FP;
            if (motionState.heroRoll?.phase === 'hop') {
                const hop = GRAIN_SPRITES[entity.type].roll.progress(
                    motionState.heroRoll,
                    model?.tick ?? this.snapshot.tick,
                );
                const apex = HeroGrowth.declared(entity.type, 'ultimate').siegeRoll.hopHeight;
                height += 4 * apex * hop * (1 - hop);
            }
        }
        if (kind === 'unitLob') {
            // zFP is authoritative absolute world altitude, not a visual-only arc.
            height = (Number(motionState.zFP) || 0) / FP - groundY;
            motion = 'ballistic';
        }
        if (kind === 'projectile') {
            if (motionState.launchX != null && motionState.launchY != null) {
                // Arc presentation must use the same trajectory destination as simulation.
                // In particular lockedPoint artillery must never recompute its arc from a
                // living target that can move/separate after launch.
                const policy =
                    motionState.trajectoryPolicy ||
                    (motionState.impactAtAimPoint ? 'lockedPoint' : 'trackingTarget');
                let aimX = Number(motionState.lockedAimX),
                    aimY = Number(motionState.lockedAimY);
                if (policy === 'trackingTarget' && !motionState.targetLost) {
                    const target =
                        (this.renderState.model(
                            'unit',
                            motionState.target,
                            this.presentationNow(),
                        ) &&
                            this.renderState.entity('unit', motionState.target)) ||
                        (this.snapshot?.buildings || []).find(
                            (b) => b.id === motionState.target && b.alive !== false,
                        );
                    if (target) {
                        const targetPose =
                            this.renderState.model('unit', target.id, this.presentationNow())
                                ?.entity || target;
                        aimX = targetPose.x + (Number(motionState.aimOffsetX) || 0);
                        aimY = targetPose.y + (Number(motionState.aimOffsetY) || 0);
                    }
                }
                if (Number.isFinite(aimX) && Number.isFinite(aimY)) {
                    // All consumers use the shared arc-travel primitive; projectile code owns
                    // endpoint policy only, never the trajectory formula.
                    const arc = this.resolveArcTravelPresentation({
                        fromX: motionState.launchX,
                        fromY: motionState.launchY,
                        toX: aimX,
                        toY: aimY,
                        planarX: planar.x,
                        planarY: planar.y,
                        arcHeight: motionState.arcHeight,
                    });
                    groundY = arc.groundHeight;
                    height =
                        entity.payload || entity.mortar
                            ? LaunchRules.flightHeight(entity, arc.progress, motionState.arcHeight)
                            : arc.height;
                    progress = arc.progress;
                    motion = arc.motion;
                }
            }
        }
        const position = {
            x: planar.x,
            y: groundY + height,
            z: planar.y,
            groundY,
            motion,
            progress,
        };
        cache?.set(entity, position);
        return position;
    }
    resolveGroundShadowPosition(entity, kind = 'unit') {
        const body =
            kind === 'unit' && this._framePresentationAt != null
                ? this.unitWorldPositions.get(entity)
                : null;
        if (body)
            return {
                x: body.x,
                y: body.groundY + 0.001,
                z: body.z,
                groundY: body.groundY,
                motion: 'ground',
            };
        const p = this.renderTrackedPosition(entity, kind);
        const groundY = this.world.terrain.surfaces.heightAt(p.x, p.y);
        return { x: p.x, y: groundY + 0.001, z: p.y, groundY, motion: 'ground' };
    }
    renderDepthForWorld(p) {
        // Height belongs to screen projection only. Ground progression owns depth,
        // normalized to this map's extent in either camera orientation.
        const vz = this.viewY(p.z);
        const d = GLRenderer.DEPTH_PROJECTION;
        if (p.bridgeId) {
            const bridge = this.world.terrain.surfaces.bridges.find((b) => b.id === p.bridgeId);
            if (bridge) return this.bridgeDepth(bridge);
        }
        return RangeUtil.clamp(d.offset - (vz / this.world.height) * d.viewSpan, d.min, d.max);
    }
    bridgeDepth(bridge) {
        // A deck is a separate occluding layer over the same ground footprint.
        const vz = Math.max(this.viewY(bridge.minY), this.viewY(bridge.maxY)),
            d = GLRenderer.DEPTH_PROJECTION;
        return RangeUtil.clamp(d.offset - (vz / this.world.height) * d.viewSpan, d.min, d.max);
    }
    // The depth of what stands on a deck at world row `z`: all of it in front of the deck (and so of what the deck
    // hides), and within the deck the row nearer the viewer in front, so a railing on the viewer's side covers the
    // soldiers behind it and the far railing is covered by them.
    bridgeRowDepth(bridge, z) {
        const a = this.viewY(bridge.minY),
            b = this.viewY(bridge.maxY),
            far = Math.min(a, b),
            row = RangeUtil.clamp((this.viewY(z) - far) / (Math.abs(b - a) || 1), 0, 1);
        return this.bridgeDepth(bridge) - GLRenderer.BRIDGE_ROW_DEPTH * row;
    }
    // The depth of a standing prop of the map's look at its draw-order row: on a bridge, a row of that deck.
    propDepth(z, bridgeId) {
        const bridge =
            bridgeId && this.world.terrain.surfaces.bridges.find((b) => b.id === bridgeId);
        return (bridge ? this.bridgeRowDepth(bridge, z) : this.renderDepthForWorld({ z })) - 0.0005;
    }
    renderBridgeAt(x, z) {
        const atlas = this.world.terrain.surfaces;
        if (!atlas.bridges.length) return null;
        return (
            atlas.bridgeIndex
                .query(x, z)
                .find(
                    (b) => pointInSimplePolygon(x, z, b.points) || atlas.onBoundary(b.points, x, z),
                ) || null
        );
    }
    // `into` lets a per-frame caller reuse one result object ({ x, y, depth, world }).
    projectRenderWorldPositionStable(p, into = {}) {
        // Same projection as projectRenderWorldPosition, but intentionally before
        // final screen composition. All world consumers use this stable projection.
        const vx = this.viewX(p.x),
            vz = this.viewY(p.z);
        const groundY =
            p.groundY == null ? this.world.terrain.surfaces.heightAt(p.x, p.z) : p.groundY;
        const resolved = p.groundY == null ? { ...p, y: p.y + groundY, groundY } : p;
        into.depth = this.renderDepthForWorld(resolved);
        into.world = resolved;
        return (this._frameCamera || this.stableCamera()).worldToScreenInto(
            vx,
            vz,
            resolved.y,
            into,
        );
    }
    projectRenderWorldPosition(p, into) {
        return this.projectRenderWorldPositionStable(p, into);
    }
    projectEntityScreen(entity, kind = 'unit') {
        return this.projectRenderWorldPosition(this.resolveRenderWorldPosition(entity, kind));
    }
    unitVisibleForRender(u, frozen = false) {
        if (
            (!u?.alive && !u?.impactMotion) ||
            (!frozen && !this.presentationEntityActive('unit', u.id))
        )
            return false;
        const p = this.projectEntityScreen(u, 'unit'),
            pad = ((UnitDefinition.get(u.type)?.size || 15) + 80) * this.sc();
        if (
            p.x < -pad ||
            p.y < -pad ||
            p.x > this.canvas.width + pad ||
            p.y > this.canvas.height + pad
        )
            return false;
        return u.side === this.mySide() || this.visibleRaw(u.x, u.y);
    }
    prepareVisibleUnitFrame() {
        const out = this.visibleUnitFrame,
            now = this.presentationNow();
        out.length = 0;
        this.corpseIds.clear();
        this.corpseFrame++;
        // A soldier holding or riding a muzzle is drawn on the cannon instead of at its own position.
        for (const u of this.renderState.displayed('unit', now)) {
            const shown = DeadUnitLook.flying(u) ? this.corpseShown(u, now) : u;
            if (
                shown &&
                !this.mountedUnitIds.has(u.id) &&
                this.unitVisibleForRender(shown, shown !== u)
            )
                out.push(shown);
        }
        // A stopped corpse the simulation has already dropped keeps greying from its frozen copy; a corpse that is
        // gone for good (faded, or dropped while still moving) is forgotten.
        for (const [id, track] of this.corpseTracks) {
            if (track.frame === this.corpseFrame) continue;
            const ghost = track.ghost;
            if (ghost && track.stoppedAt >= 0 && now - track.stoppedAt < DeadUnitLook.totalMs) {
                this.corpseIds.add(id);
                if (this.unitVisibleForRender(ghost, true)) out.push(ghost);
                continue;
            }
            this.releaseCorpse(track);
            this.corpseTracks.delete(id);
        }
        for (const [id, pop] of this.poppingUnits) {
            if (pop.clock.expired || pop.clock.ageMs >= CombatFxLook.popMs) {
                this.poppingUnits.delete(id);
                continue;
            }
            if (pop.clock.ageMs < 0 || out.some((u) => u.id === id)) continue;
            this.corpseIds.add(id);
            if (this.combatFxVisible(pop.ghost)) out.push(pop.ghost);
        }
        return out;
    }
    // The declared motion of a type's art (sprite `motion`), unless this renderer shows the game without it
    // (the motion board's left side, src/ui/motion-board.js).
    motionOf(type) {
        return this.motionDisabled ? undefined : GRAIN_SPRITES[type]?.motion;
    }
    combatFxVisible(at) {
        return at.side === this.mySide() || this.visibleRaw(at.x, at.y);
    }
    // A blow landed by a unit whose sprite declares `motion`: the struck body flashes and is shoved, and the
    // combat effects replace the plain impact. False: not such a blow (the plain impact draws).
    motionHit(e, snapshot, index) {
        const style = this.motionOf(e.sourceType),
            struck = this.grainActors.get(e.targetId),
            source = this.grainActors.get(e.sourceId);
        if (!style || !struck?.fxSize || !source?.fxSize) return false;
        if (style.impact === 'pellet')
            return this.pelletHit(e, snapshot, index, style, source, struck);
        const dx = struck.groundX - source.groundX,
            dy = struck.groundY - source.groundY,
            length = Math.hypot(dx, dy) || 1,
            dir = { x: dx / length, y: dy / length },
            size = Math.min(struck.fxSize, source.fxSize),
            // A larger body is struck on the attacker's side of it, not at its middle.
            reach = Math.max(0, struck.fxSize / size - 1) * 20;
        if (struck.sway) UnitMotionLook.struck(struck.sway, dir.x < 0 ? -1 : 1);
        // A large body (a hero, a nut shell) does not flash: the wash is laid over all its parts at once, so parts
        // hidden behind others would show through it. It is only shoved.
        if (struck.sprite && (UnitDefinition.get(e.targetType)?.size || 0) < LARGE_BODY_SIZE) {
            struck.flashUntil = this.presentationNow() + GRAIN_HIT_FLASH_MS;
            const juice = this.juiceOf(e.targetType);
            struck.flashPaint =
                juice[0] + juice[1] + juice[2] > 2.4 ? GRAIN_HIT_FLASH_PALE : GRAIN_HIT_FLASH;
        }
        // One ground ring per attacker and tick, however many bodies that blow struck.
        if (
            style.swing === 'smash' &&
            source.thudTick !== snapshot.tick &&
            (source.thudTick = snapshot.tick)
        )
            this.combatFxLook.thud({
                at: { x: e.x, y: e.y, side: e.side },
                size,
                shift: { x: -dir.x * reach, y: -dir.y * reach },
                color: style.spark,
                clock: snapshot.presentationClock,
            });
        this.combatFxLook.hit({
            at: { x: e.x, y: e.y, side: e.side },
            size,
            shift: { x: -dir.x * (reach + 10), y: -dir.y * reach },
            dir,
            juice: this.juiceOf(e.targetType),
            color: style.spark,
            clock: snapshot.presentationClock,
            seed: HashUtil.hash(`${snapshot.tick}|${index}|${e.targetId}`),
        });
        return true;
    }
    // A rapid shooter's pellet (sprite `motion.impact: 'pellet'`): a small mark and a few crumbs on the struck body.
    // Dozens of these land on one body, so its flash and nudge are spaced out rather than repeated per pellet.
    pelletHit(e, snapshot, index, style, source, struck) {
        const dx = struck.groundX - source.groundX,
            dy = struck.groundY - source.groundY,
            length = Math.hypot(dx, dy) || 1,
            dir = { x: dx / length, y: dy / length },
            size = Math.min(struck.fxSize, source.fxSize),
            now = this.presentationNow();
        if (!(struck.pelletUntil > now)) {
            struck.pelletUntil = now + PELLET_NUDGE_GAP_MS;
            if (struck.sway)
                UnitMotionLook.struck(struck.sway, dir.x < 0 ? -1 : 1, PELLET_NUDGE_STRENGTH);
            if (struck.sprite && (UnitDefinition.get(e.targetType)?.size || 0) < LARGE_BODY_SIZE) {
                struck.flashUntil = now + GRAIN_HIT_FLASH_MS;
                const juice = this.juiceOf(e.targetType);
                struck.flashPaint =
                    juice[0] + juice[1] + juice[2] > 2.4 ? GRAIN_HIT_FLASH_PALE : GRAIN_HIT_FLASH;
            }
        }
        this.combatFxLook.pellet({
            at: { x: e.x, y: e.y, side: e.side },
            size,
            shift: { x: -dir.x * 10, y: -dir.y * 6 },
            dir,
            juice: style.juice,
            color: style.spark,
            clock: snapshot.presentationClock,
            seed: HashUtil.hash(`${snapshot.tick}|${index}|${e.sourceId}`),
        });
        return true;
    }
    // A blow that comes as its own event (a thorn, a rolling body, a hero's roll: `side` is the attacker's, no
    // unit types) because its damage turns the plain impact off: the same blow as any other of its attacker's,
    // read from the two bodies last drawn. False: not such a blow.
    motionEventHit(e, snapshot, index) {
        const source = this.grainActors.get(e.sourceId)?.lastUnit,
            struck = this.grainActors.get(e.targetId)?.lastUnit;
        if (source?.id !== e.sourceId || struck?.id !== e.targetId) return false;
        return this.motionHit(
            {
                sourceType: source.type,
                targetType: struck.type,
                sourceId: e.sourceId,
                targetId: e.targetId,
                side: struck.side,
                x: struck.x,
                y: struck.y,
            },
            snapshot,
            index,
        );
    }
    // The last drawn state of a standing cannon, kept so its fall can still be drawn; a badly damaged one smokes.
    noteBuilding(b) {
        const category = BuildingDefinition.get(b.type)?.visualCategory;
        if (category !== 'base' && category !== 'outpost' && category !== 'forward-cannon') return;
        this.siegeLook.note(b, this.cannonAim(b), this.presentationNow());
        if (b.construction || !(b.hp * 2 < b.maxHp)) return;
        if (!this.siegeLook.smokeDue(b.id, this.presentationNow())) return;
        this.combatFxLook.puffs({
            at: { x: b.x, y: b.y, side: b.side },
            size: 1,
            shift: { x: ((this.presentationNow() / 260) % 3) * 10 - 12, y: -44 },
            color: SIEGE_SMOKE,
            count: 3,
            spread: 9,
            rise: 50,
            reach: 17,
            life: 850,
            clock: this.localClock(),
            seed: HashUtil.hash(`${b.id}|${Math.floor(this.presentationNow() / 180)}`),
        });
    }

    // A cannon fires: its recoil spring, a flash and smoke ring at the muzzle, dust at its foot.
    siegeFire(e, snapshot, dx, dy) {
        const cannon = this.snapshot?.buildings.find((b) => b.id === e.cannonId);
        if (!cannon || !this.combatFxVisible(cannon)) return;
        const clock = snapshot.presentationClock;
        EffectObjectFactory.attachClock({}, clock, 700);
        this.siegeLook.fired(e.cannonId, clock, this.orientationRole() === 'guest' ? -dx : dx, dy);
        const options = this.cannonArtOptions(cannon, { aim: { dx, dy }, fireAgeMs: 0 }),
            { muzzle, muzzleDir } = BuildingArt.pose(options),
            [gx, gy] = this.worldToPx(this.viewX(cannon.x), this.viewY(cannon.y)),
            s = Math.max(1e-3, this.sc()),
            at = { x: cannon.x, y: cannon.y, side: cannon.side },
            shift = { x: (muzzle.x - gx) / s, y: (muzzle.y - gy) / s },
            seed = HashUtil.hash(`${snapshot.tick}|fire|${e.cannonId}`);
        this.combatFxLook.boom({ at, size: 1, shift, reach: 40, life: 110, clock, seed });
        this.combatFxLook.puffs({
            at,
            size: 1,
            shift: { x: shift.x + muzzleDir.x * 34, y: shift.y + muzzleDir.y * 34 },
            color: SIEGE_SMOKE_PALE,
            count: 7,
            spread: 22,
            rise: 28,
            reach: 22,
            life: 800,
            clock,
            seed,
        });
        this.combatFxLook.puffs({
            at,
            size: 1,
            shift: { x: 0, y: 4 },
            color: SIEGE_DUST,
            count: 4,
            spread: 48,
            rise: 4,
            reach: 14,
            life: 500,
            clock,
            seed: seed ^ 0x51,
        });
    }

    // A heavy shove sends clods of earth up and leaves a ground mark.
    siegeLanding(e, snapshot, index, shove) {
        if (shove < 0.65 || !this.combatFxVisible(e)) return;
        const at = { x: e.x, y: e.y, side: e.side },
            clock = snapshot.presentationClock,
            seed = HashUtil.hash(`${snapshot.tick}|land|${index}`),
            size = 0.45 + 0.55 * shove,
            fx = this.combatFxLook;
        const clods = (color, scale, shift, count, speed, drop, salt) =>
            fx.chips({
                at,
                size: size * scale,
                shift: { x: 0, y: shift },
                dir: 0,
                color,
                count: Math.round(count * shove),
                speed,
                drop,
                clock,
                seed: seed ^ salt,
            });
        fx.scorch({ at, size, clock, width: 105 });
        fx.puffs({
            at,
            size,
            shift: { x: 0, y: -6 },
            color: SIEGE_SOIL,
            count: Math.round(9 * shove),
            spread: 55,
            rise: 48,
            reach: 26,
            life: 640,
            clock,
            seed,
        });
        clods(SIEGE_SOIL, 1.2, -8, 8, 95, 18, 0);
        clods(SIEGE_SAND, 1, -10, 8, 160, 24, 311);
    }

    // A cannon is struck: it shakes and flashes, and chips fly from the side the blow came from.
    siegeHit(e, snapshot, index) {
        const building = this.snapshot?.buildings.find((b) => b.id === e.targetId);
        if (!building || !this.siegeLook.drawn.has(e.targetId) || !this.combatFxVisible(e)) return;
        const side = this.blowSide(e, index),
            clock = snapshot.presentationClock,
            seed = HashUtil.hash(`${snapshot.tick}|chip|${index}`);
        EffectObjectFactory.attachClock({}, clock, 260);
        const now = this.presentationNow();
        this.siegeLook.struck(e.targetId, clock, side, now);
        // Chips at most this often per building, however many strike it.
        const record = this.siegeLook.drawn.get(e.targetId);
        if (
            record.chippedAt !== undefined &&
            now - record.chippedAt >= 0 &&
            now - record.chippedAt < 190
        )
            return;
        record.chippedAt = now;
        this.combatFxLook.chips({
            at: { x: building.x, y: building.y, side: building.side },
            size: 1,
            shift: { x: -side * 26, y: -14 - (seed % 28) },
            dir: -side,
            color: seed & 1 ? SIEGE_STONE : SIEGE_WOOD,
            count: 3,
            speed: 90,
            drop: 30,
            clock,
            seed,
        });
    }

    // A cannon falls: it swells and bursts and its own parts fly apart. False: not one that was drawn.
    siegeFall(e, snapshot, index) {
        const clock = snapshot.presentationClock,
            wreck = this.siegeLook.fell(e.x, e.y, clock);
        if (!wreck) return false;
        EffectObjectFactory.attachClock(wreck, clock, SiegeLook.wreckMs);
        const at = { x: e.x, y: e.y, side: e.side },
            seed = HashUtil.hash(`${snapshot.tick}|fall|${index}`),
            delay = SiegeLook.swellMs,
            high = { x: 0, y: -28 };
        this.combatFxLook.scorch({ at, size: 1, clock, delay, width: 120 });
        this.combatFxLook.boom({
            at,
            size: 1,
            shift: high,
            reach: 84,
            life: 150,
            clock,
            delay,
            seed,
        });
        this.combatFxLook.shock({ at, size: 1, reach: 130, clock, delay });
        this.combatFxLook.puffs({
            at,
            size: 1,
            shift: { x: 0, y: -10 },
            color: SIEGE_DUST,
            count: 16,
            spread: 78,
            rise: 30,
            reach: 28,
            life: 1400,
            clock,
            delay,
            seed,
        });
        for (const [i, color] of [SIEGE_STONE, SIEGE_WOOD].entries())
            this.combatFxLook.chips({
                at,
                size: 1,
                shift: high,
                dir: 0,
                color,
                count: 8,
                speed: 140,
                drop: 34,
                clock,
                delay,
                life: SiegeLook.wreckMs - delay,
                seed: seed ^ (i + 7),
            });
        this.triggerClientShake(7, 420, seed, e, snapshot);
        return true;
    }

    // The fallen cannons still on screen: swelling, then in pieces.
    drawWrecks() {
        // A building the match has dropped stands as last drawn until its fall is presented: no empty frame.
        const standing = (this._standingIds ??= new Set());
        standing.clear();
        for (const b of this.snapshot.buildings || [])
            if (b.alive !== false && b.hp > 0) standing.add(b.id);
        for (const record of this.siegeLook.pending(standing, this.presentationNow()))
            this.drawFallen(record.building, record.aim, null);
        for (const wreck of this.siegeLook.live()) {
            const age = wreck.clock.ageMs,
                b = wreck.building;
            this.drawFallen(b, wreck.aim, SiegeLook.wreckPose(Math.max(0, age), wreck.aim));
        }
    }
    drawFallen(b, aim, look) {
        if (!this.combatFxVisible(b)) return;
        const options = this.cannonArtOptions(b, { aim, fireAgeMs: Infinity });
        this.withWorldSpriteDepth({ x: b.x, y: 0, z: b.y }, () =>
            this.buildingArt.draw(b, { ...options, ...look }),
        );
    }
    // A blow on a building by a unit whose `motion` declares `siege`: its spark and ground ring where it meets
    // the wall, on the attacker's side. False: the plain impact draws.
    motionSiege(e, snapshot, index) {
        const style = this.motionOf(e.sourceType),
            source = this.grainActors.get(e.sourceId),
            unit = source?.lastUnit;
        if (!style?.siege || !source?.fxSize || unit?.id !== e.sourceId) return false;
        const dx = e.x - unit.x,
            side = this.viewX(e.x) < this.viewX(unit.x) ? -1 : 1,
            dy = e.y - unit.y,
            length = Math.hypot(dx, dy) || 1,
            dir = { x: side * Math.abs(dx / length), y: dy / length },
            at = { x: unit.x, y: unit.y, side: unit.side },
            shift = { x: dir.x * 34, y: dir.y * 12 },
            size = source.fxSize * 1.25,
            clock = snapshot.presentationClock;
        this.combatFxLook.thud({ at, size, shift, color: style.spark, clock });
        this.combatFxLook.hit({
            at,
            size,
            shift,
            dir: { x: -dir.x, y: -dir.y },
            juice: [0.86, 0.8, 0.66],
            color: style.spark,
            clock,
            seed: HashUtil.hash(`${snapshot.tick}|${index}|${e.targetId}`),
        });
        return true;
    }
    juiceOf(type) {
        return (
            GRAIN_SPRITES[type]?.motion?.juice ||
            UnitVisualDefinition.get(type)?.accent || [0.9, 0.82, 0.66]
        );
    }
    // The death of a unit whose sprite declares `motion`: its body swells and bursts into shards over a stain.
    motionDeath(e, snapshot, index) {
        const style = this.motionOf(e.entity),
            grain = this.grainActors.get(e.id),
            // The displayed state may have dropped it already: the record it was last drawn from stands in.
            unit = this.renderState.entity('unit', e.id) || grain?.lastUnit;
        if (!style || !grain?.fxSize || unit?.id !== e.id) return false;
        // A unit that blows up as it dies leaves no body to burst: the explosion draws.
        if (UnitDefinition.get(e.entity)?.selfDestruct) return true;
        this.burstBody(
            unit,
            grain,
            { x: e.x, y: e.y },
            snapshot.presentationClock,
            HashUtil.hash(`${snapshot.tick}|${index}|${e.id}`),
        );
        return true;
    }
    // The swell and burst of a declared body at ground `at`, timed by `clock`.
    burstBody(unit, grain, at, clock, seed) {
        const style = GRAIN_SPRITES[unit.type].motion,
            // Thrown away from the side it was last shoved to.
            side = grain.sway && grain.sway.pushV + grain.sway.push * 20 < 0 ? -1 : 1,
            pop = { ghost: { ...unit, alive: false, impactMotion: null }, clock, dir: side };
        EffectObjectFactory.attachClock(pop, clock, CombatFxLook.popMs);
        this.poppingUnits.set(unit.id, pop);
        this.combatFxLook.death({
            at: { x: at.x, y: at.y, side: unit.side },
            size: grain.fxSize,
            dir: { x: side, y: 0 },
            juice: this.juiceOf(unit.type),
            stain: style.stain || this.juiceOf(unit.type),
            clock,
            seed,
        });
    }
    // An effect clock on the presentation time, for what no simulation event starts.
    localClock() {
        const born = this.presentationNow(),
            renderer = this;
        return {
            expired: false,
            lifeMs: 0,
            get ageMs() {
                return renderer.presentationNow() - born;
            },
        };
    }
    // Follows a dead unit the simulation still moves. While it moves it is drawn as it is; from the moment it stops
    // it is drawn from a frozen copy (the simulation may drop it any tick) until it has greyed and faded: the unit
    // to draw, or null once it is gone.
    corpseShown(u, now) {
        const entity = this.renderState.model('unit', u.id, now)?.entity || u;
        let track = this.corpseTracks.get(u.id);
        if (!track)
            this.corpseTracks.set(
                u.id,
                (track = { stoppedAt: -1, frame: 0, ghost: null, burst: false }),
            );
        track.frame = this.corpseFrame;
        // The displayed sample can trail the death by a tick and not hold the motion yet: still in flight.
        if (!entity.impactMotion || !DeadUnitLook.landed(entity.impactMotion)) {
            track.stoppedAt = -1;
            this.releaseCorpse(track);
            this.corpseIds.add(u.id);
            return u;
        }
        if (track.burst) {
            this.corpseIds.add(u.id);
            return null;
        }
        // A declared unit that flew and came to rest bursts where it lies instead of greying.
        const grain = this.motionOf(u.type) ? this.grainActors.get(u.id) : null;
        if (grain?.fxSize && !UnitDefinition.get(u.type)?.selfDestruct) {
            track.burst = true;
            this.burstBody(u, grain, u, this.localClock(), HashUtil.hash(`rest|${u.id}`));
            return null;
        }
        if (track.stoppedAt < 0) track.stoppedAt = now;
        if (now - track.stoppedAt >= DeadUnitLook.totalMs) return null;
        if (!track.ghost) track.ghost = this.corpseGhost(u);
        this.corpseIds.add(u.id);
        return track.ghost;
    }
    // A frozen copy of a unit in a pooled record (every key overwritten, keys it no longer has cleared).
    corpseGhost(u) {
        const ghost = this.corpseGhostPool.pop() || {};
        for (const key in ghost) if (!(key in u)) ghost[key] = undefined;
        return Object.assign(ghost, u);
    }
    releaseCorpse(track) {
        if (track.ghost && this.corpseGhostPool.length < 128)
            this.corpseGhostPool.push(track.ghost);
        track.ghost = null;
    }
    // Milliseconds since a corpse stopped (it is greying), or -1 while it still moves or is not a corpse.
    corpseStoppedMs(id, now) {
        const track = this.corpseTracks.get(id);
        return track && track.stoppedAt >= 0 ? now - track.stoppedAt : -1;
    }

    // A flying corpse keeps a plain ground shadow (its height stays readable) but loses its team ring.
    // The blight mark of a displayed unit (sim/blight.js): -1 none, 0 blighted, up to 1 while it is being freed
    // (1: the mark is gone).
    blightFreeing(u) {
        const freed = this.blightFreed.get(u.id);
        if (freed) return Math.min(1, Math.max(0, freed.clock.ageMs) / BlightLook.freeMs);
        return u.blighted === true ? 0 : -1;
    }
    usesTeamRing(u) {
        return !!UnitVisualDefinition.get(u.type)?.billboard && !this.corpseIds.has(u.id);
    }
    drawUnitShadow(u, visibilityChecked = false) {
        const own = u.side === this.mySide();
        if (!visibilityChecked && !own && !this.visibleRaw(u.x, u.y)) return;
        const body = this.resolveRenderWorldPosition(u, 'unit');
        const groundWorld = this.resolveGroundShadowPosition(u, 'unit'),
            ground = this.projectRenderWorldPosition(groundWorld);
        const sc = this.sc(),
            r = this.unitRenderRadius(u);
        const height = Math.max(0, body.y - body.groundY),
            shrink = 1 / (1 + height / 220),
            alpha = RangeUtil.clamp(0.17 - height / 850, 0.06, 0.17);
        if (this.usesTeamRing(u)) {
            const ring = this.grainTeamRings[this.factionRelation(u.side)],
                rx = r * 1.05 * shrink,
                ry = rx * BattlefieldProjection.groundScale,
                C = this.vectorContext,
                m = this.grainTeamRingMatrix,
                previousColor = C.forceColor,
                previousAlpha = C.globalAlpha,
                previousDepth = C.depth,
                previousTest = C.depthTest,
                previousWrite = C.depthWrite,
                previousFunc = C.depthFunc;
            if (this.frame.length) {
                this.flush();
                this.begin();
            }
            m[0] = rx;
            m[1] = 0;
            m[2] = 0;
            m[3] = ry;
            m[4] = ground.x;
            m[5] = ground.y + r * 0.55;
            C.depth = this.spriteDepthForWorld(groundWorld, 0.0003);
            C.depthTest = !!this.passState.depthEnabled;
            C.depthWrite = false;
            C.depthFunc = this.passState.depthFunc || 'lequal';
            C.forceColor = null;
            C.globalAlpha = 1;
            try {
                C.drawMesh(ring, { transform: m });
                // The blight's ring lies around this one; it is drawn after every team ring (drawBlightRings).
                const grain = this.blightShown ? this.grainActors.get(u.id) : null;
                if (grain && grain.frame === this.grainActorFrame && grain.blight >= 0)
                    this.blightRings.push(m[4], m[5], rx, ry, C.depth, grain.idSeed, grain.blight);
            } finally {
                C.forceColor = previousColor;
                C.globalAlpha = previousAlpha;
                C.depth = previousDepth;
                C.depthTest = previousTest;
                C.depthWrite = previousWrite;
                C.depthFunc = previousFunc;
            }
            return;
        }
        this.withWorldSpriteDepth(
            groundWorld,
            () => {
                this.circle(
                    ground.x + 2 * sc,
                    ground.y + Math.max(1, 2 * sc),
                    r * 0.96 * shrink,
                    [0.04, 0.06, 0.08, alpha],
                    12,
                );
                this.circle(
                    ground.x,
                    ground.y,
                    r * 0.52 * shrink,
                    [0.04, 0.06, 0.08, alpha * 0.5],
                    10,
                );
            },
            0.0003,
        );
    }

    rebuildVisibilityCache() {
        if (!this.snapshot) return;
        for (const side of [0, 1]) VisibilityPolicy.field(this, side, this.snapshot);
        const pad = this.fogPad();
        if (!pad) this.outsideFogVision = null;
        else {
            const map = this.world.terrain.ensureVisionMap();
            if (this.outsideFogVision?.terrainMap !== map || this.outsideFogVision.pad !== pad)
                this.outsideFogVision = new OutsideFogVision(map, pad);
            this.outsideFogVision.update(this.snapshot);
        }
    }
    // How far beyond the map the fog mask reaches: the map look's fog reach in whole vision cells (0 = map only).
    fogPad() {
        return Math.ceil(this.mapLook.fogReach / VISION_CELL) * VISION_CELL;
    }
    // The vision fields a fog grid of that pad samples, in coordinates moved by the pad.
    fogFields(pad) {
        return pad ? this.outsideFogVision.fields : this.visionFields;
    }
    // The map's look belongs to the map alone: it is built when a map's first snapshot arrives, before that
    // map's first frame, and never again for that map (turning the view only changes the projection).
    syncMapLook() {
        const descriptor = this.snapshot?.mapDescriptor || null,
            theme = this.mapThemeOverride ?? descriptor?.theme,
            key = descriptor
                ? `${descriptor.topology}|${descriptor.seed}|${descriptor.width}x${descriptor.height}|${theme}`
                : '';
        if (key === this.mapLookKey) return;
        this.mapLookKey = key;
        this.mapLook.dispose(this);
        this.mapLook = mapLookFor(
            this,
            descriptor && theme !== descriptor.theme ? { ...descriptor, theme } : descriptor,
        );
        this.perfStats.mapLook = this.mapLook.stats || null;
    }
    setSnapshot(s, { liveTargets = false, snapTargets = false } = {}) {
        const old = this.snapshot;
        if (
            !old ||
            old.mapDescriptor?.seed !== s.mapDescriptor?.seed ||
            s.tick < old.tick ||
            (snapTargets && s.tick !== old.tick)
        ) {
            this.clearGrainActors();
            this.cornTrails.clear();
            this.cornTrailAnchors.clear();
            this.cornBursts.length = 0;
            this.ginkgoLook.reset();
            this.plumLook.reset();
            this.bowlingLook?.reset();
            this.milletBursts.length = 0;
            for (const track of this.corpseTracks.values()) this.releaseCorpse(track);
            this.corpseTracks.clear();
            this.combatFxLook.reset();
            this.poppingUnits.clear();
            this.siegeLook.reset();
            this.unitHealthLook.reset();
            this.blightFieldArt.reset();
        }
        if (snapTargets || !old) this.resetFogTransition();
        // The blight fields that changed on this tick (BlightFieldLook), at the tick's own time.
        if (s.blightField)
            this.blightFieldArt.follow(
                s.blightField.patches,
                s.tick * this.presentationTargetIntervalMs(s),
            );
        this.world = WorldContext.forState(s);
        this.snapshot = s;
        this.ginkgoLook.observe(s.ginkgoClouds);
        this.bowlingLook?.observe(s.bowlingBalls, s.events, s.tick);
        this.unitHealthLook.observe(s.units || [], s.tick);
        this.syncMapLook();
        if (!old || old.mapDescriptor?.seed !== s.mapDescriptor?.seed)
            this.cameraTop = this.clampCameraTop(Infinity);
        this.buildingArt.prune([
            ...s.buildings,
            ...this.siegeLook.live().map((wreck) => wreck.building),
            ...[...this.siegeLook.drawn.values()].map((record) => record.building),
        ]);
        this.stickyClingers.clear();
        this.mountedUnitIds.clear();
        for (const b of s.buildings) {
            const clinger = StickyCling.clingerOf(s, b);
            if (!clinger) continue;
            this.stickyClingers.set(b.id, clinger);
            this.mountedUnitIds.add(clinger.id);
        }
        // The snapshot has one authoritative rider per occupied muzzle.
        this.cannonRiders.clear();
        // FX anchors read the same snapshot as the riders, including offscreen units.
        this.snapshotUnitsById.clear();
        for (const u of s.units || []) {
            if (u.alive !== false) this.snapshotUnitsById.set(u.id, u);
            const cannon = CannonRider.boardedCannon(s, u);
            if (!cannon) continue;
            this.mountedUnitIds.add(u.id);
            this.cannonRiders.set(cannon.id, u);
        }
        for (const id of this.stickyAims.keys())
            if (!this.stickyClingers.has(id)) this.stickyAims.delete(id);
        // Aim/recoil is presentation-only. Never carry it across a map or backwards replay seek.
        if (!old || old.mapDescriptor?.seed !== s.mapDescriptor?.seed || s.tick < old.tick)
            this.launchRecoil.clear();
        for (const id of this.launchRecoil.keys())
            if (!s.buildings.some((b) => b.id === id && b.alive !== false))
                this.launchRecoil.delete(id);

        if (liveTargets) {
            // The sim bridge owns motion and lifetime. UI snapshots only refresh ordinary
            // visual metadata; they cannot introduce an identity ahead of its display time.
            if (!this.liveRenderTargets || !old || snapTargets)
                this.updatePresentationTargets(s, true);
            else this.renderState.updateMetadata(s);
            this.liveRenderTargets = true;
        } else {
            // Replay/snapshot-only consumers do not have the simulation bridge, so each
            // received snapshot becomes a presentation target through the same store.
            this.liveRenderTargets = false;
            this.updatePresentationTargets(s, !!snapTargets || !old);
        }

        this.rebuildVisibilityCache();
    }

    presentEvent(record, ageMs, { hud = false } = {}) {
        if (!this.snapshot) return null;
        const clock = { ageMs, lifeMs: 0, expired: false };
        const event = {
            ...record.payload,
            presentationTick: record.tick,
            presentationSequence: record.sequence,
        };
        const snapshot = { ...this.snapshot, events: [event], presentationClock: clock };
        this.processFloatingEvents(snapshot);
        this.processClientCombatEffects(snapshot);
        this.processLobImpactEvents(snapshot);
        this.processMilletEvents(snapshot);
        if (hud) LaunchPresentation.presentEvents(snapshot, this.mySide());
        return clock;
    }

    triggerClientShake(
        intensity = 2,
        duration = 140,
        seed = 1,
        event = null,
        snapshot = this.snapshot,
    ) {
        const dpr = Math.min(1.6, devicePixelRatio || 1),
            sh = this.shakeFxPool.acquire();
        const clock = snapshot.presentationClock;
        if (clock.ageMs >= duration) {
            this.shakeFxPool.release(sh);
            return;
        }
        EffectObjectFactory.attachClock(sh, clock, duration);
        sh.duration = Math.max(40, duration);
        sh.intensity = Math.max(0.5, intensity * dpr);
        sh.seed = Number(seed) || 1;
        this.shakeFx.push(sh);
        while (this.shakeFx.length > 8) this.shakeFxPool.release(this.shakeFx.shift());
        return sh;
    }

    // A popcorn burst on screen shakes lightly.
    triggerSelfDestructShake(e, snapshot, index) {
        const { shakeIntensity, shakeMs } = EffectObjectFactory.selfDestructBurst;
        this.triggerSingleShake(
            'selfDestruct',
            shakeIntensity,
            shakeMs,
            HashUtil.hash(`${snapshot.tick}|self-destruct|${index}`),
            e,
            snapshot,
        );
    }

    // One shake of a `kind` at a time, only for what is on screen: the new one replaces the previous at whichever
    // is stronger now, so a chain (popcorn) or a volley (landings) never adds up past a single one.
    triggerSingleShake(kind, intensity, ms, seed, e, snapshot) {
        if (!this.onScreenAuth(e.x, e.y, 0)) return;
        const dpr = Math.min(1.6, devicePixelRatio || 1);
        let remaining = 0,
            write = 0;
        for (const sh of this.shakeFx) {
            if (sh.single !== kind) {
                this.shakeFx[write++] = sh;
                continue;
            }
            const t = Math.min(1, sh.clock.ageMs / sh.duration);
            remaining = Math.max(remaining, (sh.intensity / dpr) * Math.pow(1 - t, 2));
            this.shakeFxPool.release(sh);
        }
        this.shakeFx.length = write;
        const sh = this.triggerClientShake(Math.max(intensity, remaining), ms, seed, e, snapshot);
        if (sh) sh.single = kind;
    }

    updateClientShake() {
        let sx = 0,
            sy = 0,
            write = 0;

        for (let i = 0; i < this.shakeFx.length; i++) {
            const sh = this.shakeFx[i],
                age = sh.clock.ageMs;
            if (sh.clock.expired) {
                this.shakeFxPool.release(sh);
                continue;
            }
            if (age >= sh.duration) {
                this.shakeFxPool.release(sh);
                continue;
            }

            const t = age / sh.duration;
            const amp = sh.intensity * Math.pow(1 - t, 2);
            const phase = age * 0.095 + (sh.seed % 997) * 0.013;
            sx += Math.sin(phase * 1.71) * amp;
            sy += Math.sin(phase * 2.33 + 1.7) * amp * 0.72;
            this.shakeFx[write++] = sh;
        }

        this.shakeFx.length = write;
        this.frameShakeX = sx;
        this.frameShakeY = sy;
    }

    processLobImpactEvents(snapshot) {
        if (!snapshot) return;
        for (const event of snapshot.events || []) {
            if (event.type !== 'unitLobExplosion' && event.type !== 'unitSelfDestruct') continue;
            if (!this.eventVisible(event)) continue;
            if (
                event.type === 'unitLobExplosion' &&
                UnitDefinition.get(event.sourceType)?.plumAcid
            ) {
                this.plumLook.impact(event, snapshot.presentationClock);
                continue;
            }
            if (
                event.type === 'unitLobExplosion' &&
                UnitDefinition.get(event.sourceType)?.ginkgoCloud
            ) {
                this.ginkgoLook.impact(event, snapshot.presentationClock);
                continue;
            }
            const tick = Number.isFinite(Number(event.presentationTick))
                ? Number(event.presentationTick)
                : snapshot.tick;
            const clock = snapshot.presentationClock,
                selfDestruct = event.type === 'unitSelfDestruct',
                lifeMs = selfDestruct
                    ? EffectObjectFactory.selfDestructBurst.lifeMs
                    : EffectObjectFactory.cornBurstLifeMs;
            if (clock.ageMs >= lifeMs) continue;
            const burst = {
                x: event.x,
                y: event.y,
                zFP: event.zFP,
                radius: event.radius,
                side: event.side,
                selfDestruct,
                big: selfDestruct && !!event.big,
                lifeMs,
                seed: HashUtil.hash(
                    String(event.projectileId || event.sourceId || '') + '|' + tick,
                ),
            };
            EffectObjectFactory.attachClock(burst, clock, lifeMs);
            this.cornBursts.push(burst);
        }
        if (this.cornBursts.length > 220) this.cornBursts.splice(0, this.cornBursts.length - 220);
    }
    processMilletEvents(snapshot) {
        if (!snapshot) return;
        for (const event of snapshot.events || []) {
            if (
                event.type !== 'launchLand' ||
                GRAIN_SPRITES[event.unit]?.landing !== 'ear-burst' ||
                event.index !== 0
            )
                continue;
            if (!this.eventVisible(event)) continue;
            const clock = snapshot.presentationClock;
            if (clock.ageMs >= EffectObjectFactory.milletBurstLifeMs) continue;
            const burst = {
                x: event.x,
                y: event.y,
                zFP: event.impactHeightFP,
                side: event.side,
                impactStyle: LaunchImpactArt.style(event.impactProfile),
            };
            EffectObjectFactory.attachClock(burst, clock, EffectObjectFactory.milletBurstLifeMs);
            this.milletBursts.push(burst);
        }
        if (this.milletBursts.length > 220)
            this.milletBursts.splice(0, this.milletBursts.length - 220);
    }
    addClientFx(kind, e, snapshot, index, extra = {}) {
        const eventTick = Number.isFinite(Number(e.presentationTick))
            ? Number(e.presentationTick)
            : snapshot.tick;
        const seed = HashUtil.hash(
            `${eventTick}|${index}|${kind}|${e.sourceType || e.unit || e.spell || ''}|` +
                `${Math.round(e.x || 0)}|${Math.round(e.y || 0)}`,
        );

        const fx = this.combatFxPool.acquire();
        fx.kind = kind;
        fx.x = Number(e.x) || 0;
        fx.y = Number(e.y) || 0;
        fx.x2 = Number(e.x2) || 0;
        fx.y2 = Number(e.y2) || 0;
        fx.sourceType = e.sourceType || e.unit || '';
        fx.targetType = e.targetType || e.entity || '';
        fx.entity = e.entity || '';
        fx.amount = Number(e.amount) || 0;
        fx.radius = Number(e.radius) || 0;
        fx.width = Number(e.width) || 0;
        fx.remaining = Math.max(0, Number(e.remaining) || 0);
        fx.spikeCount = Math.max(0, Math.round(Number(e.spikeCount) || 0));
        fx.durationTicks = Number(e.durationTicks) || 0;
        fx.sourceId = e.sourceId || null;
        fx.targetId = e.targetId || null;
        fx.travelMs = Number(e.travelMs) || 0;
        fx.arcHeight = Number(e.arcHeight) || 0;
        fx.retractMs = Number(e.retractMs) || 0;
        fx.pullTicks = Number(e.pullTicks) || 0;
        fx.fromX = Number(e.fromX) || 0;
        fx.fromY = Number(e.fromY) || 0;
        fx.fromX = Number.isFinite(Number(e.fromX)) ? Number(e.fromX) : null;
        fx.fromY = Number.isFinite(Number(e.fromY)) ? Number(e.fromY) : null;
        fx.isBuilding = !!e.isBuilding;
        fx.points = Array.isArray(e.points) ? e.points.map((p) => ({ ...p })) : null;
        fx.side = e.side;
        fx.seed = seed;
        const extraKeys = extra && Object.keys(extra);
        if (extraKeys?.length) {
            fx._extraKeys = extraKeys;
            for (const k of extraKeys) fx[k] = extra[k];
        }
        const lifeMs = EffectObjectFactory.combatLife(fx);
        const clock = snapshot.presentationClock;
        if (clock.ageMs >= lifeMs) {
            this.combatFxPool.release(fx);
            return;
        }
        EffectObjectFactory.attachClock(fx, clock, lifeMs);
        this.combatFx.push(fx);

        while (this.combatFx.length > 220) this.combatFxPool.release(this.combatFx.shift());
    }

    processClientCombatEffects(snapshot) {
        if (!snapshot || !this.fxCtx) return;

        const mySide = this.mySide();
        let index = snapshot.events?.[0]?.presentationSequence ?? 0;

        for (const e of snapshot.events || []) {
            const x = Number(e.x),
                y = Number(e.y);
            const visible =
                e.side === mySide ||
                (e.type === 'antiAirHit' && e.targetSide === mySide) ||
                (Number.isFinite(x) && Number.isFinite(y) && this.eventVisible(e));
            if (!visible) {
                index++;
                continue;
            }

            if (e.type === 'harvestDelivered') {
                if (Number.isFinite(e.contactX) && Number.isFinite(e.contactY)) {
                    this.addClientFx(
                        'harvestHandoff',
                        {
                            ...e,
                            x: e.contactX,
                            y: e.contactY,
                            x2: e.x,
                            y2: e.y,
                            sourceId: e.unitId,
                        },
                        snapshot,
                        index,
                        { resource: e.resource },
                    );
                    this.combatFxLook.puffs({
                        at: { x: e.contactX, y: e.contactY, side: e.side },
                        size: 1,
                        color: e.resource === 'premium' ? SIEGE_DUST : SIEGE_SAND,
                        count: 3,
                        spread: 7,
                        rise: 9,
                        reach: 5,
                        life: 240,
                        clock: snapshot.presentationClock,
                        seed: HashUtil.hash(`${snapshot.tick}|harvest|${e.unitId}`),
                    });
                }
            } else if (e.type === 'hit') {
                if (UnitDefinition.get(e.sourceType)?.rapidHitscan) {
                    // Light infantry fire owns a short cue, shared with the hit's presentation clock.
                    if (!e.suppressImpactFx && !e.ambient) {
                        this.addClientFx('rapidHitscanTravel', e, snapshot, index, {
                            fromX: e.presentationSource?.x,
                            fromY: e.presentationSource?.y,
                            sourceSide: e.sourceSide,
                        });
                        if (!e.isBuilding) this.motionHit(e, snapshot, index);
                    }
                    index++;
                    continue;
                }
                if (e.isBuilding && !e.ambient) this.siegeHit(e, snapshot, index);
                const motion =
                    !e.suppressImpactFx &&
                    !e.ambient &&
                    (e.isBuilding
                        ? this.motionSiege(e, snapshot, index)
                        : this.motionHit(e, snapshot, index));
                const sourceType = e.sourceType || '';
                const attackVisual = AttackPresentationDefinition.forSource(sourceType),
                    impactPreset = AttackPresentationDefinition.impactPreset(sourceType);
                if (
                    !motion &&
                    attackVisual.travel === 'none' &&
                    attackVisual.sourceMotion &&
                    e.sourceId
                ) {
                    const source = e.presentationSource;
                    if (source?.alive)
                        this.addClientFx(
                            'meleeSourceMotion',
                            { ...e, x: source.x, y: source.y, x2: e.x, y2: e.y },
                            snapshot,
                            index,
                            { motion: attackVisual.sourceMotion },
                        );
                }
                if (attackVisual.travel === 'hitscan' && !e.suppressImpactFx) {
                    const source = e.presentationSource;
                    if (source?.alive) {
                        const dx = e.x - source.x,
                            dy = e.y - source.y,
                            length = Math.hypot(dx, dy) || 1;
                        const recoil = {
                            presentationTick: this.presentationEventTick(e, snapshot),
                            dx: dx / length,
                            dy: dy / length,
                            power: 0,
                        };
                        if (snapshot.presentationClock.ageMs < 260) {
                            EffectObjectFactory.attachClock(
                                recoil,
                                snapshot.presentationClock,
                                260,
                            );
                            this.launchRecoil.set(source.id, recoil);
                        }
                        this.addClientFx(
                            'hitscanTravel',
                            { ...e, x: source.x, y: source.y, x2: e.x, y2: e.y, side: source.side },
                            snapshot,
                            index,
                            { aimDx: dx / length, aimDy: dy / length },
                        );
                    }
                }
                if (!motion && !e.suppressImpactFx)
                    this.addClientFx('meleeImpact', e, snapshot, index, {
                        impactScale: impactPreset.scale,
                    });
                // Ground that hurts every second (BlightField, `ambient`) does not shake the screen.
                if (e.side === mySide && !e.ambient)
                    this.triggerClientShake(
                        1.5,
                        90,
                        HashUtil.hash(`${snapshot.tick}|hurt|${index}`),
                        e,
                        snapshot,
                    );
            } else if (e.type === 'basicSplashImpact') {
                this.addClientFx('basicSplashImpact', e, snapshot, index);
            } else if (e.type === 'heroLandingStrike') {
                // Each circle of a hero's landing strike: berries for a scattered strike, a shock ring otherwise.
                const berries = !!LaunchRules.grain(e.unit)?.landingStrike?.scatter,
                    impactStyle = LaunchImpactArt.style(e.impactProfile);
                for (const blast of e.blasts)
                    this.addClientFx(
                        berries ? 'fruitBerryImpact' : 'launchBlast',
                        { ...blast, unit: e.unit, sourceId: e.sourceId },
                        snapshot,
                        index,
                        {
                            hits: blast.hits,
                            groundRing: true,
                            impactHeightFP: e.impactHeightFP,
                            impactStyle,
                        },
                    );
                this.landingShake(e, snapshot, index, impactStyle);
            } else if (e.type === 'heroRollHit') {
                if (!this.motionEventHit(e, snapshot, index))
                    this.addClientFx('meleeImpact', e, snapshot, index, { impactScale: 1.5 });
            } else if (e.type === 'rollingImpact') {
                this.motionEventHit(e, snapshot, index);
            } else if (e.type === 'fruitBerryLand') {
                this.addClientFx('fruitBerryImpact', e, snapshot, index);
            } else if (e.type === 'fruitProjectileHit' && e.echo) {
                // A boomerang's doubled return hit (HeroPassive echoHit) flashes gold where it struck.
                this.addClientFx('heroEchoFlash', e, snapshot, index);
            } else if (e.type === 'heroAuraHeal') {
                // Each ally a grape aura healed (HeroAllyAura regen) sends up purple drops.
                for (const healed of e.healed)
                    this.addClientFx(
                        'heroAuraRegen',
                        { ...healed, side: e.side, sourceId: e.sourceId, unit: e.unit },
                        snapshot,
                        index,
                    );
            } else if (e.type === 'heroKillEffect') {
                // A hero's kill effect (HeroKillEffect): juice drops fly from the fallen soldier into a healing hero,
                // a gold ring marks a filled attack counter. A bounce berry draws as its own fruit shot.
                if (e.heal !== null)
                    this.addClientFx(
                        'heroKillJuice',
                        { ...e, x2: e.heroX, y2: e.heroY },
                        snapshot,
                        index,
                    );
                if (e.charged)
                    this.addClientFx(
                        'heroKillCharge',
                        { ...e, x: e.heroX, y: e.heroY },
                        snapshot,
                        index,
                    );
            } else if (e.type === 'unitThornHit') {
                this.motionEventHit(e, snapshot, index);
                this.addClientFx('thornImpact', e, snapshot, index, {
                    id: 'thorn-impact:' + e.projectileId,
                    // A heavy thorn (campaign upgrade heavyThorn) bursts as much larger as it is thicker.
                    impactScale: e.heavy ?? 1,
                    impactHeightFP: e.zFP,
                    eventTick: Number.isFinite(Number(e.presentationTick))
                        ? Number(e.presentationTick)
                        : snapshot.tick,
                    thornReplayClock: null,
                });
            } else if (e.type === 'blightFreed') {
                // A unit freed from the blight (Blight.free): its soot is blown off over BlightLook.freeMs. The units
                // freed on one tick share one `together` record, which thins each one's soot (BlightLook.freeMotes).
                let together = this.blightFreedTogether;
                if (together?.tick !== e.presentationTick)
                    together = this.blightFreedTogether = { tick: e.presentationTick, count: 0 };
                together.count++;
                const freed = { together };
                EffectObjectFactory.attachClock(
                    freed,
                    snapshot.presentationClock,
                    BlightLook.freeMs,
                );
                this.blightFreed.set(e.id, freed);
            } else if (e.type === 'fogArrive') {
                // An announced fog has appeared (FogArrival): the soot that gathered lifts off it.
                this.addClientFx('fogArrivalLift', e, snapshot, index);
            } else if (e.type === 'death') {
                // A unit that dies flying has no burst: it greys and fades where it stops (DeadUnitLook).
                if (
                    !DeadUnitLook.flying(this.renderState.entity('unit', e.id)) &&
                    !this.motionDeath(e, snapshot, index)
                )
                    // A creature of its own picture (the black fog) scatters into soot.
                    this.addClientFx(
                        UnitVisualDefinition.get(e.entity)?.look ? 'sporeSacBurst' : 'deathBurst',
                        e,
                        snapshot,
                        index,
                    );
            } else if (e.type === 'whisperTurn' || e.type === 'blightRootPlanted') {
                this.addClientFx('whisperTurn', e, snapshot, index);
            } else if (e.type === 'unitSelfDestruct') {
                this.addClientFx('selfDestructBurst', e, snapshot, index, {
                    impactHeightFP: e.zFP,
                    big: !!e.big,
                });
                this.triggerSelfDestructShake(e, snapshot, index);
            } else if (e.type === 'buildingDeath') {
                if (this.siegeFall(e, snapshot, index)) {
                    index++;
                    continue;
                }
                // A spore sac and a blight root burst into soot; every other building breaks into rubble.
                const struck = BuildingDefinition.get(e.entity);
                this.addClientFx(
                    struck?.sporeSac || struck?.blightRoot ? 'sporeSacBurst' : 'buildingBurst',
                    e,
                    snapshot,
                    index,
                );
                this.triggerClientShake(
                    3.5,
                    180,
                    HashUtil.hash(`${snapshot.tick}|building|${index}`),
                    e,
                    snapshot,
                );
            } else if (e.type === 'constructionHit') {
                this.addClientFx(
                    'constructionHit',
                    { ...e, x: e.contactX ?? e.x, y: e.contactY ?? e.y },
                    snapshot,
                    index,
                    {
                        spend: e.spend,
                        workAdded: e.workAdded,
                        eventTick: e.presentationTick ?? snapshot.tick,
                    },
                );
            } else if (e.type === 'launchFire' || e.type === 'mortarFire') {
                this.launchFireFx(e, snapshot, index);
            } else if (e.type === 'antiAirHit') {
                this.antiAirHitFx(e, snapshot, index);
            } else if (e.type === 'unitBurstShot' || e.type === 'upgradeFanShot') {
                // A burst's seed, and the campaign upgrade's fan seeds beside it (UpgradeInterceptFan).
                this.addClientFx('unitBurstShot', e, snapshot, index, {
                    impactHeightFP: e.heightFP,
                    sourceHeightFP: e.fromHeightFP,
                });
            } else if (e.type === 'launchLand' && e.index === 0 && e.fallDamage != null) {
                this.addClientFx('emergencyLanding', e, snapshot, index, {
                    impactHeightFP: e.impactHeightFP,
                });
            } else if (e.type === 'launchSplit') {
                this.addClientFx('launchBlast', e, snapshot, index, {
                    peak: 1,
                    hits: 0,
                    groundRing: false,
                    impactHeightFP: e.impactHeightFP,
                    impactStyle: LaunchImpactArt.style(null),
                });
            } else if (e.type === 'launchImpact') {
                this.launchImpactFx(e, snapshot, index);
            } else if (e.type === 'upgradeEchoShock') {
                // A campaign upgrade's second landing shock (UpgradeEchoShock): the landing's blast ring again.
                const impactStyle = LaunchImpactArt.style(e.impactProfile);
                this.addClientFx('launchBlast', e, snapshot, index, {
                    peak: e.peak,
                    hits: e.hits,
                    impactHeightFP: e.impactHeightFP,
                    impactStyle,
                });
                this.landingShake(e, snapshot, index, impactStyle);
            } else if (e.type === 'upgradeHitBlock') {
                this.addClientFx('upgradeHitBlock', e, snapshot, index);
            } else if (e.type === 'upgradeChainCharge' || e.type === 'upgradeWallRebound') {
                // A peanut chain starting (UpgradeChainCharge), a coconut's lossless bounce (RollingBody wallRebound).
                this.addClientFx(e.type, e, snapshot, index);
            } else if (e.type === 'upgradeShellShards') {
                // A walnut's shell shards (UpgradeShellShards): the flying shards and the reach on the ground.
                this.addClientFx('upgradeShellShards', e, snapshot, index);
                this.addClientFx('upgradeShardRing', e, snapshot, index);
            } else if (e.type === 'upgradeFirstStrike') {
                // A campaign upgrade's doubled strike (UpgradeFirstStrike): the heavier hit mark, on that hit alone.
                this.addClientFx('meleeImpact', e, snapshot, index, { impactScale: 1.5 });
            } else if (e.type === 'leapLand' && this.leapMarkOf(e)) {
                // A soldier's own landing mark (sprite `leapLandMark`): small and short, under its blows' stars.
                this.addClientFx('leapLandMark', e, snapshot, index, {
                    impactHeightFP: e.impactHeightFP,
                    mark: this.leapMarkOf(e),
                });
                if (e.widened) this.addClientFx('upgradeLeapRing', e, snapshot, index);
            } else if (
                e.type === 'leapLand' ||
                e.type === 'heroRollLand' ||
                e.type === 'mortarImpact'
            ) {
                const impactStyle = LaunchImpactArt.style(e.impactProfile);
                this.addClientFx('launchBlast', e, snapshot, index, {
                    peak: 1,
                    hits: e.hits ?? 1,
                    groundRing: e.type !== 'leapLand',
                    impactHeightFP: e.impactHeightFP,
                    impactStyle,
                });
                this.landingShake(e, snapshot, index, impactStyle);
                // A leap landing widened by its campaign upgrade also marks its whole reach on the ground.
                if (e.widened) this.addClientFx('upgradeLeapRing', e, snapshot, index);
            } else if (e.type === 'launchOverheat') {
                const b = e.presentationSource,
                    aim = b ? this.cannonAim(b) : { dx: 0, dy: -1 };
                this.addClientFx('launchMuzzle', e, snapshot, index, {
                    power: 0,
                    mode: 'overheat',
                    shot: 0,
                    cannonId: e.cannonId,
                    cannonType: e.cannonType,
                    aimDx: aim.dx,
                    aimDy: aim.dy,
                });
            }
            index++;
        }
    }
    // The landing mark declared by the leaping soldier's art; undefined draws the shared landing blast.
    leapMarkOf(e) {
        return GRAIN_SPRITES[e.sourceType]?.leapLandMark;
    }
    antiAirHitFx(e, snapshot, index) {
        const cannon = !!BuildingDefinition.get(e.sourceType);
        const dx = e.x - e.fromX,
            dy = e.y - e.fromY,
            length = Math.hypot(dx, dy) || 1;
        const aim = { dx: dx / length, dy: dy / length };
        if (
            cannon &&
            snapshot.presentationClock.ageMs < 260 &&
            (e.side === this.mySide() || this.visibleRaw(e.fromX, e.fromY))
        ) {
            const recoil = {
                ...aim,
                presentationTick: this.presentationEventTick(e, snapshot),
                power: 0,
            };
            EffectObjectFactory.attachClock(recoil, snapshot.presentationClock, 260);
            this.launchRecoil.set(e.sourceId, recoil);
        }
        this.addClientFx(e.destroyed ? 'shellIntercepted' : 'antiAirHit', e, snapshot, index, {
            impactHeightFP: e.heightFP,
            projectileId: e.projectileId,
            cannon,
            aim,
        });
    }
    // The firing moment: muzzle flash and smoke at the cannon, a kick on the cannon itself, and a
    // camera shake that grows with the charge. Later shells of a burst are lighter; a shotgun flashes once.
    launchFireFx(e, snapshot, index) {
        const power = RangeUtil.clamp(Number(e.power) || 0, 0, 1),
            mode = e.mode || 'single',
            first = !(e.shot > 0);
        const dx = Number(e.aimX) - e.x,
            dy = Number(e.aimY) - e.y,
            len = Math.hypot(dx, dy) || 1;
        const eventTick = this.presentationEventTick(e, snapshot);
        const recoil = {
            presentationTick: eventTick,
            dx: dx / len,
            dy: dy / len,
            power,
        };
        if (snapshot.presentationClock.ageMs < 260) {
            EffectObjectFactory.attachClock(recoil, snapshot.presentationClock, 260);
            this.launchRecoil.set(e.cannonId, recoil);
        }
        if (mode !== 'shotgun' || first) this.siegeFire(e, snapshot, dx / len, dy / len);
        if (mode !== 'shotgun' || first)
            this.addClientFx('launchMuzzle', { ...e, x2: e.aimX, y2: e.aimY }, snapshot, index, {
                power,
                mode,
                shot: e.shot || 0,
                cannonId: e.cannonId,
                cannonType: e.cannonType,
                aimDx: dx / len,
                aimDy: dy / len,
            });
        if (mode === 'shotgun' && !first) return;
        const weight = (first ? 1 : 0.55) * (mode === 'shotgun' ? 1.25 : 1);
        this.triggerClientShake(
            (1.2 + 3.8 * power) * weight,
            EffectObjectFactory.fireShakeDuration(power),
            HashUtil.hash(`${snapshot.tick}|fire|${index}`),
            e,
            snapshot,
        );
    }
    // The shell impact and its packaging opening are separate from the arriving soldiers.
    launchImpactFx(e, snapshot, index) {
        const impactStyle = LaunchImpactArt.style(e.impactProfile),
            peak = Number(e.peak) || 1,
            hits = Number(e.hits) || 0;
        const dx = Number(e.dirX),
            dy = Number(e.dirY),
            angle = Number.isFinite(dx) && Number.isFinite(dy) ? Math.atan2(dy, dx) : 0;
        const earBurst = GRAIN_SPRITES[e.unit]?.landing === 'ear-burst';
        // The hero draws its own landing strike. An ear-burst shows its damage ring here and scatters on deployment.
        if (e.radius > 0) {
            this.addClientFx('launchBlast', e, snapshot, index, {
                peak,
                hits,
                impactHeightFP: e.impactHeightFP,
                impactStyle,
                earBurst,
            });
            if (!earBurst) this.siegeLanding(e, snapshot, index, impactStyle?.shove ?? 0.7);
            this.landingShake(e, snapshot, index, impactStyle);
        }
        if (!earBurst)
            this.addClientFx('launchBundleBreak', e, snapshot, index, {
                id: 'bundle:' + e.projectileId,
                grainType: e.unit,
                angle,
                impactHeightFP: e.impactHeightFP,
                impactStyle,
            });
    }
    landingShake(e, snapshot, index, impactStyle) {
        const shove = impactStyle?.shove;
        if (!shove) return;
        const duration = Math.round(70 + 125 * shove);
        if (snapshot.presentationClock.ageMs >= duration) return;
        this.triggerSingleShake(
            'landing',
            0.45 + 2.5 * shove * shove,
            duration,
            HashUtil.hash(`${snapshot.tick}|landing|${index}`),
            e,
            snapshot,
        );
    }
    // A held cannon keeps the aim it had when the soldier wrapped its muzzle.
    cannonAim(b) {
        const clinger = this.stickyClingers.get(b.id);
        if (!clinger) return this.freeCannonAim(b);
        const key = clinger.id + ':' + clinger.stickyCling.endTick;
        let held = this.stickyAims.get(b.id);
        if (held?.key !== key)
            this.stickyAims.set(b.id, (held = { key, aim: this.freeCannonAim(b) }));
        return held.aim;
    }
    // A held cannon's pose this frame; the wrap itself is drawn on the overlay above the outpost
    // marker and label (drawStickyWrapOverlay), because it is the only sign the cannon cannot fire.
    drawStickyWrap(b, cannon) {
        const clinger = this.stickyClingers.get(b.id);
        // The clinging soldier's own renderer draws the wrap; poses are stored as renderer, cannon pairs.
        if (clinger) {
            this.stickyWrapPoses.push(this.spriteRenderers[clinger.type], cannon);
            this.noteMountedUnit(clinger, cannon);
        }
    }
    // The blight's spore sac (sim/spore-sac.js), a placeholder (BlightLook.drawSac): a pouch standing on its ground
    // shadow, a thread to each of its captives. Its soot is noted like a mounted soldier's and drawn with every other mote (drawBlightSoot).
    drawSporeSac(b) {
        const { size } = BuildingDefinition.get(b.type),
            look = BLIGHT_LOOK.sac,
            radius = size * this.sc(),
            [x, groundY] = this.worldToPx(this.viewX(b.x), this.viewY(b.y)),
            y = groundY - radius * look.lift;
        this.drawGroundCircle(b.x, b.y, size * 1.15, { fill: look.shadow, segments: 20 });
        // Each captive (SporeSac `unit.sporeSac`) is tied to the sac by a thin thread along the ground.
        const width = Math.max(1, look.tetherWidth * this.sc());
        for (const u of this.snapshot.units) {
            if (u.sporeSac !== b.id || !u.alive) continue;
            const [ux, uy] = this.worldToPx(this.viewX(u.x), this.viewY(u.y));
            this.line(x, groundY, ux, uy, width, look.tether);
        }
        this.worldMaterials.applyMesh(
            this.vectorContext,
            this.mapLook.materialTexture,
            SurfaceMaterial.leaf,
            () => this.blightArt.drawSac(this.sporeSacDisc, x, y, radius),
        );
        if (this.worldMaterials.enabled) this.worldMaterials.activeBuildings.add(b.type);
        this.blightMounted.push(b, x, y, radius, this._renderDepth ?? 0, 0);
    }
    // A blighted soldier on a muzzle (clinging to it or riding it) is not in the grain list: its soot is noted here
    // from the cannon's pose and drawn with every other mote (drawBlightSoot). It has no ring, as it does not stand
    // on the ground.
    noteMountedUnit(u, cannon) {
        this.mountedUnitAnchors.set(u.id, cannon.muzzle);
        const freeing = this.blightFreeing(u);
        if (freeing < 0 || freeing >= 1) return;
        if (u.side !== this.mySide() && !this.visibleRaw(u.x, u.y)) return;
        const half =
            this.unitRenderRadius(u) *
            GRAIN_SPRITE_BASE_SCALE *
            (UnitVisualDefinition.get(u.type)?.visualScale || 1) *
            150;
        this.blightMounted.push(
            u,
            cannon.muzzle.x + cannon.muzzleDir.x * half * 0.5,
            cannon.muzzle.y + cannon.muzzleDir.y * half * 0.5,
            half,
            this._renderDepth ?? 0,
            freeing,
        );
    }
    drawStickyWrapOverlay(ctx = this.fxCtx) {
        const poses = this.stickyWrapPoses;
        for (let i = 0; i < poses.length; i += 2) poses[i].drawWrapOverlay(ctx, poses[i + 1]);
        poses.length = 0;
    }
    // BuildingArt.draw calls this inside the cannon's own part order: 'body' where the barrel
    // occludes it correctly, 'hands' on the rim after the whole cannon.
    drawCannonRider(rider, pose, part) {
        if (part === 'body') this.noteMountedUnit(rider, pose);
        const C = this.vectorContext;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        this.spriteRenderers[rider.type].drawRide(
            pose,
            this.isFriendlySide(rider.side),
            part,
            this._renderDepth ?? 0,
        );
    }
    // Screen pixels per sprite sheet unit for a standing soldier of this type.
    grainSpriteScale(type) {
        return (
            this.unitRenderRadius({ type }) *
            GRAIN_SPRITE_BASE_SCALE *
            (UnitVisualDefinition.get(type)?.visualScale || 1) *
            (GRAIN_SPRITES[type]?.artScale || 1)
        );
    }
    // World-space aim remains outside the deterministic simulation and survives the short recoil clip.
    freeCannonAim(b) {
        const hold = LaunchPresentation.hold,
            preview = this.launchPreview,
            primary = hold?.cannonId === b.id,
            support =
                preview?.hold === hold && preview?.groups.some(({ cannon }) => cannon.id === b.id);
        if (
            !ReplayPresentation.replayPlayer &&
            (primary || support) &&
            this.isFriendlySide(b.side)
        ) {
            const dx = (primary ? hold.aimX : preview.aim.x) - b.x,
                dy = (primary ? hold.aimY : preview.aim.y) - b.y,
                length = Math.hypot(dx, dy);
            if (length > 0.001) return { dx: dx / length, dy: dy / length };
        }
        const shot = this.launchRecoil.get(b.id);
        if (shot && !shot.clock.expired && shot.clock.ageMs < 260)
            return { dx: shot.dx, dy: shot.dy };
        // A boarding cannon rider has already locked where it flies.
        const rider = this.cannonRiders.get(b.id);
        if (rider) {
            const dx = rider.cannonRide.aimX - b.x,
                dy = rider.cannonRide.aimY - b.y,
                length = Math.hypot(dx, dy);
            if (length > 0.001) return { dx: dx / length, dy: dy / length };
        }
        // In-flight aim is recoverable from a snapshot, including a replay seek. Idle cannons face the enemy base.
        const pods = this.snapshot.projectiles;
        for (let i = pods.length - 1; i >= 0; i--) {
            const p = pods[i];
            if (p.owner !== b.id || !p.payload) continue;
            const dx = p.lockedAimX - p.launchX,
                dy = p.lockedAimY - p.launchY,
                length = Math.hypot(dx, dy);
            if (length > 0.001) return { dx: dx / length, dy: dy / length };
        }
        const target = Object.hasOwn(b, 'presentationTarget')
            ? b.presentationTarget
            : b.targetId &&
              ((this.snapshot.units || []).find((u) => u.id === b.targetId && u.alive !== false) ||
                  (this.snapshot.buildings || []).find(
                      (v) => v.id === b.targetId && v.alive !== false,
                  ));
        if (target) {
            const dx = target.x - b.x,
                dy = target.y - b.y,
                length = Math.hypot(dx, dy) || 1;
            return { dx: dx / length, dy: dy / length };
        }
        const enemy = this.snapshot.buildings.find(
            (v) =>
                v.side === 1 - b.side && v.alive !== false && BuildingDefinition.isMainBase(v.type),
        );
        const dx = enemy ? enemy.x - b.x : 0,
            dy = enemy ? enemy.y - b.y : b.side === 0 ? -1 : 1,
            length = Math.hypot(dx, dy) || 1;
        return { dx: dx / length, dy: dy / length };
    }
    cannonArtOptions(b, { aim = this.cannonAim(b), fireAgeMs, power } = {}) {
        const [x, y] = this.worldToPx(this.viewX(b.x), this.viewY(b.y)),
            shot = this.launchRecoil.get(b.id),
            flip = this.orientationRole() === 'guest' ? -1 : 1;
        const impact = this.constructionImpact(b),
            compression = impact ? impact.pulse * (impact.fx.spend > 0 ? 0.06 : 0.025) : 0;
        const rider = this.cannonRiders.get(b.id),
            shownRider =
                rider && (rider.side === this.mySide() || this.visibleRaw(rider.x, rider.y));
        const siege = this.siegeLook.pose(b.id);
        return {
            body: siege.body,
            flash: siege.flash,
            ...(shownRider
                ? { rider: (pose, part) => this.drawCannonRider(rider, pose, part) }
                : {}),
            x: x + this.constructionWobble(impact),
            y: y + compression * 10 * this.sc(),
            sc: this.sc() * (1 - compression),
            own: this.isFriendlySide(b.side),
            type: b.type,
            aim: { dx: aim.dx * flip, dy: aim.dy * flip },
            fireAgeMs: fireAgeMs ?? (shot && !shot.clock.expired ? shot.clock.ageMs : Infinity),
            power: power ?? shot?.power ?? 0,
        };
    }
    processFloatingEvents(snapshot) {
        if (!snapshot || !this.fxCtx) return;

        const side = this.mySide();
        let index = snapshot.events?.[0]?.presentationSequence ?? 0;

        for (const e of snapshot.events || []) {
            let kind = null,
                text = '',
                amount = 0;

            // A death follows its killing blow: that blow's number becomes the larger, longer one.
            if (e.type === 'death')
                this.markKillingNumber(e.id, this.presentationEventTick(e, snapshot));

            // A burst and one burn of a flame each show one damage number (their hits follow in the same tick).
            if (
                e.type === 'unitSelfDestruct' ||
                e.type === 'breathPulse' ||
                e.type === 'chainPulse' ||
                e.type === 'ginkgoCloudPulse' ||
                // The blight field's harm (BlightField): one number for everything it hurt this second.
                e.type === 'blightFieldPulse'
            ) {
                this.openAreaHitGroup(e, this.presentationEventTick(e, snapshot));
                index++;
                continue;
            }
            if (e.type === 'hit' && e.amount > 0) {
                // 적/중립 피해 숫자는 실제 시야가 있을 때만 보여 Fog 정보를 새지 않게 한다.
                if (!this.eventVisible(e)) {
                    index++;
                    continue;
                }
                kind = e.side === side ? 'damageTaken' : 'damageDealt';
                amount = e.amount;
                text = `${e.amount}`;
            } else if (e.type === 'dodge' || e.type === 'graze') {
                if (!this.eventVisible(e)) {
                    index++;
                    continue;
                }
                kind = 'dodge';
                text = translate('빗나감');
            } else if (e.type === 'heroLevelUp') {
                // A hero's level-up rises above it in gold (HeroGrowth).
                if (!this.eventVisible(e)) {
                    index++;
                    continue;
                }
                kind = 'heroLevelUp';
                text = `Lv ${e.level}!`;
            } else if (e.type === 'heroKillEffect' && e.heal > 0) {
                // The health a kill effect gave back rises green above the hero.
                if (!this.eventVisible(e)) {
                    index++;
                    continue;
                }
                kind = 'heroHeal';
                amount = e.heal;
                text = `+${e.heal}`;
            }

            if (!kind) {
                index++;
                continue;
            }

            const eventTick = Number.isFinite(Number(e.presentationTick))
                ? Number(e.presentationTick)
                : snapshot.tick;
            const seed = HashUtil.hash(
                `${eventTick}|${index}|${kind}|${Math.round(e.x)}|${Math.round(e.y)}|${amount}`,
            );
            const group =
                kind === 'dodge' || kind === 'heroHeal' ? null : this.areaHitGroups.get(e.sourceId);
            const grouped = group?.tick === eventTick;
            if (grouped && group.float?.group === group) {
                // One number per burst: "-40 ×6" (or the total when the amounts differ).
                const f = group.float;
                group.count++;
                group.targets.add(e.targetId);
                group.total += amount;
                if (amount !== group.amount) group.amount = null;
                f.amount = group.total;
                f.text =
                    group.amount == null ? `${group.total}` : `${group.amount} ×${group.count}`;
                index++;
                continue;
            }
            // A hero's heals in one tick (a landing that finishes a crowd) add up to one green number.
            const heal =
                kind === 'heroHeal' &&
                this.floatFx.findLast(
                    (f) =>
                        f.kind === 'heroHeal' &&
                        f.presentationTick === eventTick &&
                        f.group?.sourceId === e.sourceId,
                );
            if (heal) {
                heal.amount += amount;
                heal.text = `+${heal.amount}`;
                index++;
                continue;
            }
            const f = this.floatFxPool.acquire();
            f.x = kind === 'heroHeal' ? e.heroX : e.x;
            f.y = kind === 'heroHeal' ? e.heroY : e.y;
            f.kind = kind;
            f.text = text;
            f.amount = amount;
            f.spread = (seed % 1000) / 1000 - 0.5;
            f.dir = this.blowSide(e, seed);
            f.targetId = e.targetId || null;
            f.presentationTick = eventTick;
            f.kill = false;
            if (kind === 'heroHeal') {
                f.presentationTick = eventTick;
                f.group = { sourceId: e.sourceId };
            }
            if (grouped) {
                f.x = group.x;
                f.y = group.y;
                f.lift = (seed >>> 12) % 3;
                f.targetId = null;
                f.group = group;
                group.float = f;
                group.targets = new Set([e.targetId]);
                group.count = 1;
                group.amount = amount;
                group.total = amount;
            }
            const lifeMs = FloatingTextPresentationDefinition.get(kind).lifeMs;
            if (snapshot.presentationClock.ageMs >= lifeMs) {
                this.floatFxPool.release(f);
                index++;
                continue;
            }
            EffectObjectFactory.attachClock(f, snapshot.presentationClock, lifeMs);
            this.floatFx.push(f);
            index++;
        }
    }

    // The screen side a blow travels to (-1|1): away from whoever dealt it, or either side when unknown.
    blowSide(e, seed) {
        const source =
            e.sourceId &&
            (this.renderState.entity('unit', e.sourceId) ||
                this.grainActors.get(e.sourceId)?.lastUnit ||
                this.snapshot?.buildings.find((building) => building.id === e.sourceId));
        if (source && source.x !== e.x) return this.viewX(e.x) < this.viewX(source.x) ? -1 : 1;
        return seed & 1 ? 1 : -1;
    }

    markKillingNumber(id, tick) {
        // The blow of this tick that struck it: its own number, or the one number of the burst that caught it.
        const f = this.floatFx.findLast(
            (number) =>
                number.presentationTick === tick &&
                (number.kind === 'damageDealt' || number.kind === 'damageTaken') &&
                (number.targetId === id || number.group?.targets?.has(id)),
        );
        if (!f || f.kill) return;
        // A crowd falling at once keeps its ordinary numbers: only a few large ones are readable together.
        // Only the viewer's own kills are the large gold ones, so only they count toward the most.
        if (f.kind === 'damageDealt') {
            let large = 0;
            for (const number of this.floatFx)
                if (number.kill && number.kind === 'damageDealt' && !number.clock.expired) large++;
            if (large >= NumberLook.maxKillNumbers) return;
        }
        f.kill = true;
        EffectObjectFactory.attachClock(f, f.clock, NumberLook.killLifeMs);
    }

    // A burst's hits arrive after its event in the same tick; they share one group keyed by the source.
    openAreaHitGroup(e, tick) {
        for (const [id, group] of this.areaHitGroups)
            if (group.tick < tick) this.areaHitGroups.delete(id);
        this.areaHitGroups.set(e.sourceId, {
            tick,
            x: e.x,
            y: e.y,
            float: null,
            count: 0,
            amount: 0,
            total: 0,
        });
    }

    constructionImpact(building) {
        const active = (f) =>
            f.kind === 'constructionHit' &&
            f.targetId === building.id &&
            !f.clock.expired &&
            f.clock.ageMs < 220;
        const paid = this.combatFx.findLast((f) => active(f) && f.spend > 0),
            latest = paid || this.combatFx.findLast(active);
        if (!latest) return null;
        let spend = 0;
        if (paid)
            for (const f of this.combatFx)
                if (
                    f.kind === 'constructionHit' &&
                    f.targetId === building.id &&
                    f.eventTick === paid.eventTick
                )
                    spend += Math.max(0, Number(f.spend) || 0);
        return {
            fx: paid ? { ...paid, spend } : latest,
            progress: latest.clock.ageMs / 220,
            pulse: Math.sin((latest.clock.ageMs / 220) * Math.PI),
        };
    }
    constructionWobble(impact) {
        return impact
            ? Math.sin(impact.progress * Math.PI * 2) * (1 - impact.progress) * 5 * this.sc()
            : 0;
    }
    // Five cells normalize the rule's next expense interval. They do not prescribe five hits.
    drawConstructionPaymentMeter(ctx, work, x, y, width, height, impact = null) {
        const next = ConstructionRules.nextPayment(work);
        if (!next) return null;
        const gap = 3,
            cellWidth = (width - gap * 4) / 5,
            spending = impact?.fx.spend > 0;
        for (let i = 0; i < 5; i++) {
            const left = x - width / 2 + i * (cellWidth + gap),
                fill = RangeUtil.clamp(next.progress * 5 - i, 0, 1);
            ctx.fillStyle = 'rgba(0,0,0,.65)';
            ctx.fillRect(left, y, cellWidth, height);
            ctx.fillStyle = spending ? '#ffe7a1' : '#a6d9ff';
            ctx.fillRect(left, y, cellWidth * (spending ? 1 : fill), height);
            if (impact) {
                ctx.strokeStyle = spending
                    ? `rgba(255,224,126,${impact.pulse})`
                    : `rgba(190,232,255,${impact.pulse})`;
                ctx.lineWidth = 1;
                ctx.strokeRect(left - 1, y - 1, cellWidth + 2, height + 2);
            }
        }
        return next;
    }
    // A defence marks every cannon the player must keep (CampaignDefense, the snapshot's `assault`): a dashed ring,
    // a red sight over the one the enemy is after, and a pulsing ring on the next one while it is under warning.
    drawDefenseMarks(ctx, ratio, labelPosition) {
        const assault = this.snapshot.assault;
        if (!assault) return;
        const sc = this.sc(),
            tps = this.snapshot.tps || SIM_TPS,
            warned = assault.warnTick !== null && this.snapshot.tick >= assault.warnTick,
            phase = (this.presentationNow() / 600) % 1;
        const ellipse = (x, y, radius) => {
            ctx.beginPath();
            ctx.ellipse(
                x,
                y,
                radius * sc,
                BattlefieldProjection.planarY(radius) * sc,
                0,
                0,
                2 * Math.PI,
            );
            ctx.stroke();
        };
        for (let i = 0; i < assault.cannons.length; i++) {
            const cannon = assault.cannons[i],
                [x, y] = this.worldToPx(this.viewX(cannon.x), this.viewY(cannon.y)),
                targeted = i === assault.target,
                next = warned && i === assault.next;
            ctx.setLineDash([10 * ratio, 6 * ratio]);
            ctx.lineWidth = 3 * ratio;
            ctx.strokeStyle = cannon.held ? '#8fd3ff' : '#ff7a6b';
            ellipse(x, y, 150);
            ctx.setLineDash([]);
            if (targeted) {
                // The sight: two rings and four ticks, red on a white edge.
                for (const [color, line] of [
                    ['#ffffff', 7],
                    ['#e5342b', 4],
                ]) {
                    ctx.strokeStyle = color;
                    ctx.lineWidth = line * ratio;
                    ellipse(x, y, 112);
                    ellipse(x, y, 68);
                    ctx.beginPath();
                    for (const [dx, dy] of [
                        [1, 0],
                        [-1, 0],
                        [0, 1],
                        [0, -1],
                    ]) {
                        const reachX = sc,
                            reachY = BattlefieldProjection.planarY(1) * sc;
                        ctx.moveTo(x + dx * 90 * reachX, y + dy * 90 * reachY);
                        ctx.lineTo(x + dx * 148 * reachX, y + dy * 148 * reachY);
                    }
                    ctx.stroke();
                }
            }
            if (next) {
                ctx.strokeStyle = `rgba(255, 176, 32, ${1 - phase})`;
                ctx.lineWidth = 6 * ratio;
                ellipse(x, y, 100 + 90 * phase);
                ctx.strokeStyle = '#ffb020';
                ctx.lineWidth = 3 * ratio;
                ellipse(x, y, 100);
            }
            const text = !cannon.held
                ? msg('{0} 함락', translate(cannon.name))
                : targeted
                  ? msg('{0} · 적의 목표', translate(cannon.name))
                  : next
                    ? msg(
                          '{0} · 다음 목표 {1}초',
                          translate(cannon.name),
                          Math.max(0, Math.ceil((assault.switchTick - this.snapshot.tick) / tps)),
                      )
                    : translate(cannon.name);
            ctx.font = `900 ${14 * ratio}px system-ui,sans-serif`;
            const label = labelPosition(
                x,
                y,
                y - BattlefieldProjection.planarY(150) * sc - 10 * ratio,
                [text],
                8 * ratio,
            );
            if (!label) continue;
            ctx.lineWidth = 3 * ratio;
            ctx.strokeStyle = '#13283a';
            ctx.strokeText(text, label.x, label.y, label.width);
            ctx.fillStyle = targeted || !cannon.held ? '#ffd2cc' : next ? '#ffe1a1' : '#d8f1ff';
            ctx.fillText(text, label.x, label.y, label.width);
        }
    }
    // Where the blight's black cannons are, seen or not (a `beacon` building, BlackCannon): a bright ring where an
    // announced black potato will come down (the snapshot's `blackCannon.coming`) with the seconds left, and a ring
    // round a potato rooting or a cannon standing, named while the viewer does not see it.
    drawBlackCannonMarks(ctx, ratio, labelPosition) {
        const coming = this.snapshot.blackCannon?.coming;
        if (!coming) return;
        const sc = this.sc(),
            tps = this.snapshot.tps || SIM_TPS,
            phase = (this.presentationNow() / 600) % 1;
        const mark = (at, radius, color, text, dashed) => {
            const [x, y] = this.worldToPx(this.viewX(at.x), this.viewY(at.y)),
                rx = radius * sc,
                ry = BattlefieldProjection.planarY(radius) * sc;
            ctx.setLineDash(dashed ? [8 * ratio, 5 * ratio] : []);
            for (const [stroke, line] of [
                ['#2a1038', 6],
                [color, 3],
            ]) {
                ctx.strokeStyle = stroke;
                ctx.lineWidth = line * ratio;
                ctx.beginPath();
                ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
                ctx.stroke();
            }
            ctx.setLineDash([]);
            if (!text) return;
            ctx.font = `900 ${14 * ratio}px system-ui,sans-serif`;
            const label = labelPosition(x, y, y + ry + 12 * ratio, [text], 8 * ratio);
            if (!label) return;
            ctx.lineWidth = 3 * ratio;
            ctx.strokeStyle = '#2a1038';
            ctx.strokeText(text, label.x, label.y, label.width);
            ctx.fillStyle = color;
            ctx.fillText(text, label.x, label.y, label.width);
        };
        const color = BuildingDefinition.get(BlackCannon.BUILDING).beacon.color;
        for (const landing of coming) {
            const seconds = Math.max(0, Math.ceil((landing.landTick - this.snapshot.tick) / tps));
            mark(landing, 52, color, msg('검은 감자 {0}초', seconds), true);
            // A ring closing on the place, once every beat.
            const [x, y] = this.worldToPx(this.viewX(landing.x), this.viewY(landing.y)),
                radius = 52 + 48 * (1 - phase);
            ctx.strokeStyle = color;
            ctx.globalAlpha = phase;
            ctx.lineWidth = 3 * ratio;
            ctx.beginPath();
            ctx.ellipse(
                x,
                y,
                radius * sc,
                BattlefieldProjection.planarY(radius) * sc,
                0,
                0,
                2 * Math.PI,
            );
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
        for (const u of this.snapshot.units)
            if (u.alive && u.rootsAs && !this.isFriendlySide(u.side))
                mark(u, 34, color, this.visibleRaw(u.x, u.y) ? '' : translate('검은 감자'), false);
        for (const b of this.snapshot.buildings) {
            if (b.alive === false || this.isFriendlySide(b.side)) continue;
            const definition = BuildingDefinition.get(b.type);
            if (!definition?.beacon || this.visibleRaw(b.x, b.y)) continue;
            mark(b, 58, color, translate(definition.name), false);
        }
    }
    drawStrategicLabels(ctx = this.fxCtx) {
        if (!ctx || !this.snapshot) return;
        const sc = this.sc(),
            side = this.mySide();
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const ratio = this.fxCanvas.width / Math.max(1, this.canvas.clientWidth),
            pad = 6 * ratio,
            textTop = 8 * ratio,
            top = (MatchLifecycle.selectedCampaign ? 126 : 96) * ratio,
            feedback = DomUtil.byId('launchFeedback'),
            bottom = feedback && !feedback.classList.contains('hidden') ? 50 * ratio : pad,
            placed = [];
        const labelPosition = (x, y, wantedY, lines, height) => {
            if (x < 0 || x > this.fxCanvas.width || y < 0 || y > this.fxCanvas.height) return null;
            const lastY = this.fxCanvas.height - height - bottom;
            if (lastY < top) return null;
            const wanted = RangeUtil.clamp(wantedY, top, lastY);
            const textWidth = Math.max(...lines.map((line) => ctx.measureText(line).width)) + pad;
            const rows = [wanted];
            for (const bounds of placed) {
                rows.push(bounds.bottom + textTop + pad, bounds.top - height - pad);
            }
            rows.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
            for (const labelY of rows) {
                if (labelY < top || labelY > lastY) continue;
                const right = this.fxCanvas.width - pad - (labelY < 154 * ratio ? 98 * ratio : 0);
                const width = Math.min(right - pad, textWidth);
                if (width <= 0) continue;
                const labelX = RangeUtil.clamp(x, pad + width / 2, right - width / 2);
                const bounds = {
                    left: labelX - width / 2,
                    right: labelX + width / 2,
                    top: labelY - textTop,
                    bottom: labelY + height,
                };
                if (
                    placed.some(
                        (other) =>
                            bounds.left < other.right &&
                            bounds.right > other.left &&
                            bounds.top < other.bottom &&
                            bounds.bottom > other.top,
                    )
                )
                    continue;
                placed.push(bounds);
                return { x: labelX, y: labelY, width };
            }
            return null;
        };
        const harvestWorkers = ResourceDisplay.harvestWorkersByPoint(this.snapshot, side);
        const harvestGuide = BattleFtue.target?.kind === 'harvest';
        for (const cp of this.snapshot.capturePoints || []) {
            if (cp.fixed) continue;
            const [px, py] = this.worldToPx(this.viewX(cp.x), this.viewY(cp.y));
            if (px < 0 || px > this.fxCanvas.width || py < 0 || py > this.fxCanvas.height) continue;
            const outpost = (this.snapshot.buildings || []).find(
                (b) => b.id === cp.outpostId && b.alive !== false,
            );
            const construction = outpost?.construction;
            const visibleConstruction =
                construction &&
                (this.isFriendlySide(outpost.side) || this.visibleRaw(outpost.x, outpost.y));
            const locked = !cp.enabled && !outpost;
            const rebuildSeconds = Math.max(
                0,
                Math.ceil(
                    ((cp.rebuildUntilTick ?? 0) - this.snapshot.tick) /
                        (this.snapshot.tps || SIM_TPS),
                ),
            );
            const relation = this.factionRelation(visibleConstruction ? outpost.side : cp.owner);
            const ownerColor =
                relation === 'friendly' ? '#4d93ff' : relation === 'enemy' ? '#ef5757' : '#c0cbb2';
            ResourceDisplay.drawDepositMarker(
                ctx,
                px,
                py,
                Math.max(5.2, 6 * sc),
                cp.resourceType,
                ownerColor,
                locked,
            );
            if (harvestGuide) continue;
            const owner = visibleConstruction
                ? outpost.side === side
                    ? translate('아군 건설 중')
                    : translate('적 건설 중')
                : cp.owner === side
                  ? translate('아군 거점')
                  : cp.owner == null
                    ? rebuildSeconds > 0
                        ? msg('재건 대기 {0}초', rebuildSeconds)
                        : locked
                          ? translate('오브젝트 잠김')
                          : translate('점령 가능')
                    : translate('적 거점');
            ctx.font = `900 ${Math.max(9, 11 * sc)}px system-ui,sans-serif`;
            ctx.lineWidth = Math.max(2, 3 * sc);
            ctx.strokeStyle = 'rgba(0,0,0,.60)';
            const kind = cp.resourceType === 'premium' ? RESOURCES[1] : RESOURCES[0];
            const siteName = ResourceDisplay.depositName(cp, kind);
            const text = `${kind.symbol} ${siteName} · ${owner}`,
                lineGap = Math.max(14, 15 * sc);
            const workers = visibleConstruction
                ? (this.snapshot.units || []).filter(
                      (u) =>
                          u.alive !== false &&
                          u.constructionWork?.targetId === outpost.id &&
                          (this.isFriendlySide(u.side) || this.visibleRaw(u.x, u.y)),
                  )
                : [];
            const workState = !visibleConstruction
                ? ''
                : !workers.length
                  ? outpost.side === side
                      ? translate('작업자 필요')
                      : translate('작업자 미확인')
                  : workers.every((u) => u.constructionWork.phase === 'waiting')
                    ? translate('자원 대기')
                    : workers.every((u) => u.constructionWork.phase === 'defend')
                      ? msg('{0}명 응전 중', workers.length)
                      : workers.every((u) => u.constructionWork.phase === 'approach')
                        ? msg('{0}명 접근 중', workers.length)
                        : msg('{0}명 작업 중', workers.length);
            const cost = BuildingDefinition.get(BuildingDefinition.forRole('outpost')).construction
                .cost;
            const guide = visibleConstruction
                ? msg(
                      '건설 {0}% · ◆ {1}/{2}',
                      Math.round(ConstructionRules.progress(construction) * 1000) / 10,
                      construction.invested,
                      construction.cost,
                  )
                : cp.owner === side
                  ? msg(
                        '운반 {0}/{1} · 반납 {2} {3}',
                        harvestWorkers.get(cp.id) ?? 0,
                        LaunchRules.outpostCarrierLimit,
                        kind.symbol,
                        cp.harvest?.deliveredAmount ?? 0,
                    )
                  : cp.owner != null
                    ? ''
                    : locked
                      ? translate('연결된 전술 오브젝트 처치 필요')
                      : msg('병력으로 건설 · ◆ {0}', cost);
            const label = labelPosition(
                px,
                py,
                py -
                    Math.max(visibleConstruction ? 110 : 50, (visibleConstruction ? 180 : 64) * sc),
                [text, guide],
                (guide ? lineGap : 0) + (visibleConstruction ? 45 : 8),
            );
            if (!label) continue;
            const { x, y: labelY, width } = label;
            ctx.strokeText(text, x, labelY, width);
            ctx.fillStyle = '#fff';
            ctx.fillText(text, x, labelY, width);
            if (guide) {
                ctx.font = `800 ${Math.max(10, 9 * sc)}px system-ui,sans-serif`;
                ctx.strokeText(guide, x, labelY + lineGap, width);
                ctx.fillStyle =
                    cp.owner === side || (visibleConstruction && outpost.side === side)
                        ? '#cfe6ff'
                        : '#fff3b0';
                ctx.fillText(guide, x, labelY + lineGap, width);
            }
            if (visibleConstruction) {
                const ratio = ConstructionRules.progress(construction),
                    w = Math.min(width, Math.max(80, 96 * sc)),
                    h = Math.max(4, 5 * sc),
                    barY = labelY + lineGap + 10,
                    impact = this.constructionImpact(outpost);
                ctx.fillStyle = 'rgba(0,0,0,.65)';
                ctx.fillRect(x - w / 2, barY, w, h);
                ctx.fillStyle = '#ffd36b';
                ctx.fillRect(x - w / 2, barY, w * ratio, h);
                const next = this.drawConstructionPaymentMeter(
                    ctx,
                    construction,
                    x,
                    barY + 11,
                    w,
                    Math.max(5, 6 * sc),
                    impact,
                );
                const payment =
                    impact?.fx.spend > 0
                        ? `◆ −${impact.fx.spend}`
                        : next
                          ? msg('다음 ◆ {0}', next.amount)
                          : translate('추가 지출 없음');
                ctx.font = `800 ${Math.max(9, 9 * sc)}px system-ui,sans-serif`;
                ctx.strokeText(`${payment} · ${workState}`, x, barY + 28, width);
                ctx.fillStyle = impact?.fx.spend > 0 ? '#ffe1a1' : '#d8ebff';
                ctx.fillText(`${payment} · ${workState}`, x, barY + 28, width);
            }
        }
        this.drawDefenseMarks(ctx, ratio, labelPosition);
        this.drawBlackCannonMarks(ctx, ratio, labelPosition);
        ctx.restore();
    }

    drawClientCombatFx(ctx = this.fxCtx) {
        if (!ctx || !this.fxCanvas) return;
        let write = 0;
        const sc = this.sc();

        const dot = (x, y, r, fill, alpha = 1) => {
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(x, y, Math.max(0.8, r), 0, Math.PI * 2);
            ctx.fillStyle = fill;
            ctx.fill();
        };

        const ring = (x, y, r, width, stroke, alpha = 1, yScale = 1, maxRadius = Infinity) => {
            // Keep a bounded ring's stroke within its ground footprint at every angle.
            const lineWidth = Math.max(1, Math.min(width, maxRadius * yScale * 0.4)),
                radius = Math.min(Math.max(1, r), maxRadius - lineWidth / (2 * yScale));
            if (radius < 1) return;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.ellipse(x, y, radius, radius * yScale, 0, 0, Math.PI * 2);
            ctx.lineWidth = lineWidth;
            ctx.strokeStyle = stroke;
            ctx.stroke();
        };

        const resolveFxEntityScreen = (id) => {
            if (!id || !this.snapshot) return null;
            const u = this.snapshotUnitsById.get(id);
            if (u) {
                const p = this.projectEntityScreen(u, 'unit');
                return [p.x, p.y];
            }
            const b = (this.snapshot.buildings || []).find((v) => v.id === id && v.alive !== false);
            if (b) return this.worldToPx(this.viewX(b.x), this.viewY(b.y));
            return null;
        };

        const fxDirection = (fx, x, y, mode = 'target') => {
            let p = null;
            if (mode === 'target') p = resolveFxEntityScreen(fx.targetId);
            else p = resolveFxEntityScreen(fx.sourceId);
            if (
                !p &&
                mode === 'target' &&
                Number.isFinite(fx.x2) &&
                Number.isFinite(fx.y2) &&
                (fx.x2 || fx.y2)
            ) {
                p = this.worldToPx(this.viewX(fx.x2), this.viewY(fx.y2));
            }
            if (!p && mode === 'source' && fx.fromX != null && fx.fromY != null) {
                p = this.worldToPx(this.viewX(fx.fromX), this.viewY(fx.fromY));
            }
            if (!p) return null;
            let dx = mode === 'source' ? x - p[0] : p[0] - x;
            let dy = mode === 'source' ? y - p[1] : p[1] - y;
            const len = Math.hypot(dx, dy);
            if (len < 0.001) return null;
            return { x: dx / len, y: dy / len };
        };

        const burst = (
            fx,
            x,
            y,
            t,
            count,
            color,
            speed = 52,
            size = 3,
            flatten = 0.72,
            seedOverride = null,
        ) => {
            const seed = seedOverride == null ? fx.seed : seedOverride;
            for (let i = 0; i < count; i++) {
                const h = HashUtil.hash(`${seed}|p|${i}`);
                const a = ((h % 4096) / 4096) * Math.PI * 2;
                const k = 0.62 + ((h >>> 12) % 1000) / 1500;
                const d = (8 + speed * t * k) * sc;
                const rr = (size + ((h >>> 22) % 3)) * (1 - t * 0.55) * Math.max(0.55, sc);
                dot(
                    x + Math.cos(a) * d,
                    y + Math.sin(a) * d * flatten,
                    rr,
                    color,
                    Math.max(0, 1 - t),
                );
            }
        };

        const strongImpact = (x, y, radius, peak, t, ease, flashAlpha) => {
            if (t < 0.12) {
                ctx.globalAlpha = flashAlpha * (1 - t / 0.12);
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, this.fxCanvas.width, this.fxCanvas.height);
            }
            // The strongest multiplier any enemy took.
            ctx.globalAlpha = Math.min(1, (1 - t) * 2);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `900 ${Math.round(Math.max(18, 30 * sc * (1 + 0.25 * Math.min(2, peak - 2))))}px system-ui,sans-serif`;
            ctx.lineWidth = Math.max(3, 5 * sc);
            ctx.strokeStyle = 'rgba(60,20,0,.9)';
            ctx.fillStyle = '#ffe27a';
            const text = msg('강타 ×{0}', peak.toFixed(1)),
                ty = y - radius * 0.55 - 26 * sc * ease;
            ctx.strokeText(text, x, ty);
            ctx.fillText(text, x, ty);
        };

        for (let read = 0; read < this.combatFx.length; read++) {
            const fx = this.combatFx[read];
            const age = fx.clock.ageMs;
            const life = EffectObjectFactory.combatLife(fx);
            if (fx.clock.expired || age >= life) {
                this.combatFxPool.release(fx);
                continue;
            }
            if (
                fx.kind === 'thornImpact' ||
                fx.kind === 'unitBurstShot' ||
                fx.kind === 'harvestHandoff'
            ) {
                this.combatFx[write++] = fx;
                continue;
            }
            const t = age / life;
            const ease = 1 - Math.pow(1 - t, 3);
            let x, y;
            if (fx.kind === 'rapidHitscanTravel') {
                const groundY = this.world.terrain.surfaces.heightAt(fx.x, fx.y);
                ({ x, y } = this.projectRenderWorldPosition({
                    x: fx.x,
                    z: fx.y,
                    y: groundY + (fx.isBuilding ? 22 : 9),
                    groundY,
                }));
            } else
                [x, y] = this.worldToPx(
                    this.viewX(fx.x),
                    this.viewY(fx.y),
                    Number.isFinite(fx.impactHeightFP) ? fx.impactHeightFP / FP : null,
                );

            if (
                x < -160 ||
                x > this.fxCanvas.width + 160 ||
                y < -160 ||
                y > this.fxCanvas.height + 160
            ) {
                this.combatFx[write++] = fx;
                continue;
            }

            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            if (fx.kind === 'meleeSourceMotion') {
                const motion = fx.motion || 'smash';
                const src = resolveFxEntityScreen(fx.sourceId);
                const sx0 = src?.[0] ?? x,
                    sy0 = src?.[1] ?? y;
                let tx = sx0 + 1,
                    ty = sy0;
                if (Number.isFinite(fx.x2) && Number.isFinite(fx.y2)) {
                    const tp = this.worldToPx(this.viewX(fx.x2), this.viewY(fx.y2));
                    tx = tp[0];
                    ty = tp[1];
                }
                let dx = tx - sx0,
                    dy = ty - sy0,
                    dl = Math.hypot(dx, dy) || 1;
                dx /= dl;
                dy /= dl;
                // Source Motion belongs to the attacker, not the contact point. Keep the
                // entire gesture inside a small radius around the attacker's silhouette;
                // target-side readability is owned exclusively by Impact FX.
                const sourceEntity = this.snapshotUnitsById.get(fx.sourceId);
                const sourceRadius = sourceEntity?.alive ? this.unitRenderRadius(sourceEntity) : 12;
                const preset =
                    AttackPresentationDefinition.sourceMotions[motion] ||
                    AttackPresentationDefinition.sourceMotions.smash;
                // unitRenderRadius is already in screen pixels, so this stays stable across target sizes.
                const effectSize = RangeUtil.clamp(
                    sourceRadius * preset.sourceRadiusScale,
                    preset.baseSize * sc,
                    preset.maxSize * sc,
                );
                const reach = effectSize,
                    px = -dy,
                    py = dx,
                    fade = 1 - t;
                if (motion === 'slash') {
                    const cx = sx0 + dx * reach * 0.28,
                        cy = sy0 + dy * reach * 0.28,
                        a = Math.atan2(dy, dx),
                        rad = reach * 0.72;
                    ctx.globalAlpha = 0.88 * fade;
                    ctx.strokeStyle = '#fff0a8';
                    ctx.lineWidth = Math.max(1.6, 3 * sc);
                    ctx.beginPath();
                    ctx.arc(cx, cy, rad, a - 1.12, a + 0.72);
                    ctx.stroke();
                    ctx.globalAlpha = 0.42 * fade;
                    ctx.strokeStyle = '#9fe66f';
                    ctx.lineWidth = Math.max(1, 1.7 * sc);
                    ctx.beginPath();
                    ctx.arc(cx, cy, rad * 0.78, a - 0.96, a + 0.6);
                    ctx.stroke();
                } else if (motion === 'thrust') {
                    const ext = reach * (0.55 + 0.45 * ease),
                        ex = sx0 + dx * ext,
                        ey = sy0 + dy * ext;
                    ctx.globalAlpha = 0.92 * fade;
                    ctx.strokeStyle = '#fff1a3';
                    ctx.lineWidth = Math.max(1.5, 2.8 * sc);
                    ctx.beginPath();
                    ctx.moveTo(sx0 + dx * 4 * sc, sy0 + dy * 4 * sc);
                    ctx.lineTo(ex, ey);
                    ctx.stroke();
                    ctx.globalAlpha = 0.48 * fade;
                    ctx.strokeStyle = '#c9ef83';
                    ctx.lineWidth = Math.max(1, 1.5 * sc);
                    ctx.beginPath();
                    ctx.moveTo(ex - px * 5 * sc, ey - py * 5 * sc);
                    ctx.lineTo(ex + px * 5 * sc, ey + py * 5 * sc);
                    ctx.stroke();
                } else if (motion === 'claw') {
                    for (const side of [-1, 1]) {
                        const spread = (1 - ease) * 7 * sc * side,
                            cx = sx0 + dx * reach * 0.72 + px * spread,
                            cy = sy0 + dy * reach * 0.72 + py * spread;
                        ctx.globalAlpha = 0.84 * fade;
                        ctx.strokeStyle = '#ffd57c';
                        ctx.lineWidth = Math.max(1.4, 2.5 * sc);
                        ctx.beginPath();
                        ctx.moveTo(sx0 + px * side * 8 * sc, sy0 + py * side * 8 * sc);
                        ctx.quadraticCurveTo(
                            cx + px * side * 6 * sc,
                            cy + py * side * 6 * sc,
                            cx,
                            cy,
                        );
                        ctx.stroke();
                    }
                } else if (motion === 'bite') {
                    // Readable even on tiny summons: two jaws visibly start open and snap shut
                    // immediately in front of the attacker. Impact remains target-side only.
                    const biteReach = reach,
                        cx = sx0 + dx * biteReach * 0.72,
                        cy = sy0 + dy * biteReach * 0.72;
                    const jawOpen = (1 - ease) * 12 * sc + 2 * sc;
                    for (const side of [-1, 1]) {
                        const bx = cx + px * side * jawOpen,
                            by = cy + py * side * jawOpen;
                        ctx.globalAlpha = 0.94 * fade;
                        ctx.strokeStyle = '#e8f69a';
                        ctx.lineWidth = Math.max(1.8, 3.2 * sc);
                        ctx.beginPath();
                        ctx.moveTo(
                            sx0 + dx * 3 * sc + px * side * 8 * sc,
                            sy0 + dy * 3 * sc + py * side * 8 * sc,
                        );
                        ctx.quadraticCurveTo(
                            bx - dx * 5 * sc,
                            by - dy * 5 * sc,
                            cx + dx * 7 * sc,
                            cy + dy * 7 * sc,
                        );
                        ctx.stroke();
                        // Short fang marks make "bite" readable rather than another slash.
                        ctx.globalAlpha = 0.76 * fade;
                        ctx.lineWidth = Math.max(1.2, 2 * sc);
                        ctx.beginPath();
                        ctx.moveTo(cx + px * side * 5 * sc, cy + py * side * 5 * sc);
                        ctx.lineTo(cx + dx * 7 * sc, cy + dy * 7 * sc);
                        ctx.stroke();
                    }
                } else {
                    // Smash is deliberately bold and local: wind-up streak -> heavy forward stroke
                    // -> attacker-side semicircular shock. This is not the target impact effect.
                    const smashReach = reach,
                        ex = sx0 + dx * smashReach * (0.5 + 0.5 * ease),
                        ey = sy0 + dy * smashReach * (0.5 + 0.5 * ease);
                    const backX = sx0 - dx * (7 + 5 * (1 - ease)) * sc,
                        backY = sy0 - dy * (7 + 5 * (1 - ease)) * sc;
                    ctx.globalAlpha = 0.94 * fade;
                    ctx.strokeStyle = '#f4dd83';
                    ctx.lineWidth = Math.max(3, 7 * sc);
                    ctx.beginPath();
                    ctx.moveTo(backX, backY);
                    ctx.lineTo(ex, ey);
                    ctx.stroke();
                    const a = Math.atan2(dy, dx),
                        rr = (8 + 11 * ease) * sc;
                    ctx.globalAlpha = 0.7 * fade;
                    ctx.strokeStyle = '#ffeaa0';
                    ctx.lineWidth = Math.max(2, 3.4 * sc);
                    ctx.beginPath();
                    ctx.arc(ex, ey, rr, a - Math.PI * 0.58, a + Math.PI * 0.58);
                    ctx.stroke();
                    ctx.globalAlpha = 0.34 * fade;
                    ctx.strokeStyle = '#9b7b38';
                    ctx.lineWidth = Math.max(1.4, 2.2 * sc);
                    ctx.beginPath();
                    ctx.arc(ex, ey, rr * 0.72, a - Math.PI * 0.5, a + Math.PI * 0.5);
                    ctx.stroke();
                }
            } else if (fx.kind === 'meleeImpact') {
                const isc = Number(fx.impactScale) || 1,
                    incoming = fxDirection(fx, x, y, 'source');
                dot(x, y, (7 + 8 * (1 - t)) * sc * isc, '#fff7c8', Math.max(0, 1 - t * 1.2));
                ring(x, y, (7 + 24 * ease) * sc * isc, 2.4 * sc * isc, '#ffb93e', 0.72 * (1 - t));
                const baseA = incoming
                    ? Math.atan2(incoming.y, incoming.x) + Math.PI * 0.5
                    : ((fx.seed % 360) / 180) * Math.PI;
                for (let i = 0; i < 3; i++) {
                    const spread =
                        (i - 1) * 0.3 +
                        ((HashUtil.hash(`${fx.seed}|slash|${i}`) % 1000) / 1000 - 0.5) * 0.18;
                    const a = baseA + spread;
                    const len = (15 + 22 * ease) * sc * isc;
                    ctx.globalAlpha = 0.9 * (1 - t);
                    ctx.strokeStyle = i === 0 ? '#fff7d6' : '#ff9e35';
                    ctx.lineWidth = Math.max(1.5, (3.2 - i * 0.5) * sc * isc);
                    ctx.beginPath();
                    ctx.moveTo(x - Math.cos(a) * len * 0.34, y - Math.sin(a) * len * 0.34);
                    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
                    ctx.stroke();
                }
                burst(fx, x, y, t, 5, '#ffd26a', 34, 2.2);
            } else if (fx.kind === 'upgradeHitBlock') {
                // A campaign upgrade's block (UpgradeHitBlock): the husk snaps outward and its chaff flies off.
                dot(x, y, (6 + 6 * (1 - t)) * sc, '#fff6cf', Math.max(0, 0.8 - t * 1.6));
                ring(x, y, (9 + 18 * ease) * sc, 3 * sc, '#f6dc7c', 0.9 * (1 - t));
                burst(fx, x, y, t, 6, '#e9c75f', 30, 2.4);
            } else if (fx.kind === 'upgradeChainCharge') {
                // A peanut chain starting (UpgradeChainCharge): a hot flash where the building fell.
                dot(x, y, (8 + 8 * (1 - t)) * sc, '#fff1c4', Math.max(0, 0.85 - t * 1.7));
                ring(x, y, (10 + 30 * ease) * sc, 4 * sc, '#ff9a3d', 0.95 * (1 - t), 0.72);
                burst(fx, x, y, t, 8, '#ffb347', 46, 2.6);
            } else if (fx.kind === 'upgradeShellShards') {
                // A walnut's shell shards (UpgradeShellShards): brown shell pieces flying off the body.
                dot(x, y, (8 + 6 * (1 - t)) * sc, '#f4dfb5', Math.max(0, 0.8 - t * 1.6));
                burst(fx, x, y, t, 12, '#8a5a2b', 64, 3.2);
                burst(fx, x, y, t, 6, '#d9b27a', 44, 2.4, 0.72, fx.seed + 1);
            } else if (fx.kind === 'upgradeWallRebound') {
                // A coconut's lossless bounce (RollingBody wallRebound): a bright ring off the wall.
                dot(x, y, (7 + 5 * (1 - t)) * sc, '#ffffff', Math.max(0, 0.85 - t * 1.7));
                ring(x, y, (8 + 26 * ease) * sc, 4 * sc, '#8fe3ff', 0.95 * (1 - t), 0.72);
                burst(fx, x, y, t, 6, '#c9f2ff', 40, 2.4);
            } else if (fx.kind === 'deathBurst') {
                const vd =
                    UnitVisualDefinition.get(fx.entity) ||
                    UnitVisualDefinition.get(fx.targetType) ||
                    null;
                const ac = vd?.accent || [0.9, 0.82, 0.66, 1];
                const accent = `rgb(${Math.round(ac[0] * 255)},${Math.round(ac[1] * 255)},${Math.round(ac[2] * 255)})`;
                burst(fx, x, y, t, 6, accent, 54, 3.5, 0.62);
                burst(fx, x, y, t, 5, '#e7d7b7', 64, 2.5, 0.58, fx.seed ^ 0x2a51);
                ring(x, y, (6 + 26 * ease) * sc, 2 * sc, accent, 0.34 * (1 - t));
            } else if (fx.kind === 'selfDestructBurst') {
                // Popcorn's blast on the ground: a butter flash and a ring that reach the real radius, and crumbs
                // thrown to its edge. The kernels themselves fly in the WebGL pass (renderCornParticles).
                const burst = EffectObjectFactory.selfDestructBurst,
                    radius = fx.radius * burst.radiusScale * sc,
                    ground = BattlefieldProjection.groundScale,
                    reach = radius * (0.3 + 0.7 * ease),
                    fade = 1 - t,
                    // The campaign upgrade's burst flashes brighter and longer inside the same ring.
                    flashShare = fx.big ? burst.big.flashShare : 0.3,
                    flashAlpha = fx.big ? burst.big.flashAlpha : 0.3;
                if (t < flashShare) {
                    ctx.globalAlpha = flashAlpha * (1 - t / flashShare);
                    ctx.fillStyle = '#ffe9a8';
                    ctx.beginPath();
                    ctx.ellipse(x, y, reach, reach * ground, 0, 0, Math.PI * 2);
                    ctx.fill();
                }
                ring(x, y, reach, (6 - 3 * t) * sc, '#a8682a', 0.5 * fade, ground);
                ring(x, y, reach, (3.5 - 2 * t) * sc, '#fff1cf', 0.95 * fade, ground);
                for (let i = 0; i < burst.kernels * 2; i++) {
                    const h = Math.imul(fx.seed ^ (i + 1), 0x9e3779b1) >>> 0,
                        a = ((i + (h % 1000) / 1000) / (burst.kernels * 2)) * Math.PI * 2,
                        d = reach * (0.7 + ((h >>> 10) % 300) / 1000);
                    dot(
                        x + Math.cos(a) * d,
                        y + Math.sin(a) * d * ground,
                        (2.2 + (h % 2)) * sc * (1 - 0.5 * t),
                        i % 2 ? '#f2c14e' : '#fff3d6',
                        fade,
                    );
                }
            } else if (fx.kind === 'sporeSacBurst') {
                // A spore sac bursting (SporeSac.burst): its soot is thrown out and thins as it spreads.
                dot(x, y, (16 + 10 * ease) * sc, '#2a1140', Math.max(0, 0.6 - t * 1.5));
                burst(fx, x, y, t, 18, '#1a0f22', 96, 4.6, 0.6);
                burst(fx, x, y, t, 11, '#3b2152', 74, 3.6, 0.6, fx.seed + 1);
                burst(fx, x, y, t, 5, '#8a4a96', 58, 2.6, 0.6, fx.seed + 2);
                ring(x, y, (14 + 60 * ease) * sc, 3 * sc, '#3b2152', 0.5 * (1 - t), 0.72);
            } else if (fx.kind === 'whisperTurn') {
                // A soldier the whisper turned (UnitWhisper): a puff of soot closes over it.
                burst(fx, x, y, t, 12, '#1a0f22', 54, 3.6, 0.6);
                burst(fx, x, y, t, 6, '#c98ae0', 40, 2.4, 0.6, fx.seed + 1);
                ring(x, y, (8 + 30 * ease) * sc, 3 * sc, '#c98ae0', 0.8 * (1 - t), 0.6);
            } else if (fx.kind === 'fogArrivalLift') {
                // The gathered soot lifting off the fog that appeared (FogArrival): blown outward and thinning,
                // and the ring that closed on the place opens again.
                const reach = fx.radius || 60;
                dot(x, y, reach * (0.7 + 0.5 * ease) * sc, '#1a0f22', Math.max(0, 0.42 - t * 0.9));
                burst(fx, x, y, t, 26, '#1a0f22', reach * 2.2, 5.4, 0.6);
                burst(fx, x, y, t, 16, '#3b2152', reach * 1.7, 4.2, 0.6, fx.seed + 1);
                burst(fx, x, y, t, 8, '#8a4a96', reach * 1.3, 3, 0.6, fx.seed + 2);
                ring(x, y, reach * (1 + 1.2 * ease) * sc, 3 * sc, '#8a4a96', 0.7 * (1 - t), 0.72);
            } else if (fx.kind === 'buildingBurst') {
                burst(fx, x, y, t, 13, '#6a6259', 72, 4.8, 0.48);
                burst(fx, x, y, t, 7, '#d2aa63', 58, 3.3, 0.52);
                ring(x, y, (15 + 72 * ease) * sc, 3 * sc, '#b98c54', 0.35 * (1 - t));
            } else if (fx.kind === 'constructionHit') {
                const paid = fx.spend > 0;
                burst(fx, x, y, t, paid ? 6 : 3, '#e7bd75', paid ? 28 : 16, paid ? 2 : 1.5, 0.5);
                ring(
                    x,
                    y,
                    (4 + (paid ? 12 : 6) * ease) * sc,
                    Math.max(1, 1.5 * sc),
                    paid ? '#ffe1a1' : '#f2d39a',
                    0.5 * (1 - t),
                );
            } else if (fx.kind === 'rapidHitscanTravel') {
                const fade = 1 - t * t;
                // The flash follows the drawn weapon. A hidden shooter does not reveal its point of fire.
                const shooter = this.grainActors.get(fx.sourceId),
                    art = GRAIN_SPRITES[fx.sourceType],
                    mouth = art?.hitscanMuzzle,
                    look = art?.hitscanLook;
                if (
                    shooter?.frame === this.grainActorFrame &&
                    mouth &&
                    look &&
                    Number.isFinite(fx.fromX) &&
                    Number.isFinite(fx.fromY) &&
                    (fx.sourceSide === this.mySide() || this.visibleRaw(fx.fromX, fx.fromY))
                ) {
                    const [xx, xy, yx, yy, ox, oy] = shooter.matrix,
                        sx = ox + mouth.x * xx + mouth.y * yx,
                        sy = oy + mouth.x * xy + mouth.y * yy,
                        dx = x - sx,
                        dy = y - sy,
                        length = Math.hypot(dx, dy) || 1,
                        // A short streak that runs from the muzzle to the struck body.
                        head = Math.min(1, 0.3 + t * 1.6),
                        tail = Math.max(0, head - Math.min(0.6, (look.length * sc) / length));
                    ctx.lineCap = 'round';
                    ctx.globalAlpha = 0.9 * fade;
                    ctx.beginPath();
                    ctx.moveTo(sx + dx * tail, sy + dy * tail);
                    ctx.lineTo(sx + dx * head, sy + dy * head);
                    ctx.strokeStyle = look.edge;
                    ctx.lineWidth = Math.max(2, (look.width + 1.8) * sc);
                    ctx.stroke();
                    ctx.strokeStyle = look.core;
                    ctx.lineWidth = Math.max(1, look.width * sc);
                    ctx.stroke();
                    if (t < 0.6) {
                        // A four-pointed flash, longer along the barrel.
                        const r = look.flash * sc * (1 - 0.5 * t),
                            aim = Math.atan2(dy, dx);
                        ctx.globalAlpha = 1 - t;
                        ctx.beginPath();
                        for (let i = 0; i < 8; i++) {
                            const angle = aim + (i * Math.PI) / 4,
                                reach = i === 0 ? r * 1.7 : i % 2 ? r * 0.36 : r;
                            ctx.lineTo(sx + Math.cos(angle) * reach, sy + Math.sin(angle) * reach);
                        }
                        ctx.closePath();
                        ctx.lineWidth = Math.max(1, 1.6 * sc);
                        ctx.strokeStyle = look.edge;
                        ctx.stroke();
                        ctx.fillStyle = look.core;
                        ctx.fill();
                    }
                }
                if (fx.isBuilding && (fx.side === this.mySide() || this.visibleRaw(fx.x, fx.y)))
                    dot(x, y, 1.9 * sc, '#dfb879', 0.5 * fade);
            } else if (fx.kind === 'hitscanTravel') {
                const source = { id: fx.sourceId, x: fx.x, y: fx.y, side: fx.side };
                const pose = BuildingArt.pose(
                    this.cannonArtOptions(source, {
                        aim: { dx: fx.aimDx, dy: fx.aimDy },
                        fireAgeMs: age,
                        power: 0,
                    }),
                );
                const [tx, ty] = this.worldToPx(this.viewX(fx.x2), this.viewY(fx.y2));
                ctx.globalAlpha = (1 - t) * 0.85;
                ctx.strokeStyle = '#fff2b0';
                ctx.lineWidth = Math.max(1, 2 * sc);
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(pose.muzzle.x, pose.muzzle.y);
                ctx.lineTo(tx, ty);
                ctx.stroke();
                dot(pose.muzzle.x, pose.muzzle.y, (5 + 3 * (1 - t)) * sc, '#fff3bf', 1 - t);
            } else if (fx.kind === 'antiAirHit' || fx.kind === 'shellIntercepted') {
                const trace = age / (EffectObjectFactory.combatLifetimes.antiAirHit * 0.4);
                if (
                    trace < 1 &&
                    !UnitDefinition.get(fx.sourceType)?.burstAttack &&
                    (fx.side === this.mySide() || this.visibleRaw(fx.fromX, fx.fromY))
                ) {
                    let [sx, sy] = this.worldToPx(this.viewX(fx.fromX), this.viewY(fx.fromY));
                    if (fx.cannon) {
                        const source = { id: fx.sourceId, x: fx.fromX, y: fx.fromY, side: fx.side };
                        const { muzzle } = BuildingArt.pose(
                            this.cannonArtOptions(source, {
                                aim: fx.aim,
                                fireAgeMs: age,
                                power: 0,
                            }),
                        );
                        sx = muzzle.x;
                        sy = muzzle.y;
                    }
                    ctx.globalAlpha = 1 - trace;
                    ctx.strokeStyle = '#d4f4ff';
                    ctx.lineWidth = Math.max(1, 2 * sc);
                    ctx.beginPath();
                    ctx.moveTo(sx, sy);
                    ctx.lineTo(x, y);
                    ctx.stroke();
                }
                if (fx.kind === 'shellIntercepted') {
                    const scale = Math.max(
                        sc,
                        this.fxCanvas.width / Math.max(1, this.canvas.clientWidth),
                    );
                    const fade = 1 - t,
                        radius = (8 + 12 * ease) * scale;
                    ring(x, y, radius, 3 * scale, '#39201f', fade);
                    ring(x, y, radius, 1.5 * scale, '#ffad5c', fade);
                    dot(x, y, 5 * scale * fade, '#fff3b8', fade);
                    burst(fx, x, y, t, 6, '#ffc477', 32, 2.4, 1);
                } else {
                    dot(x, y, 4 * sc * (1 - t), '#e1f7ff', 1 - t);
                    burst(fx, x, y, t, 3, '#e1f7ff', 24, 2, 0.9);
                }
            } else if (fx.kind === 'emergencyLanding') {
                burst(fx, x, y, t, 4, '#d9bf96', 24, 2, BattlefieldProjection.groundScale);
                ring(
                    x,
                    y,
                    (8 + 28 * ease) * sc,
                    1.8 * sc,
                    '#ffc477',
                    0.75 * (1 - t),
                    BattlefieldProjection.groundScale,
                );
            } else if (fx.kind === 'launchMuzzle') {
                // Muzzle flash on the barrel's end, then smoke that drifts up and spreads.
                const power = Number(fx.power) || 0,
                    overheat = fx.mode === 'overheat';
                const cannon = {
                    id: fx.cannonId,
                    type: fx.cannonType,
                    x: fx.x,
                    y: fx.y,
                    side: fx.side,
                };
                const pose = BuildingArt.pose(
                    this.cannonArtOptions(cannon, {
                        aim: { dx: fx.aimDx, dy: fx.aimDy },
                        fireAgeMs: 0,
                        power,
                    }),
                );
                const { x: smokeX, y: smokeY } = pose.muzzle,
                    { x: dx, y: dy } = pose.muzzleDir;
                const flash = BuildingArt.pose(
                    this.cannonArtOptions(cannon, {
                        aim: { dx: fx.aimDx, dy: fx.aimDy },
                        fireAgeMs: age,
                        power,
                    }),
                );
                const { x: mx, y: my } = flash.muzzle;
                if (!overheat && t < 0.2) {
                    const k = 1 - t / 0.2,
                        len = (46 + 62 * power) * sc * (fx.shot > 0 ? 0.75 : 1),
                        wide =
                            fx.mode === 'shotgun' ? [-0.5, -0.25, 0, 0.25, 0.5] : [-0.22, 0, 0.22];
                    ctx.globalAlpha = k;
                    ctx.lineCap = 'round';
                    for (const [i, spread] of wide.entries()) {
                        const a = Math.atan2(dy, dx) + spread,
                            l = len * (i % 2 ? 0.75 : 1);
                        ctx.strokeStyle = spread === 0 ? '#fff6c8' : '#ffb347';
                        ctx.lineWidth = Math.max(3, (spread === 0 ? 13 : 8) * sc * k);
                        ctx.beginPath();
                        ctx.moveTo(mx, my);
                        ctx.lineTo(mx + Math.cos(a) * l, my + Math.sin(a) * l);
                        ctx.stroke();
                    }
                    dot(mx, my, (26 + 20 * power) * sc * k, '#ffe9a0', 0.55 * k);
                    dot(mx, my, (20 + 14 * power) * sc * k, '#fff3b0', k);
                    dot(mx, my, (11 + 9 * power) * sc * k, '#ff8a2a', 0.9 * k);
                    ring(mx, my, (16 + 60 * (1 - k)) * sc, 3.4 * sc, '#ffd37a', 0.75 * k);
                }
                const smoke = overheat ? '#7a4a44' : '#cfc7b8';
                for (let i = 0; i < (overheat ? 9 : 8); i++) {
                    const h = HashUtil.hash(`${fx.seed}|smoke|${i}`),
                        a = ((h % 4096) / 4096) * Math.PI * 2,
                        spread = 0.35 + ((h >>> 12) % 1000) / 1600;
                    const rise = (26 + 52 * t) * sc * spread,
                        out = (16 + 40 * ease) * sc * spread;
                    dot(
                        smokeX + dx * out * 0.8 + Math.cos(a) * out * 0.6,
                        smokeY + dy * out * 0.8 - rise * 0.5 + Math.sin(a) * out * 0.3,
                        (9 + 15 * ease) * sc * (0.6 + spread * 0.5),
                        smoke,
                        Math.max(0, 0.6 * (1 - t)),
                    );
                }
            } else if (fx.kind === 'launchBundleBreak') {
                LaunchImpactArt.drawBurst(ctx, {
                    x,
                    y,
                    ageMs: age,
                    scale: sc,
                    seed: fx.seed,
                    grainType: fx.grainType,
                    impactStyle: fx.impactStyle,
                });
            } else if (
                fx.impactStyle &&
                (fx.kind === 'launchBlast' || fx.kind === 'fruitBerryImpact')
            ) {
                const { damage, shove } = fx.impactStyle,
                    berries = fx.kind === 'fruitBerryImpact',
                    radius = fx.radius * sc,
                    peak = Number(fx.peak) || 1,
                    hits = Number(fx.hits) || 0,
                    strong = peak >= 2 && hits > 0,
                    yScale = BattlefieldProjection.groundScale;
                const flashLife = 0.15 + 0.24 * damage;
                if (damage > 0 && t < flashLife) {
                    const fade = 1 - t / flashLife;
                    dot(
                        x,
                        y,
                        Math.min(radius * 0.43, (4 + 18 * damage) * sc) * (0.6 + 0.4 * fade),
                        berries ? '#efd0ff' : '#fff1b8',
                        (0.14 + 0.56 * damage) * fade,
                    );
                }
                const ringFade = (1 - t) * (hits > 0 ? 1 : 0.8);
                ring(
                    x,
                    y,
                    radius * (0.18 + 0.82 * ease),
                    (2.5 + 10 * damage) * (1 - 0.58 * t) * sc,
                    berries ? '#cb86ff' : '#ffcf6a',
                    (0.48 + 0.48 * damage) * ringFade,
                    yScale,
                    radius,
                );
                if (damage >= 0.5)
                    ring(
                        x,
                        y,
                        radius * (0.1 + 0.55 * ease),
                        (1.2 + 3 * damage) * sc,
                        berries ? '#a950ee' : '#ff9a3a',
                        0.7 * damage * ringFade,
                        yScale,
                        radius,
                    );
                if (shove > 0 && !fx.earBurst) {
                    burst(
                        fx,
                        x,
                        y,
                        t,
                        Math.round(14 * shove),
                        '#a9895c',
                        20 + 110 * shove,
                        2 + 5 * shove,
                        0.62,
                    );
                    if (shove > 0.65)
                        burst(
                            fx,
                            x,
                            y,
                            t,
                            Math.round(8 * shove),
                            '#e9dcc0',
                            15 + 85 * shove,
                            2 + 3 * shove,
                            0.58,
                            fx.seed ^ 0x51f1,
                        );
                }
                if (strong) {
                    if (t < 0.55)
                        ring(
                            x,
                            y,
                            radius * (0.4 + 0.6 * ease),
                            3 * sc,
                            '#ffffff',
                            0.5 * (1 - t / 0.55),
                            yScale,
                            radius,
                        );
                    strongImpact(x, y, radius, peak, t, ease, 0.05 * damage);
                }
            } else if (fx.kind === 'leapLandMark') {
                const { color, edge, reach } = fx.mark,
                    radius = fx.radius * reach * sc,
                    width = 2.6 * sc,
                    yScale = BattlefieldProjection.groundScale,
                    grown = radius * (0.35 + 0.65 * ease),
                    alpha = 1 - t * t;
                ring(x, y, grown, width + 2 * sc, edge, 0.55 * alpha, yScale);
                ring(x, y, grown, width, color, 0.95 * alpha, yScale);
                burst(fx, x, y, t, 5, color, radius / sc, 2, yScale * 0.7);
            } else if (fx.kind === 'launchBlast') {
                // Leap and roll landings use their original ability effect without an artillery impact profile.
                const radius = Math.max(30, Number(fx.radius) || 100) * sc,
                    peak = Number(fx.peak) || 1,
                    hits = Number(fx.hits) || 0,
                    strong = peak >= 2,
                    yScale = fx.groundRing ? BattlefieldProjection.groundScale : 1;
                if (t < 0.35) {
                    const k = 1 - t / 0.35;
                    dot(
                        x,
                        y,
                        radius * (strong ? 0.24 : 0.18) * (1 - (0.4 * t) / 0.35),
                        strong ? '#ffffff' : '#fff0b8',
                        (strong ? 0.38 : 0.28) * k,
                    );
                }
                ring(
                    x,
                    y,
                    radius * (0.18 + 0.82 * ease),
                    (8 - 5 * t) * sc * (strong ? 1.6 : 1),
                    strong ? '#fff3c8' : '#ffcf6a',
                    0.9 * (1 - t),
                    yScale,
                );
                ring(
                    x,
                    y,
                    radius * (0.1 + 0.55 * ease),
                    2.4 * sc,
                    '#ff9a3a',
                    0.6 * (1 - t),
                    yScale,
                );
                if (strong && t < 0.55)
                    ring(
                        x,
                        y,
                        radius * (0.5 + 1.1 * ease),
                        3 * sc,
                        '#ffffff',
                        0.5 * (1 - t / 0.55),
                    );
                burst(fx, x, y, t, hits > 0 ? 22 : 12, '#a9895c', (radius / sc) * 1.05, 8, 0.62);
                burst(fx, x, y, t, 10, '#e9dcc0', (radius / sc) * 0.8, 5, 0.58, fx.seed ^ 0x51f1);
                if (strong && hits > 0) strongImpact(x, y, radius, peak, t, ease, 0.05);
            }

            ctx.restore();
            this.combatFx[write++] = fx;
        }

        this.combatFx.length = write;
    }

    drawMortarCounter(ctx, x, y, count, required, pixelRatio) {
        const ready = count === required;
        const spacing = 7 * pixelRatio,
            radius = 2.25 * pixelRatio,
            width = required * spacing + 6 * pixelRatio,
            height = MORTAR_COUNTER_HEIGHT * pixelRatio,
            centerY = y + height / 2,
            firstX = x - ((required - 1) * spacing) / 2;
        ctx.fillStyle = ready ? '#725018' : '#274c36';
        ctx.beginPath();
        ctx.roundRect(x - width / 2, y, width, height, height / 2);
        ctx.fill();
        ctx.fillStyle = ready ? '#fff3a6' : '#f9eac6';
        ctx.strokeStyle = '#e4d6a9';
        ctx.lineWidth = pixelRatio;
        for (let i = 0; i < required; i++) {
            ctx.beginPath();
            ctx.arc(firstX + i * spacing, centerY, radius, 0, Math.PI * 2);
            if (i < count) ctx.fill();
            else ctx.stroke();
        }
    }

    drawWorldHudOverlay(pixelRatio, shader) {
        const ctx = this.fxCtx,
            snap = this.snapshot;
        if (!ctx || !this.fxCanvas || !snap) return;
        const side = this.mySide();
        const sc = this.sc();
        const space = this.worldHudSpace;
        const buildingHud = this.buildingHud;
        buildingHud.length = 0;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Single-owner invariant for status bars: building and unit HP are drawn ONLY here,
        // never inside drawBuilding()/drawUnit(). This pass stays above combat VFX so
        // explosions/debris can never cover persistent information.
        for (const b of snap.buildings || []) {
            if (b.alive === false) continue;
            const d = BuildingDefinition.get(b.type) || { size: 35 },
                damaged = b.hp < b.maxHp,
                mortar = !this.showcase && !b.construction && d.mortar;
            if (!damaged && !mortar) continue;
            if (b.side !== side && !this.visibleRaw(b.x, b.y)) continue;
            if (!this.onScreenAuth(b.x, b.y, d.size + 100)) continue;
            const anchor = RallyGamekit.resolveAnchorInto(
                this.stableCamera(),
                {
                    space: 'world',
                    x: this.viewX(b.x),
                    y: this.viewY(b.y),
                    z: this.world.terrain.surfaces.heightAt(b.x, b.y),
                },
                {},
            );
            const { x, y } = anchor,
                r = d.size * sc;
            const bw = r * 2,
                bh = Math.max(2.4, 3.2 * sc);
            let by = y + r + 3 * sc;
            let counter = null;
            if (mortar) {
                const required = mortar.attackInterval - 1,
                    gap = 3 * pixelRatio;
                const top = BuildingArt.baseBottomY(y, sc) + gap;
                counter = {
                    top,
                    required,
                    count: RangeUtil.clamp(b.attacksSinceMortar ?? 0, 0, required),
                };
                by = top + MORTAR_COUNTER_HEIGHT * pixelRatio + gap + sc;
                space.place(
                    x - 35 * pixelRatio,
                    by - 18 * pixelRatio,
                    70 * pixelRatio,
                    18 * pixelRatio,
                    true,
                );
            }
            if (damaged) space.place(x - r, by, bw, bh, true);
            buildingHud.push({
                x,
                barX: x - r,
                barY: by,
                width: bw,
                height: bh,
                ratio: damaged
                    ? RangeUtil.clamp((b.hp || 0) / Math.max(1, b.maxHp || 1), 0, 1)
                    : null,
                counter,
            });
        }

        const tickMs = this.presentationTargetIntervalMs(snap);
        const bars = this.unitHudBars;
        bars.length = 0;
        for (const u of snap.units || []) {
            const hero = LaunchRules.isHeroType(u.type),
                // A creature of its own picture keeps its bar, above that picture.
                creature = !!UnitVisualDefinition.get(u.type)?.look;
            const bar = this.unitHealthLook.bar(u, snap.tick, tickMs, hero || creature);
            if (!bar) continue;
            if (u.side !== side && !this.visibleRaw(u.x, u.y)) continue;

            const mounted = this.mountedUnitIds.has(u.id);
            const muzzle = mounted ? this.mountedUnitAnchors.get(u.id) : null;
            if (
                mounted
                    ? !muzzle
                    : !this.onScreenAuth(u.x, u.y, (UnitDefinition.get(u.type)?.size || 15) + 100)
            )
                continue;

            const position =
                muzzle ??
                this.projectRenderWorldPosition(this.resolveRenderWorldPosition(u, 'unit'));
            const radius = this.unitRenderRadius(u);
            const width = Math.round(Math.max(24 * pixelRatio, radius * (hero ? 2.2 : 1.7)));
            const height = Math.round(
                Math.max((bar.mode === 'critical' ? 3 : 4) * pixelRatio, 3.2 * sc),
            );
            bars.push({
                hero,
                x: position.x,
                y:
                    position.y -
                    (creature ? this.blackFogHeight(u) : radius * (hero ? 1.9 : 2.15)) -
                    4 * pixelRatio,
                width,
                height,
                pixelRatio,
                ratio: bar.ratio,
                opacity: bar.opacity,
                faction: this.factionRelation(u.side),
            });
        }
        // Buildings and heroes keep their bars. When soldier bars overlap, the lower HP reads first.
        bars.sort((a, b) => Number(b.hero) - Number(a.hero) || a.ratio - b.ratio);
        let write = 0;
        for (const bar of bars) {
            if (
                space.place(
                    bar.x - bar.width / 2 - 3 * pixelRatio,
                    bar.y - pixelRatio,
                    bar.width + 4 * pixelRatio,
                    bar.height + 2 * pixelRatio,
                    bar.hero,
                )
            )
                bars[write++] = bar;
        }
        bars.length = write;
        // Marks reserve their place against HP and stay attached to the unit. HP remains in front.
        if (shader)
            shader.effect('plum-status', (brush) =>
                this.plumLook.drawMarks(this, brush, pixelRatio),
            );
        else this.plumLook.drawMarks(this, ctx, pixelRatio);
        const drawBuildingBar = (out, { barX, barY, width, height, ratio }) => {
            out.fillStyle = 'rgba(18,24,28,.72)';
            out.fillRect(barX - sc, barY - sc, width + 2 * sc, height + 2 * sc);
            out.fillStyle = ratio > 0.48 ? '#62c775' : '#f04d49';
            out.fillRect(barX, barY, width * ratio, height);
        };
        for (const { x, barX, barY, width, height, ratio, counter } of buildingHud) {
            if (counter) {
                const drawCounter = (brush) =>
                    this.drawMortarCounter(
                        brush,
                        x,
                        counter.top,
                        counter.count,
                        counter.required,
                        pixelRatio,
                    );
                if (shader) shader.effect('mortar-counter', drawCounter);
                else drawCounter(ctx);
            }
            if (ratio == null) continue;
            const bar = { barX, barY, width, height, ratio };
            if (shader) shader.effect('building-hp', drawBuildingBar, bar);
            else drawBuildingBar(ctx, bar);
        }
        for (const bar of bars) {
            if (shader) shader.effect('unit-hp', drawUnitHealthBar, bar);
            else drawUnitHealthBar(ctx, bar);
        }
        if (shader) shader.effect('creep-heal', (brush) => this.drawCreepHeals(brush));
        else this.drawCreepHeals(ctx);

        ctx.restore();
    }
    drawSelectedBuildingOverlay(ctx = this.fxCtx) {
        const snap = this.snapshot,
            id = this.selectedBuildingId;
        if (!ctx || !snap || !id) return;
        const side = this.mySide(),
            b = (snap.buildings || []).find(
                (x) => x.id === id && x.alive !== false && x.side === side,
            );
        if (!b || !this.onScreenAuth(b.x, b.y, (BuildingDefinition.get(b.type)?.size || 40) + 100))
            return;
        const sc = this.sc(),
            [x, y] = this.worldToPx(this.viewX(b.x), this.viewY(b.y));
        const r = (BuildingDefinition.get(b.type)?.size || 35) * sc * 1.06,
            m = Math.max(4, 8 * sc),
            lw = Math.max(1.8, 2.8 * sc);
        ctx.save();
        ctx.globalAlpha = 0.98;
        ctx.strokeStyle = '#ffd75f';
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - r, y - r + m);
        ctx.lineTo(x - r, y - r);
        ctx.lineTo(x - r + m, y - r);
        ctx.moveTo(x + r - m, y - r);
        ctx.lineTo(x + r, y - r);
        ctx.lineTo(x + r, y - r + m);
        ctx.moveTo(x - r, y + r - m);
        ctx.lineTo(x - r, y + r);
        ctx.lineTo(x - r + m, y + r);
        ctx.moveTo(x + r - m, y + r);
        ctx.lineTo(x + r, y + r);
        ctx.lineTo(x + r, y + r - m);
        ctx.stroke();
        ctx.restore();
    }

    drawEmergencyDrops(ctx) {
        const now = this.presentationNow(),
            groups = this.renderState.displayed('bundle', now);
        if (!groups.length) return;
        const side = this.mySide(),
            scale = Math.max(this.sc(), this.fxCanvas.width / Math.max(1, this.canvas.clientWidth));
        ctx.save();
        ctx.lineWidth = 1.2 * scale;
        for (const group of groups) {
            if (group.emergencyDropHeightFP == null) continue;
            if (group.side !== side && !this.visibleRaw(group.x, group.y)) continue;
            const drop = this.renderState.model('bundle', group.projectileId, now)?.entity;
            if (!drop || drop.index >= drop.count) continue;
            const ground = this.world.terrain.surfaces.heightAt(drop.x, drop.y);
            const [x, y] = this.worldToPx(
                this.viewX(drop.x),
                this.viewY(drop.y),
                ground + drop.heightFP / FP,
            );
            if (
                x < -32 * scale ||
                x > this.fxCanvas.width + 32 * scale ||
                y < -32 * scale ||
                y > this.fxCanvas.height + 32 * scale
            )
                continue;
            const fallen = Math.max(0, group.emergencyDropHeightFP - drop.heightFP),
                fall = RangeUtil.clamp(fallen / Math.max(1, group.emergencyDropHeightFP), 0, 1),
                spread = (2 + 5 * fall) * scale,
                opacity = Math.max(0.45, (drop.count - drop.index) / drop.count),
                trail =
                    drop.heightFP > 0
                        ? Math.min(
                              18 * scale,
                              (fallen / FP) * BattlefieldProjection.heightScale * this.sc(),
                          )
                        : 0;
            for (let i = -2; i <= 2; i++) {
                const direction = i % 2 === 0 ? 1 : -1,
                    grainX = x + i * spread,
                    grainY = y + (Math.abs(i) * 3 - 4) * scale,
                    color = direction > 0 ? '#ffe3a2' : '#ffb45f';
                if (trail > 0) {
                    ctx.globalAlpha = opacity * 0.35;
                    ctx.strokeStyle = color;
                    ctx.beginPath();
                    ctx.moveTo(grainX - i * trail * 0.12, grainY - trail);
                    ctx.lineTo(grainX, grainY);
                    ctx.stroke();
                }
                ctx.globalAlpha = opacity;
                ctx.strokeStyle = '#6e472f';
                ctx.beginPath();
                ctx.ellipse(
                    grainX,
                    grainY,
                    4.5 * scale,
                    2.3 * scale,
                    i * 0.55 + direction * fall * 3,
                    0,
                    Math.PI * 2,
                );
                ctx.fillStyle = color;
                ctx.fill();
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    // Every breathing unit's flame (UnitBreathAttack), over the units it burns: from the mouth its art reports
    // (actor.mouthTip, mirrored with the figure) along the interpolated aim to the breath's reach, painted by the
    // sprite contract's breath.drawFlame, which also draws the smoke of one cooling down between breaths. Nothing is
    // allocated per frame; the geometry record is reused.
    drawBreathFlames(ctx, shader) {
        const now = this.presentationNow(),
            mouth = (this._flameMouth ??= { x: 0, y: 0 });
        for (const u of this.visibleUnitFrame) {
            const art = GRAIN_SPRITES[u.type]?.breath;
            if (!art) continue;
            const grain = this.grainActors.get(u.id),
                f = grain?.flame;
            if (!f || grain.frame !== this.grainActorFrame) continue;
            if (!f.on && !f.cooling && (f.stoppedAt === null || u.alive === false)) continue;
            if (!this.isFriendlySide(u.side) && !this.visibleRaw(u.x, u.y)) continue;
            const m = grain.matrix;
            grain.actor.mouthTip(mouth);
            f.mouthX = m[0] * mouth.x + m[2] * mouth.y + m[4];
            f.mouthY = m[1] * mouth.x + m[3] * mouth.y + m[5];
            f.ageMs = now - f.startedAt;
            f.stopMs = f.on ? null : f.stoppedAt === null ? Infinity : now - f.stoppedAt;
            f.clockMs = now;
            if (shader) shader.effect('breath', art.drawFlame, f);
            else art.drawFlame(ctx, f);
        }
    }

    // A chain unit's frame (UnitChainAttack), while its grains are posed: its channel and telegraph pose
    // (actor.setChannel), and its lightning record — which enemies it holds now, slot by slot, when each slot lit
    // (one after another, the art's igniteGapMs apart), the last damage tick, and the pieces of links cut since the
    // last frame (from the screen points drawChainBolts drew them at). The record is made once per unit and reused.
    prepareChainBolt(u, entity, grain, world, renderTick, now, grounded) {
        const art = GRAIN_SPRITES[u.type].chain,
            d = UnitDefinition.get(u.type),
            // Room for the campaign upgrade's longer chain too (chainLinks).
            links = UnitChainAttack.capacity(u.type, d.chainAttack),
            tps = this.snapshot.tps || SIM_TPS,
            tickMs = 1000 / tps,
            chain = entity.chain,
            sustain = entity.sustain,
            alive = u.alive !== false,
            channel = alive && grounded && !!sustain?.active && !!chain,
            bolt = (grain.bolt ??= {
                seed: HashUtil.hash(u.id) % 997,
                next: 0,
                ids: new Array(links).fill(null),
                building: false,
                count: 0,
                x: new Float64Array(links + 1),
                y: new Float64Array(links + 1),
                igniteMs: new Float64Array(links),
                linkSeed: new Int32Array(links),
                fadeCount: 0,
                fadeAx: new Float64Array(links * 2),
                fadeAy: new Float64Array(links * 2),
                fadeBx: new Float64Array(links * 2),
                fadeBy: new Float64Array(links * 2),
                fadeAtMs: new Float64Array(links * 2),
                fadeSeed: new Int32Array(links * 2),
                channel: false,
                telegraph: -1,
                hitAgeMs: Infinity,
                clockMs: 0,
                ppu: 1,
                centerX: 0,
                centerY: 0,
            });
        // Pieces whose fade has run out leave the list (order kept, nothing allocated).
        let kept = 0;
        for (let f = 0; f < bolt.fadeCount; f++) {
            if (now - bolt.fadeAtMs[f] >= art.fadeMs) continue;
            if (kept !== f) {
                bolt.fadeAx[kept] = bolt.fadeAx[f];
                bolt.fadeAy[kept] = bolt.fadeAy[f];
                bolt.fadeBx[kept] = bolt.fadeBx[f];
                bolt.fadeBy[kept] = bolt.fadeBy[f];
                bolt.fadeAtMs[kept] = bolt.fadeAtMs[f];
                bolt.fadeSeed[kept] = bolt.fadeSeed[f];
            }
            kept++;
        }
        bolt.fadeCount = kept;
        const drawn = bolt.count;
        for (let k = 0; k < links; k++) {
            const id = channel && k < chain.count ? chain.ids[k] : null;
            if (bolt.ids[k] === id && (k > 0 || bolt.building === !!chain?.building)) continue;
            // A lit link that changed or ended breaks into pieces where it was last drawn.
            if (bolt.ids[k] !== null && k < drawn && now >= bolt.igniteMs[k]) {
                const f = bolt.fadeCount < links * 2 ? bolt.fadeCount++ : 0;
                bolt.fadeAx[f] = bolt.x[k];
                bolt.fadeAy[f] = bolt.y[k];
                bolt.fadeBx[f] = bolt.x[k + 1];
                bolt.fadeBy[f] = bolt.y[k + 1];
                bolt.fadeAtMs[f] = now;
                bolt.fadeSeed[f] = bolt.linkSeed[k];
            }
            bolt.ids[k] = id;
            if (id === null) continue;
            bolt.igniteMs[k] = k > 0 ? Math.max(now, bolt.igniteMs[k - 1] + art.igniteGapMs) : now;
            bolt.linkSeed[k] = bolt.seed * 7919 + ++bolt.next * 613;
        }
        bolt.building = !!(channel && chain.building);
        bolt.channel = channel;
        // The last damage tick of this channel (SustainedAttack), for the flash on its targets.
        const last = channel ? SustainedAttack.lastTick(sustain, d.sustain, tps) : -1;
        bolt.hitAgeMs =
            channel && last >= sustain.startTick ? (renderTick - last) * tickMs : Infinity;
        // The telegraph: the cooldown's last telegraphMs while it holds a target.
        const remain = sustain ? (sustain.readyTick - renderTick) * tickMs : -1;
        bolt.telegraph =
            alive &&
            grounded &&
            !channel &&
            entity.target != null &&
            remain > 0 &&
            remain <= art.telegraphMs
                ? 1 - remain / art.telegraphMs
                : -1;
        const camera = this._frameCamera || this.stableCamera(),
            at = (this._chainScreenPoint ??= { x: 0, y: 0 }),
            vx = this.viewX(world.x),
            vz = this.viewY(world.z);
        camera.worldToScreenInto(vx, vz, world.groundY, at);
        const groundX = at.x;
        camera.worldToScreenInto(vx + 100, vz, world.groundY, at);
        bolt.ppu = Math.abs(at.x - groundX) / 100;
        grain.actor.setChannel(
            channel ? 'channel' : bolt.telegraph >= 0 ? 'telegraph' : null,
            now,
            alive,
        );
    }

    // Every chain unit's lightning (UnitChainAttack), over the units: from the tip its art reports (actor.boltTip)
    // through each held enemy's body on screen (a flyer's at its height), painted by the sprite contract's
    // chain.drawBolt. A link whose enemy is not drawn this frame (off screen, hidden) ends the drawn chain there.
    drawChainBolts(ctx, shader) {
        const now = this.presentationNow(),
            tip = (this._chainTip ??= { x: 0, y: 0 });
        for (const u of this.visibleUnitFrame) {
            const art = GRAIN_SPRITES[u.type]?.chain;
            if (!art) continue;
            const grain = this.grainActors.get(u.id),
                bolt = grain?.bolt;
            if (!bolt || grain.frame !== this.grainActorFrame) continue;
            if (!this.isFriendlySide(u.side) && !this.visibleRaw(u.x, u.y)) continue;
            const m = grain.matrix;
            grain.actor.boltTip(tip);
            bolt.x[0] = m[0] * tip.x + m[2] * tip.y + m[4];
            bolt.y[0] = m[1] * tip.x + m[3] * tip.y + m[5];
            // The body's middle (about half the tip's height) for the ring and the sparks.
            bolt.centerX = m[0] * tip.x + m[2] * tip.y * 0.55 + m[4];
            bolt.centerY = m[1] * tip.x + m[3] * tip.y * 0.55 + m[5];
            let count = 0;
            for (let k = 0; k < bolt.ids.length; k++) {
                const id = bolt.ids[k];
                if (id === null) break;
                if (k === 0 && bolt.building) {
                    const b = this.chainBuilding(id);
                    if (!b) break;
                    const at = (this._chainScreenPoint ??= { x: 0, y: 0 }),
                        groundY = this.world.terrain.surfaces.heightAt(b.x, b.y);
                    (this._frameCamera || this.stableCamera()).worldToScreenInto(
                        this.viewX(b.x),
                        this.viewY(b.y),
                        groundY + (BuildingDefinition.get(b.type)?.size || 0) / 2,
                        at,
                    );
                    bolt.x[1] = at.x;
                    bolt.y[1] = at.y;
                } else {
                    const target = this.grainActors.get(id);
                    if (!target || target.frame !== this.grainActorFrame) break;
                    bolt.x[k + 1] = target.anchorX;
                    bolt.y[k + 1] = target.anchorY;
                }
                count = k + 1;
            }
            bolt.count = count;
            bolt.clockMs = now;
            if (bolt.channel || bolt.telegraph >= 0 || bolt.fadeCount) {
                if (shader) shader.effect('chain', art.drawBolt, bolt);
                else art.drawBolt(ctx, bolt);
            }
        }
    }
    chainBuilding(id) {
        for (const b of this.snapshot.buildings || [])
            if (b.id === id && b.alive !== false) return b;
        return null;
    }

    drawFloatingFx() {
        const ctx = this.fxCtx;
        if (!ctx || !this.fxCanvas) return;

        ctx.clearRect(0, 0, this.fxCanvas.width, this.fxCanvas.height);

        // Composition stays ordered on one field GPU target: annotations -> status art -> effects
        // -> persistent world HUD -> numbers -> selection. A uses the original Canvas2D route.
        const fieldFx = this.fieldFx;
        const renderFieldLayer = (name, author) => {
            if (!fieldFx) {
                author(ctx);
                return;
            }
            fieldFx.reset();
            fieldFx.effect(name, author);
            fieldFx.draw(this);
        };
        if (!this.showcase)
            renderFieldLayer('world-labels', (brush) => this.drawStrategicLabels(brush));
        renderFieldLayer('sticky-wrap', (brush) => this.drawStickyWrapOverlay(brush));

        fieldFx?.reset();
        if (fieldFx) fieldFx.effect('emergency-drop', (brush) => this.drawEmergencyDrops(brush));
        else this.drawEmergencyDrops(ctx);
        this.drawBreathFlames(ctx, fieldFx);
        this.drawChainBolts(ctx, fieldFx);
        if (fieldFx) fieldFx.effect('combat-fx', (brush) => this.drawClientCombatFx(brush));
        else this.drawClientCombatFx(ctx);
        if (fieldFx)
            fieldFx.effect('plum-impact', (brush) => this.plumLook.drawImpacts(this, brush));
        else this.plumLook.drawImpacts(this, ctx);
        fieldFx?.draw(this);

        const pixel = this.fxCanvas.width / Math.max(1, this.canvas.clientWidth);
        this.worldHudSpace.reset(pixel);
        this.liftedDamageSpace.reset(pixel);
        fieldFx?.reset();
        this.drawWorldHudOverlay(pixel, fieldFx);
        fieldFx?.draw(this);
        let write = 0,
            ordinary = 0,
            placed = 0;
        for (let read = 0; read < this.floatFx.length; read++) {
            const f = this.floatFx[read],
                preset = FloatingTextPresentationDefinition.get(f.kind),
                life = f.kill ? NumberLook.killLifeMs : preset.lifeMs;
            if (f.clock.expired || f.clock.ageMs >= life) {
                this.floatFxPool.release(f);
                continue;
            }
            if (NumberLook.isOrdinaryUnitDamage(f)) {
                ordinary++;
                if (f.numberLayout) placed++;
            }
            this.floatFx[write++] = f;
        }
        this.floatFx.length = write;
        const crowded = ordinary > NumberLook.crowdAt;
        const targets = this.visibleDamageTargets;
        targets.clear();

        fieldFx?.reset();
        // Existing numbers keep the lane they appeared in. Only new numbers compete for remaining space.
        const sc = this.sc();
        for (const pass of ['placed', 'new', 'priority'])
            for (let i = 0; i < this.floatFx.length; i++) {
                const f = this.floatFx[pass === 'new' ? this.floatFx.length - i - 1 : i];
                const ordinaryDamage = NumberLook.isOrdinaryUnitDamage(f);
                if (pass === 'priority' ? ordinaryDamage : !ordinaryDamage) continue;
                if (pass === 'placed' && !f.numberLayout) continue;
                if (pass === 'new' && (f.numberLayout || placed >= NumberLook.maxOrdinaryNumbers))
                    continue;
                const [x, y] = this.worldToPx(this.viewX(f.x), this.viewY(f.y));
                if (
                    x < -100 ||
                    x > this.fxCanvas.width + 100 ||
                    y < -100 ||
                    y > this.fxCanvas.height + 100
                )
                    continue;
                const preset = FloatingTextPresentationDefinition.get(f.kind);
                const age = f.clock.ageMs;
                let placement = null;
                const quiet = ordinaryDamage && (f.numberLayout?.quiet ?? crowded);
                if (pass === 'new') {
                    if (age >= preset.lifeMs * NumberLook.fadeStart) continue;
                    if (crowded && f.targetId != null && targets.has(f.targetId)) continue;
                }
                if (ordinaryDamage || f.numberLayout) {
                    placement = NumberLook.damagePose(f, preset, x, y, sc, age, pixel, quiet);
                    const width = placement.size * f.text.length * 0.67 + placement.stroke * 2;
                    const height = placement.size + placement.stroke * 2;
                    const left = placement.x - width / 2;
                    const top = placement.y - height / 2;
                    if (pass === 'new') {
                        if (
                            placement.x < 0 ||
                            placement.x >= this.fxCanvas.width ||
                            placement.y < 0 ||
                            placement.y >= this.fxCanvas.height
                        )
                            continue;
                        const lift = this.placeNewDamageNumber(left, top, width, height, pixel);
                        if (lift == null) continue;
                        f.numberLayout = { liftCss: lift / pixel, quiet };
                        placed++;
                    } else if (pass === 'placed') {
                        this.worldHudSpace.place(
                            left,
                            top - f.numberLayout.liftCss * pixel,
                            width,
                            height,
                            true,
                        );
                    }
                    if (ordinaryDamage && f.targetId != null) targets.add(f.targetId);
                    placement.y -= f.numberLayout.liftCss * pixel;
                }
                if (fieldFx)
                    fieldFx.effect('floating-feedback', (brush) =>
                        NumberLook.draw(brush, f, preset, x, y, sc, age, pixel, quiet, placement),
                    );
                else NumberLook.draw(ctx, f, preset, x, y, sc, age, pixel, quiet, placement);
            }

        fieldFx?.draw(this);
        // Keep selection and the current firing order readable over explosions.
        if (!this.showcase || this.replayOrientationRole)
            renderFieldLayer('cargo', (brush) => this.drawSharedShellCargo(brush));
        if (!this.showcase) {
            renderFieldLayer('selection', (brush) => this.drawSelectedBuildingOverlay(brush));
            renderFieldLayer('launch-order', (brush) => this.drawLaunchAimOrder(brush));
        }
    }

    placeNewDamageNumber(left, top, width, height, pixel) {
        if (this.worldHudSpace.place(left, top, width, height)) return 0;

        // Allow one nearby lift above a pile. Reserve that allowance only when a lane actually fits.
        const vicinity = 42 * pixel;
        const center = left + width / 2;
        const reserveLift = () =>
            this.liftedDamageSpace.place(center - vicinity / 2, top, vicinity, vicinity);
        const step = height + 3 * pixel;
        for (let line = 1; line <= 3; line++) {
            const lift = line * step;
            if (top - lift + height / 2 < 0) break;
            if (this.worldHudSpace.place(left, top - lift, width, height, false, reserveLift))
                return lift;
        }
        return null;
    }

    // The same interpolated shell positions used by the WebGL pass. No new world entities,
    // draw calls or reconstructed cargo counts; only friendly shared-volley shells get a badge.
    drawSharedShellCargo(ctx = this.fxCtx) {
        const ratio = this.fxCanvas.width / Math.max(1, this.canvas.clientWidth);
        const fontSize = 11 * ratio,
            offset = Math.max(12 * ratio, 32 * this.sc());
        ctx.save();
        ctx.font = `800 ${fontSize}px system-ui,sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3 * ratio;
        ctx.strokeStyle = '#24352d';
        ctx.fillStyle = '#fff5d5';
        for (const { kind, entity, world } of this.worldSpriteFrame) {
            if (
                kind !== 'projectile' ||
                !entity.payload?.sharedVolley ||
                !this.isFriendlySide(entity.side)
            )
                continue;
            const { x, y } = this.projectRenderWorldPosition(world);
            if (x < 0 || x > this.fxCanvas.width || y < 0 || y > this.fxCanvas.height) continue;
            const label = `×${entity.payload.count}`,
                pad = ctx.measureText(label).width / 2 + 2 * ratio,
                labelX = RangeUtil.clamp(x, pad, this.fxCanvas.width - pad),
                labelY = y < offset + fontSize ? y + offset : y - offset;
            ctx.strokeText(label, labelX, labelY);
            ctx.fillText(label, labelX, labelY);
        }
        ctx.restore();
    }

    drawLaunchAimOrder(ctx = this.fxCtx) {
        if (!this.launchAimOrder?.length) return;
        const ratio = this.fxCanvas.width / Math.max(1, this.canvas.clientWidth);
        ctx.save();
        ctx.font = `800 ${12 * ratio}px system-ui,sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        for (const { label, x, y, dx, dy } of this.launchAimOrder) {
            const pad = ctx.measureText(label).width / 2 + 4 * ratio,
                labelX = RangeUtil.clamp(x + dx * 13 * ratio, pad, this.fxCanvas.width - pad),
                labelY = RangeUtil.clamp(
                    y + dy * 13 * ratio,
                    10 * ratio,
                    this.fxCanvas.height - 10 * ratio,
                );
            ctx.strokeStyle = '#332216';
            ctx.lineWidth = 4 * ratio;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + dx * 5 * ratio, y + dy * 5 * ratio);
            ctx.stroke();
            ctx.strokeText(label, labelX, labelY);
            ctx.fillStyle = '#fff5d5';
            ctx.fillText(label, labelX, labelY);
        }
        ctx.restore();
    }

    replayVisionSides() {
        if (this.replayVisionMode === 'union') return [0, 1];
        if (this.replayVisionMode === 'guest') return [1];
        if (this.replayVisionMode === 'host') return [0];
        return [this.mySide()];
    }
    visibleRaw(x, y) {
        if (this.replayObserverAll) return true;
        if (!this.snapshot) return false;
        const targetLevel = this.world.terrain.surfaces.levelAt(x, y);
        for (const side of this.replayVisionSides())
            if (this.visionFields[side]?.visibleAt(x, y, targetLevel)) return true;
        return false;
    }
    eventVisible(event) {
        if (event.side === this.mySide() || this.replayObserverAll) return true;
        if (!this.visibleRaw(event.x, event.y)) return false;
        return (
            !event.presentationVisible ||
            this.replayVisionSides().some((side) => event.presentationVisible[side])
        );
    }

    // The cannon shows ownership once built. Bare ground marks guide capture and construction.
    drawCapturePointMarks() {
        if (!this.snapshot) return;
        const previous = this._renderDepth;
        for (const cp of this.snapshot.capturePoints || []) {
            if (cp.fixed || !this.onScreenAuth(cp.x, cp.y, CAPTURE_RADIUS)) continue;
            const outpost = (this.snapshot.buildings || []).find(
                (b) => b.id === cp.outpostId && b.alive !== false,
            );
            if (cp.owner != null && outpost && !outpost.construction) continue;
            this.setRenderDepth(this.groundMarkDepth(cp.y, CAPTURE_RADIUS));
            const base =
                cp.owner != null
                    ? this.factionColor(cp.owner, { alpha: 0.18 })
                    : cp.enabled
                      ? [0.95, 0.73, 0.25, 0.16]
                      : [0.42, 0.47, 0.5, 0.1];

            this.drawGroundCircle(cp.x, cp.y, CAPTURE_RADIUS, { fill: base });
            this.drawGroundCircle(cp.x, cp.y, 38, {
                fill:
                    cp.owner != null
                        ? this.factionColor(cp.owner, { alpha: 0.55 })
                        : cp.enabled
                          ? [1, 0.78, 0.25, 0.48]
                          : [0.55, 0.58, 0.6, 0.32],
                segments: 16,
            });

            if (
                outpost?.construction &&
                (this.isFriendlySide(outpost.side) || this.visibleRaw(outpost.x, outpost.y))
            ) {
                const ratio = ConstructionRules.progress(outpost.construction);
                this.drawGroundCircle(cp.x, cp.y, 30, {
                    fill: this.factionColor(outpost.side, { alpha: 0.18 + ratio * 0.35 }),
                    segments: 16,
                });
            }
        }
        this.setRenderDepth(previous);
    }
    // Tied sheaves and corked oil jars share the world triangle stream with the units.
    drawHarvestResource(x, y, radius, resource, alpha = 1) {
        const oil = resource === 'premium',
            outline = oil ? [0.11, 0.2, 0.19, 1] : [0.36, 0.25, 0.1, 1],
            width = radius * (oil ? 0.76 : 1.25);
        const shape = (points, color) =>
            this.poly(
                points.map(([px, py]) => [x + px * width, y + py * radius]),
                alpha === 1 ? color : [color[0], color[1], color[2], color[3] * alpha],
            );
        if (oil) {
            // Glazed jar with a narrow neck and a pale cork.
            shape(
                [
                    [-0.98, 0.25],
                    [-0.7, -0.44],
                    [-0.4, -0.69],
                    [-0.51, -1.19],
                    [0.51, -1.19],
                    [0.42, -0.69],
                    [0.77, -0.42],
                    [0.98, 0.22],
                    [0.68, 0.76],
                    [-0.66, 0.76],
                ],
                outline,
            );
            shape(
                [
                    [-0.75, 0.23],
                    [-0.57, -0.4],
                    [-0.31, -0.55],
                    [0.31, -0.55],
                    [0.59, -0.36],
                    [0.79, 0.22],
                    [0.53, 0.58],
                    [-0.53, 0.58],
                ],
                [0.22, 0.44, 0.41, 1],
            );
            shape(
                [
                    [-0.65, 0.17],
                    [-0.5, -0.24],
                    [-0.24, -0.37],
                    [0.03, -0.37],
                    [-0.13, 0.26],
                    [-0.44, 0.42],
                ],
                [0.57, 0.78, 0.66, 1],
            );
            shape(
                [
                    [-0.36, -1.06],
                    [0.36, -1.06],
                    [0.36, -0.78],
                    [-0.36, -0.78],
                ],
                [0.98, 0.82, 0.51, 1],
            );
            return;
        }
        shape(
            [
                [-1.03, -0.43],
                [-0.61, -0.83],
                [-0.11, -0.88],
                [0.77, -0.54],
                [1, -0.08],
                [0.68, 0.53],
                [-0.23, 0.82],
                [-0.82, 0.67],
            ],
            outline,
        );
        shape(
            [
                [-0.86, -0.4],
                [-0.59, -0.64],
                [-0.13, -0.7],
                [0.63, -0.4],
                [0.82, -0.06],
                [0.58, 0.36],
                [-0.22, 0.63],
                [-0.67, 0.47],
            ],
            [0.95, 0.81, 0.52, 1],
        );
        shape(
            [
                [-0.83, -0.38],
                [-0.58, -0.62],
                [0.43, -0.29],
                [0.72, -0.13],
                [-0.02, -0.21],
            ],
            [1, 0.94, 0.73, 1],
        );
        shape(
            [
                [-0.7, 0.17],
                [0.73, 0.06],
                [0.57, 0.25],
                [-0.64, 0.36],
            ],
            [0.98, 0.86, 0.61, 1],
        );
        shape(
            [
                [0.13, -0.56],
                [0.43, -0.48],
                [0.18, 0.51],
                [-0.14, 0.58],
            ],
            [0.54, 0.35, 0.13, 1],
        );
    }

    harvestLoadRadius(unit) {
        const body = unit ? this.unitRenderRadius(unit) : 12 * this.sc();
        return Math.max(3.8, Math.min(14 * this.sc(), body * 0.92));
    }

    drawHarvestPickups() {
        const radius = Math.max(3.5, 13 * this.sc());
        for (const { x, y, resource } of this.renderState.displayed(
            'harvestPickup',
            this.presentationNow(),
        )) {
            if (!this.onScreenAuth(x, y, 25) || !this.visibleRaw(x, y)) continue;
            const height = this.world.terrain.surfaces.heightAt(x, y);
            const world = { x, y: height, z: y, groundY: height };
            const screen = this.projectRenderWorldPosition(world);
            this.withWorldSpriteDepth(world, () => {
                const { x: px, y: py } = screen;
                this.poly(
                    [
                        [px - radius, py],
                        [px - radius * 0.68, py - radius * 0.26],
                        [px + radius * 0.68, py - radius * 0.26],
                        [px + radius, py],
                        [px + radius * 0.68, py + radius * 0.28],
                        [px - radius * 0.68, py + radius * 0.28],
                    ],
                    [0.19, 0.19, 0.12, 0.38],
                );
                this.drawHarvestResource(px, py - radius * 0.73, radius, resource);
            });
        }
    }

    drawHarvestLoads(entries) {
        const now = this.presentationNow();
        for (const { kind, entity, world } of entries) {
            if (kind !== 'unit' || !entity.alive) continue;
            const job = this.renderState.model('unit', entity.id, now)?.entity.harvestJob;
            if (job?.phase !== 'returning') continue;
            const point = this.snapshot.capturePoints?.find(({ id }) => id === job.pointId);
            if (!point) continue;
            const screen = this.projectRenderWorldPosition(world);
            const body = this.unitRenderRadius(entity);
            const radius = this.harvestLoadRadius(entity);
            const direction = Math.sign(this.viewX(point.x) - this.viewX(world.x)) || 1;
            const grain = this.grainActors.get(entity.id);
            const depth =
                grain?.frame === this.grainActorFrame
                    ? grain.depth - GRAIN_DEPTH_RANK_STEP / 2
                    : this.spriteDepthForWorld(world);
            this.withRenderDepth(depth, () => {
                this.drawHarvestResource(
                    screen.x + direction * (body * 0.58 + radius * 0.48),
                    screen.y - body * 0.27,
                    radius,
                    job.resource,
                );
            });
        }
    }

    drawHarvestDeliveries() {
        for (const fx of this.combatFx) {
            if (fx.kind !== 'harvestHandoff' || fx.clock.expired) continue;
            const life = EffectObjectFactory.combatLife(fx),
                age = fx.clock.ageMs;
            if (age < 0 || age >= life) continue;
            // The contact is the throw's origin. Settle on the front lip of the stone plinth.
            const progress = age / life,
                travel = Math.min(1, progress / 0.56),
                inset = (1 - (1 - travel) ** 2) * 0.26,
                x = fx.x + (fx.x2 - fx.x) * inset,
                z = fx.y + (fx.y2 - fx.y) * inset;
            if (!this.onScreenAuth(x, z, 25) || !this.visibleRaw(x, z)) continue;
            const height = this.world.terrain.surfaces.heightAt(x, z),
                world = { x, y: height, z, groundY: height },
                screen = this.projectRenderWorldPosition(world),
                unit = this.renderState.entity('unit', fx.sourceId),
                radius = this.harvestLoadRadius(unit) * (1 - progress * 0.23),
                lift = (0.55 * (1 - travel) + 0.54 * Math.sin(travel * Math.PI)) * radius,
                alpha = 1 - Math.max(0, (progress - 0.66) / 0.34);
            this.withWorldSpriteDepth(world, () =>
                this.drawHarvestResource(
                    screen.x,
                    screen.y - radius * 0.63 - lift,
                    radius,
                    fx.resource,
                    alpha,
                ),
            );
        }
    }

    // The depth for a flat mark of `radius` on the ground around world row `z`: its edge nearest the viewer, a
    // little in front, so the mark passes the depth raised ground has written under it (depth follows the ground
    // row alone, never the height).
    groundMarkDepth(z, radius) {
        return (
            Math.min(
                this.renderDepthForWorld({ z: z - radius }),
                this.renderDepthForWorld({ z: z + radius }),
            ) - 0.0005
        );
    }
    // What the map's look takes from the terrain over its baked ground: the depth of raised and sunken ground and
    // of bridge decks.
    drawTerrainDepth() {
        TerrainPresentation.drawSurfaceDepth(this);
    }
    drawConstructionScaffold(building) {
        const radius = BuildingDefinition.get(building.type).size,
            dirs = this.geometryTemplates.outlineCircle(6),
            points = [];
        const sc = this.sc(),
            wobble = this.constructionWobble(this.constructionImpact(building));
        for (let i = 0; i < 6; i++) {
            const point = this.worldToPx(
                this.viewX(building.x + dirs[i * 2] * radius),
                this.viewY(building.y + dirs[i * 2 + 1] * radius),
            );
            point[0] += wobble;
            points.push(point);
        }
        this.poly(points, [0.51, 0.36, 0.18, 0.18]);
        for (let i = 0; i < 6; i++) {
            const a = points[i],
                b = points[(i + 1) % 6];
            this.line(a[0], a[1], b[0], b[1], Math.max(1.5, 5 * sc), [0.57, 0.39, 0.19, 1]);
            this.line(
                a[0],
                a[1] - Math.max(2, 7 * sc),
                a[0],
                a[1] + 2 * sc,
                Math.max(1.5, 3 * sc),
                [0.81, 0.64, 0.35, 1],
            );
        }
    }
    drawBuilding(b) {
        if (BuildingDefinition.get(b.type)?.isTerrainBarrier)
            return TerrainPresentation.drawBarrier(this, b);
        const own = this.isFriendlySide(b.side);
        if (!own && !this.visibleRaw(b.x, b.y)) return;
        const [x, groundY] = this.worldToPx(this.viewX(b.x), this.viewY(b.y)),
            sc = this.sc(),
            d = BuildingDefinition.get(b.type),
            y = groundY - 10 * sc;
        const buildingVisual = BUILDING_VISUAL_RENDER_FNS[d.visualCategory];
        if (!buildingVisual) throw new Error(`Missing building visual renderer for ${b.type}`);
        if (b.construction) this.drawConstructionScaffold(b);
        buildingVisual(this, { b });
        this.noteBuilding(b);
        // The art owns its base and flag. Selection follows the visual footprint, never the collision radius.
        const r = 40 * sc;
        if (own && this.selectedBuildingId === b.id) {
            this.drawGroundCircle(b.x, b.y, 40 * 1.28, {
                fill: [0.25, 0.88, 0.57, 0.18],
                segments: 24,
            });
            // 네 귀퉁이 선택 마커
            const m = Math.max(3, 7 * sc),
                lw = Math.max(1.5, 2.5 * sc),
                ec = [0.34, 1, 0.68, 0.95];
            this.line(x - r, y - r, x - r + m, y - r, lw, ec);
            this.line(x - r, y - r, x - r, y - r + m, lw, ec);
            this.line(x + r, y - r, x + r - m, y - r, lw, ec);
            this.line(x + r, y - r, x + r, y - r + m, lw, ec);
            this.line(x - r, y + r, x - r + m, y + r, lw, ec);
            this.line(x - r, y + r, x - r, y + r - m, lw, ec);
            this.line(x + r, y + r, x + r - m, y + r, lw, ec);
            this.line(x + r, y + r, x + r, y + r - m, lw, ec);
        }
    }
    // Identity comes from species silhouette, appendages, equipment and VFX.

    unitRenderVisualScale(u) {
        return UnitVisualDefinition.get(u?.type)?.visualScale ?? 1.08;
    }
    // An awakened hero is drawn as large as its body (HeroGrowth.bodyScale).
    unitRenderRadius(u) {
        const size = UnitDefinition.get(u?.type)?.size || GRAIN_SIZE;
        return (
            size *
            UNIT_RENDER_RADIUS_SCALE *
            this.unitRenderVisualScale(u) *
            HeroGrowth.bodyScale(u) *
            this.sc()
        );
    }

    hasGrainArt(u) {
        return !!this.spriteRenderers[u?.type] || !!window.RallyVectorAssets?.[u?.type];
    }
    // How a card's shell is drawn: its painted picture, else the art its own sprite renderer draws (sprite.shell).
    launchAmmoRecord(type) {
        if (!LaunchRules.grain(type)) return null;
        if (PaintedShells.has(type)) return this.paintedShells.record(type);
        const shell = GRAIN_SPRITES[type]?.shell;
        return shell ? { shell, renderer: this.spriteRenderers[type] } : null;
    }
    // Draws a shell's art centred at (x, y), rotated and scaled, between frame batches.
    drawVectorBillboard(
        record,
        x,
        y,
        angle,
        scale,
        { scaleX = 1, scaleY = 1, depthTest = false } = {},
    ) {
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-vector-switch');
            this.flush(this.frame, true);
            this.begin();
        }
        const shell = record.shell,
            actualAngle = angle + (shell.turn || 0),
            // A sheet-framed shell (sprite.shell.sheet) draws in sheet units; the rest in shell lengths.
            actualScale = shell.sheet ? scale * 256 : scale * 200,
            cos = Math.cos(actualAngle) * actualScale,
            sin = Math.sin(actualAngle) * actualScale,
            m = this._vectorUnitMatrix;
        m[0] = cos * scaleX;
        m[1] = sin * scaleX;
        m[2] = -sin * scaleY;
        m[3] = cos * scaleY;
        m[4] = x;
        m[5] = y;
        this.vectorContext.depthTest = depthTest;
        this.vectorContext.depthWrite = false;
        record.renderer[shell.draw](m, this._renderDepth ?? 0);
        if (shell.sheet) this.flushVectorMesh('burr-billboard');
    }
    landingBundlePose(fx) {
        const age = fx.clock.ageMs;
        if (age < 0) return { visible: false };
        const pending = this.renderState.model(
            'bundle',
            fx.id.slice(7),
            this.presentationNow(),
        )?.entity;
        const pose = LaunchImpactArt.bundlePose(pending ? Math.min(age, 150) : age);
        if (pending) {
            const remaining = (pending.count - pending.index) / pending.count;
            pose.scaleX *= 0.5 + 0.5 * remaining;
            pose.scaleY *= 0.5 + 0.5 * remaining;
        }
        return pose;
    }
    drawLandingBundle(fx) {
        const pose = this.landingBundlePose(fx);
        if (!pose.visible) return;
        const record = this.launchAmmoRecord(fx.grainType);
        if (!record) return;
        const pending = this.renderState.model(
            'bundle',
            fx.id.slice(7),
            this.presentationNow(),
        )?.entity;
        const ground = this.world.terrain.surfaces.heightAt(fx.x, fx.y),
            height = pending
                ? ground + (Number(pending.heightFP) || 0) / 100
                : Number.isFinite(fx.impactHeightFP)
                  ? fx.impactHeightFP / 100
                  : ground;
        const [x, y] = this.worldToPx(this.viewX(fx.x), this.viewY(fx.y), height),
            flip = this.orientationRole() === 'guest' ? Math.PI : 0;
        // A soldier shell lands head first (sprite.shell.flight 'soldier'): the soldiers still waiting
        // stick out of the ground, and the impact splash is laid over the ground point.
        if (record.shell?.flight === 'soldier') {
            if (this.frame.length) {
                this.flushVectorMesh('frame-to-vector-switch');
                this.flush(this.frame, true);
                this.begin();
            }
            this.vectorContext.depthTest = true;
            this.vectorContext.depthWrite = false;
            record.renderer.drawImpact(
                x,
                y,
                this.grainSpriteScale(fx.grainType),
                this._renderDepth ?? 0,
                pending
                    ? {
                          mirror: Math.cos((fx.angle || 0) + flip) < 0,
                          own: this.isFriendlySide(pending.side),
                      }
                    : null,
            );
            return;
        }
        this.drawVectorBillboard(
            record,
            x,
            y,
            (fx.angle || 0) + flip + pose.rotation,
            (58 * this.sc()) / 200,
            { scaleX: pose.scaleX, scaleY: pose.scaleY, depthTest: true },
        );
    }
    grainUnitRecord(type) {
        const key = 'grain|' + type;
        let record = this.vectorUnitAssetCache.get(key);
        if (record) return record;
        const sprites = this.spriteRenderers[type];
        if (sprites) {
            record = { compiled: sprites, ground: [0, GRAIN_SPRITES[type].groundY], sprite: true };
            this.vectorUnitAssetCache.set(key, record);
            return record;
        }
        const source = window.RallyVectorAssets?.[type];
        if (!source) return null;
        const sockets = source.metadata.sockets,
            point = (id) => {
                const s = sockets[id];
                if (!s) throw new Error(`Grain body is missing socket ${id}`);
                return s.point;
            };
        record = { compiled: source, ground: point('ground') };
        this.vectorUnitAssetCache.set(key, record);
        return record;
    }
    // Poses every visible grain before any is drawn, so the context evaluates them in one pass
    // (budmori farm-renderer does the same). Entries arrive far to near; each grain's depth is its
    // world depth pulled nearer by its rank, so equal world depths still keep painter order.
    constructionWorkPose(unit, renderTick) {
        const work = unit?.constructionWork,
            target =
                work &&
                (this.snapshot.buildings || []).find(
                    (b) => b.id === work.targetId && b.alive !== false,
                );
        if (!target || work.phase === 'defend') return null;
        const phase = work.phase,
            progress = RangeUtil.clamp(
                (renderTick - work.phaseStartedAtTick) /
                    Math.max(
                        1,
                        (work.phaseEndsAtTick ?? work.phaseStartedAtTick) - work.phaseStartedAtTick,
                    ),
                0,
                1,
            );
        const to = this.worldToPx(this.viewX(target.x), this.viewY(target.y)),
            at = this.projectEntityScreen(unit, 'unit');
        const dx = to[0] - at.x,
            dy = to[1] - at.y,
            distance = Math.hypot(dx, dy) || 1,
            facing = dx < 0 ? -1 : 1;
        const active = phase === 'prepare' || phase === 'strike' || phase === 'recover';
        const lean =
            phase === 'prepare'
                ? -0.16 * progress
                : phase === 'strike'
                  ? -0.16 + 0.42 * progress
                  : phase === 'recover'
                    ? 0.26 * (1 - progress)
                    : 0;
        const squash =
            phase === 'prepare'
                ? 0.08 * progress
                : phase === 'strike'
                  ? 0.08 + 0.04 * progress
                  : phase === 'recover'
                    ? 0.12 * (1 - progress)
                    : 0;
        // Align the artwork with the collision silhouette only at confirmed contact.
        const contactInset =
            phase === 'recover' && work.lastHitTick != null
                ? this.unitRenderRadius(unit) * 0.2 * (1 - progress)
                : 0;
        return {
            phase,
            progress,
            active,
            facing,
            rotation: lean * facing,
            scaleX: 1 + squash,
            scaleY: 1 - squash,
            offsetX: (dx / distance) * contactInset,
            offsetY: (dy / distance) * contactInset,
            clip: active ? (phase === 'strike' || phase === 'recover' ? 'walk' : 'idle') : null,
        };
    }
    prepareGrainPoses(entries) {
        this.grainActorFrame++;
        const wallNow = performance.now();
        this.grainActorNow = wallNow;
        const now = this.presentationNow(wallNow);
        const displayMs =
            this.renderState.frame(now)?.timeMs ??
            this.snapshot.tick * this.presentationTargetIntervalMs();
        this.blightTimeMs = displayMs;
        this.blightShown = 0;
        for (const [id, freed] of this.blightFreed)
            if (freed.clock.expired || freed.clock.ageMs >= BlightLook.freeMs)
                this.blightFreed.delete(id);
        let rank = 0;
        for (const { kind, entity: u, world, depth } of entries) {
            if (kind !== 'unit' || !this.hasGrainArt(u)) continue;
            const record = this.grainUnitRecord(u.type);
            if (!record) continue;
            const grain = this.grainActor(u, record),
                actor = grain.actor,
                sprite = GRAIN_SPRITES[u.type],
                delta = this.renderTrackedDelta(u, 'unit'),
                moving = Math.hypot(delta.x, delta.y) > 0.01;
            const model = this.renderState.model('unit', u.id, now),
                entity = model?.entity || u,
                renderTick = model?.tick ?? this.snapshot.tick,
                grounded = UnitMotion.isGrounded(entity),
                impact = LaunchImpactArt.unitPose(entity, renderTick, this.snapshot.tps || SIM_TPS);
            const work = impact.active ? null : this.constructionWorkPose(entity, renderTick);
            let clip = !grounded
                    ? 'idle'
                    : work?.clip ||
                      (u.attackFlash > 0
                          ? 'fire'
                          : impact.active
                            ? 'idle'
                            : u.hitFlash > 0
                              ? 'hit'
                              : moving
                                ? 'walk'
                                : 'idle'),
                restart = false;
            if (record.sprite) {
                const chestnut = GRAIN_SPRITES[u.type]?.pose === 'thorn-thrower',
                    attack = !!(chestnut ? entity.attackFlash : u.attackFlash),
                    hit = !!(chestnut ? entity.hitFlash : u.hitFlash),
                    attackStarted = attack && !grain.attackLatch,
                    hitStarted = hit && !grain.hitLatch;
                if (attackStarted) grain.attackUntil = now + (sprite?.fireHoldMs ?? 425);
                if (hitStarted) grain.hitUntil = now + 295;
                grain.attackLatch = attack;
                grain.hitLatch = hit;
                clip = !grounded
                    ? 'idle'
                    : work?.active
                      ? work.clip
                      : grain.attackUntil > now
                        ? 'fire'
                        : impact.active
                          ? 'idle'
                          : grain.hitUntil > now
                            ? 'hit'
                            : moving
                              ? 'walk'
                              : 'idle';
                restart = clip === 'fire' ? attackStarted : clip === 'hit' && hitStarted;
            }
            // Declared motion (UnitMotionLook): windup-timed attack, distance-driven walk, springs.
            const motionStyle = this.motionOf(u.type),
                pop = motionStyle ? this.poppingUnits.get(u.id) : null;
            // A body busy with its own movement (a spin, a hero's roll) or art that is a rolling ball (`rigid`)
            // takes no flip, brace, lunge or spring transform.
            const returnAction =
                grounded && !impact.active && u.alive !== false
                    ? heroDashAction(entity.heroReturnDash, renderTick)
                    : null;
            const spinning =
                !!returnAction ||
                entity.spinAttack?.endTick > renderTick ||
                !!entity.heroRoll?.phase ||
                !!motionStyle?.rigid;
            let motionElapsed = null,
                brace = 0,
                facingSide = 0,
                reach = 0;
            if (motionStyle) {
                const sway = (grain.sway ??= UnitMotionLook.createState()),
                    screenDx = delta.x * (this.orientationRole() === 'guest' ? -1 : 1),
                    heading = Math.abs(screenDx) > 0.01 ? Math.sign(screenDx) : 0;
                UnitMotionLook.advance(sway, now, world.x, world.z, moving, heading);
                if (pop) {
                    clip = 'hit';
                    motionElapsed = 35;
                } else if (
                    grounded &&
                    !impact.active &&
                    !work?.active &&
                    !spinning &&
                    !sprite?.hitscanMuzzle
                ) {
                    // Only art that declares the grain rig's swing takes the shared attack timing.
                    const sharedTiming = !!motionStyle.grainSwing,
                        contactAge = grain.attackUntil > now ? now - (grain.attackUntil - 425) : -1,
                        attackMs = sharedTiming
                            ? UnitMotionLook.attackClipMs(entity.combat, renderTick, contactAge)
                            : null;
                    const combat = entity.combat,
                        from = combat?.attackWindupStartedAt,
                        until = combat?.attackWindupUntil,
                        winding = until > from && renderTick >= from && renderTick < until;
                    if (attackMs !== null) {
                        clip = 'fire';
                        motionElapsed = attackMs;
                    }
                    if (winding || contactAge >= 0) {
                        // The side of its target on screen; kept while the blow plays out.
                        const id = winding ? combat.attackWindupTargetId : entity.target,
                            target =
                                id &&
                                (this.renderState.entity('unit', id) ||
                                    this.snapshot.buildings.find((b) => b.id === id));
                        if (target)
                            grain.aimSide = this.viewX(target.x) < this.viewX(entity.x) ? -1 : 1;
                    }
                    if (contactAge >= 0 && contactAge < 220)
                        reach = 15 * (motionStyle.lunge || 1) * (1 - contactAge / 220);
                    if (winding) brace = (renderTick - from) / (until - from);
                    // The blade starts to sweep shortly before the hit lands.
                    if (winding && brace >= 0.45 && motionStyle.swing === 'slash') {
                        if (grain.slashFor !== from && grain.fxSize) {
                            grain.slashFor = from;
                            this.combatFxLook.slash({
                                at: { x: entity.x, y: entity.y, side: u.side },
                                size: grain.fxSize,
                                side: grain.aimSide || 1,
                                clock: this.localClock(),
                            });
                        }
                    }
                    if (contactAge >= 0 && grain.strikeFor !== grain.attackUntil) {
                        grain.strikeFor = grain.attackUntil;
                        UnitMotionLook.strike(sway, grain.aimSide || 1, motionStyle.lunge || 1);
                    }
                }
            }
            if (motionStyle) {
                const striking = grain.attackUntil > now || entity.combat?.attackWindupUntil > 0;
                if (!striking && Math.hypot(delta.x, delta.y) > 1) grain.aimSide = 0;
                facingSide = spinning ? 0 : grain.aimSide || 0;
            }
            let rapidFireMs = null;
            if (sprite?.hitscanMuzzle && grounded && !impact.active && !work?.active) {
                const shot = entity.combat?.basicAttackTick,
                    ageMs = ((renderTick - shot) * 1000) / (this.snapshot.tps || SIM_TPS);
                if (shot != null && ageMs >= 0 && ageMs < sprite.fireHoldMs) {
                    rapidFireMs = ageMs;
                    clip = 'fire';
                    const target =
                        this.renderState.entity('unit', entity.target) ||
                        (this.snapshot.buildings || []).find((b) => b.id === entity.target);
                    if (Number.isFinite(target?.x))
                        grain.hitscanFacing = this.viewX(target.x) < this.viewX(entity.x) ? -1 : 1;
                } else if (clip === 'fire') clip = moving ? 'walk' : 'idle';
            }
            let cornElapsed = null;
            grain.holdsKernel = false;
            if (
                GRAIN_SPRITES[u.type]?.pose === 'kernel-thrower' &&
                !impact.active &&
                !work?.active
            ) {
                const combat = entity.combat || u.combat || {},
                    start = Number(combat.attackWindupStartedAt),
                    end = Number(combat.attackWindupUntil),
                    launch = combat.lobLaunchTick == null ? null : Number(combat.lobLaunchTick),
                    tps = this.snapshot.tps || SIM_TPS;
                if (end > 0 && end > start && renderTick < end) {
                    cornElapsed = 620 * RangeUtil.clamp((renderTick - start) / (end - start), 0, 1);
                    grain.holdsKernel = true;
                } else if (Number.isFinite(launch)) {
                    // The projectile's first physical step runs during
                    // (lobLaunchTick - 1, lobLaunchTick], so release is at its start.
                    const ageMs = ((renderTick - (launch - 1)) * 1000) / tps;
                    if (ageMs >= -1000 / tps && ageMs < 330) {
                        cornElapsed = 620 + Math.max(0, ageMs);
                        grain.holdsKernel = ageMs < 0;
                    }
                }
                // Corn's throw is anchored to authority windup/release, not the
                // generic melee attackFlash latch (which would restart it later).
                clip =
                    cornElapsed != null
                        ? 'fire'
                        : grain.hitUntil > now
                          ? 'hit'
                          : moving
                            ? 'walk'
                            : 'idle';
                if (cornElapsed != null && entity.target) {
                    const target =
                        this.renderState.model('unit', entity.target, now)?.entity ||
                        (this.snapshot.buildings || []).find((b) => b.id === entity.target);
                    if (target && Number.isFinite(Number(target.x))) {
                        const worldDirection = Number(target.x) < Number(entity.x) ? -1 : 1;
                        grain.cornFacing =
                            this.orientationRole() === 'guest' ? -worldDirection : worldDirection;
                    }
                }
            }
            let chestnutFireMs = null,
                chestnutFacing = 1;
            if (
                GRAIN_SPRITES[u.type]?.pose === 'thorn-thrower' &&
                !impact.active &&
                !work?.active &&
                !entity.hitFlash
            ) {
                const combat = entity.combat || {},
                    start = Number(combat.attackWindupStartedAt) || 0,
                    end = Number(combat.attackWindupUntil) || 0,
                    launch = Number(combat.thornLaunchTick) || 0,
                    sinceLaunch = ((renderTick - launch) * 1000) / (this.snapshot.tps || SIM_TPS);
                if (end > start && renderTick >= start && renderTick <= end) {
                    chestnutFireMs =
                        Math.max(0, Math.min(1, (renderTick - start) / (end - start))) * 550;
                } else if (
                    launch &&
                    sinceLaunch >= -1000 / (this.snapshot.tps || SIM_TPS) &&
                    sinceLaunch < 850
                ) {
                    chestnutFireMs = 550 + Math.max(0, sinceLaunch);
                }
                if (chestnutFireMs !== null) {
                    clip = 'fire';
                    const target =
                        this.renderState.entity('unit', entity.target) ||
                        (this.snapshot.buildings || []).find((b) => b.id === entity.target);
                    const aimX = end > start && target ? target.x : combat.thornAimX;
                    if (Number.isFinite(aimX))
                        chestnutFacing = this.viewX(aimX) < this.viewX(entity.x) ? -1 : 1;
                }
            }
            let milletFireMs = null,
                milletFacing = 1;
            if (
                GRAIN_SPRITES[u.type]?.pose === 'body-charge' &&
                !impact.active &&
                !work?.active &&
                !entity.hitFlash
            ) {
                const combat = entity.combat || {},
                    start = Number(combat.attackWindupStartedAt) || 0,
                    end = Number(combat.attackWindupUntil) || 0,
                    hitTick = Number(combat.contactHitTick) || 0,
                    ageMs = ((renderTick - hitTick) * 1000) / (this.snapshot.tps || SIM_TPS);
                if (entity.contactAttack?.phase === 'charge') milletFireMs = 750;
                else if (end > start && renderTick >= start && renderTick <= end)
                    milletFireMs =
                        300 * RangeUtil.clamp((renderTick - start) / (end - start), 0, 1);
                else if (hitTick && ageMs >= 0 && ageMs < 600) milletFireMs = 900 + ageMs;
                if (milletFireMs !== null) {
                    clip = 'fire';
                    const target =
                        this.renderState.entity('unit', entity.target) ||
                        (this.snapshot.buildings || []).find((b) => b.id === entity.target);
                    const aimX =
                        target?.x ??
                        (Number.isFinite(entity.contactAttack?.retreatX)
                            ? 2 * entity.x - entity.contactAttack.retreatX
                            : entity.x + 1);
                    const worldDirection = aimX < entity.x ? -1 : 1;
                    milletFacing =
                        this.orientationRole() === 'guest' ? -worldDirection : worldDirection;
                }
            }
            const spinDefinition = UnitDefinition.get(u.type),
                spin = spinDefinition?.spinAttack
                    ? UnitSpinAttack.phases(
                          entity,
                          spinDefinition,
                          this.snapshot.tps || SIM_TPS,
                          (grain.spinStages ??= {}),
                      )
                    : null,
                roll = GRAIN_SPRITES[u.type]?.roll && grounded ? entity.heroRoll : null;
            const rollArt = GRAIN_SPRITES[u.type]?.roll;
            const rollProgress = roll?.phase ? rollArt.progress(roll, renderTick) : 0;
            // A hero art's own action pose (sprite.action, the melon's delivery and dash) replaces its attack and walk.
            const action =
                returnAction ??
                (sprite?.action && grounded && !impact.active && u.alive !== false
                    ? sprite.action(entity, renderTick)
                    : null);
            if (action)
                grain.heroFacing =
                    this.viewX(entity.x + action.dx * 100) < this.viewX(entity.x) ? -1 : 1;
            const heroBasic =
                sprite?.heroBasic && grounded && !work?.active && !action
                    ? heroBasicAttackElapsedMs(
                          entity.combat,
                          renderTick,
                          this.snapshot.tps || SIM_TPS,
                      )
                    : null;
            const heroFacesTarget = sprite?.heroBasic && heroBasic != null && !spin && !roll;
            const fruit = sprite?.fruitAttack ? entity.fruitAttack : null;
            if (heroBasic != null) {
                const targetId = entity.combat?.attackWindupTargetId ?? entity.target;
                const target =
                    targetId &&
                    (this.renderState.model('unit', targetId, now)?.entity ||
                        this.snapshot.buildings.find((entry) => entry.id === targetId));
                if (Number.isFinite(target?.x))
                    grain.heroFacing = this.viewX(target.x) < this.viewX(entity.x) ? -1 : 1;
            }
            if (sprite?.heroBasic && clip === 'fire' && heroBasic == null)
                clip = moving ? 'walk' : 'idle';
            if (heroBasic != null) clip = 'fire';
            if (sprite?.fruitAttack)
                actor.weaponAway = fruitShotsAt(fruit, renderTick).some(
                    (shot) => shot.kind === 'boomerang',
                );
            if (spin) clip = 'spin';
            if (roll?.phase) clip = 'roll';
            if (action) clip = action.clip;
            if (actor.setTeam) actor.setTeam(this.isFriendlySide(u.side));
            // A breathing unit's art (UnitBreathAttack): it faces and tilts toward its aim on screen, and its flame
            // (drawBreathFlames) grows in when it starts breathing and runs out when it stops, on the render clock.
            let aimFacing = 1;
            if (actor.setAim) {
                const breath = entity.breath,
                    spec = UnitDefinition.get(u.type).breathAttack,
                    camera = this._frameCamera || this.stableCamera(),
                    at = (this._aimScreenPoint ??= { x: 0, y: 0 }),
                    alive = u.alive !== false,
                    sustain = entity.sustain,
                    breathing = alive && grounded && !!sustain.active,
                    // Between breaths (SustainedAttack cooldown) the art shows it cooling down.
                    cooling = alive && !breathing && renderTick < sustain.readyTick,
                    // Screen geometry of the flame (pixels per world unit along and across the aim), reused per unit.
                    // on: null until first seen; one first seen already breathing shows its flame grown.
                    flame = (grain.flame ??= {
                        on: null,
                        startedAt: 0,
                        stoppedAt: null,
                        seed: HashUtil.hash(u.id) % 997,
                        // The soldier's own length (campaign upgrade longBreath), fixed when it is created.
                        length: UnitBreathAttack.length(entity, spec),
                        halfArc: (spec.arcDegrees * Math.PI) / 360,
                    }),
                    ax = breath.aimX / 10000,
                    ay = breath.aimY / 10000,
                    vx = this.viewX(world.x),
                    vz = this.viewY(world.z);
                camera.worldToScreenInto(vx, vz, world.groundY, at);
                flame.groundX = at.x;
                flame.groundY = at.y;
                camera.worldToScreenInto(
                    this.viewX(world.x + ax * 100),
                    this.viewY(world.z + ay * 100),
                    world.groundY,
                    at,
                );
                flame.forwardX = (at.x - flame.groundX) / 100;
                flame.forwardY = (at.y - flame.groundY) / 100;
                camera.worldToScreenInto(
                    this.viewX(world.x - ay * 100),
                    this.viewY(world.z + ax * 100),
                    world.groundY,
                    at,
                );
                flame.sideX = (at.x - flame.groundX) / 100;
                flame.sideY = (at.y - flame.groundY) / 100;
                camera.worldToScreenInto(vx + 100, vz, world.groundY, at);
                flame.pixelsPerUnit = Math.abs(at.x - flame.groundX) / 100;
                actor.setAim(flame.forwardX, flame.forwardY, breathing, alive, now, cooling);
                aimFacing = actor.facing;
                if (breathing && !flame.on) {
                    flame.startedAt = flame.on === null ? -Infinity : now;
                    flame.stoppedAt = null;
                } else if (!breathing && flame.on) flame.stoppedAt = now;
                flame.on = breathing;
                flame.cooling = cooling;
            }
            // A chain unit's art (UnitChainAttack): the channel and telegraph pose, and its lightning's links and timing
            // (drawChainBolts reads them after every grain is posed).
            if (actor.setChannel)
                this.prepareChainBolt(u, entity, grain, world, renderTick, now, grounded);
            // A flying unit's art (the dandelion's fluff), on the render tick's clock. A landing is the fall that
            // UnitFlight.drop starts (impact kind 'landing'); the height it fell from is drawn in screen pixels so the
            // fluff torn off there can stay up while the body drops.
            if (actor.setFlight) {
                const tps = this.snapshot.tps || SIM_TPS,
                    tickMs = 1000 / tps,
                    camera = this._frameCamera || this.stableCamera(),
                    vx = this.viewX(world.x),
                    vz = this.viewY(world.z),
                    at = (this._flightScreenPoint ??= { x: 0, y: 0 }),
                    groundPx = camera.worldToScreenInto(vx, vz, world.groundY, at).y,
                    motion = entity.impactMotion?.kind === 'landing' ? entity.impactMotion : null,
                    flight = (grain.flight ??= {});
                flight.phase = entity.flight?.phase;
                flight.alive = u.alive !== false;
                flight.altitude = (entity.flight?.altitudeFP || 0) / FP;
                flight.clockMs = renderTick * tickMs;
                flight.heightPx = groundPx - camera.worldToScreenInto(vx, vz, world.y, at).y;
                flight.landStartMs = motion ? motion.startTick * tickMs : NaN;
                flight.landEndMs = motion ? motion.endTick * tickMs : NaN;
                flight.dropFromPx = 0;
                if (motion) {
                    const fall =
                        RangeUtil.clamp(
                            renderTick - motion.startTick,
                            0,
                            motion.endTick - motion.startTick,
                        ) / tps;
                    flight.dropFromPx =
                        groundPx -
                        camera.worldToScreenInto(
                            vx,
                            vz,
                            world.y + (LaunchImpactRules.gravity * fall * fall) / 2,
                            at,
                        ).y;
                }
                actor.setFlight(flight);
            }
            // A potato knocked into the air stands up until it is down again.
            if (actor.setRootStage) {
                const tps = this.snapshot.tps || SIM_TPS,
                    rootingMs = grounded
                        ? ForwardCannon.rootingMs(
                              u.type,
                              entity.cannonTick,
                              renderTick,
                              tps,
                              u.rootsAs,
                          )
                        : null;
                actor.setRootStage(
                    (rootingMs !== null &&
                        ForwardCannon.stage(
                            u.type,
                            entity.cannonTick,
                            renderTick,
                            tps,
                            u.rootsAs,
                        )) ||
                        'standing',
                    rootingMs,
                );
            }
            let burstFacing = 1;
            if (actor.setWeaponState) {
                const pose = this.burstWeaponPose(u, entity, world, displayMs);
                if (grounded && !impact.active) burstFacing = pose.facing;
                actor.setWeaponState(
                    grounded && !impact.active ? pose : { shotsSpent: pose.shotsSpent },
                );
                if (grounded && !impact.active && pose.aimAngle != null) clip = 'fire';
                else if (grounded && !impact.active && clip === 'fire')
                    clip = moving ? 'walk' : 'idle';
            }
            if (
                actor.currentClip !== clip ||
                (restart && record.sprite && (clip === 'fire' || clip === 'hit'))
            )
                actor.play(clip, 0);
            if (roll?.phase) {
                actor.rollTuck = rollArt.tuck(roll.phase, rollProgress);
                actor.seekElapsed(0);
            } else if (spin) {
                const windupTicks = Math.max(1, spin.activeStartTick - spin.startTick);
                const activeTicks = Math.max(1, spin.activeEndTick - spin.activeStartTick);
                const recoveryTicks = Math.max(1, spin.endTick - spin.activeEndTick);
                const elapsed = Math.max(0, renderTick - spin.startTick);
                // Align all authored clip phases to their simulation intervals.
                actor.seekElapsed(
                    elapsed < windupTicks
                        ? (elapsed / windupTicks) * 1000
                        : elapsed < windupTicks + activeTicks
                          ? 1000 + ((elapsed - windupTicks) / activeTicks) * 2000
                          : 3000 + ((elapsed - windupTicks - activeTicks) / recoveryTicks) * 1000,
                );
            } else if (action) actor.seekElapsed(action.elapsed);
            else if (rapidFireMs != null) actor.seekElapsed(rapidFireMs);
            else if (heroBasic != null) actor.seekElapsed(heroBasic);
            else if (cornElapsed != null) actor.seekElapsed(cornElapsed);
            else if (chestnutFireMs !== null && clip === 'fire') actor.seekElapsed(chestnutFireMs);
            else if (milletFireMs !== null && clip === 'fire') actor.seekElapsed(milletFireMs);
            else if (
                motionStyle &&
                !motionStyle.rigid &&
                (motionElapsed !== null || (clip === 'walk' && !work?.active))
            ) {
                actor.startedAt =
                    now - (motionElapsed ?? UnitMotionLook.walkMs(grain.sway, motionStyle.walkMs));
                actor.seek(now);
            } else
                actor.seek(
                    work?.active && work.clip === 'idle'
                        ? 0
                        : now + (HashUtil.hash(u.id) % 997) * 7,
                );
            actor.preparePose();
            // Budmori bodies are front-facing: no rotation, ground socket on the unit's ground point.
            // A siege roll (HeroUltimate siegeRoll) grows the rind through its hop and shrinks it as it unfolds.
            const siegeScale =
                roll?.mode === 'siege'
                    ? 1 +
                      (HeroGrowth.declared(u.type, 'ultimate').siegeRoll.bodyScale - 1) *
                          (roll.phase === 'hop'
                              ? rollProgress
                              : roll.phase === 'unfold'
                                ? 1 - rollProgress
                                : 1)
                    : 1;
            const p = this.projectRenderWorldPosition(world),
                r = this.unitRenderRadius(u) * siegeScale,
                scale =
                    r *
                    GRAIN_SPRITE_BASE_SCALE *
                    (UnitVisualDefinition.get(u.type)?.visualScale || 1) *
                    (GRAIN_SPRITES[u.type]?.artScale || 1),
                m = grain.matrix;
            const angle =
                    work?.rotation ??
                    impact.rotation * (this.orientationRole() === 'guest' ? -1 : 1),
                cos = Math.cos(angle),
                sin = Math.sin(angle),
                sx =
                    scale *
                    impact.scaleX *
                    (work?.facing ??
                        (sprite?.fruitAttack || action || heroFacesTarget
                            ? grain.heroFacing || 1
                            : sprite?.hitscanMuzzle
                              ? grain.hitscanFacing || 1
                              : cornElapsed != null
                                ? grain.cornFacing || 1
                                : milletFireMs != null
                                  ? milletFacing
                                  : chestnutFacing * burstFacing * aimFacing)) *
                    (work?.scaleX ?? 1),
                sy = scale * impact.scaleY * (work?.scaleY ?? 1);
            m[0] = cos * sx;
            m[1] = sin * sx;
            m[2] = -sin * sy;
            m[3] = cos * sy;
            const cx = record.ground[0],
                cy = record.ground[1] - 120;
            m[4] = p.x + (work?.offsetX ?? 0) - m[0] * cx - m[2] * cy;
            m[5] = p.y + (work?.offsetY ?? 0) + r * 0.55 - 120 * scale - m[1] * cx - m[3] * cy;
            // Art that does not turn itself faces its target while it attacks.
            if (facingSide < 0 && !GRAIN_SPRITES[u.type].pose && !motionStyle.ownFacing) {
                m[0] = -m[0];
                m[1] = -m[1];
            }
            // Where and how large this body is on screen, for the combat effects (CombatFxLook).
            grain.groundX = p.x;
            if (!pop) grain.lastUnit = u;
            grain.groundY = p.y + r * 0.55;
            const bodyUnit = scale / (GRAIN_SPRITES[u.type]?.artScale || 1) / MOTION_FX_ART_SCALE;
            grain.fxSize = bodyUnit / this.sc();
            if (pop) {
                // The swell before the burst: wider, flatter, thrown a little way and lifted.
                const t = Math.max(0, pop.clock.ageMs) / CombatFxLook.popMs,
                    unit = bodyUnit,
                    ground = p.y + r * 0.55,
                    wide = 1 + 0.45 * t,
                    tall = 1 - 0.3 * t + 0.25 * Math.sin(t * Math.PI);
                m[0] *= wide;
                m[2] *= wide;
                m[4] = p.x + (m[4] - p.x) * wide + pop.dir * 12 * t * unit;
                m[1] *= tall;
                m[3] *= tall;
                m[5] = ground + (m[5] - ground) * tall - 14 * Math.sin(t * Math.PI) * unit;
            } else if (
                motionStyle &&
                grounded &&
                !work?.active &&
                ((!spinning && !impact.active && !action) ||
                    (spinDefinition?.poise &&
                        !roll &&
                        !motionStyle.rigid &&
                        action?.clip !== 'dash'))
            ) {
                // A braced body keeps its authoritative action clip. Its hit
                // springs deform the finished pose, not the attack clock.
                const reactionOnly = spinning || impact.active || !!action;
                UnitMotionLook.compose(
                    m,
                    p.x,
                    p.y + r * 0.55,
                    grain.sway,
                    bodyUnit,
                    reactionOnly ? 0 : brace,
                    facingSide || 1,
                    reactionOnly ? 0 : reach,
                    !reactionOnly && moving && motionStyle.bob
                        ? UnitMotionLook.hop(grain.sway) * motionStyle.bob
                        : 0,
                    !!spinDefinition?.poise,
                );
            }
            if (sprite?.heroBasic || sprite?.action) {
                // All hero dashes use the same ground-projected ghost spacing.
                actor.ghost = null;
                if (action?.ghost > 0) {
                    const behind = Object.assign((this._ghostWorld ??= {}), world);
                    behind.x = world.x - action.dx * HERO_DASH_GHOSTS.spacing * action.ghost;
                    behind.z = world.z - action.dy * HERO_DASH_GHOSTS.spacing * action.ghost;
                    const back = this.projectRenderWorldPosition(
                        behind,
                        (this._ghostScreen ??= {}),
                    );
                    const step = (actor.ghostStep ??= [0, 0]);
                    step[0] = back.x - p.x;
                    step[1] = back.y - p.y;
                    actor.ghost = step;
                }
            }
            grain.black = !!u.rootsAs;
            grain.beacon = u.rootsAs ? BuildingDefinition.get(u.rootsAs).beacon : null;
            grain.flash =
                grain.sprite &&
                (pop ? pop.clock.ageMs < CombatFxLook.popMs * 0.35 : grain.flashUntil > now);
            // The body's middle on screen (a chain's link lands there; a flyer's includes its height).
            grain.anchorX = p.x;
            grain.anchorY =
                p.y +
                r * 0.55 -
                r *
                    GRAIN_SPRITE_BASE_SCALE *
                    (UnitVisualDefinition.get(u.type)?.visualScale || 1) *
                    150;
            if (roll?.phase) {
                const heading =
                    (this.orientationRole() === 'guest' ? -1 : 1) *
                    Math.sign(Math.abs(roll.dx) > 0.001 ? roll.dx : roll.dy);
                rollArt.setMatrix(
                    m,
                    p.x,
                    p.y + r * 0.55,
                    scale,
                    heading,
                    roll.distance / roll.length,
                    actor.rollTuck,
                    roll.phase === 'unfold' ? rollProgress : 0,
                );
            }
            // A self-propelled rolling body (RollingBody): its art follows its motion.
            sprite?.rolling?.prepare(
                grain,
                entity,
                world,
                renderTick,
                now,
                this.snapshot.tps || SIM_TPS,
                this.orientationRole() === 'guest' ? -1 : 1,
            );
            grain.depth = RangeUtil.clamp(depth, -0.98, 0.98) - ++rank * GRAIN_DEPTH_RANK_STEP;
            grain.corpse = this.corpseIds.has(u.id);
            // The blight mark: none (-1) on a corpse, so a dying unit drops its soot and ring at once.
            const dead = grain.corpse || u.alive === false,
                marked = dead ? -1 : this.blightFreeing(u);
            let blight = marked < 1 ? marked : -1;
            if (blight >= 0) grain.blightLostMs = -1;
            else if (
                !dead &&
                marked < 0 &&
                grain.blight === 0 &&
                grain.blightFrame === this.grainActorFrame - 1
            ) {
                // The freed state reaches the display before its `blightFreed` event (events wait for the display
                // time, which trails the newest state): the mark holds until the event starts the blow-off.
                if (grain.blightLostMs < 0) grain.blightLostMs = displayMs;
                const waited = displayMs - grain.blightLostMs;
                if (waited >= 0 && waited < BlightLook.eventWaitMs) blight = 0;
            }
            grain.blight = blight;
            grain.blightFrame = this.grainActorFrame;
            if (grain.blight >= 0) {
                grain.bodyHalf = p.y + r * 0.55 - grain.anchorY;
                this.blightShown++;
            }
            grain.stoppedMs = grain.corpse ? this.corpseStoppedMs(u.id, now) : -1;
            grain.face = grain.corpse
                ? DEAD_UNIT_LOOK.face
                : grounded && (clip === 'fire' || spin || roll?.phase)
                  ? 'attack'
                  : impact.expression ||
                    ((record.sprite ? clip === 'hit' : u.hitFlash > 0)
                        ? 'hurt'
                        : work?.clip ||
                            spin ||
                            (record.sprite ? clip === 'fire' : u.attackFlash > 0)
                          ? 'attack'
                          : 'neutral');
            grain.bodyDrawn = false;
        }
        this.vectorContext.preparePoses();
    }
    // The burst's shots (UnitBurstAttack) come from its sustained-attack timing (Unit.sustain).
    burstWeaponPose(unit, entity, world, displayMs) {
        const combat = entity.combat,
            burst = combat?.burstAttack,
            sustain = entity.sustain,
            spec = UnitDefinition.get(unit.type).sustain,
            tps = this.snapshot.tps || SIM_TPS,
            stepMs = this.presentationTargetIntervalMs(),
            lastShotTick = burst ? SustainedAttack.lastTick(sustain, spec, tps) : null,
            age = lastShotTick == null ? Infinity : displayMs - lastShotTick * stepMs,
            shooting =
                !!burst &&
                sustain.active &&
                sustain.nextTick < sustain.endTick - SustainedAttack.recoverTicks(tps, spec),
            reloading = !shooting && displayMs >= sustain.readyTick * stepMs,
            shotsSpent = !burst || reloading ? 0 : SustainedAttack.tickCount(sustain, spec, tps),
            windup = combat?.attackWindupUntil > 0,
            aiming = windup || shooting || (age >= 0 && age < 140);
        const pose = { aimAngle: null, facing: 1, shotsSpent, recoilAgeMs: age };
        if (!aiming) return pose;
        const kind = windup ? combat.attackWindupTargetKind : burst?.targetKind,
            id = windup ? combat.attackWindupTargetId : burst?.targetId,
            target =
                kind === 'building'
                    ? this.snapshot.buildings.find((building) => building.id === id)
                    : this.renderState.entity(kind, id);
        const destination = target
            ? this.projectEntityScreen(target, kind)
            : burst &&
              this.projectRenderWorldPosition({
                  x: burst.aimX,
                  y: burst.aimHeightFP / FP,
                  z: burst.aimY,
                  groundY: 0,
              });
        if (!destination) return pose;
        const source = this.projectRenderWorldPosition(world),
            dx = destination.x - source.x,
            dy = destination.y - source.y + this.unitRenderRadius(unit) * 0.4;
        pose.facing = dx < 0 ? -1 : 1;
        pose.aimAngle = Math.atan2(dy, Math.abs(dx));
        return pose;
    }
    // Opaque bodies go first, grouped by species, writing depth: the native path draws each species in one
    // instanced call and the depth buffer, not submission order, settles overlaps. Faces follow in painter order.
    // Art that lies under every body (sprite drawUnderlay: the dandelion's see-through fluff), in painter order
    // without writing depth, before any body or face, so no body or face is ever veiled by it.
    drawGrainUnderlays(entries) {
        const C = this.vectorContext;
        let drawn = false;
        for (const { kind, entity: u } of entries) {
            if (kind !== 'unit') continue;
            const grain = this.grainActors.get(u.id);
            if (!grain?.compiled.drawUnderlay || grain.frame !== this.grainActorFrame) continue;
            if (!drawn) {
                C.depthTest = !!this.passState.depthEnabled;
                C.depthWrite = false;
                C.depthFunc = this.passState.depthFunc || 'lequal';
                drawn = true;
            }
            const renderer = grain.compiled;
            renderer.paint =
                grain.stoppedMs >= 0 ? DeadUnitLook.paint(grain.stoppedMs, this.corpsePaint) : null;
            try {
                renderer.drawUnderlay(grain.actor, grain.matrix, grain.depth);
            } finally {
                renderer.paint = null;
            }
        }
        if (!drawn) return;
        C.depth = 0;
        C.depthTest = false;
        C.depthFunc = 'lequal';
    }
    drawGrainBodies(entries) {
        if (!this.passState.depthEnabled) return;
        const C = this.vectorContext,
            groups = this.grainBodyGroups;
        for (const g of groups.values()) g.length = 0;
        this.riceBodyGroup.length = 0;
        for (const { kind, entity: u } of entries) {
            if (kind !== 'unit') continue;
            const grain = this.grainActors.get(u.id);
            // A greying (see-through) corpse must not write depth: it is drawn in painter order (drawGrainUnit).
            if (!grain || grain.frame !== this.grainActorFrame || grain.stoppedMs >= 0) continue;
            if (grain.sprite) {
                this.riceBodyGroup.push(grain);
                continue;
            }
            if (!this.grainBodyOpaque(grain)) continue;
            let g = groups.get(grain.compiled);
            if (!g) groups.set(grain.compiled, (g = []));
            g.push(grain);
        }
        C.depthTest = true;
        C.depthWrite = true;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        for (const g of groups.values())
            for (const grain of g) {
                C.depth = grain.depth;
                C.drawVectorActor(grain.actor, { matrix: grain.matrix });
                grain.bodyDrawn = true;
            }
        this.worldMaterials.begin();
        for (const grain of this.riceBodyGroup) {
            if (grain.beacon) this.drawBeaconOutline(grain);
            if (grain.black) grain.compiled.paint = BLIGHT_LOOK.black;
            if (grain.flash) grain.compiled.paint = grain.flashPaint;
            this.worldMaterials.body(grain.compiled, grain.actor, grain.matrix, grain.depth);
            grain.compiled.paint = null;
            grain.bodyDrawn = true;
        }
        this.worldMaterials.end(this.canvas, C.depthFunc);
        C.depth = 0;
        C.depthTest = false;
        C.depthWrite = false;
        C.depthFunc = 'lequal';
    }
    // The bright outline of a soldier that will stand up as a cannon with a `beacon`: its body's silhouette in that
    // colour, shifted eight ways and drawn just behind it.
    drawBeaconOutline(grain) {
        const paint = this.beaconPaint,
            width = Math.max(1.5, 2.5 * this.sc()),
            body = grain.matrix;
        paint.wash = grain.beacon.outline;
        grain.compiled.paint = paint;
        for (let i = 0; i < this.beaconMatrices.length; i++) {
            const m = this.beaconMatrices[i],
                angle = (i * Math.PI) / 4;
            for (let k = 0; k < 6; k++) m[k] = body[k];
            m[4] += Math.cos(angle) * width;
            m[5] += Math.sin(angle) * width;
            grain.compiled.drawBody(grain.actor, m, grain.depth + GRAIN_DEPTH_RANK_STEP / 4);
        }
        grain.compiled.paint = null;
    }
    // The ring of light under every soldier standing on creep (BlightField.shelteredBy, the rule the sim buffs by),
    // one stretch of the mesh batch before the team rings, which stay on top of it.
    drawCreepGlows(units) {
        const patches = this.snapshot.blightField?.patches;
        if (!patches?.length) return;
        const C = this.vectorContext,
            previousColor = C.forceColor,
            previousAlpha = C.globalAlpha,
            previousDepth = C.depth,
            now = this.renderState.frame(this.presentationNow()).timeMs;
        let drawn = false;
        for (const u of units) {
            if (this.corpseIds.has(u.id) || !BlightField.shelteredBy(patches, u)) continue;
            if (!drawn) {
                if (this.frame.length) {
                    this.flush();
                    this.begin();
                }
                C.depthTest = !!this.passState.depthEnabled;
                C.depthWrite = false;
                C.depthFunc = this.passState.depthFunc || 'lequal';
                drawn = true;
            }
            const groundWorld = this.resolveGroundShadowPosition(u, 'unit'),
                ground = this.projectRenderWorldPosition(groundWorld),
                r = this.unitRenderRadius(u),
                rx = r * 1.05;
            C.depth = this.spriteDepthForWorld(groundWorld, 0.0002);
            this.blightArt.drawCreepGlow(
                C,
                ground.x,
                ground.y + r * 0.55,
                rx,
                rx * BattlefieldProjection.groundScale,
                now,
            );
        }
        if (!drawn) return;
        C.forceColor = previousColor;
        C.globalAlpha = previousAlpha;
        C.depth = previousDepth;
        C.depthTest = false;
    }
    // The soldiers healing on creep (hurt and standing on a field), asked in the world pass; their green plus signs
    // are drawn on the 2D layer over the health bars (drawWorldHudOverlay).
    collectCreepHeals(entries) {
        this.creepHealCount = 0;
        const patches = this.snapshot.blightField?.patches;
        if (!patches?.length) return;
        for (const { kind, entity: u } of entries) {
            if (
                kind !== 'unit' ||
                !(u.hp < u.maxHp) ||
                this.corpseIds.has(u.id) ||
                !BlightField.shelteredBy(patches, u)
            )
                continue;
            const mark = (this.creepHeals[this.creepHealCount++] ||= {
                    seed: 0,
                    x: 0,
                    y: 0,
                    half: 0,
                }),
                grain = this.grainActors.get(u.id);
            if (grain && grain.frame === this.grainActorFrame) {
                mark.seed = grain.idSeed;
                mark.x = grain.anchorX;
                mark.y = grain.anchorY;
                mark.half = grain.bodyHalf;
            } else {
                // A body of its own picture (the black fog).
                const feet = this.unitFeetOnScreen(u),
                    half = this.unitRenderRadius(u);
                mark.seed = HashUtil.hash(u.id);
                mark.x = feet.x;
                mark.y = feet.y - half;
                mark.half = half;
            }
        }
    }
    drawCreepHeals(ctx) {
        const px = this.canvas.clientWidth > 0 ? this.canvas.width / this.canvas.clientWidth : 1,
            unit = this.sc();
        for (let i = 0; i < this.creepHealCount; i++) {
            const { seed, x, y, half } = this.creepHeals[i];
            this.blightArt.drawPluses(ctx, seed, x, y, half, px, unit, this.blightTimeMs);
        }
    }
    // The blight's broken rings, one stretch of the ring batch after every team ring (noted by drawUnitShadow).
    drawBlightRings() {
        const rings = this.blightRings;
        if (!rings.length) return;
        const C = this.vectorContext,
            previousColor = C.forceColor,
            previousAlpha = C.globalAlpha,
            previousDepth = C.depth;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        for (let i = 0; i < rings.length; i += 7) {
            C.depth = rings[i + 4];
            this.blightArt.drawRing(
                C,
                rings[i],
                rings[i + 1],
                rings[i + 2],
                rings[i + 3],
                rings[i + 5],
                rings[i + 6],
            );
        }
        rings.length = 0;
        C.forceColor = previousColor;
        C.globalAlpha = previousAlpha;
        C.depth = previousDepth;
        C.depthTest = false;
    }
    // The blight's soot on the marked grains, after every grain: each mote is the shared atlas particle, depth-tested
    // just in front of its own body so a nearer body still covers it. One quad stream whatever the unit count.
    drawBlightSoot(entries) {
        const art = this.effectArt.thorn,
            mounted = this.blightMounted,
            clouds = this.snapshot.fogArrival?.coming;
        if ((!this.blightShown && !mounted.length && !clouds?.length) || !art) {
            mounted.length = 0;
            return;
        }
        const C = this.vectorContext,
            px = this.canvas.clientWidth > 0 ? this.canvas.width / this.canvas.clientWidth : 1,
            unit = this.sc();
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        for (const { kind, entity: u } of entries) {
            if (kind !== 'unit') continue;
            const grain = this.grainActors.get(u.id);
            if (!grain || grain.frame !== this.grainActorFrame || grain.blight < 0) continue;
            this.blightArt.drawMotes(
                art,
                grain.depth - GRAIN_DEPTH_RANK_STEP * 0.75,
                u.type,
                grain.idSeed,
                grain.anchorX,
                grain.anchorY,
                grain.bodyHalf,
                px,
                unit,
                this.blightTimeMs,
                grain.blight,
                grain.blight > 0
                    ? BlightLook.freeMotes(this.blightFreed.get(u.id)?.together.count ?? 1)
                    : undefined,
            );
        }
        for (let i = 0; i < mounted.length; i += 6) {
            const u = mounted[i];
            this.blightArt.drawMotes(
                art,
                mounted[i + 4] - GRAIN_DEPTH_RANK_STEP,
                u.type,
                HashUtil.hash(u.id),
                mounted[i + 1],
                mounted[i + 2],
                mounted[i + 3],
                px,
                unit,
                this.blightTimeMs,
                mounted[i + 5],
            );
        }
        mounted.length = 0;
        if (clouds?.length) this.drawFogArrivals(art, clouds);
    }
    // The black fogs gathering (FogArrival, BlightLook.drawCloud), in the soot's own quad stream: the soot comes
    // down the wind to its place and thickens until the fog appears. Shown in the fog of war too.
    drawFogArrivals(art, clouds) {
        const look = BLIGHT_LOOK.cloud,
            sc = this.sc(),
            [windX, windY] = look.wind,
            surfaces = this.world.terrain.surfaces;
        for (const cloud of clouds) {
            const { x, y, radius } = cloud;
            // A warning, not a unit: it shows in the fog of war too, or one coming from the unseen would warn no one.
            const near = this.fogArrivalProgress(cloud, this.blightTimeMs),
                // It slows as it comes in.
                left = (1 - near) * (1 - near),
                wx = x - windX * look.drift * left,
                wy = y - windY * look.drift * left;
            if (!this.onScreenAuth(wx, wy, radius + look.streak)) continue;
            const height = surfaces.heightAt(x, y) + look.lift * left,
                [cx, cy] = this.worldToPx(this.viewX(wx), this.viewY(wy), height),
                [tx, ty] = this.worldToPx(
                    this.viewX(wx + windX * look.streak),
                    this.viewY(wy + windY * look.streak),
                    height,
                );
            this.blightArt.drawCloud(
                art,
                // In front of everything standing on the ground it covers.
                this.renderDepthForWorld({ z: y + radius }) - GRAIN_DEPTH_RANK_STEP,
                (x * 8192 + y) * 4096 + (cloud.warnTick % 4096),
                cx,
                cy,
                radius * sc,
                BattlefieldProjection.planarY(radius) * sc,
                tx - cx,
                ty - cy,
                this.blightTimeMs,
                near,
            );
        }
    }
    grainBodyOpaque(grain) {
        const expression = grain.actor.currentExpression,
            cache = this.grainOpaqueCoverage;
        let byExpression = cache.get(grain.compiled);
        if (!byExpression) cache.set(grain.compiled, (byExpression = new Map()));
        if (!byExpression.has(expression)) {
            const geometry = grain.compiled.geometry;
            byExpression.set(
                expression,
                RallyGamekit.hasOpaqueCoverage(geometry, {
                    indexVariant: geometry.expressionIndices?.[expression] ? expression : null,
                }),
            );
        }
        return byExpression.get(expression);
    }
    // The painter-order part of a grain: its face, and its body too when that was not depth-batched.
    // The face sits just in front of its own body and behind every nearer grain. The depth policy stays set
    // until the world pass ends, since changing it closes the vector stream that batches every face.
    drawGrainUnit(u) {
        const grain = this.grainActors.get(u.id);
        if (!grain || grain.frame !== this.grainActorFrame)
            throw new Error(`Grain ${u.id} was drawn without a prepared pose`);
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-vector-switch');
            this.flush(this.frame, true);
            this.begin();
        }
        const C = this.vectorContext;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        if (grain.sprite && grain.stoppedMs >= 0) {
            this.drawGrainCorpse(grain);
            return;
        }
        if (grain.sprite && grain.beacon && !grain.bodyDrawn) this.drawBeaconOutline(grain);
        if (grain.sprite && grain.black) grain.compiled.paint = BLIGHT_LOOK.black;
        if (grain.sprite && grain.flash) grain.compiled.paint = grain.flashPaint;
        if (grain.sprite) {
            if (!grain.bodyDrawn) grain.compiled.drawBody(grain.actor, grain.matrix, grain.depth);
            // Effects that trail behind a body, drawn just behind it.
            grain.compiled.drawBehind?.(
                grain.actor,
                grain.matrix,
                grain.depth + GRAIN_DEPTH_RANK_STEP / 4,
            );
            grain.compiled.drawFace(
                grain.actor,
                grain.matrix,
                grain.depth - GRAIN_DEPTH_RANK_STEP / 2,
                grain.face,
            );
            if (grain.holdsKernel)
                grain.compiled.drawHeldKernel(
                    grain.actor,
                    grain.matrix,
                    grain.depth - GRAIN_DEPTH_RANK_STEP / 2,
                );
            grain.compiled.paint = null;
            this.vectorAssetDrawnInstances = (this.vectorAssetDrawnInstances || 0) + 1;
            return;
        }
        C.depth = grain.depth;
        if (!grain.bodyDrawn) C.drawVectorActor(grain.actor, { matrix: grain.matrix });
        C.depth = grain.depth - GRAIN_DEPTH_RANK_STEP / 2;
        // Budmori faces: shared eye/mouth/cheek atlas parts placed on this body's posed face sockets.
        this.grainFaces.draw(grain.compiled, grain.actor, grain.face, grain.matrix, 1);
        this.vectorAssetDrawnInstances = (this.vectorAssetDrawnInstances || 0) + 1;
    }
    // A stopped corpse: its body and face in the grey paint, in painter order without depth writes.
    drawGrainCorpse(grain) {
        const renderer = grain.compiled;
        renderer.paint = DeadUnitLook.paint(grain.stoppedMs, this.corpsePaint);
        try {
            renderer.drawBody(grain.actor, grain.matrix, grain.depth);
            renderer.drawFace(
                grain.actor,
                grain.matrix,
                grain.depth - GRAIN_DEPTH_RANK_STEP / 2,
                grain.face,
            );
        } finally {
            renderer.paint = null;
        }
        this.vectorAssetDrawnInstances = (this.vectorAssetDrawnInstances || 0) + 1;
    }
    grainActor(u, record) {
        let grain = this.grainActors.get(u.id);
        if (grain?.compiled !== record.compiled) {
            grain?.actor.dispose();
            // Give the pose atlas room on smaller GPUs before allocating a new row.
            // An actor not yet used this frame can be recreated if it becomes visible.
            if (!grain && this.grainActors.size >= Math.max(1, this.device.maxTextureSize - 64)) {
                for (const [id, cached] of this.grainActors) {
                    if (cached.frame === this.grainActorFrame) continue;
                    cached.actor.dispose();
                    this.grainActors.delete(id);
                    break;
                }
            }
            grain = {
                actor: record.sprite
                    ? record.compiled.createActor()
                    : RallyGamekit.createVectorActor(this.vectorContext, record.compiled, {
                          clip: 'idle',
                          startedAtMs: 0,
                      }),
                compiled: record.compiled,
                sprite: !!record.sprite,
                ground: record.ground,
                matrix: new Float64Array(6),
                idSeed: HashUtil.hash(u.id),
                blight: -1,
                blightFrame: 0,
                blightLostMs: -1,
                depth: 0,
                face: 'neutral',
                bodyDrawn: false,
                frame: 0,
            };
            this.grainActors.set(u.id, grain);
        }
        if (grain.hidden) {
            // A newly allocated actor starts idle and has no one-frame latches.
            // Reusing the pose resource must preserve that same re-entry behavior.
            grain.actor.play('idle', 0);
            grain.attackLatch = false;
            grain.hitLatch = false;
            grain.attackUntil = 0;
            grain.hitUntil = 0;
            grain.flashUntil = 0;
            grain.sway = null;
            grain.lastUnit = null;
            grain.aimSide = 0;
            grain.slashFor = null;
            grain.cornFacing = undefined;
            grain.hitscanFacing = undefined;
            grain.hidden = false;
        }
        grain.frame = this.grainActorFrame;
        grain.lastVisibleMs = this.grainActorNow;
        return grain;
    }
    clearGrainActors() {
        for (const grain of this.grainActors.values()) grain.actor.dispose();
        this.grainActors.clear();
    }
    // Keep recently hidden pose resources briefly; never draw them outside visibility.
    pruneGrainActors() {
        let hidden = 0;
        for (const [id, grain] of this.grainActors)
            if (grain.frame !== this.grainActorFrame) {
                if (
                    !this.renderState.entity('unit', id) ||
                    this.grainActorNow - grain.lastVisibleMs >= GRAIN_ACTOR_RETENTION_MS
                ) {
                    grain.actor.dispose();
                    this.grainActors.delete(id);
                } else {
                    grain.hidden = true;
                    hidden++;
                }
            }
        if (hidden > GRAIN_ACTOR_HIDDEN_LIMIT)
            for (const [id, grain] of this.grainActors) {
                if (hidden <= GRAIN_ACTOR_HIDDEN_LIMIT) break;
                if (grain.frame === this.grainActorFrame) continue;
                grain.actor.dispose();
                this.grainActors.delete(id);
                hidden--;
            }
    }
    flushVectorMesh(reason) {
        return this.vectorContext.active ? this.vectorContext.flush(reason) : undefined;
    }
    drawUnitSafely(u, renderOptions = null) {
        try {
            return this.drawUnit(u, renderOptions);
        } catch (err) {
            this.reportEntityRenderError('unit', u, err);
            try {
                const q = this.projectEntityScreen(u, 'unit');
                this.circle(
                    q.x,
                    q.y,
                    Math.max(4 * (this.replayZoom || 1), this.unitRenderRadius(u)),
                    u.side === this.mySide() ? [0.18, 0.43, 0.93, 1] : [0.72, 0.25, 0.22, 1],
                    10,
                );
            } catch (fallbackErr) {
                this.reportEntityRenderError('unit-fallback', u, fallbackErr);
            }
        }
    }
    reportEntityRenderError(kind, entity, err) {
        this.entityRenderErrors ??= new Set();
        const key = `${kind}:${entity?.type || 'unknown'}:${String(err?.message || err)}`;
        if (this.entityRenderErrors.has(key)) return;
        this.entityRenderErrors.add(key);
        console.error('[쌀콩팡!] entity render fallback', kind, entity?.type, err);
    }
    reportRenderFatal(err) {
        if (this.renderFatalReported) return;
        this.renderFatalReported = true;
        const s = this.snapshot || {},
            entity = this.renderEntity || null;
        const diag = {
            kind: 'SSALKONGPANG_RENDER_FATAL',
            build: BUILD_META.id,
            buildMetadata: BUILD_META.snapshot(),
            at: new Date().toISOString(),
            renderer: this.backend || null,
            tick: Number(s.tick) || 0,
            tps: Number(s.tps) || 0,
            stage: this.renderStage || 'unknown',
            entity: entity
                ? {
                      id: entity.id || null,
                      type: entity.type || null,
                      side: entity.side ?? null,
                      x: entity.x ?? null,
                      y: entity.y ?? null,
                  }
                : null,
            projectiles: s.projectiles?.length || 0,
            units: s.units?.length || 0,
            message: String(err?.message || err),
            stack: String(err?.stack || ''),
        };
        DiagnosticPresentation.presentFatalDiagnostic(diag);
    }
    drawBuildingSafely(b) {
        try {
            return this.drawBuilding(b);
        } catch (err) {
            this.reportEntityRenderError('building', b, err);
            try {
                const q = this.worldToPx(this.viewX(b.x), this.viewY(b.y)),
                    r = Math.max(
                        12,
                        (BuildingDefinition.get(b.type)?.size || 40) * this.sc() * 0.55,
                    );
                this.rect(
                    q[0] - r,
                    q[1] - r,
                    r * 2,
                    r * 2,
                    b.side === this.mySide() ? [0.18, 0.43, 0.93, 1] : [0.72, 0.25, 0.22, 1],
                );
            } catch (fallbackErr) {
                this.reportEntityRenderError('building-fallback', b, fallbackErr);
            }
        }
    }
    drawProjectileSafely(p, world) {
        if (!this.isFriendlySide(p.side) && !this.visibleRaw(p.x, p.y)) return;
        try {
            return this.drawProjectile(p, world);
        } catch (err) {
            this.reportEntityRenderError('projectile', p, err);
            try {
                const q = this.projectEntityScreen(p, 'projectile');
                this.circle(
                    q.x,
                    q.y,
                    Math.max(2, (p.drawRadius || 4) * this.sc()),
                    [1, 0.75, 0.25, 1],
                    8,
                );
            } catch (fallbackErr) {
                this.reportEntityRenderError('projectile-fallback', p, fallbackErr);
            }
        }
    }

    drawUnit(u, renderOptions = null) {
        const own = u.side === this.mySide();
        if (!renderOptions?.visibilityChecked && !own && !this.visibleRaw(u.x, u.y)) return;
        // Health/status bars are drawn by drawWorldHudOverlay(), never in the unit pass.
        if (UnitVisualDefinition.get(u.type)?.look) this.drawBlackFog(u);
        else this.drawGrainUnit(u);
    }
    // Its size beside the Definition's: a stage's weaker fog (a smaller `whisperRadius`) is drawn smaller.
    blackFogScale(u) {
        const { radius } = UnitDefinition.get(u.type).whisper;
        return (u.whisperRadius ?? radius) / radius;
    }
    // How far above its ground point the drawn fog reaches, in canvas pixels (its feet lie a little below it).
    blackFogHeight(u) {
        const art =
            BlackFogLook.bodyHeight(RangeUtil.clamp(u.hp / u.maxHp, 0, 1)) *
            BLACK_FOG_LOOK.bodyUnit *
            this.blackFogScale(u);
        return art * this.sc() - this.unitRenderRadius(u) * 0.55;
    }
    // A unit's feet on screen, where its team ring lies.
    unitFeetOnScreen(u) {
        const ground = this.projectRenderWorldPosition(this.resolveGroundShadowPosition(u, 'unit'));
        return { x: ground.x, y: ground.y + this.unitRenderRadius(u) * 0.55, ground };
    }
    // A blight root (sim/blight-field.js): one picture of the fog's own image, standing at its place.
    drawBlightRoot(b) {
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-vector-switch');
            this.flush(this.frame, true);
            this.begin();
        }
        const C = this.vectorContext;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        const [x, y] = this.worldToPx(this.viewX(b.x), this.viewY(b.y)),
            unit = BLACK_FOG_LOOK.rootUnit * this.sc();
        this.worldMaterials.drawFogPart(
            this.canvas,
            this.blackFogLook,
            'root',
            x,
            y,
            unit,
            this._renderDepth ?? 0,
            !!this.passState.depthEnabled,
            C.depthFunc,
        );
        if (this.worldMaterials.enabled) this.worldMaterials.activeBuildings.add(b.type);
    }
    drawBlackFog(u) {
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-vector-switch');
            this.flush(this.frame, true);
            this.begin();
        }
        const C = this.vectorContext;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        const feet = this.unitFeetOnScreen(u);
        const { picture, scale } = BlackFogLook.body(RangeUtil.clamp(u.hp / u.maxHp, 0, 1));
        this.worldMaterials.drawFogPart(
            this.canvas,
            this.blackFogLook,
            picture,
            feet.x,
            feet.y,
            scale * BLACK_FOG_LOOK.bodyUnit * this.blackFogScale(u) * this.sc(),
            this._renderDepth ?? 0,
            !!this.passState.depthEnabled,
            C.depthFunc,
        );
    }
    // On the ground under every unit: each fog's whisper range and the rings under the soldiers it whispers to.
    drawWhisperGround(units) {
        const C = this.vectorContext,
            sc = this.sc();
        let drawn = false;
        for (const u of units) {
            if (u.alive === false) continue;
            const range = UnitDefinition.get(u.type)?.whisper;
            if (!range && !u.whispered) continue;
            if (!drawn) {
                if (this.frame.length) {
                    this.flush();
                    this.begin();
                }
                C.depth = 0;
                C.depthTest = false;
                C.depthWrite = false;
                drawn = true;
            }
            const feet = this.unitFeetOnScreen(u);
            if (range) {
                const size = ((u.whisperRadius ?? range.radius) * sc) / BLACK_FOG_LOOK.rangeRadius;
                // The picture is the ground ellipse of the projection already (208 by 125).
                this.blackFogLook.draw('range', feet.ground.x, feet.ground.y, size, size, 0);
            } else
                this.blackFogLook.drawRing(
                    this.whisperStep(u),
                    feet.x,
                    feet.y,
                    BLACK_FOG_LOOK.markUnit * sc,
                );
        }
        if (drawn) this.flushVectorMesh('whisper-ground-end');
    }
    // How far the whisper has gone, 0..2: a third of its delay each.
    whisperStep(u) {
        const { since, due } = u.whispered;
        return RangeUtil.clamp(
            Math.floor((3 * (this.snapshot.tick - since)) / (due - since)),
            0,
            2,
        );
    }
    // Over every sprite: the three dots above each whispered soldier's head.
    drawWhisperDots(units) {
        const C = this.vectorContext;
        let first = true;
        for (const u of units) {
            if (!u.whispered || u.alive === false) continue;
            if (first) {
                if (this.frame.length) {
                    this.flushVectorMesh('frame-to-vector-switch');
                    this.flush(this.frame, true);
                    this.begin();
                }
                C.depth = 0;
                C.depthTest = false;
                C.depthWrite = false;
                first = false;
            }
            const feet = this.unitFeetOnScreen(u);
            this.blackFogLook.drawDots(
                this.whisperStep(u),
                feet.x,
                feet.y,
                BLACK_FOG_LOOK.markUnit * this.sc(),
            );
        }
    }
    launchShellVisualPose(projectile, angle) {
        const { lifeMs, tilt, squash } = EffectObjectFactory.shellFlinch;
        const hit = this.combatFx.findLast(
            (fx) =>
                fx.kind === 'antiAirHit' &&
                fx.projectileId === projectile.id &&
                fx.amount > 0 &&
                !fx.clock.expired &&
                fx.clock.ageMs >= 0 &&
                fx.clock.ageMs < lifeMs,
        );
        // In flight a shell stretches along its path; one just hit by anti-air flinches instead.
        if (!hit) return { angle, scaleX: 1.24, scaleY: 0.86 };
        const t = hit.clock.ageMs / lifeMs,
            pulse = Math.sin(t * Math.PI * 2) * (1 - t),
            cross =
                (projectile.lockedAimX - projectile.launchX) * hit.aim.dy -
                (projectile.lockedAimY - projectile.launchY) * hit.aim.dx,
            direction = cross < 0 ? -1 : 1;
        return {
            angle: angle + direction * tilt * pulse,
            scaleX: 1 - squash * pulse,
            scaleY: 1 + squash * pulse,
        };
    }
    // A fading smoke ribbon behind a launched pod, following its real arc (kept in world space so camera moves don't smear it).
    drawLaunchTrail(p, wp, sc) {
        const now = this.renderState.frame(this.presentationNow())?.timeMs;
        if (!Number.isFinite(now)) return;
        let trail = this.projectileTrails.get(p.id);
        if (!trail) this.projectileTrails.set(p.id, (trail = []));
        const last = trail[trail.length - 1];
        if (last && now < last.t) trail.length = 0;
        if (!trail.length || now - trail[trail.length - 1].t >= 24)
            trail.push({ x: wp.x, y: wp.y, z: wp.z, groundY: wp.groundY, t: now });
        while (trail.length && now - trail[0].t > 520) trail.shift();
        const friendly = this.factionRelation(p.side) === 'friendly';
        let prev = null;
        for (const point of trail) {
            const q = this.projectRenderWorldPosition(point),
                age = (now - point.t) / 520,
                fade = 1 - age;
            if (prev) {
                this.line(
                    prev.x,
                    prev.y,
                    q.x,
                    q.y,
                    Math.max(2, (13 - 9 * age) * sc),
                    friendly ? [0.86, 0.92, 1, 0.55 * fade] : [1, 0.88, 0.84, 0.55 * fade],
                );
                this.line(prev.x, prev.y, q.x, q.y, Math.max(1.5, (5 - 3 * age) * sc), [
                    1,
                    0.96,
                    0.78,
                    0.9 * fade,
                ]);
            }
            prev = q;
        }
    }
    projectileScreenMotion(p, screenX, screenY) {
        let st = this.projectileScreenMotionStates.get(p.id),
            dx = 0,
            dy = 0,
            valid = false;
        if (st) {
            dx = screenX - st.x;
            dy = screenY - st.y;
            const len = Math.hypot(dx, dy);
            if (len > 0.01) {
                dx /= len;
                dy /= len;
                valid = true;
            } else if (st.valid) {
                dx = st.dx;
                dy = st.dy;
                valid = true;
            }
            st.x = screenX;
            st.y = screenY;
            if (valid) {
                st.dx = dx;
                st.dy = dy;
                st.valid = true;
            }
        } else {
            st = { x: screenX, y: screenY, dx: 0, dy: 0, valid: false };
            this.projectileScreenMotionStates.set(p.id, st);
        }
        return { dx, dy, valid };
    }
    drawThorn(shot, world) {
        if (!this.effectArt.thorn) return;
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-thorn');
            this.flush(this.frame, true);
            this.begin();
        }
        const from = this.projectRenderWorldPosition({
                x: shot.fromFx / FP,
                y: shot.fromZFP / FP,
                z: shot.fromFy / FP,
                groundY: 0,
            }),
            to = this.projectRenderWorldPosition({
                x: shot.toFx / FP,
                y: shot.toZFP / FP,
                z: shot.toFy / FP,
                groundY: 0,
            }),
            point = this.projectRenderWorldPosition(world),
            angle = Math.atan2(to.y - from.y, to.x - from.x),
            // A heavy thorn (campaign upgrade heavyThorn) is drawn as much larger as it is thicker.
            length = 32 * this.sc() * (shot.heavy ?? 1),
            directionX = Math.cos(angle),
            directionY = Math.sin(angle),
            cosine = directionX * length,
            sine = directionY * length,
            context = this.vectorContext;
        context.depthTest = !!this.passState.depthEnabled;
        context.depthWrite = false;
        context.depthFunc = this.passState.depthFunc || 'lequal';
        // The tail is a separate set of atlas particles, never part of the thorn image.
        const traveled = Math.hypot(point.x - from.x, point.y - from.y),
            count = Math.max(
                0,
                Math.min(4, Math.floor((traveled - length * 0.5) / (4 * this.sc()))),
            ),
            matrix = this._vectorUnitMatrix;
        matrix[0] = cosine;
        matrix[1] = sine;
        matrix[2] = -sine;
        matrix[3] = cosine;
        matrix[4] = point.x;
        matrix[5] = point.y;
        this.effectArt.thorn.drawTrail(
            matrix,
            this._renderDepth ?? 0,
            count,
            THORN_TRAIL_COLOR,
            0.25,
        );
        // A thrower whose renderer draws its own shot (drawThorn) shows it; the tail stays the shared thorn art's.
        const own = this.spriteRenderers[shot.sourceType];
        (own?.drawThorn ? own : this.effectArt.thorn).drawThorn(matrix, this._renderDepth ?? 0);
    }
    drawThornImpact(fx, world) {
        if (!this.effectArt.thorn) return;
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-thorn-impact');
            this.flush(this.frame, true);
            this.begin();
        }
        const age = fx.clock.ageMs,
            t = RangeUtil.clamp(age / 250, 0, 1),
            p = this.projectRenderWorldPosition(world),
            m = this._vectorUnitMatrix,
            context = this.vectorContext,
            scale = fx.impactScale ?? 1,
            distance = (5 + 20 * t) * this.sc() * scale,
            width = 10 * this.sc() * scale,
            height = Math.max(1, 2.5 * this.sc() * scale);
        context.depthTest = !!this.passState.depthEnabled;
        context.depthWrite = false;
        context.depthFunc = this.passState.depthFunc || 'lequal';
        for (let i = 0; i < 6; i++) {
            const angle = (i * Math.PI) / 3,
                cosine = Math.cos(angle),
                sine = Math.sin(angle);
            m[0] = cosine * width;
            m[1] = sine * width;
            m[2] = -sine * height;
            m[3] = cosine * height;
            m[4] = p.x + cosine * distance;
            m[5] = p.y + sine * distance;
            this.effectArt.thorn.drawParticle(m, this._renderDepth ?? 0, THORN_IMPACT_COLOR, 1 - t);
        }
    }
    drawProjectileGroundEffects(p, world) {
        const sc = this.sc();
        const type = p.payload?.type,
            shell = GRAIN_SPRITES[type]?.shell,
            particleTrail = !!shell?.particleTrail;
        if (p.payload && !particleTrail) this.drawLaunchTrail(p, world, sc);
        if (world.y <= world.groundY + 0.01) return;
        const ground = this.resolveGroundShadowPosition(p, 'projectile'),
            { x, y } = this.projectRenderWorldPosition(ground),
            radius = Math.max(2, ((p.drawRadius || 5) - 1) * sc);
        this.withWorldSpriteDepth(ground, () => {
            this.circle(x, y, radius, [0.06, 0.08, 0.1, 0.22], 8);
            this.circle(x, y, radius * 1.55, [0.06, 0.08, 0.1, 0.08], 10);
        });
        const airY = this.projectRenderWorldPosition(world).y;
        if (!particleTrail && y - airY > 2.5)
            this.line(
                x,
                y - radius * 0.25,
                x,
                airY + radius * 0.3,
                Math.max(1, 1.25 * sc),
                [0.95, 0.92, 0.8, 0.16],
            );
    }
    drawProjectile(p, world) {
        const type = p.payload?.type;
        // sprite.shell.flight picks how a shell flies; the shell's own renderer draws it.
        const shell = GRAIN_SPRITES[type]?.shell,
            shellArt = shell && this.spriteRenderers[type];
        if (shell?.flight === 'ear') return this.drawEarShell(p, world, shellArt, shell);
        if (shell?.flight === 'cone') return this.drawConeShell(p, world, shellArt, shell);

        const { x, y } = this.projectRenderWorldPosition(world),
            sc = this.sc();
        if (p.mortar) {
            const radius = Math.max(3, 10 * sc);
            this.circle(x, y, radius, [0.19, 0.15, 0.13, 1], 12);
            this.circle(x, y, radius * 0.6, [0.98, 0.65, 0.26, 1], 12);
            return;
        }
        // Direction is sampled after interpolation/camera projection/z-height, but before
        // transient hit/camera shake.
        const screenMotion = this.projectileScreenMotion(p, x, y);
        PROJECTILE_VISUAL_RENDER_FNS.launchAmmo(this, { p, sc, x, y, screenMotion });
    }
    sampleCornTrail(id, side, world, tint = null, style = null) {
        const displayMs = this.cornPresentationTime();
        if (!Number.isFinite(displayMs)) return;
        const anchor = this.cornTrailAnchors.get(id);
        if (!anchor) {
            if (this.cornTrailAnchors.size >= 512)
                this.cornTrailAnchors.delete(this.cornTrailAnchors.keys().next().value);
            this.cornTrailAnchors.set(id, {
                x: world.x,
                y: world.y,
                z: world.z,
                groundY: world.groundY,
                at: displayMs,
            });
            return;
        }
        const elapsed = displayMs - anchor.at;
        if (elapsed < 0 || elapsed > 300) {
            anchor.x = world.x;
            anchor.y = world.y;
            anchor.z = world.z;
            anchor.groundY = world.groundY;
            anchor.at = displayMs;
            return;
        }
        if (elapsed < 50) return;
        if (Math.hypot(world.x - anchor.x, world.y - anchor.y, world.z - anchor.z) < 0.5) return;
        let trail = this.cornTrails.get(id);
        if (!trail) {
            if (this.cornTrails.size >= 512)
                this.cornTrails.delete(this.cornTrails.keys().next().value);
            this.cornTrails.set(id, (trail = []));
        }
        trail.push({ ...anchor, at: displayMs, side, tint, style });
        if (trail.length > 6) trail.shift();
        anchor.x = world.x;
        anchor.y = world.y;
        anchor.z = world.z;
        anchor.groundY = world.groundY;
        anchor.at = displayMs;
    }
    drawEarShell(projectile, world, renderer, shell) {
        const point = this.projectRenderWorldPosition(world),
            stable = this.projectRenderWorldPositionStable(world),
            motion = this.projectileScreenMotion(projectile, stable.x, stable.y);
        let dx = motion.valid ? motion.dx : 1,
            dy = motion.valid ? motion.dy : 0;
        if (
            !motion.valid &&
            Number.isFinite(projectile.lockedAimX) &&
            Number.isFinite(projectile.lockedAimY)
        ) {
            const target = this.worldToPx(
                this.viewX(projectile.lockedAimX),
                this.viewY(projectile.lockedAimY),
            );
            dx = target[0] - point.x;
            dy = target[1] - point.y;
        }
        // The approved ear asset points about -0.6 radians from its local x axis.
        const pose = this.launchShellVisualPose(projectile, Math.atan2(dy, dx)),
            angle = pose.angle + 0.6,
            size = Math.max(30, 58 * this.sc()),
            a = Math.cos(angle) * size,
            b = Math.sin(angle) * size,
            matrix = this.cornQuadMatrix,
            context = this.vectorContext;
        matrix[0] = a * pose.scaleX;
        matrix[1] = b * pose.scaleX;
        matrix[2] = -b * pose.scaleY;
        matrix[3] = a * pose.scaleY;
        matrix[4] = point.x;
        matrix[5] = point.y;
        context.depthTest = !!this.passState.depthEnabled;
        context.depthWrite = false;
        context.depthFunc = this.passState.depthFunc || 'lequal';
        renderer[shell.draw](matrix, this._renderDepth ?? 0);
        const markerSize = Math.max(4, 6 * this.sc());
        matrix[0] = markerSize;
        matrix[1] = 0;
        matrix[2] = 0;
        matrix[3] = markerSize;
        this.effectArt['grain-particles'].drawTeamMarker(
            matrix,
            this._renderDepth ?? 0,
            this.factionRelation(projectile.side) === 'friendly',
        );
        this.sampleCornTrail('millet-ear:' + projectile.id, projectile.side, world);
    }
    drawConeShell(projectile, world, renderer, shell) {
        const point = this.projectRenderWorldPosition(world),
            stable = this.projectRenderWorldPositionStable(world),
            motion = this.projectileScreenMotion(projectile, stable.x, stable.y);
        let dx = motion.valid ? motion.dx : 1,
            dy = motion.valid ? motion.dy : 0;
        if (
            !motion.valid &&
            Number.isFinite(projectile.lockedAimX) &&
            Number.isFinite(projectile.lockedAimY)
        ) {
            const target = this.worldToPx(
                this.viewX(projectile.lockedAimX),
                this.viewY(projectile.lockedAimY),
            );
            dx = target[0] - point.x;
            dy = target[1] - point.y;
        }
        this.sampleCornTrail('cone:' + projectile.id, projectile.side, world);
        const pose = this.launchShellVisualPose(projectile, Math.atan2(dy, dx)),
            angle = pose.angle + Math.PI / 4,
            size = Math.max(30, 58 * this.sc()),
            a = Math.cos(angle) * size,
            b = Math.sin(angle) * size,
            matrix = this.cornQuadMatrix,
            C = this.vectorContext;
        matrix[0] = a * pose.scaleX;
        matrix[1] = b * pose.scaleX;
        matrix[2] = -b * pose.scaleY;
        matrix[3] = a * pose.scaleY;
        matrix[4] = point.x;
        matrix[5] = point.y;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        renderer[shell.draw](matrix, this._renderDepth ?? 0);
        const markerSize = Math.max(4, 6 * this.sc());
        matrix[0] = markerSize;
        matrix[1] = 0;
        matrix[2] = 0;
        matrix[3] = markerSize;
        this.effectArt['grain-particles'].drawTeamMarker(
            matrix,
            this._renderDepth ?? 0,
            this.factionRelation(projectile.side) === 'friendly',
        );
    }
    drawLobKernel(projectile, world) {
        const renderer = this.spriteRenderers[projectile.sourceType];
        if (!renderer) throw new Error(translate('곡사 투사체 자원이 준비되지 않았습니다.'));
        const now = this.presentationNow(),
            model = this.renderState.model('unitLob', projectile.id, now),
            sampled = model?.entity || projectile,
            definition = UnitDefinition.get(projectile.sourceType),
            look = GRAIN_SPRITES[projectile.sourceType]?.lobShot,
            acidShot = !!definition?.plumAcid;
        // A body drawn smaller than the sim's launch height (sprite `lobShot.lower`) lets the shot leave that much
        // lower, easing back to its true path over the first stretch from the shooter.
        const shooter = look?.lower && this.grainActors.get(sampled.sourceId)?.lastUnit;
        if (shooter && !sampled.grounded) {
            const away =
                Math.hypot(sampled.x - shooter.x, sampled.y - shooter.y) -
                definition.lobAttack.launchOffsetX;
            const share = RangeUtil.clamp(1 - away / LOB_LOWER_BLEND, 0, 1);
            if (share)
                world = {
                    x: world.x,
                    y: Math.max(world.groundY, world.y - look.lower * share),
                    z: world.z,
                    groundY: world.groundY,
                };
        }
        if (!sampled.grounded && world.y > world.groundY + 1)
            this.sampleCornTrail(
                'lob:' + projectile.id,
                projectile.side,
                world,
                look?.trail?.color ?? (acidShot ? PlumLook.trail : null),
                look?.trail,
            );
        const point = this.projectRenderWorldPosition(world),
            radius = Number(definition?.lobAttack?.radius) || 5,
            size = Math.max(acidShot ? 5 : 3, radius * 2 * this.sc()) * (look?.scale ?? 1),
            matrix = this.cornQuadMatrix,
            angle = look?.spinMs
                ? ((this.cornPresentationTime() || 0) / look.spinMs) % (Math.PI * 2)
                : 0,
            C = this.vectorContext;
        matrix[0] = Math.cos(angle) * size;
        matrix[1] = Math.sin(angle) * size;
        matrix[2] = -matrix[1];
        matrix[3] = matrix[0];
        matrix[4] = point.x;
        matrix[5] = point.y;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        if (acidShot) renderer.drawJuiceDrop(matrix, this._renderDepth ?? 0);
        else renderer.drawKernel(matrix, this._renderDepth ?? 0);
    }
    renderMilletParticles() {
        if (!this.milletBursts.length) return;
        const life = EffectObjectFactory.milletBurstLifeMs,
            scale = this.sc();
        let write = 0;
        this.begin();
        this.passState.depthWrite = false;
        for (const burst of this.milletBursts) {
            const age = burst.clock.ageMs;
            if (burst.clock.expired || age >= life) continue;
            this.milletBursts[write++] = burst;
            if (age < 0 || (burst.side !== this.mySide() && !this.visibleRaw(burst.x, burst.y)))
                continue;
            const shove = burst.impactStyle?.shove ?? 1,
                t = age / life,
                distance = 10 + (25 + 50 * shove) * t,
                count = Math.round(4 + 8 * shove);
            for (let i = 0; i < count; i++) {
                const angle = (i * Math.PI * 2) / count,
                    world = {
                        x: burst.x + Math.cos(angle) * distance,
                        z: burst.y + Math.sin(angle) * distance * 0.4,
                        y: (Number(burst.zFP) || 0) / FP,
                        groundY: 0,
                    },
                    point = this.projectRenderWorldPosition(world);
                this.withWorldSpriteDepth(world, () =>
                    this.circle(
                        point.x,
                        point.y,
                        Math.max(2, (2 + shove + 3 * (1 - t)) * scale),
                        [220 / 255, 165 / 255, 68 / 255, 1 - t],
                        8,
                    ),
                );
            }
        }
        this.milletBursts.length = write;
        if (this.frame.length) this.flush(this.frame, true);
        this.begin();
    }
    // Popcorn kernels thrown from a self-destruct to the edge of its radius, hopping as they go (corn's popcorn
    // particle art). `t` runs 0..1 over the burst's life.
    drawSelfDestructKernels(burst, t, sc) {
        const spec = EffectObjectFactory.selfDestructBurst,
            world = this.selfDestructWorld,
            point = this.selfDestructPoint,
            matrix = this.cornQuadMatrix,
            art = this.effectArt['grain-particles'],
            reach = burst.radius * spec.radiusScale,
            travel = 1 - Math.pow(1 - Math.min(1, t * 1.6), 3),
            alpha = t < 0.6 ? 1 : (1 - t) / 0.4,
            baseY = (Number(burst.zFP) || 0) / FP;
        for (let i = 0; i < spec.kernels; i++) {
            const h = Math.imul(burst.seed ^ (i + 1), 0x9e3779b1) >>> 0,
                angle = ((i + (h % 1000) / 1000) / spec.kernels) * Math.PI * 2,
                distance = reach * (0.8 + ((h >>> 10) % 200) / 1000) * travel;
            world.x = burst.x + Math.cos(angle) * distance;
            world.z = burst.y + Math.sin(angle) * distance;
            world.y = baseY + 6 + Math.sin(Math.PI * travel) * (18 + ((h >>> 20) % 14));
            this.projectRenderWorldPosition(world, point);
            const size = Math.max(3, 13 * sc * (1.1 - 0.3 * t)),
                rotation = angle + t * (i % 2 ? -6 : 6),
                a = Math.cos(rotation) * size,
                b = Math.sin(rotation) * size;
            matrix[0] = a;
            matrix[1] = b;
            matrix[2] = -b;
            matrix[3] = a;
            matrix[4] = point.x;
            matrix[5] = point.y;
            art.drawPopcorn(i % 3, matrix, this.spriteDepthForWorld(world), alpha);
        }
    }
    renderBowlingEffects() {
        const time = this.cornPresentationTime(),
            step = this.presentationTargetIntervalMs();
        if (!this.bowlingLook?.hasEffects(time, step)) return;
        this.begin();
        this.passState.depthWrite = false;
        this.bowlingLook.drawEffects(this, time, step);
        this.flush();
        this.passState.depthWrite = true;
    }

    renderCombatFxLook() {
        const air = [
            'spark',
            'spray',
            'slash',
            'thud',
            'shards',
            'burst',
            'boom',
            'chips',
            'puffs',
            'shock',
            'pellet',
        ];
        if (!this.combatFxLook.active(...air)) return;
        this.begin();
        this.combatFxLook.drawAir(this);
        this.vectorContext.flush('combat-fx');
    }
    renderCornParticles() {
        if (
            (!this.cornTrails.size && !this.cornBursts.length) ||
            !this.effectArt['grain-particles']
        )
            return;
        const time = this.cornPresentationTime();
        if (!Number.isFinite(time)) return;
        const sc = this.sc(),
            trailLife = 300;
        this.begin();
        this.passState.depthWrite = false;
        for (const [id, trail] of this.cornTrails) {
            let write = 0;
            for (const p of trail) {
                const age = time - p.at;
                if (age >= trailLife) continue;
                trail[write++] = p;
                if (age < 0 || (p.side !== this.mySide() && !this.visibleRaw(p.x, p.z))) continue;
                const point = this.projectRenderWorldPosition(p),
                    fade = 1 - age / trailLife,
                    // A declared trail (sprite `lobShot.trail`) spreads and wavers; the plain one thins out.
                    style = p.style,
                    radius = style
                        ? style.from + (style.to - style.from) * (1 - fade)
                        : 2 + 2 * fade,
                    sway = style ? Math.sin(p.at / 47) * style.sway * (1 - fade) * sc : 0;
                this.withWorldSpriteDepth(p, () =>
                    this.circle(
                        point.x + sway,
                        point.y,
                        Math.max(1, radius * sc),
                        [...(p.tint || [1, 0.73, 0.16]), (style?.alpha ?? 0.55) * fade],
                        8,
                    ),
                );
            }
            trail.length = write;
            if (!write) this.cornTrails.delete(id);
        }
        let write = 0;
        for (const burst of this.cornBursts) {
            const age = burst.clock.ageMs;
            if (burst.clock.expired || age >= burst.lifeMs) continue;
            this.cornBursts[write++] = burst;
            if (age < 0 || (burst.side !== this.mySide() && !this.visibleRaw(burst.x, burst.y)))
                continue;
            const t = Math.min(1, age / EffectObjectFactory.cornBurstLifeMs);
            if (t >= 1) continue;
            for (let i = 0; i < 3; i++) {
                const angle = (i * Math.PI * 2) / 3 + ((burst.seed % 360) * Math.PI) / 180;
                const world = {
                    x: burst.x + Math.cos(angle) * 15 * t,
                    z: burst.y + Math.sin(angle) * 10 * t,
                    y: (Number(burst.zFP) || 0) / FP + 5 + 15 * t,
                    groundY: 0,
                };
                const point = this.projectRenderWorldPosition(world);
                this.withWorldSpriteDepth(world, () =>
                    this.circle(
                        point.x,
                        point.y,
                        Math.max(2, (5 + 8 * t) * sc),
                        [1, 0.92, 0.72, 0.28 * (1 - t)],
                        8,
                    ),
                );
            }
        }
        this.cornBursts.length = write;
        if (this.frame.length) this.flush(this.frame, true);
        this.begin();
        if (!this.cornBursts.length) return;
        const C = this.vectorContext,
            matrix = this.cornQuadMatrix;
        C.depthTest = !!this.passState.depthEnabled;
        C.depthWrite = false;
        C.depthFunc = this.passState.depthFunc || 'lequal';
        for (const burst of this.cornBursts) {
            const age = burst.clock.ageMs;
            if (age < 0 || (burst.side !== this.mySide() && !this.visibleRaw(burst.x, burst.y)))
                continue;
            const t = Math.min(1, age / EffectObjectFactory.cornBurstLifeMs);
            if (burst.selfDestruct) {
                const spec = EffectObjectFactory.selfDestructBurst,
                    world = this.selfDestructWorld,
                    point = this.selfDestructPoint;
                world.x = burst.x;
                world.z = burst.y;
                world.y = (Number(burst.zFP) || 0) / FP + 10;
                this.projectRenderWorldPosition(world, point);
                // The puff keeps its original timing; the kernels and the ground ring last the burst's whole life.
                const puff =
                        burst.radius *
                        spec.radiusScale *
                        spec.puffScale *
                        (burst.big ? spec.big.puffScale : 1),
                    size = Math.max(4, (30 + (puff - 30) * Math.min(1, t * 3)) * sc);
                matrix[0] = size;
                matrix[1] = 0;
                matrix[2] = 0;
                matrix[3] = size;
                matrix[4] = point.x;
                matrix[5] = point.y;
                this.effectArt['self-destruct-burst'].drawBurst(
                    matrix,
                    this.spriteDepthForWorld(world),
                    1 - t,
                );
                this.drawSelfDestructKernels(burst, age / burst.lifeMs, sc);
                continue;
            }
            const distance = Math.min(45, Number(burst.radius) || 45) * t;
            for (let i = 0; i < 6; i++) {
                const angle = (i * Math.PI * 2) / 6 + ((burst.seed % 360) * Math.PI) / 180;
                const world = {
                    x: burst.x + Math.cos(angle) * distance,
                    z: burst.y + Math.sin(angle) * distance * 0.6,
                    y: (Number(burst.zFP) || 0) / FP + Math.sin(Math.PI * t) * (10 + 4 * (i % 3)),
                    groundY: 0,
                };
                const point = this.projectRenderWorldPosition(world),
                    size = Math.max(3, 13 * sc * (1 - t * 0.35)),
                    rotation = angle * 0.35 + t * (i % 2 ? -1 : 1);
                const a = Math.cos(rotation) * size,
                    b = Math.sin(rotation) * size;
                matrix[0] = a;
                matrix[1] = b;
                matrix[2] = -b;
                matrix[3] = a;
                matrix[4] = point.x;
                matrix[5] = point.y;
                this.effectArt['grain-particles'].drawPopcorn(
                    i % 3,
                    matrix,
                    this.spriteDepthForWorld(world),
                    1 - t,
                );
            }
        }
        C.flush('corn-particles');
        C.depthTest = false;
        C.depthWrite = false;
        C.depthFunc = 'lequal';
    }
    prepareFogSurfaces(atlas) {
        if (this._fogSurfaceAtlas === atlas) return;
        const surfaces = new Map([[0, []]]),
            add = (level, patch) => {
                if (!surfaces.has(level)) surfaces.set(level, []);
                surfaces.get(level).push(patch);
            };
        for (const patch of atlas.presentationSurfaceMesh()) add(patch.fogLevel, patch);
        for (const [id, texture] of this.fogTextures)
            if (!surfaces.has(Number(id.slice(6)))) {
                this.device.deleteTexture(texture);
                this.fogTextures.delete(id);
            }
        for (const [id, texture] of this.fogPreviousTextures)
            if (!surfaces.has(Number(id.slice(6)))) {
                this.device.deleteTexture(texture);
                this.fogPreviousTextures.delete(id);
            }
        this.resetFogTransition();
        this.fogSurfaces = surfaces;
        this._fogSurfaceAtlas = atlas;
        this._fogTextureKey = null;
    }
    resetFogTransition() {
        this._fogTransitionStartedAt = null;
        this._fogMaskContext = null;
        this._fogTextureKey = null;
        this.fogMaskRecords.clear();
    }
    fogTransitionAmount(now = performance.now()) {
        return this._fogTransitionStartedAt == null
            ? 1
            : RangeUtil.clamp(
                  (now - this._fogTransitionStartedAt) / this.fogTransitionDurationMs,
                  0,
                  1,
              );
    }
    // The minimap reads the map alone (pad 0); the battlefield's fog also covers `fogPad()` beyond the map.
    fogVisibilityGrid(step = this.fogMaskStep || 64, pad = 0) {
        const activeStep = this.fogMaskStep || 64;
        for (const [key, grid] of this.fogVisibilityGrids)
            if (grid.step !== 64 && grid.step !== activeStep) this.fogVisibilityGrids.delete(key);
        // Steps and pads are whole numbers far below 2^20.
        const key = step * 1048576 + pad;
        let field = this.fogVisibilityGrids.get(key);
        if (!field || !field.sameGeometry(this, step, pad)) {
            field = new FogVisibilityGrid(this, step, pad);
            this.fogVisibilityGrids.set(key, field);
        }
        return field.update(this);
    }
    fogVisionRevision() {
        return this.fogFields(this.fogPad())
            .map((field) => field?.revision ?? -1)
            .join(',');
    }
    ensureFogTextures() {
        if (!this.snapshot) return null;
        const gl = this.gl,
            atlas = this.world.terrain.surfaces,
            step = this.fogMaskStep || 64,
            pad = this.fogPad(),
            w = Math.max(2, Math.ceil((this.world.width + pad * 2) / step) + 1),
            h = Math.max(2, Math.ceil((this.world.height + pad * 2) / step) + 1),
            key = `${this.snapshot.tick}|${this.replayVisionMode || this.mySide()}|${this.replayObserverAll ? 1 : 0}|${this.world.width}x${this.world.height}|${atlas.maxLevel}|${w}x${h}`;
        this.prepareFogSurfaces(atlas);
        if (this._fogTextureKey === key && this._fogVisionRevision === this.fogVisionRevision())
            return this.fogMaskSize;
        const now = performance.now(),
            perspective = `${this.orientationRole()}|${this.replayVisionMode || this.mySide()}|${this.replayObserverAll ? 1 : 0}`,
            previous = this._fogMaskContext,
            delta = Number(this.snapshot.tick) - Number(previous?.tick),
            continuous =
                previous?.atlas === atlas &&
                previous.perspective === perspective &&
                previous.w === w &&
                previous.h === h &&
                delta > 0 &&
                delta <=
                    Math.ceil((Number(this.snapshot.rules?.simulation?.tps) || SIM_TPS) * 0.25),
            amount = this.fogTransitionAmount(now);
        const upload = (textures, id, data) => {
            let tex = textures.get(id);
            // A texture left from another map (the renderer outlives a match) has its own size: compare that, not the
            // last mask size, which the other texture map may already have moved to this map's.
            if (tex && (tex.width !== w || tex.height !== h)) {
                this.device.deleteTexture(tex);
                textures.delete(id);
                tex = null;
            }
            if (!tex) {
                tex = this.device.createTexture(
                    { width: w, height: h, data },
                    { format: 'luminance', filter: 'linear' },
                );
                textures.set(id, tex);
            } else this.device.updateTexture(tex, { width: w, height: h, data });
            return tex;
        };
        const visibility = this.fogVisibilityGrid(step, pad);
        // Levels need not be contiguous: only surfaces that exist need a texture.
        for (const level of this.fogSurfaces.keys()) {
            const id = `level:${level}`,
                target = visibility.atLevel(level),
                record = this.fogMaskRecords.get(id);
            // Blend only the presentation mask. Exact entity visibility continues to use
            // VisibilityPolicy against the current snapshot, never these texture values.
            let from = target;
            if (continuous && record) {
                from = new Uint8Array(target.length);
                for (let i = 0; i < from.length; i++)
                    from[i] = Math.round(
                        record.from[i] + (record.target[i] - record.from[i]) * amount,
                    );
            }
            // Both masks of a level are made together: a first transition must not create a texture in play.
            upload(this.fogPreviousTextures, id, from);
            upload(this.fogTextures, id, target);
            this.fogMaskRecords.set(id, { from, target });
        }
        this._fogTransitionStartedAt = continuous ? now : null;
        this._fogMaskContext = { atlas, perspective, tick: this.snapshot.tick, w, h };
        this.fogMaskSize = { w, h };
        this._fogTextureKey = key;
        this._fogVisionRevision = this.fogVisionRevision();
        return this.fogMaskSize;
    }
    // Only the last viewport is retained. Terrain and orientation select the mesh.
    // The masks, texture transition and fog colour still change independently every frame.
    visibleTerrain() {
        const mesh = TerrainSurfaceProjection.forAtlas(
            this.world.terrain.surfaces,
        ).renderProjectedSurfaceMesh(this.orientationRole() === 'guest');
        const camera = this.stableCamera().camera,
            { x, y, zoom } = camera,
            { width, height } = this.canvas,
            pad = this.fogPad();
        let view = this.terrainView;
        if (view?.mesh !== mesh) {
            view = this.terrainView = {
                mesh,
                point: {},
                depth: new ReusableFloat32Buffer(1024),
                fog: new Map(),
            };
        }
        if (
            view.x !== x ||
            view.y !== y ||
            view.zoom !== zoom ||
            view.width !== width ||
            view.height !== height ||
            view.pad !== pad
        ) {
            const a = this.projectedCoordinatesAtScreen(0, 0),
                b = this.projectedCoordinatesAtScreen(width, height);
            // BoundsIndex reuses its result array on the next query.
            view.visible = mesh.index.query(a.x, a.y, b.x, b.y, 1 / zoom).slice();
            view.depth.reset();
            for (const frame of view.fog.values()) frame.reset();
            view.fogReady = false;
            Object.assign(view, { x, y, zoom, width, height, pad });
        }
        return view;
    }
    fogVertex(frame, world, bridgeId = null) {
        const q = this.projectRenderWorldPosition(world, this.terrainView.point),
            pad = this.fogPad(),
            u = RangeUtil.clamp((world.x + pad) / (this.world.width + pad * 2), 0, 1),
            v = RangeUtil.clamp((world.z + pad) / (this.world.height + pad * 2), 0, 1);
        // Slight camera-facing bias keeps the transparent fog coplanar with terrain without z-fighting.
        frame.push5(
            q.x,
            q.y,
            (bridgeId ? this.renderDepthForWorld({ ...world, bridgeId }) : q.depth) - 0.00035,
            u,
            v,
        );
    }
    flushFog(texture, color, previousTexture = texture, frame = this.fogFrame) {
        if (!frame.length || !texture) return;
        const d = frame.view();
        this.device.uploadVertices(this.fogBuf, d);
        this.drawBatch(
            this.fogProgram,
            this.fogBuf,
            0,
            frame.length / 5,
            {
                r: [this.canvas.width, this.canvas.height],
                fog: color,
                tex: 0,
                previousTex: 1,
                transition: this.fogTransitionAmount(),
                maskSize: [this.fogMaskSize.w, this.fogMaskSize.h],
            },
            [texture, this._fogTransitionStartedAt == null ? texture : previousTexture],
        );
        this.perfStats.drawCalls = (this.perfStats.drawCalls || 0) + 1;
        this.perfStats.bufferUploadBytes = (this.perfStats.bufferUploadBytes || 0) + d.byteLength;
    }
    fogColor() {
        return this.replayVisionMode ? FOG_COLOR.replay : FOG_COLOR.live;
    }
    // Brings the fog masks up to this frame's snapshot before the fog pass, for readers of fogAmountAt.
    prepareFogAmount() {
        if (!this.replayObserverAll && this.snapshot) this.ensureFogTextures();
    }
    // How much fog lies on the ground at a world point (0 = clear), from the very masks and transition the fog
    // is drawn with (the mask it is leaving, the mask it is reaching, and how far between): a thing standing in
    // front of the fog darkens and clears together with the ground under it.
    fogAmountAt(x, y) {
        if (this.replayObserverAll || !this.snapshot) return 0;
        // A point beyond the map stands on ground level; past the mask's reach it takes the mask's edge.
        const inside = x >= 0 && y >= 0 && x <= this.world.width && y <= this.world.height,
            record = this.fogMaskRecords.get(
                `level:${inside ? this.world.terrain.surfaces.levelAt(x, y) : 0}`,
            );
        if (!record) return 0;
        const { w, h } = this.fogMaskSize,
            pad = this.fogPad(),
            fx = RangeUtil.clamp((x + pad) / (this.world.width + pad * 2), 0, 1) * (w - 1),
            fy = RangeUtil.clamp((y + pad) / (this.world.height + pad * 2), 0, 1) * (h - 1),
            i = Math.min(w - 2, Math.floor(fx)),
            j = Math.min(h - 2, Math.floor(fy)),
            tx = fx - i,
            ty = fy - j,
            k = j * w + i,
            sample = (mask) =>
                (mask[k] * (1 - tx) + mask[k + 1] * tx) * (1 - ty) +
                (mask[k + w] * (1 - tx) + mask[k + w + 1] * tx) * ty,
            reached = sample(record.target),
            // Without a running transition the fog draws its target mask alone.
            amount = this._fogTransitionStartedAt == null ? 1 : this.fogTransitionAmount(),
            visible =
                (amount < 1 ? sample(record.from) * (1 - amount) + reached * amount : reached) /
                255,
            // The fog shader's edge: smoothstep(0.12, 0.88, visible).
            t = RangeUtil.clamp((visible - 0.12) / 0.76, 0, 1);
        return this.fogColor()[3] * (1 - t * t * (3 - 2 * t));
    }
    drawFog() {
        if (this.replayObserverAll || !this.snapshot) {
            this.resetFogTransition();
            return;
        }
        this.ensureFogTextures();
        const color = this.fogColor(),
            view = this.visibleTerrain();
        if (!view.fogReady) {
            for (const tri of view.visible) {
                const level = tri.patch.fogLevel;
                let frame = view.fog.get(level);
                if (!frame) view.fog.set(level, (frame = new ReusableFloat32Buffer(1024)));
                for (const v of tri.vertices)
                    this.fogVertex(frame, v, tri.patch.bridge ? tri.patch.id : null);
            }
            view.fogReady = true;
        }
        this.passState.depthEnabled = true;
        this.passState.depthFunc = 'lequal';
        this.passState.depthWrite = false;
        // The atlas clips the base floor around authored surfaces, including depressions.
        // Fog uses those same patches so an implicit level-0 plane cannot cover a lower floor.
        for (const level of this.fogSurfaces.keys()) {
            const frame = view.fog.get(level);
            if (frame?.length)
                this.flushFog(
                    this.fogTextures.get(`level:${level}`),
                    color,
                    this.fogPreviousTextures.get(`level:${level}`),
                    frame,
                );
        }
        this.fogFrame.reset();
        this.mapLook.drawOutsideFog(this, color);
        this.passState.depthEnabled = false;
        this.passState.depthWrite = false;
    }
    drawFogLandmarks() {
        if (this.replayObserverAll) return;
        if (!this.snapshot) return;
        const side = this.mySide(),
            sc = this.sc();

        // A building with a `beacon` (the black cannon) is drawn above the fog where the viewer does not see it.
        for (const b of this.snapshot.buildings) {
            if (b.alive === false || this.isFriendlySide(b.side)) continue;
            if (!BuildingDefinition.get(b.type)?.beacon || this.visibleRaw(b.x, b.y)) continue;
            if (this.onScreenAuth(b.x, b.y, 150))
                this.buildingArt.draw(b, this.cannonArtOptions(b));
        }

        // 상대 메인 베이스: 위치/존재는 항상 알지만, 시야 밖에서는
        //    HP, 건설 상태, 주변 상황 등의 실시간 정보는 보여주지 않는다.
        const enemyBase = this.snapshot.buildings.find(
            (b) =>
                b.alive !== false && b.side !== side && BuildingDefinition.get(b.type)?.isMainBase,
        );
        if (enemyBase && !this.visibleRaw(enemyBase.x, enemyBase.y)) {
            const [x, y] = this.worldToPx(this.viewX(enemyBase.x), this.viewY(enemyBase.y));
            const d = BuildingDefinition.get(enemyBase.type),
                r = d.size * sc;
            this.rect(x - r, y - r, r * 2, r * 2, [0.28, 0.08, 0.1, 0.72]);
            this.rect(x - r * 0.55, y - r * 0.55, r * 1.1, r * 1.1, [0.42, 0.15, 0.17, 0.76]);
            // 실루엣 외곽선
            const edge = [0.62, 0.24, 0.26, 0.72],
                w = Math.max(1.5, 2.5 * sc);
            this.line(x - r, y - r, x + r, y - r, w, edge);
            this.line(x + r, y - r, x + r, y + r, w, edge);
            this.line(x + r, y + r, x - r, y + r, w, edge);
            this.line(x - r, y + r, x - r, y - r, w, edge);
            // 위치만 알려주는 중앙 표식. HP bar는 의도적으로 없음.
            this.circle(x, y, r * 0.2, [0.78, 0.32, 0.34, 0.78], 8);
        }
    }
    fieldLightSource(fx, muzzle) {
        const terrain = this.world.terrain.surfaces.heightAt(fx.x, fx.y);
        const impact = Number.isFinite(fx.impactHeightFP) ? fx.impactHeightFP / FP : terrain;
        if (muzzle) {
            const cannon = this.snapshot.buildings?.find((b) => b.id === fx.cannonId) ?? {
                id: fx.cannonId,
                type: fx.cannonType,
                x: fx.x,
                y: fx.y,
                side: fx.side,
            };
            if (BuildingDefinition.get(cannon.type)) {
                const pose = BuildingArt.pose(
                    this.cannonArtOptions(cannon, {
                        aim: { dx: fx.aimDx, dy: fx.aimDy },
                        fireAgeMs: fx.clock.ageMs,
                        power: fx.power,
                    }),
                );
                return { ...pose.muzzle, height: terrain + 46 };
            }
        }
        const [x, y] = this.worldToPx(this.viewX(fx.x), this.viewY(fx.y), impact);
        return { x, y, height: impact + (muzzle ? 46 : 2) };
    }
    renderGroundPass() {
        this.renderStage = 'ground';
        this.renderEntity = null;
        const gl = this.gl;
        this.passState.depthWrite = true;
        this.setRenderDepth(0.97);
        this.begin();
        this.mapLook.drawGround(this);
        this.flush();
        this.passState.depthWrite = false;
        this.begin();
        this.setRenderDepth(0.969);
        this.mapLook.drawGroundMarks(this);
        for (const b of this.snapshot?.buildings ?? []) {
            if (b.alive === false || !BuildingDefinition.get(b.type)?.launch) continue;
            if (
                (!this.isFriendlySide(b.side) && !this.visibleRaw(b.x, b.y)) ||
                !this.onScreenAuth(b.x, b.y, 150)
            )
                continue;
            BuildingArt.drawGroundContact(this, b);
        }
        this.fieldLighting.paintGround(this);
        // The blight fields go into this same triangle stream: no draw of their own.
        this.drawBlightField();
        this.drawFogArrivalGround();
        // Bowling balls' curved marks, shadows and spin arcs: the same triangle stream.
        this.bowlingLook?.drawGround(
            this,
            this.cornPresentationTime(),
            this.presentationTargetIntervalMs(),
        );
        this.ginkgoLook.drawGround(
            this,
            this.cornPresentationTime(),
            this.presentationTargetIntervalMs(),
        );
        this.flush();
        this.passState.depthWrite = true;
    }
    // A stage's blight fields (sim/blight-field.js, the snapshot's `blightField`): the stained ground, a placeholder
    // (BlightFieldLook), flat on the ground under every unit.
    drawBlightField() {
        if (!this.snapshot?.blightField) return;
        // The display's place in tick time, so the same tick draws the same stain.
        const now = this.renderState.frame(this.presentationNow()).timeMs;
        this.blightFieldArt.size(this.world.width, this.world.height);
        this.blightFieldArt.draw(now, this.blightFieldDisc, this.blightFieldVisible);
    }
    // How far a gathering fog's warning has run on the display clock, 0..1 (FogArrival, the snapshot's
    // `fogArrival.coming`): 0 as the warning begins, 1 as the fog appears.
    fogArrivalProgress(arrival, displayMs) {
        const tickMs = this.presentationTargetIntervalMs();
        return RangeUtil.clamp(
            (displayMs - arrival.warnTick * tickMs) /
                Math.max(1, (arrival.arriveTick - arrival.warnTick) * tickMs),
            0,
            1,
        );
    }
    // The ground a black fog is about to stand on, a placeholder (BLIGHT_LOOK.cloud): a darkening stain and a
    // ring closing on it, in the ground pass's own triangle stream. Hidden where the viewer cannot see, as an
    // enemy soldier there is.
    drawFogArrivalGround() {
        const coming = this.snapshot?.fogArrival?.coming;
        if (!coming?.length) return;
        const look = BLIGHT_LOOK.cloud,
            now = this.renderState.frame(this.presentationNow()).timeMs,
            width = Math.max(1, look.ringWidth * this.sc()),
            color = this.fogArrivalColor,
            previous = this._renderDepth,
            surfaces = this.world.terrain.surfaces;
        for (const cloud of coming) {
            const { x, y, radius } = cloud;
            if (!this.onScreenAuth(x, y, radius * look.ringFrom) || !this.visibleRaw(x, y))
                continue;
            const near = this.fogArrivalProgress(cloud, now);
            color[0] = look.stain[0];
            color[1] = look.stain[1];
            color[2] = look.stain[2];
            color[3] = look.stainAlpha[0] + (look.stainAlpha[1] - look.stainAlpha[0]) * near;
            this.groundDisc(x, y, radius, color, 20);
            color[0] = look.ring[0];
            color[1] = look.ring[1];
            color[2] = look.ring[2];
            color[3] = look.ringAlpha[0] + (look.ringAlpha[1] - look.ringAlpha[0]) * near;
            // The ring, piece by piece at each piece's own height and depth.
            const reach = radius * (look.ringFrom - (look.ringFrom - 1) * near);
            let fromX = 0,
                fromY = 0,
                fromDepth = 0;
            for (let i = 0; i <= look.ringSegments; i++) {
                const angle = (i / look.ringSegments) * Math.PI * 2,
                    wx = x + Math.cos(angle) * reach,
                    wz = y + Math.sin(angle) * reach,
                    [toX, toY] = this.worldToPx(
                        this.viewX(wx),
                        this.viewY(wz),
                        surfaces.heightAt(wx, wz),
                    ),
                    depth = this.renderDepthForWorld({ z: wz });
                if (i) {
                    this.setRenderDepth(Math.min(depth, fromDepth) - 0.0004);
                    this.line(fromX, fromY, toX, toY, width, color);
                }
                fromX = toX;
                fromY = toY;
                fromDepth = depth;
            }
        }
        this._renderDepth = previous;
    }
    renderShadowPass(visibleUnits) {
        if (!this.snapshot) return;
        this.passState.depthWrite = false;
        this.begin();
        this.renderStage = 'unit-shadow';
        // Death stains lie on the ground under every ring and body.
        this.combatFxLook.drawGround(this);
        this.vectorContext.flush('combat-stains');
        this.drawHarvestPickups();
        this.drawCreepGlows(visibleUnits);
        // Team rings (one mesh batch) first, plain triangle-stream shadows after: interleaving them would close the
        // ring batch and the shadow stream at every switch (DEV-034: draws follow corpses between living grains).
        for (const ringPhase of [true, false]) {
            for (const u of visibleUnits) {
                if (this.usesTeamRing(u) !== ringPhase) continue;
                // A greying corpse is see-through and writes no depth: its shadow disc would paint over its belly.
                if (
                    !ringPhase &&
                    this.corpseTracks.get(u.id)?.stoppedAt >= 0 &&
                    this.corpseIds.has(u.id)
                )
                    continue;
                this.renderEntity = u;
                try {
                    this.drawUnitShadow(u, true);
                } catch (err) {
                    this.reportEntityRenderError('unit-shadow', u, err);
                }
            }
            if (ringPhase) {
                this.drawBlightRings();
                this.flushVectorMesh('grain-ring-end');
                this.drawWhisperGround(visibleUnits);
            }
        }
        for (const { kind, entity, world } of this.worldSpriteFrame) {
            if (kind !== 'projectile') continue;
            if (!this.isFriendlySide(entity.side) && !this.visibleRaw(entity.x, entity.y)) continue;
            this.withWorldSpriteDepth(world, () => this.drawProjectileGroundEffects(entity, world));
        }
        for (const projectile of this.renderState.displayed('unitLob', this.presentationNow())) {
            if (
                projectile.retiredAtTick != null &&
                this.renderState.frame(this.presentationNow()).timeMs >=
                    projectile.retiredAtTick * this.presentationTargetIntervalMs()
            )
                continue;
            if (projectile.side !== this.mySide() && !this.visibleRaw(projectile.x, projectile.y))
                continue;
            const world = this.resolveRenderWorldPosition(projectile, 'unitLob');
            if (world.y <= world.groundY + 0.01) continue;
            const ground = this.resolveGroundShadowPosition(projectile, 'unitLob');
            const point = this.projectRenderWorldPosition(ground);
            this.withWorldSpriteDepth(ground, () =>
                this.circle(
                    point.x,
                    point.y,
                    Math.max(2, 5 * this.sc()),
                    [0.05, 0.06, 0.03, 0.24],
                    8,
                ),
            );
        }
        this.flush();
        this.passState.depthWrite = true;
    }
    prepareWorldSpriteFrame(visibleUnits) {
        const out = this.worldSpriteFrame;
        out.length = 0;
        let used = 0;
        const add = (kind, entity, world) => {
            const entry = this.worldSpritePool[used] || (this.worldSpritePool[used] = {});
            used++;
            entry.kind = kind;
            entry.entity = entity;
            entry.world = world;
            entry.depth = this.spriteDepthForWorld(world);
            entry.key = kind + ':' + entity.id;
            out.push(entry);
        };
        for (const b of this.snapshot.buildings || [])
            if (
                b.alive !== false &&
                b.hp > 0 &&
                this.onScreenAuth(b.x, b.y, (BuildingDefinition.get(b.type)?.size || 40) + 100)
            )
                add('building', b, { x: b.x, y: 0, z: b.y });
        for (const u of visibleUnits) add('unit', u, this.resolveRenderWorldPosition(u, 'unit'));
        for (const ball of this.bowlingLook?.sample(
            this.cornPresentationTime(),
            this.presentationTargetIntervalMs(),
        ) || []) {
            if (!this.onScreenAuth(ball.x, ball.y, ball.radius * 2)) continue;
            if (!this.visibleRaw(ball.x, ball.y)) continue;
            // Sorted by the row it stands on, as a soldier is: those in front of it cover it.
            add('bowlingBall', ball, { x: ball.x, y: 0, z: ball.y });
        }
        const fruitNow = this.presentationNow();
        for (const unit of this.renderState.displayed('unit', fruitNow)) {
            if (!GRAIN_SPRITES[unit.type]?.fruitAttack) continue;
            const model = this.renderState.model('unit', unit.id, fruitNow);
            const renderTick = model?.tick ?? this.snapshot.tick;
            for (const shot of fruitShotsAt(model?.entity.fruitAttack, renderTick)) {
                const { x, y, z } = fruitProjectilePosition(shot, renderTick);
                if (unit.side !== this.mySide() && !this.visibleRaw(x, y)) continue;
                const groundY = this.world.terrain.surfaces.heightAt(x, y);
                add(
                    'fruitProjectile',
                    {
                        ...shot,
                        sourceType: unit.type,
                        sourceId: unit.id,
                        side: unit.side,
                        renderTick,
                    },
                    {
                        x,
                        y: z,
                        z: y,
                        groundY,
                    },
                );
            }
        }
        for (const p of this.renderState.displayed('projectile', this.presentationNow())) {
            if (!this.presentationEntityActive('projectile', p.id)) continue;
            if (
                p.retiredTick != null &&
                this.renderState.frame(this.presentationNow()).timeMs >=
                    p.retiredTick * this.presentationTargetIntervalMs()
            )
                continue;
            const world = this.resolveRenderWorldPosition(p, 'projectile');
            const screen = this.projectRenderWorldPosition(world),
                pad = 90 * this.sc();
            if (
                screen.x >= -pad &&
                screen.y >= -pad &&
                screen.x <= this.canvas.width + pad &&
                screen.y <= this.canvas.height + pad
            )
                add('projectile', p, world);
        }
        for (const p of this.renderState.displayed('unitLob', this.presentationNow())) {
            if (
                p.retiredAtTick != null &&
                this.renderState.frame(this.presentationNow()).timeMs >=
                    p.retiredAtTick * this.presentationTargetIntervalMs()
            )
                continue;
            if (p.side !== this.mySide() && !this.visibleRaw(p.x, p.y)) continue;
            const world = this.resolveRenderWorldPosition(p, 'unitLob');
            const screen = this.projectRenderWorldPosition(world),
                pad = 90 * this.sc();
            if (
                screen.x >= -pad &&
                screen.y >= -pad &&
                screen.x <= this.canvas.width + pad &&
                screen.y <= this.canvas.height + pad
            )
                add('unitLob', p, world);
        }
        for (const thorn of this.renderState.displayed('thorn', this.presentationNow())) {
            if (
                thorn.retiredTick != null &&
                this.renderState.frame(this.presentationNow()).timeMs >=
                    (thorn.retiredTick * 1000) / (this.snapshot.tps || SIM_TPS)
            )
                continue;
            if (thorn.side !== this.mySide() && !this.visibleRaw(thorn.x, thorn.y)) continue;
            const model = this.renderState.model('thorn', thorn.id, this.presentationNow()),
                entity = model?.entity || thorn,
                ground = this.world.terrain.surfaces.heightAt(entity.x, entity.y),
                world = { x: entity.x, y: entity.zFP / FP, z: entity.y, groundY: ground },
                screen = this.projectRenderWorldPosition(world),
                pad = 90 * this.sc();
            if (
                screen.x >= -pad &&
                screen.y >= -pad &&
                screen.x <= this.canvas.width + pad &&
                screen.y <= this.canvas.height + pad
            )
                add('thorn', thorn, world);
        }
        const now = this.presentationNow();
        for (const fx of this.combatFx) {
            if (
                fx.kind !== 'thornImpact' ||
                fx.clock.expired ||
                fx.clock.ageMs >= EffectObjectFactory.combatLife(fx)
            )
                continue;
            const ground = this.world.terrain.surfaces.heightAt(fx.x, fx.y);
            add('thornImpact', fx, {
                x: fx.x,
                y: Number.isFinite(fx.impactHeightFP) ? fx.impactHeightFP / FP : ground,
                z: fx.y,
                groundY: ground,
            });
        }
        const bundleBreakIds = this.bundleBreakIds;
        bundleBreakIds.clear();
        for (const fx of this.combatFx) {
            if (fx.kind === 'launchBundleBreak' && !fx.clock.expired) {
                bundleBreakIds.add(fx.id);
                if (this.landingBundlePose(fx).visible)
                    add('landingBundle', fx, {
                        x: fx.x,
                        y: this.world.terrain.surfaces.heightAt(fx.x, fx.y),
                        z: fx.y,
                        groundY: 0,
                    });
            }
        }
        for (const group of this.renderState.displayed('bundle', now)) {
            if (group.emergencyDropHeightFP != null) continue;
            if (group.side !== this.mySide() && !this.visibleRaw(group.x, group.y)) continue;
            if (group.index >= group.count || bundleBreakIds.has('bundle:' + group.projectileId))
                continue;
            const fx = {
                id: 'bundle:' + group.projectileId,
                x: group.x,
                y: group.y,
                clock: { ageMs: 150, expired: false },
                grainType: group.type,
                angle: 0,
            };
            add('landingBundle', fx, {
                x: fx.x,
                y: this.world.terrain.surfaces.heightAt(fx.x, fx.y),
                z: fx.y,
                groundY: 0,
            });
        }
        const started = performance.now();
        out.sort((a, b) => b.depth - a.depth || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
        this.perfStats.cpuDepthSortMs = performance.now() - started;
        this.perfStats.visibleSprites = out.length;
        return out;
    }
    renderTerrainOccludedBodies() {
        const frame = this.terrainOccludedBodyFrame;
        if (!frame.length) return;
        const gl = this.gl;
        this.device.clear({ stencil: 0 });
        this.passState.stencil = {
            func: 'equal',
            ref: 0,
            mask: 255,
            writeMask: 255,
            fail: 'keep',
            zfail: 'keep',
            pass: 'increment',
        };
        this.passState.depthFunc = 'greater';
        this.flush(frame);
        this.passState.stencil = false;
        this.passState.depthFunc = 'lequal';
    }
    renderTerrainOcclusionDepth() {
        const atlas = this.world.terrain.surfaces,
            gl = this.gl;
        if (!atlas._occlusionMesh) {
            atlas._occlusionMesh = [];
            for (const patch of atlas.renderSurfaceMesh)
                if (patch.kind === 'cliff' || patch.bridge)
                    for (const indices of patch.triangles)
                        atlas._occlusionMesh.push({
                            vertices: indices.map((i) =>
                                patch.bridge
                                    ? { ...patch.vertices[i], bridgeId: patch.id }
                                    : patch.vertices[i],
                            ),
                        });
        }
        const projection = TerrainSurfaceProjection.forAtlas(atlas).projectedTriangleMesh(
                atlas._occlusionMesh,
                this.orientationRole() === 'guest',
            ),
            a = this.projectedCoordinatesAtScreen(0, 0),
            b = this.projectedCoordinatesAtScreen(this.canvas.width, this.canvas.height);
        this.passState.depthWrite = true;
        this.device.clear({ depth: 1 });
        this.passState.colorMask = [false, false, false, false];
        this.begin();
        try {
            for (const item of projection.index.query(a.x, a.y, b.x, b.y))
                for (const v of item.tri.vertices) {
                    const p = this.projectRenderWorldPosition(v);
                    this.setRenderDepth(p.depth);
                    this.v(p.x, p.y, [1, 1, 1, 1]);
                }
            this.flush();
        } finally {
            this.passState.colorMask = [true, true, true, true];
            this.passState.depthWrite = false;
            this.begin();
        }
    }
    renderWorldPass(visibleUnits) {
        if (!this.snapshot) return;
        const gl = this.gl;
        this.renderTerrainOcclusionDepth();
        this.terrainOccludedBodyFrame.reset();
        this.begin();
        // The map's standing props are opaque and write depth, so they go first, in the pass's first batch.
        this.mapLook.drawProps(this);
        // Terrain alone owns the depth buffer. Each billboard's authored painter
        // order must never compete with its own coplanar component triangles.
        let lastPainter = null;
        const entries = this.prepareWorldSpriteFrame(visibleUnits);
        this.prepareGrainPoses(entries);
        this.drawUnitAttackEffects(entries);
        if (this.frame.length) {
            this.flush(this.frame, true);
            this.begin();
        }
        this.drawGrainUnderlays(entries);
        this.drawGrainBodies(entries);
        this.drawWrecks();
        for (const entry of entries) {
            const { kind, entity, world } = entry;
            if (!this.showcase && kind === 'projectile' && entity.payload) continue;
            this.renderEntity = entity;
            this.renderStage = kind;
            const nextPainter =
                kind === 'landingBundle' ||
                (kind === 'projectile' &&
                    (PaintedShells.has(entity.payload?.type) ||
                        (GRAIN_SPRITES[entity.payload?.type]?.shell &&
                            !GRAIN_SPRITES[entity.payload.type].shell.sheet))) ||
                kind === 'fruitProjectile' ||
                kind === 'unitLob' ||
                kind === 'thorn' ||
                kind === 'thornImpact' ||
                kind === 'bowlingBall' ||
                (kind === 'unit' &&
                    (this.hasGrainArt(entity) || !!UnitVisualDefinition.get(entity.type)?.look)) ||
                (kind === 'building' && !!BuildingDefinition.get(entity.type)?.blightRoot)
                    ? 'vector'
                    : 'frame';
            if (lastPainter && nextPainter !== lastPainter) {
                if (lastPainter === 'vector')
                    this.flushVectorMesh('vector-to-frame-painter-switch');
                else if (this.frame.length) {
                    this.flush(this.frame, true);
                    this.begin();
                }
            }
            lastPainter = nextPainter;
            this.withWorldSpriteDepth(world, () => {
                if (kind === 'unit')
                    this.drawUnitSafely(entity, {
                        skipShadow: true,
                        visibilityChecked: true,
                        worldPosition: world,
                    });
                else if (kind === 'building') this.drawBuildingSafely(entity);
                else if (kind === 'landingBundle') this.drawLandingBundle(entity);
                else if (kind === 'unitLob') this.drawLobKernel(entity, world);
                else if (kind === 'fruitProjectile') this.drawFruitProjectile(entity, world);
                else if (kind === 'thorn') this.drawThorn(entity, world);
                else if (kind === 'thornImpact') this.drawThornImpact(entity, world);
                else if (kind === 'bowlingBall') this.bowlingLook.drawBall(this, entity);
                else this.drawProjectileSafely(entity, world);
            });
        }
        this.drawBlightSoot(entries);
        this.collectCreepHeals(entries);
        this.drawWhisperDots(visibleUnits);
        this.flushVectorMesh('world-pass-end');
        this.drawHarvestLoads(entries);
        this.drawHarvestDeliveries();
        this.pruneGrainActors();
        const C = this.vectorContext;
        C.depth = 0;
        C.depthTest = false;
        C.depthWrite = false;
        C.depthFunc = 'lequal';
        if (this.frame.length) {
            this.flush(this.frame, true);
            this.begin();
        }
        this.passState.depthWrite = false;
        try {
            // Behind-terrain friendly bodies are faint, and foreground sprites paint
            // over them. Fog/detection filtering has already selected visibleUnits.
            this.renderTerrainOccludedBodies();
            this.flush(this.frame, true);
        } finally {
            this.passState.stencil = false;
            this.passState.depthFunc = 'lequal';
            this.passState.depthWrite = true;
        }
    }
    // Visual arcs and dust share the world's primitive batch; the authoritative
    // spin interval and contact pulses remain owned by the simulation.
    drawUnitAttackEffects(entries) {
        for (const fx of this.combatFx) {
            if (
                fx.kind === 'heroKillJuice' ||
                fx.kind === 'heroKillCharge' ||
                fx.kind === 'heroEchoFlash' ||
                fx.kind === 'heroAuraRegen'
            ) {
                this.drawHeroKillEffect(fx);
                continue;
            }
            if (
                (fx.kind !== 'basicSplashImpact' &&
                    !(fx.kind === 'fruitBerryImpact' && !fx.impactStyle) &&
                    fx.kind !== 'upgradeLeapRing' &&
                    fx.kind !== 'upgradeShardRing') ||
                fx.clock.expired
            )
                continue;
            const fade = 1 - fx.clock.ageMs / EffectObjectFactory.combatLife(fx);
            if (fade <= 0) continue;
            const elevation = this.world.terrain.surfaces.heightAt(fx.x, fx.y);
            // A campaign upgrade's reach (팥 착지 고리, 호두 껍질 파편) is drawn filled and thicker.
            const tint =
                fx.kind === 'upgradeLeapRing'
                    ? EffectObjectFactory.upgradeReachTint.leap
                    : fx.kind === 'upgradeShardRing'
                      ? EffectObjectFactory.upgradeReachTint.shards
                      : null;
            const wide = tint !== null;
            const stroke =
                fx.kind === 'fruitBerryImpact'
                    ? [0.75, 0.45, 1, fade]
                    : wide
                      ? [tint[0], tint[1], tint[2], fade]
                      : [1, 0.77, 0.44, fade];
            this.withWorldSpriteDepth({ x: fx.x, y: elevation, z: fx.y, groundY: 0 }, () =>
                this.drawGroundCircle(fx.x, fx.y, fx.radius, {
                    elevation,
                    stroke,
                    ...(wide ? { fill: [tint[0], tint[1], tint[2], 0.18 * fade] } : {}),
                    width: Math.max(1, (wide ? 3 : 2) * this.sc()),
                    segments: wide ? 28 : 20,
                }),
            );
        }
        const now = this.presentationNow();
        for (const entry of entries) {
            if (entry.kind !== 'unit') continue;
            const definition = UnitDefinition.get(entry.entity.type);
            // A soldier still holding its campaign upgrade's block (UpgradeHitBlock) stands in a husk ring.
            if (
                entry.entity.alive &&
                entry.entity.campaignUpgrade?.charges > 0 &&
                CampaignUpgrades.declared(entry.entity.type, 'firstHitBlock')
            ) {
                const { x, z, groundY } = entry.world,
                    { scale, stroke, fill } = EffectObjectFactory.upgradeArmorRing;
                this.withWorldSpriteDepth({ ...entry.world, y: groundY }, () =>
                    this.drawGroundCircle(
                        x,
                        z,
                        InteractionGeometry.unitRadius(entry.entity) * scale,
                        {
                            elevation: groundY,
                            fill,
                            stroke,
                            width: Math.max(1.5, 3 * this.sc()),
                            segments: 16,
                        },
                    ),
                );
            }
            // A soldier running its campaign upgrade's chain (UpgradeChainCharge) leaves a hot ring under it.
            if (entry.entity.alive && entry.entity.campaignUpgrade?.chaining) {
                const { x, z, groundY } = entry.world,
                    { scale, stroke, fill } = EffectObjectFactory.upgradeChainRing;
                this.withWorldSpriteDepth({ ...entry.world, y: groundY }, () =>
                    this.drawGroundCircle(
                        x,
                        z,
                        InteractionGeometry.unitRadius(entry.entity) * scale,
                        {
                            elevation: groundY,
                            fill,
                            stroke,
                            width: Math.max(1.5, 3 * this.sc()),
                            segments: 16,
                        },
                    ),
                );
            }
            const spec = definition?.spinAttack;
            // Any hero with level effects draws its ground marks (drawHeroGrowthEffects).
            if (!spec && !definition?.rollAttack && !definition?.fruitAttack && !definition?.growth)
                continue;
            const model = this.renderState.model('unit', entry.entity.id, now);
            const ultimate = HeroGrowth.declared(entry.entity.type, 'ultimate');
            if (ultimate?.siegeRoll && entry.entity.alive)
                this.drawHeroRollTelegraph(entry, model, ultimate.siegeRoll, definition.rollAttack);
            if (definition.fruitAttack && entry.entity.alive)
                this.drawFruitAttackEffect(model, definition.fruitAttack, ultimate?.berryRain);
            if (definition.growth && entry.entity.alive)
                this.drawHeroGrowthEffects(entry.entity.type, model, entries);
            // Heroes without a spin (banana, grape) only draw their own telegraphs above.
            const spin =
                    spec && model?.entity
                        ? UnitSpinAttack.phases(
                              model.entity,
                              definition,
                              this.snapshot.tps || ActiveSimulationTiming.tps(),
                              SPIN_RING_STAGES,
                          )
                        : null,
                tick = model?.tick,
                radius = spec?.radius;
            if (
                !spin ||
                !Number.isFinite(tick) ||
                !Number.isFinite(radius) ||
                tick < spin.startTick ||
                tick >= spin.endTick
            )
                continue;
            const active = tick >= spin.activeStartTick && tick < spin.activeEndTick,
                recovery = tick >= spin.activeEndTick,
                fadeTicks = Math.max(1, (this.snapshot.tps || ActiveSimulationTiming.tps()) * 0.14),
                fade = recovery ? Math.max(0, 1 - (tick - spin.activeEndTick) / fadeTicks) : 1;
            if (!fade) continue;
            const windupProgress = Math.max(
                0,
                Math.min(1, (tick - spin.startTick) / (spin.activeStartTick - spin.startTick)),
            );
            const ground = this.resolveGroundShadowPosition(entry.entity, 'unit'),
                project = (angle) =>
                    this.projectRenderWorldPosition({
                        x: ground.x + Math.cos(angle) * radius,
                        y: ground.y,
                        z: ground.z + Math.sin(angle) * radius,
                        groundY: 0,
                    }),
                fill = spec.arcSweep
                    ? [0.95, 0.48, 0.29, (0.07 + 0.12 * windupProgress ** 2) * fade]
                    : [
                          0.9,
                          0.21,
                          0.27,
                          (recovery ? 0.38 : active ? 0.25 : 0.08 + 0.18 * windupProgress ** 2) *
                              fade,
                      ],
                edge = spec.arcSweep
                    ? [1, 0.64, 0.37, 0.85 * fade]
                    : recovery
                      ? [1, 0.45, 0.47, fade]
                      : [0.89, 0.24, 0.29, 0.9];
            const turns =
                ((tick - spin.activeStartTick) / (spin.activeEndTick - spin.activeStartTick)) *
                Math.PI *
                (spec.arcSweep ? 1 : 6);
            this.withWorldSpriteDepth(ground, () => {
                this.drawGroundCircle(ground.x, ground.z, radius, {
                    fill,
                    stroke: edge,
                    width: Math.max(1, 1.6 * this.sc()),
                    elevation: ground.y,
                });
                if (!active) return;
                for (let arc = 0; arc < 2; arc++) {
                    const length = spec.arcSweep ? Math.min(turns, Math.PI / 3) : Math.PI / 2;
                    const start = turns + arc * Math.PI - (spec.arcSweep ? length : 0);
                    for (let j = 0; j < 7; j++) {
                        const a = start + (j / 7) * length,
                            b = start + ((j + 1) / 7) * length,
                            from = project(a),
                            to = project(b);
                        this.line(
                            from.x,
                            from.y,
                            to.x,
                            to.y,
                            Math.max(1, (spec.arcSweep ? 5 : 2.5) * this.sc()),
                            spec.arcSweep ? [1, 0.9, 0.61, 0.35 + j * 0.09] : [1, 0.78, 0.36, 0.72],
                        );
                    }
                }
                if (spec.arcSweep) return;
                for (let i = 0; i < 3; i++) {
                    const a = turns * 0.7 + (i * Math.PI * 2) / 3;
                    const dust = project(a);
                    this.circle(
                        dust.x,
                        dust.y,
                        Math.max(1, 2.5 * this.sc()),
                        [0.88, 0.75, 0.5, 0.4],
                        6,
                    );
                }
            });
        }
    }
    drawFruitProjectile(shot, world) {
        const p = this.projectRenderWorldPosition(world),
            // The level-5 boomerang (HeroUltimate) is drawn as wide as the band it sweeps.
            span =
                (shot.kind === 'berry'
                    ? shot.mode === 'basic'
                        ? 14
                        : 20
                    : shot.mode === 'ultimate'
                      ? shot.radius * 1.5
                      : 22) * this.sc(),
            age = (shot.renderTick - shot.startTick) / (this.snapshot.tps || SIM_TPS),
            angle = shot.kind === 'boomerang' ? age * Math.PI * 7 : 0,
            cos = Math.cos(angle) * span,
            sin = Math.sin(angle) * span;
        if (shot.kind === 'boomerang') {
            const departure = shot.renderTick - shot.startTick;
            const arrival = shot.endTick - shot.renderTick;
            const source = this.grainActors.get(shot.sourceId);
            // Only bridge the one-tick boundary from the visible grip to the
            // authoritative trajectory and back. The flight itself uses its world track.
            if ((departure < 1 || arrival < 1) && source?.frame === this.grainActorFrame) {
                const [x, y] = source.compiled.weaponSocket(source.matrix, departure < 1);
                const weight = 1 - Math.min(departure, arrival);
                p.x += (x - p.x) * weight;
                p.y += (y - p.y) * weight;
            }
            if (shot.mode === 'passive' || shot.mode === 'ultimate')
                this.drawBananaPassiveCue(shot, p, span);
        }
        if (this.frame.length) {
            this.flushVectorMesh('frame-to-fruit-projectile-switch');
            this.flush(this.frame, true);
            this.begin();
        }
        this.vectorContext.depthTest = true;
        this.vectorContext.depthWrite = false;
        this.spriteRenderers[shot.sourceType].drawCombatAmmo(
            [cos, sin, -sin, cos, p.x, p.y],
            this._renderDepth ?? 0,
        );
    }
    drawBananaPassiveCue(shot, point, span) {
        const returning = shot.renderTick >= shot.turnTick;
        const ink = [0.22, 0.13, 0.29, 0.9],
            gold = [1, 0.85, 0.33, 1];
        const radius = Math.max(5, span * 0.58);
        const corners = [
            [point.x, point.y - radius],
            [point.x + radius, point.y],
            [point.x, point.y + radius],
            [point.x - radius, point.y],
        ];
        for (let i = 0; i < corners.length; i++) {
            const from = corners[i],
                to = corners[(i + 1) % corners.length];
            this.line(...from, ...to, returning ? 3.5 : 2.5, ink);
            this.line(...from, ...to, returning ? 1.8 : 1.2, gold);
        }
        if (this.reducedMotion.matches) return;

        // Rebuild from the displayed tick so a seek or a lost sightline leaves no trail state.
        const tps = this.snapshot.tps || SIM_TPS,
            oldest = Math.max(
                returning ? shot.turnTick : shot.startTick,
                shot.renderTick - tps * (returning ? 0.22 : 0.12),
            );
        if (oldest >= shot.renderTick) return;
        let previous = point;
        const segments = 4;
        for (let i = 1; i <= segments; i++) {
            const fraction = i / segments;
            const { x, y, z } = fruitProjectilePosition(
                shot,
                shot.renderTick + (oldest - shot.renderTick) * fraction,
            );
            if (shot.side !== this.mySide() && !this.visibleRaw(x, y)) break;
            const current = this.projectRenderWorldPosition({
                x,
                y: z,
                z: y,
                groundY: this.world.terrain.surfaces.heightAt(x, y),
            });
            const fade = 1 - (i - 1) / segments;
            this.line(previous.x, previous.y, current.x, current.y, (returning ? 5 : 3) * fade, [
                0.22,
                0.13,
                0.29,
                0.8 * fade,
            ]);
            this.line(
                previous.x,
                previous.y,
                current.x,
                current.y,
                (returning ? 2.8 : 1.4) * fade,
                [1, 0.85, 0.33, fade],
            );
            previous = current;
        }
    }
    // A kill effect's mark (HeroKillEffect): green juice drops arcing from the fallen soldier into the hero, or a
    // gold ring widening around a hero whose attack counter just filled.
    drawHeroKillEffect(fx) {
        if (fx.clock.expired) return;
        const t = fx.clock.ageMs / EffectObjectFactory.combatLife(fx);
        if (t >= 1) return;
        const fade = 1 - t,
            surfaces = this.world.terrain.surfaces;
        if (fx.kind === 'heroEchoFlash') {
            const elevation = surfaces.heightAt(fx.x, fx.y),
                { radius, growth } = EffectObjectFactory.heroEchoFlash;
            this.withWorldSpriteDepth({ x: fx.x, y: elevation, z: fx.y, groundY: 0 }, () =>
                this.drawGroundCircle(fx.x, fx.y, radius * (1 + growth * t), {
                    elevation,
                    fill: [1, 0.88, 0.35, 0.55 * fade],
                    stroke: [1, 0.95, 0.6, fade],
                    width: Math.max(1.5, 3 * this.sc()),
                    segments: 16,
                }),
            );
            return;
        }
        if (fx.kind === 'heroAuraRegen') {
            const { drops, spread, rise, size } = EffectObjectFactory.heroAuraRegen;
            for (let i = 0; i < drops; i++) {
                const x = fx.x + (i - (drops - 1) / 2) * spread,
                    height = surfaces.heightAt(x, fx.y) + 10 + rise * t + (i % 2) * 6;
                this.withWorldSpriteDepth({ x, y: height, z: fx.y, groundY: 0 }, () => {
                    const [px, py] = this.worldToPx(this.viewX(x), this.viewY(fx.y), height);
                    this.circle(px, py, size * this.sc(), [0.72, 0.42, 0.95, fade], 8);
                });
            }
            return;
        }
        if (fx.kind === 'heroKillCharge') {
            const elevation = surfaces.heightAt(fx.x, fx.y),
                { radius, growth } = EffectObjectFactory.heroKillCharge;
            this.withWorldSpriteDepth({ x: fx.x, y: elevation, z: fx.y, groundY: 0 }, () =>
                this.drawGroundCircle(fx.x, fx.y, radius * (1 + growth * t), {
                    elevation,
                    stroke: [1, 0.85, 0.33, fade],
                    width: Math.max(1, 3 * this.sc()),
                    segments: 20,
                }),
            );
            return;
        }
        const { drops, spread, arc, size } = EffectObjectFactory.heroKillJuice,
            travel = t * (2 - t);
        for (let i = 0; i < drops; i++) {
            // Each drop leaves on its own side of the line and closes in on the hero.
            const side = ((i % 2) * 2 - 1) * (1 + Math.floor(i / 2)),
                dx = fx.x2 - fx.x,
                dy = fx.y2 - fx.y,
                length = Math.hypot(dx, dy) || 1,
                lateral = (spread * side * 4 * travel * (1 - travel)) / length,
                x = fx.x + dx * travel - dy * lateral,
                y = fx.y + dy * travel + dx * lateral,
                height = surfaces.heightAt(x, y) + arc * 4 * travel * (1 - travel) + size;
            this.withWorldSpriteDepth({ x, y: height, z: y, groundY: 0 }, () => {
                const [px, py] = this.worldToPx(this.viewX(x), this.viewY(y), height);
                this.circle(px, py, size * this.sc(), [0.36, 0.84, 0.35, fade], 8);
            });
        }
    }
    // What a hero's level keeps on the ground (HeroPassive puddles, HeroAllyAura targets): the purple puddles, and a
    // ring of the hero's colour under each ally its aura holds.
    drawHeroGrowthEffects(type, model, entries) {
        const hero = model?.entity;
        const puddles = hero?.heroPassive?.puddles;
        if (puddles?.length) {
            const spec = HeroPassive.declared(type).puddle,
                { fill, stroke } = EffectObjectFactory.heroPuddle;
            for (const { x, y, zFP, sustain } of puddles) {
                if (model.tick >= sustain.endTick) continue;
                // The pool shrinks a little as it dries.
                const left = (sustain.endTick - model.tick) / (sustain.endTick - sustain.startTick),
                    z = zFP / FP;
                this.withWorldSpriteDepth({ x, y: z, z: y, groundY: z }, () =>
                    this.drawGroundCircle(x, y, spec.radius * (0.8 + 0.2 * left), {
                        elevation: z,
                        fill: [fill[0], fill[1], fill[2], fill[3] * (0.5 + 0.5 * left)],
                        stroke,
                        width: Math.max(1, 2 * this.sc()),
                        segments: 24,
                    }),
                );
            }
        }
        const ids = hero?.heroAura?.allyIds;
        if (!ids?.length) return;
        // The ring's colour: the hero's own `auraColor` where its accent would not show on the ground.
        const visual = UnitVisualDefinition.get(type),
            accent = visual?.auraColor || visual?.accent || [1, 1, 1, 1],
            { scale, alpha } = EffectObjectFactory.heroAuraRing,
            wanted = new Set(ids);
        for (const entry of entries) {
            if (entry.kind !== 'unit' || !wanted.has(entry.entity.id) || !entry.entity.alive)
                continue;
            const { x, z, groundY } = entry.world;
            this.withWorldSpriteDepth({ ...entry.world, y: groundY }, () =>
                this.drawGroundCircle(x, z, InteractionGeometry.unitRadius(entry.entity) * scale, {
                    elevation: groundY,
                    fill: [accent[0], accent[1], accent[2], 0.25 * alpha],
                    stroke: [accent[0], accent[1], accent[2], alpha],
                    width: Math.max(1, 2 * this.sc()),
                    segments: 16,
                }),
            );
        }
    }
    // Where the grape's lobbed berries (the fourth basic's three) and its berry rain (HeroUltimate berryRain) will
    // land: a ring for each falling berry, and the rain's whole area while it lasts.
    drawFruitAttackEffect(model, spec, rainSpec) {
        const fruit = model?.entity.fruitAttack;
        if (!fruit) return;
        const rain = model.entity.heroUltimate?.rain;
        if (rain && rainSpec) {
            const z = this.world.terrain.surfaces.heightAt(rain.x, rain.y);
            this.withWorldSpriteDepth({ x: rain.x, y: z, z: rain.y, groundY: z }, () =>
                this.drawGroundCircle(rain.x, rain.y, rainSpec.radius, {
                    elevation: z,
                    stroke: [0.81, 0.58, 1, 0.7],
                    fill: [0.55, 0.3, 0.82, 0.06],
                    width: Math.max(1.5, 2.5 * this.sc()),
                    segments: 40,
                }),
            );
        }
        for (const projectile of fruit.projectiles) {
            if (
                projectile.kind !== 'berry' ||
                projectile.mode === 'basic' ||
                projectile.mode === 'bounce' ||
                model.tick >= projectile.endTick
            )
                continue;
            const { x, y, z } = projectile.to;
            const radius = projectile.mode === 'ultimate' ? rainSpec.berryRadius : spec.lob.radius;
            this.withWorldSpriteDepth({ x, y: z, z: y, groundY: z }, () => {
                this.drawGroundCircle(x, y, radius, {
                    elevation: z,
                    stroke: [0.81, 0.58, 1, 0.9],
                    fill: [0.55, 0.3, 0.82, 0.08],
                    width: Math.max(1, 2 * this.sc()),
                    segments: 20,
                });
            });
        }
    }
    // The siege roll's hop (HeroUltimate siegeRoll): the landing shock's circle and the band the big rind will roll.
    drawHeroRollTelegraph({ entity, world }, model, spec, body) {
        const roll = model?.entity?.heroRoll;
        if (
            roll?.phase !== 'hop' ||
            model.tick < roll.phaseStartTick ||
            model.tick >= roll.phaseEndTick
        )
            return;

        const ground = { ...world, y: world.groundY };
        const { x, z } = ground;
        const radius = InteractionGeometry.unitRadius(entity);
        if (this.rollPreviewNavigation?.geometry !== this.world.terrain)
            this.rollPreviewNavigation = new TerrainNavigation({ world: this.world });
        const { distance } = this.rollPreviewNavigation.traceStraightTravel(
            x,
            z,
            roll.dx,
            roll.dy,
            spec.distance,
            radius,
            this.snapshot,
        );
        const progress = GRAIN_SPRITES[entity.type].roll.progress(roll, model.tick);
        this.withWorldSpriteDepth(ground, () => {
            this.drawGroundCircle(x, z, spec.landing.radius, {
                elevation: ground.y,
                fill: [0.9, 0.19, 0.25, 0.1 + 0.14 * progress ** 2],
                stroke: [1, 0.42, 0.4, 0.9],
                width: Math.max(1.5, 2 * this.sc()),
            });
            this.drawHeroRollPath(
                ground,
                roll,
                distance,
                body.hitRadius * HeroGrowth.bodyScale(entity) * spec.bodyScale,
            );
        });
    }
    drawHeroRollPath(ground, { dx, dy }, distance, radius) {
        const project = (along, across) =>
            this.worldToPx(
                this.viewX(ground.x + dx * along - dy * across),
                this.viewY(ground.z + dy * along + dx * across),
                ground.y,
            );
        const points = [];
        const segments = 8;
        for (let i = 0; i <= segments; i++) {
            const angle = (Math.PI * i) / segments;
            points.push(project(distance + radius * Math.sin(angle), radius * Math.cos(angle)));
        }
        for (let i = 0; i <= segments; i++) {
            const angle = (Math.PI * i) / segments;
            points.push(project(-radius * Math.sin(angle), -radius * Math.cos(angle)));
        }
        const edge = [1, 0.79, 0.34, 0.95];
        this.poly(points, [0.92, 0.52, 0.12, 0.22]);
        for (let i = 0; i < points.length; i++)
            this.line(...points[i], ...points[(i + 1) % points.length], 1.5, edge);
        if (!distance) return;
        const tip = project(distance, 0),
            wing = Math.min(radius * 0.5, distance * 0.4);
        const arrow = [
            project(0, 0),
            project(distance - wing, -wing),
            project(distance - wing, wing),
        ];
        for (const point of arrow) this.line(...point, ...tip, 4, [0.28, 0.13, 0.04, 0.86]);
        for (const point of arrow) this.line(...point, ...tip, 2, edge);
    }
    renderOverlayPass() {
        this.passState.depthEnabled = false;
        this.passState.depthWrite = false;
        this.drawFog();
        this.renderLaunchShellsAboveFog();
        this.begin();
        this.setRenderDepth(0);
        this.drawFogLandmarks();
        this.flush();
        this.begin();
        this.drawLaunchOverlay();
        this.flush();
    }
    renderLaunchShellsAboveFog() {
        if (!this.snapshot) return;
        // The ground fog still follows world visibility. Only eligible air bodies paint after it.
        this.passState.depthEnabled = true;
        this.begin();
        try {
            this.renderStage = 'launch-shell';
            for (const { kind, entity, world } of this.worldSpriteFrame) {
                if (kind !== 'projectile' || !entity.payload) continue;
                this.renderEntity = entity;
                this.withWorldSpriteDepth(world, () => this.drawProjectileSafely(entity, world));
            }
            this.flushVectorMesh('launch-shells-above-fog');
            this.flush(this.frame, true);
        } finally {
            this.passState.depthEnabled = false;
        }
    }
    // Range is measured in simulation XY. Every contour point is projected from its own terrain height.
    drawLaunchRange(cannon, type, level, active = false) {
        const reach = LaunchRules.maxReachOf(type, level);
        this.drawGroundCircle(cannon.x, cannon.y, reach, {
            stroke: active ? [1, 0.86, 0.36, 0.8] : [0.63, 0.84, 1, 0.24],
            width: Math.max(1, (active ? 2 : 1.2) * this.sc()),
            segments: Math.max(64, Math.ceil((Math.PI * 2 * reach) / 48)),
        });
    }
    drawLaunchOverlay() {
        const s = this.snapshot,
            side = this.mySide(),
            sc = this.sc(),
            now = performance.now();
        const cannons = LaunchRules.launchCannons(s, side),
            reloadTicks = SimulationTiming.time(s.tps || ActiveSimulationTiming.tps()).ceilTicks(
                LaunchRules.reloadMs,
            );
        const preview = this.launchPreview,
            hold = preview?.hold,
            card = hold?.card || LaunchPresentation.card || LaunchRules.deck[0],
            level = s.launchRangeLevel?.[side] ?? 0;
        // Friendly completed cannons show the selected payload's maximum launch reach.
        for (const b of cannons) {
            this.drawLaunchRange(b, card, level, hold?.cannonId === b.id);
        }
        // Overheated cannons glow red; reloading and jammed ones show a thin ring.
        for (const b of cannons) {
            const wait = (Number(b.launchReadyTick) || 0) - s.tick;
            if (wait <= 0 && !LaunchRules.jammed(s, b)) continue;
            const radius = (BuildingDefinition.get(b.type)?.size || 40) + 10,
                hot = wait > reloadTicks;
            this.drawGroundCircle(b.x, b.y, radius, {
                width: Math.max(2, 3 * sc),
                stroke: hot
                    ? [1, 0.3, 0.2, 0.5 + 0.4 * (Math.floor(now / 160) % 2)]
                    : [0.92, 0.92, 0.92, 0.45],
            });
        }
        this.launchAimOrder = [];
        if (preview && (preview.groups.length || preview.burnt)) {
            const project = (x, y) =>
                this.worldToPx(
                    this.viewX(x),
                    this.viewY(y),
                    this.world.terrain.surfaces.heightAt(x, y),
                );
            const [cx, cy] = project(hold.cannonX, hold.cannonY);
            const { held, burnt, aim, groups } = preview,
                power = LaunchRules.power(held),
                full = power >= 1;
            const color = burnt
                    ? [1, 0.22, 0.16, 1]
                    : full
                      ? [1, 0.78, 0.2, Math.floor(now / 90) % 2 ? 1 : 0.55]
                      : [1, 0.95, 0.75, 0.9],
                w = Math.max(2, 3 * sc);
            const [lx, ly] = project(aim.x, aim.y);
            this.line(cx, cy, lx, ly, Math.max(1.5, 2 * sc), [color[0], color[1], color[2], 0.45]);
            for (const { cannon } of groups.slice(1)) {
                const [sx, sy] = project(cannon.x, cannon.y);
                const join = RangeUtil.clamp(
                    1 -
                        (this.presentationNow() -
                            (hold.supportJoinedAt?.get(cannon.id) ?? -Infinity)) /
                            420,
                    0,
                    1,
                );
                this.line(sx, sy, lx, ly, Math.max(1, (1.5 + 1.5 * join) * sc), [
                    color[0],
                    color[1],
                    color[2],
                    0.32 + 0.55 * join,
                ]);
            }
            const rings = new Map();
            // Split shells may launch at different times to land together. Only bursts show an order.
            const ordered = ['burst', 'bounce'].includes(LaunchRules.grain(hold.card).fire.mode);
            for (const [groupIndex, { shots }] of groups.entries()) {
                for (const [index, shot] of shots.entries()) {
                    // Equal-radius shells on the same point share a ring and show all their turns.
                    const key = `${shot.x},${shot.y},${LaunchRules.landingArea(hold.card, shot)}`;
                    if (!rings.has(key))
                        rings.set(key, { shot, order: new Set(), primary: groupIndex === 0 });
                    if (ordered) rings.get(key).order.add(index + 1);
                }
            }
            let ringIndex = 0;
            for (const { shot, order, primary } of rings.values()) {
                const area = LaunchRules.landingArea(hold.card, shot);
                this.drawGroundCircle(shot.x, shot.y, area, {
                    stroke: primary ? color : [color[0], color[1], color[2], color[3] * 0.4],
                    width: primary ? w : Math.max(1, 2 * sc),
                    segments: 40,
                });
                if (primary && (rings.size === 1 || !ordered)) {
                    this.drawGroundCircle(shot.x, shot.y, area * (1 - Math.SQRT1_2), {
                        stroke: [color[0], color[1], color[2], 0.6],
                        width: Math.max(1.5, 2 * sc),
                        segments: 24,
                    });
                }
                if (order.size) {
                    // Stagger the labels so concentric rings stay legible when zoomed out.
                    const angle = (ringIndex * 2 * Math.PI) / 3;
                    const ox = Math.cos(angle) * area,
                        oy = Math.sin(angle) * area;
                    const wx = shot.x + ox,
                        wy = shot.y + oy;
                    const [x, y] = project(
                        wx >= 0 && wx <= this.world.width ? wx : shot.x - ox,
                        wy >= 0 && wy <= this.world.height ? wy : shot.y - oy,
                    );
                    const [sx, sy] = project(shot.x, shot.y),
                        length = Math.hypot(x - sx, y - sy) || 1;
                    this.launchAimOrder.push({
                        label: [...order].join('·'),
                        x,
                        y,
                        dx: (x - sx) / length,
                        dy: (y - sy) / length,
                    });
                }
                ringIndex++;
            }
            this.line(lx - 8, ly, lx + 8, ly, 2, color);
            this.line(lx, ly - 8, lx, ly + 8, 2, color);
            // The previous shot's landing distance, as a faint ring at that reach.
            if (hold.lastPower != null && !full) {
                const last = LaunchPresentation.landing(
                    hold,
                    hold.lastPower * LaunchRules.chargeMs,
                    this.world,
                );
                this.drawGroundCircle(last.x, last.y, 10, {
                    stroke: [1, 1, 1, 0.55],
                    width: Math.max(1.5, 2 * sc),
                    segments: 20,
                });
            }
        }
        const W = this.canvas.width,
            H = this.canvas.height,
            pad = Math.max(18, 26 * sc);
        for (const m of LaunchPresentation.marks) {
            if (m.clock.expired) continue;
            const age = RangeUtil.clamp(m.clock.ageMs / LaunchRules.landingMarkMs, 0, 1),
                alpha = 1 - age,
                col = [1, 0.9, 0.5, alpha];
            const [x, y] = this.worldToPx(this.viewX(m.x), this.viewY(m.y));
            if (x >= 0 && x <= W && y >= 0 && y <= H) {
                this.drawGroundCircle(m.x, m.y, 30 + 40 * age, {
                    stroke: col,
                    width: Math.max(2, 3 * sc),
                });
                this.line(x - 8, y, x + 8, y, 2, [1, 1, 1, alpha]);
                this.line(x, y - 8, x, y + 8, 2, [1, 1, 1, alpha]);
                continue;
            }
            // Off-screen landing: an arrow on the screen edge points at it.
            let dx = x - W / 2,
                dy = y - H / 2;
            const k = Math.min(
                (W / 2 - pad) / Math.max(1e-6, Math.abs(dx)),
                (H / 2 - pad) / Math.max(1e-6, Math.abs(dy)),
            );
            const ex = W / 2 + dx * k,
                ey = H / 2 + dy * k,
                len = Math.hypot(dx, dy) || 1,
                a = Math.max(16, 26 * sc);
            dx /= len;
            dy /= len;
            this.line(ex, ey, ex - dx * a + dy * a * 0.65, ey - dy * a - dx * a * 0.65, 4, col);
            this.line(ex, ey, ex - dx * a - dy * a * 0.65, ey - dy * a + dx * a * 0.65, 4, col);
            this.circle(ex - dx * a * 0.45, ey - dy * a * 0.45, 4, col, 10);
        }
    }
    renderUiFxPass() {
        this.fieldLighting.drawHalos(this);
        this.drawBurstShotAmmo();
        this.drawFloatingFx();
        this.passState.depthWrite = true;
        this.passState.depthEnabled = true;
    }
    drawBurstShotAmmo() {
        const life = EffectObjectFactory.combatLifetimes.unitBurstShot;
        for (const fx of this.combatFx) {
            if (fx.kind !== 'unitBurstShot' || fx.clock.expired || fx.clock.ageMs >= life) continue;
            if (fx.side !== this.mySide() && !this.visibleRaw(fx.fromX, fx.fromY)) continue;
            const sprite = this.spriteRenderers[fx.sourceType];
            if (!sprite?.drawCombatAmmo) continue;
            const grain = this.grainActors.get(fx.sourceId),
                muzzle =
                    grain?.frame === this.grainActorFrame &&
                    sprite.weaponSocket?.(grain.matrix, grain.actor),
                [fromX, fromY] =
                    muzzle ||
                    this.worldToPx(
                        this.viewX(fx.fromX),
                        this.viewY(fx.fromY),
                        Number.isFinite(fx.sourceHeightFP) ? fx.sourceHeightFP / FP : null,
                    ),
                [toX, toY] = this.worldToPx(
                    this.viewX(fx.x),
                    this.viewY(fx.y),
                    fx.impactHeightFP / FP,
                ),
                progress = RangeUtil.clamp(fx.clock.ageMs / life, 0, 1),
                size = Math.max(6, 14 * this.sc()),
                angle = Math.atan2(toY - fromY, toX - fromX),
                cos = Math.cos(angle) * size,
                sin = Math.sin(angle) * size,
                matrix = this._vectorUnitMatrix;
            matrix[0] = cos;
            matrix[1] = sin;
            matrix[2] = -sin;
            matrix[3] = cos;
            matrix[4] = fromX + (toX - fromX) * progress;
            matrix[5] = fromY + (toY - fromY) * progress;
            this.vectorContext.depthTest = false;
            this.vectorContext.depthWrite = false;
            sprite.drawCombatAmmo(matrix, 0);
        }
        this.flushVectorMesh('burst-shot-ammo');
    }
    displayCoordinatesAtScene(x, y) {
        return { x: x + (this.frameShakeX || 0), y: y + (this.frameShakeY || 0) };
    }
    sceneCoordinatesAtDisplay(x, y, { sampled = false } = {}) {
        const sx = this.frameShakeX || 0,
            sy = this.frameShakeY || 0,
            point = { x: x - sx, y: y - sy };
        // The final texture repeats its border texel where the translated scene ends.
        // Picking follows that displayed sample; internal scene queries stay unclamped.
        return sampled && (sx || sy)
            ? {
                  x: RangeUtil.clamp(point.x, 0.5, this.canvas.width - 0.5),
                  y: RangeUtil.clamp(point.y, 0.5, this.canvas.height - 0.5),
              }
            : point;
    }
    renderCameraShakePass() {
        // Translate the resolved, antialiased scene once; geometry, visibility and Fog
        // have already rendered with the same stable projection as spatial inference.
        const gl = this.gl,
            w = this.canvas.width,
            h = this.canvas.height,
            { x: sx, y: sy } = this.displayCoordinatesAtScene(0, 0);
        // Prime the program and sized texture with an identity copy on first use or
        // resize, so the first impact never pays the cold composition setup cost.
        const needsWarmup =
            !this.frameComposition ||
            this.frameComposition.width !== w ||
            this.frameComposition.height !== h;
        if (!sx && !sy && !needsWarmup) {
            if (this.cameraShakePresentationMoved) {
                if (this.fxCanvas) this.fxCanvas.style.transform = 'translate(0px,0px)';
                this.cameraShakePresentationMoved = false;
            }
            return;
        }
        const rect = this.canvas.getBoundingClientRect(),
            cssX = (sx * rect.width) / w,
            cssY = (sy * rect.height) / h;
        if (this.fxCanvas) this.fxCanvas.style.transform = `translate(${cssX}px,${cssY}px)`;
        this.cameraShakePresentationMoved = !!sx || !!sy;
        if (!this.frameComposition) {
            const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)
                ?.precision
                ? 'highp'
                : 'mediump';
            const program = this.device.createPipeline({
                vertex: 'attribute vec2 position;void main(){gl_Position=vec4(position,0.0,1.0);}',
                fragment: `precision ${precision} float;uniform sampler2D scene;uniform vec2 size;uniform vec2 offset;void main(){gl_FragColor=texture2D(scene,(gl_FragCoord.xy-offset)/size);}`,
                stride: 8,
                attributes: [{ name: 'position', size: 2, offset: 0 }],
                uniforms: { scene: '1i', size: '2f', offset: '2f' },
            });
            const buffer = this.device.createVertexBuffer({ capacityBytes: 48 });
            this.frameComposition = { program, buffer, texture: null, width: 0, height: 0 };
        }
        const c = this.frameComposition;
        if (c.width !== w || c.height !== h) {
            if (c.texture) this.device.deleteTexture(c.texture);
            c.texture = this.device.createTexture({ width: w, height: h, data: null });
            c.width = w;
            c.height = h;
        }
        this.device.uploadVertices(
            c.buffer,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        );
        this.device.copyFrameToTexture(c.texture);
        this.device.draw({
            pipeline: c.program,
            buffer: c.buffer,
            count: 6,
            uniforms: { scene: 0, size: [w, h], offset: [sx, -sy] },
            textures: [c.texture],
            blend: false,
            depth: false,
        });
    }

    renderMinimapPass() {
        const now = performance.now();
        if (ActiveViewState.minimap && now - ActiveViewState.minimap.lastDrawAt >= 100)
            ActiveViewState.minimap.draw();
    }

    loop() {
        try {
            // A showcase can lose its display area before visibility is synchronized.
            if (this.showcase && !this.hasDisplayArea()) {
                this.loopFrame = requestAnimationFrame(this.loop);
                return;
            }
            const frameStarted = performance.now();
            // Monotonic performance.now(), not the rAF timestamp: the ticker pulses the same
            // deferred accumulator, whose timestamps must not regress.
            if (!this.showcase && BACKGROUND_TICK_SESSIONS.size)
                AppLifecycle.pulseBackgroundSessions(frameStarted, { frame: true });
            this._framePresentationAt = frameStarted;
            // Culling, bodies, shadows and VFX read the same interpolated pose in this frame.
            this.unitWorldPositions.clear();
            this.resize();
            // DOM viewport synchronization is once per frame, not once per terrain/Fog vertex.
            // All math still uses the shared camera; input and standalone passes refresh on demand.
            if (!this.showcase) LaunchPresentation.followAim(this);
            this._frameCamera = this.stableCamera();
            if (!this.showcase)
                BattleFtue.render(
                    this,
                    compactHud.insets,
                    UiRuntimeState.value.screen !== 'game' ||
                        !!LaunchPresentation.hold ||
                        compactHud.walletExpanded ||
                        compactHud.mapExpanded,
                );

            // Result/lobby UI owns the screen after a match ends. Do not continue sampling
            // presentation state from an ended match (especially the delayed sample buffer).
            if (
                !this.showcase &&
                UiRuntimeState.value.screen !== 'game' &&
                UiRuntimeState.value.screen !== 'replay'
            ) {
                if (this.vectorContext.active) this.vectorContext.endFrame();
                if (this.vectorContext.beginFrame()) this.vectorContext.endFrame();
                this.loopFrame = requestAnimationFrame(this.loop);
                return;
            }

            this.onPresentationFrame?.(this.renderState.frame(frameStarted));
            this.updateClientShake();

            const rp = this.perfStats;
            rp.drawCalls = 0;
            rp.bufferUploadBytes = 0;
            rp.cpuDepthSortMs = 0;
            this.geometryTemplateHits = 0;
            this.unitBodyMeshCacheHits = 0;
            this.unitBodyMeshCacheMisses = 0;

            this.passProfiler.beginFrame();
            const visibleUnits = this.passProfiler.measure('prepare', () =>
                this.snapshot ? this.prepareVisibleUnitFrame() : this.visibleUnitFrame,
            );
            if (this.vectorContext.active) this.vectorContext.endFrame();
            this.grainFaces.prepare();
            if (!this.passProfiler.measure('device-begin', () => this.vectorContext.beginFrame())) {
                this.loopFrame = requestAnimationFrame(this.loop);
                return;
            }
            Object.assign(this.passState, {
                depthEnabled: true,
                depthWrite: true,
                depthFunc: 'lequal',
                stencil: false,
                colorMask: [true, true, true, true],
            });

            this.stickyWrapPoses.length = 0;
            this.mountedUnitAnchors.clear();
            this.fieldLighting.prepare(this);
            this.passProfiler.measure('ground', () => this.renderGroundPass());
            this.vectorAssetDrawnInstances = 0;
            this.vectorTerrainOcclusionTests = 0;
            this.vectorTerrainOcclusionRegions = 0;
            this.vectorTerrainOcclusionTriangles = 0;
            this.passProfiler.measure('world', () => {
                this.renderWorldPass(visibleUnits);
                this.renderCornParticles();
                this.ginkgoLook.drawImpacts(this);
                this.renderMilletParticles();
                this.renderCombatFxLook();
                this.renderBowlingEffects();
            });
            this.passProfiler.measure('shadow', () => this.renderShadowPass(visibleUnits));
            // Previews observe everything; a debug scene may draw one side's fog (src/debug-scenes.js).
            if (!this.showcase || !this.replayObserverAll)
                this.passProfiler.measure('overlay', () => this.renderOverlayPass());
            this.passProfiler.measure('ui-fx', () => this.renderUiFxPass());
            this.passProfiler.measure('camera-compose', () => this.renderCameraShakePass());
            if (!this.showcase)
                this.passProfiler.measure('minimap', () => this.renderMinimapPass());

            const vectorStats = this.vectorContext.stats().mesh;
            rp.vectorAssetDraws = this.vectorAssetDrawnInstances;
            rp.vectorAssetInstances = vectorStats.instances;
            rp.vectorAssetDrawCalls = vectorStats.draws;
            rp.vectorTerrainOcclusionTests = this.vectorTerrainOcclusionTests;
            rp.vectorTerrainOcclusionRegions = this.vectorTerrainOcclusionRegions;
            rp.vectorTerrainOcclusionTriangles = this.vectorTerrainOcclusionTriangles;
            rp.vectorAssetGeometryBytes = vectorStats.geometryBytesUploaded;
            rp.vectorAssetInstanceBytes = vectorStats.instanceBytesUploaded;
            rp.vectorAssetRetainedBytes = vectorStats.retainedBytes;
            rp.vectorAssetMeshes = vectorStats.meshCount;
            rp.drawCalls += vectorStats.draws;
            rp.bufferUploadBytes +=
                vectorStats.geometryBytesUploaded + vectorStats.instanceBytesUploaded;
            rp.geometryTemplateHits = this.geometryTemplateHits;
            rp.unitBodyMeshCacheHits = this.unitBodyMeshCacheHits;
            rp.unitBodyMeshCacheMisses = this.unitBodyMeshCacheMisses;
            rp.unitBodyMeshCacheSize = this.unitBodyMeshCache.size;
            rp.passes = this.passProfiler.snapshot();
            const frameEnded = performance.now(),
                work = frameEnded - frameStarted;
            rp.frameWorkMs = work;
            rp.maxFrameWorkMs = Math.max(rp.maxFrameWorkMs || 0, work);
            rp.ewmaFrameWorkMs = rp.ewmaFrameWorkMs
                ? rp.ewmaFrameWorkMs * 0.85 + work * 0.15
                : work;
            const frameInterval = Math.max(0, frameEnded - (rp.lastFrameAt || frameEnded));
            rp.lastFrameAt = frameEnded;
            if (frameInterval > 0) {
                rp.frameIntervalMs = frameInterval;
                rp.ewmaFrameIntervalMs = rp.ewmaFrameIntervalMs
                    ? rp.ewmaFrameIntervalMs * 0.85 + frameInterval * 0.15
                    : frameInterval;
                rp.maxFrameIntervalMs = Math.max(rp.maxFrameIntervalMs || 0, frameInterval);
            }
            rp.frames++;
            const fpsSpan = frameEnded - rp.fpsWindowAt;
            if (fpsSpan >= 1000) {
                rp.fps = (rp.frames * 1000) / fpsSpan;
                rp.frames = 0;
                rp.fpsWindowAt = frameEnded;
                // Recent max, not lifetime max, so a mobile spike remains visible for about a second.
                rp.maxFrameIntervalMs = rp.frameIntervalMs || 0;
                rp.maxFrameWorkMs = rp.frameWorkMs || 0;
            }
            if (this.onShowcaseFirstFrame) {
                this.vectorContext.endFrame();
                const onFirstFrame = this.onShowcaseFirstFrame;
                this.onShowcaseFirstFrame = null;
                onFirstFrame();
            }
            if (this.loopStarted) this.loopFrame = requestAnimationFrame(this.loop);
        } catch (err) {
            if (this.showcase) {
                this.stopLoop();
                this.onShowcaseError?.(err);
                return;
            }
            this.reportRenderFatal(err);
            // Do not permanently kill requestAnimationFrame. Entity-level failures are isolated
            // above; a remaining frame-level failure keeps the diagnostic visible and retries so
            // recovery/correction or a later valid snapshot can restore presentation.
            this.loopFrame = requestAnimationFrame(this.loop);
        } finally {
            if (this.vectorContext.active) this.vectorContext.endFrame();
            this._framePresentationAt = null;
            this._frameCamera = null;
        }
    }
}
class MiniMap {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.renderer = null;
        this.snapshot = null;
        this.lastDrawAt = 0;
        this.fogMaskTarget = null;
        this.fogMaskDarkKey = '';
        this.dragging = false;
        this.pointerId = null;
        this.bind();
    }
    bind() {
        const jump = (e) => {
            if (!this.renderer) return;
            e.preventDefault();
            e.stopPropagation();

            const rect = this.contentRect();
            const px = RangeUtil.clamp(e.clientX - rect.left, 0, rect.width);
            const py = RangeUtil.clamp(e.clientY - rect.top, 0, rect.height);

            // 미니맵 좌표는 항상 "내 본진 좌하단 → 적 본진 우상단" 사용자 시점.
            const viewWorldX = (px / rect.width) * this.renderer.world.width;
            const viewWorldY = (py / rect.height) * this.renderer.world.height;

            // 탭한 지점이 화면 중앙에 오도록 즉시 점프.
            this.renderer.focusViewWorld(viewWorldX, viewWorldY);

            this.draw();
        };

        this.input = RallyGamekit.createDOMInput({
            target: this.canvas,
            pointerButtons: { 0: 'minimap', 1: 'minimap', 2: 'minimap' },
            touchAction: 'none',
            onPointer: (point) => {
                const e = point.originalEvent;
                if (point.type === 'down') {
                    if (this.dragging && this.pointerId !== point.pointerId) return;
                    this.dragging = true;
                    this.pointerId = point.pointerId;
                    jump(e);
                } else if (point.type === 'move') {
                    if (this.dragging && this.pointerId === point.pointerId) jump(e);
                } else if (this.pointerId === point.pointerId) {
                    this.dragging = false;
                    this.pointerId = null;
                    e?.preventDefault();
                    e?.stopPropagation();
                }
            },
            onRelease: () => {
                this.dragging = false;
                this.pointerId = null;
            },
        });
    }
    set(renderer, snapshot) {
        this.renderer = renderer;
        this.snapshot = snapshot;
        this.canvas.style.objectFit = 'contain';
    }
    contentRect() {
        const rect = this.canvas.getBoundingClientRect(),
            scale = Math.min(rect.width / this.canvas.width, rect.height / this.canvas.height);
        const width = this.canvas.width * scale,
            height = this.canvas.height * scale;
        return {
            left: rect.left + (rect.width - width) / 2,
            top: rect.top + (rect.height - height) / 2,
            width,
            height,
        };
    }
    resize() {
        const dpr = Math.min(1.6, devicePixelRatio || 1),
            world = this.renderer?.world || WorldContext.standard;
        const scale =
            Math.min(
                this.canvas.clientWidth / world.width,
                this.canvas.clientHeight / world.height,
            ) * dpr;
        const w = Math.max(1, Math.round(world.width * scale));
        const h = Math.max(1, Math.round(world.height * scale));
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
        }
    }
    point(authX, authY) {
        const vx = this.renderer.viewX(authX);
        const vy = this.renderer.viewY(authY);
        return [
            (vx / this.renderer.world.width) * this.canvas.width,
            (vy / this.renderer.world.height) * this.canvas.height,
        ];
    }
    // A small sight over a place on the map: a ring and four ticks, red on white.
    sight(authX, authY, w) {
        const c = this.ctx,
            [x, y] = this.point(authX, authY),
            r = w * 0.05;
        for (const [color, line] of [
            ['#ffffff', 0.022],
            ['#e5342b', 0.012],
        ]) {
            c.strokeStyle = color;
            c.lineWidth = Math.max(1, w * line);
            c.beginPath();
            c.arc(x, y, r, 0, Math.PI * 2);
            for (const [dx, dy] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                c.moveTo(x + dx * r * 0.6, y + dy * r * 0.6);
                c.lineTo(x + dx * r * 1.6, y + dy * r * 1.6);
            }
            c.stroke();
        }
    }
    dot(x, y, r, color) {
        const c = this.ctx;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = color;
        c.fill();
    }
    drawFog() {
        const r = this.renderer;
        if (!r || r.replayObserverAll) return;
        const w = this.canvas.width,
            h = this.canvas.height,
            field = r.fogVisibilityGrid(64),
            mw = field.w,
            mh = field.h,
            mask = this.fogMask || (this.fogMask = document.createElement('canvas'));
        if (mask.width !== mw || mask.height !== mh) {
            mask.width = mw;
            mask.height = mh;
        }
        const target = field.atGround(r),
            dark = r.replayVisionMode ? [2, 4, 6, 245] : [7, 12, 13, 224],
            darkKey = dark.join(',');
        if (this.fogMaskTarget !== target || this.fogMaskDarkKey !== darkKey) {
            const c = mask.getContext('2d'),
                img = c.createImageData(mw, mh);
            for (let k = 0; k < target.length; k++) {
                const p = k * 4;
                img.data[p] = dark[0];
                img.data[p + 1] = dark[1];
                img.data[p + 2] = dark[2];
                img.data[p + 3] = target[k] ? 0 : dark[3];
            }
            c.putImageData(img, 0, 0);
            this.fogMaskTarget = target;
            this.fogMaskDarkKey = darkKey;
        }
        const out = this.ctx;
        out.save();
        out.imageSmoothingEnabled = true;
        out.imageSmoothingQuality = 'high';
        out.drawImage(mask, 0, 0, mw, mh, 0, 0, w, h);
        out.restore();
    }
    draw() {
        if (!this.renderer || !this.snapshot) return;
        this.lastDrawAt = performance.now();
        this.resize();

        const c = this.ctx,
            w = this.canvas.width,
            h = this.canvas.height,
            s = this.snapshot,
            r = this.renderer;
        c.clearRect(0, 0, w, h);
        TerrainPresentation.fillPlanarGround(c, w, h);

        // 현재 맵 descriptor의 실제 지형을 먼저 표시한다.
        // 미니맵은 전략 지도를 축약한 것이므로 강/고지/등고선을 생략하지 않는다.
        const miniTerrain = MapGeneration.mapTerrainDescriptor(s.mapDescriptor);
        const drawMiniRiverPolygon = (poly, fill) => {
            if (!Array.isArray(poly) || poly.length < 3) return;
            const pts = poly.map((p) => this.point(p.x, p.y));
            c.fillStyle = fill;
            c.beginPath();
            c.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
            c.closePath();
            c.fill();
        };
        drawMiniRiverPolygon(miniTerrain.riverPolygon || [], '#326d84cc');
        for (const poly of miniTerrain.riverBranchPolygons || [])
            drawMiniRiverPolygon(poly, '#39778ccc');
        if (
            (!miniTerrain.riverPolygon || miniTerrain.riverPolygon.length < 3) &&
            (miniTerrain.riverPath || []).length > 1
        ) {
            const pts = miniTerrain.riverPath.map((p) => this.point(p.x, p.y));
            c.lineCap = 'round';
            c.strokeStyle = '#326d84';
            c.lineWidth = Math.max(
                2,
                ((miniTerrain.riverHalfWidth || 80) / this.renderer.world.width) * w * 2,
            );
            c.beginPath();
            c.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
            c.stroke();
        }
        TerrainPresentation.drawMini(
            c,
            s.mapDescriptor,
            (p) => this.point(p.x, p.y),
            w / this.renderer.world.width,
        );
        // 현재 맵 descriptor의 실제 lane을 표시한다.
        const miniLanePoints = s.mapDescriptor?.laneControlPoints || LANE_CONTROL_POINTS;
        for (const lane of s.mapDescriptor?.terrain?.roads?.length
            ? []
            : [
                  { id: 'top', color: '#72b8f477' },
                  { id: 'mid', color: '#ead36e77' },
                  { id: 'bot', color: '#8bd57b77' },
              ]) {
            const pts = miniLanePoints[lane.id].map((p) => this.point(p.x, p.y));
            if (pts.length < 2) continue;
            c.strokeStyle = lane.color;
            c.lineWidth = Math.max(1, w * 0.014);
            c.beginPath();
            c.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
            c.stroke();
        }

        // 스타크래프트식 미니맵 가시성:
        // 먼저 지형 바탕에 현재 전장 시야 Fog를 적용해 "지금 확보한 시야"를 밝게 구분한다.
        // 알려진 전략 지점은 그 위에 다시 그려 Fog 밖에서도 위치 자체는 계속 읽을 수 있게 한다.
        this.drawFog();

        // TOP / MID / BOT 점령지는 항상 전략 정보로 표시.
        for (const cp of s.capturePoints || []) {
            if (cp.fixed) continue;
            const p = this.point(cp.x, cp.y);
            const relation = r.factionRelation(cp.owner);
            const col =
                relation === 'friendly' ? '#4d93ff' : relation === 'enemy' ? '#ef5757' : '#c0cbb2';
            ResourceDisplay.drawDepositMarker(
                c,
                p[0],
                p[1],
                4.3,
                cp.resourceType,
                col,
                cp.owner == null && cp.enabled === false,
            );
        }

        // Local tutorial uses the same strategic positions already shown on the map.
        if (UiRuntimeState.value.screen === 'game' && BattleFtue.target) {
            const p = this.point(BattleFtue.target.x, BattleFtue.target.y);
            c.strokeStyle = '#ffe39a';
            c.lineWidth = 2;
            c.beginPath();
            c.arc(p[0], p[1], Math.max(6, w * 0.065), 0, Math.PI * 2);
            c.stroke();
        }

        // What is under warning pings its place: a ring that widens and fades, over the fog and the map.
        const pingPhase = (performance.now() / 700) % 1;
        for (const alert of mapAlerts(s, s.tps || ActiveSimulationTiming.tps())) {
            const p = this.point(alert.x, alert.y);
            c.strokeStyle = `rgba(255, 90, 90, ${1 - pingPhase})`;
            c.lineWidth = Math.max(2, w * 0.012);
            c.beginPath();
            c.arc(p[0], p[1], w * (0.025 + 0.06 * pingPhase), 0, Math.PI * 2);
            c.stroke();
            c.fillStyle = '#ff5a5a';
            c.beginPath();
            c.arc(p[0], p[1], w * 0.022, 0, Math.PI * 2);
            c.fill();
        }

        for (const m of LaunchPresentation.marks) {
            if (m.clock.expired) continue;
            const p = this.point(m.x, m.y),
                age = RangeUtil.clamp(m.clock.ageMs / LaunchRules.landingMarkMs, 0, 1);
            c.strokeStyle = `rgba(255,228,128,${1 - age})`;
            c.lineWidth = 2;
            c.beginPath();
            c.arc(p[0], p[1], 4 + 8 * age, 0, Math.PI * 2);
            c.stroke();
        }

        // 건물: 양쪽 메인 Base는 고정 전략 정보라 항상 표시.
        // 그 외 적 건물만 실제 현재 시야가 있을 때 표시한다.
        for (const b of s.buildings) {
            if (b.alive === false) continue;
            const own = r.isFriendlySide(b.side);
            const mainBase = BuildingDefinition.get(b.type)?.isMainBase,
                beacon = !own && BuildingDefinition.get(b.type)?.beacon;
            if (!own && !mainBase && !beacon && !r.visibleRaw(b.x, b.y)) continue;
            const p = this.point(b.x, b.y);
            if (beacon) {
                this.dot(p[0], p[1], 4.2, beacon.color);
                this.dot(p[0], p[1], 2.4, '#4a2066');
                continue;
            }
            if (own) {
                c.fillStyle = '#4c8fff';
            } else if (mainBase) {
                c.fillStyle = '#ef5757';
            } else {
                c.fillStyle = '#ef5757';
            }
            const size = mainBase ? 5 : BuildingDefinition.get(b.type)?.isOutpost ? 4 : 3;
            c.fillRect(p[0] - size / 2, p[1] - size / 2, size, size);
        }

        // The cannon the enemy is after now (CampaignDefense): a sight over its place.
        const target = s.assault?.cannons[s.assault.target];
        if (target) this.sight(target.x, target.y, w);

        // 유닛: 아군은 항상, 적은 실제 시야 안에서만.
        for (const u of s.units) {
            if (!u.alive) continue;
            const own = r.isFriendlySide(u.side);
            if (!own && u.rootsAs) {
                // A black potato rooting shows where it is, as its cannon will.
                const q = this.point(u.x, u.y);
                this.dot(q[0], q[1], 3.2, BuildingDefinition.get(u.rootsAs).beacon.color);
                this.dot(q[0], q[1], 1.8, '#4a2066');
                continue;
            }
            if (!own && !r.visibleRaw(u.x, u.y)) continue;
            const p = this.point(u.x, u.y);
            this.dot(p[0], p[1], 1.55, own ? '#64a1ff' : '#ff6666');
        }

        // 깃발
        const f = s.flags?.[r.mySide()];
        if (f) {
            const p = this.point(f.x, f.y);
            c.strokeStyle = f.forced ? '#ff9f2f' : '#ffe36d';
            c.lineWidth = 1.4;
            c.beginPath();
            c.moveTo(p[0] - 3, p[1]);
            c.lineTo(p[0] + 3, p[1]);
            c.moveTo(p[0], p[1] - 3);
            c.lineTo(p[0], p[1] + 3);
            c.stroke();
        }

        // 현재 카메라 뷰포트. cameraLeft/Top 자체가 이미 사용자 시점 좌표다.
        c.strokeStyle = '#ffffff';
        c.lineWidth = Math.max(1, window.devicePixelRatio || 1);
        c.beginPath();
        const corners = [
            [0, 0],
            [r.canvas.width, 0],
            [r.canvas.width, r.canvas.height],
            [0, r.canvas.height],
        ];
        for (let i = 0; i < corners.length; i++) {
            const a = corners[i],
                b = corners[(i + 1) % corners.length];
            for (let j = 0; j < 4; j++) {
                const t = j / 4,
                    p = r.surfaceAtScreen(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
                const q = this.point(
                    RangeUtil.clamp(p.x, 0, r.world.width),
                    RangeUtil.clamp(p.z, 0, r.world.height),
                );
                if (!i && !j) c.moveTo(...q);
                else c.lineTo(...q);
            }
        }
        c.closePath();
        c.stroke();
    }
}

const audioSystem = new AudioSystem();
const musicPlayer = new MusicPlayer(audioSystem);
// A page may sound only after the player touches it; the music starts from that first touch. A touch screen
// grants that on release (`pointerup`), a mouse already on press.
for (const type of ['pointerdown', 'pointerup', 'keydown'])
    document.addEventListener(
        type,
        () => {
            audioSystem.unlock();
            musicPlayer.sync();
        },
        { capture: true },
    );
document.addEventListener('visibilitychange', () => musicPlayer.sync());

/* =========================
   7. UI wiring
   ========================= */
class DomUtil {
    static byId(id) {
        return document.getElementById(id);
    }
}
class UiRegistry {
    static refs = {
        p2pHealth: DomUtil.byId('p2pHealth'),
        p2pHealthText: DomUtil.byId('p2pHealthText'),
        lobby: DomUtil.byId('lobby'),
        game: DomUtil.byId('gameScreen'),
        createDialog: DomUtil.byId('createDialog'),
        joinDialog: DomUtil.byId('joinDialog'),
        createClose: DomUtil.byId('createCloseBtn'),
        joinClose: DomUtil.byId('joinCloseBtn'),
        createStatus: DomUtil.byId('createStatus'),
        createRetry: DomUtil.byId('createRetryBtn'),
        joinConfirm: DomUtil.byId('joinConfirmBtn'),
        room: DomUtil.byId('roomInput'),
        codeArea: DomUtil.byId('hostCodeArea'),
        code: DomUtil.byId('hostCode'),
        joinError: DomUtil.byId('joinError'),
        canvas: DomUtil.byId('glCanvas'),
        minimapCanvas: DomUtil.byId('minimapCanvas'),
        result: DomUtil.byId('result'),
        resultTitle: DomUtil.byId('resultTitle'),
        resultText: DomUtil.byId('resultText'),
        rematch: DomUtil.byId('rematchBtn'),
    };
}

UiRegistry.refs.lockstepDebugPanel = DomUtil.byId('lockstepDebugPanel');
UiRegistry.refs.lockstepDebugCloseBtn = DomUtil.byId('lockstepDebugCloseBtn');
UiRegistry.refs.manualRecoveryBtn = DomUtil.byId('manualRecoveryBtn');
UiRegistry.refs.fullConnectionResetBtn = DomUtil.byId('fullConnectionResetBtn');
UiRegistry.refs.lockstepDebugResetBtn = DomUtil.byId('lockstepDebugResetBtn');
UiRegistry.refs.recoveryLogExportBtn = DomUtil.byId('recoveryLogExportBtn');
UiRegistry.refs.balanceTelemetryExportBtn = DomUtil.byId('balanceTelemetryExportBtn');
UiRegistry.refs.lockstepDebugSummary = DomUtil.byId('lockstepDebugSummary');
UiRegistry.refs.lockstepDebugVerdict = DomUtil.byId('lockstepDebugVerdict');
UiRegistry.refs.synctestRunBtn = DomUtil.byId('synctestRunBtn');
UiRegistry.refs.dbgSyncStatus = DomUtil.byId('dbgSyncStatus');
UiRegistry.refs.dbgSyncChecked = DomUtil.byId('dbgSyncChecked');
UiRegistry.refs.dbgSyncResimulated = DomUtil.byId('dbgSyncResimulated');
UiRegistry.refs.dbgSyncDistance = DomUtil.byId('dbgSyncDistance');
UiRegistry.refs.dbgSyncHash = DomUtil.byId('dbgSyncHash');
UiRegistry.refs.dbgSyncBytes = DomUtil.byId('dbgSyncBytes');
UiRegistry.refs.dbgSyncCost = DomUtil.byId('dbgSyncCost');
UiRegistry.refs.dbgSyncFailure = DomUtil.byId('dbgSyncFailure');
UiRegistry.refs.dbgCoreLatency = DomUtil.byId('dbgCoreLatency');
for (const id of [
    'dbgPerfInputDelay',
    'dbgPerfCommandConfirm',
    'dbgPerfCommandPending',
    'dbgPerfIceRtt',
    'dbgPerfEventLoop',
    'dbgPerfLongTask',
    'dbgPerfPulseGap',
    'dbgPerfPulse',
    'dbgPerfStateSave',
    'dbgPerfResimulation',
    'dbgPerfPresentation',
    'dbgPerfFrameInterval',
    'dbgPerfDeviceBegin',
    'dbgPerfRenderPasses',
    'dbgPerfRenderEffects',
    'dbgPerfRenderTail',
    'dbgPerfNavigation',
    'dbgPerfProjection',
    'dbgPerfDrawCalls',
    'performanceTimingExportBtn',
])
    UiRegistry.refs[id] = DomUtil.byId(id);
UiRegistry.refs.dbgCorePacing = DomUtil.byId('dbgCorePacing');
UiRegistry.refs.dbgCorePrediction = DomUtil.byId('dbgCorePrediction');
UiRegistry.refs.dbgCoreHistory = DomUtil.byId('dbgCoreHistory');
UiRegistry.refs.dbgCoreStatus = DomUtil.byId('dbgCoreStatus');
UiRegistry.refs.dbgCoreRollback = DomUtil.byId('dbgCoreRollback');
UiRegistry.refs.dbgCoreRecovery = DomUtil.byId('dbgCoreRecovery');
UiRegistry.refs.dbgCoreBytes = DomUtil.byId('dbgCoreBytes');
UiRegistry.refs.dbgPerfStep = DomUtil.byId('dbgPerfStep');
UiRegistry.refs.dbgPerfPeerStep = DomUtil.byId('dbgPerfPeerStep');
UiRegistry.refs.dbgPerfCore = DomUtil.byId('dbgPerfCore');
UiRegistry.refs.dbgPerfCombat = DomUtil.byId('dbgPerfCombat');
UiRegistry.refs.dbgPerfTail = DomUtil.byId('dbgPerfTail');
UiRegistry.refs.dbgPerfSnapshot = DomUtil.byId('dbgPerfSnapshot');
UiRegistry.refs.dbgPerfEntities = DomUtil.byId('dbgPerfEntities');
UiRegistry.refs.dbgPerfSpatial = DomUtil.byId('dbgPerfSpatial');
UiRegistry.refs.dbgPerfTarget = DomUtil.byId('dbgPerfTarget');
UiRegistry.refs.dbgPerfCollision = DomUtil.byId('dbgPerfCollision');
UiRegistry.refs.dbgPerfRender = DomUtil.byId('dbgPerfRender');
UiRegistry.refs.dbgPerfAllowanceLabel = DomUtil.byId('dbgPerfAllowanceLabel');
UiRegistry.refs.dbgPerfAllowance = DomUtil.byId('dbgPerfAllowance');
UiRegistry.refs.dbgPerfUsedLabel = DomUtil.byId('dbgPerfUsedLabel');
UiRegistry.refs.dbgPerfUsed = DomUtil.byId('dbgPerfUsed');
UiRegistry.refs.dbgPerfBudgetLabel = DomUtil.byId('dbgPerfBudgetLabel');
UiRegistry.refs.dbgPerfBudget = DomUtil.byId('dbgPerfBudget');
UiRegistry.refs.dbgPerfCollisionCore = DomUtil.byId('dbgPerfCollisionCore');
UiRegistry.refs.dbgPerfCombatSplit = DomUtil.byId('dbgPerfCombatSplit');
UiRegistry.refs.dbgEndurancePeaks = DomUtil.byId('dbgEndurancePeaks');
UiRegistry.refs.dbgBalanceTime = DomUtil.byId('dbgBalanceTime');
UiRegistry.refs.dbgBalanceCombat = DomUtil.byId('dbgBalanceCombat');
UiRegistry.refs.dbgBalanceCapture = DomUtil.byId('dbgBalanceCapture');
UiRegistry.refs.dbgBalanceArmy = DomUtil.byId('dbgBalanceArmy');
UiRegistry.refs.dbgBalanceLosses = DomUtil.byId('dbgBalanceLosses');

UiRegistry.refs.gameStartBtn = DomUtil.byId('gameStartBtn');
UiRegistry.refs.singleStatus = DomUtil.byId('singleStatus');

UiRegistry.refs.installPwaBtn = DomUtil.byId('installPwaBtn');
UiRegistry.refs.installPwaMeta = DomUtil.byId('installPwaMeta');
UiRegistry.refs.installGuideBtn = DomUtil.byId('installGuideBtn');
UiRegistry.refs.installGuideModal = DomUtil.byId('installGuideModal');
UiRegistry.refs.installGuideBackdrop = DomUtil.byId('installGuideBackdrop');
UiRegistry.refs.installGuideCloseBtn = DomUtil.byId('installGuideCloseBtn');
UiRegistry.refs.installGuideDoneBtn = DomUtil.byId('installGuideDoneBtn');
UiRegistry.refs.bootGate = DomUtil.byId('bootGate');
UiRegistry.refs.bootTitle = DomUtil.byId('bootTitle');
UiRegistry.refs.bootStatus = DomUtil.byId('bootStatus');
UiRegistry.refs.bootProgressBar = DomUtil.byId('bootProgressBar');
UiRegistry.refs.bootBuild = DomUtil.byId('bootBuild');

UiRegistry.refs.replayOpenBtn = DomUtil.byId('replayOpenBtn');
UiRegistry.refs.replayFileInput = DomUtil.byId('replayFileInput');
UiRegistry.refs.replayWatchBtn = DomUtil.byId('replayWatchBtn');
UiRegistry.refs.replaySaveBtn = DomUtil.byId('replaySaveBtn');
UiRegistry.refs.replayDock = DomUtil.byId('replayDock');
UiRegistry.refs.replayPlayPauseBtn = DomUtil.byId('replayPlayPauseBtn');
UiRegistry.refs.replayStepBackBtn = DomUtil.byId('replayStepBackBtn');
UiRegistry.refs.replayStepForwardBtn = DomUtil.byId('replayStepForwardBtn');
UiRegistry.refs.replayStepBack30Btn = DomUtil.byId('replayStepBack30Btn');
UiRegistry.refs.replayStepForward30Btn = DomUtil.byId('replayStepForward30Btn');
UiRegistry.refs.replayTimeline = DomUtil.byId('replayTimeline');
UiRegistry.refs.replayTime = DomUtil.byId('replayTime');
UiRegistry.refs.replayTimeInput = DomUtil.byId('replayTimeInput');
UiRegistry.refs.replayTimeGoBtn = DomUtil.byId('replayTimeGoBtn');
UiRegistry.refs.replaySpeed = DomUtil.byId('replaySpeed');
UiRegistry.refs.replayExitBtn = DomUtil.byId('replayExitBtn');
UiRegistry.refs.replayHostViewBtn = DomUtil.byId('replayHostViewBtn');
UiRegistry.refs.replayGuestViewBtn = DomUtil.byId('replayGuestViewBtn');
UiRegistry.refs.replayAllViewBtn = DomUtil.byId('replayAllViewBtn');
UiRegistry.refs.replayHostOrientationBtn = DomUtil.byId('replayHostOrientationBtn');
UiRegistry.refs.replayGuestOrientationBtn = DomUtil.byId('replayGuestOrientationBtn');
UiRegistry.refs.replayZoomOutBtn = DomUtil.byId('replayZoomOutBtn');
UiRegistry.refs.replayZoomInBtn = DomUtil.byId('replayZoomInBtn');
UiRegistry.refs.replayZoomValue = DomUtil.byId('replayZoomValue');
UiRegistry.refs.replayStats = DomUtil.byId('replayStats');
UiRegistry.refs.matchMenuBtnGame = DomUtil.byId('matchMenuBtnGame');
UiRegistry.refs.matchMenuModal = DomUtil.byId('matchMenuModal');
UiRegistry.refs.matchMenuBackdrop = DomUtil.byId('matchMenuBackdrop');
UiRegistry.refs.matchMenuCloseBtn = DomUtil.byId('matchMenuCloseBtn');
UiRegistry.refs.matchMenuContinueBtn = DomUtil.byId('matchMenuContinueBtn');
UiRegistry.refs.matchMenuReplaySaveBtn = DomUtil.byId('matchMenuReplaySaveBtn');
UiRegistry.refs.matchMenuHelpBtn = DomUtil.byId('matchMenuHelpBtn');
UiRegistry.refs.matchMenuSurrenderBtn = DomUtil.byId('matchMenuSurrenderBtn');
UiRegistry.refs.matchMenuLeaveBtn = DomUtil.byId('matchMenuLeaveBtn');
UiRegistry.refs.matchMenuWarning = DomUtil.byId('matchMenuWarning');
UiRegistry.refs.disconnectGate = DomUtil.byId('disconnectGate');
UiRegistry.refs.disconnectGateTitle = DomUtil.byId('disconnectGateTitle');
UiRegistry.refs.disconnectGateCount = DomUtil.byId('disconnectGateCount');
UiRegistry.refs.disconnectGateCopy = DomUtil.byId('disconnectGateCopy');
UiRegistry.refs.disconnectGateActions = DomUtil.byId('disconnectGateActions');
UiRegistry.refs.disconnectReconnectBtn = DomUtil.byId('disconnectReconnectBtn');
UiRegistry.refs.disconnectSurrenderBtn = DomUtil.byId('disconnectSurrenderBtn');

UiRegistry.refs.launchHand = DomUtil.byId('launchHand');
UiRegistry.refs.launchCards = DomUtil.byId('launchCards');
UiRegistry.refs.launchResources = DomUtil.byId('launchResources');
UiRegistry.refs.launchPopulationText = DomUtil.byId('launchPopulationText');
UiRegistry.refs.launchReachText = DomUtil.byId('launchReachText');
UiRegistry.refs.launchRangeBtn = DomUtil.byId('launchRangeBtn');
UiRegistry.refs.launchRangeText = DomUtil.byId('launchRangeText');
UiRegistry.refs.launchRangeCost = DomUtil.byId('launchRangeCost');
UiRegistry.refs.launchRangeStatus = DomUtil.byId('launchRangeStatus');
const compactHud = new CompactHud(DomUtil.byId('gameScreen'), () =>
    ActiveViewState.minimap?.draw(),
);
UiRegistry.refs.launchRangeBtn?.addEventListener('click', () => LaunchPresentation.upgradeRange());
UiRegistry.refs.launchCards?.addEventListener('click', (e) => {
    const button = e.target.closest('[data-launch-card]');
    if (button) LaunchPresentation.selectCard(button.dataset.launchCard);
});

const UI_RADIO = Object.freeze({
    screen: new Set(['lobby', 'game', 'replay', 'result']),
    modal: new Set(['none', 'create', 'join', 'match-menu', 'disconnect']),
    command: new Set(['closed', 'tree', 'building']),
});
// UI STATE CONTRACT:
// Radio: screen/modal/command.branch; Tree: command category/page + modalState phases;
// Checkbox: only independent options. DOM classes are derived output, never app-state input.
// Async/transient gesture/network booleans may remain local when simultaneous truth is valid.
class UiRuntimeState {
    static value = {
        screen: 'lobby',
        modal: 'none',
        modalState: { disconnect: 'hidden' },
        options: { minimapExpanded: false, lockstepDebugOpen: false },
        settings: { simulationTps: 10 },
    };
}

/* DOM write ownership contract:
   UiController is the sole generic visibility/screen/modal writer.
   Domain Presentation owners write their own content and domain-local visual state only.
   CSS owns layout/appearance, never application visibility; component display rules must
   not override the shared hidden state. */
class UiController {
    static setElementVisible(ref, visible) {
        if (!ref) return false;
        ref.classList.toggle('hidden', !visible);
        return !!visible;
    }
    static setUiRadio(group, value) {
        const allowed = UI_RADIO[group];
        if (!allowed?.has(value)) throw new Error(`Invalid UI ${group}: ${value}`);
        UiRuntimeState.value[group] = value;
        return value;
    }
    static setUiScreen(value) {
        UiController.setUiRadio('screen', value);
        if (value !== 'game') {
            CampaignPresentation.clearBattle();
            BattleFtue.clear();
        }
        UiController.renderUiState();
        LaunchScreens.syncScreen(value);
        musicPlayer.setScreen(value);
        return value;
    }
    static setUiModal(value) {
        const prev = UiRuntimeState.value.modal;
        UiController.setUiRadio('modal', value);
        if (prev === 'disconnect' && value !== 'disconnect')
            UiRuntimeState.value.modalState.disconnect = 'hidden';
        return value;
    }
    static openDialog(d) {
        if (typeof d.showModal === 'function') {
            if (!d.open) d.showModal();
        } else {
            d.setAttribute('open', '');
        }
    }
    static closeDialog(d) {
        if (typeof d.close === 'function' && d.open) d.close();
        else d.removeAttribute('open');
    }
    static syncModalState() {
        for (const [kind, key] of Object.entries(UI_MODAL_DIALOG_KEYS)) {
            const el = UiRegistry.refs[key],
                should = UiRuntimeState.value.modal === kind;
            if (!el) continue;
            if (should) {
                if (!el.open) UiController.openDialog(el);
            } else if (el.open) UiController.closeDialog(el);
        }
        UiRegistry.refs.matchMenuModal?.classList.toggle(
            'hidden',
            UiRuntimeState.value.modal !== 'match-menu',
        );
        UiRegistry.refs.disconnectGate?.classList.toggle(
            'hidden',
            UiRuntimeState.value.modal !== 'disconnect',
        );
    }
    static openUiModal(kind) {
        UiController.setUiModal(kind);
        UiController.syncModalState();
        return kind;
    }
    static closeUiModal(kind = UiRuntimeState.value.modal) {
        if (UiRuntimeState.value.modal !== kind) return false;
        UiController.setUiModal('none');
        UiController.syncModalState();
        return true;
    }
    static setStartSimulationTps(value) {
        UiRuntimeState.value.settings.simulationTps = RangeUtil.clamp(
            Math.round(Number(value) || 10),
            10,
            30,
        );
    }
    static openJoinDialog() {
        if (MatchLifecycle.singleMatch || ActiveViewState.session?.sim) return false;
        MatchLifecycle.cancelOnlinePreparation();
        UiRegistry.refs.joinError.textContent = '';
        UiRegistry.refs.room.value = '';
        UiRegistry.refs.joinConfirm.disabled = false;
        UiRegistry.refs.joinConfirm.textContent = translate('참가하기');

        UiController.openUiModal('join');

        // 모바일에서는 다이얼로그를 연 직후 입력칸을 강제 focus하지 않는다.
        // 사용자가 입력칸을 탭했을 때 키보드가 열리는 일반적인 동작을 따른다.
    }
    static renderUiState() {
        const screen = UiRuntimeState.value.screen;
        UiRegistry.refs.lobby?.classList.toggle('hidden', screen !== 'lobby');
        // screen state maps 1:1 to sibling DOM screens.
        const gameShellVisible = screen === 'game' || screen === 'replay';
        UiRegistry.refs.game?.classList.toggle('hidden', !gameShellVisible);
        document.body.classList.toggle('playing', gameShellVisible);
        document.body.classList.toggle('replay-mode', screen === 'replay');
        compactHud.setLive(screen === 'game');
        document.body.classList.toggle('result-mode', screen === 'result');
        UiRegistry.refs.result?.classList.toggle('hidden', screen !== 'result');
        if (typeof UiController.syncModalState === 'function') UiController.syncModalState();
        UiRegistry.refs.lockstepDebugPanel?.classList.toggle(
            'hidden',
            !UiRuntimeState.value.options.lockstepDebugOpen,
        );
        UiRegistry.refs.p2pHealth?.setAttribute(
            'aria-expanded',
            UiRuntimeState.value.options.lockstepDebugOpen ? 'true' : 'false',
        );
    }
    static viewToAuth(x, y) {
        return ActiveViewState.role === 'guest'
            ? {
                  x: (ActiveViewState.renderer?.world || WorldContext.standard).width - x,
                  y: (ActiveViewState.renderer?.world || WorldContext.standard).height - y,
              }
            : { x, y };
    }
    static bindImmediateButton(btn, handler) {
        if (!btn) return;
        btn.addEventListener('click', (e) => {
            if (btn.disabled) return;
            e.preventDefault();
            handler(e);
        });
    }
}

window.addEventListener('resize', () =>
    requestAnimationFrame(() => ConnectionPresentation.positionP2PHealthNextToMenu()),
);
window.addEventListener('orientationchange', () =>
    setTimeout(() => ConnectionPresentation.positionP2PHealthNextToMenu(), 80),
);

class DebugFormatUtil {
    static formatDebugBytes(bytes) {
        const n = Number(bytes) || 0;
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / (1024 * 1024)).toFixed(2) + ' MB';
    }
}

class ConnectionPresentation {
    static showVersionMismatch(info, role) {
        const message = info.expectedVersion
            ? msg(
                  '게임 버전이 달라요. 내 v{0} / 상대 {1}. 양쪽 모두 같은 최신 게임으로 새로고침하세요.',
                  info.expectedVersion,
                  info.remoteVersion ?? translate('확인 불가'),
              )
            : translate(
                  String(
                      info.message ||
                          '게임 버전이 달라요. 양쪽 모두 새로고침해 같은 최신 게임을 사용하세요.',
                  ),
              );
        LogUtil.status(message);
        if (SinglePlayerModeUtil.isSinglePlayer()) {
            UiRegistry.refs.singleStatus.textContent = message;
            UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
            MatchLifecycle.stopSinglePlayer();
        } else if (role === 'host') {
            UiRegistry.refs.createStatus.textContent =
                message + translate(' · 현재 방은 참가 대기를 유지해요.');
        } else {
            UiRegistry.refs.joinError.textContent = message;
            MatchLifecycle.setJoinBusy(false);
        }
        LogUtil.log(message);
    }

    static lastP2PHealthInfo = null;
    static lastP2PHealthLocal = false;

    static openLockstepDebugPanel() {
        UiRuntimeState.value.options.lockstepDebugOpen = true;
        UiController.renderUiState();
        ConnectionPresentation.renderLockstepDebugPanel();
    }
    static closeLockstepDebugPanel() {
        UiRuntimeState.value.options.lockstepDebugOpen = false;
        UiController.renderUiState();
    }
    static renderP2PHealth(info, isLocal = false) {
        if (!info) return;
        const netcode = MatchLifecycle.activeSession?.()?.netcodeSession;
        if (netcode) {
            const state = {
                running: 'connected',
                resimulating: 'connected',
                synchronizing: 'unstable',
                recovering: 'unstable',
                interrupted: 'unstable',
                disconnected: 'disconnected',
                failed: 'fatal',
                closed: 'disconnected',
            }[netcode.status];
            info = {
                ...info,
                rtt: netcode.metrics.smoothedRTT,
                state: info.state === 'fatal' ? 'fatal' : state || info.state,
            };
        }
        ConnectionPresentation.lastP2PHealthInfo = info;
        ConnectionPresentation.lastP2PHealthLocal = !!isLocal;
        UiRegistry.refs.p2pHealth.classList.remove(
            'hidden',
            'connected',
            'unstable',
            'disconnected',
            'fatal',
        );
        const state = info.state || 'connected';
        UiRegistry.refs.p2pHealth.classList.add(state === 'fatal' ? 'disconnected' : state);
        if (state === 'fatal') UiRegistry.refs.p2pHealthText.textContent = translate('오류');
        else if (state === 'disconnected')
            UiRegistry.refs.p2pHealthText.textContent = translate('끊김');
        else if (state === 'unstable')
            UiRegistry.refs.p2pHealthText.textContent =
                info.rtt == null ? translate('불안정') : `⚠ ${Math.round(info.rtt)}ms`;
        else
            UiRegistry.refs.p2pHealthText.textContent =
                info.rtt == null ? (isLocal ? '● LOCAL' : '● P2P') : `● ${Math.round(info.rtt)}ms`;
        const active = MatchLifecycle.activeSession?.(),
            rp = ActiveViewState.renderer?.perfStats,
            detail = [];
        if (info.rtt != null) detail.push(`RTT ${Math.round(info.rtt)}ms`);
        if (active?.sim)
            detail.push(
                active.netcodeMode,
                `tick ${active.sim.tick}`,
                `${ActiveSimulationTiming.tps()} TPS`,
            );
        if (rp?.fps > 0) detail.push(`${Math.round(rp.fps)} FPS`);
        UiRegistry.refs.p2pHealth.title = detail.join(' · ') || translate('동기화 진단 열기');
        ConnectionPresentation.positionP2PHealthNextToMenu();
    }
    static renderLockstepDebugPanel() {
        if (!UiRuntimeState.value.options.lockstepDebugOpen) return;
        const active = MatchLifecycle.activeSession?.();

        if (!active?.netcodeSession) {
            for (const el of UiRegistry.refs.lockstepDebugPanel.querySelectorAll(
                '#performanceTimingPanel b',
            ))
                el.textContent = '-';
            UiRegistry.refs.lockstepDebugSummary.textContent = translate(
                '활성 경기에서 확정 입력을 검사할 수 있습니다.',
            );
            UiRegistry.refs.synctestRunBtn.disabled = true;
            return;
        }
        const core = active.netcodeSession,
            metrics = core.metrics,
            report = RallySynctestDiagnostics.report(active),
            sync = report?.metrics;
        const text = (id, value) => {
            UiRegistry.refs[id].textContent = value;
        };
        text('dbgSyncStatus', report?.status || translate('미실행'));
        text('dbgSyncChecked', sync ? String(sync.checkedTicks) : '-');
        text('dbgSyncResimulated', sync ? String(sync.resimulatedTicks) : '-');
        text('dbgSyncDistance', sync ? String(sync.checkDistance) : '-');
        text(
            'dbgSyncHash',
            sync?.stateHash != null ? sync.stateHash.toString(16).padStart(8, '0') : '-',
        );
        text('dbgSyncBytes', sync ? DebugFormatUtil.formatDebugBytes(sync.historyBytes) : '-');
        text('dbgSyncCost', sync ? Number(sync.totalCostMs).toFixed(2) + 'ms' : '-');
        const failure = sync?.failure;
        text(
            'dbgSyncFailure',
            failure?.code === 'determinism-mismatch'
                ? 'S[' +
                      failure.tick +
                      '] · byte ' +
                      failure.firstDifference +
                      ' · ' +
                      failure.expectedHash.toString(16).padStart(8, '0') +
                      ' / ' +
                      failure.actualHash.toString(16).padStart(8, '0')
                : translate(failure?.message || report?.error || '없음'),
        );
        text(
            'dbgCoreLatency',
            metrics.smoothedRTT.toFixed(2) + 'ms / ' + metrics.jitter.toFixed(2) + 'ms',
        );
        text('dbgCorePacing', metrics.holds + ' / ' + metrics.stalls + ' / ' + metrics.pace);
        text(
            'dbgCorePrediction',
            metrics.predictedTicks + ' / ' + metrics.lateInputRate.toFixed(4),
        );
        text(
            'dbgCoreHistory',
            DebugFormatUtil.formatDebugBytes(metrics.retainedSnapshotBytes) +
                ' / ' +
                metrics.stateHashComputations,
        );
        text('dbgCoreStatus', core.profile.mode + ' / ' + core.status + ' / ' + core.confirmedTick);
        text(
            'dbgCoreRollback',
            metrics.inputDelay + 't / ' + metrics.rollbacks + ' / ' + metrics.resimulatedTicks,
        );
        text(
            'dbgCoreRecovery',
            metrics.hashMismatches + ' / ' + metrics.recoveries + ' / ' + metrics.rejectedSnapshots,
        );
        text(
            'dbgCoreBytes',
            DebugFormatUtil.formatDebugBytes(metrics.sentBytes) +
                ' / ' +
                DebugFormatUtil.formatDebugBytes(metrics.receivedBytes),
        );
        UiRegistry.refs.synctestRunBtn.disabled =
            report?.status === 'running' || core.resimulating || active.disposed;
        const perf = active.sim?.perfStats || createLocalPerfStats();
        const fmtMs = (v) => `${(Number(v) || 0).toFixed(2)}ms`;
        const peerRole = active.role === 'host' ? 'guest' : 'host';
        const peerPerf = SinglePlayerModeUtil.isSinglePlayer()
            ? MatchLifecycle.singleMatch?.sessions?.[peerRole]?.sim?.perfStats
            : null;
        const avgCandidates = perf.spatialQueries
            ? perf.spatialCandidates / perf.spatialQueries
            : 0;
        UiRegistry.refs.dbgPerfStep.textContent = `${fmtMs(perf.lastStepMs)} / ${fmtMs(perf.ewmaStepMs)} / ${fmtMs(perf.maxStepMs)}`;
        UiRegistry.refs.dbgPerfPeerStep.textContent = peerPerf
            ? `${peerRole} ${fmtMs(peerPerf.lastStepMs)} / EWMA ${fmtMs(peerPerf.ewmaStepMs)}`
            : '-';
        UiRegistry.refs.dbgPerfCore.textContent = `${fmtMs(perf.indexMs)} / ${fmtMs(perf.worldMs)}`;
        UiRegistry.refs.dbgPerfCombat.textContent = `${fmtMs(perf.visionMs)} / ${fmtMs(perf.combatMs)}`;
        UiRegistry.refs.dbgPerfTail.textContent = `${fmtMs(perf.projectileMs)} / ${fmtMs(perf.collisionMs)} / ${fmtMs(perf.postMs)}`;
        UiRegistry.refs.dbgPerfSnapshot.textContent = perf.snapshotSamples
            ? `${fmtMs(perf.snapshotMs)} / ${fmtMs(perf.maxSnapshotMs)}`
            : translate('표본 수집 중');
        UiRegistry.refs.dbgPerfEntities.textContent = `${perf.aliveUnits || 0} / ${perf.combatUnits || 0} / ${perf.projectiles || 0}`;
        UiRegistry.refs.dbgPerfSpatial.textContent = `${perf.spatialQueries || 0} / ${perf.spatialCandidates || 0} (${avgCandidates.toFixed(1)})`;
        UiRegistry.refs.dbgPerfTarget.textContent = `target ${perf.targetQueries || 0} · reject ${perf.targetVisibilityRejects || 0} / vis ${perf.visibilityChecks || 0} · sideQ ${perf.sideSpatialQueries || 0}`;
        UiRegistry.refs.dbgPerfCombatSplit.textContent = `${fmtMs(perf.combatTargetPickMs)} / ${fmtMs(perf.combatOtherMs)} · ${perf.combatTargetPickCalls || 0} target calls`;
        UiRegistry.refs.dbgPerfCollision.textContent = `${perf.contactSurface || 0} / ${perf.contactPairs || 0} / ${perf.contactSkippedPairs || 0} / ${perf.contactGroups || 0} / ${perf.contactCasts || 0}`;
        UiRegistry.refs.dbgPerfCollisionCore.textContent = `${fmtMs(perf.collisionMs)} / ${fmtMs(perf.collisionSolveMs)} / ${fmtMs(perf.collisionOtherMs)} · ${perf.contactSoftMoves || 0} / ${perf.contactHardMoves || 0}`;
        const rp = ActiveViewState.renderer?.perfStats;
        UiRegistry.refs.dbgPerfRender.textContent = rp
            ? `${(rp.fps || 0).toFixed(1)} FPS / ${fmtMs(rp.ewmaFrameWorkMs)} (max ${fmtMs(rp.maxFrameWorkMs)})`
            : '-';
        const stats = active.performanceStats,
            t = stats.timings,
            m = PerformanceTelemetry.runtimeMonitor;
        const timing = (row) =>
            row?.samples
                ? `${fmtMs(row.currentMs)} / ${fmtMs(row.ewmaMs)} / ${fmtMs(row.maxMs)}`
                : translate('표본 수집 중');
        PerformanceTelemetry.sampleConnection(active);
        text(
            'dbgPerfInputDelay',
            `${metrics.inputDelay}t · ${fmtMs((metrics.inputDelay * 1000) / active.sim.tps)}`,
        );
        text(
            'dbgPerfCommandConfirm',
            t.commandConfirm?.samples ? timing(t.commandConfirm) : translate('입력 없음'),
        );
        const commandNow = performance.now();
        let pendingCommandMs = 0;
        for (const ticket of active.pendingNetcodeCommands.values())
            if (Number.isFinite(ticket.submittedAt))
                pendingCommandMs = Math.max(pendingCommandMs, commandNow - ticket.submittedAt);
        text(
            'dbgPerfCommandPending',
            msg('{0}개 · {1}', active.pendingNetcodeCommands.size, fmtMs(pendingCommandMs)),
        );
        const iceAge = stats.iceFetchedAt === null ? null : performance.now() - stats.iceFetchedAt;
        text(
            'dbgPerfIceRtt',
            !active.transport?.room?.peerConnection?.getStats
                ? translate('지원 안 됨')
                : stats.iceError
                  ? translate('조회 실패')
                  : stats.iceRttMs === null
                    ? translate('ICE RTT 표본 없음')
                    : msg('{0} · {1} 전 조회', fmtMs(stats.iceRttMs), fmtMs(iceAge)),
        );
        text(
            'dbgPerfEventLoop',
            timing(m?.timings.eventLoop) + (document.hidden ? translate(' · 백그라운드') : ''),
        );
        text(
            'dbgPerfLongTask',
            !m?.observer
                ? translate('지원 안 됨')
                : msg(
                      '{0}회 · 최근 {1} / 최대 {2}',
                      m.longTasks,
                      fmtMs(m.longTaskMs),
                      fmtMs(m.maxLongTaskMs),
                  ),
        );
        text('dbgPerfPulseGap', timing(t.pulseGap));
        text('dbgPerfPulse', timing(t.pulse));
        text('dbgPerfStateSave', timing(t.save));
        text(
            'dbgPerfResimulation',
            metrics.resimulatedTicks
                ? `${fmtMs(metrics.latestResimulationMs)} / ${fmtMs(metrics.resimulationCostMs)}`
                : translate('미실행'),
        );
        text(
            'dbgPerfPresentation',
            `Targets ${timing(t.renderTargets)} · UI ${timing(t.snapshotUi)}`,
        );
        text(
            'dbgPerfFrameInterval',
            rp
                ? `${fmtMs(rp.frameIntervalMs)} / ${fmtMs(rp.ewmaFrameIntervalMs)} / ${fmtMs(rp.maxFrameIntervalMs)}`
                : translate('표본 수집 중'),
        );
        const pass = (name) => rp?.passes?.[name],
            passMs = (name) => (pass(name) ? fmtMs(pass(name).ms) : '-'),
            begin = pass('device-begin');
        text(
            'dbgPerfDeviceBegin',
            begin
                ? `${fmtMs(begin.ms)} / ${fmtMs(begin.ewmaMs)} / ${fmtMs(begin.maxMs)}`
                : translate('표본 수집 중'),
        );
        text(
            'dbgPerfRenderPasses',
            `${passMs('prepare')} / ${passMs('ground')} / ${passMs('world')}`,
        );
        text(
            'dbgPerfRenderEffects',
            `${passMs('shadow')} / ${passMs('overlay')} / ${passMs('ui-fx')}`,
        );
        text(
            'dbgPerfRenderTail',
            `${passMs('camera-compose')} / ${passMs('minimap')} / ${rp ? fmtMs(rp.cpuDepthSortMs) : '-'}`,
        );
        const nav = active.sim.navigation?.metrics;
        text(
            'dbgPerfNavigation',
            nav ? `${nav.fieldsBuilt} / ${nav.localFields} / ${fmtMs(nav.fieldBuildMs)}` : '-',
        );
        text('dbgPerfProjection', nav ? `${nav.rayHits} / ${nav.nextCalls}` : '-');
        text(
            'dbgPerfDrawCalls',
            msg(
                '{0} / {1} · 전송 대기 {2}',
                rp?.drawCalls || 0,
                DebugFormatUtil.formatDebugBytes(rp?.bufferUploadBytes || 0),
                DebugFormatUtil.formatDebugBytes(active.transport?.netcodeBufferedAmount || 0),
            ),
        );
        const activeTps = ActiveSimulationTiming.tps(),
            allowanceMs = 1000 / activeTps,
            isSingle = SinglePlayerModeUtil.isSinglePlayer();
        UiRegistry.refs.dbgPerfAllowanceLabel.textContent =
            activeTps + translate(' TPS 틱 허용시간');
        UiRegistry.refs.dbgPerfAllowance.textContent = fmtMs(allowanceMs);
        UiRegistry.refs.dbgPerfUsedLabel.textContent = isSingle
            ? translate('사용시간 · 싱글 두 세션 step EWMA')
            : translate('사용시간 · 현재 세션 step EWMA');
        const sampled = perf.stepSamples > 0 && (!isSingle || peerPerf?.stepSamples > 0);
        if (!sampled) {
            UiRegistry.refs.dbgPerfUsed.textContent = UiRegistry.refs.dbgPerfBudget.textContent =
                translate('표본 수집 중');
        } else {
            const usedMs = perf.ewmaStepMs + (isSingle ? peerPerf.ewmaStepMs : 0),
                remainingMs = Math.max(0, allowanceMs - usedMs),
                overrunMs = Math.max(0, usedMs - allowanceMs);
            UiRegistry.refs.dbgPerfUsed.textContent =
                fmtMs(usedMs) +
                ' · ' +
                ((usedMs / allowanceMs) * 100).toFixed(1) +
                translate('% 사용');
            UiRegistry.refs.dbgPerfBudget.textContent =
                fmtMs(remainingMs) +
                ' · ' +
                ((remainingMs / allowanceMs) * 100).toFixed(1) +
                translate('% 남음') +
                (overrunMs > 0 ? ' · ' + fmtMs(overrunMs) + translate(' 초과') : '');
        }
        UiRegistry.refs.dbgEndurancePeaks.textContent = `${perf.peakAliveUnits || 0} / ${perf.peakBuildings || 0} / ${perf.peakProjectiles || 0}`;

        const bs = active.sim?.balanceStats || createLocalBalanceStats();
        const formatTickTime = (t) =>
            t == null ? '-' : `${ActiveSimulationTiming.ticksToSeconds(t).toFixed(1)}s`;
        const pairTicks = (a) => `${formatTickTime(a?.[0])} / ${formatTickTime(a?.[1])}`;
        const avgArmy = [0, 1].map((side) => (bs.samples ? bs.armyTotal[side] / bs.samples : 0));
        UiRegistry.refs.dbgBalanceTime.textContent = `${formatTickTime(active.sim?.tick)} / ${bs.gameEndTick == null ? translate('진행 중') : `${formatTickTime(bs.gameEndTick)} · ${bs.winner || '-'}`}`;
        UiRegistry.refs.dbgBalanceCombat.textContent = formatTickTime(bs.firstCombatTick);
        UiRegistry.refs.dbgBalanceCapture.textContent = pairTicks(bs.firstCaptureTick);
        UiRegistry.refs.dbgBalanceArmy.textContent = `${bs.currentArmy[0]}/${avgArmy[0].toFixed(1)}/${bs.armyPeak[0]} · ${bs.currentArmy[1]}/${avgArmy[1].toFixed(1)}/${bs.armyPeak[1]}`;
        UiRegistry.refs.dbgBalanceLosses.textContent = `${bs.buildingLosses[0]}/${bs.outpostLosses[0]} · ${bs.buildingLosses[1]}/${bs.outpostLosses[1]}`;

        if (UiRegistry.refs.manualRecoveryBtn) {
            const recovering = !!(
                active.syncHold &&
                active.recoveryPhase &&
                active.recoveryPhase !== 'idle' &&
                active.recoveryPhase !== 'needs-manual'
            );

            // Recovery itself is restartable from zero with the same button.
            UiRegistry.refs.manualRecoveryBtn.disabled = !active.sim || active.simEnded;
            UiRegistry.refs.manualRecoveryBtn.textContent = recovering
                ? translate('복구 처음부터 다시 시작')
                : active.simpleRecoveryNeedsManual || active.recoveryPhase === 'needs-manual'
                  ? translate('복구 필요 · 입력 이력으로 재접속')
                  : translate('입력 이력으로 연결 복구');
        }

        if (UiRegistry.refs.fullConnectionResetBtn) {
            UiRegistry.refs.fullConnectionResetBtn.disabled = true;
            UiRegistry.refs.fullConnectionResetBtn.classList.add('hidden');
        }

        UiRegistry.refs.lockstepDebugSummary.textContent =
            translate('확정 입력 Synctest · ') +
            (sync ? 'S[0]~S[' + sync.tick + ']' : translate('미실행')) +
            ' · ' +
            core.profile.mode +
            ' · Core ' +
            core.status;
        UiRegistry.refs.lockstepDebugVerdict.className =
            'lockstep-debug-verdict ' +
            (report?.status === 'failed' ? 'bad' : report?.status === 'passed' ? 'ok' : 'warn');
        UiRegistry.refs.lockstepDebugVerdict.textContent =
            report?.status === 'passed'
                ? translate('검사한 입력 구간의 저장·복원·재실행 결과가 일치했습니다.')
                : report?.status === 'failed'
                  ? translate('Synctest가 실패했습니다. 위 라이브러리 실패 정보를 확인하세요.')
                  : report?.status === 'running'
                    ? translate('공통 Synctest 검사 중…')
                    : translate('Synctest를 실행하면 라이브러리가 측정한 결과를 표시합니다.');
    }
    static renderConnectionGate() {
        if (!UiRegistry.refs.disconnectGate || ReplayPresentation.replayPlayer) {
            ConnectionPresentation.setDisconnectPhase('hidden');
            if (UiRuntimeState.value.modal === 'disconnect')
                UiController.closeUiModal('disconnect');
            return;
        }
        const active = RecoveryTelemetry.localRecoverySession?.();
        if (!active || active.simEnded) {
            ConnectionPresentation.setDisconnectPhase('hidden');
            if (UiRuntimeState.value.modal === 'disconnect')
                UiController.closeUiModal('disconnect');
            return;
        }
        const now = Date.now();
        if (active.postRecoveryResumeAt > now) {
            UiController.openUiModal('disconnect');
            ConnectionPresentation.setDisconnectPhase('resuming');
            const n = Math.max(1, Math.ceil((active.postRecoveryResumeAt - now) / 1000));
            UiRegistry.refs.disconnectGateTitle.textContent = translate('연결 복구 완료');
            UiRegistry.refs.disconnectGateCount.textContent = String(n);
            UiRegistry.refs.disconnectGateCount.classList.add('resume');
            UiRegistry.refs.disconnectGateCopy.textContent = translate(
                '방장 상태 확인 완료 · 게임을 곧 재개해요.',
            );
            UiRegistry.refs.disconnectGateActions.classList.add('hidden');
            return;
        }
        if (active.disconnectGraceDeadlineAt > now) {
            UiController.openUiModal('disconnect');
            UiRegistry.refs.disconnectGateTitle.textContent = translate('상대와 연결이 끊겼어요');
            UiRegistry.refs.disconnectGateCount.textContent = GraceTimeFormatUtil.formatGraceTime(
                active.disconnectGraceDeadlineAt - now,
            );
            UiRegistry.refs.disconnectGateCount.classList.remove('resume');
            const recovering =
                active.recoveryPhase &&
                active.recoveryPhase !== 'idle' &&
                active.recoveryPhase !== 'needs-manual';
            ConnectionPresentation.setDisconnectPhase(recovering ? 'recovering' : 'grace');
            UiRegistry.refs.disconnectGateCopy.textContent = recovering
                ? translate('다시 접속해 방장 기준 상태를 복구하는 중이에요.')
                : translate('게임은 지금 정지돼 있어요. 제한시간 안에 다시 접속할 수 있어요.');
            UiRegistry.refs.disconnectGateActions.classList.remove('hidden');
            UiRegistry.refs.disconnectReconnectBtn.disabled = !!recovering;
            UiRegistry.refs.disconnectReconnectBtn.textContent = recovering
                ? translate('재접속 중…')
                : translate('재접속 시도');
            return;
        }
        ConnectionPresentation.setDisconnectPhase('hidden');
        if (UiRuntimeState.value.modal === 'disconnect') UiController.closeUiModal('disconnect');
    }
    static positionP2PHealthNextToMenu() {
        if (!UiRegistry.refs.p2pHealth) return;
        const inGame = UiRuntimeState.value.screen === 'game';
        const menu = UiRegistry.refs.matchMenuBtnGame;
        if (inGame && menu) {
            const r = menu.getBoundingClientRect();
            const badgeH = UiRegistry.refs.p2pHealth.offsetHeight || 34;
            UiRegistry.refs.p2pHealth.style.left = `${Math.round(r.right + 6)}px`;
            UiRegistry.refs.p2pHealth.style.top = `${Math.round(r.top + (r.height - badgeH) / 2)}px`;
            UiRegistry.refs.p2pHealth.classList.add('in-game-positioned');
        } else {
            UiRegistry.refs.p2pHealth.style.left = '';
            UiRegistry.refs.p2pHealth.style.top = '';
            UiRegistry.refs.p2pHealth.classList.remove('in-game-positioned');
        }
    }
    static hideP2PHealth() {
        UiRegistry.refs.p2pHealth.classList.add('hidden');
        UiRegistry.refs.p2pHealth.classList.remove(
            'connected',
            'unstable',
            'disconnected',
            'in-game-positioned',
        );
        UiRegistry.refs.p2pHealth.style.left = '';
        UiRegistry.refs.p2pHealth.style.top = '';
    }
    static requestFullConnectionResetFromUi() {
        return RecoveryTelemetry.requestManualRecovery();
    }
    static requestConnectionReconnect() {
        const active = RecoveryTelemetry.localRecoverySession?.();
        if (!active || active.simEnded) return false;
        if (active.sim) return RecoveryTelemetry.requestManualRecovery();
        const trans = active.transport;
        if (active.role === 'guest')
            return !!trans?.rebuildRecoveryGuest?.('pre-start-disconnect-reconnect');
        return !!trans?.prepareRecoveryHost?.('pre-start-disconnect-reconnect');
    }
    static setDisconnectPhase(phase) {
        if (!['hidden', 'grace', 'recovering', 'resuming'].includes(phase))
            throw new Error(`Invalid disconnect phase: ${phase}`);
        UiRuntimeState.value.modalState.disconnect = phase;
        return phase;
    }
    static runWhenNetworkReady(action, onWaiting) {
        if (typeof window.RallyNetcode?.createNostrSignaler === 'function') {
            NetworkModuleLoader.networkLoadState = 'ready';
            action();
            return;
        }
        NetworkModuleLoader.pendingPeerAction = action;
        if (NetworkModuleLoader.networkLoadState === 'error') {
            if (onWaiting)
                onWaiting(
                    translate(
                        NetworkModuleLoader.networkLoadError || '온라인 연결을 준비하지 못했어요.',
                    ),
                    true,
                );
            return;
        }
        if (onWaiting) onWaiting(translate('네트워크를 준비하고 있어요…'), false);
    }
}

UiRegistry.refs.p2pHealth?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!UiRuntimeState.value.options.lockstepDebugOpen)
        ConnectionPresentation.openLockstepDebugPanel();
    else ConnectionPresentation.closeLockstepDebugPanel();
});
UiRegistry.refs.p2pHealth?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!UiRuntimeState.value.options.lockstepDebugOpen)
            ConnectionPresentation.openLockstepDebugPanel();
        else ConnectionPresentation.closeLockstepDebugPanel();
    }
});
UiRegistry.refs.lockstepDebugCloseBtn?.addEventListener(
    'click',
    ConnectionPresentation.closeLockstepDebugPanel,
);
UiRegistry.refs.manualRecoveryBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    RecoveryTelemetry.requestManualRecovery();
});
UiRegistry.refs.fullConnectionResetBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    ConnectionPresentation.requestFullConnectionResetFromUi();
});

UiRegistry.refs.recoveryLogExportBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    RecoveryTelemetry.exportCorrectionFlightLog();
});
UiRegistry.refs.balanceTelemetryExportBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    PerformanceTelemetry.exportBalanceTelemetry();
});
UiRegistry.refs.synctestRunBtn?.addEventListener('click', () =>
    RallySynctestDiagnostics.request(MatchLifecycle.activeSession(), () =>
        ConnectionPresentation.renderLockstepDebugPanel(),
    ),
);
UiRegistry.refs.lockstepDebugResetBtn?.addEventListener('click', () => {
    RallySynctestDiagnostics.clear(MatchLifecycle.activeSession?.());
    ConnectionPresentation.renderLockstepDebugPanel();
});
UiRegistry.refs.performanceTimingExportBtn?.addEventListener('click', () =>
    PerformanceTelemetry.exportTimingTelemetry(),
);
setInterval(() => {
    if (UiRuntimeState.value.options.lockstepDebugOpen)
        ConnectionPresentation.renderLockstepDebugPanel();
}, 500);

class GraceTimeFormatUtil {
    static formatGraceTime(ms) {
        const sec = Math.max(0, Math.ceil(ms / 1000));
        return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    }
}

class ReplayPresentation {
    static replayPlayer = null;
    static replayLoadedData = null;
    static replayTimelineDragging = false;
    static replayTimelineResumePlaying = null;
    static timeline = new RallyGamekit.ReplayTimeline({
        read: () => ({
            tick: ReplayPresentation.replayPlayer?.sim?.tick || 0,
            firstTick: 0,
            lastTick: ReplayPresentation.replayPlayer?.endTick || 0,
            playing: !!ReplayPresentation.replayPlayer?.playing,
        }),
        seek: (tick) => ReplayPresentation.replayPlayer?.seek(tick),
        setPlaying: (value) => ReplayPresentation.replayPlayer?.setPlaying(value),
    });

    static formatReplayTime(tick) {
        const sec = Math.max(0, Math.floor((Number(tick) || 0) / ActiveSimulationTiming.tps()));
        const m = Math.floor(sec / 60),
            s = sec % 60;
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    static replaySourceSession() {
        if (ReplayPresentation.replayPlayer) return null;
        const active = ActiveViewState.session;
        if (active?.replayRecorder?.result) return active;
        if (SinglePlayerModeUtil.isSinglePlayer()) {
            if (MatchLifecycle.singleMatch?.sessions?.host?.replayRecorder?.result)
                return MatchLifecycle.singleMatch.sessions.host;
            if (MatchLifecycle.singleMatch?.sessions?.guest?.replayRecorder?.result)
                return MatchLifecycle.singleMatch.sessions.guest;
        }
        return active?.replayRecorder ? active : null;
    }
    static currentReplayPayload() {
        const sess = ReplayPresentation.replaySourceSession();
        if (!sess?.replayRecorder) return null;
        if (!sess.replayRecorder.result && sess.simEnded)
            sess.replayRecorder.finalize(
                sess.matchResult?.winner || null,
                sess.sim,
                sess.matchResult?.reason || 'base-destroyed',
            );
        if (!sess.replayRecorder.result && sess.sim)
            sess.replayRecorder.captureCheckpoint(sess.sim, true);
        const payload = sess.replayRecorder.payload(sess.simEnded ? null : sess.sim);
        const saverRole = SinglePlayerModeUtil.isSinglePlayer()
            ? MatchLifecycle.singleMatch?.humanRole || ActiveViewState.role || 'host'
            : ActiveViewState.role || sess.role || 'host';
        payload.savedByRole = saverRole === 'guest' ? 'guest' : 'host';
        payload.defaultOrientationRole = payload.savedByRole;
        return payload;
    }
    static downloadReplay(payload) {
        if (!payload) return false;
        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        const url = URL.createObjectURL(blob),
            a = document.createElement('a');
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        a.href = url;
        a.download = `ssalkongpang-replay-${stamp}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        const state = payload.result?.reason === 'in-progress' ? ' · 진행 중 저장본' : '';
        LogUtil.log(
            `리플레이 저장 · ${payload.commands?.length || 0}개 명령 · ${payload.checkpoints?.length || 0}개 체크포인트${state}`,
        );
        return true;
    }
    static replayStatsHtml(snapshot, sim) {
        if (!snapshot || !sim) return '';
        const card = (side) => {
            const army = (snapshot.units || []).filter((u) => u.alive && u.side === side).length;
            const buildings = (snapshot.buildings || []).filter(
                (b) => b.alive !== false && b.side === side,
            ).length;
            const captures = (snapshot.capturePoints || []).filter(
                (cp) => cp.owner === side,
            ).length;
            return `<div class="replay-side-card ${side === 0 ? 'host' : 'guest'}"><div class="replay-side-name">${side === 0 ? 'HOST' : 'GUEST'}</div><div class="replay-side-line"><span>◆ ${translate('자원')}</span><b>${Math.floor(snapshot.wallet?.[side] || 0)}</b></div><div class="replay-side-line"><span>⚔ ${translate('병력')}</span><b>${army}</b></div><div class="replay-side-line"><span>⌂ ${translate('건물 · 거점')}</span><b>${buildings} · ${captures}</b></div></div>`;
        };
        return `<div class="replay-stats-title">${translate('REPLAY · 양측 현황')}</div><div class="replay-stats-grid">${card(0)}${card(1)}</div>`;
    }
    static applyReplayPerspective({ preserveCenter = false } = {}) {
        if (!ReplayPresentation.replayPlayer || !ActiveViewState.renderer) return;
        const viewMode = ReplayPresentation.replayPlayer.viewMode,
            orientation =
                ReplayPresentation.replayPlayer.orientationRole === 'guest' ? 'guest' : 'host';
        const oldOrientation = ActiveViewState.renderer.orientationRole();
        const oldW = ActiveViewState.renderer.viewWorldW(),
            oldH = ActiveViewState.renderer.viewWorldH();
        let oldCenterX = ActiveViewState.renderer.cameraLeft + oldW / 2,
            oldCenterY = ActiveViewState.renderer.cameraTop + oldH / 2;
        if (preserveCenter && oldOrientation !== orientation) {
            const renderer = ActiveViewState.renderer;
            const point = renderer.surfaceAtScreen(
                renderer.canvas.width / 2,
                renderer.canvas.height / 2,
            );
            oldCenterX = orientation === 'guest' ? renderer.world.width - point.x : point.x;
            const viewY = orientation === 'guest' ? renderer.world.height - point.z : point.z;
            oldCenterY = BattlefieldProjection.planarY(viewY, point.y);
        }
        ActiveViewState.role = orientation;
        ActiveViewState.renderer.role = orientation;
        ActiveViewState.renderer.replayOrientationRole = orientation;
        ActiveViewState.renderer.replayPerspectiveSide = ConnectionSideUtil.roleSide(orientation);
        ActiveViewState.renderer.replayVisionMode = viewMode === 'all' ? 'union' : viewMode;
        ActiveViewState.renderer.replayObserverAll = false;
        ActiveViewState.renderer.replayZoom = ReplayPresentation.replayPlayer.zoom || 1;
        if (preserveCenter) {
            const vw = ActiveViewState.renderer.viewWorldW(),
                vh = ActiveViewState.renderer.viewWorldH();
            ActiveViewState.renderer.cameraLeft = ActiveViewState.renderer.clampCameraLeft(
                oldCenterX - vw / 2,
            );
            ActiveViewState.renderer.cameraTop = ActiveViewState.renderer.clampCameraTop(
                oldCenterY - vh / 2,
            );
        }
        if (ActiveViewState.minimap) ActiveViewState.minimap.renderer = ActiveViewState.renderer;
        UiRegistry.refs.replayHostViewBtn?.classList.toggle('active', viewMode === 'host');
        UiRegistry.refs.replayGuestViewBtn?.classList.toggle('active', viewMode === 'guest');
        UiRegistry.refs.replayAllViewBtn?.classList.toggle('active', viewMode === 'all');
        UiRegistry.refs.replayHostOrientationBtn?.classList.toggle(
            'active',
            orientation === 'host',
        );
        UiRegistry.refs.replayGuestOrientationBtn?.classList.toggle(
            'active',
            orientation === 'guest',
        );
    }
    static applyReplayZoom(value) {
        if (!ReplayPresentation.replayPlayer || !ActiveViewState.renderer) return;

        // Replay zoom is camera presentation only. Transient gameplay/prediction
        // visuals must never be scaled or carried across replay zoom changes.
        ActiveViewState.renderer.selectedBuildingId = null;

        const oldW = ActiveViewState.renderer.viewWorldW(),
            oldH = ActiveViewState.renderer.viewWorldH();
        const centerX = ActiveViewState.renderer.cameraLeft + oldW / 2,
            centerY = ActiveViewState.renderer.cameraTop + oldH / 2;
        ActiveViewState.renderer.replayZoom = clampViewZoom(value);
        ReplayPresentation.centerReplayCamera(centerX, centerY);
    }
    static centerReplayCamera(x, y) {
        const renderer = ActiveViewState.renderer,
            vw = renderer.viewWorldW(),
            vh = renderer.viewWorldH();
        renderer.cameraLeft = renderer.clampCameraLeft(x - vw / 2);
        renderer.cameraTop = renderer.clampCameraTop(y - vh / 2);
        ActiveViewState.minimap?.draw();
    }
    static refreshReplayView() {
        const player = ReplayPresentation.replayPlayer,
            renderer = ActiveViewState.renderer,
            snapshot = renderer?.snapshot;
        if (!player || !renderer || !snapshot) return;
        ReplayPresentation.applyReplayPerspective();
        ActiveViewState.minimap?.set(renderer, snapshot);
        ActiveViewState.minimap?.draw();
        LaunchPresentation.render(
            { ...snapshot, events: [] },
            ConnectionSideUtil.roleSide(player.orientationRole),
        );
        if (UiRegistry.refs.replayStats)
            UiRegistry.refs.replayStats.innerHTML = ReplayPresentation.replayStatsHtml(
                snapshot,
                player.sim,
            );
        ReplayPresentation.syncReplayControls();
    }
    static renderReplaySnapshot(s, { snapTargets = false } = {}) {
        if (!ReplayPresentation.replayPlayer) return;
        if (snapTargets) ResourceDisplay.resetIncome(UiRegistry.refs.launchResources);
        UiController.setUiScreen('replay');
        ActiveViewState.snap = s;
        if (!ActiveViewState.renderer) {
            ActiveViewState.renderer = new GLRenderer(UiRegistry.refs.canvas);
        }
        if (!ActiveViewState.minimap)
            ActiveViewState.minimap = new MiniMap(UiRegistry.refs.minimapCanvas);
        ActiveViewState.renderer.onPresentationFrame = (frame) =>
            ReplayPresentation.replayPlayer?.presentFrame(frame);
        ActiveViewState.renderer.startLoop();
        ReplayPresentation.applyReplayPerspective();
        ActiveViewState.renderer.selectedBuildingId = null;
        ActiveViewState.renderer.setSnapshot(s, {
            liveTargets: false,
            snapTargets:
                snapTargets ||
                ActiveViewState.renderer.liveRenderTargets ||
                s.tick < (ActiveViewState.renderer.snapshot?.tick ?? 0),
        });
        ReplayPresentation.replayPlayer.flushPresentationEvents(s);
        ActiveViewState.minimap?.set(ActiveViewState.renderer, s);
        LaunchPresentation.render(
            s,
            ConnectionSideUtil.roleSide(ReplayPresentation.replayPlayer.orientationRole),
        );
        audioSystem.processSnapshot(s, ActiveViewState.renderer);
        UiRegistry.refs.replayDock?.classList.remove('hidden');
        UiRegistry.refs.replayStats?.classList.remove('hidden');
        if (UiRegistry.refs.replayStats)
            UiRegistry.refs.replayStats.innerHTML = ReplayPresentation.replayStatsHtml(
                s,
                ReplayPresentation.replayPlayer.sim,
            );
        LogUtil.status('리플레이 · 네트워크 시뮬레이션 없음');
        UiRegistry.refs.p2pHealth?.classList.add('hidden');
    }
    static syncReplayControls() {
        if (!ReplayPresentation.replayPlayer) return;
        const tick = ReplayPresentation.replayPlayer.sim?.tick || 0,
            end = ReplayPresentation.replayPlayer.endTick || 0;
        if (UiRegistry.refs.replayTimeline) {
            UiRegistry.refs.replayTimeline.max = String(
                Math.max(0.1, end / ActiveSimulationTiming.tps()),
            );
            if (!ReplayPresentation.replayTimelineDragging)
                UiRegistry.refs.replayTimeline.value = String(
                    RangeUtil.clamp(
                        tick / ActiveSimulationTiming.tps(),
                        0,
                        end / ActiveSimulationTiming.tps() || 0.1,
                    ),
                );
        }
        if (UiRegistry.refs.replayTime)
            UiRegistry.refs.replayTime.textContent = `${ReplayPresentation.formatReplayTime(tick)} / ${ReplayPresentation.formatReplayTime(end)}`;
        if (UiRegistry.refs.replayPlayPauseBtn)
            UiRegistry.refs.replayPlayPauseBtn.textContent = ReplayPresentation.replayPlayer.playing
                ? translate('⏸ 일시정지')
                : translate('▶ 재생');
        if (UiRegistry.refs.replaySpeed)
            UiRegistry.refs.replaySpeed.value = String(ReplayPresentation.replayPlayer.speed);
        if (UiRegistry.refs.replayZoomValue)
            UiRegistry.refs.replayZoomValue.textContent = formatViewZoom(
                ReplayPresentation.replayPlayer.zoom || 1,
            );
    }
    static replayImportFailureMessage(error) {
        const detail = String(error?.message || error || '');
        let reason = translate(
            '파일을 읽거나 검증하지 못했어요. JSON 형식과 필수 데이터가 올바른지 확인하세요.',
        );
        if (error instanceof SyntaxError || /json|unexpected token|unexpected end/i.test(detail))
            reason = translate('JSON으로 읽을 수 없어요. 파일이 잘렸거나 JSON 형식이 아니에요.');
        else if (/version|sim_version|버전/i.test(detail))
            reason = translate(
                '다른 게임 버전에서 저장한 리플레이예요. 현재 게임 버전과 맞는 파일을 선택하세요.',
            );
        else if (/checksum|check.?point|체크포인트|체크섬/i.test(detail))
            reason = translate('시작 데이터 검증에 실패했어요. 파일이 손상되었을 수 있어요.');
        else if (/protocol|쌀콩팡|형식/i.test(detail))
            reason = translate(
                '지원하지 않는 형식이에요. 쌀콩팡!에서 저장한 리플레이 JSON을 선택하세요.',
            );
        else if (/command|payload|초기 상태|리플레이 데이터|손상/i.test(detail))
            reason = translate('리플레이 데이터가 없거나 손상되었어요.');
        return msg('리플레이를 열지 못했어요. {0} 다른 파일을 골라 주세요.', reason);
    }
    static showReplayImportError(error) {
        const status = UiRegistry.refs.singleStatus;
        if (!status) return;
        status.textContent = '';
        status.dataset.tone = 'error';
        status.setAttribute('role', 'alert');
        status.setAttribute('aria-live', 'assertive');
        UiController.setElementVisible(status, true);
        status.textContent = this.replayImportFailureMessage(error);
    }
    static clearReplayImportError() {
        const status = UiRegistry.refs.singleStatus;
        if (!status) return;
        status.textContent = '';
        delete status.dataset.tone;
        status.removeAttribute('role');
        status.setAttribute('aria-live', 'polite');
        UiController.setElementVisible(status, false);
    }
    static startReplay(data, { onError = null } = {}) {
        let loadedData, player, snapshot;
        try {
            ReplayPolicy.validateReplayPayload(data);
            loadedData = CloneUtil.clone(data);
            player = new ReplayPlayer(loadedData);
            snapshot = player.sim.snapshot();
        } catch (e) {
            player?.stop();
            LogUtil.log(`⚠ 리플레이 열기 실패 · ${e.message || e}`);
            onError?.(e);
            return false;
        }
        MatchLifecycle.disposeMatches('replay-start');
        ReplayPresentation.replayPlayer?.stop();
        ReplayPresentation.replayLoadedData = loadedData;
        ReplayPresentation.replayPlayer = player;
        if (ActiveViewState.renderer) {
        }
        UiController.closeUiModal('create');
        UiController.closeUiModal('join');

        ReplayPresentation.renderReplaySnapshot(snapshot);
        ReplayPresentation.applyReplayPerspective();
        ReplayPresentation.syncReplayControls();
        ReplayPresentation.replayPlayer.start();
        LogUtil.log(
            `▶ 리플레이 시작 · ${ReplayPresentation.formatReplayTime(ReplayPresentation.replayPlayer.endTick)} · 명령 ${data.commands.length}개`,
        );
        return true;
    }
    static stopReplay() {
        ReplayPresentation.replayPlayer?.stop();
        ReplayPresentation.replayPlayer = null;
        ReplayPresentation.replayLoadedData = null;
        ActiveViewState.renderer?.endReplay();
        MatchLifecycle.leaveMatch();
        LaunchScreens.replace('');
    }
}

// The game screen has no log or status line; the last messages stay readable from the console for diagnostics.
class LogUtil {
    static last = '';
    static lastStatus = '';
    static log(t) {
        LogUtil.last = String(t);
    }
    static status(t) {
        LogUtil.lastStatus = String(t);
    }
}
class RoomCodeUtil {
    static randomCode() {
        return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    }
}
class SinglePlayerModeUtil {
    static isSinglePlayer() {
        return !!MatchLifecycle.singleMatch;
    }
}

class MatchLifecycle {
    static singleWorkerTimeoutMs = 30000;
    static singleStartTimeoutMs = 12000;
    static singleStart = { phase: 'idle' };
    static nextSingleStartPhase = Object.freeze({
        preparing: 'openingHost',
        openingHost: 'connecting',
        connecting: 'syncing',
        syncing: 'started',
    });

    static get singleMatch() {
        return this.singleStart.attempt ?? null;
    }

    static moveSingleStart(attempt, phase) {
        if (
            this.singleMatch !== attempt ||
            this.nextSingleStartPhase[this.singleStart.phase] !== phase
        )
            return false;
        this.singleStart = { phase, attempt };
        this.renderSingleStart();
        return true;
    }

    static armSingleStart(attempt, ms) {
        clearTimeout(attempt.startTimer);
        attempt.startTimer = setTimeout(
            () => this.failSinglePlayer(attempt, 'startup-timeout'),
            ms,
        );
    }

    static renderSingleStart() {
        const state = this.singleStart;
        const dialog = DomUtil.byId('singleStartDialog');
        const message = {
            preparing: translate('상대 AI를 준비하고 있어요.'),
            openingHost: translate('경기를 준비하고 있어요.'),
            connecting: translate('상대 AI를 연결하고 있어요.'),
            syncing: translate('전장을 불러오고 있어요.'),
            failed: state.message,
        }[state.phase];
        if (!message) {
            if (dialog.open) dialog.close();
            return;
        }
        DomUtil.byId('singleStartTitle').textContent =
            state.phase === 'failed'
                ? translate('경기를 시작하지 못했어요')
                : translate('경기 준비 중');
        DomUtil.byId('singleStartMessage').textContent = message;
        DomUtil.byId('singleStartRetry').hidden = state.phase !== 'failed';
        DomUtil.byId('singleStartCancel').textContent =
            state.phase === 'failed' ? translate('닫기') : translate('취소');
        if (!dialog.open) dialog.showModal();
        if (state.phase === 'failed') DomUtil.byId('singleStartRetry').focus();
    }

    static cancelSingleStart() {
        if (['idle', 'started'].includes(this.singleStart.phase)) return;
        this.disposeMatches('single-start-cancelled');
    }

    static retrySingleStart() {
        if (this.singleStart.phase !== 'failed') return;
        const { humanRole, stageId } = this.singleStart.intent;
        this.startSinglePlayerWebRTC(humanRole, stageId);
    }

    static completeSingleStart(attempt, snapshot, sess) {
        if (!sess.netcodeSession?.ready || !(snapshot.tick > 0)) return;
        if (this.moveSingleStart(attempt, 'started')) clearTimeout(attempt.startTimer);
    }

    static failSinglePlayer(attempt, error) {
        if (this.singleMatch !== attempt) return;
        const { phase } = this.singleStart,
            { intent } = attempt;
        const detail = error?.message || error?.type || String(error);
        LogUtil.status('싱글 경기 준비 실패 · ' + phase + ' · ' + detail);
        try {
            this.disposeMatches('single-start-failed');
        } catch (disposeError) {
            console.error('싱글 경기 정리 실패:', disposeError);
        }
        const message =
            phase === 'preparing'
                ? translate('상대 AI를 준비하지 못했어요. 같은 경기로 다시 시도할 수 있어요.')
                : translate('경기 연결을 완료하지 못했어요. 같은 경기로 다시 시도할 수 있어요.');
        this.singleStart = { phase: 'failed', intent, message };
        this.renderSingleStart();
    }
    static selectedCampaign = null;
    static campaignDifficulty = null;
    // The result screen whose sunshine line a pending save may still fill (presentMatchResult).
    static sunshineToken = null;

    static activeSession() {
        return ReplayPresentation.replayPlayer || ActiveViewState.session;
    }
    // A campaign stage plays the PvP map it names (`map`); without one the preset only carries the shared rules.
    static currentMatchConfig(stage = null) {
        return {
            presetId: stage
                ? (stage.map ?? 'standard')
                : PVP_MAP_POOL[Math.floor(Math.random() * PVP_MAP_POOL.length)],
            simulationTps: UiRuntimeState.value.settings.simulationTps,
            campaignStage: stage?.id ?? null,
            // The player is the host side; the match copies the list now, later saves do not reach it.
            campaignUpgrades: stage ? [roster.openUpgrades, []] : null,
            // How hard the stage's enemy plays (difficulty and region order), copied now like the upgrades.
            campaignPace: stage ? roster.paceFor(stage) : null,
        };
    }
    static createSession(role, transport, roomCode, config, deck, deckOptions) {
        const session = new GameSession(role, transport, roomCode, config, deck, deckOptions);
        session.onSimulationStarted = AppLifecycle.registerBackgroundSession;
        session.onSimulationStopped = AppLifecycle.unregisterBackgroundSession;
        session.onSimulationFatal = (info) => {
            const sim = session.sim;
            DiagnosticPresentation.presentFatalDiagnostic({
                kind: 'SSALKONGPANG_SIMULATION_FATAL',
                build: BUILD_META.id,
                buildMetadata: BUILD_META.snapshot(),
                at: info.at,
                source: info.source,
                role: info.role,
                remote: info.remote,
                tick: info.tick,
                localTick: info.localTick,
                runtimeSeq: info.runtimeSeq,
                checksum: info.checksum,
                localChecksum: info.localChecksum,
                tps: Number(sim?.tps) || ActiveSimulationTiming.tps(),
                units: sim?.units?.filter?.((u) => u?.alive !== false)?.length || 0,
                projectiles: sim?.projectiles?.filter?.((p) => p?.alive !== false)?.length || 0,
                message: info.message,
                stack: info.stack,
            });
        };
        return session;
    }
    static wireSessionForView(r, sess, trans, attempt = null, online = null) {
        const isCurrent = () =>
            !sess.disposed &&
            ActiveViewState.session === sess &&
            ActiveViewState.transport === trans;
        sess.presentationView = createPresentationView(
            sess,
            () => isCurrent() && ActiveViewState.renderer,
        );
        sess.onSnapshot = (state) => {
            if (!isCurrent()) return;
            if (online && !sess.sim.tick) return;
            online?.started();
            if (attempt && MatchLifecycle.singleStart.phase !== 'started') {
                MatchLifecycle.completeSingleStart(attempt, state, sess);
                if (MatchLifecycle.singleStart.phase !== 'started') return;
            }
            if (ActiveViewState.renderer)
                ActiveViewState.renderer.onPresentationFrame = (frame) => sess.presentFrame(frame);
            if (ActiveViewState.role === r) BattlePresentation.renderGame(state);
        };
        sess.onRenderTargets = (sim, snapNow = false) => {
            if (!isCurrent()) return;
            if (ActiveViewState.role === r && ActiveViewState.renderer)
                ActiveViewState.renderer.updatePresentationTargets(sim, !!snapNow);
        };
        sess.onLog = (text) => {
            if (isCurrent() && ActiveViewState.role === r) LogUtil.log(text);
        };
        sess.onNetworkHealth = (info) => {
            if (!isCurrent()) return;
            if (ActiveViewState.role !== r) return;
            ConnectionPresentation.renderP2PHealth(info, false);

            if (info?.state === 'fatal') {
                const fatal = info.simulationFatalInfo || {};
                LogUtil.status('시뮬레이션 오류로 일시 중단됨');
                if (SinglePlayerModeUtil.isSinglePlayer()) {
                    UiRegistry.refs.singleStatus.textContent = translate(
                        '진행 오류 · 안전을 위해 경기를 중단했어요.',
                    );
                    UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
                }
                LogUtil.log(
                    `⚠ 시뮬레이션 오류 · ${(fatal.role || r).toUpperCase()} tick ${fatal.localTick ?? fatal.tick ?? '-'} · ${fatal.message || 'unknown'}`,
                );
                return;
            }

            if (
                info?.state === 'connected' &&
                sess.sim &&
                !sess.syncHold &&
                sess.recoveryPhase === 'idle'
            ) {
                LogUtil.status(
                    SinglePlayerModeUtil.isSinglePlayer()
                        ? '싱글 · 공통 코어 재연결 완료 · 게임 재개'
                        : '공통 코어 재연결 완료 · 연결됨',
                );

                if (SinglePlayerModeUtil.isSinglePlayer()) {
                    UiRegistry.refs.singleStatus.textContent =
                        translate('다시 연결했어요. 이어서 해요.');
                    UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
                }
            }
        };
        // The match on screen is the one the metrics count (the AI's own session is not).
        const simulationStarted = sess.onSimulationStarted;
        sess.onSimulationStarted = (started) => {
            simulationStarted?.(started);
            if (!isCurrent()) return;
            const stageId = started.matchConfig?.campaignStage ?? null;
            usageMetrics?.matchStarted(started, {
                mode: stageId
                    ? 'campaign'
                    : SinglePlayerModeUtil.isSinglePlayer()
                      ? 'ai'
                      : 'friend',
                stageId,
            });
        };
        sess.onResult = (w, reason = 'base-destroyed') => {
            // Authoritative result must not depend on which role is currently displayed.
            if (isCurrent()) MatchLifecycle.presentMatchResult(w, reason, r);
            if (sess.leaveAfterResult)
                setTimeout(() => {
                    if (!isCurrent()) return;
                    MatchLifecycle.leaveMatch();
                    LaunchScreens.replace('');
                }, 0);
        };

        trans.onPeerReady = () => {
            if (!isCurrent() || online) return;
            if (ActiveViewState.role !== r) return;
            if (!attempt) {
                LogUtil.status('방 ' + ActiveViewState.roomCode + ' · 상대 대기');
                if (r === 'host') {
                    UiRegistry.refs.codeArea.classList.remove('hidden');
                    UiRegistry.refs.createStatus.textContent =
                        translate('방이 열렸어요. 상대 참가를 기다려요.');
                }
            }
        };
        let profileStarted = false;
        trans.onOpen = ({ reconnect } = {}) => {
            if (!isCurrent()) return;
            if (!attempt && !reconnect && !profileStarted) {
                profileStarted = true;
                online?.profilePending();
                void Promise.resolve()
                    .then(() => trans.exchangeProfile(rallyGuestProfile().get()))
                    .catch(() => null)
                    .then((peer) => {
                        if (!isCurrent()) return;
                        online?.profileReceived(peer);
                        const opponent = DomUtil.byId('matchOpponentName');
                        opponent.textContent = guestProfileLabel(peer, '상대');
                        DomUtil.byId('matchOpponentRow').hidden = false;
                    });
            }
            if (attempt) MatchLifecycle.moveSingleStart(attempt, 'syncing');
            // DataChannel open is only transport readiness. During recovery the match
            // is NOT "connected" until Host snapshot READY/RUN finishes.
            sess.localVisible = document.visibilityState === 'visible';
            sess.onTransportOpen();
            if (!isCurrent()) return;
            online?.syncing();

            if (ActiveViewState.role === r) {
                const recovering = !!(sess.sim && (sess.syncHold || sess.recoveryPhase !== 'idle'));

                LogUtil.status(
                    SinglePlayerModeUtil.isSinglePlayer()
                        ? recovering
                            ? '싱글 · 새 DataChannel 연결됨 · 공통 코어 입력 동기화 중'
                            : `싱글 · ${r.toUpperCase()} 테스트 · AI ${(MatchLifecycle.singleMatch?.botRole || 'guest').toUpperCase()} 연결됨`
                        : recovering
                          ? '새 DataChannel 연결됨 · 공통 코어 입력 동기화 중'
                          : '연결됨 · ' + ActiveViewState.roomCode,
                );

                MatchLifecycle.setJoinBusy(false);
                UiController.closeUiModal('create');
                UiController.closeUiModal('join');

                if (attempt && recovering) {
                    UiRegistry.refs.singleStatus.textContent =
                        translate('새 연결 완료 · 방장 게임 상태 복원 중');
                    UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
                }
            }

            AppLifecycle.requestScreenWakeLock();
        };
        if (online)
            trans.onOnlineExit = () => {
                if (isCurrent() && !sess.sim?.tick) online.peerLeft();
            };
        trans.onError = (e) => {
            if (!isCurrent()) return;
            if (e?.error) console.error('연결 오류 원인:', e.error);
            if (online && !sess.sim?.tick) {
                if (!e?.nonFatal || e.type === 'version-mismatch') online.failed();
                return;
            }
            if (attempt && MatchLifecycle.singleStart.phase !== 'started') {
                if (!e?.nonFatal) MatchLifecycle.failSinglePlayer(attempt, e);
                return;
            }
            if (e?.type === 'version-mismatch') {
                ConnectionPresentation.showVersionMismatch(e, r);
                return;
            }
            if (ActiveViewState.role === r) {
                const detail = e.message || e.type || '연결 오류';
                const message = translate(detail);
                LogUtil.status('연결 오류');
                if (SinglePlayerModeUtil.isSinglePlayer()) {
                    if (trans.everOpened) {
                        UiRegistry.refs.singleStatus.textContent =
                            translate('연결 복구 중 · ') + message;
                        UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
                    }
                } else if (r === 'host') {
                    UiRegistry.refs.createStatus.textContent =
                        translate('방 연결에 실패했어요: ') + message;
                    UiController.setElementVisible(UiRegistry.refs.createRetry, true);
                } else {
                    const friendly =
                        detail === 'signal-timeout' || detail === 'nostr-module-unavailable'
                            ? translate(
                                  '해당 방을 찾을 수 없어요. 방 코드와 방장이 아직 접속 중인지 확인해 주세요.',
                              )
                            : translate('연결에 실패했어요: ') + message;
                    UiRegistry.refs.joinError.textContent = friendly;
                    MatchLifecycle.setJoinBusy(false);
                }
            }
        };
        trans.onClose = (event) => {
            if (!isCurrent()) return;
            if (online && !sess.sim?.tick && !event?.recovering) {
                online.failed();
                return;
            }
            if (attempt && MatchLifecycle.singleStart.phase !== 'started') {
                if (!event?.recovering) MatchLifecycle.failSinglePlayer(attempt, event?.reason);
                return;
            }
            sess.onTransportClosed();
            if (ActiveViewState.role === r) {
                LogUtil.status(
                    SinglePlayerModeUtil.isSinglePlayer()
                        ? '싱글 · 연결 끊김 · 게임 정지 · 복구 버튼 필요'
                        : 'P2P 연결 끊김 · 게임 정지 · 복구 버튼 필요',
                );

                if (SinglePlayerModeUtil.isSinglePlayer()) {
                    UiRegistry.refs.singleStatus.textContent = translate(
                        '연결이 끊겼어요 · 복구 버튼으로 방장 기준 상태로 다시 연결해 주세요.',
                    );
                    UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
                }
            }
        };
    }
    static disposeMatches(reason = 'mode-change') {
        const attempt = this.singleMatch;
        const sessions = new Set(
            [ActiveViewState.session, ...Object.values(attempt?.sessions || {})].filter(Boolean),
        );
        // Invalidate the owner before closing transports or running disposal callbacks.
        this.singleStart = { phase: 'idle' };
        ActiveViewState.session = null;
        ActiveViewState.transport = null;
        ActiveViewState.snap = null;
        DomUtil.byId('matchOpponentName').textContent = '';
        DomUtil.byId('matchOpponentRow').hidden = true;
        clearTimeout(attempt?.startTimer);
        if (attempt) ActiveViewState.roomCode = '';
        this.renderSingleStart();
        attempt?.bot?.stop();
        const errors = [];
        for (const session of sessions) {
            try {
                session.dispose(reason);
            } catch (error) {
                errors.push(error);
            }
        }
        // A partially constructed attempt may still own a transport without a session.
        const owned = new Set([...sessions].map((session) => session.transport));
        for (const transport of Object.values(attempt?.transports || {}))
            if (!owned.has(transport)) transport.close();
        musicPlayer.setScreen(UiRuntimeState.value.screen);
        if (errors.length)
            throw new AggregateError(errors, '세션 종료 처리 중 오류가 발생했습니다.');
    }
    // Leaves a finished match for the menus without reloading the page: the sessions and the AI end and the lobby
    // shows, while the loaded sprites, GPU resources and sounds stay. Every way out of a match to a menu (next stage,
    // title, the AI rematch) goes through here; a new match starts from a clean state exactly as after `disposeMatches`.
    static leaveMatch() {
        MatchLifecycle.closeMatchMenu();
        MatchLifecycle.disposeMatches('leave-to-menu');
        MatchLifecycle.selectedCampaign = null;
        ActiveViewState.roomCode = '';
        // What the match left on the lobby: the connection status line and the connection health badge.
        ConnectionPresentation.hideP2PHealth();
        MatchLifecycle.cancelOnlinePreparation();
        UiRegistry.refs.singleStatus.textContent = '';
        UiController.setElementVisible(UiRegistry.refs.singleStatus, false);
        UiController.setUiScreen('lobby');
    }
    static setJoinBusy(busy) {
        this.joinBusy = !!busy;
        UiRegistry.refs.joinConfirm.disabled = this.joinBusy;
        UiRegistry.refs.joinConfirm.textContent = this.joinBusy
            ? translate('연결 중…')
            : translate('참가하기');
    }
    static cancelOnlinePreparation() {
        NetworkModuleLoader.pendingPeerAction = null;
        if (!this.singleMatch && !ActiveViewState.session?.sim) {
            this.disposeMatches('online-cancel');
            ActiveViewState.roomCode = '';
        }
        this.setJoinBusy(false);
        UiRegistry.refs.codeArea.classList.add('hidden');
        UiController.closeUiModal('create');
        UiController.closeUiModal('join');
    }
    static connect(r, c, deckMode = 'own', invite = null, online = null) {
        MatchLifecycle.disposeMatches('online-start');
        ConnectionPresentation.hideP2PHealth();
        ActiveViewState.role = r;
        ActiveViewState.roomCode = c;
        LogUtil.status('연결 중…');
        ActiveViewState.transport = new RoomTransport(r, c, { matchNamespace: invite?.namespace });
        const deck = online ? online.deck : DeckEditor.getDeck(),
            mode = deckMode === 'random' || !deck.length ? 'random' : 'own';
        ActiveViewState.session = MatchLifecycle.createSession(
            r,
            ActiveViewState.transport,
            c,
            r === 'host' ? MatchLifecycle.currentMatchConfig() : null,
            mode === 'random' ? undefined : deck,
            { deckMode: mode },
        );
        const session = ActiveViewState.session,
            transport = ActiveViewState.transport;
        if (online) {
            online.attach(session);
            session.startupGate = online.advance;
        }
        MatchLifecycle.wireSessionForView(r, session, transport, null, online);
        void transport.open().then((opened) => {
            if (!opened && ActiveViewState.session === session) online?.failed();
        });
    }
    static singleRoomToken() {
        return 'AI' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
    static stopSinglePlayer() {
        if (!this.singleMatch) return;
        MatchLifecycle.disposeMatches('single-stop');
    }
    static startSinglePlayerWebRTC(humanRole = 'guest', stageId = this.selectedCampaign) {
        if (this.singleMatch) return;
        const stage = campaignStage(stageId);
        if (stageId && (!stage || !campaignProgress.canStart(stage))) return;
        this.disposeMatches('single-start');

        humanRole = humanRole === 'host' ? 'host' : 'guest';
        const botRole = humanRole === 'host' ? 'guest' : 'host';
        const token = this.singleRoomToken();
        const attempt = {
            intent: { humanRole, stageId, route: location.hash },
            roomCode: token,
            humanRole,
            botRole,
            transports: {},
            sessions: {},
            bot: null,
        };
        this.singleStart = { phase: 'preparing', attempt };
        this.armSingleStart(attempt, this.singleWorkerTimeoutMs);
        this.selectedCampaign = stageId;
        if (stage) this.campaignDifficulty = roster.difficulty;
        ConnectionPresentation.hideP2PHealth();
        NetworkModuleLoader.pendingPeerAction = null;
        UiController.closeUiModal('create');
        UiController.closeUiModal('join');
        ActiveViewState.roomCode = token;
        ActiveViewState.role = humanRole;
        UiController.setUiScreen('lobby');
        musicPlayer.setScreen('game');
        this.renderSingleStart();

        try {
            this.connectSingleAttempt(attempt, stage);
        } catch (error) {
            this.failSinglePlayer(attempt, error);
        }
    }

    static connectSingleAttempt(attempt, stage) {
        const { roomCode: token, humanRole, botRole, transports, sessions } = attempt;
        transports.host = new RoomTransport('host', token, { signalMode: 'local' });
        transports.guest = new RoomTransport('guest', token, { signalMode: 'local' });
        const { host, guest } = transports;
        const humanTransport = transports[humanRole],
            botTransport = transports[botRole];
        const config = this.currentMatchConfig(stage);
        const configFor = (role) => (role === 'host' ? config : undefined);
        const humanSession = (sessions[humanRole] = this.createSession(
            humanRole,
            humanTransport,
            token,
            configFor(humanRole),
            stage ? CampaignDeck.deckOf(stage) : DeckEditor.getDeck(),
        ));
        const profile = stage ? null : soloBotProfileForSeed(GameSession.matchSeed(token));
        const botDeck = stage?.enemyDeck ?? profile?.deck;
        const botSession = (sessions[botRole] = CONFIG.single.botWorker
            ? new WorkerSessionProxy(
                  botRole,
                  botTransport,
                  token,
                  configFor(botRole),
                  botDeck,
                  profile?.id,
              )
            : this.createSession(botRole, botTransport, token, configFor(botRole), botDeck));
        if (botSession instanceof WorkerSessionProxy) {
            botSession.onFatal = (event) => {
                if (this.singleMatch !== attempt) return;
                if (event?.error) console.error('AI Worker 오류 원인:', event.error);
                if (this.singleStart.phase === 'started') {
                    LogUtil.status('AI Worker 오류 · 경기가 중단됨');
                    UiController.setUiScreen('lobby');
                }
                this.failSinglePlayer(attempt, event);
            };
        } else {
            attempt.bot = BotController.attach(botSession, botRole, profile?.id);
        }

        ActiveViewState.session = humanSession;
        ActiveViewState.transport = humanTransport;
        this.wireSessionForView(humanRole, humanSession, humanTransport, attempt);
        const showSimulationFatal = humanSession.onSimulationFatal;
        humanSession.onSimulationFatal = (info) => {
            if (this.singleMatch !== attempt) return;
            if (this.singleStart.phase === 'started') showSimulationFatal(info);
            else this.failSinglePlayer(attempt, info);
        };
        botTransport.onOpen = () => {
            if (this.singleMatch !== attempt) return;
            this.moveSingleStart(attempt, 'syncing');
            botSession.localVisible = document.visibilityState === 'visible';
            botSession.onTransportOpen();
            AppLifecycle.requestScreenWakeLock();
        };
        botTransport.onError = (event) => {
            if (this.singleMatch !== attempt) return;
            if (event?.error) console.error('AI 연결 오류 원인:', event.error);
            if (this.singleStart.phase !== 'started') {
                if (!event?.nonFatal) this.failSinglePlayer(attempt, event);
            } else if (event?.type === 'version-mismatch') {
                ConnectionPresentation.showVersionMismatch(event, botRole);
            } else {
                UiRegistry.refs.singleStatus.textContent =
                    translate('AI 연결 복구 필요 · ') +
                    translate(event?.type || event?.message || '연결 오류');
                UiController.setElementVisible(UiRegistry.refs.singleStatus, true);
            }
        };
        botTransport.onClose = (event) => {
            if (this.singleMatch !== attempt) return;
            if (this.singleStart.phase === 'started') botSession.onTransportClosed();
            else if (!event?.recovering) this.failSinglePlayer(attempt, event?.reason);
        };

        const open = (transport) => {
            void transport
                .open()
                .then((opened) => {
                    if (!opened && this.singleStart.phase !== 'started')
                        this.failSinglePlayer(attempt, 'room-open-failed');
                })
                .catch((error) => this.failSinglePlayer(attempt, error));
        };
        host.onPeerReady = () => {
            if (this.moveSingleStart(attempt, 'connecting')) open(guest);
        };
        const openHost = () => {
            if (this.moveSingleStart(attempt, 'openingHost')) {
                this.armSingleStart(attempt, this.singleStartTimeoutMs);
                open(host);
            }
        };
        if (botSession instanceof WorkerSessionProxy) {
            void botSession.ready.then((ready) => {
                if (ready) openHost();
            });
        } else openHost();
    }
    static beginCreateRoom(deckMode = this.onlineDeckMode ?? 'own') {
        if (this.singleMatch || ActiveViewState.session?.sim) return false;
        this.cancelOnlinePreparation();
        this.onlineDeckMode = deckMode;
        UiController.openUiModal('create');
        const c = RoomCodeUtil.randomCode();
        UiRegistry.refs.code.textContent = c;
        UiRegistry.refs.codeArea.classList.add('hidden');
        UiController.setElementVisible(UiRegistry.refs.createRetry, false);
        UiRegistry.refs.createStatus.textContent = translate('방을 준비하고 있어요…');

        ConnectionPresentation.runWhenNetworkReady(
            () => {
                NetworkModuleLoader.pendingPeerAction = null;
                UiRegistry.refs.createStatus.textContent = translate('방 코드를 확보하고 있어요…');
                MatchLifecycle.connect('host', c, deckMode);
            },
            (msg, failed) => {
                UiRegistry.refs.createStatus.textContent = msg;
                UiController.setElementVisible(UiRegistry.refs.createRetry, !!failed);
            },
        );
    }
    static submitJoinRoom(deckMode = this.onlineDeckMode ?? 'own') {
        if (this.joinBusy || this.singleMatch || ActiveViewState.session?.sim) return false;
        const c = UiRegistry.refs.room.value.replace(/\D/g, '').slice(0, 4);
        UiRegistry.refs.room.value = c;

        if (c.length !== 4) {
            UiRegistry.refs.joinError.textContent = translate('4자리 숫자 코드를 입력해 주세요.');
            return;
        }

        audioSystem.unlock();
        this.onlineDeckMode = deckMode;
        UiRegistry.refs.joinError.textContent = '';
        MatchLifecycle.setJoinBusy(true);

        ConnectionPresentation.runWhenNetworkReady(
            () => {
                NetworkModuleLoader.pendingPeerAction = null;
                MatchLifecycle.connect('guest', c, deckMode);
            },
            (msg, failed) => {
                if (failed) MatchLifecycle.setJoinBusy(false);
                UiRegistry.refs.joinError.textContent = msg;
                if (failed) NetworkModuleLoader.networkLoadError = msg;
            },
        );
    }
    static requestMatchSurrender({ leave = false } = {}) {
        const active =
            RecoveryTelemetry.localRecoverySession?.() || MatchLifecycle.activeSession?.();
        if (!active || active.simEnded) return false;
        const ok = window.confirm(
            leave
                ? translate('지금 나가면 패배예요. 나갈까요?')
                : translate('항복하면 패배 처리돼요. 항복할까요?'),
        );
        if (!ok) return false;
        if (!active.surrender()) return false;
        active.leaveAfterResult = !!leave;
        MatchLifecycle.closeMatchMenu();
        return true;
    }
    static startCampaignStage(stage) {
        if (!stage || !campaignProgress.canStart(stage)) return;
        if (UiRuntimeState.value.screen === 'result') this.leaveMatch();
        this.startSinglePlayerWebRTC('host', stage.id);
    }
    static presentMatchResult(winner, reason = 'base-destroyed', sourceRole = null) {
        const humanRole = SinglePlayerModeUtil.isSinglePlayer()
            ? MatchLifecycle.singleMatch?.humanRole || ActiveViewState.role
            : ActiveViewState.role;
        const viewRole = humanRole === 'host' ? 'host' : 'guest';
        MatchLifecycle.closeMatchMenu();
        if (UiRuntimeState.value.modal === 'disconnect') UiController.closeUiModal('disconnect');
        ConnectionPresentation.setDisconnectPhase('hidden');
        const draw = reason === 'draw' || !winner,
            mine = !draw && winner === viewRole;
        const disconnect =
            reason === 'disconnect-timeout' && ActiveViewState.transport?.matchNamespace;
        if (!draw) audioSystem.matchResult(mine);
        const stage = campaignStage(MatchLifecycle.selectedCampaign);
        const cleared = stage && mine && reason === 'base-destroyed';
        const next = cleared ? campaignProgress.nextAfter(stage) : null;
        // A new-campaign stage (`act`) records its result in the roster and shows the sunshine it paid. The side goal
        // comes from the confirmed end state (SideGoal, the snapshot's `sideGoal`). The debug unlock records nothing.
        const sunshineToken = (MatchLifecycle.sunshineToken = {});
        LaunchScreens.renderCampaignSunshine(null);
        if (cleared && stage.act && campaignProgress.records)
            void roster
                .recordClear(
                    clearRecord(stage, {
                        cleared: true,
                        sideGoal: ActiveViewState.snap?.sideGoal,
                        difficulty: MatchLifecycle.campaignDifficulty,
                    }),
                )
                .then((result) => {
                    if (MatchLifecycle.sunshineToken !== sunshineToken) return;
                    LaunchScreens.renderCampaignSunshine(result);
                    LaunchScreens.renderCampaignReward(result.granted[0] ?? null);
                });
        usageMetrics?.matchEnded(ActiveViewState.session, {
            result: disconnect ? 'abandoned' : draw ? 'draw' : mine ? 'win' : 'loss',
            reason,
            cleared: !!cleared,
        });
        // The story assumes the stage was won, so a loss shows no story.
        LaunchScreens.renderCampaignResult(next, cleared ? stage : null);
        UiRegistry.refs.resultTitle.textContent = disconnect
            ? translate('경기 종료 · 연결 끊김')
            : draw
              ? translate('무승부')
              : mine
                ? translate('승리')
                : translate('패배');
        if (reason === 'surrender')
            UiRegistry.refs.resultText.textContent = mine
                ? translate('상대가 항복했어요.')
                : translate('항복했어요.');
        else if (reason === 'disconnect-timeout')
            UiRegistry.refs.resultText.textContent = translate(
                '연결을 60초 안에 복구하지 못해 경기가 중단되었어요.',
            );
        else if (reason === 'draw')
            UiRegistry.refs.resultText.textContent = translate('양쪽 본진이 동시에 파괴되었어요.');
        else
            UiRegistry.refs.resultText.textContent = mine
                ? translate('적 본진을 파괴했어요.')
                : translate('내 본진이 파괴되었어요.');
        if (stage?.mission?.surviveMs && reason === 'base-destroyed') {
            const lost = ActiveViewState.snap?.campaignMission?.lostPoint,
                cannon = stage.mission.guard.cannons.find(({ point }) => point === lost);
            UiRegistry.refs.resultText.textContent = mine
                ? translate('제한 시간 동안 대포를 모두 지켰어요.')
                : cannon && lost !== CampaignDefense.BASE
                  ? msg('{0}가 무너졌어요.', translate(cannon.name))
                  : translate('내 본진이 파괴되었어요.');
        }
        if (cleared && !next && !stage.act)
            UiRegistry.refs.resultText.textContent = translate('캠페인을 모두 완료했어요.');
        const end = ActiveViewState.snap,
            stats = end?.launchStats,
            mySide = ConnectionSideUtil.roleSide(viewRole);
        if (stats)
            LaunchScreens.renderResult({
                durationMs: (1000 * end.tick) / (end.tps || ActiveSimulationTiming.tps()),
                launches: stats.launches[mySide],
                sent: stats.sent[mySide],
                kills: stats.kills[mySide],
                unitStats: end.unitResultStats?.[mySide],
                deck: end.decks?.[mySide] || [],
                partial: reason === 'disconnect-timeout',
            });
        else {
            DomUtil.byId('resultStats').replaceChildren();
            DomUtil.byId('resultByUnit').hidden = true;
        }
        const replayReady = !!ReplayPresentation.replaySourceSession()?.replayRecorder?.result;
        if (UiRegistry.refs.replaySaveBtn) UiRegistry.refs.replaySaveBtn.disabled = !replayReady;
        if (UiRegistry.refs.replayWatchBtn) UiRegistry.refs.replayWatchBtn.disabled = !replayReady;
        UiController.setUiScreen('result');
        UiRegistry.refs.result.scrollTop = 0;
        requestAnimationFrame(() => UiRegistry.refs.result?.focus?.({ preventScroll: true }));
    }
    static openMatchMenu() {
        if (ReplayPresentation.replayPlayer) {
            if (UiRegistry.refs.matchMenuReplaySaveBtn)
                UiRegistry.refs.matchMenuReplaySaveBtn.disabled = true;
            if (UiRegistry.refs.matchMenuSurrenderBtn)
                UiRegistry.refs.matchMenuSurrenderBtn.classList.add('hidden');
            if (UiRegistry.refs.matchMenuLeaveBtn) {
                UiRegistry.refs.matchMenuLeaveBtn.classList.remove('hidden');
                UiRegistry.refs.matchMenuLeaveBtn.textContent = translate('리플레이 종료');
            }
            if (UiRegistry.refs.matchMenuWarning)
                UiRegistry.refs.matchMenuWarning.textContent = translate(
                    '리플레이 재생은 경기 결과에 영향을 주지 않아요.',
                );
            UiController.openUiModal('match-menu');
            return;
        }
        UiRegistry.refs.matchMenuSurrenderBtn?.classList.remove('hidden');
        // A live launch match leaves only by surrender; the leave button is for ending a replay.
        UiRegistry.refs.matchMenuLeaveBtn?.classList.add('hidden');
        const active =
            RecoveryTelemetry.localRecoverySession?.() || MatchLifecycle.activeSession?.();
        if (!active || active.simEnded) return;
        const replayReady = !!active.replayRecorder;
        if (UiRegistry.refs.matchMenuReplaySaveBtn)
            UiRegistry.refs.matchMenuReplaySaveBtn.disabled = !replayReady;
        if (UiRegistry.refs.matchMenuWarning)
            UiRegistry.refs.matchMenuWarning.textContent = active.sim
                ? translate('진행 중인 경기에서 항복하거나 나가면 패배 처리돼요.')
                : translate('경기 준비 중에 항복하거나 나가도 패배 처리돼요.');
        UiController.openUiModal('match-menu');
    }
    static closeMatchMenu() {
        UiController.closeUiModal('match-menu');
    }
}

class AppLifecycle {
    static async requestScreenWakeLock() {
        if (document.visibilityState !== 'visible') return;
        if (!('wakeLock' in navigator)) return;

        try {
            if (AppLifecycle.screenWakeLock && !AppLifecycle.screenWakeLock.released) return;

            AppLifecycle.screenWakeLock = await navigator.wakeLock.request('screen');
            AppLifecycle.screenWakeLock.addEventListener('release', () => {
                AppLifecycle.screenWakeLock = null;
            });
        } catch {
            // 미지원/권한 거절 환경에서도 visibility freeze 프로토콜은 정상 동작한다.
            AppLifecycle.screenWakeLock = null;
        }
    }

    static pageHiddenAtWall = 0;

    static screenWakeLock = null;

    static backgroundTickWorker = null;
    static backgroundTickFallback = 0;

    static sessionsForVisibility() {
        if (SinglePlayerModeUtil.isSinglePlayer()) {
            return Object.values(MatchLifecycle.singleMatch.sessions || {});
        }
        return ActiveViewState.session ? [ActiveViewState.session] : [];
    }

    // `frame` comes from the match renderer's rAF (GLRenderer.loop): simloop observes input, runs
    // the due ticks and publishes before that frame draws. The ticker below only pulses.
    static pulseBackgroundSessions(now = performance.now(), options) {
        for (const sess of [...BACKGROUND_TICK_SESSIONS]) {
            try {
                measureSessionPulse(sess, now, options);
            } catch (err) {
                try {
                    if (typeof sess?.enterSimulationFatal === 'function') {
                        sess.enterSimulationFatal(err, { source: 'background-pulse' });
                    } else {
                        BACKGROUND_TICK_SESSIONS.delete(sess);
                        console.error('simulation pulse fatal', err);
                    }
                } catch (fatalErr) {
                    BACKGROUND_TICK_SESSIONS.delete(sess);
                    console.error('simulation fatal handler', fatalErr, err);
                }
            }
        }
        if (BACKGROUND_TICK_SESSIONS.size === 0) {
            AppLifecycle.stopBackgroundTicker();
            PerformanceTelemetry.stopRuntimeMonitor();
        }
    }
    static registerBackgroundSession(sess) {
        if (!sess) return;
        if (BACKGROUND_TICK_SESSIONS.size === 0) PerformanceTelemetry.startRuntimeMonitor();
        BACKGROUND_TICK_SESSIONS.add(sess);
        AppLifecycle.ensureBackgroundTicker();
    }
    static unregisterBackgroundSession(sess) {
        BACKGROUND_TICK_SESSIONS.delete(sess);
        if (BACKGROUND_TICK_SESSIONS.size === 0) {
            AppLifecycle.stopBackgroundTicker();
            PerformanceTelemetry.stopRuntimeMonitor();
        }
    }
    static applyPageVisibility() {
        const visible = document.visibilityState === 'visible';
        const allSessions = AppLifecycle.sessionsForVisibility();

        for (const sess of allSessions) {
            sess?.setLocalVisibility(visible);
        }

        if (!visible) {
            AppLifecycle.pageHiddenAtWall = Date.now();
            if (ActiveViewState.session?.sim) {
                LogUtil.status('백그라운드 전환 · 연결 이상 시 복구 버튼 사용');
            }
            return;
        }

        AppLifecycle.requestScreenWakeLock();
        AppLifecycle.pageHiddenAtWall = 0;
        AppLifecycle.pulseBackgroundSessions(performance.now());

        const active = RecoveryTelemetry.localRecoverySession();
        if (active?.simpleRecoveryNeedsManual || active?.recoveryPhase === 'needs-manual') {
            LogUtil.status(
                SinglePlayerModeUtil.isSinglePlayer()
                    ? '싱글 연결 복구 필요 · 복구 버튼을 눌러주세요'
                    : 'P2P 연결 복구 필요 · 복구 버튼을 눌러주세요',
            );
        } else if (ActiveViewState.session?.sim) {
            LogUtil.status(
                SinglePlayerModeUtil.isSinglePlayer() ? '싱글 · 게임 계속' : '연결됨 · 게임 계속',
            );
        }
    }
    static invalidateLiveConnectionForLifecycle(reason) {
        // Memory-only live match: if the page lifecycle freezes the RTC path,
        // discard that DataConnection and require the same manual Host-snapshot flow.
        const sessions = AppLifecycle.sessionsForVisibility();
        const seenTrans = new Set();
        for (const sess of sessions) {
            if (!sess?.sim || sess.simEnded) continue;
            recordRecovery('page.lifecycle-invalidates-connection', sess, sess.transport, {
                reason,
            });
            sess.markManualRecoveryNeeded(reason);
            sess.startDisconnectGrace?.(reason);
            const trans = sess.transport;
            if (trans && !seenTrans.has(trans)) {
                seenTrans.add(trans);
                trans.discardCurrentConnection?.(reason);
            }
        }
    }
    // GameKit owns progress within each load stage; the early startup controller owns the outcome.
    static setBootLabel(title) {
        if (UiRegistry.refs.bootTitle) UiRegistry.refs.bootTitle.textContent = title;
        if (UiRegistry.refs.bootBuild)
            UiRegistry.refs.bootBuild.textContent = BUILD_META.commit
                ? `v${PRODUCT_VERSION} · BUILD ${BUILD_META.commit.slice(0, 12)}`
                : msg(
                      'v{0} · BUILD · 배포 정보 {1}',
                      PRODUCT_VERSION,
                      BUILD_META.status === 'pending'
                          ? translate('확인 중')
                          : translate('확인 불가'),
                  );
    }
    static finishBootGate() {
        if (!window.__RALLY_STARTUP__.finish()) return;
        UiRegistry.refs.bootGate?.setAttribute('aria-busy', 'false');
        RallyBoot.complete();
        usageMetrics?.bootReady(RallyBootMarks);
        AppLifecycle.setBootLabel(translate('게임 준비 완료'));
        requestAnimationFrame(() => {
            UiRegistry.refs.bootGate?.classList.add('ready');
            setTimeout(() => {
                document.body.classList.remove('boot-loading');
                if (UiRegistry.refs.bootGate) UiRegistry.refs.bootGate.style.display = 'none';
            }, 180);
        });
    }
    static async runBootAndStartApp() {
        if (!window.__RALLY_STARTUP__.begin()) return;
        AppLifecycle.setBootLabel(translate('게임 준비 중'));
        try {
            // Paint the stage change before the synchronous resource build blocks the thread.
            RallyBoot.begin('graphics');
            await RallyGamekit.yieldFrame();
            if (!ActiveViewState.renderer)
                ActiveViewState.renderer = new GLRenderer(UiRegistry.refs.canvas, {
                    deferLoop: true,
                });
            ActiveViewState.renderer.prepareGameResources();
            RallyBoot.finish('graphics');
            RallyBoot.begin('title');
            await RallyGamekit.yieldFrame();
            await LaunchScreens.prepareTitleBattle({ underBootGate: true });
            RallyBoot.finish('title');
            AppLifecycle.finishBootGate();
            NetworkModuleLoader.ensureReady();
        } catch (error) {
            RallyBoot.fail(error);
            window.__RALLY_STARTUP__.fail(error);
            console.error(error);
        }
    }
    // Installs the GameKit debug host on src/debug-scenes.js, loaded only for a debug address.
    static async openDebugScene(createRenderer) {
        if (!window.__RALLY_STARTUP__.begin()) return;
        AppLifecycle.setBootLabel(translate('확인 장면 준비 중'));
        try {
            const query = new URLSearchParams(location.search);
            // No scene and no page named: the debug mode's own page, which links to the others.
            if (!query.has('scene') && !query.has('board')) {
                const { openDebugMenu } = await import('./ui/debug-menu.js');
                openDebugMenu();
                AppLifecycle.finishBootGate();
                return;
            }
            if (query.get('board') === 'pbr-resources') {
                const { openPbrResourceBoard } = await import('./ui/pbr-resource-board.js');
                openPbrResourceBoard({
                    gamekit: RallyGamekit,
                    specs: GRAIN_SPRITES,
                    sheets: globalThis.RallySpriteCanvases,
                    unitName: (type) => UnitDefinition.get(type)?.name ?? type,
                    unitPortrait: (type) => grainPortrait(type, globalThis.RallyVectorAssets[type]),
                    buildings: BuildingDefinition.all,
                    fogSheet: globalThis.RallyBlackFogImage,
                });
                AppLifecycle.finishBootGate();
                return;
            }
            // `board=motion`: a live page, not a tick-stepped scene.
            if (query.get('board') === 'motion') {
                const { openMotionBoard } = await import('./ui/motion-board.js');
                openMotionBoard({
                    createRenderer,
                    createScenario: RallyGamekit.createScenario,
                    createPresentationView,
                });
                AppLifecycle.finishBootGate();
                return;
            }
            const { createDebugScenes } = await import('./debug-scenes.js');
            const debug = RallyGamekit.installDebugHost({
                scenes: createDebugScenes({
                    createRenderer,
                    createScenario: RallyGamekit.createScenario,
                    createPresentationView,
                }),
            });
            await debug.done;
            AppLifecycle.finishBootGate();
        } catch (error) {
            RallyBoot.fail(error);
            window.__RALLY_STARTUP__.fail(error);
            console.error(error);
        }
    }
    static stopBackgroundTicker() {
        const worker = AppLifecycle.backgroundTickWorker;
        AppLifecycle.backgroundTickWorker = null;
        if (worker) {
            try {
                worker.onmessage = null;
                worker.onerror = null;
                worker.onmessageerror = null;
                worker.postMessage('stop');
            } catch {}
            try {
                worker.terminate();
            } catch {}
        }
        if (AppLifecycle.backgroundTickFallback) {
            clearTimeout(AppLifecycle.backgroundTickFallback);
            AppLifecycle.backgroundTickFallback = 0;
        }
    }
    static backgroundWorkerSource() {
        return `
    let timer=0,running=false,pending=0,sequence=0,postedAt=0;
    function arm(){
      if(!running||timer||pending)return;
      timer=setTimeout(()=>{
        timer=0;if(!running||pending)return;
        postedAt=performance.now();pending=++sequence;postMessage({type:"tick",sequence:pending});
      },Math.max(1,${BACKGROUND_TICK_PULSE_MS}-(performance.now()-postedAt)));
    }
    onmessage=e=>{
      if(e.data==="stop"){
        running=false;pending=0;if(timer)clearTimeout(timer);timer=0;return;
      }
      if(e.data==="start"){if(!running)postedAt=performance.now();running=true;arm();return;}
      if(e.data?.type==="ack"&&e.data.sequence===pending&&pending){pending=0;arm();}
    };
  `;
    }
    static startBackgroundTickFallback(delayMs = BACKGROUND_TICK_PULSE_MS) {
        if (
            !BACKGROUND_TICK_SESSIONS.size ||
            AppLifecycle.backgroundTickWorker ||
            AppLifecycle.backgroundTickFallback
        )
            return;
        // A single timeout is armed only after the previous main-thread pulse returns.
        // CPU work therefore never leaves a queue of overdue timer callbacks.
        AppLifecycle.backgroundTickFallback = setTimeout(() => {
            AppLifecycle.backgroundTickFallback = 0;
            const started = performance.now();
            try {
                AppLifecycle.pulseBackgroundSessions(performance.now());
            } finally {
                AppLifecycle.startBackgroundTickFallback(
                    Math.max(1, BACKGROUND_TICK_PULSE_MS - (performance.now() - started)),
                );
            }
        }, delayMs);
    }
    static ensureBackgroundTicker() {
        if (
            !BACKGROUND_TICK_SESSIONS.size ||
            AppLifecycle.backgroundTickWorker ||
            AppLifecycle.backgroundTickFallback
        )
            return;

        // Dedicated Worker timers are generally much less coupled to tab rendering
        // than requestAnimationFrame. Some browsers/OSes may still suspend the whole
        // page process; elapsed-time catch-up below handles that on wake.
        if (
            typeof Worker === 'function' &&
            typeof Blob === 'function' &&
            typeof URL !== 'undefined'
        ) {
            try {
                const source = AppLifecycle.backgroundWorkerSource();
                const blob = new Blob([source], { type: 'text/javascript' });
                const url = URL.createObjectURL(blob);
                let worker;
                try {
                    worker = new Worker(url);
                } finally {
                    URL.revokeObjectURL(url);
                }
                AppLifecycle.backgroundTickWorker = worker;
                worker.onmessage = (e) => {
                    if (
                        AppLifecycle.backgroundTickWorker !== worker ||
                        e.data?.type !== 'tick' ||
                        !Number.isSafeInteger(e.data.sequence)
                    )
                        return;
                    try {
                        AppLifecycle.pulseBackgroundSessions(performance.now());
                    } finally {
                        if (AppLifecycle.backgroundTickWorker === worker)
                            try {
                                worker.postMessage({ type: 'ack', sequence: e.data.sequence });
                            } catch {
                                fallback();
                            }
                    }
                };
                const fallback = () => {
                    if (AppLifecycle.backgroundTickWorker !== worker) return;
                    try {
                        worker.onmessage = null;
                        worker.onerror = null;
                        worker.onmessageerror = null;
                        worker.terminate();
                    } catch {}
                    AppLifecycle.backgroundTickWorker = null;
                    AppLifecycle.startBackgroundTickFallback();
                };
                worker.onerror = fallback;
                worker.onmessageerror = fallback;
                worker.postMessage('start');
                return;
            } catch {
                AppLifecycle.stopBackgroundTicker();
            }
        }

        AppLifecycle.startBackgroundTickFallback();
    }
}

// Shows the executed source product version and separately served deployment metadata.
class BuildMetadataPresentation {
    static renderBuildMetadata() {
        document.documentElement.dataset.productVersion = PRODUCT_VERSION;
        document.documentElement.dataset.build = BUILD_META.id;
        document.documentElement.dataset.buildStatus = BUILD_META.status;
        document.documentElement.dataset.buildCommit = BUILD_META.commit || '';
        const versionTag = document.querySelector('meta[name="ssalkongpang-version"]');
        if (versionTag) versionTag.setAttribute('content', PRODUCT_VERSION);
        const buildTag = document.querySelector('meta[name="ssalkongpang-build"]');
        const updatedTag = document.querySelector('meta[name="ssalkongpang-updated-at"]');
        if (buildTag) buildTag.setAttribute('content', BUILD_META.id);
        if (updatedTag) updatedTag.setAttribute('content', BUILD_META.updatedAt || '');

        const el = document.getElementById('titleUpdateStamp');
        if (el) {
            const updated = new Date(BUILD_META.updatedAt);
            const now = new Date();
            const validUpdated =
                BUILD_META.updatedAt !== null && Number.isFinite(updated.getTime());
            const kstDayKey = (d) =>
                new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'Asia/Seoul',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                }).format(d);
            const daySerial = (key) => Math.floor(Date.parse(key + 'T00:00:00Z') / 86400000);
            const dayDiff = validUpdated
                ? daySerial(kstDayKey(now)) - daySerial(kstDayKey(updated))
                : null;
            const buildTimeZone = 'Asia/Seoul';
            const hm = validUpdated
                ? new Intl.DateTimeFormat(locale, {
                      timeZone: buildTimeZone,
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                  }).format(updated)
                : translate('시간 미상');
            let label;
            if (BUILD_META.status === 'pending') label = translate('배포 정보 확인 중');
            else if (BUILD_META.status !== 'available') label = translate('배포 정보 확인 불가');
            else if (!validUpdated) label = translate('업데이트 시간 미상');
            else if (dayDiff === 0) label = msg('오늘 {0}', hm);
            else if (dayDiff === 1) label = msg('어제 {0}', hm);
            else
                label = new Intl.DateTimeFormat(locale, {
                    timeZone: 'Asia/Seoul',
                    year: 'numeric',
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                }).format(updated);
            el.textContent = msg(
                'v{0} · 최근 업데이트 · {1}{2}',
                PRODUCT_VERSION,
                label,
                BUILD_META.commit ? ` · ${BUILD_META.commit.slice(0, 12)}` : '',
            );
            el.title = BUILD_META.updatedAt
                ? msg(
                      '제품 v{0} · 배포 기록 {1} · 복사 시각 {2} · build.json',
                      PRODUCT_VERSION,
                      BUILD_META.commit,
                      BUILD_META.updatedAt,
                  )
                : msg(
                      '제품 v{0} · 배포 정보 {1}',
                      PRODUCT_VERSION,
                      BUILD_META.status === 'pending'
                          ? translate('확인 중')
                          : translate('확인 불가'),
                  );
        }
        if (UiRegistry.refs.bootBuild)
            UiRegistry.refs.bootBuild.textContent = BUILD_META.commit
                ? `v${PRODUCT_VERSION} · BUILD ${BUILD_META.commit.slice(0, 12)}`
                : msg(
                      'v{0} · BUILD · 배포 정보 {1}',
                      PRODUCT_VERSION,
                      BUILD_META.status === 'pending'
                          ? translate('확인 중')
                          : translate('확인 불가'),
                  );
    }
}

// 조준 중 예상 착지와 최대 사거리를 표시하고, 실제 착탄 흔적은 권위 사건을 따른다.
class LaunchPresentation {
    static premiumResourceHint = translate('미니맵의 ✦ 기름 거점을 확보하세요.');
    static card = null;
    static deckKey = '';
    static lastPower = null;
    static marks = [];
    static hold = null;
    static feedbackTimer = 0;
    static jammedMessage = translate('적 찹쌀이 포구를 막고 있어 이 대포는 쏠 수 없어요.');
    static feedback(message) {
        const el = DomUtil.byId('launchFeedback');
        if (!el) return;
        clearTimeout(this.feedbackTimer);
        el.textContent = message;
        el.classList.remove('hidden');
        this.feedbackTimer = setTimeout(() => {
            el.classList.add('hidden');
            this.feedbackTimer = 0;
        }, 2500);
    }
    static active(s = ActiveViewState.snap) {
        return !!s && !ReplayPresentation.replayPlayer;
    }
    static reset() {
        this.card = null;
        this.deckKey = '';
        this.lastPower = null;
        this.marks = [];
        this.hold = null;
        ResourceDisplay.resetIncome(UiRegistry.refs.launchResources);
        clearTimeout(this.feedbackTimer);
        this.feedbackTimer = 0;
        DomUtil.byId('launchFeedback')?.classList.add('hidden');
        this.renderActionHint(null, 0);
    }
    // UI hint only: derive from the current card, hold and snapshot, never own game state.
    static renderActionHint(
        s = ActiveViewState.snap,
        side = ConnectionSideUtil.roleSide(ActiveViewState.role),
    ) {
        const el = DomUtil.byId('launchActionHint');
        if (!el) return;
        el.hidden = !this.active(s);
        if (el.hidden) {
            for (const animation of el.getAnimations()) animation.cancel();
            return;
        }
        let state = 'idle';
        let text;
        if (this.hold) {
            const elapsedMs = Math.max(0, Math.round(performance.now() - this.hold.armedAt));
            const charge = chargeFeedback(elapsedMs, this.hold.chargeTarget);
            state = charge.phase === 'overheated' ? 'blocked' : 'aiming';
            text = charge.phase === 'charging' ? translate('조준 중 · 떼면 발사') : charge.label;
        } else if (!this.card) {
            text = translate('발사할 카드를 선택하세요');
        } else if (LaunchRules.population(s, side).total >= LaunchRules.populationLimit) {
            state = 'blocked';
            text = translate('인구가 가득 찼어요.');
        } else if (this.ammoWarning(s, side, this.card)) {
            state = 'blocked';
            text = translate('탄약 충전 중 · 다른 카드를 선택하세요');
        } else if (this.resourceWarning(s, side, LaunchRules.payload(this.card))) {
            state = 'blocked';
            text = this.resourceWarning(s, side, LaunchRules.payload(this.card));
        } else {
            text = msg(
                '{0} · 전장을 꾹 누른 뒤 떼면 발사',
                translate(UnitDefinition.get(this.card).name),
            );
        }
        if (el.textContent !== text) el.textContent = text;
        if (el.dataset.state !== state) el.dataset.state = state;
    }
    static resourceBalance(s, side) {
        return {
            basic: Math.floor(s.wallet?.[side] || 0),
            premium: Math.floor(s.premiumWallet?.[side] || 0),
        };
    }

    static resourceWarning(s, side, price) {
        const balance = this.resourceBalance(s, side);
        const shortage = ResourceDisplay.shortageText(price, balance);
        if (!shortage) return '';
        return price.premiumCost > balance.premium &&
            LaunchRules.incomePerSecondFor(s.capturePoints, side, 'premium') === 0
            ? `${shortage} · ${this.premiumResourceHint}`
            : shortage;
    }
    static showResourceWarning(s, side, price) {
        const balance = this.resourceBalance(s, side);
        const warning = this.resourceWarning(s, side, price);
        if (!warning) return false;
        if (
            price.premiumCost > balance.premium &&
            LaunchRules.incomePerSecondFor(s.capturePoints, side, 'premium') === 0
        )
            BattleFtue.requestOil();
        this.feedback(warning);
        return true;
    }

    // A card's rounds left and its next round's recharge progress 0..1 (CardAmmo); null for a card without ammo.
    static ammoState(s, side, type) {
        const spec = LaunchRules.ammo(type);
        if (!spec) return null;
        const index = s.decks?.[side]?.indexOf(type) ?? -1,
            ammo = s.cardAmmo?.[side];
        if (!ammo || index < 0)
            return { max: spec.max, rounds: spec.max, waitTicks: 0, progress: 0 };
        const ready = ammo.readyTick[index],
            total = SimulationTiming.time(s.tps || SIM_TPS).ceilTicks(spec.rechargeMs),
            waitTicks = ready ? Math.max(0, ready - s.tick) : 0;
        return {
            max: spec.max,
            rounds: ammo.rounds[index],
            waitTicks,
            progress: ready ? RangeUtil.clamp(1 - waitTicks / total, 0, 1) : 0,
        };
    }
    static ammoWarning(s, side, type) {
        const ammo = this.ammoState(s, side, type);
        if (!ammo || ammo.rounds > 0) return '';
        return msg('탄약 충전 중 · {0}초 뒤 1발', (ammo.waitTicks / (s.tps || SIM_TPS)).toFixed(1));
    }
    static renderAmmo(el, ammo) {
        const dots = el.querySelectorAll('.launch-card-rounds i');
        for (let i = 0; i < dots.length; i++) dots[i].classList.toggle('spent', i >= ammo.rounds);
        const bar = el.querySelector('.launch-card-charge');
        if (!bar) return;
        bar.toggleAttribute('data-full', ammo.rounds >= ammo.max);
        bar.style.setProperty('--ammo-charge', ammo.progress.toFixed(3));
    }

    static render(s, side) {
        const on = !!s;
        document.body.classList.toggle('launch-mode', on);
        UiRegistry.refs.launchHand?.classList.toggle('hidden', !on);
        if (!on) {
            this.renderActionHint(null, side);
            return;
        }
        const deck = s.decks?.[side] ?? LaunchRules.starterDeck,
            heroes = s.heroes?.[side],
            balance = this.resourceBalance(s, side),
            population = LaunchRules.population(s, side);
        if (!deck.includes(this.card) || heroes?.[this.card])
            this.card =
                deck.find((type) => !LaunchRules.isHeroType(type)) ??
                deck.find((type) => !heroes?.[type]) ??
                null;
        const key = deck.join('|');
        if (key !== this.deckKey) {
            this.deckKey = key;
            UiRegistry.refs.launchCards.innerHTML = deck
                .map((type) => LaunchScreens.cardMarkup(type, LaunchRules.isHeroType(type)))
                .join('');
            LaunchScreens.fillCardPortraits(UiRegistry.refs.launchCards);
        }
        for (const el of UiRegistry.refs.launchCards.querySelectorAll('[data-launch-card]')) {
            const t = el.dataset.launchCard,
                payload = LaunchRules.payload(t);
            el.classList.toggle('selected', t === this.card);
            if (LaunchRules.isHeroType(t)) this.renderHeroCard(el, s, side, t);
            else {
                // Blocked cards stay pressable to explain the next action, not to select or launch.
                const ammo = this.ammoState(s, side, t),
                    empty = this.ammoWarning(s, side, t),
                    warning = this.resourceWarning(s, side, payload);
                el.classList.toggle('ammo-empty', !!empty);
                el.classList.toggle('unaffordable', !empty && !!warning);
                el.disabled = !this.active(s);
                el.setAttribute('aria-disabled', String(!!empty || !!warning));
                el.setAttribute('aria-pressed', String(t === this.card));
                if (ammo) this.renderAmmo(el, ammo);
                el.setAttribute(
                    'aria-label',
                    msg(
                        '{0} {1}명 · {2}{3}{4}{5}',
                        translate(UnitDefinition.get(t).name),
                        payload.count,
                        ResourceDisplay.costText(payload, true),
                        ammo ? msg(' · 탄약 {0}/{1}', ammo.rounds, ammo.max) : '',
                        ' · ' + translate(LaunchScreens.grainInfo(t).fire),
                        empty || warning ? ' · ' + (empty || warning) : '',
                    ),
                );
                el.title = empty || warning || translate(LaunchScreens.grainInfo(t).fire);
            }
        }
        ResourceDisplay.renderWallet(
            UiRegistry.refs.launchResources,
            s,
            side,
            balance,
            MatchLifecycle.activeSession(),
        );
        const limit = LaunchRules.populationLimit,
            atLimit = population.total >= limit,
            populationText = UiRegistry.refs.launchPopulationText,
            breakdown = msg('전장 {0}명 · 출격 대기 {1}명', population.alive, population.reserved);
        populationText.textContent = msg(
            '인구 {0} / {1}{2}',
            population.total,
            limit,
            atLimit ? translate(' · 출격 한도') : '',
        );
        populationText.title = breakdown;
        populationText.setAttribute('aria-label', `${populationText.textContent} · ${breakdown}`);
        populationText.toggleAttribute('data-limit', atLimit);
        compactHud.renderSummary(balance, population.total, limit);
        const level = s.launchRangeLevel?.[side] ?? 0,
            cost = LaunchRules.upgradeCost(level),
            premiumCost = LaunchRules.upgradePremiumCost(level),
            maxed = cost == null,
            price = { cost, premiumCost },
            warning = maxed ? '' : this.resourceWarning(s, side, price),
            rangeButton = UiRegistry.refs.launchRangeBtn;
        UiRegistry.refs.launchReachText.textContent = this.card
            ? msg(
                  '{0} 최대 사거리 {1}',
                  translate(UnitDefinition.get(this.card).name),
                  LaunchRules.maxReachOf(this.card, level).toLocaleString(locale),
              )
            : translate('발사할 카드 없음');
        UiRegistry.refs.launchRangeText.textContent = maxed
            ? msg('사거리 ×{0} · 최대', LaunchRules.rangeMultiplier(level))
            : msg(
                  '사거리 ×{0} → ×{1}',
                  LaunchRules.rangeMultiplier(level),
                  LaunchRules.rangeMultiplier(level + 1),
              );
        UiRegistry.refs.launchRangeCost.textContent = maxed
            ? translate('강화 완료')
            : ResourceDisplay.costText(price);
        UiRegistry.refs.launchRangeStatus.hidden = !warning;
        UiRegistry.refs.launchRangeStatus.textContent = warning
            ? ResourceDisplay.shortageText(price, balance)
            : '';
        rangeButton.disabled = maxed || !!ReplayPresentation.replayPlayer;
        rangeButton.setAttribute('aria-disabled', String(rangeButton.disabled || !!warning));
        rangeButton.title =
            warning ||
            (maxed
                ? translate('모든 대포의 발사 사거리가 최대로 강화됐어요.')
                : msg('모든 대포의 발사 사거리 강화 · {0}', ResourceDisplay.costText(price, true)));
        this.renderActionHint(s, side);
        this.renderHud(s, side);
        for (const event of s.events || [])
            if (event.type === 'launchRejected' && event.side === side)
                this.feedback(
                    {
                        reloading: translate('대포가 재장전 중이에요.'),
                        'cannon-jammed': LaunchPresentation.jammedMessage,
                        'insufficient-basic-resources': msg(
                            '{0}이 부족해요.',
                            translate(RESOURCES[0].name),
                        ),
                        'insufficient-premium-resources': msg(
                            '기름이 부족해요. {0}',
                            LaunchPresentation.premiumResourceHint,
                        ),
                        'card-out-of-ammo': translate(
                            '이 카드의 탄약이 없어요. 충전을 기다려 주세요.',
                        ),
                        'population-limit': translate('인구가 가득 찼어요.'),
                        'hero-already-deployed': translate('영웅이 이미 출격 중이에요.'),
                        'hero-unavailable': translate(
                            '전사한 영웅은 이번 경기에 다시 출격할 수 없어요.',
                        ),
                        'cannon-unavailable': translate('사용할 수 있는 대포가 없어요.'),
                        'invalid-unit': translate('발사할 병종을 확인해 주세요.'),
                    }[event.reason] || translate('발사할 수 없어요.'),
                );
        this.marks = this.marks.filter(
            (m) => !m.clock.expired && m.clock.ageMs < LaunchRules.landingMarkMs,
        );
    }
    static presentEvents(snapshot, side) {
        for (const event of snapshot.events || []) {
            if (
                event.type === 'antiAirHit' &&
                event.targetSide === side &&
                event.projectileId &&
                event.destroyed &&
                this.active(snapshot) &&
                !BattleFtue.interceptionHintSeen
            ) {
                BattleFtue.interceptionHintSeen = true;
                this.feedback(translate('포탄 격추 · 병력이 비상 착지해요.'));
            }
            if (event.type === 'launchFire' && event.side === side && this.active(snapshot)) {
                const hint = compactHud.confirmLaunch() ?? DomUtil.byId('launchActionHint');
                if (
                    hint &&
                    !hint.hidden &&
                    !matchMedia('(prefers-reduced-motion: reduce)').matches
                ) {
                    for (const animation of hint.getAnimations()) animation.cancel();
                    hint.animate(
                        [
                            { transform: 'scale(1)' },
                            { transform: 'scale(1.025)' },
                            { transform: 'scale(1)' },
                        ],
                        { duration: 160, easing: 'ease-out' },
                    );
                }
                continue;
            }
            if (event.type === 'heroLevelUp' && event.side === side && this.active(snapshot)) {
                const button = UiRegistry.refs.launchCards.querySelector(
                    `[data-launch-card="${event.heroType}"]`,
                );
                if (button) this.presentHeroLevelUp(button, event.level);
                continue;
            }
            if (event.type === 'heroRecovered' && event.side === side && this.active(snapshot)) {
                const name = translate(UnitDefinition.get(event.heroType)?.name ?? '영웅');
                this.feedback(msg('{0} 회수 · 다시 출격할 수 있어요.', name));
                continue;
            }
            if (event.type !== 'launchImpact' || event.side !== side) continue;
            const mark = { projectileId: event.projectileId, x: event.x, y: event.y };
            EffectObjectFactory.attachClock(
                mark,
                snapshot.presentationClock,
                LaunchRules.landingMarkMs,
            );
            this.marks.push(mark);
        }
    }
    // A short flash and a rising level number on the hero card the moment it levels up.
    static presentHeroLevelUp(button, level) {
        button.querySelector('.hero-card-level-up')?.remove();
        const pop = document.createElement('span');
        pop.className = 'hero-card-level-up';
        pop.setAttribute('aria-hidden', 'true');
        pop.textContent = `Lv ${level}!`;
        pop.addEventListener('animationend', () => pop.remove(), { once: true });
        button.append(pop);
        // Restart the card flash even when two levels come close together.
        button.removeAttribute('data-hero-level-up');
        void button.offsetWidth;
        button.setAttribute('data-hero-level-up', '');
    }
    static renderHeroCard(el, s, side, type) {
        el.classList.add('hero-card');
        const badge = el.querySelector('em'),
            hero = s.heroes?.[side]?.[type],
            mode = hero?.mode;
        el.disabled = mode === 'dead' || !this.active(s);
        const label = {
            advance: [translate('ON · 진격'), translate('영웅 복귀')],
            return: [translate('OFF · 복귀'), translate('영웅 진격 재개')],
            dead: [
                translate('전사'),
                translate('전사한 영웅은 이번 경기에 다시 출격할 수 없어요.'),
            ],
        }[mode] ?? [translate('무료'), translate('영웅 발사')];
        badge.textContent = label[0];
        const definition = UnitDefinition.get(type),
            unit = hero?.unitId ? s.units?.find((entry) => entry.id === hero.unitId) : null,
            // The full health of the hero's level (HeroGrowth.maxHp): the body's, or the waiting slot's.
            maxHp = unit?.maxHp ?? HeroGrowth.maxHp(type, s.heroGrowth?.[side]?.[type]?.level ?? 1),
            hp = mode === 'dead' ? 0 : (unit?.hp ?? s.heroReserveHp?.[side]?.[type] ?? maxHp),
            currentHp = RangeUtil.clamp(Math.floor(hp), 0, maxHp),
            recovering = !hero && currentHp < maxHp;
        let health = el.querySelector('.hero-card-health');
        if (!health) {
            health = document.createElement('span');
            health.className = 'hero-card-health';
            health.setAttribute('aria-hidden', 'true');
            badge.before(health);
        }
        const hpText = `${currentHp}/${maxHp}`;
        health.textContent = `♥ ${hpText}`;
        health.style.setProperty('--hero-hp', `${(100 * currentHp) / maxHp}%`);
        const levelHint = this.renderHeroLevel(
            el,
            mode === 'dead' ? null : (unit?.heroGrowth ?? s.heroGrowth?.[side]?.[type]),
        );
        el.title = `${label[1]}${recovering ? translate(' · 회복 중') : ''}${levelHint}`;
        // The counter's length as the hero's level has it (an awakening can shorten it, HeroGrowth.spec).
        const fruitSpec = unit ? HeroGrowth.spec(unit, 'fruitAttack') : definition.fruitAttack,
            spinSpec = unit ? HeroGrowth.spec(unit, 'spinAttack') : definition.spinAttack;
        const attackCounter = this.renderAttackCounter(
            el,
            unit?.alive
                ? (unit.fruitAttack?.combo ?? unit.heroBowl?.gauge ?? unit.spinAttackBasicHits ?? 0)
                : null,
            fruitSpec
                ? fruitSpec.every - 1
                : definition.bowlingAttack
                  ? definition.bowlingAttack.every - 1
                  : spinSpec?.rhythm?.basicsPerSweep,
        );
        el.setAttribute(
            'aria-label',
            msg(
                '{0} · {1} · 체력 {2}{3}{4}{5}',
                translate(definition.name),
                label[0],
                hpText,
                recovering ? translate(' · 회복 중') : '',
                attackCounter,
                levelHint,
            ),
        );
        el.classList.toggle('hero-dead', mode === 'dead');
        if (mode === 'advance' || mode === 'return')
            el.setAttribute('aria-pressed', String(mode === 'advance'));
        else el.removeAttribute('aria-pressed');
    }
    // The hero's level and its kills toward the next one (HeroGrowth), beside its name.
    static renderHeroLevel(el, growth) {
        let badge = el.querySelector('.hero-card-level');
        if (!growth) {
            if (badge) badge.hidden = true;
            return '';
        }
        if (!badge) {
            const name = el.querySelector('b'),
                row = document.createElement('span');
            row.className = 'hero-card-name';
            badge = document.createElement('span');
            badge.className = 'hero-card-level';
            badge.setAttribute('aria-hidden', 'true');
            name.before(row);
            row.append(name, badge);
        }
        const next = HeroGrowth.nextLevelKills(growth.level);
        badge.hidden = false;
        badge.textContent =
            next === null
                ? `Lv${growth.level} ${growth.kills}`
                : `Lv${growth.level} ${growth.kills}/${next}`;
        badge.style.setProperty(
            '--hero-level-progress',
            next === null ? '100%' : `${(100 * growth.kills) / next}%`,
        );
        return next === null
            ? msg(' · {0}레벨 · 처치 {1}', growth.level, growth.kills)
            : msg(' · {0}레벨 · 처치 {1}/{2}', growth.level, growth.kills, next);
    }
    static renderAttackCounter(el, current, required) {
        let counter = el.querySelector('.hero-card-counter');
        if (current === null || !required) {
            if (counter) counter.hidden = true;
            return '';
        }
        if (!counter) {
            counter = document.createElement('span');
            counter.className = 'hero-card-counter';
            counter.setAttribute('aria-hidden', 'true');
            el.append(counter);
        }
        const count = RangeUtil.clamp(current, 0, required);
        counter.hidden = false;
        counter.textContent = attackCounterDots(count, required);
        counter.toggleAttribute('data-ready', count === required);
        return msg(' · 공격 연계 {0}/{1}', count, required);
    }
    // What is announced on the map and is off screen, as badges on the screen edge (LaunchScreens.renderMapAlerts).
    static mapEdgeAlerts(r, s, tps) {
        if (!r || UiRuntimeState.value.screen !== 'game') return [];
        const alerts = [];
        const { width, height } = r.canvas,
            kx = r.canvas.clientWidth / width,
            ky = r.canvas.clientHeight / height;
        if (!(kx > 0 && ky > 0)) return alerts;
        const inset = compactHud.insets;
        for (const announced of mapAlerts(s, tps)) {
            const [x, y] = r.worldToPx(r.viewX(announced.x), r.viewY(announced.y));
            // On screen and outside the occupied HUD: the mark itself tells.
            if (
                x * kx >= inset.left &&
                x * kx <= width * kx - inset.right &&
                y * ky >= inset.top &&
                y * ky <= height * ky - inset.bottom
            )
                continue;
            const cx = (width / 2) * kx,
                cy = (height / 2) * ky,
                dx = x * kx - cx,
                dy = y * ky - cy;
            // The point where the ray to it leaves the box the badge may stand in.
            const reachX = dx > 0 ? width * kx - inset.right - cx : cx - inset.left,
                reachY = dy > 0 ? height * ky - inset.bottom - cy : cy - inset.top,
                t = Math.min(
                    1,
                    dx ? reachX / Math.abs(dx) : Infinity,
                    dy ? reachY / Math.abs(dy) : Infinity,
                );
            alerts.push({
                id: announced.id,
                kind: announced.kind,
                left: cx + dx * t,
                top: cy + dy * t,
                angle: Math.atan2(dy, dx) + Math.PI / 2,
                seconds: announced.seconds,
                focus: () => r.focusViewWorld(r.viewX(announced.x), r.viewY(announced.y)),
            });
        }
        return alerts;
    }
    // Both main bases' health, elapsed time, and an edge arrow while the enemy base is off screen.
    static renderHud(s, side) {
        const main = BuildingDefinition.forRole('mainBase'),
            hp = (k) => {
                const b = (s.buildings || []).find((b) => b.side === k && b.type === main);
                return b && b.alive !== false
                    ? Math.ceil((100 * Math.max(0, b.hp || 0)) / Math.max(1, b.maxHp || 1))
                    : 0;
            };
        const r = ActiveViewState.renderer,
            enemy = (s.buildings || []).find(
                (b) => b.side === 1 - side && b.type === main && b.alive !== false,
            );
        let enemyDirection = null;
        if (r && enemy) {
            const { width, height } = r.canvas;
            const [x, y] = r.worldToPx(r.viewX(enemy.x), r.viewY(enemy.y));
            if (x < 0 || x > width || y < 0 || y > height) {
                const center = r.surfaceAtScreen(width / 2, height / 2);
                enemyDirection = {
                    angle: Math.atan2(y - height / 2, x - width / 2) + Math.PI / 2,
                    distance: Math.hypot(enemy.x - center.x, enemy.y - center.z),
                };
            }
        }
        const stage =
            UiRuntimeState.value.screen === 'game'
                ? campaignStage(MatchLifecycle.selectedCampaign)
                : null;
        const tps = s.tps || ActiveSimulationTiming.tps();
        const guide =
            UiRuntimeState.value.screen === 'game'
                ? BattleFtue.update(stage, s, side, this.card)
                : null;
        CampaignPresentation.renderBattle(stage, s, tps, guide);
        LaunchScreens.renderHud({
            myHpPct: hp(side),
            enemyHpPct: hp(1 - side),
            elapsedMs: (1000 * s.tick) / tps,
            enemyDirection: guide?.kind === 'base' ? null : enemyDirection,
        });
        if (r) compactHud.measure(r.canvas);
        LaunchScreens.renderMapAlerts(this.mapEdgeAlerts(r, s, tps));
    }
    static selectCard(type) {
        const s = ActiveViewState.snap;
        if (!this.active(s)) return;
        const side = ConnectionSideUtil.roleSide(ActiveViewState.role),
            hero = s.heroes?.[side]?.[type];
        if (!s.decks?.[side]?.includes(type)) return;
        if (hero) {
            if (hero.mode === 'dead') return;
            if (
                !MatchLifecycle.activeSession()?.command({
                    type: 'TOGGLE_HERO',
                    sortieId: hero.sortieId,
                })
            )
                this.feedback(translate('영웅 명령을 내릴 수 없어요.'));
            return;
        }
        // An empty card is not selected: the press only says when its next round arrives.
        const empty = this.ammoWarning(s, side, type);
        if (empty) {
            this.feedback(empty);
            return;
        }
        if (this.showResourceWarning(s, side, LaunchRules.payload(type))) return;
        this.card = type;
        this.render(s, side);
    }
    static upgradeRange() {
        if (!this.active()) return;
        const s = ActiveViewState.snap,
            side = ConnectionSideUtil.roleSide(ActiveViewState.role),
            level = s.launchRangeLevel?.[side] ?? 0,
            cost = LaunchRules.upgradeCost(level);
        if (cost == null) return;
        if (
            this.showResourceWarning(s, side, {
                cost,
                premiumCost: LaunchRules.upgradePremiumCost(level),
            })
        )
            return;
        if (!MatchLifecycle.activeSession()?.command({ type: 'UPGRADE_LAUNCH_RANGE' }))
            LogUtil.log('⚠ 사거리 강화 명령을 접수할 수 없습니다.');
    }
    static nearestCannon(s, side, x, y) {
        let best = null,
            bestD = Infinity;
        for (const b of LaunchRules.launchCannons(s, side)) {
            const d = Math.hypot(b.x - x, b.y - y);
            if (d < bestD) {
                bestD = d;
                best = b;
            }
        }
        return best;
    }
    static begin(a, pointerId) {
        const s = ActiveViewState.snap,
            side = ConnectionSideUtil.roleSide(ActiveViewState.role),
            cannon = s && this.nearestCannon(s, side, a.x, a.y);
        if (!cannon || !this.card) return null;
        if (LaunchRules.population(s, side).total >= LaunchRules.populationLimit) {
            this.feedback(translate('인구가 가득 찼어요.'));
            return null;
        }
        const wait = Math.max(0, (Number(cannon.launchReadyTick) || 0) - s.tick);
        if (wait > 0) {
            this.feedback(
                msg(
                    '대포 재장전 중 · {0}초',
                    (wait / (s.tps || ActiveSimulationTiming.tps())).toFixed(1),
                ),
            );
            return null;
        }
        if (LaunchRules.jammed(s, cannon)) {
            this.feedback(this.jammedMessage);
            return null;
        }
        const empty = this.ammoWarning(s, side, this.card);
        if (empty) {
            this.feedback(empty);
            return null;
        }
        if (this.showResourceWarning(s, side, LaunchRules.payload(this.card))) return null;
        // A new valid gesture supersedes stale launch feedback.
        clearTimeout(this.feedbackTimer);
        this.feedbackTimer = 0;
        DomUtil.byId('launchFeedback')?.classList.add('hidden');
        this.hold = {
            pointerId,
            cannonId: cannon.id,
            cannonX: cannon.x,
            cannonY: cannon.y,
            aimX: a.x,
            aimY: a.y,
            armedAt: performance.now(),
            card: this.card,
            lastPower: this.lastPower,
            side,
            hudInsets: compactHud.insets,
        };
        this.renderActionHint(s, side);
        if (navigator.vibrate) navigator.vibrate(12);
        return this.hold;
    }
    static aim(a) {
        if (this.hold) {
            this.hold.aimX = a.x;
            this.hold.aimY = a.y;
        }
    }
    // Where the sim will land this hold: same rule and fallback direction as the LAUNCH command.
    static landing(hold, holdMs, world) {
        const s = ActiveViewState.snap,
            side = hold.side ?? ConnectionSideUtil.roleSide(ActiveViewState.role),
            flag = s?.flags?.[side] || { x: hold.cannonX, y: hold.cannonY };
        return LaunchRules.target(
            { x: hold.cannonX, y: hold.cannonY },
            Math.round(hold.aimX),
            Math.round(hold.aimY),
            Math.max(0, Math.round(holdMs)),
            world,
            flag,
            hold.card,
            s?.launchRangeLevel?.[side] ?? 0,
        );
    }
    static aimPreview(hold, holdMs, world) {
        const s = ActiveViewState.snap,
            side = hold.side ?? ConnectionSideUtil.roleSide(ActiveViewState.role),
            cannons = s ? LaunchRules.launchCannons(s, side) : [],
            primary = cannons.find((cannon) => cannon.id === hold.cannonId),
            level = s?.launchRangeLevel?.[side] ?? 0;
        const aim = this.landing(hold, holdMs, world),
            burnt = LaunchRules.overheated(Math.round(holdMs)),
            groups =
                primary && !burnt && LaunchRules.readyToLaunch(s, primary)
                    ? LaunchRules.sharedVolley(hold.card, aim, primary, world, s, level)
                    : [];
        if (groups.length) {
            UpgradeExtraShot.apply(s, side, hold.card, groups);
            UpgradeExtraSoldiers.apply(s, side, hold.card, groups);
            if (LaunchRules.grain(hold.card).fire.mode === 'bounce') {
                for (const group of groups) {
                    if (group.shots.length <= LaunchRules.grain(hold.card).fire.shots) continue;
                    group.shots = LaunchRules.bouncePreview(
                        hold.card,
                        aim,
                        group.cannon,
                        world,
                        group.shots.map(({ x, y, ...shot }) => shot),
                    );
                }
            }
        }
        const shots = groups.flatMap((group) => group.shots);
        return { aim, shots, groups, burnt };
    }
    // While charging, the camera eases just far enough to keep the whole preview on screen.
    static FOLLOW_HALF_LIFE_MS = 52;
    static followAt = null;
    static volleyHintSeen = false;
    static updateVolleyAimFeedback(hold, groups, now) {
        const joined = (hold.supportJoinedAt ??= new Map()),
            active = new Set(groups.slice(1).map(({ cannon }) => cannon.id));
        for (const id of joined.keys()) if (!active.has(id)) joined.delete(id);
        for (const id of active) if (!joined.has(id)) joined.set(id, now);
        if (!active.size) hold.volleyHintUntil = 0;
        else if (!this.volleyHintSeen) {
            this.volleyHintSeen = true;
            // Shown once per device (the hints record of src/ui/player-saves.js); a failed save only skips that.
            const hints = playerSaves.hints;
            if (hints.data?.volleyAim) return false;
            if (hints.data && !hints.locked)
                void updatePlayerSave(hints, (draft) => {
                    if (draft.volleyAim) return false;
                    draft.volleyAim = true;
                }).catch((error) => console.warn('안내 표시 기록 저장 실패', error));
            hold.volleyHintUntil = now + 2600;
        }
        return now < (hold.volleyHintUntil || 0);
    }
    static followAim(r) {
        const hold = this.hold;
        const now = r.presentationNow(),
            held = hold ? now - hold.armedAt : 0;
        const preview =
            hold && r.world ? { hold, held, ...this.aimPreview(hold, held, r.world) } : null;
        r.launchPreview = preview;
        const chargeTarget =
            hold && BattleFtue.chargeTarget(preview?.shots ?? [], hold.card, ActiveViewState.snap);
        const charge = hold ? chargeFeedback(held, chargeTarget) : null;
        if (hold && (hold.chargePhase !== charge.phase || hold.chargeTarget !== chargeTarget)) {
            const reachedFull = charge.phase === 'full' && hold.chargePhase !== 'full';
            hold.chargePhase = charge.phase;
            hold.chargeTarget = chargeTarget;
            this.renderActionHint();
            if (reachedFull && navigator.vibrate) navigator.vibrate(12);
        }
        const showVolleyHint =
            hold && this.updateVolleyAimFeedback(hold, preview?.groups ?? [], now);
        if (!preview?.groups.length) {
            this.followAt = null;
            if (preview?.burnt && charge) {
                const [px, py] = r.worldToPx(r.viewX(preview.aim.x), r.viewY(preview.aim.y));
                const kx = r.canvas.clientWidth / Math.max(1, r.canvas.width),
                    ky = r.canvas.clientHeight / Math.max(1, r.canvas.height);
                this.labelShown = true;
                LaunchScreens.renderAimLabel(
                    { x: px * kx, y: py * ky - 8 },
                    hold.card,
                    LaunchRules.maxReachOf(
                        hold.card,
                        ActiveViewState.snap?.launchRangeLevel?.[hold.side] ?? 0,
                    ),
                    0,
                    0,
                    { charge },
                );
            } else if (this.labelShown) {
                this.labelShown = false;
                LaunchScreens.renderAimLabel(null);
            }
            return;
        }
        const { aim, shots, groups } = preview;
        const vw = r.viewWorldW(),
            vh = r.viewWorldH(),
            points = shots.map((shot) => ({
                x: shot.x,
                y: shot.y,
                radius: LaunchRules.landingArea(preview.hold.card, shot),
            }));
        let minX = Infinity,
            minY = Infinity,
            maxX = -Infinity,
            maxY = -Infinity;
        for (const point of points) {
            const x = r.viewX(point.x),
                y = BattlefieldProjection.planarY(
                    r.viewY(point.y),
                    r.world.terrain.surfaces.heightAt(point.x, point.y),
                ),
                radiusY = BattlefieldProjection.planarY(point.radius);
            minX = Math.min(minX, x - point.radius);
            maxX = Math.max(maxX, x + point.radius);
            minY = Math.min(minY, y - radiusY);
            maxY = Math.max(maxY, y + radiusY);
        }
        // Give the label and HUD room above the outline. Center oversized patterns in a narrow view.
        const scale = vw / Math.max(1, r.canvas.clientWidth);
        const inset = hold.hudInsets ?? compactHud.insets;
        const frame = (current, low, high) =>
            low > high ? (low + high) / 2 : RangeUtil.clamp(current, low, high);
        const left = frame(r.cameraLeft, maxX + 80 - vw, minX - 80),
            top = frame(
                r.cameraTop,
                maxY + 80 - vh + inset.bottom * scale,
                minY - 80 - inset.top * scale,
            );
        // The shared camera eases toward that framing by half-life, so the pace does not depend on the frame rate.
        const camera = r.stableCamera(),
            halfH = vh / 2,
            elapsed = Math.min(100, now - (this.followAt ?? now));
        this.followAt = now;
        camera.follow(left + vw / 2, top + halfH, elapsed, this.FOLLOW_HALF_LIFE_MS);
        r.cameraLeft = r.clampCameraLeft(camera.camera.x - vw / 2);
        r.cameraTop = r.clampCameraTop(camera.camera.y - halfH);
        // Convert the highest ring edge from projected world coordinates to CSS pixels.
        const [lx] = r.worldToPx(r.viewX(aim.x), r.viewY(aim.y)),
            k = r.canvas.clientWidth / Math.max(1, r.canvas.width);
        this.labelShown = true;
        LaunchScreens.renderAimLabel(
            { x: lx * k, y: (minY - r.cameraTop) * r.sc() * k - 6 },
            hold.card,
            LaunchRules.maxReachOf(
                hold.card,
                ActiveViewState.snap?.launchRangeLevel?.[hold.side] ?? 0,
            ),
            groups.length,
            LaunchRules.volleyPassengerCount(groups),
            {
                showVolleyHint,
                charge,
                cannonLoads: groups.map(({ shots }) =>
                    shots.reduce((sum, shot) => sum + shot.count, 0),
                ),
            },
        );
    }
    static cancel() {
        const wasHolding = this.hold !== null;
        this.hold = null;
        if (wasHolding) this.renderActionHint();
    }
    static release(a) {
        const hold = this.hold;
        this.hold = null;
        if (!hold) return;
        this.renderActionHint();
        if (a) {
            hold.aimX = a.x;
            hold.aimY = a.y;
        }
        const holdMs = Math.round(performance.now() - hold.armedAt),
            sess = MatchLifecycle.activeSession();
        if (!sess?.sim || !ActiveViewState.snap) return;
        const empty = this.ammoWarning(ActiveViewState.snap, hold.side, hold.card);
        if (empty) {
            this.feedback(empty);
            return;
        }
        if (
            this.showResourceWarning(
                ActiveViewState.snap,
                hold.side,
                LaunchRules.payload(hold.card),
            )
        )
            return;
        const accepted = sess.command({
            type: 'LAUNCH',
            cannonId: hold.cannonId,
            x: Math.round(hold.aimX),
            y: Math.round(hold.aimY),
            holdMs,
            unitType: hold.card,
        });
        if (!accepted) {
            this.feedback(translate('연결을 확인한 뒤 다시 발사해 주세요.'));
            return;
        }
        if (LaunchRules.overheated(holdMs)) {
            this.feedback(msg('과열! 대포가 {0}초간 멈춰요.', LaunchRules.overheatMs / 1000));
            if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
            return;
        }
        this.lastPower = LaunchRules.power(holdMs);
        if (navigator.vibrate) navigator.vibrate(20);
    }
}
class BattlePresentation {
    // The battlefield takes one gesture: a still press charges a launch, a drag pans the camera. Replay only pans.
    static setupCanvas() {
        const armLaunchHold = () => {
            const drag = ActiveViewState.drag;
            drag.launchTimer = setTimeout(() => {
                drag.launchTimer = 0;
                if (ActiveViewState.drag !== drag || drag.moved || !ActiveViewState.renderer)
                    return;
                const [vx, vy] = ActiveViewState.renderer.pxToWorld(drag.lastX, drag.lastY);
                drag.launchHold = LaunchPresentation.begin(
                    UiController.viewToAuth(vx, vy),
                    drag.id,
                );
            }, LAUNCH_HOLD_ARM_MS);
        };
        const cancelLaunchHold = () => {
            const drag = ActiveViewState.drag;
            if (drag?.launchTimer) {
                clearTimeout(drag.launchTimer);
                drag.launchTimer = 0;
            }
            if (drag) drag.launchHold = null;
            LaunchPresentation.cancel();
        };

        // A pinch consumes both pointers, so it can never release an armed cannon.
        const touches = new Map();
        let pinch = null;
        let suppressTouch = false;
        const zoomAt = (value, clientX, clientY) => {
            const r = ActiveViewState.renderer;
            if (!r || UiRuntimeState.value.screen !== 'game' || !r.hasDisplayArea()) return;
            const rect = r.canvas.getBoundingClientRect();
            const px = ((clientX - rect.left) / rect.width) * r.canvas.width;
            const py = ((clientY - rect.top) / rect.height) * r.canvas.height;
            const point = r.projectedCoordinatesAtScreen(px, py);
            r.replayZoom = clampViewZoom(value);
            const scale = r.sc(),
                vw = r.viewWorldW();
            r.cameraLeft = r.clampCameraLeft(point.x - (px - r.canvas.width / 2) / scale - vw / 2);
            r.cameraTop = r.clampCameraTop(point.y - py / scale);
            ActiveViewState.minimap?.draw();
        };
        UiRegistry.refs.canvas.addEventListener(
            'wheel',
            (e) => {
                if (UiRuntimeState.value.screen !== 'game' || !ActiveViewState.renderer) return;
                e.preventDefault();
                cancelLaunchHold();
                const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 300 : 1;
                zoomAt(
                    ActiveViewState.renderer.replayZoom * Math.exp(-e.deltaY * units * 0.001),
                    e.clientX,
                    e.clientY,
                );
            },
            { passive: false },
        );
        const handleTouch = (point, event) => {
            if (event.pointerType !== 'touch' || UiRuntimeState.value.screen !== 'game')
                return false;
            if (point.type === 'down')
                touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
            else if (point.type === 'move' && touches.has(event.pointerId))
                touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (touches.size >= 2 && !pinch) {
                cancelLaunchHold();
                ActiveViewState.drag = null;
                const [a, b] = [...touches.values()];
                pinch = {
                    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
                    zoom: ActiveViewState.renderer.replayZoom,
                };
                suppressTouch = true;
            }
            if (pinch && point.type === 'move' && touches.size >= 2) {
                const [a, b] = [...touches.values()];
                zoomAt(
                    (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance,
                    (a.x + b.x) / 2,
                    (a.y + b.y) / 2,
                );
            }
            const consumed = suppressTouch;
            if (point.type === 'up' || point.type === 'cancel') {
                touches.delete(event.pointerId);
                if (touches.size < 2) pinch = null;
                if (!touches.size) suppressTouch = false;
            }
            return consumed;
        };

        const pointerDown = (e) => {
            if (ActiveViewState.drag && ActiveViewState.drag.id !== e.pointerId) return;
            if (ActiveViewState.drag) cancelLaunchHold();
            audioSystem.unlock();
            e.preventDefault();
            if (!ActiveViewState.renderer) return;
            ActiveViewState.drag = {
                id: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                lastX: e.clientX,
                lastY: e.clientY,
                left: ActiveViewState.renderer.cameraLeft,
                top: ActiveViewState.renderer.cameraTop,
                moved: false,
            };
            if (LaunchPresentation.active()) armLaunchHold();
        };

        const pointerMove = (e) => {
            const drag = ActiveViewState.drag,
                r = ActiveViewState.renderer;
            if (!r || !drag || drag.id !== e.pointerId) return;
            e.preventDefault();
            if (drag.launchHold) {
                const [vx, vy] = r.pxToWorld(e.clientX, e.clientY);
                LaunchPresentation.aim(UiController.viewToAuth(vx, vy));
            } else {
                if (
                    !drag.moved &&
                    Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > LAUNCH_HOLD_DRAG_PX
                ) {
                    drag.moved = true;
                    cancelLaunchHold();
                }
                if (drag.moved) {
                    const rect = UiRegistry.refs.canvas.getBoundingClientRect(),
                        dx = ((e.clientX - drag.x) * UiRegistry.refs.canvas.width) / rect.width,
                        dy = ((e.clientY - drag.y) * UiRegistry.refs.canvas.height) / rect.height,
                        scale = r.sc();
                    r.cameraLeft = r.clampCameraLeft(drag.left - dx / scale);
                    r.cameraTop = r.clampCameraTop(drag.top - dy / scale);
                }
            }
            drag.lastX = e.clientX;
            drag.lastY = e.clientY;
        };

        const pointerCancel = (e) => {
            if (ActiveViewState.drag?.id !== e.pointerId) return;
            cancelLaunchHold();
            ActiveViewState.drag = null;
        };

        const pointerUp = (e) => {
            const drag = ActiveViewState.drag;
            if (!drag || drag.id !== e.pointerId) return;
            e.preventDefault();
            ActiveViewState.drag = null;
            if (drag.launchTimer) clearTimeout(drag.launchTimer);
            if (drag.launchHold && ActiveViewState.renderer) {
                const [vx, vy] = ActiveViewState.renderer.pxToWorld(e.clientX, e.clientY);
                LaunchPresentation.release(UiController.viewToAuth(vx, vy));
            }
        };

        RallyGamekit.createDOMInput({
            target: UiRegistry.refs.canvas,
            pointerButtons: { 0: 'battlefield' },
            touchAction: 'none',
            onPointer: (point) => {
                const event = point.originalEvent || point;
                // Points on a hidden battlefield cannot aim: a press there is ignored and a release cancels the hold.
                if (
                    point.type !== 'cancel' &&
                    ActiveViewState.renderer &&
                    !ActiveViewState.renderer.hasDisplayArea()
                ) {
                    if (point.type === 'up') pointerCancel(event);
                    return;
                }
                if (handleTouch(point, event)) return;
                if (point.type === 'down') pointerDown(event);
                else if (point.type === 'move') pointerMove(event);
                else if (point.type === 'up') pointerUp(event);
                else pointerCancel(event);
            },
            onRelease: () => {
                cancelLaunchHold();
                ActiveViewState.drag = null;
                touches.clear();
                pinch = null;
                suppressTouch = false;
            },
        });
    }

    // Frame the first practice once. Player pan and zoom take over immediately.
    static frameOpening(renderer, side, targets) {
        const base = renderer.world.bases[side];
        renderer.replayZoom = DEFAULT_LIVE_ZOOM;
        renderer.resize();
        const points = [base, ...targets];
        const xs = points.map((point) => renderer.viewX(point.x));
        const ys = points.map((point) =>
            BattlefieldProjection.planarY(
                renderer.viewY(point.y),
                renderer.world.terrain.surfaces.heightAt(point.x, point.y),
            ),
        );
        const left = Math.min(...xs),
            right = Math.max(...xs);
        const top = Math.min(...ys),
            bottom = Math.max(...ys);
        if (targets.length) {
            const margin = 110;
            renderer.replayZoom *= Math.min(
                1,
                renderer.canvas.width / renderer.sc() / (right - left + margin * 2),
                renderer.viewWorldH() / (bottom - top + margin * 2),
            );
        }
        renderer.cameraLeft = renderer.clampCameraLeft((left + right - renderer.viewWorldW()) / 2);
        renderer.cameraTop = renderer.clampCameraTop((top + bottom - renderer.viewWorldH()) / 2);
    }

    static renderGame(s) {
        // An already queued snapshot must never switch Result back to Game.
        if (UiRuntimeState.value.screen === 'result') return;
        const side = ConnectionSideUtil.roleSide(ActiveViewState.role);
        if (!MatchLifecycle.activeSession()?.sim) {
            DiagnosticPresentation.presentFatalDiagnostic({
                kind: 'SSALKONGPANG_PRESENTATION_CONTRACT_FATAL',
                build: BUILD_META.id,
                buildMetadata: BUILD_META.snapshot(),
                at: new Date().toISOString(),
                source: 'BattlePresentation.renderGame',
                role: ActiveViewState.role,
                tick: Number(s?.tick) || 0,
                message: 'Live snapshot reached game presentation without an active simulation.',
            });
            return;
        }
        const enteringGame = UiRuntimeState.value.screen !== 'game';
        UiController.setUiScreen('game');
        UiController.closeUiModal('create');
        UiController.closeUiModal('join');
        ActiveViewState.snap = s;
        if (enteringGame)
            requestAnimationFrame(() => ConnectionPresentation.positionP2PHealthNextToMenu());

        const rendererRoleChanged =
            !!ActiveViewState.renderer && ActiveViewState.renderer.role !== ActiveViewState.role;
        if (!ActiveViewState.renderer) {
            ActiveViewState.renderer = new GLRenderer(UiRegistry.refs.canvas);
            LogUtil.log(
                `렌더러 ${ActiveViewState.renderer.backend} · 입력/UI ${STATE_PUBLISH_HZ}Hz · Render Target ${ActiveSimulationTiming.tps()}Hz · 시뮬 ${ActiveSimulationTiming.tps()}TPS · 렌더 rAF 60Hz+`,
            );
        }
        ActiveViewState.renderer.role = ActiveViewState.role;
        // Live gameplay owns its faction strictly from role. Replay-only fields must never
        // leak into host/guest colors, FoW ownership or minimap ownership.
        ActiveViewState.renderer.replayPerspectiveSide = null;
        ActiveViewState.renderer.replayOrientationRole = null;
        ActiveViewState.renderer.replayVisionMode = null;
        ActiveViewState.renderer.replayObserverAll = false;
        if (!ActiveViewState.minimap)
            ActiveViewState.minimap = new MiniMap(UiRegistry.refs.minimapCanvas);
        ActiveViewState.renderer.startLoop();
        ActiveViewState.renderer.setSnapshot(s, {
            liveTargets: true,
            snapTargets: rendererRoleChanged,
        });
        MatchLifecycle.activeSession()?.flushPresentationEvents(s);
        if (enteringGame) {
            const stage = campaignStage(MatchLifecycle.activeSession()?.matchConfig?.campaignStage);
            if (stage?.practice && s.campaignPractice?.doneTick === null)
                LaunchPresentation.card = stage.practice.card;
        }
        LaunchPresentation.render(s, side);
        if (enteringGame) {
            const renderer = ActiveViewState.renderer;
            const session = MatchLifecycle.activeSession();
            const stage = campaignStage(session.matchConfig?.campaignStage);
            this.frameOpening(renderer, side, CampaignPresentation.openingTargets(stage, s));
        }
        ActiveViewState.minimap.set(ActiveViewState.renderer, s);
        ActiveViewState.minimap.draw();
        audioSystem.processSnapshot(s, ActiveViewState.renderer);
    }
}

const UI_MODAL_DIALOG_KEYS = Object.freeze({ create: 'createDialog', join: 'joinDialog' });

class ActiveSimulationTiming {
    static tps() {
        // Query the real active GameSession. `runtime` was a refactor-only phantom owner.
        const active =
            typeof MatchLifecycle !== 'undefined' ? MatchLifecycle.activeSession() : null;
        return RangeUtil.clamp(
            Math.round(
                Number(
                    active?.sim?.tps ||
                        active?.roundRules?.simulation?.tps ||
                        active?.matchConfig?.simulationTps ||
                        UiRuntimeState.value?.settings?.simulationTps ||
                        SIM_TPS,
                ),
            ),
            10,
            30,
        );
    }
    static tickMs() {
        return 1000 / this.tps();
    }
    static ticksToSeconds(ticks) {
        return Number(ticks || 0) / this.tps();
    }
    static elapsedMinutes(ticks) {
        return Math.max(1 / this.tps(), Number(ticks || 0) / this.tps()) / 60;
    }
}

UiRegistry.refs.joinConfirm.addEventListener('click', (e) => {
    e.preventDefault();
    if (!UiRegistry.refs.joinConfirm.disabled) MatchLifecycle.submitJoinRoom();
});

UiRegistry.refs.room.oninput = () => {
    UiRegistry.refs.room.value = UiRegistry.refs.room.value.replace(/\D/g, '').slice(0, 4);
    if (UiRegistry.refs.joinError.textContent) UiRegistry.refs.joinError.textContent = '';
};

UiRegistry.refs.room.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        if (!UiRegistry.refs.joinConfirm.disabled) MatchLifecycle.submitJoinRoom();
    }
});

UiRegistry.refs.createRetry.onclick = () => MatchLifecycle.beginCreateRoom();
UiRegistry.refs.createClose.onclick = () => MatchLifecycle.cancelOnlinePreparation();
UiRegistry.refs.joinClose.onclick = () => MatchLifecycle.cancelOnlinePreparation();
for (const dialog of [UiRegistry.refs.createDialog, UiRegistry.refs.joinDialog]) {
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) MatchLifecycle.cancelOnlinePreparation();
    });
    dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        MatchLifecycle.cancelOnlinePreparation();
    });
}
/*
 * 게임 입력 계약
 * 1) 일반 UI 선택/버튼은 click 확정 후 처리한다. 스크롤 시작(pointerdown)은 선택이 아니다.
 * 2) 동적 버튼은 안정적인 부모에 click 이벤트를 위임한다.
 * 3) 동적 TPS 시뮬레이션 렌더는 동일한 인터랙티브 DOM을 재생성하지 않는다.
 * 4) Guest 권위 입력은 proposal → Host commit → ACK/수렴 경로만 사용한다.
 */

UiRegistry.refs.matchMenuReplaySaveBtn?.addEventListener('click', () => {
    const data = ReplayPresentation.currentReplayPayload();
    if (data) ReplayPresentation.downloadReplay(data);
    else LogUtil.log('아직 저장할 전투 리플레이가 없습니다.');
});
UiRegistry.refs.matchMenuSurrenderBtn?.addEventListener('click', () =>
    MatchLifecycle.requestMatchSurrender(),
);
UiRegistry.refs.matchMenuLeaveBtn?.addEventListener('click', () => {
    if (ReplayPresentation.replayPlayer) {
        MatchLifecycle.closeMatchMenu();
        ReplayPresentation.stopReplay();
        return;
    }
    MatchLifecycle.requestMatchSurrender({ leave: true });
});
UiRegistry.refs.disconnectReconnectBtn?.addEventListener(
    'click',
    ConnectionPresentation.requestConnectionReconnect,
);
UiRegistry.refs.disconnectSurrenderBtn?.addEventListener('click', () =>
    MatchLifecycle.requestMatchSurrender({ leave: true }),
);
setInterval(ConnectionPresentation.renderConnectionGate, 100);
setInterval(() => {
    if (UiRuntimeState.value.screen === 'game' && ConnectionPresentation.lastP2PHealthInfo)
        ConnectionPresentation.renderP2PHealth(
            ConnectionPresentation.lastP2PHealthInfo,
            ConnectionPresentation.lastP2PHealthLocal,
        );
}, 250);

UiRegistry.refs.replaySaveBtn?.addEventListener('click', () => {
    const data = ReplayPresentation.currentReplayPayload();
    if (!data) {
        LogUtil.log('저장할 리플레이가 없습니다.');
        return;
    }
    ReplayPresentation.downloadReplay(data);
});
UiRegistry.refs.replayWatchBtn?.addEventListener('click', () => {
    const data = ReplayPresentation.currentReplayPayload();
    if (!data) {
        LogUtil.log('재생할 리플레이가 없습니다.');
        return;
    }
    ReplayPresentation.startReplay(data);
});
UiRegistry.refs.replayOpenBtn?.addEventListener('click', () =>
    UiRegistry.refs.replayFileInput?.click(),
);
UiRegistry.refs.replayFileInput?.addEventListener('change', async () => {
    const file = UiRegistry.refs.replayFileInput.files?.[0];
    if (!file) return;
    // The file picker is in settings. Close that route before replay or a title error is shown.
    LaunchScreens.replace('');
    ReplayPresentation.clearReplayImportError();
    try {
        const data = JSON.parse(await file.text());
        const started = ReplayPresentation.startReplay(data, {
            onError: (error) => ReplayPresentation.showReplayImportError(error),
        });
        if (started) ReplayPresentation.clearReplayImportError();
    } catch (e) {
        LogUtil.log(`⚠ 리플레이 열기 실패 · ${e.message || e}`);
        ReplayPresentation.showReplayImportError(e);
    } finally {
        UiRegistry.refs.replayFileInput.value = '';
    }
});
UiRegistry.refs.replayPlayPauseBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setPlaying(!ReplayPresentation.replayPlayer.playing),
);
UiRegistry.refs.replaySpeed?.addEventListener('change', () =>
    ReplayPresentation.replayPlayer?.setSpeed(UiRegistry.refs.replaySpeed.value),
);
class ReplayInteraction {
    static seekSeconds(seconds, { resumePlaying = null } = {}) {
        if (!ReplayPresentation.replayPlayer) return;
        const targetTick = Math.round(
            RangeUtil.clamp(
                Number(seconds) || 0,
                0,
                ReplayPresentation.replayPlayer.endTick / ActiveSimulationTiming.tps(),
            ) * ActiveSimulationTiming.tps(),
        );
        const shouldResume =
            resumePlaying == null ? !!ReplayPresentation.replayPlayer.playing : !!resumePlaying;
        try {
            if ((ReplayPresentation.replayPlayer.sim?.tick || 0) !== targetTick)
                ReplayPresentation.timeline.seek(targetTick);
        } catch (error) {
            LogUtil.log(`⚠ 리플레이 시간 이동 실패 · ${error.message || error}`);
            if (UiRegistry.refs.replayTimeInput)
                UiRegistry.refs.replayTimeInput.value = ReplayPresentation.formatReplayTime(
                    ReplayPresentation.replayPlayer.sim?.tick || 0,
                );
        }
        ReplayPresentation.replayPlayer.setPlaying(
            shouldResume &&
                (ReplayPresentation.replayPlayer.sim?.tick || 0) <
                    ReplayPresentation.replayPlayer.endTick,
        );
        ReplayPresentation.syncReplayControls();
    }
    static parseTimeInput(value) {
        const raw = String(value || '').trim();
        if (!raw) return null;
        if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
        const m = raw.match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/);
        if (!m) return null;
        return Number(m[1]) * 60 + Number(m[2]) + Number('0.' + (m[3] || '0'));
    }
}
UiRegistry.refs.replayTimeline?.addEventListener('pointerdown', () => {
    if (!ReplayPresentation.replayPlayer) return;
    ReplayPresentation.replayTimelineDragging = true;
    if (ReplayPresentation.replayTimelineResumePlaying == null)
        ReplayPresentation.replayTimelineResumePlaying = !!ReplayPresentation.replayPlayer.playing;
    ReplayPresentation.replayPlayer.setPlaying(false);
});
UiRegistry.refs.replayTimeline?.addEventListener('input', () => {
    if (!ReplayPresentation.replayPlayer) return;
    ReplayPresentation.replayTimelineDragging = true;
    if (UiRegistry.refs.replayTime)
        UiRegistry.refs.replayTime.textContent = `${ReplayPresentation.formatReplayTime((Number(UiRegistry.refs.replayTimeline.value) || 0) * ActiveSimulationTiming.tps())} / ${ReplayPresentation.formatReplayTime(ReplayPresentation.replayPlayer.endTick)}`;
});
class ReplayTimelineInteraction {
    static commit() {
        if (!ReplayPresentation.replayPlayer || !UiRegistry.refs.replayTimeline) return;
        const sec = Number(UiRegistry.refs.replayTimeline.value) || 0;
        const resumePlaying =
            ReplayPresentation.replayTimelineResumePlaying == null
                ? !!ReplayPresentation.replayPlayer.playing
                : ReplayPresentation.replayTimelineResumePlaying;
        ReplayPresentation.replayTimelineDragging = false;
        ReplayPresentation.replayTimelineResumePlaying = null;
        ReplayInteraction.seekSeconds(sec, { resumePlaying });
    }
}
// Range controls already emit one `change` at commit time for mouse/touch/keyboard.
// Do not also seek on pointerup: that would replay the same expensive seek twice.
UiRegistry.refs.replayTimeline?.addEventListener('change', ReplayTimelineInteraction.commit);
UiRegistry.refs.replayTimeline?.addEventListener('pointercancel', () => {
    ReplayPresentation.replayTimelineDragging = false;
    if (ReplayPresentation.replayPlayer && ReplayPresentation.replayTimelineResumePlaying != null)
        ReplayPresentation.replayPlayer.setPlaying(ReplayPresentation.replayTimelineResumePlaying);
    ReplayPresentation.replayTimelineResumePlaying = null;
    ReplayPresentation.syncReplayControls();
});
UiRegistry.refs.replayTimeGoBtn?.addEventListener('click', () => {
    const sec = ReplayInteraction.parseTimeInput(UiRegistry.refs.replayTimeInput?.value);
    if (sec == null) {
        LogUtil.log('시간 형식은 MM:SS 또는 초 단위로 입력하세요.');
        return;
    }
    ReplayInteraction.seekSeconds(sec);
});
UiRegistry.refs.replayTimeInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') UiRegistry.refs.replayTimeGoBtn?.click();
});
UiRegistry.refs.replayStepBackBtn?.addEventListener('click', () =>
    ReplayInteraction.seekSeconds(
        (ReplayPresentation.replayPlayer?.sim?.tick || 0) / ActiveSimulationTiming.tps() - 5,
    ),
);
UiRegistry.refs.replayStepForwardBtn?.addEventListener('click', () =>
    ReplayInteraction.seekSeconds(
        (ReplayPresentation.replayPlayer?.sim?.tick || 0) / ActiveSimulationTiming.tps() + 5,
    ),
);
UiRegistry.refs.replayStepBack30Btn?.addEventListener('click', () =>
    ReplayInteraction.seekSeconds(
        (ReplayPresentation.replayPlayer?.sim?.tick || 0) / ActiveSimulationTiming.tps() - 30,
    ),
);
UiRegistry.refs.replayStepForward30Btn?.addEventListener('click', () =>
    ReplayInteraction.seekSeconds(
        (ReplayPresentation.replayPlayer?.sim?.tick || 0) / ActiveSimulationTiming.tps() + 30,
    ),
);
UiRegistry.refs.replayHostViewBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setViewMode('host'),
);
UiRegistry.refs.replayGuestViewBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setViewMode('guest'),
);
UiRegistry.refs.replayAllViewBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setViewMode('all'),
);
UiRegistry.refs.replayHostOrientationBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setOrientation('host'),
);
UiRegistry.refs.replayGuestOrientationBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setOrientation('guest'),
);
UiRegistry.refs.replayZoomOutBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setZoom((ReplayPresentation.replayPlayer.zoom || 1) - 0.2),
);
UiRegistry.refs.replayZoomInBtn?.addEventListener('click', () =>
    ReplayPresentation.replayPlayer?.setZoom((ReplayPresentation.replayPlayer.zoom || 1) + 0.2),
);
UiRegistry.refs.replayExitBtn?.addEventListener('click', ReplayPresentation.stopReplay);

// AI, public matchmaking and friend rooms keep distinct return routes.
DomUtil.byId('singleStartCancel').addEventListener('click', () =>
    MatchLifecycle.cancelSingleStart(),
);
DomUtil.byId('singleStartRetry').addEventListener('click', () => MatchLifecycle.retrySingleStart());
DomUtil.byId('singleStartDialog').addEventListener('cancel', (event) => {
    event.preventDefault();
    MatchLifecycle.cancelSingleStart();
});
window.addEventListener('hashchange', () => {
    const attempt = MatchLifecycle.singleMatch;
    const intent = attempt?.intent ?? MatchLifecycle.singleStart.intent;
    if (intent && intent.route !== location.hash) MatchLifecycle.cancelSingleStart();
});

UiController.bindImmediateButton(UiRegistry.refs.rematch, () => {
    const stage = campaignStage(MatchLifecycle.selectedCampaign);
    if (stage) MatchLifecycle.startCampaignStage(stage);
    else if (MatchLifecycle.singleMatch) {
        MatchLifecycle.leaveMatch();
        LaunchScreens.actions.startAiMatch();
    } else if (ActiveViewState.transport?.matchNamespace) {
        MatchLifecycle.leaveMatch();
        LaunchScreens.replace('online');
        LaunchScreens.actions.startOnlineMatch();
    } else {
        MatchLifecycle.leaveMatch();
        LaunchScreens.replace('friend');
    }
});
BattlePresentation.setupCanvas();

// Recovery initiation must mirror a real multiplayer client:
// only the session controlled by this UI/tab initiates recovery.
// In single player this is whichever role the human selected.
// The AI remains the opposite real WebRTC peer.

document.addEventListener('visibilitychange', () => {
    recordRecovery(
        'page.visibility',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
        { visibility: document.visibilityState },
    );
    AppLifecycle.applyPageVisibility();
});

document.addEventListener('freeze', () => {
    recordRecovery(
        'page.freeze',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
    );
    AppLifecycle.invalidateLiveConnectionForLifecycle('page-freeze');
});

document.addEventListener('resume', () => {
    recordRecovery(
        'page.resume',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
    );
});

window.addEventListener('pagehide', (e) => {
    recordRecovery(
        'page.pagehide',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
        { persisted: !!e.persisted },
    );
    if (e.persisted) AppLifecycle.invalidateLiveConnectionForLifecycle('pagehide-bfcache');
});
window.addEventListener('pageshow', (e) => {
    recordRecovery(
        'page.pageshow',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
        { persisted: !!e.persisted },
    );
    if (document.visibilityState === 'visible' && AppLifecycle.pageHiddenAtWall)
        AppLifecycle.applyPageVisibility();
});
window.addEventListener('focus', () => {
    recordRecovery(
        'page.focus',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
    );
    if (document.visibilityState === 'visible' && AppLifecycle.pageHiddenAtWall)
        AppLifecycle.applyPageVisibility();
});
window.addEventListener('blur', () => {
    recordRecovery(
        'page.blur',
        RecoveryTelemetry.localRecoverySession?.(),
        RecoveryTelemetry.localRecoverySession?.()?.transport,
    );
});

// 페이지가 실제로 사용자에게 보여지는 동안 화면 자동 꺼짐을 최대한 방지한다.
AppLifecycle.requestScreenWakeLock();

/* Title-screen procedural scene. Pure presentation: fixed local paths, no StrategySim state. */
(function initTitleScene() {
    const canvas = document.getElementById('titleSceneCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const agents = [
        { lane: 0.21, p: 0.02, s: 0.02, type: 'seed', team: 0 },
        { lane: 0.21, p: 0.19, s: 0.017, type: 'bug', team: 0 },
        { lane: 0.21, p: 0.39, s: 0.014, type: 'moth', team: 0 },
        { lane: 0.5, p: 0.08, s: 0.018, type: 'bug', team: 0 },
        { lane: 0.5, p: 0.29, s: 0.015, type: 'seed', team: 0 },
        { lane: 0.5, p: 0.67, s: -0.016, type: 'bug', team: 1 },
        { lane: 0.79, p: 0.13, s: 0.016, type: 'moth', team: 0 },
        { lane: 0.79, p: 0.75, s: -0.019, type: 'seed', team: 1 },
        { lane: 0.79, p: 0.92, s: -0.015, type: 'bug', team: 1 },
        { lane: 0.21, p: 0.82, s: -0.017, type: 'moth', team: 1 },
        { lane: 0.5, p: 0.88, s: -0.013, type: 'seed', team: 1 },
    ];
    function resize() {
        const r = canvas.getBoundingClientRect(),
            dpr = Math.min(1.6, window.devicePixelRatio || 1);
        const w = Math.max(1, Math.floor(r.width * dpr)),
            h = Math.max(1, Math.floor(r.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        return { w, h, dpr };
    }
    function pathPoint(t, lane, w, h) {
        const x = w * (0.07 + 0.86 * t),
            baseY = h * (0.88 - 0.76 * t),
            curve = Math.sin(t * Math.PI * 1.35 + lane * 3.2) * h * 0.055;
        return { x, y: baseY + (lane - 0.5) * h * 0.42 + curve };
    }
    function drawLeafUnit(x, y, r, team, phase) {
        const body = team === 0 ? '#4d8d4b' : '#b75749',
            dark = team === 0 ? '#214f34' : '#6e302b';
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(phase) * 0.18);
        ctx.fillStyle = '#173b2230';
        ctx.beginPath();
        ctx.ellipse(2, r * 0.8, r * 1.05, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.78, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark;
        ctx.lineWidth = Math.max(1, r * 0.13);
        ctx.beginPath();
        ctx.moveTo(-r * 0.15, -r * 0.3);
        ctx.lineTo(r * 0.95, -r * 0.95);
        ctx.stroke();
        ctx.fillStyle = '#9ed86e';
        ctx.beginPath();
        ctx.ellipse(r * 0.72, -r * 0.9, r * 0.62, r * 0.26, -0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    function drawBug(x, y, r, team, phase) {
        const body = team === 0 ? '#6aa94e' : '#c66a52',
            dark = team === 0 ? '#315d31' : '#71382f';
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(phase * 0.7) * 0.12);
        ctx.fillStyle = '#173b2230';
        ctx.beginPath();
        ctx.ellipse(2, r * 0.8, r * 1.1, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark;
        ctx.lineWidth = Math.max(1, r * 0.12);
        for (const sy of [-0.45, 0, 0.45]) {
            ctx.beginPath();
            ctx.moveTo(-r * 0.55, r * sy);
            ctx.lineTo(-r * 1.05, r * (sy + 0.2));
            ctx.moveTo(r * 0.55, r * sy);
            ctx.lineTo(r * 1.05, r * (sy + 0.2));
            ctx.stroke();
        }
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.72, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e9d874';
        ctx.beginPath();
        ctx.arc(0, -r * 0.64, r * 0.19, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    function drawMoth(x, y, r, team, phase) {
        const body = team === 0 ? '#4f9a75' : '#c56d63';
        ctx.save();
        ctx.translate(x, y - Math.sin(phase * 2) * r * 0.28);
        ctx.fillStyle = '#173b2230';
        ctx.beginPath();
        ctx.ellipse(2, r * 1.25, r * 1.15, r * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = team === 0 ? '#c7efd0' : '#ffd5c8';
        const flap = 0.62 + 0.22 * Math.sin(phase * 3);
        for (const sx of [-1, 1]) {
            ctx.save();
            ctx.scale(sx, 1);
            ctx.rotate(-0.3 * flap);
            ctx.beginPath();
            ctx.ellipse(r * 0.7, -r * 0.15, r * 0.72, r * 0.38, -0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.28, r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    function frame(ms) {
        const { w, h } = resize();
        if (UiRuntimeState.value.screen === 'lobby') {
            ctx.clearRect(0, 0, w, h);
            const g = ctx.createLinearGradient(0, 0, w, h);
            g.addColorStop(0, '#b9dba6');
            g.addColorStop(0.58, '#8fc48d');
            g.addColorStop(1, '#6eaa83');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
            // terrain patches
            ctx.fillStyle = '#dfe5a7';
            for (let i = 0; i < 7; i++) {
                const x = w * (0.12 + ((i * 0.137) % 0.82)),
                    y = h * (0.12 + (((i * 37) % 73) / 100) * 0.76);
                ctx.beginPath();
                ctx.ellipse(x, y, w * 0.08, h * 0.04, ((i % 3) - 0.8) * 0.4, 0, Math.PI * 2);
                ctx.fill();
            }
            // river
            ctx.strokeStyle = '#7fc4dd';
            ctx.lineWidth = Math.max(10, w * 0.055);
            ctx.lineCap = 'round';
            ctx.globalAlpha = 0.82;
            ctx.beginPath();
            ctx.moveTo(w * 0.02, h * 0.38);
            ctx.bezierCurveTo(w * 0.28, h * 0.25, w * 0.55, h * 0.72, w * 0.98, h * 0.53);
            ctx.stroke();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = '#dff6ff88';
            ctx.lineWidth = Math.max(2, w * 0.008);
            ctx.beginPath();
            ctx.moveTo(w * 0.02, h * 0.36);
            ctx.bezierCurveTo(w * 0.28, h * 0.23, w * 0.55, h * 0.7, w * 0.98, h * 0.51);
            ctx.stroke();
            // three strategic lanes
            ctx.setLineDash([Math.max(4, w * 0.012), Math.max(5, w * 0.016)]);
            ctx.lineWidth = Math.max(1, w * 0.003);
            ctx.strokeStyle = '#f7ffe377';
            for (const lane of [0.21, 0.5, 0.79]) {
                ctx.beginPath();
                for (let i = 0; i <= 28; i++) {
                    const p = pathPoint(i / 28, lane, w, h);
                    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
                }
                ctx.stroke();
            }
            ctx.setLineDash([]);
            // rally flag at center
            const c = pathPoint(0.5, 0.5, w, h);
            const pulse = 1 + Math.sin(ms * 0.004) * 0.06;
            ctx.strokeStyle = '#fffbd0';
            ctx.lineWidth = Math.max(2, w * 0.005);
            ctx.beginPath();
            ctx.arc(c.x, c.y, w * 0.048 * pulse, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = '#214b32';
            ctx.lineWidth = Math.max(2, w * 0.006);
            ctx.beginPath();
            ctx.moveTo(c.x, c.y + h * 0.055);
            ctx.lineTo(c.x, c.y - h * 0.075);
            ctx.stroke();
            ctx.fillStyle = '#f3b63e';
            ctx.beginPath();
            ctx.moveTo(c.x, c.y - h * 0.075);
            ctx.lineTo(c.x + w * 0.07, c.y - h * 0.055);
            ctx.lineTo(c.x + w * 0.05, c.y - h * 0.018);
            ctx.lineTo(c.x, c.y - h * 0.035);
            ctx.closePath();
            ctx.fill();
            // units
            const t = ms / 1000;
            for (let i = 0; i < agents.length; i++) {
                const a = agents[i];
                let p = (a.p + t * a.s) % 1;
                if (p < 0) p += 1;
                const pt = pathPoint(p, a.lane, w, h);
                const r = Math.max(5, Math.min(w, h) * (0.025 + (i % 3) * 0.002));
                if (a.type === 'bug') drawBug(pt.x, pt.y, r, a.team, t + i);
                else if (a.type === 'moth') drawMoth(pt.x, pt.y, r, a.team, t + i);
                else drawLeafUnit(pt.x, pt.y, r, a.team, t + i);
            }
            // bases
            for (const [x, y, team] of [
                [w * 0.08, h * 0.87, 0],
                [w * 0.91, h * 0.13, 1],
            ]) {
                ctx.fillStyle = team === 0 ? '#e5f1d3' : '#f3d2c9';
                ctx.strokeStyle = team === 0 ? '#356c47' : '#9d4d43';
                ctx.lineWidth = Math.max(2, w * 0.005);
                ctx.beginPath();
                ctx.arc(x, y, w * 0.055, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = ctx.strokeStyle;
                ctx.beginPath();
                ctx.arc(x, y, w * 0.019, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        if (UiRuntimeState.value.screen !== 'lobby') {
            setTimeout(() => requestAnimationFrame(frame), 320);
        } else {
            requestAnimationFrame(frame);
        }
    }
    requestAnimationFrame(frame);
})();

// Deployment metadata is optional diagnostics. Its fetch never gates game startup.

BuildMetadataPresentation.renderBuildMetadata();
void BUILD_META.load().then(() => BuildMetadataPresentation.renderBuildMetadata());

const createShowcaseRenderer = (canvas, fxCanvas) => {
    const renderer = new GLRenderer(canvas, { deferLoop: true, showcase: true, fxCanvas });
    if (new URLSearchParams(location.search).has('debug')) renderer.prepareWorldMaterials();
    return renderer;
};
let campaignProgress;
let roster;
// Game metrics (src/session/usage-metrics.js). Only the title app creates it, so a debug address sends nothing.
let usageMetrics = null;
// A debug address (`?debug=1&scene=…`) opens one scene of src/debug-scenes.js instead of the title and match flow.
// It and automated tests (navigator.webdriver) keep the player saves in memory, so they never touch the real ones.
const debugAddress = new URLSearchParams(location.search).has('debug');
const playerSaves = openPlayerSaves(RallyGamekit, {
    isolated: debugAddress || navigator.webdriver === true,
});
let guestProfileStore;
function rallyGuestProfile() {
    return (guestProfileStore ??= RallyNetcode.createGuestProfile({
        gameCode: ONLINE_GAME_CODE,
        locale,
    }));
}
function guestProfileLabel(profile, fallback) {
    if (!profile) return translate(fallback);
    const tag = RallyNetcode.formatGuestDisplayTag(profile.displayId);
    return `${profile.nickname}${tag ?? ''}`;
}

if (debugAddress) {
    // Check screens have no switch for the music, so they stay without it.
    musicPlayer.setEnabled(false);
    void AppLifecycle.openDebugScene(createShowcaseRenderer);
} else void startTitleApp();

async function startTitleApp() {
    if (window.__RALLY_STARTUP__.phase === 'failed') return;
    roster = new Roster(playerSaves.roster);
    campaignProgress = new CampaignProgress(roster, playerSaves.hints);
    // The title screens and the deck read the unlocks, so the records load before the boot and the screens start.
    await Promise.all([
        roster.load(),
        loadPlayerSave(playerSaves.decks, '덱 편성'),
        loadPlayerSave(playerSaves.hints, '안내 표시'),
        loadPlayerSave(playerSaves.sound, '소리 설정'),
    ]);
    // Only an off switch is applied here: turning on would open the audio before the first touch.
    if (playerSaves.sound.data?.effects === false) audioSystem.setEnabled(false);
    musicPlayer.setEnabled(playerSaves.sound.data?.music ?? true);
    // Keeps a sound switch for the next visit; an unreadable record stays as it is.
    const keepSound = (key, on) => {
        const sound = playerSaves.sound;
        if (sound.data && !sound.locked)
            void updatePlayerSave(sound, (draft) => {
                draft[key] = on;
            }).catch((error) => console.warn('소리 설정 저장 실패', error));
    };
    playerSaves.roster.onExternalChange(() => void roster.load());
    // Automated tests (navigator.webdriver) keep the batches in memory instead of the collection server.
    usageMetrics = new RallyUsageMetrics({
        locale,
        gamekit: RallyGamekit,
        version: PRODUCT_VERSION,
        isolated: navigator.webdriver === true,
    });
    const dev = readDevQuery(location.search);
    // `?unlock=all` (testing): every stage opens, every card is usable, and nothing is recorded.
    CampaignActs.unlockAll = dev.unlockAll;
    if (dev.unlockAll) campaignProgress.enableDebugUnlock();
    if (dev.tps) UiController.setStartSimulationTps(dev.tps);
    if (dev.netcode) setNetcodeMode(dev.netcode);
    const leaveSetup = () => {
        audioSystem.unlock();
    };
    DeckEditor.install({
        store: playerSaves.decks,
        types: () => LaunchRules.deck,
        heroes: () => LaunchRules.heroTypes,
        starter: () => LaunchRules.starterDeck,
        limit: LaunchRules.deckLimit,
        heroLimit: LaunchRules.deckHeroLimit,
        nameOf: (type) => translate(UnitDefinition.get(type)?.name || type),
        statsOf: (type) => ({ ...LaunchRules.payload(type), ...UnitDefinition.get(type) }),
        infoOf: (type) => LaunchScreens.grainInfo(type),
        // A match-only card needs no campaign reward.
        isUnlocked: (type) =>
            LaunchRules.isVersusOnly(type) || campaignProgress.debugUnlocked || roster.owns(type),
        isTemporary: () => campaignProgress.debugUnlocked,
        unlockHint: (type) => {
            const stage = campaignProgress.unlockStage(type);
            return stage ? msg('{0} 클리어 시 해금', translate(stage.title)) : '';
        },
        renderDetails: (type, host) => LaunchScreens.renderCardDetail(type, host),
        portraitOf: (type) => grainPortrait(type, window.RallyVectorAssets[type]),
    });
    CampaignDeck.install({
        roster,
        owns: (type) => campaignProgress.debugUnlocked || roster.owns(type),
        temporary: () => campaignProgress.debugUnlocked,
        heroTypes: LaunchRules.heroTypes,
        nameOf: (type) => translate(UnitDefinition.get(type)?.name || type),
        statsOf: (type) => ({ ...LaunchRules.payload(type), ...UnitDefinition.get(type) }),
        portraitOf: (type) => grainPortrait(type, window.RallyVectorAssets[type]),
    });
    CampaignUpgradeSheet.install({
        roster,
        owns: (type) => campaignProgress.debugUnlocked || roster.owns(type),
        temporary: () => campaignProgress.debugUnlocked,
        heroTypes: LaunchRules.heroTypes,
        nameOf: (type) => translate(UnitDefinition.get(type)?.name || type),
        portraitOf: (type) => grainPortrait(type, window.RallyVectorAssets[type]),
        upgradeOf: (type) => UnitDefinition.get(type)?.campaignUpgrade ?? null,
        cards: () => LaunchRules.deck,
    });
    const showcaseSurface = createShowcaseHost(createShowcaseRenderer);
    addEventListener('pagehide', (event) => {
        if (!event.persisted) showcaseSurface.dispose();
    });
    const presence = new OnlineQueuePresence((status) => {
        const label = DomUtil.byId('onlineQueueStatus');
        const text = {
            checking: '매칭 상태 확인 중…',
            waiting: '대전 상대가 기다리는 중',
            empty: '아직 대기 중인 상대가 없어요',
            unknown: '매칭 상태를 확인할 수 없어요',
        };
        label.textContent = translate(text[status]);
    });
    const syncPresence = () =>
        presence.setActive(
            document.visibilityState === 'visible' &&
                LaunchScreens.navigation?.snapshot().screen === 'versus',
        );
    const guestName = DomUtil.byId('rallyGuestName');
    const guestNick = DomUtil.byId('rallyGuestNickname');
    const guestId = DomUtil.byId('rallyGuestId');
    const guestMessage = DomUtil.byId('rallyGuestFeedback');
    const renderGuestProfile = () => {
        const profile = rallyGuestProfile().get();
        guestName.textContent = guestProfileLabel(profile, '나');
        guestNick.value = profile.nickname;
        guestId.textContent = RallyNetcode.formatGuestDisplayTag(profile.displayId) ?? '';
    };
    DomUtil.byId('rallyGuestForm').addEventListener('submit', (event) => {
        event.preventDefault();
        try {
            rallyGuestProfile().setNickname(guestNick.value);
            renderGuestProfile();
            guestNick.removeAttribute('aria-invalid');
            guestMessage.textContent = translate('닉네임을 저장했어요.');
        } catch {
            guestNick.setAttribute('aria-invalid', 'true');
            guestMessage.textContent = translate(
                '글자·숫자·공백·하이픈·밑줄로 16자까지 입력해 주세요.',
            );
        }
    });
    guestNick.addEventListener('input', () => {
        guestNick.removeAttribute('aria-invalid');
        guestMessage.textContent = '';
    });
    const online = new OnlineMatchSearch({
        findRoom: (options) => RallyNetcode.findOneToOneRoom(options),
        join: (invite, controls) => {
            MatchLifecycle.connect(
                invite.role === 'join' ? 'guest' : 'host',
                invite.room,
                'own',
                invite,
                controls,
            );
        },
        dispose: (session, { notifyPeer }) => {
            if (ActiveViewState.session !== session) return;
            if (notifyPeer && !session.sim?.tick) session.transport.announceOnlineExit();
            MatchLifecycle.disposeMatches('online-search-ended');
            ActiveViewState.roomCode = '';
            ConnectionPresentation.hideP2PHealth();
        },
        render: ({
            text,
            showVersus,
            countdown,
            canSearch,
            failed,
            showWait,
            showAi,
            opponentProfile,
        }) => {
            const $ = DomUtil.byId;
            $('onlineMatchStatus').textContent = text;
            $('onlineMatchVersus').hidden = !showVersus;
            const myName = showVersus ? guestProfileLabel(rallyGuestProfile().get(), '나') : '';
            const opponentName = showVersus ? guestProfileLabel(opponentProfile, '상대') : '';
            const sameLabel = showVersus && opponentProfile && myName === opponentName;
            $('onlineMatchMyName').textContent = sameLabel
                ? `${translate('나')}: ${myName}`
                : myName;
            $('onlineMatchOpponentName').textContent = sameLabel
                ? `${translate('상대')}: ${opponentName}`
                : opponentName;
            $('onlineMatchCountdown').hidden = !countdown;
            $('onlineMatchCountdown').textContent = countdown || '';
            const retry = $('onlineMatchRetry');
            retry.textContent = translate(failed ? '다시 찾기' : '상대 찾기');
            retry.hidden = !canSearch;
            $('onlineMatchKeepWaiting').hidden = !showWait;
            $('onlineMatchAi').hidden = !showAi;
            $('onlineMatchCancel').textContent = translate(canSearch ? '돌아가기' : '취소');
            if (failed && LaunchScreens.navigation.snapshot().screen === 'online') retry.focus();
        },
    });
    document.addEventListener('visibilitychange', syncPresence);
    window.addEventListener('pageshow', syncPresence);
    window.addEventListener('pagehide', () => {
        presence.setActive(false);
        online.cancel();
    });
    LaunchScreens.install({
        createNavigation: RallyGamekit.createNavigation,
        showcaseSurface,
        actions: {
            campaignProgress,
            roster,
            // The next stage opens on its chapter's briefing, on the same page.
            openCampaignStage: (chapterId, stageId) => {
                MatchLifecycle.leaveMatch();
                LaunchScreens.navigation.replace({
                    screen: 'campaign',
                    item: chapterId,
                    query: `stage=${encodeURIComponent(stageId)}`,
                });
            },
            sunshine: () => roster.sunshine,
            difficulty: () => roster.difficulty,
            setDifficulty: (id) => roster.setDifficulty(id),
            isHardCleared: (stageId) => roster.isHardCleared(stageId),
            startCampaignStage: (stage) => {
                leaveSetup();
                MatchLifecycle.startCampaignStage(stage);
            },
            openRewardDeck: (type) => DeckEditor.open(type),
            openCampaignDeck: (stage, done) => CampaignDeck.open(stage, done),
            openCampaignUpgrades: (done) => CampaignUpgradeSheet.open(done),
            campaignDeckOf: (stage) => CampaignDeck.deckOf(stage),
            selectCampaign: (id) => {
                MatchLifecycle.selectedCampaign = id;
            },
            onScreen: (screen) => {
                syncPresence();
                if (screen === 'versus') {
                    renderGuestProfile();
                    guestMessage.textContent = '';
                    guestNick.removeAttribute('aria-invalid');
                }
                usageMetrics?.screen(screen);
            },
            inMatch: () => UiRuntimeState.value.screen === 'game',
            hasResult: () => UiRuntimeState.value.screen === 'result',
            startAiMatch: () => {
                leaveSetup();
                MatchLifecycle.startSinglePlayerWebRTC(
                    MatchLifecycle.selectedCampaign ? 'host' : dev.role || 'host',
                );
            },
            openMenu: () => {
                if (UiRuntimeState.value.modal !== 'match-menu') MatchLifecycle.openMatchMenu();
            },
            closeMenu: () => {
                if (UiRuntimeState.value.modal === 'match-menu') MatchLifecycle.closeMatchMenu();
            },
            grains: () => [...LaunchRules.heroTypes, ...LaunchRules.deck],
            grainName: (t) => translate(UnitDefinition.get(t)?.name || t),
            grainStats: (t) => ({ ...LaunchRules.payload(t), ammo: LaunchRules.ammo(t) }),
            grainRangeLevel: () =>
                ActiveViewState.snap?.launchRangeLevel?.[
                    ConnectionSideUtil.roleSide(ActiveViewState.role)
                ] ?? 0,
            // The level of this side's hero of `type` in the match on screen (HeroGrowth): on the field or waiting, else 1.
            heroLevel: (type) => {
                const snap = ActiveViewState.snap,
                    side = ConnectionSideUtil.roleSide(ActiveViewState.role),
                    unitId = snap?.heroes?.[side]?.[type]?.unitId;
                const growth = unitId
                    ? snap.units?.find((unit) => unit.id === unitId)?.heroGrowth
                    : snap?.heroGrowth?.[side]?.[type];
                return growth?.level ?? 1;
            },
            portraitSource: (t) => grainPortrait(t, window.RallyVectorAssets[t]),
            toggleMusic: () => {
                musicPlayer.setEnabled(!musicPlayer.enabled);
                keepSound('music', musicPlayer.enabled);
            },
            musicOn: () => musicPlayer.enabled,
            toggleEffects: () => {
                audioSystem.setEnabled(!audioSystem.enabled);
                keepSound('effects', audioSystem.enabled);
            },
            effectsOn: () => audioSystem.enabled,
            ownDeckSize: () => DeckEditor.getDeck().length,
            onlineDeckSize: () => DeckEditor.savedOnlineDeck()?.length ?? 0,
            startOnlineMatch: () => {
                leaveSetup();
                MatchLifecycle.selectedCampaign = null;
                void online.start(DeckEditor.savedOnlineDeck() ?? LaunchRules.starterDeck);
            },
            cancelOnlineSearch: () => online.cancel(),
            keepOnlineWaiting: () => online.keepWaiting(),
            renderOnlineSearch: () => online.present(),
            createRoom: (deckMode) => {
                leaveSetup();
                UiController.openUiModal('create');
                MatchLifecycle.beginCreateRoom(deckMode);
            },
            joinRoom: (code, deckMode) => {
                leaveSetup();
                UiController.openJoinDialog();
                UiRegistry.refs.room.value = code;
                MatchLifecycle.submitJoinRoom(deckMode);
            },
            leaveToTitle: () => {
                MatchLifecycle.leaveMatch();
                LaunchScreens.replace('');
            },
        },
    });
    void AppLifecycle.runBootAndStartApp();
}

export {
    AppLifecycle,
    ConnectionPresentation,
    DiagnosticPresentation,
    LogUtil,
    MatchLifecycle,
    ReplayPresentation,
    ActiveSimulationTiming,
    SinglePlayerModeUtil,
    UiController,
    UiRegistry,
};
