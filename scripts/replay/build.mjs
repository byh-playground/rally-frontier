import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readGamekit } from '../setup-gamekit.cjs';
import { SESSION_MODULE_NAMES, moduleFiles } from '../../src/core/gamekit-release.js';
import { PRODUCT_VERSION } from '../../src/core/product-version.js';

// Bind the simulation to exactly the same verified JS files as the session worker.
// The offline worker has no startup UI, network loader or reference to live game data.
export async function bundle(entry) {
    const imports = SESSION_MODULE_NAMES.filter(
        (n) => !['boot', 'multiplayer', 'simulationHost'].includes(n),
    );
    const code =
        imports
            .map((name) => 'import * as ' + name + ' from "./' + moduleFiles[name] + '";')
            .join('\n') +
        '\nexport const RallyGamekit = globalThis.RallyGamekit = Object.freeze(Object.assign({},' +
        imports.join(',') +
        '));' +
        '\nexport const RallyNetcode = globalThis.RallyNetcode = Object.freeze({...rollback,...deterministic,...simloop});';
    const worker = await build({
        entryPoints: [entry],
        bundle: true,
        write: false,
        minify: true,
        platform: 'browser',
        format: 'iife',
        plugins: [
            {
                name: 'session-sdk',
                setup(plugin) {
                    plugin.onResolve({ filter: /\/gamekit\.js$/ }, () => ({
                        path: 'session',
                        namespace: 'locked',
                    }));
                    plugin.onLoad({ filter: /.*/, namespace: 'locked' }, () => ({
                        contents: code,
                        resolveDir: resolve('.cache/gamekit'),
                    }));
                },
            },
        ],
    });
    return worker.outputFiles[0].contents;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { lock } = readGamekit(process.cwd());
    const meta = JSON.parse(await readFile('_site/build.json', 'utf8'));
    if (meta.productVersion !== PRODUCT_VERSION || meta.gamekit.distCommit !== lock.distCommit)
        throw Error('different release');
    const { publishReplay } = await import('../../.cache/gamekit/replay-build.mjs');
    await publishReplay({
        directory: resolve('_site/replay'),
        gameId: 'rally-frontier',
        version: PRODUCT_VERSION,
        firstVersion: '0.204.0',
        simulationVersion: PRODUCT_VERSION,
        sdk: lock.distCommit,
        revision: meta.commit,
        entry: await bundle('scripts/replay/player.mjs'),
    });
}
