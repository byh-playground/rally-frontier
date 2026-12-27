export class GamekitRelease {
    static encodeGamekitBundle(entries) {
        const header = {};
        let offset = 0;
        for (const { name, file, bytes } of entries) {
            if (header[name] || !(bytes instanceof Uint8Array) || !bytes.length)
                throw Error('Invalid Gamekit bundle entry: ' + name);
            header[name] = [file, offset, bytes.length];
            offset += bytes.length;
        }
        const headerBytes = new TextEncoder().encode(JSON.stringify(header));
        const prefix = new TextEncoder().encode(BUNDLE_MAGIC + headerBytes.length + '\n');
        const bundle = new Uint8Array(prefix.length + headerBytes.length + offset);
        bundle.set(prefix, 0);
        bundle.set(headerBytes, prefix.length);
        let cursor = prefix.length + headerBytes.length;
        for (const { bytes } of entries) {
            bundle.set(bytes, cursor);
            cursor += bytes.length;
        }
        return bundle;
    }
    static decodeGamekitBundle(buffer) {
        const bytes = new Uint8Array(buffer);
        const magic = new TextEncoder().encode(BUNDLE_MAGIC);
        if (bytes.length < magic.length || !magic.every((byte, index) => bytes[index] === byte))
            throw Error('Invalid Gamekit bundle');
        const lengthEnd = bytes.indexOf(0x0a, magic.length);
        if (lengthEnd < 0) throw Error('Invalid Gamekit bundle header');
        const headerLength = Number(
            new TextDecoder().decode(bytes.subarray(magic.length, lengthEnd)),
        );
        const headerStart = lengthEnd + 1;
        const payloadStart = headerStart + headerLength;
        if (!Number.isSafeInteger(headerLength) || headerLength < 2 || payloadStart > bytes.length)
            throw Error('Invalid Gamekit bundle header');
        const header = JSON.parse(
            new TextDecoder().decode(bytes.subarray(headerStart, payloadStart)),
        );
        const modules = new Map();
        let expectedOffset = 0;
        for (const [name, entry] of Object.entries(header ?? {})) {
            const [file, offset, length] = Array.isArray(entry) ? entry : [];
            if (
                typeof file !== 'string' ||
                offset !== expectedOffset ||
                !Number.isSafeInteger(length) ||
                length < 1 ||
                payloadStart + offset + length > bytes.length
            )
                throw Error('Invalid Gamekit bundle entry: ' + name);
            modules.set(name, {
                file,
                bytes: bytes.subarray(payloadStart + offset, payloadStart + offset + length),
            });
            expectedOffset += length;
        }
        if (!modules.size || payloadStart + expectedOffset !== bytes.length)
            throw Error('Invalid Gamekit bundle size');
        return modules;
    }
    static validateLock(lock) {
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
}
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
    replay: 'replay.js',
    replayBuild: 'replay-build.mjs',
});

// The pinned modules ship as one combined file instead of one fetch per
// module. The container is a magic line, a header byte length, a JSON
// header of { name: [file, offset, length] }, then the module bytes back to
// back. Integrity is unchanged: the runtime verifies every module's
// SHA-256 against the lock before importing it from a blob URL. The
// simulation Worker script stays a separate file because its URL is handed
// to the Worker constructor.
export const GAMEKIT_BUNDLE_FILE = 'modules.bin';
export const GAMEKIT_SESSION_BUNDLE_FILE = 'session-modules.bin';
export const BROWSER_MODULE_NAMES = Object.freeze(
    Object.keys(moduleFiles).filter(
        (name) => !['simulationWorker', 'replay', 'replayBuild'].includes(name),
    ),
);
// The simulation Worker realm loads only the session subset, as its own
// combined file, so it never downloads the presentation modules.
export const SESSION_MODULE_NAMES = Object.freeze([
    'multiplayer',
    'rollback',
    'deterministic',
    'simloop',
    'input',
    'simulationHost',
    'events',
    'geometry',
    'spatial',
    'pathfield',
    'vision',
    'contactSolver',
    'boot',
]);
const BUNDLE_MAGIC = 'BLOOM-GK-BUNDLE-1\n';
