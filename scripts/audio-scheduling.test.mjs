import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { MusicPlayer } from '../src/audio/music.js';
// Existing browser automation values only; mocked nodes do not produce audio.
test('audio graph lifecycle and scheduling retain the original control trace', () => {
    const before = Object.fromEntries(
        ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'document'].map((k) => [
            k,
            Object.getOwnPropertyDescriptor(globalThis, k),
        ]),
    );
    try {
        const timers = new Map();
        let timerId = 0,
            nid = 0;
        const trace = [];
        globalThis.setInterval = (fn, ms) => {
            trace.push(['interval', ms]);
            timers.set(++timerId, fn);
            return timerId;
        };
        globalThis.clearInterval = (id) => timers.delete(id);
        globalThis.setTimeout = (fn, ms) => {
            trace.push(['timeout', ms]);
            fn();
            return ++timerId;
        };
        globalThis.clearTimeout = () => {};
        globalThis.document = { hidden: false };
        const node = (kind) => {
            const id = ++nid;
            trace.push(['create', id, kind]);
            const props = new Map();
            return new Proxy(
                { __id: id },
                {
                    get(obj, k) {
                        if (k === '__id') return id;
                        if (['connect', 'disconnect', 'start', 'stop'].includes(k))
                            return (...a) => trace.push([id, k, ...a.map((v) => v?.__id ?? v)]);
                        if (!props.has(k)) {
                            props.set(
                                k,
                                new Proxy(
                                    { __id: id + '.' + k },
                                    {
                                        get(o, p) {
                                            if (p === '__id') return o.__id;
                                            return (...a) => trace.push([id, k, p, ...a]);
                                        },
                                        set(o, p, v) {
                                            trace.push([id, k, p, v]);
                                            return true;
                                        },
                                    },
                                ),
                            );
                        }
                        return props.get(k);
                    },
                    set(o, k, v) {
                        trace.push([id, k, v?.__id ?? v]);
                        return true;
                    },
                },
            );
        };
        const ctx = {
            currentTime: 0,
            destination: { __id: 'dest' },
            createGain: () => node('gain'),
            createOscillator: () => node('osc'),
            createBiquadFilter: () => node('filter'),
            createBufferSource: () => node('buffer'),
        };
        const player = new MusicPlayer({ ctx, noiseBuffer: { __id: 'noise' } });
        player.sync();
        for (let i = 0; i < 620; i++) {
            ctx.currentTime += i === 310 ? 0.8 : 0.06;
            for (const fn of timers.values()) fn();
            if (i === 210) player.setScreen('game');
            if (i === 580) {
                globalThis.document.hidden = true;
                player.sync();
            }
            if (i === 585) {
                globalThis.document.hidden = false;
                player.sync();
            }
        }
        player.stop();
        assert.equal(timers.size, 0);
        assert.equal(trace.length, 7170);
        assert.equal(
            createHash('sha256').update(JSON.stringify(trace)).digest('hex'),
            '74c5444fdc90e5ba1be0cf367324ddaf1fedbdf68d082428212e249f5abaab24',
        );
    } finally {
        for (const [k, desc] of Object.entries(before)) {
            if (desc) Object.defineProperty(globalThis, k, desc);
            else delete globalThis[k];
        }
    }
});
