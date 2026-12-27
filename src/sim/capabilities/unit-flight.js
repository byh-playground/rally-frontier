import { fixedMath } from '../../core/simulation-math.js';
// Contract (index.html Development Contract에서 이 능력으로 옮긴 규칙):
// - 나는 병종(Unit Definition `flight`)은 투입 뒤 한 번만 난다. 땅에 떨어진 투입 넉백이 끝나면 떠올라 지상 유닛이
//   걸어갈 목표(교전 목표, 없으면 집결 지점)로 맵 안에서 곧장 날아간다. 벽·절벽·건물·유닛에 막히지 않는다.
// - 적(유닛·건물)이 자기 공격 사거리에 들어오거나 날아갈 목적지(교전 목표 점·집결 지점 + 자기 대형 차이)에 닿으면
//   그 자리에 내려앉는다. 사거리 판정(지형 선 등)이 거짓이어도 목적지에 닿으면 내려앉는다. 그 자리가 벽·건물에
//   막혔으면 가장 가까운 빈 땅으로 날아가 내려앉고, 빈 땅이 없으면 그 자리에 내려앉는다. 내려앉으면 끝까지 지상
//   유닛이고 다시 뜨지 않는다(걸어가 싸운다). 투입 직후 이미 적이 사거리 안이면 뜨지 않는다.
// - 대형: 투입 묶음의 중심(setFlightFormation, 터진 자리)과 이륙 시점 자기 위치의 차이를 들고 간다. 묶음
//   전체의 목표는 그 차이를 뺀 자리에서 고르고, 각자 목표 + 차이로 같은 속도로 곧장 난다. 공중 충돌 해소는
//   없다(결정적). 표적이 달라 갈라지는 것과 맵 가장자리에서 눌리는 것은 그대로 둔다. 표적이 없는 동안은 매 틱
//   표적을 골라, 무리가 각자의 갱신 틱이 아니라 함께 적 쪽으로 꺾는다.
// - 나는 동안(`fly`·`alight`)은 땅의 표적 선택·공격·범위 피해·넉백·충돌·점령·건설에서 빠지고, 대공(canAttackAir:
//   LaunchInterception, 적 투입탄 다음 순위)만 맞는다. 공격하지 않는다.
// - Unit.flight { phase, altitudeFP, landFx, landFy, originFx, originFy, offFx, offFy }만 권위 상태다(저장·해시).
//   고도는 지면 위 몸 높이에 더해진다(UnitMotion.heightFP). 내려앉기와 나는 동안의 죽음은 고도를 넉백 높이(impactMotion)로 바꿔 공용 중력으로
//   떨어뜨린다. 그래서 낙하·죽은 몸 표현(DeadUnitLook)이 지상 넉백과 같다.
import { FP } from '../../core/config.js';
import { UnitDefinition } from '../../definitions/units.js';
import { CampaignUpgrades } from '../campaign-upgrades.js';
import { UnitMotion } from '../navigation.js';

// Phases: 'wait' (on the ground after the launch, not flown yet), 'fly', 'alight' (flying to the open spot it lands on),
// 'landed' (a ground unit for good).
const WAIT = 'wait',
    FLY = 'fly',
    ALIGHT = 'alight',
    LANDED = 'landed';
// Out point of a flight step and of the open-spot search; read before the next call.
const SPOT = { x: 0, y: 0 };

class UnitFlight {
    static initialState() {
        return {
            phase: WAIT,
            altitudeFP: 0,
            landFx: 0,
            landFy: 0,
            originFx: null,
            originFy: null,
            offFx: 0,
            offFy: 0,
        };
    }
    // Its flight speed: the Definition's, times the campaign upgrade swiftFlight's `speedScale` when that is on for its
    // side (민들레씨 · 센 바람). The climb is unchanged. Every flight step reads the speed here.
    static speed(sim, unit, spec) {
        const swift = CampaignUpgrades.effect(sim, unit.side, unit.type, 'swiftFlight');
        return swift ? spec.speed * swift.speedScale : spec.speed;
    }
    // In the air: out of ground targeting, damage, knockback, contacts, capture and construction.
    static airborne(unit) {
        const phase = unit?.flight?.phase;
        return phase === FLY || phase === ALIGHT;
    }
    // The walking soldier's own choice: a full pick on its refresh tick, the kept target otherwise. A flier holding
    // no target picks every tick, so a flock turns toward the enemy together instead of one by one on each
    // flier's own refresh tick (which would bend the formation it keeps).
    static target(sim, unit, vision) {
        return sim.combatTargetRefreshDue(unit) || (unit.target == null && this.airborne(unit))
            ? sim.pickCombatTarget(unit, vision)
            : sim.retainedCombatTarget(unit, vision);
    }
}

export { UnitFlight };

// Live capability transitions; the matching static rules still accept plain snapshot DTOs.
export const WithFlight = (Base) =>
    class FlightUnit extends Base {
        // The centre of the launch group a flier came out of (the burst point, or a placed block's centre): the
        // formation it keeps in the air is its takeoff position's difference from here.
        setFlightFormation(x, y) {
            if (!this.flight) return;
            this.flight.originFx = Math.round(x * FP);
            this.flight.originFy = Math.round(y * FP);
        }

        // A carrier opened above the aim starts the same one-use flight in the air,
        // rather than landing first and taking off again.
        releaseInAir(sim, x, y, absoluteHeight) {
            const spec = UnitDefinition.get(this.type)?.flight;
            if (!spec) return;
            this.setFlightFormation(x, y);
            const flight = this.flight;
            flight.phase = FLY;
            flight.offFx = this.fx - flight.originFx;
            flight.offFy = this.fy - flight.originFy;
            flight.altitudeFP = Math.max(
                0,
                Math.min(
                    spec.altitude * FP,
                    Math.round(
                        (absoluteHeight - sim.world.terrain.surfaces.heightAt(this.x, this.y)) * FP,
                    ),
                ),
            );
            sim.syncUnitSpatial(this);
        }

        // One tick of a flight-capable unit, before its ordinary combat. True when the flight used the tick.
        stepFlight(sim, spec, vision) {
            const flight = this.flight;
            if (flight.phase === LANDED) return false;
            if (flight.phase === WAIT) {
                // Thrown out of the shell: the ordinary ground code waits for the throw to settle.
                if (!UnitMotion.isGrounded(this)) return false;
                const found = UnitFlight.target(sim, this, vision);
                if (found && sim.combatTargetInAttackRange(this, found)) {
                    flight.phase = LANDED;
                    return false;
                }
                if (this.impactMotion) return false;
                flight.phase = FLY;
                if (flight.originFx != null) {
                    flight.offFx = this.fx - flight.originFx;
                    flight.offFy = this.fy - flight.originFy;
                }
                this.combat.cancelWindup();
                this.constructionWork = null;
                sim.syncUnitSpatial(this);
            }
            flight.altitudeFP = Math.min(
                spec.altitude * FP,
                flight.altitudeFP + Math.round((spec.climbSpeed * FP) / sim.tps),
            );
            if (flight.phase === ALIGHT) {
                if (
                    this.flyToward(
                        sim,
                        flight.landFx / FP,
                        flight.landFy / FP,
                        UnitFlight.speed(sim, this, spec),
                    )
                )
                    this.landFlight(sim);
                return true;
            }
            const found = UnitFlight.target(sim, this, vision);
            this.selectCombatTarget(found ? found.entity.id : null);
            if (found && sim.combatTargetInAttackRange(this, found)) {
                this.alightFlight(sim);
                return true;
            }
            // The group's goal is picked from where the group's centre would be, then each flier heads for its own
            // place in the formation. Reaching it lands the flier even when the range check stays false (a terrain
            // line, or a goal point outside the range): it walks the rest as a ground unit.
            const ox = (flight.offFx || 0) / FP,
                oy = (flight.offFy || 0) / FP;
            let gx, gy;
            if (found) {
                const point = sim
                    .engagementGoal(this, found.entity, sim.basicAttackRange(this))
                    .closest(this.x - ox, this.y - oy);
                gx = point ? point.x : found.entity.x;
                gy = point ? point.y : found.entity.y;
            } else {
                // Nobody to fight: it lands where it would have walked to (a hold point, or the enemy base).
                const rally = sim.unitRallyPoint(this);
                gx = rally.x;
                gy = rally.y;
            }
            if (this.flyToward(sim, gx + ox, gy + oy, UnitFlight.speed(sim, this, spec)))
                this.alightFlight(sim);
            return true;
        }

        // Straight toward (tx, ty), first kept inside the map by the body's radius, at `speed`. True on arrival.
        flyToward(sim, tx, ty, speed) {
            const radius = sim.unitRadius(this),
                dx = Math.min(sim.world.width - radius, Math.max(radius, tx)) - this.x,
                dy = Math.min(sim.world.height - radius, Math.max(radius, ty)) - this.y,
                distance = fixedMath.hypot(dx, dy),
                step = speed / sim.tps,
                t = distance <= step ? 1 : step / distance;
            SPOT.x = this.x + dx * t;
            SPOT.y = this.y + dy * t;
            const oldX = this.fx,
                oldY = this.fy;
            sim.navigation.motion.commit(this, SPOT);
            if (this.fx !== oldX || this.fy !== oldY) this.movement.lastMoveTick = sim.tick;
            return distance <= step;
        }

        // Lands here when the ground is open (walls, cliffs and buildings), else flies to the nearest open spot first;
        // with no open spot near, it lands here anyway rather than staying up.
        alightFlight(sim) {
            const radius = sim.unitRadius(this),
                navigation = sim.navigation;
            navigation.sync();
            if (navigation.field.pointClear(this.x, this.y, radius)) {
                this.landFlight(sim);
                return;
            }
            if (!navigation.field.nearestExterior(this.x, this.y, radius, null, SPOT)) {
                this.landFlight(sim);
                return;
            }
            const flight = this.flight;
            flight.phase = ALIGHT;
            flight.landFx = Math.round(SPOT.x * FP);
            flight.landFy = Math.round(SPOT.y * FP);
        }

        // The fluff comes off: the altitude becomes a fall under the shared gravity and the unit is on the ground for good.
        landFlight(sim) {
            const heightFP = this.dropFlight(sim);
            sim.syncUnitSpatial(this);
            sim.events.push({
                type: 'flightLand',
                side: this.side,
                sourceId: this.id,
                x: this.x,
                y: this.y,
                heightFP,
            });
        }

        // A unit killed in the air falls from where it was hit (the shared flying-corpse fall and look).
        dropFlightOnDeath(sim) {
            if (UnitFlight.airborne(this)) this.dropFlight(sim);
        }

        dropFlight(sim) {
            const flight = this.flight,
                heightFP = flight.altitudeFP,
                motion = sim.navigation.motion;
            flight.phase = LANDED;
            flight.altitudeFP = 0;
            if (heightFP > 0) {
                motion.impactRecord(this, heightFP);
                motion.markImpact(this, 'landing', this.id, this.x, this.y);
            }
            return heightFP;
        }
    };
