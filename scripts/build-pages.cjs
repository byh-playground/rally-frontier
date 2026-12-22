const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readGamekit, readLock } = require('./setup-gamekit.cjs');
const { readVectorAssetManifest } = require('./vector-assets-manifest.cjs');
const { readRiceSpriteManifest } = require('./rice-sprite-manifest.cjs');
const { readBeanSpriteManifest } = require('./bean-sprite-manifest.cjs');
const { readAcornSpriteManifest } = require('./acorn-sprite-manifest.cjs');
const { readCornSpriteManifest } = require('./corn-sprite-manifest.cjs');
const { readChestnutSpriteManifest } = require('./chestnut-sprite-manifest.cjs');
const { readMilletSpriteManifest } = require('./millet-sprite-manifest.cjs');
const { readProductVersion } = require('./product-version.cjs');
const {
    GAMEKIT_BUNDLE_FILE,
    GAMEKIT_SESSION_BUNDLE_FILE,
    SESSION_MODULE_NAMES,
    encodeGamekitBundle,
    moduleFiles,
} = require('../src/core/gamekit-release.js');
const sourcePaths = [
    'index.html',
    'gamekit.lock.json',
    'manifest.webmanifest',
    'manifest.en.webmanifest',
    'src',
    'assets',
    'icons',
    'community',
];

function verifySource(root = path.resolve(__dirname, '..')) {
    const lock = readLock(root);
    readProductVersion(root);
    readVectorAssetManifest(root);
    readRiceSpriteManifest(root);
    readBeanSpriteManifest(root);
    readAcornSpriteManifest(root);
    readCornSpriteManifest(root);
    readChestnutSpriteManifest(root);
    readMilletSpriteManifest(root);
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'community/hd.json'), 'utf8'));
    const room = JSON.parse(
        fs.readFileSync(path.join(root, 'community', catalog.interior), 'utf8'),
    );
    const pads = new Set(room.pads.map((pad) => pad.id));
    const building = JSON.parse(
        fs.readFileSync(path.join(root, 'community', catalog.building), 'utf8'),
    );
    if (
        !pads.has('exit') ||
        !catalog.rooms.every((profile) => profile.actions.every((id) => pads.has(id)))
    )
        throw Error('Missing Community pad');
    for (const asset of [building.texture, room.floor, room.texture, room.icons]) {
        if (!fs.statSync(path.join(root, 'community', asset)).size)
            throw Error('Missing Community art');
    }
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    // GameKit provenance lives in the bootstrap module that loads the pinned dist.
    const main = fs.readFileSync(path.join(root, 'src/core/gamekit.js'), 'utf8');
    if (!html.includes('src="./src/entry.js"') || !html.includes('href="./src/styles/game.css"'))
        throw Error('Original entrypoint missing');
    const entries = html.match(/<link\b[^>]*\bdata-community-entry\b[^>]*>/gi) ?? [];
    if (
        entries.length !== 1 ||
        !entries[0].includes('rel="modulepreload"') ||
        !entries[0].includes('href="./src/main.js"') ||
        !fs.existsSync(path.join(root, 'src/main.js'))
    )
        throw Error('Missing Community modulepreload entry');
    // The lock resolves from the repository root next to src/, so the page and the simulation Worker read the same file.
    if (
        !main.includes("const RALLY_ASSET_ROOT=new URL('../../',import.meta.url);") ||
        !/const RALLY_GAMEKIT_SOURCE=Object\.freeze\(\{lock:new URL\(['"]gamekit\.lock\.json['"],RALLY_ASSET_ROOT\)\.href\}\);/.test(
            main,
        )
    )
        throw Error('Pinned SDK lock descriptor mismatch');
    if (
        !main.includes('Gamekit module SHA-256 mismatch') ||
        !main.includes('fetch(RALLY_GAMEKIT_SOURCE.lock')
    )
        throw Error('Pinned SDK source verification missing');
    const modules = fs
        .readdirSync(path.join(root, 'src'), { recursive: true })
        .filter((file) => file.endsWith('.js'))
        .map((file) => path.join('src', file));
    // Parse every ESM file without evaluating game code or starting one Node process per file.
    execFileSync(
        process.execPath,
        [
            '--experimental-vm-modules',
            '--no-warnings',
            '-e',
            `const fs = require('node:fs'), { SourceTextModule } = require('node:vm');
             for (const file of JSON.parse(fs.readFileSync(0, 'utf8')))
                 new SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file });`,
        ],
        { cwd: root, input: JSON.stringify(modules), stdio: ['pipe', 'inherit', 'inherit'] },
    );
    for (const file of [
        'src/styles/game.css',
        'icons/ssalkongpang-180.png',
        'icons/ssalkongpang-192.png',
        'icons/ssalkongpang-512.png',
        'manifest.webmanifest',
    ])
        if (!fs.statSync(path.join(root, file)).size) throw Error('Missing source asset: ' + file);
    return lock;
}

function bundleBrowser(out) {
    const { createHash } = require('node:crypto');
    const lock = require('./browser.lock.json');
    const vendor = path.join(__dirname, 'vendor');
    function verify(file, name) {
        if (createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== lock.files[name])
            throw Error('GameKit browser dependency mismatch: ' + name);
    }
    for (const name of ['browser-build.mjs', 'browser-loader.js'])
        verify(path.join(vendor, name), name);
    verify(path.join(out, 'src/community/browser-loader.js'), 'browser-loader.js');
    for (const command of ['stage', 'verify'])
        execFileSync(
            process.execPath,
            [
                path.join(vendor, 'browser-build.mjs'),
                command,
                out,
                path.join(__dirname, 'browser.json'),
            ],
            { stdio: 'inherit' },
        );
}

function buildPages(root = path.resolve(__dirname, '..')) {
    root = path.resolve(root);
    // Remove the fixed checkout-local output first: a failed run cannot leave a stale PASS candidate.
    const out = path.resolve(root, '_site');
    if (path.dirname(out) !== root || path.basename(out) !== '_site')
        throw Error('Invalid output directory');
    fs.rmSync(out, { recursive: true, force: true });
    const lock = verifySource(root);
    const { modules } = readGamekit(root);
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
    }).trim();
    if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('Invalid source commit');
    const metadata = {
        format: 'gamekit-browser',
        productVersion: readProductVersion(root),
        commit,
        builtAt: new Date().toISOString(),
        gamekit: {
            repository: lock.repository,
            sourceCommit: lock.sourceCommit,
            distCommit: lock.distCommit,
        },
    };
    try {
        fs.mkdirSync(out);
        for (const asset of sourcePaths)
            fs.cpSync(path.join(root, asset), path.join(out, asset), { recursive: true });
        const sdk = path.join(out, 'src/generated/gamekit', lock.distCommit);
        fs.mkdirSync(sdk, { recursive: true });
        // One combined file per realm instead of one fetch per module. The
        // simulation Worker script stays separate: its URL is handed to the
        // Worker constructor.
        const bundleEntries = (names) =>
            names.map((name) => ({
                name,
                file: moduleFiles[name],
                bytes: new Uint8Array(modules[name]),
            }));
        fs.writeFileSync(
            path.join(sdk, GAMEKIT_BUNDLE_FILE),
            encodeGamekitBundle(
                bundleEntries(
                    Object.keys(moduleFiles).filter((name) => name !== 'simulationWorker'),
                ),
            ),
        );
        fs.writeFileSync(
            path.join(sdk, GAMEKIT_SESSION_BUNDLE_FILE),
            encodeGamekitBundle(bundleEntries(SESSION_MODULE_NAMES)),
        );
        fs.writeFileSync(path.join(sdk, moduleFiles.simulationWorker), modules.simulationWorker);
        bundleBrowser(out);
        fs.writeFileSync(path.join(out, 'build.json'), JSON.stringify(metadata, null, 2) + '\n');
        fs.writeFileSync(path.join(out, '.nojekyll'), '');
    } catch (error) {
        fs.rmSync(out, { recursive: true, force: true });
        throw error;
    }
    return metadata;
}
module.exports = { verifySource, buildPages, sourcePaths };
if (require.main === module) console.log(JSON.stringify(buildPages(), null, 2));
