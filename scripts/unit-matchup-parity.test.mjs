import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { runInThisContext } from 'node:vm';
import { bundle } from './replay/build.mjs';

// Recorded from independent pre-capability StrategySim. Update only for intentional rules changes.
const GOLD = [
    'c24c6a3fce6954d0d349468a8c5eb3c921f812f97c0c2c1958dadaa8ae02067c',
    '35f4409824c935c431ee6ae8aa1c03c0e135228d35ee241744b64900b6cc31ad',
    'c77c802bbaedd53e8a6f0a834564fb30ad3ca460d2d124b92b9506fdafcceae9',
    '57c28c534fe07b8015f623b5f4f303ec798a408d705257e305400ccb36ce22c1',
    '12ba35dddfe2176b0a8c83f3740874f19f0a269877c512cfc903384678ff57c7',
    '632a13b0f5bf59dfe0b94e9674cb7d4932226a7dc8c1d9bfd5db461f1615c317',
    '8823fbf3fd8e2889ea4d5ee29f653484dc4a45cd389b8cb289c09ce0fbd0f529',
    '17b1ccf2eb6b8f264b909972494ec4bd60698b87398bfad7e027f48d5e36e996',
    '6dfecb3ef6dd3dfc22ba5865db1a01c87affa1e8dc11439dc61ce796602a2314',
    '14262d2a3488967e4ff512daf1a67a0fce29b5a49a0f1719b3978b6c1358e63f',
    '1ad1c6e7d0752f4184a727ed2bf211376baf9b8217abff665852db1e9cddbd71',
    '9c89e0e76d470be152838d4c408c0e538f673674f0644e4610de5d0bbf8e1385',
    '36303b6c4c64b19baa7a752202b9753cb98f23c3aa06d5c263b2c9ed821dc11e',
    '0f1c33908a6487706e56ce59bbb2506008ae72088c7d4690844c22f6a9250640',
];
test('all 27 units retain full-state, event and active capability traces through 14 matchups and 14 restores', async () => {
    const bytes = await bundle('scripts/unit-matchup-parity.fixture.mjs');
    runInThisContext(new TextDecoder().decode(bytes));
    try {
        const rows = globalThis.runCapabilityMatchups();
        assert.equal(rows.length, GOLD.length);
        for (const [index, trace] of rows.entries()) {
            assert.equal(trace.length, 46);
            assert.equal(
                createHash('sha256').update(JSON.stringify(trace)).digest('hex'),
                GOLD[index],
                'matchup ' + index,
            );
        }
    } finally {
        delete globalThis.runCapabilityMatchups;
    }
});
