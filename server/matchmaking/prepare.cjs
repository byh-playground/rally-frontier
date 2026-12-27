const { createHash } = require('node:crypto');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { readLock } = require('../../scripts/setup-gamekit.cjs');

const root = path.resolve(__dirname, '../..');
class MatchmakingArtifacts {
    constructor(root) {
        this.root = root;
        this.lock = readLock(root);
        this.base = `https://raw.githubusercontent.com/${this.lock.repository}/${this.lock.distCommit}/`;
    }
    static digest(bytes) {
        return createHash('sha256').update(bytes).digest('hex');
    }

    async read(file) {
        const response = await fetch(this.base + file, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw Error(`GameKit download failed: ${file} (${response.status})`);
        return Buffer.from(await response.arrayBuffer());
    }
    async prepare() {
        const { lock, root } = this;
        const manifest = await this.read('manifest.json');
        if (MatchmakingArtifacts.digest(manifest) !== lock.distManifestSha256)
            throw Error('GameKit dist manifest mismatch');
        const file = 'game-server-cloudflare.js';
        const entry = JSON.parse(manifest).modules.find((module) => module.file === file);
        const bytes = await this.read(file);
        if (!entry || MatchmakingArtifacts.digest(bytes) !== entry.sha256)
            throw Error('GameKit matchmaking adapter mismatch');
        const out = path.join(root, '.cache', 'matchmaking');
        await mkdir(out, { recursive: true });
        await writeFile(path.join(out, 'game-server-cloudflare.mjs'), bytes);
        // Run admission checks with exactly the queue client used by this game.
        const transport = await this.read(lock.modules.transport.file);
        if (MatchmakingArtifacts.digest(transport) !== lock.modules.transport.sha256)
            throw Error('GameKit matchmaking transport mismatch');
        await writeFile(path.join(out, 'transport.mjs'), transport);
    }
}
new MatchmakingArtifacts(root).prepare().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
