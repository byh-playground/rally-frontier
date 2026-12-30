const { createHash } = require('node:crypto');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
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

    async read(file, base = this.base) {
        const response = await fetch(base + file, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw Error(`GameKit download failed: ${file} (${response.status})`);
        return Buffer.from(await response.arrayBuffer());
    }
    // The group adapter advances independently of the deployed 1:1 clients and adapter.
    async prepareGroup(out) {
        const lock = JSON.parse(await readFile(path.join(__dirname, 'gamekit.lock.json'), 'utf8'));
        const { repository, tag, version } = lock;
        if (
            repository !== 'byh-playground/bloom-gamekit' ||
            !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag) ||
            version !== tag ||
            lock.modules['game-server-cloudflare'] !==
                `https://cdn.jsdelivr.net/gh/${repository}@${tag}/game-server-cloudflare.js` ||
            lock.modules.transport !==
                `https://cdn.jsdelivr.net/gh/${repository}@${tag}/transport.js`
        )
            throw Error('Invalid GameKit group adapter pin');

        // The CLI exports bare SemVer for jsDelivr, while git refs carry the v prefix.
        const base = `https://raw.githubusercontent.com/${repository}/refs/tags/v${tag}/`;
        const manifest = await this.manifest(base, lock.distManifestSha256);
        await this.copyModule(
            base,
            manifest,
            'game-server-cloudflare.js',
            path.join(out, 'group-game-server-cloudflare.mjs'),
        );
        await this.copyModule(
            base,
            manifest,
            'transport.js',
            path.join(out, 'group-transport.mjs'),
        );
    }

    async manifest(base, expectedManifest) {
        const manifest = await this.read('manifest.json', base);
        if (MatchmakingArtifacts.digest(manifest) !== expectedManifest)
            throw Error('GameKit dist manifest mismatch');
        return JSON.parse(manifest);
    }

    async copyModule(base, manifest, file, output) {
        const entry = manifest.modules.find((module) => module.file === file);
        const bytes = await this.read(file, base);
        if (!entry || MatchmakingArtifacts.digest(bytes) !== entry.sha256)
            throw Error('GameKit matchmaking integrity mismatch: ' + file);
        await writeFile(output, bytes);
    }

    async prepare() {
        const { lock, root } = this;
        const out = path.join(root, '.cache', 'matchmaking');
        await mkdir(out, { recursive: true });
        const manifest = await this.manifest(this.base, lock.distManifestSha256);
        await this.copyModule(
            this.base,
            manifest,
            'game-server-cloudflare.js',
            path.join(out, 'game-server-cloudflare.mjs'),
        );
        // Run admission checks with exactly the queue client used by this game.
        const transport = await this.read(lock.modules.transport.file);
        if (MatchmakingArtifacts.digest(transport) !== lock.modules.transport.sha256)
            throw Error('GameKit matchmaking transport mismatch');
        await writeFile(path.join(out, 'transport.mjs'), transport);
        await this.prepareGroup(out);
    }
}
new MatchmakingArtifacts(root).prepare().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
