// Shared GameKit lock contract for the browser, AI Worker, and deployment tools.
export const moduleFiles = Object.freeze({
    multiplayer: 'multiplayer.js',
    rollback: 'rollback.js',
    deterministic: 'deterministic.js',
    simloop: 'simloop.js',
    simulationHost: 'simulation-host.js',
    simulationWorker: 'simulation-host-worker.js',
    transport: 'transport.js',
    interpolation: 'interpolation.js',
    input: 'input.js',
    rendering: 'rendering.js',
    vectorAssets: 'vector-assets.js',
    vectorAssetsLoader: 'vector-assets-loader.js',
    camera: 'camera.js',
    events: 'presentation-events.js',
    hud: 'hud.js',
    debug: 'debug-tools.js',
    navigation: 'navigation.js',
    objectPool: 'object-pool.js',
    geometry: 'geometry.js',
    spatial: 'spatial.js',
    face: 'face.js',
    pathfield: 'pathfield.js',
    vision: 'vision.js',
    contactSolver: 'contact-solver.js',
    scenario: 'scenario.js',
    boot: 'boot.js',
    metrics: 'metrics.js',
    save: 'save.js',
});

export function validateLock(lock) {
    if (!lock || lock.repository !== 'byh-playground/bloom-gamekit')
        throw Error('Invalid Gamekit lock repository');
    for (const key of ['sourceCommit', 'distCommit'])
        if (!/^[a-f0-9]{40}$/.test(lock[key] || '')) throw Error(`Invalid Gamekit lock ${key}`);
    if (!/^[a-f0-9]{64}$/.test(lock.distManifestSha256 || ''))
        throw Error('Invalid Gamekit lock distManifestSha256');
    if (
        !lock.modules ||
        Object.keys(lock.modules).sort().join(',') !== Object.keys(moduleFiles).sort().join(',')
    )
        throw Error('Invalid Gamekit lock module set');
    for (const [name, file] of Object.entries(moduleFiles)) {
        const entry = lock.modules[name];
        if (!entry || entry.file !== file || !/^[a-f0-9]{64}$/.test(entry.sha256 || ''))
            throw Error(`Invalid Gamekit lock module: ${name}`);
    }
}
