import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { bundle } from './replay/build.mjs';
import { runInThisContext } from 'node:vm';
// v0.204.8 before either projectile gained an instance owner.
test('deterministic active lob and thorn volleys, mid-flight rollback and event order', async () => {
    runInThisContext(
        new TextDecoder().decode(await bundle('scripts/projectile-lifecycle.fixture.mjs')),
    );
    try {
        const rows = globalThis.projectileTrace();
        assert.equal(rows.length, 42);
        assert.equal(
            createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
            '136ce17e5234998022ed3766aaa86bab0cdf0076dc5a0e5cf162606f522e7e52',
        );
    } finally {
        delete globalThis.projectileTrace;
    }
});
