const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { readLock } = require('../../scripts/setup-gamekit.cjs');

const root = path.resolve(__dirname, '../..');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function prepare() {
    const lock = readLock(root);
    const base = `https://raw.githubusercontent.com/${lock.repository}/${lock.distCommit}/`;
    async function read(file) {
        const response = await fetch(base + file, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw Error(`GameKit download failed: ${file} (${response.status})`);
        return Buffer.from(await response.arrayBuffer());
    }
    const manifest = await read('manifest.json');
    if (sha256(manifest) !== lock.distManifestSha256) throw Error('GameKit dist manifest mismatch');
    const file = 'game-server-cloudflare.js';
    const entry = JSON.parse(manifest).modules.find((module) => module.file === file);
    const bytes = await read(file);
    if (!entry || sha256(bytes) !== entry.sha256)
        throw Error('GameKit matchmaking adapter mismatch');
    const out = path.join(root, '.cache', 'matchmaking');
    await mkdir(out, { recursive: true });
    await writeFile(path.join(out, 'game-server-cloudflare.mjs'), bytes);
    // Run admission checks with exactly the queue client used by this game.
    const transport = await read(lock.modules.transport.file);
    if (sha256(transport) !== lock.modules.transport.sha256)
        throw Error('GameKit matchmaking transport mismatch');
    await writeFile(path.join(out, 'transport.mjs'), transport);
}

prepare().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
