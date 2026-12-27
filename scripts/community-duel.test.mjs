import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommunityDuel } from '../src/net/community-duel.js';
import { CommunityLaunch } from '../src/community/launch.js';

test('normal host and guest startup, detached gate, return, abort and disposal retain one owner', async () => {
    for (const role of ['host', 'guest']) {
        const controller = new AbortController();
        let returns = 0,
            ready = 0,
            disposals = 0,
            online;
        const sourceDeck = ['rice'];
        const invite = { role, room: 'test' };
        const connection = {
            signal: controller.signal,
            duel: () => invite,
            requestReturn() {
                returns++;
            },
            ready() {
                ready++;
            },
        };
        const launch = new CommunityLaunch();
        assert.equal(launch.connection, null);
        launch.activate(connection);
        assert.throws(() => launch.activate(connection));
        assert.equal(launch.connection, connection);
        const close = CommunityDuel.start({
            connection,
            deck: sourceDeck,
            connect(gotRole, room, mode, gotInvite, controls) {
                assert.equal(role, gotRole);
                assert.equal(room, 'test');
                assert.equal(mode, 'own');
                assert.equal(invite, gotInvite);
                online = controls;
            },
        });
        sourceDeck.push('pea');
        assert.deepEqual(online.deck, ['rice']);
        const gate = online.advance;
        online.attach({ ready: Promise.resolve(true), dispose: () => disposals++ });
        online.profilePending();
        assert.equal(gate(0, true), false);
        online.profileReceived();
        assert.equal(gate(0, true), true);
        online.started();
        online.started();
        online.peerLeft();
        assert.equal(ready, 1);
        assert.equal(returns, 0);
        controller.abort();
        close();
        assert.equal(disposals, 1);
        assert.equal(gate(0, true), false);
    }
});
test('startup failure returns once without opening a game or retaining session', async () => {
    let returns = 0,
        dispose = 0,
        controls;
    const root = {
        signal: new AbortController().signal,
        requestReturn: () => returns++,
        duel: () => ({ role: 'guest', room: 'unit' }),
    };
    const close = CommunityDuel.start({
        connection: root,
        deck: [],
        connect(...args) {
            controls = args.at(-1);
        },
    });
    controls.attach({ ready: Promise.resolve(false), dispose: () => dispose++ });
    await Promise.resolve();
    controls.failed();
    close();
    assert.equal(returns, 1);
    assert.equal(dispose, 1);
    assert.equal(
        CommunityDuel.start({
            connection: {
                ...root,
                duel() {
                    throw new TypeError('no invitation');
                },
            },
            deck: [],
            connect() {
                throw Error('unexpected connect');
            },
        }),
        undefined,
    );
    assert.equal(returns, 2);
    assert.throws(
        () =>
            CommunityDuel.start({
                connection: root,
                deck: [],
                connect() {
                    throw Error('transport failed');
                },
            }),
        /transport failed/,
    );
});
