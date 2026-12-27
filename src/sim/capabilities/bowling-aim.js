import { fixedMath } from '../../core/simulation-math.js';
// The thrower's own choice of direction and hook (BowlingBall): a handful of candidates are rolled ahead with the
// ball's own step (hook, reflections, drag, speed lost to the bodies in the way) against where the enemies stand now,
// each from the point that throw would leave the hand, and the one that strikes the most of them wins; with none,
// one that drives into a hostile building. Read only: no state, no events.
// Cost per call, at most: (ANCHORS + 1 fallback) × OFFSETS × SPINS = 4 × 3 × 4 = 48 candidates, each
// HORIZON_MS / STEP_MS = 48 steps (one wall cast each) against the MAX_TARGETS = 64 nearest enemies: 2,304 casts and
// 147,456 distance tests (the fallback is rolled only when the soldiers' directions hit nothing).
import { FP } from '../../core/config.js';
import { EntityKey } from '../entities.js';
import { IndexList } from '../index-list.js';
import { UnitMotion } from '../navigation.js';
import { BowlingBall } from './bowling-ball.js';

const MAX_TARGETS = 64;
const ANCHORS = 3;
// Turns off an anchor's direction: 0 first (the tie goes to the straightest), then ∓18°, as [cos, sin].
const OFFSETS = Object.freeze([
    Object.freeze([1, 0]),
    Object.freeze([0.9510565162951535, -0.30901699437494745]),
    Object.freeze([0.9510565162951535, 0.30901699437494745]),
]);
const SPINS = Object.freeze([0.5, -0.5, 1, -1]);
const STEP_MS = 50;
const HORIZON_MS = 2400;
// How close a crowd's members are counted around a soldier.
const CROWD_RADIUS = 90;

const QUERY = new IndexList();
// The nearest enemies, sorted: parallel columns.
const near = {
    count: 0,
    x: new Float64Array(MAX_TARGETS),
    y: new Float64Array(MAX_TARGETS),
    radius: new Float64Array(MAX_TARGETS),
    mass: new Float64Array(MAX_TARGETS),
    distance: new Float64Array(MAX_TARGETS),
    key: new Float64Array(MAX_TARGETS),
    fixed: new Uint8Array(MAX_TARGETS),
    struck: new Uint8Array(MAX_TARGETS),
};
const COLUMNS = ['x', 'y', 'radius', 'mass', 'distance', 'key', 'fixed'];
const probe = {};
// What the last roll met besides soldiers.
const rolled = { building: false, minHitSpeed: 0 };
const anchors = new Float64Array(ANCHORS * 2);

class BowlingAim {
    // How far a ball of this spec goes at most within the horizon.
    static range(spec) {
        return Math.min(
            (spec.speed - spec.settleSpeed) / spec.drag,
            (spec.speed * HORIZON_MS) / 1000,
        );
    }

    // The enemies a ball of this spec thrown from around (x, y) could reach.
    static collect(sim, side, x, y, spec) {
        const range = this.range(spec) + spec.radius;
        near.count = 0;
        const found = sim.nearbyUnits(x, y, range, 1 - side, QUERY);
        for (let k = 0; k < found; k++) {
            const unit = sim.units[QUERY.items[k]];
            if (!unit?.alive || !BowlingBall.strikable(unit)) continue;
            // The ball passes under a body this high.
            if (UnitMotion.heightFP(unit) > spec.radius * 2 * FP) continue;
            const distance = (unit.x - x) ** 2 + (unit.y - y) ** 2,
                key = EntityKey.number(unit.id);
            if (distance > range * range) continue;
            // Insertion into the nearest MAX_TARGETS, ties by id.
            let at = near.count;
            while (
                at > 0 &&
                (near.distance[at - 1] > distance ||
                    (near.distance[at - 1] === distance && near.key[at - 1] > key))
            )
                at--;
            if (at >= MAX_TARGETS) continue;
            const last = Math.min(near.count, MAX_TARGETS - 1);
            for (let c = 0; c < COLUMNS.length; c++) near[COLUMNS[c]].copyWithin(at + 1, at, last);
            near.x[at] = unit.x;
            near.y[at] = unit.y;
            near.radius[at] = sim.unitRadius(unit);
            near.mass[at] = sim.mass(unit);
            near.distance[at] = distance;
            near.key[at] = key;
            near.fixed[at] = BowlingBall.fixedBody(unit) ? 1 : 0;
            near.count = Math.min(MAX_TARGETS, near.count + 1);
        }
        return near.count;
    }

    // Unit directions toward: the nearest enemy, the one with the most others around it, and the middle of them all.
    static anchorDirections(x, y) {
        let dense = 0,
            most = -1,
            sumX = 0,
            sumY = 0;
        for (let i = 0; i < near.count; i++) {
            sumX += near.x[i];
            sumY += near.y[i];
            let around = 0;
            for (let j = 0; j < near.count; j++)
                if (
                    (near.x[i] - near.x[j]) ** 2 + (near.y[i] - near.y[j]) ** 2 <=
                    CROWD_RADIUS * CROWD_RADIUS
                )
                    around++;
            if (around > most) {
                most = around;
                dense = i;
            }
        }
        const points = [
            near.x[0],
            near.y[0],
            near.x[dense],
            near.y[dense],
            sumX / near.count,
            sumY / near.count,
        ];
        let count = 0;
        for (let i = 0; i < ANCHORS; i++) {
            const dx = points[i * 2] - x,
                dy = points[i * 2 + 1] - y,
                length = fixedMath.sqrt(dx * dx + dy * dy);
            if (!(length > 1e-6)) continue;
            anchors[count * 2] = dx / length;
            anchors[count * 2 + 1] = dy / length;
            count++;
        }
        return count;
    }

    // Rolls one candidate ahead: how many of the collected enemies it strikes as the ball itself would (closing at
    // `minHitSpeed` or more at first touch). `rolled.building` tells whether it also drives into a hostile building.
    static roll(sim, spec, side, x, y, dx, dy, spin, speedScale) {
        BowlingBall.record(spec, x, y, dx, dy, spin, probe, speedScale);
        probe.side = side;
        rolled.building = false;
        rolled.minHitSpeed = spec.minHitSpeed;
        near.struck.fill(0, 0, near.count);
        const h = STEP_MS / 1000;
        let score = 0;
        for (let time = 0; time < HORIZON_MS; time += STEP_MS) {
            const fromX = probe.x,
                fromY = probe.y,
                speed = BowlingBall.advance(sim, spec, probe, h, this.wallProbed, sim);
            const mx = probe.x - fromX,
                my = probe.y - fromY,
                length2 = mx * mx + my * my;
            for (let i = 0; i < near.count; i++) {
                if (near.struck[i]) continue;
                // The soldier against this step's segment.
                const rx = near.x[i] - fromX,
                    ry = near.y[i] - fromY,
                    along = length2 > 0 ? (rx * mx + ry * my) / length2 : 0,
                    t = Math.max(0, Math.min(1, along)),
                    px = rx - mx * t,
                    py = ry - my * t,
                    reach = spec.radius + near.radius[i];
                if (px * px + py * py >= reach * reach) continue;
                // The contact normal is the one where the ball first touches, not at the closest approach.
                const off = rx * rx + ry * ry - along * along * length2,
                    back =
                        length2 > 0
                            ? fixedMath.sqrt(Math.max(0, reach * reach - off) / length2)
                            : 0,
                    first = length2 > 0 ? Math.max(0, along - back) : 0,
                    cx = rx - mx * first,
                    cy = ry - my * first,
                    d = fixedMath.sqrt(cx * cx + cy * cy);
                if (!(d > 1e-6)) continue;
                const nx = cx / d,
                    ny = cy / d,
                    fixed = near.fixed[i] === 1,
                    hit = probe.vx * nx + probe.vy * ny >= spec.minHitSpeed;
                // A light body touched too softly is passed over; a heavy one still takes the ball's speed.
                if (hit || fixed || near.mass[i] > spec.brace)
                    BowlingBall.exchange(spec, probe, nx, ny, 0, 0, near.mass[i], fixed);
                if (!hit) continue;
                near.struck[i] = 1;
                score++;
            }
            if (speed < spec.settleSpeed) break;
        }
        return score;
    }

    // roll's onWall: the same test a live ball makes before it damages a building (BowlingBall.wallStruck).
    static wallProbed(sim, ball, nx, ny, inward, obstacle) {
        if (!obstacle || rolled.building) return;
        const building = sim.buildingById.get(obstacle.buildingId);
        if (
            building &&
            inward >= rolled.minHitSpeed &&
            sim.isHostileCombatBuilding(ball.side, building)
        )
            rolled.building = true;
    }

    // Does this exact throw (as `choose` reads it) strike a soldier or a hostile building now?
    static strikes(sim, throwing, dx, dy, spin) {
        const { kind, side, x, y, origin, speedScale = 1 } = throwing,
            spec = BowlingBall.spec(kind),
            from = origin?.(dx, dy) ?? throwing;
        this.collect(sim, side, x, y, spec);
        sim.navigation.sync();
        const score = this.roll(sim, spec, side, from.x, from.y, dx, dy, spin, speedScale);
        return score > 0 || rolled.building;
    }

    // The throw of a thrower at (x, y): { dx, dy, spin, score, building, candidates, targets }. The ball of each
    // direction starts at `origin(dx, dy)` (default (x, y)). The most soldiers struck wins; with none, a throw that
    // drives into a hostile building. `score` 0 and `building` false: nothing tried hits anything.
    // (fallbackX, fallbackY) is tried when the soldiers' directions hit nothing. `forward` keeps the throw within 60°
    // of that direction; `spins` are the hooks tried; `speedScale`·`spinScale` are those of a recovered throw and
    // no hook is smaller than `minSpin`. The returned spin is the one to throw with.
    static choose(sim, throwing) {
        const { kind, side, x, y, origin, fallbackX = 0, fallbackY = side ? 1 : -1 } = throwing,
            { forward = false, spins = SPINS, speedScale = 1, spinScale = 1 } = throwing,
            { minSpin = 0 } = throwing,
            hooks = spins.map(
                (spin) => Math.sign(spin) * Math.max(minSpin, Math.abs(spin * spinScale)),
            ),
            spec = BowlingBall.spec(kind),
            targets = this.collect(sim, side, x, y, spec),
            length = fixedMath.sqrt(fallbackX * fallbackX + fallbackY * fallbackY) || 1,
            best = {
                dx: fallbackX / length,
                dy: fallbackY / length,
                spin: hooks[0],
                score: 0,
                building: false,
                candidates: 0,
                targets,
            };
        sim.navigation.sync();
        const count = targets ? this.anchorDirections(x, y) : 0;
        const ahead = (dx, dy) => !forward || dx * fallbackX + dy * fallbackY >= 0.5 * length;
        const around = (ax, ay) => {
            for (const [cos, sin] of OFFSETS) {
                const dx = ax * cos - ay * sin,
                    dy = ax * sin + ay * cos;
                if (!ahead(dx, dy)) continue;
                const from = origin?.(dx, dy) ?? throwing;
                for (const spin of hooks) {
                    const score = this.roll(
                        sim,
                        spec,
                        side,
                        from.x,
                        from.y,
                        dx,
                        dy,
                        spin,
                        speedScale,
                    );
                    best.candidates++;
                    const first = !best.score && !best.building && rolled.building;
                    if (score > best.score || first) {
                        best.score = score;
                        best.building = rolled.building;
                        best.dx = dx;
                        best.dy = dy;
                        best.spin = spin;
                    }
                }
            }
        };
        if (count && ahead(anchors[0], anchors[1])) {
            best.dx = anchors[0];
            best.dy = anchors[1];
        }
        for (let a = 0; a < count; a++) around(anchors[a * 2], anchors[a * 2 + 1]);
        if (!best.score && !best.building) around(fallbackX / length, fallbackY / length);
        return best;
    }

    static throwBest(sim, throwing) {
        const choice = this.choose(sim, throwing),
            ball = BowlingBall.throw(sim, {
                ...throwing,
                dx: choice.dx,
                dy: choice.dy,
                spin: choice.spin,
            });
        return { ball, choice };
    }
}

export { BowlingAim };
