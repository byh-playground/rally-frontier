const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { verifySource, buildPages, sourcePaths } = require('./build-pages.cjs');
const root = path.resolve(__dirname, '..');
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-source-'));
    t.after(() => {
        assert.equal(path.dirname(dir), path.resolve(os.tmpdir()));
        assert(path.basename(dir).startsWith('rally-source-'));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    for (const asset of sourcePaths)
        fs.cpSync(path.join(root, asset), path.join(dir, asset), { recursive: true });
    fs.cpSync(path.join(root, '.cache', 'gamekit'), path.join(dir, '.cache', 'gamekit'), {
        recursive: true,
    });
    execFileSync('git', ['init', '--quiet', dir]);
    execFileSync(
        'git',
        [
            '-c',
            'user.name=QA',
            '-c',
            'user.email=qa@example.invalid',
            'commit',
            '--quiet',
            '--allow-empty',
            '-m',
            'source fixture',
        ],
        { cwd: dir },
    );
    return dir;
}
function compareTree(original, copied) {
    if (fs.statSync(original).isDirectory()) {
        assert.deepEqual(
            fs.readdirSync(copied).filter((name) => name !== 'generated'),
            fs.readdirSync(original),
        );
        for (const name of fs.readdirSync(original))
            compareTree(path.join(original, name), path.join(copied, name));
    } else assert.deepEqual(fs.readFileSync(copied), fs.readFileSync(original), original);
}
test('Pages artifact bundles both executable entries and preserves assets and records separate revision provenance', (t) => {
    const dir = fixture(t),
        metadata = buildPages(dir);
    const output = path.join(dir, '_site');
    const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
    const graph = JSON.parse(fs.readFileSync(path.join(output, 'gamekit-release.json')));
    for (const source of ['src/main.js', 'src/entry.js', 'src/session/session-runtime.js']) {
        assert.ok(graph.entries[source]);
        assert.ok(fs.existsSync(path.join(output, graph.entries[source])));
        assert.ok(!html.includes('./' + source + '"'));
    }
    // Document entries are preloaded; the session runtime is a lazy entry
    // resolved from the manifest when a match starts.
    for (const source of ['src/main.js', 'src/entry.js']) {
        assert.ok(html.includes(graph.entries[source]));
        assert.ok(graph.preloads.includes(graph.entries[source]));
    }
    assert.ok(!html.includes(graph.entries['src/session/session-runtime.js']));
    assert.ok(!graph.preloads.includes(graph.entries['src/session/session-runtime.js']));
    for (const asset of sourcePaths.filter((asset) => asset !== 'index.html'))
        compareTree(path.join(dir, asset), path.join(dir, '_site', asset));
    assert.equal(metadata.format, 'gamekit-browser');
    assert.equal(
        metadata.commit,
        execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim(),
    );
    assert(Number.isFinite(Date.parse(metadata.builtAt)));
    const lock = JSON.parse(fs.readFileSync(path.join(dir, 'gamekit.lock.json')));
    assert.deepEqual(metadata.gamekit, {
        repository: lock.repository,
        sourceCommit: lock.sourceCommit,
        distCommit: lock.distCommit,
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '_site/build.json'))), metadata);
    assert(!fs.existsSync(path.join(dir, '_site/.cache')));
    assert.deepEqual(
        fs.readFileSync(
            path.join(
                dir,
                '_site/src/generated/gamekit',
                lock.distCommit,
                'simulation-host-worker.js',
            ),
        ),
        fs.readFileSync(path.join(dir, '.cache/gamekit/simulation-host-worker.js')),
    );
    // Pinned modules ship as one combined file per realm, not one fetch per
    // module; only the simulation Worker script stays a separate file.
    const sdkDir = path.join(dir, '_site/src/generated/gamekit', lock.distCommit);
    assert.deepEqual(fs.readdirSync(sdkDir).sort(), [
        'modules.bin',
        'session-modules.bin',
        'simulation-host-worker.js',
    ]);
    const { GamekitRelease, moduleFiles } = require('../src/core/gamekit-release.js');
    const bundle = GamekitRelease.decodeGamekitBundle(
        fs.readFileSync(path.join(sdkDir, 'modules.bin')),
    );
    const session = GamekitRelease.decodeGamekitBundle(
        fs.readFileSync(path.join(sdkDir, 'session-modules.bin')),
    );
    assert.deepEqual(session.get('input').bytes, bundle.get('input').bytes);
    assert.deepEqual(
        [...bundle.keys()].sort(),
        Object.keys(moduleFiles)
            .filter((name) => !['simulationWorker', 'replay', 'replayBuild'].includes(name))
            .sort(),
    );
    for (const [name, entry] of bundle)
        assert.deepEqual(
            Buffer.from(entry.bytes),
            fs.readFileSync(path.join(dir, '.cache/gamekit', entry.file)),
            name,
        );
    assert.equal(metadata.productVersion, require('./product-version.cjs').readProductVersion(dir));
    fs.writeFileSync(path.join(dir, '_site/stale.html'), 'old');
    buildPages(dir);
    assert(!fs.existsSync(path.join(dir, '_site/stale.html')));
});
test('missing source entrypoint fails and removes stale artifact before verification', (t) => {
    const dir = fixture(t);
    buildPages(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), '<html>old executable</html>');
    assert.throws(() => buildPages(dir), /Original entrypoint/);
    assert(!fs.existsSync(path.join(dir, '_site')));
});
test('source packaging rejects tampered original SVGs', (t) => {
    const dir = fixture(t),
        manifest = JSON.parse(fs.readFileSync(path.join(dir, 'assets/units/manifest.json')));
    fs.writeFileSync(path.join(dir, manifest.assets[0].sourcePath), 'tampered');
    assert.throws(() => buildPages(dir), /Unit SVG (?:byte length|SHA-256) mismatch/);
});
for (const [name, change] of [
    [
        'repository',
        (lock) => {
            lock.repository = 'unexpected/repository';
        },
    ],
    [
        'source commit',
        (lock) => {
            lock.sourceCommit = 'unknown';
        },
    ],
    [
        'dist commit',
        (lock) => {
            lock.distCommit = null;
        },
    ],
    [
        'manifest digest',
        (lock) => {
            lock.distManifestSha256 = 'bad';
        },
    ],
    [
        'missing module',
        (lock) => {
            delete lock.modules.camera;
        },
    ],
    [
        'extra module',
        (lock) => {
            lock.modules.extra = lock.modules.camera;
        },
    ],
    [
        'path traversal',
        (lock) => {
            lock.modules.camera.file = '../../camera.js';
        },
    ],
    [
        'invalid hash',
        (lock) => {
            lock.modules.camera.sha256 = 'bad';
        },
    ],
])
    test(`source packaging rejects invalid provenance: ${name}`, (t) => {
        const dir = fixture(t),
            file = path.join(dir, 'gamekit.lock.json'),
            lock = JSON.parse(fs.readFileSync(file));
        change(lock);
        fs.writeFileSync(file, JSON.stringify(lock));
        assert.throws(() => buildPages(dir), /Invalid Gamekit lock/);
    });

test('native source provenance reads only the canonical dependency lock', (t) => {
    const dir = fixture(t),
        file = path.join(dir, 'src/core/gamekit.js');
    fs.writeFileSync(
        file,
        fs
            .readFileSync(file, 'utf8')
            .replace("lock:new URL('gamekit.lock.json'", "lock:new URL('other-lock.json'"),
    );
    assert.throws(() => verifySource(dir), /lock descriptor mismatch/);
});

test('rejects a missing or duplicate Community preload and missing game source', (t) => {
    const dir = fixture(t);
    const file = path.join(dir, 'index.html');
    const html = fs.readFileSync(file, 'utf8');
    for (const invalid of [
        html.replace('data-community-entry', ''),
        html.replace('</head>', '<link data-community-entry /></head>'),
        html.replace(/<link\b[^>]*\bdata-community-entry\b[^>]*>/i, (link) =>
            link.replace('rel="modulepreload"', 'rel="prefetch"'),
        ),
    ]) {
        fs.writeFileSync(file, invalid);
        assert.throws(() => verifySource(dir), /Community modulepreload/);
    }
    fs.writeFileSync(file, html);
    fs.unlinkSync(path.join(dir, 'src/main.js'));
    assert.throws(() => verifySource(dir), /Community modulepreload/);
});
