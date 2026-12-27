import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';
test('16 prop meshes × five color themes × two projection heights retain all geometry and colors', async () => {
    const bytes = await bundle('scripts/rendered-props.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        const shapes = globalThis.rallyPropGeometry();
        assert.equal(shapes.length, 160);
        assert.equal(
            createHash('sha256').update(JSON.stringify(shapes)).digest('hex'),
            'c10a5ba9f1ab6b66a0f25bcefc925c38edfa213ff6eccb155507cdfb10f673b6',
        );
    } finally {
        delete globalThis.rallyPropGeometry;
    }
});
