import { fixedMath } from '../../core/simulation-math.js';
// A bowling ball rolling over the field (numbers: definitions/bowling-balls.js, ported from the duck bowling game's
// dynamics.mjs and sim.mjs). It is not a unit: nothing targets it and it takes no turn.
// - `sim.bowling { serial, balls, thrown }` is the only state and exists only once a ball was thrown in the match.
//   A ball: { id, kind, side, sourceId, sourceType, x, y, vx, vy, spin, charge, bite, power, phase, mode, endTick,
//   hits, wallTick, path }. `thrown` are the soldiers a ball (or another thrown soldier) flung and that can still
//   strike others: { unitId, side, sourceId, sourceType, kind, x, y, depth, untilTick, hits }.
// - Each tick runs after the contact solve (StrategySim.stepSimulation), in steps of at most `stepMs`:
//   hook (duck stepRoll: the heading turns by the spin's rate × exp(-t / tau)), travel with the reflection off the
//   terrain, buildings and the map edge (the shared SurfaceMotion cast), drag, then the soldiers it touches.
// - A slow ball coasts (`coast`): the ground drags it down and its spin dies, so it visibly rolls to a stop. Its hits
//   weaken with its speed all the way (below `minHitSpeed` it only touches).
// - A wall hit by a spinning ball also kicks it sideways, speeds it up and turns it sharply for a moment (`wall`);
//   each bounce leaves less of that. An enemy building takes damage by the speed into it.
// - A soldier is thrown as a coconut throws it: Knockback.hit with the ball's mass, `strikeSpeed` (less from a slow
//   hit) and the rolling gain, turned aside by the spin (`deflect`).
//   The ball takes the duck exchange J = (1 + e)·closing / (1/M + 1/m): a soldier up to `brace` costs it only
//   `lightDrag` of J/M; a heavier one digs in and the ball glances off it. Damage is by J. Allies are never touched
//   and flying units are out of the ground query.
// - A thrown soldier striking another of its own side passes the duck pin collision on; the thrown one flies on
//   unslowed, so a crowd does not eat the throw.
// - A stopped ball lies `restMs` and is removed.
// - Only + − × ÷ and sqrt move the ball (and the shared cast), so peers agree. Nothing is allocated while it rolls
//   except its events and the growth of its hit list.
// - `path` is [x, y, phase, spinLevel] at the tick's start and after every step: the presentation draws the curve
//   from it. phase is the drawn stripes' angle, spinLevel the remaining spin 0..1.
import { FP } from '../../core/config.js';
import { RallyGamekit } from '../../core/gamekit.js';
import { BOWLING_BALLS } from '../../definitions/bowling-balls.js';
import { KnockbackRules } from '../../definitions/knockback-rules.js';
import { UnitDefinition } from '../../definitions/units.js';
import { EntityKey } from '../entities.js';
import { IndexList } from '../index-list.js';
import { Knockback } from '../knockback.js';
import { UnitMotion } from '../navigation.js';
import { SporeSac } from '../spore-sac.js';

const { ContactHit, SweptCircleContact } = RallyGamekit;
// A body nothing moves counts as this heavy, so the ball simply bounces off it.
const IMMOVABLE = 1e9;
const MAX_BALLS = 32;
const MAX_THROWN = 256;
const PATH_STRIDE = 4;

// Reused: unit query results, the wall cast, the step's moving ball (also the aim prediction's), the swept test.
const NEARBY = new IndexList();
const CHAIN_NEARBY = new IndexList();
const CHAIN_CONTACT = { t: 0, nx: 0, ny: 0, degenerate: false };
// What the last exchange gave: the closing speed and the impulse.
const EXCHANGE = { closing: 0, impulse: 0 };
// Where in the tick (0..1) the step now running ends: the `at` of its events, for the presentation.

class BowlingBall {
    // Reusable scratch, never serialized: one synchronous resolver operates at a time.
    static #wallHit = null;
    static #chainPolicy = null;
    static #stepAt = 0;
    // exp(-x) for 0 ≤ x ≤ 0.2 by its series: basic arithmetic only.
    static decay(x) {
        return 1 - x * (1 - (x / 2) * (1 - (x / 3) * (1 - (x / 4) * (1 - (x / 5) * (1 - x / 6)))));
    }
    // Turns (ball.vx, ball.vy) by a small angle (|turn| well under 0.3 rad a step), by series.
    static turnVelocity(ball, turn) {
        const t2 = turn * turn,
            c = 1 - (t2 / 2) * (1 - (t2 / 12) * (1 - t2 / 30)),
            s = turn * (1 - (t2 / 6) * (1 - (t2 / 20) * (1 - t2 / 42))),
            vx = ball.vx * c - ball.vy * s;
        ball.vy = ball.vx * s + ball.vy * c;
        ball.vx = vx;
    }
    static sign(value) {
        return value > 0 ? 1 : value < 0 ? -1 : 0;
    }

    static spec(kind) {
        const spec = BOWLING_BALLS[kind];
        if (!spec) throw new Error('알 수 없는 볼링공입니다: ' + kind);
        return spec;
    }

    // The remaining spin, 0..1: what the drawn stripes and the deflection read.
    static spinLevel(ball) {
        return Math.min(1, Math.abs(ball.spin) * Math.max(ball.charge, ball.bite));
    }

    // A new rolling ball record at (x, y) along the unit direction (dx, dy). `spin` is -1..1: positive turns the
    // heading from +x toward +y (clockwise on screen).
    static record(spec, x, y, dx, dy, spin, out = {}, speedScale = 1) {
        out.x = x;
        out.y = y;
        out.vx = dx * spec.speed * speedScale;
        out.vy = dy * spec.speed * speedScale;
        out.spin = spin;
        out.charge = 1;
        out.bite = 0;
        out.power = 1;
        out.phase = 0;
        return out;
    }

    // Throws a ball. (dx, dy) need not be a unit vector. The ball starts at (x, y), moved out of an obstacle if it
    // would start inside one. Callable inside or between ticks; returns the ball.
    // A recovered throw (HeroBowling) may be faster (`speedScale`) and hook harder (|spin| up to 2); `chain` is how
    // many recoveries led to it (-1: never recovered).
    static throw(sim, throwing) {
        const { kind, side, sourceId = null, sourceType, x, y, dx, dy, spin } = throwing,
            { speedScale = 1, chain = 0 } = throwing;
        const spec = this.spec(kind),
            length = fixedMath.sqrt(dx * dx + dy * dy);
        if (
            !(length > 0) ||
            !(spin >= -2 && spin <= 2) ||
            !(speedScale > 0) ||
            (side !== 0 && side !== 1) ||
            !Number.isFinite(x) ||
            !Number.isFinite(y)
        )
            throw new Error('볼링 투구 값이 올바르지 않습니다.');
        const state = (sim.bowling ??= { serial: 0, balls: [], thrown: [] });
        if (state.balls.length >= MAX_BALLS) state.balls.shift();
        sim.navigation.sync();
        const free = sim.navigation.motion.surface.recover(
            Math.max(spec.radius, Math.min(sim.world.width - spec.radius, x)),
            Math.max(spec.radius, Math.min(sim.world.height - spec.radius, y)),
            spec.radius,
            null,
            { x: 0, y: 0 },
        );
        const ball = this.record(
            spec,
            free.x,
            free.y,
            dx / length,
            dy / length,
            spin,
            { id: ++state.serial, kind, side, sourceId, sourceType, chain },
            speedScale,
        );
        ball.mode = 'roll';
        // The tick it was thrown for: it rolls from this tick's ball step on.
        ball.startTick = null;
        ball.endTick = null;
        ball.hits = [];
        ball.wallTick = null;
        ball.path = [ball.x, ball.y, 0, this.spinLevel(ball)];
        state.balls.push(ball);
        return ball;
    }

    // One step of `h` seconds: hook, travel with reflections, drag. `ball` is a ball or the aim's scratch record.
    // `onWall(nx, ny, inwardSpeed, obstacle)` is called for each reflection.
    static advance(sim, spec, ball, h, onWall = null, context = null) {
        const tau = spec.hook.tauMs / 1000,
            rate = Math.max(
                -spec.hook.maxRate,
                Math.min(spec.hook.maxRate, ball.spin * spec.curve),
            ),
            left = BowlingBall.decay(h / tau);
        let turn = rate * tau * ball.charge * (1 - left);
        ball.charge *= left;
        if (ball.bite > 0) {
            const biteTau = spec.wall.biteMs / 1000,
                biteLeft = BowlingBall.decay(h / biteTau);
            turn +=
                BowlingBall.sign(ball.spin) * spec.wall.bite * biteTau * ball.bite * (1 - biteLeft);
            ball.bite = ball.bite * biteLeft < 0.02 ? 0 : ball.bite * biteLeft;
        }
        BowlingBall.turnVelocity(ball, turn);
        const surface = sim.navigation.motion.surface,
            hit = (BowlingBall.#wallHit ??= new ContactHit());
        let remain = 1;
        for (let pass = 0; pass < 3 && remain > 1e-6; pass++) {
            const mx = ball.vx * h * remain,
                my = ball.vy * h * remain;
            if (!surface.cast(ball.x, ball.y, mx, my, spec.radius, null, hit)) {
                ball.x += mx;
                ball.y += my;
                break;
            }
            const t = Math.max(0, Math.min(1, hit.t)),
                nx = hit.nx,
                ny = hit.ny,
                obstacle = hit.obstacle,
                inward = -(ball.vx * nx + ball.vy * ny);
            // Stop a hair short of the surface.
            ball.x += mx * t + nx * 0.02;
            ball.y += my * t + ny * 0.02;
            remain *= 1 - t;
            if (!(inward > 0)) continue;
            ball.vx += (1 + spec.bounce) * inward * nx;
            ball.vy += (1 + spec.bounce) * inward * ny;
            this.biteWall(spec, ball, nx, ny, inward);
            onWall?.(context, ball, nx, ny, inward, obstacle);
        }
        const drag = BowlingBall.decay(spec.drag * h);
        ball.vx *= drag;
        ball.vy *= drag;
        let speed = fixedMath.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
        const coast = spec.coast;
        if (speed < coast.speed) {
            speed = this.brake(ball, speed, coast.decel * h * (1 - speed / coast.speed));
            const fade = BowlingBall.decay((h * 1000) / coast.spinFadeMs);
            ball.charge *= fade;
            ball.bite *= fade;
        }
        // The drawn ball turns by its spin and by the ground it covers, the same way round.
        ball.phase +=
            (BowlingBall.sign(ball.spin) || 1) *
            h *
            (spec.spinShowRate * this.spinLevel(ball) + speed / (spec.radius * 2));
        return speed;
    }

    // Takes `loss` off the ball's speed; returns what is left.
    static brake(ball, speed, loss) {
        const left = speed > loss ? speed - loss : 0,
            keep = speed > 0 ? left / speed : 0;
        ball.vx *= keep;
        ball.vy *= keep;
        return left;
    }

    // The spin gripping a wall it just bounced off (normal (nx, ny) into the field).
    static biteWall(spec, ball, nx, ny, inward) {
        const turn = BowlingBall.sign(ball.spin);
        if (!turn || inward < spec.settleSpeed || ball.power < 0.1) return;
        const wall = spec.wall,
            power = ball.power * Math.abs(ball.spin),
            kick = turn * wall.grip * inward * power;
        ball.vx += -ny * kick;
        ball.vy += nx * kick;
        const speed = fixedMath.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
        if (speed > 0) {
            const gained = Math.max(speed, Math.min(spec.speed, speed * (1 + wall.regain * power)));
            ball.vx *= gained / speed;
            ball.vy *= gained / speed;
        }
        ball.charge = Math.min(1, ball.charge + wall.refill * power);
        ball.bite = power;
        ball.power *= wall.keep;
    }

    // The ball's mass exchange with a body of `mass` moving at (ux, uy), contact normal (nx, ny) from the ball to
    // it. A body above `brace` counts as heavier still (it digs in). False when they are not closing.
    static exchange(spec, ball, nx, ny, ux, uy, mass, fixed) {
        const closing = (ball.vx - ux) * nx + (ball.vy - uy) * ny;
        if (!(closing > 0)) return false;
        const effective = fixed ? IMMOVABLE : mass * Math.max(1, mass / spec.brace),
            impulse = ((1 + spec.restitution) * closing) / (1 / spec.mass + 1 / effective),
            share = fixed || mass > spec.brace ? 1 : spec.lightDrag;
        ball.vx -= (nx * impulse * share) / spec.mass;
        ball.vy -= (ny * impulse * share) / spec.mass;
        EXCHANGE.closing = closing;
        EXCHANGE.impulse = impulse;
        return true;
    }

    static fixedBody(unit) {
        return UnitMotion.locked(unit) || !!UnitDefinition.get(unit.type).unshovable;
    }

    // A soldier a ball or a thrown body can strike: living or flying dead, near the ground, not bound or subdued.
    static strikable(unit) {
        return !SporeSac.bound(unit) && unit.subdued !== true;
    }

    // StrategySim.stepSimulation, after every body has moved for the tick.
    static update(sim) {
        const state = sim.bowling;
        if (!state || (!state.balls.length && !state.thrown.length)) return;
        sim.navigation.sync();
        this.updateThrown(sim, state);
        let write = 0;
        for (let i = 0; i < state.balls.length; i++) {
            const ball = state.balls[i];
            if (this.updateBall(sim, state, ball)) state.balls[write++] = ball;
        }
        state.balls.length = write;
    }

    static updateBall(sim, state, ball) {
        const spec = this.spec(ball.kind);
        if (ball.startTick === null) {
            ball.startTick = sim.tick;
            ball.endTick = sim.tick + sim.time.ceilTicks(spec.rollMs);
            sim.events.push({
                type: 'bowlingThrow',
                at: 0,
                side: ball.side,
                sourceId: ball.sourceId,
                kind: ball.kind,
                x: ball.x,
                y: ball.y,
                vx: ball.vx,
                vy: ball.vy,
                spin: ball.spin,
            });
        }
        if (ball.mode === 'rest') {
            if (sim.tick >= ball.endTick) return false;
            this.holdPath(ball);
            return true;
        }
        const steps = Math.ceil(1000 / sim.tps / spec.stepMs),
            h = 1 / (sim.tps * steps),
            speedNow = fixedMath.sqrt(ball.vx * ball.vx + ball.vy * ball.vy),
            // Everything the ball can reach this tick, with room for the speed a wall gives back.
            reach = (Math.max(speedNow, spec.speed) * 1.5) / sim.tps + spec.radius,
            count = sim.nearbyUnits(
                ball.x,
                ball.y,
                reach + sim.maxUnitRadius,
                1 - ball.side,
                NEARBY,
            ),
            path = ball.path;
        path.length = (steps + 1) * PATH_STRIDE;
        this.sample(ball, 0);
        let speed = speedNow;
        for (let k = 1; k <= steps; k++) {
            BowlingBall.#stepAt = k / steps;
            speed = this.advance(sim, spec, ball, h, this.wallStruck, sim);
            this.strike(sim, state, spec, ball, count);
            speed = fixedMath.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
            if (sim.tick >= ball.endTick) speed = this.brake(ball, speed, spec.brakeDecel * h);
            this.sample(ball, k);
        }
        if (speed < spec.coast.stopSpeed) {
            ball.mode = 'rest';
            ball.vx = 0;
            ball.vy = 0;
            ball.charge = 0;
            ball.bite = 0;
            ball.endTick = sim.tick + sim.time.ceilTicks(spec.restMs);
            sim.events.push({
                type: 'bowlingRest',
                side: ball.side,
                kind: ball.kind,
                x: ball.x,
                y: ball.y,
            });
        }
        return true;
    }

    static sample(ball, k) {
        const path = ball.path,
            at = k * PATH_STRIDE;
        path[at] = ball.x;
        path[at + 1] = ball.y;
        path[at + 2] = ball.phase;
        path[at + 3] = this.spinLevel(ball);
    }

    static holdPath(ball) {
        ball.path.length = PATH_STRIDE;
        this.sample(ball, 0);
    }

    // A reflection of a live ball (advance's onWall): the bounce event and an enemy building's damage.
    static wallStruck(sim, ball, nx, ny, inward, obstacle) {
        const spec = BowlingBall.spec(ball.kind);
        // A ball pressed along a surface touches it again and again: only a real bounce is told.
        if (inward < spec.minHitSpeed) return;
        const building = obstacle ? sim.buildingById.get(obstacle.buildingId) : null,
            hostile = !!building && sim.isHostileCombatBuilding(ball.side, building),
            x = ball.x - nx * spec.radius,
            y = ball.y - ny * spec.radius;
        sim.events.push({
            type: 'bowlingBounce',
            at: BowlingBall.#stepAt,
            side: ball.side,
            kind: ball.kind,
            x,
            y,
            nx,
            ny,
            speed: Math.round(inward),
            spin: BowlingBall.spinLevel(ball) * BowlingBall.sign(ball.spin),
            isBuilding: !!building,
        });
        ball.wallTick = sim.tick;
        if (!hostile || !BowlingBall.mayHit(sim, spec, ball, EntityKey.number(building.id) * 2 + 1))
            return;
        sim.applyDamage(
            ball.side,
            ball.sourceType,
            building,
            true,
            Math.round(spec.buildingDamage * Math.min(1, inward / spec.speed)),
            ball.sourceId,
            { sourceDamageResolved: true, damageClass: 'normal', suppressImpactFx: true },
        );
    }

    // True, and recorded, when the ball has not struck `key` within rehitMs.
    static mayHit(sim, spec, ball, key) {
        const hits = ball.hits,
            since = sim.tick - sim.time.ceilTicks(spec.rehitMs);
        for (let k = hits.length - 2; k >= 0; k -= 2)
            if (hits[k] === key) {
                if (hits[k + 1] > since) return false;
                hits[k + 1] = sim.tick;
                return true;
            }
        hits.push(key, sim.tick);
        return true;
    }

    // The soldiers the ball touches after one step, in the tick's query order.
    static strike(sim, state, spec, ball, count) {
        for (let k = 0; k < count; k++) {
            const unit = sim.units[NEARBY.items[k]];
            if (!unit?.alive || !this.strikable(unit)) continue;
            const radius = sim.unitRadius(unit),
                reach = spec.radius + radius,
                dx = unit.x - ball.x,
                dy = unit.y - ball.y,
                d2 = dx * dx + dy * dy;
            if (d2 >= reach * reach || UnitMotion.heightFP(unit) > spec.radius * 2 * FP) continue;
            const d = fixedMath.sqrt(d2),
                speed = fixedMath.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
            if (!(speed > 0)) return;
            const nx = d > 1e-6 ? dx / d : ball.vx / speed,
                ny = d > 1e-6 ? dy / d : ball.vy / speed,
                fixed = this.fixedBody(unit),
                mass = sim.mass(unit),
                m = unit.impactMotion,
                heavy = fixed || mass > spec.brace;
            // A body that digs in stays solid to the ball.
            if (heavy) this.pushOut(sim, spec, ball, nx, ny, reach - d);
            const ux = m ? m.vxFP / FP : 0,
                uy = m ? m.vyFP / FP : 0;
            if ((ball.vx - ux) * nx + (ball.vy - uy) * ny < spec.minHitSpeed) {
                if (heavy) this.exchange(spec, ball, nx, ny, ux, uy, mass, fixed);
                continue;
            }
            if (!this.mayHit(sim, spec, ball, EntityKey.number(unit.id) * 2)) {
                if (heavy) this.exchange(spec, ball, nx, ny, ux, uy, mass, fixed);
                continue;
            }
            const level = this.spinLevel(ball) * BowlingBall.sign(ball.spin);
            this.exchange(spec, ball, nx, ny, ux, uy, mass, fixed);
            const { impulse, closing } = EXCHANGE,
                // The spinning surface drags the soldier aside.
                aside = spec.deflect * level,
                tx = nx - ny * aside,
                ty = ny + nx * aside,
                damage = Math.round(Math.min(spec.damage, impulse * spec.damagePerImpulse));
            if (!fixed)
                Knockback.hit(sim, unit, {
                    dx: tx,
                    dy: ty,
                    mass: spec.mass,
                    speed: spec.strikeSpeed * Math.min(1, closing / spec.fullHitSpeed),
                    gain: KnockbackRules.gain.roll,
                    sourceId: ball.sourceId,
                    originX: ball.x,
                    originY: ball.y,
                });
            this.track(sim, state, spec, unit, ball, 0, EntityKey.number(unit.id));
            sim.events.push({
                type: 'bowlingHit',
                at: BowlingBall.#stepAt,
                side: ball.side,
                sourceId: ball.sourceId,
                targetId: unit.id,
                kind: ball.kind,
                x: ball.x + nx * spec.radius,
                y: ball.y + ny * spec.radius,
                nx,
                ny,
                speed: Math.round(closing),
                spin: level,
                braced: heavy,
                damage,
            });
            sim.applyDamage(ball.side, ball.sourceType, unit, false, damage, ball.sourceId, {
                sourceDamageResolved: true,
                damageClass: 'normal',
                suppressImpactFx: true,
            });
        }
    }

    static pushOut(sim, spec, ball, nx, ny, overlap) {
        const x = ball.x - nx * overlap,
            y = ball.y - ny * overlap;
        if (sim.navigation.motion.surface.clear(ball.x, ball.y, x, y, spec.radius)) {
            ball.x = x;
            ball.y = y;
        }
    }

    // Remembers a flung soldier so it can strike others. `from` is the body it must not strike back.
    static track(sim, state, spec, unit, source, depth, from) {
        if (!unit.impactMotion || state.thrown.length >= MAX_THROWN) return;
        const until = sim.tick + sim.time.ceilTicks(spec.chain.ms);
        let entry = null;
        for (let i = 0; i < state.thrown.length; i++)
            if (state.thrown[i].unitId === unit.id) {
                entry = state.thrown[i];
                break;
            }
        if (!entry) {
            entry = { unitId: unit.id, hits: [] };
            state.thrown.push(entry);
        }
        entry.kind = source.kind;
        entry.side = source.side;
        entry.sourceId = source.sourceId;
        entry.sourceType = source.sourceType;
        entry.x = unit.x;
        entry.y = unit.y;
        entry.depth = depth;
        entry.untilTick = until;
        if (!entry.hits.includes(from)) entry.hits.push(from);
    }

    // The flung soldiers strike others of their side along the way they moved this tick.
    static updateThrown(sim, state) {
        const thrown = state.thrown,
            // Entries added during this pass first move next tick.
            count = thrown.length;
        for (let i = 0; i < count; i++) {
            const entry = thrown[i],
                unit = sim.unitById.get(entry.unitId),
                m = unit?.impactMotion;
            if (!unit || !m || sim.tick > entry.untilTick || unit.side === entry.side) {
                entry.untilTick = -1;
                continue;
            }
            const spec = this.spec(entry.kind),
                vx = m.vxFP / FP,
                vy = m.vyFP / FP;
            if (vx * vx + vy * vy >= spec.chain.minSpeed * spec.chain.minSpeed)
                this.chainStrikes(sim, state, spec, entry, unit);
            entry.x = unit.x;
            entry.y = unit.y;
        }
        let write = 0;
        for (let i = 0; i < thrown.length; i++)
            if (thrown[i].untilTick >= 0) thrown[write++] = thrown[i];
        thrown.length = write;
    }

    static chainStrikes(sim, state, spec, entry, unit) {
        const chain = spec.chain,
            x0 = entry.x,
            y0 = entry.y,
            mx = unit.x - x0,
            my = unit.y - y0,
            radius = sim.unitRadius(unit),
            count = sim.nearbyUnits(
                x0 + mx / 2,
                y0 + my / 2,
                fixedMath.sqrt(mx * mx + my * my) / 2 + radius + sim.maxUnitRadius,
                unit.side,
                CHAIN_NEARBY,
            );
        BowlingBall.#chainPolicy ??= { ...SweptCircleContact.policies.relative, retreat: 0 };
        for (let k = 0; k < count; k++) {
            const other = sim.units[CHAIN_NEARBY.items[k]];
            if (other === unit || !other?.alive || !this.strikable(other)) continue;
            const key = EntityKey.number(other.id);
            if (entry.hits.includes(key)) continue;
            const reach = radius + sim.unitRadius(other),
                rx = x0 - other.x,
                ry = y0 - other.y;
            let t = 0;
            if (rx * rx + ry * ry > reach * reach) {
                if (
                    !SweptCircleContact.cast(
                        rx,
                        ry,
                        mx,
                        my,
                        reach,
                        BowlingBall.#chainPolicy,
                        CHAIN_CONTACT,
                    )
                )
                    continue;
                t = CHAIN_CONTACT.t;
            }
            if (
                Math.abs(UnitMotion.heightFP(unit) - UnitMotion.heightFP(other)) >
                chain.heightReach * FP
            )
                continue;
            let nx = other.x - (x0 + mx * t),
                ny = other.y - (y0 + my * t);
            const length = fixedMath.sqrt(nx * nx + ny * ny);
            if (!(length > 1e-6)) continue;
            nx /= length;
            ny /= length;
            const m = unit.impactMotion,
                o = other.impactMotion,
                closing =
                    ((m.vxFP - (o?.vxFP || 0)) * nx) / FP + ((m.vyFP - (o?.vyFP || 0)) * ny) / FP;
            if (!(closing > chain.minSpeed)) continue;
            const fixed = this.fixedBody(other),
                massA = sim.mass(unit),
                massB = sim.mass(other),
                impulse = ((1 + chain.restitution) * closing) / (1 / massA + 1 / massB),
                damage = Math.round(Math.min(spec.damage * 0.75, impulse * chain.damagePerImpulse));
            entry.hits.push(key);
            if (!fixed)
                Knockback.push(
                    sim,
                    other,
                    nx,
                    ny,
                    impulse * chain.share,
                    entry.sourceId,
                    other.x - nx * sim.unitRadius(other),
                    other.y - ny * sim.unitRadius(other),
                );
            if (entry.depth + 1 < chain.depth)
                this.track(
                    sim,
                    state,
                    spec,
                    other,
                    entry,
                    entry.depth + 1,
                    EntityKey.number(unit.id),
                );
            sim.events.push({
                type: 'bowlingChain',
                at: t,
                side: entry.side,
                sourceId: entry.sourceId,
                thrownId: unit.id,
                targetId: other.id,
                x: other.x - nx * sim.unitRadius(other),
                y: other.y - ny * sim.unitRadius(other),
                nx,
                ny,
                depth: entry.depth + 1,
                damage,
            });
            // The struck one, then the thrown one (it may have died on the way already).
            for (let side = 0; side < 2; side++) {
                const target = side ? unit : other;
                if (target.alive)
                    sim.applyDamage(
                        entry.side,
                        entry.sourceType,
                        target,
                        false,
                        damage,
                        entry.sourceId,
                        {
                            sourceDamageResolved: true,
                            damageClass: 'normal',
                            suppressImpactFx: true,
                        },
                    );
            }
        }
    }

    static view(sim) {
        return sim.bowling?.balls ?? null;
    }

    static validate(state) {
        const bowling = state.bowling;
        if (bowling === undefined) return;
        const finite = (record, keys) => keys.every((key) => Number.isFinite(record?.[key]));
        if (
            !Number.isSafeInteger(bowling.serial) ||
            !Array.isArray(bowling.balls) ||
            bowling.balls.length > MAX_BALLS ||
            !Array.isArray(bowling.thrown) ||
            bowling.thrown.length > MAX_THROWN ||
            bowling.balls.some(
                (ball) =>
                    !BOWLING_BALLS[ball?.kind] ||
                    !finite(ball, [
                        'x',
                        'y',
                        'vx',
                        'vy',
                        'spin',
                        'charge',
                        'bite',
                        'power',
                        'phase',
                    ]) ||
                    !['roll', 'rest'].includes(ball.mode) ||
                    !Number.isSafeInteger(ball.chain) ||
                    !Array.isArray(ball.hits) ||
                    !Array.isArray(ball.path),
            ) ||
            bowling.thrown.some(
                (entry) =>
                    !BOWLING_BALLS[entry?.kind] ||
                    typeof entry.unitId !== 'string' ||
                    !finite(entry, ['x', 'y', 'depth', 'untilTick']) ||
                    !Array.isArray(entry.hits),
            )
        )
            throw new Error('게임 snapshot의 볼링공 상태가 잘못되었습니다.');
    }
}

export { BowlingBall, PATH_STRIDE };
