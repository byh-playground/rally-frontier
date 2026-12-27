// Livelier motion from deformation only, for the units whose sprite contract declares `motion`
// (src/units/define-unit.js): the attack swing timed to the simulation's windup, a walk cycle driven by the distance
// travelled, and damped springs that lean, squash and shove the whole sprite about its ground point. Presentation
// only: it reads displayed state and never changes the simulation.

// The grain rig's fire clip (grain-rig.js): the blade is back at 280ms and has swung through at this key.
const SWING_END_MS = 605;
// One walk cycle (the rig's walk clip) per this many world units, so the feet follow the ground speed.
const WALK_CYCLE_MS = 480,
    STRIDE = 40,
    // A jump this long in one frame is a re-entry or a teleport, not a step.
    STRIDE_LIMIT = 80;

const WALK_LEAN = 0.16,
    SQUASH_LIMIT = 0.28,
    STEP_S = 1 / 120,
    // A longer gap (hidden, paused tab) restarts the springs at rest.
    REST_AFTER_MS = 250;

export class UnitMotionLook {
    static spring(hz, damp) {
        const w = 2 * Math.PI * hz;
        return Object.freeze({ stiffness: w * w, damping: 2 * damp * w });
    }

    // The fire clip time of a declared unit: the windup plays the backswing and swing so the blade lands on the
    // tick the simulation commits the hit, then the clip runs on from there. null: not attacking.
    static attackClipMs(combat, renderTick, contactAgeMs) {
        const start = combat?.attackWindupStartedAt,
            end = combat?.attackWindupUntil;
        if (end > start && renderTick >= start && renderTick < end)
            return ((renderTick - start) / (end - start)) * SWING_END_MS;
        return contactAgeMs >= 0 ? SWING_END_MS + contactAgeMs : null;
    }

    lean = 0;
    leanV = 0;
    squash = 0;
    squashV = 0;
    push = 0;
    pushV = 0;
    at = null;
    moving = false;
    x = 0;
    z = 0;
    walked = 0;

    // Advances one unit's springs and walked distance to `now`. `heading` is the screen side it moves to (-1|0|1).
    advance(now, x, z, moving, heading) {
        const gap = this.at === null ? Infinity : now - this.at;
        if (gap < 0 || gap > REST_AFTER_MS) {
            this.lean = this.leanV = this.squash = this.squashV = this.push = this.pushV = 0;
        } else {
            const step = Math.hypot(x - this.x, z - this.z);
            if (step < STRIDE_LIMIT) this.walked += step;
            // Setting off stretches the body, stopping squashes it.
            if (moving !== this.moving) this.squashV += moving ? -1.6 : 2.4;
            const target = moving ? WALK_LEAN * heading : 0;
            let left = gap / 1000;
            while (left > 0) {
                const dt = Math.min(STEP_S, left);
                left -= dt;
                this.leanV +=
                    UnitMotionLook.acceleration(SPRINGS.lean, target - this.lean, this.leanV) * dt;
                this.lean += this.leanV * dt;
                this.squashV +=
                    UnitMotionLook.acceleration(SPRINGS.squash, 0 - this.squash, this.squashV) * dt;
                this.squash += this.squashV * dt;
                this.pushV +=
                    UnitMotionLook.acceleration(SPRINGS.push, 0 - this.push, this.pushV) * dt;
                this.push += this.pushV * dt;
            }
        }
        this.at = now;
        this.x = x;
        this.z = z;
        this.moving = moving;
    }

    static acceleration({ stiffness, damping }, displacement, velocity) {
        return stiffness * displacement - damping * velocity;
    }

    // Its own blow lands: a lunge toward the target (`dir`: screen side).
    strike(dir, lunge = 1) {
        this.pushV += dir * 380 * lunge;
        this.squashV -= 3;
        this.leanV += dir * 3;
    }

    // It is hit by a blow travelling to screen side `dir`.
    // `strength` below 1 for a light blow (a pellet).
    struck(dir, strength = 1) {
        this.pushV += dir * 190 * strength;
        this.squashV += 3.2 * strength;
        this.leanV += dir * 3.5 * strength;
    }

    // `cycleMs`: the length of this rig's walk clip.
    // The height of a hop (0..1) for art with no walk clip of its own (`bob`): one hop per half stride.
    hop() {
        return Math.abs(Math.sin((this.walked / STRIDE) * Math.PI * 2));
    }

    walkMs(cycleMs = WALK_CYCLE_MS) {
        return ((this.walked / STRIDE) * cycleMs) % cycleMs;
    }

    // Applies the springs to a sprite matrix [a, b, c, d, e, f] about the ground point (gx, gy) on screen.
    // `unit` is the screen size of one push step.
    // `brace` 0..1: how far into its windup it is; it crouches and draws back from the target (`side`).
    // `reach`: how far it is thrown toward the target just after its blow lands, in push steps.
    compose(m, gx, gy, unit, brace = 0, side = 1, reach = 0, lift = 0, braced = false) {
        const drawn = brace * brace,
            limit = braced ? SQUASH_LIMIT / 2 : SQUASH_LIMIT,
            squash = Math.max(-limit, Math.min(limit, this.squash + 0.16 * drawn)),
            reactionLean = braced ? Math.max(-0.12, Math.min(0.12, this.lean)) : this.lean,
            push = braced ? Math.max(-6, Math.min(6, this.push)) : this.push,
            lean = reactionLean - side * 0.2 * drawn,
            cos = Math.cos(lean),
            sin = Math.sin(lean),
            a = cos * (1 + squash),
            b = sin * (1 + squash),
            c = -sin * (1 - squash),
            d = cos * (1 - squash),
            m0 = m[0],
            m1 = m[1],
            m2 = m[2],
            m3 = m[3],
            tx = m[4] - gx,
            ty = m[5] - gy;
        m[0] = a * m0 + c * m1;
        m[1] = b * m0 + d * m1;
        m[2] = a * m2 + c * m3;
        m[3] = b * m2 + d * m3;
        m[4] = a * tx + c * ty + gx + (push + side * (reach - 9 * drawn)) * unit;
        m[5] = b * tx + d * ty + gy - lift * unit;
    }
}

const SPRINGS = Object.freeze({
    lean: UnitMotionLook.spring(3.2, 0.35),
    squash: UnitMotionLook.spring(5, 0.28),
    // In rig-art pixels at the mockup's display scale (see `unit` in compose).
    push: UnitMotionLook.spring(4.5, 0.4),
});
