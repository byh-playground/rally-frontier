// Contract (HeroBowling):
// - 영웅 정의의 `bowlingAttack { ball, every, windupMs, swingMs, followMs, holdMs }`는 근접 평타를 치고 every번째 평타 자리에
//   볼링공(BowlingBall)을 던지는 영웅이다. 평타를 칠 때마다 게이지(`heroBowl.gauge`)가 한 칸 차고, every-1칸이면 다음
//   공격이 투구다. 투구는 서서 준비(windupMs) → 휘두름(swingMs, 시작할 때 방향·훅을 BowlingAim이 고름) → 놓기 →
//   마무리(followMs)이고 그동안 다른 행동을 하지 않는다. 영웅 포탄의 `landingStrike.delivery`는 착지하자마자 앞(적 본진
//   쪽)으로 던지는 개시 투구다.
// - 공은 맞힐 것이 있을 때만 나간다: BowlingAim이 고른 투구가 적 병력(없으면 적 건물)에 맞아야 한다. 맞힐 투구가 없으면
//   평타 투구는 시작하지 않고 근접 평타를 계속하며(게이지는 찬 채), 개시 투구는 하지 않고, 자동 한 방은 다음 확인으로
//   미룬다. 휘두름 시작과 놓는 순간에 다시 확인해, 놓을 때 고른 방향이 빗나가게 됐으면 방향을 다시 고르고 그래도 없으면
//   던지지 않고 동작을 끝낸다(게이지·재사용 대기 그대로, 회수 투구면 주워 든 공은 없어진다).
// - 2레벨 `bowlGauge { killGauge }`: 평타(Definition `basicSplash`의 주변 피해 포함, BasicSplash)로 적 병력을 쓰러뜨리면
//   한 명마다 게이지가 killGauge칸 더 찬다(공의 처치는 안 셈).
// - `recovery { reach, enemyWithin, chain, dashSpeed, dashMs, restMs, pickupMs, speedStep, spinStep }`: 자기가 마지막에
//   던진 공이 reach 안에 멈춰 있고 영웅 둘레 enemyWithin 안에 보이는 지상 적 병력이 있으면 짧은 대시(dashMs 돌진 +
//   restMs 숨)를 이어 달려가 줍고(pickupMs) 곧바로 다시 던진다. 적이 없으면 가지 않고 공은 제때 사라진다(회수 투구에서
//   이어지는 다음 회수도 같다). 대시 중에는 병력과 부딪히지 않고 넉백을 받지 않으며, 지형·건물에는 막힌다. 한 번 던진
//   공에서 이어지는 회수 투구는 chain번까지이고(공의 `chain`), n번째 회수 투구는 속도 1 + n × speedStep배, 훅
//   1 + n × spinStep배다.
// - 자동 한 방(HeroUltimate `spinBall`)은 같은 투구 동작으로 큰 공을 던진다. 그 공은 회수하지 않는다(`chain` -1).
// - 게이지는 평타 투구의 공을 실제로 놓을 때 비우고, 자동 한 방의 재사용 대기도 큰 공을 놓을 때부터 센다.
// - 넘어짐·떠오름(서 있지 않음, `canAct`)이 놓기 전의 동작(준비·휘두름·줍기)을 끊으면 투구는 `held`로 남았다가 일어난
//   틱에 준비부터 다시 한다(개시·회수·큰 공 투구 모두). `holdMs` 안에 일어서지 못하면 버린다(게이지·재사용 대기는
//   그대로라 다시 던진다). 대시·숨 중에 끊기면 공을 `restMs` 더 남겨 일어난 뒤 같은 회수 조건으로 다시 간다.
// - 연속 회수 투구의 훅 크기는 주워 든 공의 훅 크기보다 작아지지 않는다.
// - 회수 명령(mode `return`)은 진행 중인 동작을 그 틱에 끝낸다. 전사·회수하면 게이지와 동작을 비운다.
// - 처치는 영웅의 막타다(HeroGrowth, 공의 sourceId). 사건: `heroBowlStart`·`heroBowlDash`·`bowlingPickup`.
import { UnitDefinition } from '../../definitions/units.js';
import { HeroGrowth } from '../hero-growth.js';
import { IndexList } from '../index-list.js';
import { NavigationGoal, UnitMotion } from '../navigation.js';
import { BasicSplash } from './basic-splash.js';
import { BowlingAim } from './bowling-aim.js';
import { BowlingBall } from './bowling-ball.js';
import { HeroLandingStrike } from './hero-landing-strike.js';

const PHASES = Object.freeze(['windup', 'swing', 'follow', 'dash', 'dashRest', 'pickup', 'held']);
const STATE_KEYS = 'action,ballId,gauge';
const ACTION_KEYS =
    'ball,bursts,chain,dx,dy,endTick,forward,minSpin,phase,spendsGauge,spin,startTick';
// A dash that moved less than this in a tick is stuck.
const STUCK = 2;
const NEAR = new IndexList();
// The most dashes one recovery takes.
const MAX_BURSTS = 14;
// The giant ball always hooks hard.
const HARD_SPINS = Object.freeze([1, -1]);
// A ball is picked up this far beyond the two bodies touching.
const PICKUP_GAP = 6;

const ticks = (sim, ms) => Math.max(1, sim.time.ceilTicks(ms));

export class HeroBowling {
    static declared(type) {
        return UnitDefinition.get(type)?.bowlingAttack ?? null;
    }

    static initialState() {
        return { gauge: 0, action: null, ballId: null };
    }

    static endSortie(unit) {
        if (unit.heroBowl) unit.heroBowl = this.initialState();
    }

    static busy(unit) {
        return !!unit.heroBowl?.action;
    }

    // On its feet and settled: it can bowl or dash.
    static canAct(sim, unit) {
        const motion = unit.impactMotion;
        return (
            UnitMotion.isGrounded(unit) &&
            (!motion || (sim.tick >= motion.recoverUntilTick && !motion.vxFP && !motion.vyFP))
        );
    }

    // The basic attack: a melee hit that fills the gauge, or, with the gauge full, the delivery. Returns what the
    // hit's applyDamage did.
    static basic(sim, unit, target, isBuilding, damage) {
        const spec = this.declared(unit.type),
            state = unit.heroBowl,
            full = spec.every - 1;
        if (state.gauge >= full) {
            const dx = target.x - unit.x,
                dy = target.y - unit.y,
                length = Math.sqrt(dx * dx + dy * dy) || 1,
                delivery = {
                    ball: spec.ball,
                    chain: 0,
                    dx: dx / length,
                    dy: dy / length,
                    spendsGauge: true,
                };
            // With nothing a ball would strike it keeps hitting by hand and holds the gauge.
            if (this.offer(sim, unit, spec.windupMs, delivery)) return null;
        }
        // The soldiers this one attack finishes: the struck one and, with `basicSplash`, those around it.
        const splash = UnitDefinition.get(unit.type).basicSplash,
            before = unit.heroGrowth?.kills ?? 0;
        let winner = null;
        if (splash && !isBuilding) BasicSplash.hit(sim, unit, target, splash, damage);
        else
            winner = sim.applyDamage(unit.side, unit.type, target, isBuilding, damage, unit.id, {
                damageClass: UnitDefinition.damageClass(unit.type),
            });
        if (!unit.alive) return winner;
        const killed = (unit.heroGrowth?.kills ?? 0) - before,
            perKill = HeroGrowth.unlocked(unit, 'bowlGauge')?.killGauge ?? 0;
        state.gauge = Math.min(full, state.gauge + 1 + killed * perKill);
        return winner;
    }

    // The hero just came out of its shell: the opening delivery, toward the enemy base.
    static open(sim, unit) {
        const home = HeroLandingStrike.homeDirection(sim, unit.side, unit.x, unit.y),
            spec = this.declared(unit.type);
        this.offer(sim, unit, spec.windupMs, {
            ball: spec.ball,
            chain: 0,
            dx: -home.dx,
            dy: -home.dy,
            forward: true,
        });
    }

    // The automatic strike's delivery (HeroUltimate spinBall).
    static spinBall(sim, unit, spec, dx, dy) {
        return this.offer(sim, unit, spec.windupMs, { ball: spec.ball, chain: -1, dx, dy });
    }

    // Starts the delivery's windup if some throw of it would hit something now; tells whether it did.
    static offer(sim, unit, windupMs, delivery) {
        const choice = BowlingAim.choose(sim, this.throwing(sim, unit, delivery));
        if (!choice.score && !choice.building) return false;
        this.start(sim, unit, 'windup', windupMs, delivery);
        return true;
    }

    // The delivery as BowlingAim reads it: from this body, each direction's ball leaving the hand its own way.
    static throwing(sim, unit, delivery) {
        const { ball, chain, dx, dy, forward = false, minSpin = 0 } = delivery;
        return {
            kind: ball,
            side: unit.side,
            x: unit.x,
            y: unit.y,
            origin: (x, y) => this.releasePoint(sim, unit, ball, x, y),
            fallbackX: dx,
            fallbackY: dy,
            forward,
            spins: chain < 0 ? HARD_SPINS : undefined,
            minSpin,
            ...this.boost(unit, chain),
        };
    }

    static start(sim, unit, phase, ms, delivery) {
        const { ball, chain, dx, dy } = delivery,
            { forward = false, spendsGauge = false, minSpin = 0 } = delivery;
        unit.heroBowl.action = {
            phase,
            startTick: sim.tick,
            endTick: sim.tick + ticks(sim, ms),
            ball,
            chain,
            dx,
            dy,
            spin: 0,
            forward,
            spendsGauge,
            minSpin,
            bursts: 0,
        };
        unit.combat.cancelWindup();
        unit.constructionWork = null;
        sim.events.push({
            type: 'heroBowlStart',
            side: unit.side,
            sourceId: unit.id,
            unit: unit.type,
            phase,
            chain,
            kind: ball,
            x: unit.x,
            y: unit.y,
        });
    }

    static next(sim, action, phase, ms) {
        action.phase = phase;
        action.startTick = sim.tick;
        action.endTick = sim.tick + ticks(sim, ms);
    }

    // Once per tick for the deployed hero, before the balls move.
    static advance(sim, unit, hero) {
        const state = unit.heroBowl;
        if (!state || !unit.alive) return;
        const action = state.action;
        if (hero.mode !== 'advance') {
            state.action = null;
            return;
        }
        if (!this.canAct(sim, unit)) {
            this.interrupt(sim, unit, state);
            return;
        }
        if (action?.phase === 'held') {
            // On its feet again: the delivery it owes, from the windup.
            const ms =
                action.chain < 0
                    ? HeroGrowth.unlocked(unit, 'ultimate').spinBall.windupMs
                    : this.declared(unit.type).windupMs;
            this.next(sim, action, 'windup', ms);
            return;
        }
        if (!action) {
            this.recover(sim, unit, state);
            return;
        }
        if (action.phase === 'dash' || action.phase === 'dashRest') {
            this.dash(sim, unit, state, action);
            return;
        }
        if (sim.tick < action.endTick) return;
        const spec = this.declared(unit.type);
        if (action.phase === 'windup' || action.phase === 'pickup') {
            if (this.aim(sim, unit, action)) this.next(sim, action, 'swing', spec.swingMs);
            else state.action = null;
        } else if (action.phase === 'swing') {
            if (this.release(sim, unit, state, action))
                this.next(sim, action, 'follow', spec.followMs);
            else state.action = null;
        } else state.action = null;
    }

    // Knocked off its feet: a delivery whose ball has not left waits (`held`), a dash leaves its ball lying a while
    // longer, and nothing else is lost.
    static interrupt(sim, unit, state) {
        const action = state.action;
        if (!action) return;
        const { phase } = action;
        if (phase === 'held') {
            if (sim.tick >= action.endTick) state.action = null;
        } else if (phase === 'windup' || phase === 'swing' || phase === 'pickup') {
            this.next(sim, action, 'held', this.declared(unit.type).holdMs);
        } else {
            if (phase !== 'follow') {
                const ball = this.ball(sim, state.ballId);
                if (ball)
                    ball.endTick = Math.max(
                        ball.endTick,
                        sim.tick + ticks(sim, BowlingBall.spec(ball.kind).restMs),
                    );
            }
            state.action = null;
        }
    }

    // The n-th recovered throw's speed and hook multipliers.
    static boost(unit, chain) {
        const spec = HeroGrowth.unlocked(unit, 'recovery'),
            n = Math.max(0, chain);
        return {
            speedScale: 1 + n * (spec?.speedStep ?? 0),
            spinScale: 1 + n * (spec?.spinStep ?? 0),
        };
    }

    // Where the ball leaves the hand: in front of the body, never past a wall.
    static releasePoint(sim, unit, kind, dx, dy) {
        const radius = BowlingBall.spec(kind).radius,
            reach = sim.unitRadius(unit) + radius * 0.5,
            x = unit.x + dx * reach,
            y = unit.y + dy * reach;
        sim.navigation.sync();
        return sim.navigation.motion.surface.clear(unit.x, unit.y, x, y, radius)
            ? { x, y }
            : { x: unit.x, y: unit.y };
    }

    // The direction and hook, chosen as the swing starts (the pose faces them). False: nothing would be hit.
    static aim(sim, unit, action) {
        const choice = BowlingAim.choose(sim, this.throwing(sim, unit, action));
        if (!choice.score && !choice.building) return false;
        action.dx = choice.dx;
        action.dy = choice.dy;
        action.spin = choice.spin;
        return true;
    }

    // The ball leaves the hand, along the posed throw while that still hits, else re-aimed. False: no ball left.
    static release(sim, unit, state, action) {
        const throwing = this.throwing(sim, unit, action);
        if (
            !BowlingAim.strikes(sim, throwing, action.dx, action.dy, action.spin) &&
            !this.aim(sim, unit, action)
        )
            return false;
        const from = this.releasePoint(sim, unit, action.ball, action.dx, action.dy),
            boost = this.boost(unit, action.chain),
            ball = BowlingBall.throw(sim, {
                kind: action.ball,
                side: unit.side,
                sourceId: unit.id,
                sourceType: unit.type,
                x: from.x,
                y: from.y,
                dx: action.dx,
                dy: action.dy,
                spin: action.spin,
                speedScale: boost.speedScale,
                chain: action.chain,
            });
        if (action.spendsGauge) state.gauge = 0;
        if (action.chain >= 0) state.ballId = ball.id;
        else {
            // The automatic strike's recharge starts as its ball leaves (HeroUltimate spinBall).
            const { cooldownMs } = HeroGrowth.unlocked(unit, 'ultimate');
            unit.heroUltimate.readyTick = sim.tick + sim.time.ceilTicks(cooldownMs);
        }
        return true;
    }

    static ball(sim, id) {
        const balls = sim.bowling?.balls;
        if (balls) for (const ball of balls) if (ball.id === id) return ball;
        return null;
    }

    static pickupDistance(sim, unit, ball) {
        return sim.unitRadius(unit) + BowlingBall.spec(ball.kind).radius + PICKUP_GAP;
    }

    // Idle: its last ball has stopped within reach and may still be thrown again: the dashes begin.
    static recover(sim, unit, state) {
        if (state.ballId === null) return;
        const spec = HeroGrowth.unlocked(unit, 'recovery'),
            ball = this.ball(sim, state.ballId);
        if (!spec || !ball) {
            state.ballId = null;
            return;
        }
        if (ball.mode !== 'rest') return;
        const dx = ball.x - unit.x,
            dy = ball.y - unit.y,
            distance = Math.sqrt(dx * dx + dy * dy);
        if (ball.chain >= spec.chain) {
            state.ballId = null;
            return;
        }
        // Out of reach or nobody to bowl at for now: it may still go while the ball lies there.
        if (distance > spec.reach || !this.enemyNear(sim, unit, spec.enemyWithin)) return;
        this.start(sim, unit, 'dash', spec.dashMs, {
            ball: ball.kind,
            chain: ball.chain + 1,
            dx: distance ? dx / distance : 0,
            dy: distance ? dy / distance : -1,
            minSpin: Math.abs(ball.spin),
        });
        this.burst(sim, unit, state.action);
        this.dash(sim, unit, state, state.action);
    }

    // Is a visible enemy soldier on the ground (one a ball can strike) within `radius` of the hero?
    static enemyNear(sim, unit, radius) {
        const found = sim.nearbyUnits(unit.x, unit.y, radius, 1 - unit.side, NEAR);
        if (!found) return false;
        const sources = sim.visionSources(unit.side);
        for (let k = 0; k < found; k++) {
            const other = sim.units[NEAR.items[k]];
            if (
                other?.alive &&
                BowlingBall.strikable(other) &&
                UnitMotion.isGrounded(other) &&
                (other.x - unit.x) ** 2 + (other.y - unit.y) ** 2 <= radius * radius &&
                sim.canSeeCombatTarget(unit.side, other, sources)
            )
                return true;
        }
        return false;
    }

    static burst(sim, unit, action) {
        action.bursts++;
        sim.events.push({
            type: 'heroBowlDash',
            side: unit.side,
            sourceId: unit.id,
            unit: unit.type,
            x: unit.x,
            y: unit.y,
            bursts: action.bursts,
            chain: action.chain,
        });
    }

    static giveUp(state) {
        state.action = null;
        state.ballId = null;
    }

    static dash(sim, unit, state, action) {
        const spec = HeroGrowth.unlocked(unit, 'recovery'),
            ball = this.ball(sim, state.ballId);
        if (!spec || !ball) {
            this.giveUp(state);
            return;
        }
        // The claimed ball waits for its thrower.
        ball.endTick = Math.max(ball.endTick, sim.tick + ticks(sim, spec.dashMs + spec.restMs) + 1);
        if (action.phase === 'dashRest') {
            if (sim.tick < action.endTick) return;
            if (action.bursts >= MAX_BURSTS) {
                this.giveUp(state);
                return;
            }
            this.next(sim, action, 'dash', spec.dashMs);
            this.burst(sim, unit, action);
        } else if (sim.tick >= action.endTick) {
            this.next(sim, action, 'dashRest', spec.restMs);
            return;
        }
        const reach = this.pickupDistance(sim, unit, ball),
            bx = ball.x - unit.x,
            by = ball.y - unit.y,
            distance = Math.sqrt(bx * bx + by * by);
        if (distance <= reach) {
            this.pickup(sim, unit, state, action, ball, spec);
            return;
        }
        const point = sim.navigation.nextPoint(
            unit,
            NavigationGoal.range(ball.x, ball.y, reach - PICKUP_GAP / 2, 0, true, true),
            'route',
        );
        const wx = point ? point.x - unit.x : 0,
            wy = point ? point.y - unit.y : 0,
            way = Math.sqrt(wx * wx + wy * wy);
        if (!(way > 1e-6)) {
            this.giveUp(state);
            return;
        }
        const ux = wx / way,
            uy = wy / way,
            step = Math.min(spec.dashSpeed / sim.tps, way, distance - reach + PICKUP_GAP / 2),
            travel = sim.navigation.traceStraightTravel(
                unit.x,
                unit.y,
                ux,
                uy,
                step,
                sim.unitRadius(unit),
            ).distance,
            x = unit.x,
            y = unit.y;
        action.dx = ux;
        action.dy = uy;
        if (travel > 0)
            sim.navigation.motion.commit(unit, { x: x + ux * travel, y: y + uy * travel });
        unit.movement.lastMoveTick = sim.tick;
        const left = Math.sqrt((ball.x - unit.x) ** 2 + (ball.y - unit.y) ** 2);
        if (left <= reach) this.pickup(sim, unit, state, action, ball, spec);
        else if (travel < Math.min(STUCK, step)) this.giveUp(state);
    }

    static pickup(sim, unit, state, action, ball, spec) {
        const balls = sim.bowling.balls,
            dx = ball.x - unit.x,
            dy = ball.y - unit.y,
            length = Math.sqrt(dx * dx + dy * dy) || 1;
        balls.splice(balls.indexOf(ball), 1);
        state.ballId = null;
        action.dx = dx / length;
        action.dy = dy / length;
        this.next(sim, action, 'pickup', spec.pickupMs);
        sim.events.push({
            type: 'bowlingPickup',
            side: unit.side,
            sourceId: unit.id,
            unit: unit.type,
            x: ball.x,
            y: ball.y,
            chain: action.chain,
        });
    }

    static validateState(unit, state) {
        const spec = this.declared(unit.type);
        const bowl = unit.heroBowl;
        if (!spec && bowl === undefined) return;
        const deployed = unit.alive && state.heroes?.[unit.side]?.[unit.type]?.unitId === unit.id;
        const action = bowl?.action;
        const valid =
            spec &&
            bowl &&
            Object.keys(bowl).sort().join(',') === STATE_KEYS &&
            Number.isSafeInteger(bowl.gauge) &&
            bowl.gauge >= 0 &&
            bowl.gauge < spec.every &&
            (bowl.ballId === null || Number.isSafeInteger(bowl.ballId)) &&
            (deployed || (!bowl.gauge && action === null && bowl.ballId === null)) &&
            (action === null ||
                (Object.keys(action).sort().join(',') === ACTION_KEYS &&
                    PHASES.includes(action.phase) &&
                    Number.isSafeInteger(action.startTick) &&
                    action.startTick >= 0 &&
                    Number.isSafeInteger(action.endTick) &&
                    action.endTick > action.startTick &&
                    !!BowlingBall.spec(action.ball) &&
                    Number.isSafeInteger(action.chain) &&
                    Number.isFinite(action.dx) &&
                    Number.isFinite(action.dy) &&
                    Number.isFinite(action.spin) &&
                    typeof action.forward === 'boolean' &&
                    typeof action.spendsGauge === 'boolean' &&
                    Number.isFinite(action.minSpin) &&
                    Number.isSafeInteger(action.bursts)));
        if (!valid) throw new Error('게임 snapshot의 영웅 투구 상태가 잘못되었습니다.');
    }
}
