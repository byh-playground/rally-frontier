export class GrainRig {
    static key(timeMs, body, hand = 0, legL = 0, legR = 0, armL = 0, easing = 'inOutSine') {
        return {
            timeMs,
            easing,
            parts: {
                body,
                hand: { rotation: hand },
                legL: { rotation: legL },
                legR: { rotation: legR },
                armL: { rotation: armL },
            },
        };
    }
    static body(x = 0, y = 0, rotation = 0, scaleX = 1, scaleY = 1) {
        return {
            x: x * 0.6,
            y: y * 0.6,
            rotation,
            scaleX,
            scaleY,
        };
    }
}
// The shared grain skeleton and clips (rice, beans, corn, popcorn): pivots and keyframes only;
// each unit's sprite supplies its own artwork.
const parts = [
    { id: 'body', parent: null, pivot: [0, 0] },
    { id: 'legL', parent: 'body', pivot: [-43, 119] },
    { id: 'legR', parent: 'body', pivot: [43, 119] },
    { id: 'armL', parent: 'body', pivot: [-98, 42] },
    { id: 'hand', parent: 'body', pivot: [91, 35] },
    { id: 'armR', parent: 'hand', pivot: [99, 48] },
    { id: 'sickle', parent: 'hand', pivot: [124, 13] },
    { id: 'face', parent: 'body', pivot: [0, 0] },
];

export const GRAIN_RIG = Object.freeze({
    parts,
    clips: {
        idle: {
            durationMs: 1200,
            loop: 'repeat',
            keyframes: [
                GrainRig.key(0, GrainRig.body(0, 2.94, 0, 1.012, 0.97), 0.02),
                GrainRig.key(600, GrainRig.body(1.18, -2.94, 0.012, 0.985, 1.03), -0.025),
                GrainRig.key(1200, GrainRig.body(0, 2.94, 0, 1.012, 0.97), 0.02),
            ],
        },
        walk: {
            durationMs: 480,
            loop: 'repeat',
            keyframes: [
                GrainRig.key(0, GrainRig.body(-4.9, 5.88, -0.05, 1.06, 0.94), -0.11),
                GrainRig.key(
                    120,
                    GrainRig.body(-1.96, -15.86, -0.02, 0.95, 1.07),
                    0,
                    0.2,
                    -0.2,
                    -0.12,
                ),
                GrainRig.key(240, GrainRig.body(4.9, 5.88, 0.05, 1.06, 0.94), 0.11),
                GrainRig.key(
                    360,
                    GrainRig.body(1.96, -15.86, 0.02, 0.95, 1.07),
                    0,
                    -0.2,
                    0.2,
                    0.12,
                ),
                GrainRig.key(480, GrainRig.body(-4.9, 5.88, -0.05, 1.06, 0.94), -0.11),
            ],
        },
        fire: {
            durationMs: 1030,
            loop: 'once',
            keyframes: [
                GrainRig.key(0, GrainRig.body()),
                GrainRig.key(280, GrainRig.body(-4, 3, -0.07), -0.65),
                GrainRig.key(605, GrainRig.body(8, 3, 0.09), 0.85),
                GrainRig.key(780, GrainRig.body(8, 3, 0.09), 0.85),
                GrainRig.key(1030, GrainRig.body()),
            ],
        },
        hit: {
            durationMs: 295,
            loop: 'once',
            keyframes: [
                GrainRig.key(0, GrainRig.body(), 0, 0, 0, 0, 'outQuad'),
                GrainRig.key(
                    35,
                    GrainRig.body(15.61, -17.72, 0.16, 0.88, 1.14),
                    -0.18,
                    0,
                    0,
                    0,
                    'outQuad',
                ),
                GrainRig.key(
                    113,
                    GrainRig.body(-8.81, 9.8, -0.09, 1.1, 0.9),
                    0.018,
                    0,
                    0,
                    0,
                    'outQuad',
                ),
                GrainRig.key(
                    204,
                    GrainRig.body(2.94, -1.96, 0.03, 0.98, 1.02),
                    0.105,
                    0,
                    0,
                    0,
                    'outQuad',
                ),
                GrainRig.key(295, GrainRig.body(), 0, 0, 0, 0, 'outQuad'),
            ],
        },
    },
});
