// Bowling balls (BowlingBall, src/sim/capabilities/bowling-ball.js), ported from the duck bowling game
// (bloom-duck-bowling domain/dynamics.mjs and sim.mjs). The port is a similarity scale: lengths and speeds are the
// duck game's times SCALE (its basic pin radius 10 against a rice grain's 13.5), time constants, angles and ratios are
// kept, and the duck mass unit (a basic pin) is a rice grain's 100. How a struck soldier flies is not the duck's: it
// is the coconut's own knockback (the same path, gain and angle; the normal ball weighs a coconut).
import { COLLISION_RADIUS_SCALE } from './world-rules.js';

const SCALE = COLLISION_RADIUS_SCALE;
// The mass of a rice grain: the duck game's basic pin (mass 1).
const PIN_MASS = 100;

const SHARED = Object.freeze({
    // The longest physics step; a sim tick is cut into equal steps no longer than this.
    stepMs: 12.5,
    // The hook: the heading turns at spin × curve (at most maxRate rad/s), fading as exp(-t / tau). Duck HOOK.
    hook: Object.freeze({ tauMs: 1100, maxRate: 2.2 }),
    // A contact slower than this along the normal is a touch, not a hit (duck 70).
    minHitSpeed: 70 * SCALE,
    // A ball slower than this is spent (duck 85): the spin no longer bites a wall and the aim stops looking ahead.
    settleSpeed: 85 * SCALE,
    // It does not stop dead there: below `speed` the ground drags it down (`decel`, growing as it slows) and the spin
    // dies away (`spinFadeMs`), until it creeps under `stopSpeed`.
    coast: Object.freeze({ speed: 180 * SCALE, decel: 130, spinFadeMs: 450, stopSpeed: 8 }),
    // A ball still rolling after this long is braked to a stop (duck life 4.8 s).
    rollMs: 4800,
    brakeDecel: 600,
    // A stopped ball lies this long and goes (the next step lets its thrower pick it up).
    restMs: 3000,
    // The same soldier is struck again only after this long.
    rehitMs: 600,
    // A ball closing this fast on a soldier throws it with the whole `strikeSpeed`; slower or glancing, in proportion
    // (the normal ball runs about this fast 300 from the throw, where it was matched to the coconut).
    fullHitSpeed: 620,
    // A soldier not heavier than `brace` costs the ball only this share of the exchange: it ploughs through.
    lightDrag: 0.1,
    // The ball hitting a soldier (duck restitution 0.48).
    restitution: 0.48,
    // Hit damage is the impulse times this, at most `damage` (duck 0.105 per impulse in its units).
    damagePerImpulse: 0.105 / (PIN_MASS * SCALE),
    // A thrown soldier striking another of its own side (duck enemyContact: restitution 0.36, closing over 125,
    // 0.11 per impulse). `depth` is how many soldiers one strike can be passed along; `ms` how long a thrown body
    // can still strike.
    chain: Object.freeze({
        restitution: 0.36,
        minSpeed: 125 * SCALE,
        // The share of that exchange the struck one is thrown with, so a crowd flies about as from a coconut.
        share: 0.5,
        damagePerImpulse: 0.11 / (PIN_MASS * SCALE),
        depth: 3,
        ms: 1500,
        // A flying body passes over another one this far below it (duck 45).
        heightReach: 45 * SCALE,
    }),
    // How fast the drawn spin stripes turn at full remaining spin (rad/s).
    spinShowRate: 14,
});

const BOWLING_BALLS = Object.freeze({
    // The ordinary melon ball (duck `basic`: curve 1.25, bounce 0.72, mass 16 pins).
    melon: Object.freeze({
        ...SHARED,
        radius: 23 * SCALE,
        mass: 16 * PIN_MASS,
        speed: 880,
        // Duck 0.29 is for a walled court 760 wide; on the open field this stops the ball after about one screen.
        drag: 0.8,
        curve: 1.25,
        bounce: 0.72,
        damage: 40,
        buildingDamage: 40,
        // The striking speed of the knockback: the coconut's as it meets soldiers (about 230 of its top 300).
        strikeSpeed: 230,
        // A soldier heavier than this digs in against the ball: it counts as mass × (mass / brace) for the ball's
        // own bounce (the soldier is still thrown like any other).
        brace: 400,
        // How far the spin turns a struck soldier's way aside (tangent against normal).
        deflect: 0.35,
        // Spin biting a wall, per bounce with power p (1 at first, × keep after each): a sideways kick of
        // grip × inward speed, a speed gain of `regain`, an extra turn of `bite` rad/s fading over `biteMs`, and
        // `refill` of the hook's charge given back.
        wall: Object.freeze({
            grip: 0.27,
            regain: 0.12,
            bite: 1.8,
            biteMs: 350,
            refill: 0.25,
            keep: 0.6,
        }),
        trailMs: 1100,
    }),
    // The giant spin ball (twice the size; duck `heavy` mass, `spinner` curve 2.2 and bounce 0.78).
    melonGiant: Object.freeze({
        ...SHARED,
        radius: 46 * SCALE,
        mass: 32 * PIN_MASS,
        speed: 945,
        drag: 0.55,
        curve: 2.2,
        bounce: 0.78,
        damage: 80,
        buildingDamage: 80,
        // The coconut's top speed.
        strikeSpeed: 300,
        brace: 800,
        deflect: 1,
        wall: Object.freeze({
            grip: 0.45,
            regain: 0.3,
            bite: 2.6,
            biteMs: 450,
            refill: 0.7,
            keep: 0.7,
        }),
        trailMs: 2000,
    }),
});

export { BOWLING_BALLS };
