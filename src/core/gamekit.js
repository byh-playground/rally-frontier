// Both realms load the pinned simulation and session SDK; the page also prepares its art.
import { RequiredAsset } from './required-asset.js';
import {
    GAMEKIT_BUNDLE_FILE,
    GAMEKIT_SESSION_BUNDLE_FILE,
    SESSION_MODULE_NAMES,
    BROWSER_MODULE_NAMES,
    moduleFiles as gamekitModuleFiles,
    GamekitRelease,
} from './gamekit-release.js';
const SIM_WORKER = typeof WorkerGlobalScope !== 'undefined';
// Resolve from this module so the page and the Worker realm load the same files.
// prettier-ignore
const RALLY_ASSET_ROOT=new URL('../../',import.meta.url);
// prettier-ignore
const RALLY_GAMEKIT_SOURCE=Object.freeze({lock:new URL('gamekit.lock.json',RALLY_ASSET_ROOT).href});
const RALLY_VECTOR_ASSET_MANIFEST_URL = new URL('assets/units/manifest.json', RALLY_ASSET_ROOT)
    .href;
// Startup stages and their share of the bar: measured wall time on a desktop build, in tenths of a second, with the
// SDK raised for a real CDN. Counts are real work items; the bar never estimates time. `graphics` is one synchronous
// GPU frame, so it has no count and fills when it ends.
const RALLY_BOOT_STAGES = Object.freeze([
    { id: 'sdk', weight: 5 },
    { id: 'units', weight: 2 },
    { id: 'sprites', weight: 7 },
    { id: 'graphics', weight: 12 },
    { id: 'title', weight: 5 },
]);
const bootCopy = globalThis.__RALLY_LANGUAGE__?.copy ?? ((ko) => ko);
const RALLY_BOOT_LABELS = Object.freeze({
    sdk: bootCopy('게임 모듈', 'Game modules'),
    units: bootCopy('병종 그림', 'Unit artwork'),
    sprites: bootCopy('병종 스프라이트', 'Unit sprites'),
    graphics: bootCopy('그래픽 준비 중', 'Preparing graphics'),
    title: bootCopy('타이틀 장면 준비 중', 'Preparing the title screen'),
});
// One bootstrap per realm owns its pinned base, diagnostics and SDK startup products.
class RallyRuntimeBootstrap {
    #diagnosticUrl = RALLY_GAMEKIT_SOURCE.lock;
    #sdkBase;
    marks = {};
    static releaseBase({ distCommit }) {
        return new URL('src/generated/gamekit/' + distCommit + '/', RALLY_ASSET_ROOT).href;
    }
    simulationWorkerUrl() {
        return new URL(gamekitModuleFiles.simulationWorker, this.#sdkBase);
    }
    // Modules arrive in one combined file (see gamekit-release.js); each one is
    // still verified against its lock SHA-256 before its bytes execute.
    static async importVerifiedBytes(bytes, sha256, name) {
        const digest = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
            (b) => b.toString(16).padStart(2, '0'),
        ).join('');
        if (digest !== sha256) throw new Error('Gamekit module SHA-256 mismatch: ' + name);
        const objectURL = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
        try {
            return await import(objectURL);
        } finally {
            URL.revokeObjectURL(objectURL);
        }
    }
    static async loadVectorAssets(loaderModule, boot) {
        const response = await RequiredAsset.fetchAsset(RALLY_VECTOR_ASSET_MANIFEST_URL, {
            cache: 'no-store',
        });
        const manifest = await response.json();
        if (
            !manifest ||
            manifest.schemaVersion !== 1 ||
            !Array.isArray(manifest.assets) ||
            !manifest.assets.length ||
            manifest.assets.length > 1024
        )
            throw new Error('Unit SVG manifest 형식이 올바르지 않습니다.');
        const ids = new Set();
        for (const entry of manifest.assets) {
            if (
                !entry ||
                Object.keys(entry).sort().join(',') !== 'bytes,id,sha256,sourcePath,url' ||
                typeof entry.id !== 'string' ||
                !/^[a-z0-9][a-z0-9-]*$/.test(entry.id) ||
                ids.has(entry.id)
            )
                throw new Error('Unit SVG id가 올바르지 않거나 중복되었습니다.');
            ids.add(entry.id);
            const sourcePath = `assets/units/${entry.id}.svg`;
            if (
                entry.sourcePath !== sourcePath ||
                !Number.isSafeInteger(entry.bytes) ||
                entry.bytes < 1 ||
                entry.bytes > 524288 ||
                !/^[a-f0-9]{64}$/.test(entry.sha256 || '')
            )
                throw new Error('Unit SVG manifest entry가 올바르지 않습니다: ' + entry.id);
            if (entry.url !== `./${sourcePath}`)
                throw new Error('Unit SVG URL이 허용되지 않습니다: ' + entry.id);
        }
        if (typeof loaderModule?.createVectorAssetLoader !== 'function')
            throw new Error('Gamekit vector asset loader API가 없습니다.');
        const loader = loaderModule.createVectorAssetLoader({
            fetch: RequiredAsset.fetchArt,
            maxEntries: manifest.assets.length,
        });
        boot.begin('units', manifest.assets.length);
        // Preserve the pre-upgrade SVG geometry: curve16 and round-stroke arc12.
        const loaded = await Promise.all(
            manifest.assets.map(async (entry) => {
                const url = new URL(entry.sourcePath, RALLY_ASSET_ROOT).href;
                const asset = await RequiredAsset.requireAsset(url, () =>
                    loader.load(url, {
                        sourcePath: entry.sourcePath,
                        expectedSha256: entry.sha256,
                        maxBytes: entry.bytes,
                        curveSegments: 16,
                        strokeArcDivisions: 12,
                        includeSourcePaths: false,
                    }),
                );
                if (asset.sourceSha256 !== entry.sha256 || Object.hasOwn(asset, 'sourcePaths'))
                    throw new Error(
                        'Unit SVG 무결성 또는 compiler output 검증에 실패했습니다: ' + entry.id,
                    );
                boot.advance('units');
                return [entry.id, asset];
            }),
        );
        if (loader.size !== manifest.assets.length)
            throw new Error('Unit SVG cache 검증에 실패했습니다.');
        return { assets: Object.freeze(Object.fromEntries(loaded)), loader };
    }
    async load() {
        try {
            const gamekitLock = await RequiredAsset.requireAsset(
                RALLY_GAMEKIT_SOURCE.lock,
                async () => {
                    const response = await fetch(RALLY_GAMEKIT_SOURCE.lock, { cache: 'no-store' });
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    const lock = await response.json();
                    GamekitRelease.validateLock(lock);
                    return lock;
                },
            );
            const gamekitSource = Object.freeze({
                repository: gamekitLock.repository,
                sourceCommit: gamekitLock.sourceCommit,
                distCommit: gamekitLock.distCommit,
            });
            this.#diagnosticUrl = 'gamekit:' + gamekitSource.distCommit;
            // Import only immutable official ESM bytes from the pinned dist; keep source files unchanged.
            const moduleFiles = Object.entries(gamekitModuleFiles).filter(([name]) =>
                (SIM_WORKER ? SESSION_MODULE_NAMES : BROWSER_MODULE_NAMES).includes(name),
            );
            const base = (this.#sdkBase = RallyRuntimeBootstrap.releaseBase(gamekitSource));
            const bundleUrl =
                base + (SIM_WORKER ? GAMEKIT_SESSION_BUNDLE_FILE : GAMEKIT_BUNDLE_FILE);
            const bundle = await RequiredAsset.requireAsset(bundleUrl, async () => {
                const response = await fetch(bundleUrl);
                if (!response.ok)
                    throw new Error('Gamekit bundle load failed: HTTP ' + response.status);
                return GamekitRelease.decodeGamekitBundle(await response.arrayBuffer());
            });
            for (const [name, entry] of moduleFiles) {
                const bundled = bundle.get(name);
                if (!bundled || bundled.file !== entry)
                    throw new Error('Gamekit bundle is missing module: ' + name);
            }
            const bootModule = await RallyRuntimeBootstrap.importVerifiedBytes(
                bundle.get('boot').bytes,
                gamekitLock.modules.boot.sha256,
                'boot',
            );
            // The Worker realm only loads the session SDK; the page owns the visible bar and the art stages.
            this.boot = bootModule.createBoot({
                stages: SIM_WORKER ? RALLY_BOOT_STAGES.slice(0, 1) : RALLY_BOOT_STAGES,
            });
            if (!SIM_WORKER) {
                // Usage metrics read the stage times from here: first and last change of each boot stage (page clock).
                this.boot.subscribe((state) => {
                    if (!state.stage) return;
                    const at = performance.now();
                    const mark = (this.marks[state.stage] ??= { begin: at, end: at });
                    mark.end = at;
                });
                // The inline source-file counter (index.html) owned the status line until now.
                globalThis.__RALLY_SOURCE_PROGRESS__?.disconnect();
                bootModule.bindBootProgress(this.boot, {
                    progress: document.getElementById('bootProgressBar'),
                    label: document.getElementById('bootStatus'),
                    labels: RALLY_BOOT_LABELS,
                    done: bootCopy('준비 완료', 'Ready'),
                });
            }
            // Verify (SHA-256) and import the rest from the same bundle, advancing
            // the boot stage once per module.
            const rest = moduleFiles.filter(([name]) => name !== 'boot');
            this.boot.begin('sdk', rest.length + 1);
            this.boot.advance('sdk');
            const failures = [];
            const loaded = await Promise.all(
                rest.map(async ([name]) => {
                    try {
                        const namespace = await RallyRuntimeBootstrap.importVerifiedBytes(
                            bundle.get(name).bytes,
                            gamekitLock.modules[name].sha256,
                            name,
                        );
                        this.boot.advance('sdk');
                        return [name, namespace];
                    } catch (error) {
                        failures.push(`${name}: ${error?.message ?? error}`);
                        return null;
                    }
                }),
            );
            if (failures.length > 0)
                throw new Error(
                    `pinned module import failed (${failures.length}/${rest.length}): ${failures[0]}`,
                );
            const namespaces = { boot: bootModule, ...Object.fromEntries(loaded) };
            const modules = moduleFiles.map(([name]) => [name, namespaces[name]]);
            if (!SIM_WORKER) {
                const loaded = await RequiredAsset.requireAsset(
                    RALLY_VECTOR_ASSET_MANIFEST_URL,
                    () =>
                        RallyRuntimeBootstrap.loadVectorAssets(
                            namespaces.vectorAssetsLoader,
                            this.boot,
                        ),
                );
                const { grainSprites, BlackFogLook, BowlingBallArt, PaintedShells } =
                    await import('../render/grain-sprite-registry.js');
                globalThis.RallyVectorAssets = loaded.assets;
                globalThis.RallyVectorAssetLoader = loaded.loader;
                // Registry order matches atlas allocation order; shared canvases count once.
                globalThis.RallySpriteCanvases = await grainSprites.loadGrainSpriteCanvases(
                    this.boot,
                );
                globalThis.RallyShellImage = await PaintedShells.loadAtlas();
                globalThis.RallyBlackFogImage = await BlackFogLook.loadBlackFogImage();
                globalThis.RallyBowlingBallImage = await BowlingBallArt.loadBowlingBallImage();
            }
            this.netcode = Object.freeze({
                ...namespaces.rollback,
                ...namespaces.deterministic,
                ...namespaces.simloop,
                ...namespaces.transport,
                MultiplayerController: namespaces.multiplayer.MultiplayerController,
            });
            // The controller bundle has its own rendering exports, not Rally's renderer types.
            this.gamekit = Object.freeze(
                Object.assign(
                    {},
                    ...modules
                        .filter(([name]) => name !== 'multiplayer')
                        .map(([, module]) => module),
                ),
            );
            globalThis.RallyGamekit = this.gamekit;
            const requiredGameKit = ['PresentationEventQueue', 'angleDelta'];
            if (!SIM_WORKER) requiredGameKit.push('GameReplayRecorder');
            if (!SIM_WORKER)
                requiredGameKit.push(
                    'PresentationRuntime',
                    'PresentationStages',
                    'RenderObject',
                    'WebGLDevice',
                    'PostProcess2D',
                    'resolveVisualFloorPreset',
                    'estimateTextureAtlasLayers',
                    'createDOMInput',
                    'CameraViewport',
                    'resolveAnchorInto',
                    'DiagnosticRing',
                    'ReplayTimeline',
                    'VectorContext',
                    'createVectorActor',
                    'holdVectorAsset',
                    'createVectorAssetLoader',
                    'compilePoseChannels',
                    'ObjectPool',
                    'createNavigation',
                    'createScenario',
                    'createScenarioSurface',
                    'createMetrics',
                    'createSave',
                    'localStorageAdapter',
                    'memoryAdapter',
                );
            for (const name of requiredGameKit)
                if (typeof this.gamekit[name] !== 'function')
                    throw new Error('Gamekit module API missing: ' + name);
            const requiredPresentationMethods = [
                [
                    this.gamekit.PresentationEventQueue,
                    ['configureDisplay', 'present', 'setPresentationActive'],
                ],
            ];
            if (!SIM_WORKER)
                requiredPresentationMethods.push([
                    this.gamekit.PresentationRuntime,
                    ['setRate', 'finish'],
                ]);
            for (const [type, methods] of requiredPresentationMethods)
                for (const method of methods)
                    if (typeof type.prototype[method] !== 'function')
                        throw new Error('Gamekit presentation API missing: ' + method);
            if (!SIM_WORKER && !Array.isArray(this.gamekit.VECTOR_RENDERER_ATLAS_REGIONS))
                throw new Error('Gamekit vector renderer atlas reservation API가 없습니다.');
            const requiredNetcode = [
                'MultiplayerController',
                'createSession',
                'hashBytes',
                'createValueCodec',
                'createLoop',
                'runSyncTestAsync',
            ];
            if (!SIM_WORKER) requiredNetcode.push('WebRTCTransport', 'createNostrSignaler');
            for (const name of requiredNetcode) {
                if (typeof this.netcode[name] !== 'function')
                    throw new Error(
                        '공개 라이브러리에 필수 API ' +
                            name +
                            '가 없습니다. 라이브러리 배포 상태를 확인해 주세요.',
                    );
            }
            if (
                typeof Object.getOwnPropertyDescriptor(
                    this.netcode.SyncTestSession?.prototype || {},
                    'metrics',
                )?.get !== 'function'
            )
                throw new Error(
                    '공개 라이브러리에 Synctest metrics API가 없습니다. 라이브러리 배포 상태를 확인해 주세요.',
                );
            if (typeof this.netcode.RollbackSession?.prototype.exportSyncTestFrames !== 'function')
                throw new Error(
                    '공개 라이브러리에 확정 입력 Synctest export API가 없습니다. 라이브러리 배포 상태를 확인해 주세요.',
                );
            globalThis.RallyNetcode = this.netcode;
            globalThis.RallyNetcodeSource = Object.freeze({
                url: this.#diagnosticUrl,
                version: this.netcode.VERSION,
                pinned: true,
                ...gamekitSource,
            });
        } catch (error) {
            this.boot?.fail(error);
            const message = String(error?.message || error);
            const moduleName = /pinned module import failed[^:]*: ([^:]+):/.exec(message)?.[1];
            const sdkFile = this.#sdkBase && gamekitModuleFiles[moduleName];
            const diagnostic = {
                kind: 'RALLY_NETCODE_LOAD_FAILED',
                url: this.#diagnosticUrl,
            };
            if (globalThis.__RALLY_STARTUP__)
                globalThis.__RALLY_STARTUP__.fail(
                    error,
                    sdkFile ? this.#sdkBase + sdkFile : undefined,
                    diagnostic,
                );
            else globalThis.__RALLY_PRESENT_FATAL__({ ...diagnostic, message });
            // Dependent modules never evaluate, as the old IIFE `return` stopped the app.
            await new Promise(() => {});
        }
    }
}
const runtime = new RallyRuntimeBootstrap();
await runtime.load();
// Immutable ESM facade retained for game and GameKit interop. The method owner outlives worker construction.
const {
    boot: RallyBoot,
    marks: RallyBootMarks,
    gamekit: RallyGamekit,
    netcode: RallyNetcode,
} = runtime;
const simulationWorkerUrl = runtime.simulationWorkerUrl.bind(runtime);
export { RallyBoot, RallyBootMarks, RallyGamekit, RallyNetcode, simulationWorkerUrl };
