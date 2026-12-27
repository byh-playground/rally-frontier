import { fixedMath } from '../../core/simulation-math.js';
// Contract (moved from the index.html Development Contract):
// - 조의 공격은 기존 충돌 해소 후 실제 접근·병사 또는 건물 외곽 접촉 시에만 피해를 준다.
//   타격 뒤 후퇴하고 재돌진하며, 후퇴·충전 상태와 타격 시각은 저장·복원·리플레이에 포함한다.
// - 땅콩은 시야에 들어온 가까운 적 건물만 지상 공격 대상으로 삼고, 사거리 150에서 접촉 돌진을 시작하며 돌진 중에는 기본 이동속도(100)의 두 배로 움직인다. 유효타 뒤 반동은 속도가 아니라 돌진 시작 거리와 같은 목표 거리(150)로 정의하고, 속도는 공용 중력·감쇠로 계산한다.
//   건물 외곽에 유효타를 내면 공용 물리 임펄스로 건물 반대 방향 위로 튀고, 착지하고 회복한 위치에서 다시 접근한다.
//   적 병사와는 공용 충돌을 적용한다.
//   병력 투입탄은 일반 착탄과 공중 격추·비상 착지를 따른다. 공성 피해는 지상에서 건물에 닿을 때만 적용한다.
// Contact melee (Definition `contactMelee`): the soldier winds up, charges into its target's body,
// strikes on contact, then backs off (or rebounds with `contactRebound`). Millet, peanuts and sticky rice.
// Contact attacks commit after the shared motion solver, in the same stable unit order as target
// selection (StrategySim collects them in `pending`); pending entries never cross a tick boundary.
import { FP } from '../../core/config.js';
import { LaunchImpactRules } from '../../definitions/launch-impact-rules.js';
import { UnitDefinition } from '../../definitions/units.js';
import { ConstructionRules } from '../construction-rules.js';
import { InteractionGeometry, NavigationGoal } from '../navigation.js';
import { CampaignUpgrades } from '../campaign-upgrades.js';
import { UpgradeChainCharge } from './upgrade-chain-charge.js';
import { UpgradeFirstStrike } from './upgrade-first-strike.js';

export class ContactMelee {
    // How far apart the centres of a soldier and the body it presses against are.
    static contactDistance(sim, u, target, isBuilding) {
        return isBuilding
            ? sim.buildingClearanceDistance(u, target)
            : InteractionGeometry.contact(u, target);
    }
    // Where to walk to press against the target's body.
    static contactGoal(sim, u, target, isBuilding) {
        return NavigationGoal.range(
            target.x,
            target.y,
            this.contactDistance(sim, u, target, isBuilding) + NavigationGoal.ARRIVAL_INSET,
            0,
            false,
            isBuilding,
        );
    }
    // Whether the bodies touch, with no wall or cliff between them: the hit test of a contact attack.
    static touching(sim, u, target, isBuilding) {
        return (
            sim.interactionDistance(u, target, 'attack', 0) >= 0 &&
            fixedMath.hypot(target.x - u.x, target.y - u.y) <=
                this.contactDistance(sim, u, target, isBuilding) +
                    ConstructionRules.contactTolerance
        );
    }
    static resolve(sim, pending, vision) {
        let winner = null;
        for (const attack of pending) {
            const u = attack.unit;
            if (
                !u.alive ||
                u.combat.attackWindupTargetId !== attack.targetId ||
                !sim.tickAttackWindup(u)
            )
                continue;
            const target = sim.liveEntityRefById(
                attack.targetId,
                attack.isBuilding ? 'building' : 'unit',
            )?.entity;
            if (!target) {
                u.combat.cancelWindup();
                continue;
            }
            if (
                !sim.canAttackEntity(u.type, target, attack.isBuilding) ||
                (!attack.isBuilding &&
                    (!sim.canTargetUnit(u.side, target) ||
                        !sim.canSeeCombatTarget(u.side, target, vision[u.side])))
            ) {
                u.combat.cancelWindup();
                continue;
            }
            if (!ContactMelee.touching(sim, u, target, attack.isBuilding)) continue;
            const afterDistance = fixedMath.hypot(target.x - u.x, target.y - u.y);
            u.combat.cancelWindup();
            if (
                attack.isBuilding &&
                u.tryCling?.(sim, target, CampaignUpgrades.effect(sim, u.side, u.type, 'longCling'))
            )
                continue;
            const definition = UnitDefinition.get(u.type);
            const dx = target.x - attack.fromX,
                dy = target.y - attack.fromY,
                length = fixedMath.hypot(dx, dy) || 1,
                sourceApproach = ((u.x - attack.fromX) * dx + (u.y - attack.fromY) * dy) / length;
            if (attack.beforeDistance - afterDistance < 1 / FP || sourceApproach < 1 / FP) {
                u.beginContactRecovery(
                    sim,
                    target,
                    definition.attackIntervalMs ?? definition.cooldownMs,
                );
                continue;
            }
            sim.commitAttackTiming(u, definition, attack.cooldown);
            u.combat.recordContactHit(sim.tick);
            // Campaign upgrade `chainCharge`: the recovery waits for the hit, a building it destroys starts a chain.
            UpgradeChainCharge.land(u);
            const chain = UpgradeChainCharge.spec(sim, u, attack.isBuilding);
            if (!chain)
                u.beginContactRecovery(
                    sim,
                    target,
                    definition.attackIntervalMs ?? definition.cooldownMs,
                    definition.contactRebound,
                );
            winner =
                sim.applyDamage(
                    u.side,
                    u.type,
                    target,
                    attack.isBuilding,
                    Math.floor(definition.atk * UpgradeFirstStrike.damageScale(sim, u, target)),
                    u.id,
                    { damageClass: UnitDefinition.damageClass(u.type) },
                ) || winner;
            if (chain) {
                if (target.alive === false) UpgradeChainCharge.begin(sim, u, target);
                else
                    u.beginContactRecovery(
                        sim,
                        target,
                        definition.attackIntervalMs ?? definition.cooldownMs,
                        definition.contactRebound,
                    );
            }
        }
        return winner;
    }
}

// CAN-BE a contact attacker. Live charge/recovery state belongs to the unit;
// the world resolves post-motion hits in its original stable order.
export const WithContactMelee = (Base) =>
    class ContactAttacker extends Base {
        prepareContactState(data) {
            if (!Object.hasOwn(data, 'contactAttack')) data.contactAttack = null;
        }
        clearContactAttack() {
            this.contactAttack = null;
        }
        // A soldier backing off after a hit keeps retreating until its recovery ends.
        recoverContact(sim, d) {
            if (this.contactAttack?.phase !== 'recover') return false;
            if (sim.tick < this.contactAttack.untilTick) {
                const speed = (d.speed * sim.timedModifierPct(this, 'movePct')) / 100;
                sim.moveToward(
                    this,
                    this.contactAttack.retreatX,
                    this.contactAttack.retreatY,
                    speed,
                    {
                        allowContactRecovery: true,
                    },
                );
                // The next wind-up runs while backing off, so a short interval (millet's 3.5 ticks) is not
                // stretched by the retreat; the windup waits for the same cooldown as everywhere else.
                if (!this.combat.windupPending() && !this.combat.cooldownActive(sim)) {
                    const ref = this.target ? sim.liveEntityRefById(this.target) : null;
                    if (ref)
                        sim.startAttackWindup(
                            this,
                            ref.entity,
                            ref.isBuilding ? 'building' : 'unit',
                            d,
                        );
                }
                return true;
            }
            this.contactAttack = null;
            return false;
        }
        cancelContactCharge() {
            if (this.contactAttack?.phase === 'charge') this.contactAttack = null;
        }
        chargeContact(sim, t, found, d, dist, moveSpeed, cooldown, pending) {
            if (!this.combat.windupPending() && !this.combat.cooldownActive(sim)) {
                sim.startAttackWindup(this, t, found.isBuilding ? 'building' : 'unit', d);
                UpgradeChainCharge.skipWindup(sim, this);
            }
            const contact = ContactMelee.contactDistance(sim, this, t, found.isBuilding);
            const readyToCharge = sim.tickAttackWindup(this);
            if (readyToCharge) {
                if (this.contactAttack?.phase !== 'charge' || this.contactAttack.targetId !== t.id)
                    this.contactAttack = {
                        phase: 'charge',
                        targetId: t.id,
                        untilTick: sim.tick + sim.time.ceilTicks(ConstructionRules.chargeTimeoutMs),
                    };
                if (sim.tick >= this.contactAttack.untilTick) {
                    this.combat.cancelWindup();
                    this.contactAttack = null;
                    this.clearCombatTarget();
                    return null;
                }
            }
            const fromX = this.x,
                fromY = this.y;
            if (readyToCharge && dist > contact)
                sim.moveToGoal(
                    this,
                    ContactMelee.contactGoal(sim, this, t, found.isBuilding),
                    moveSpeed *
                        (d.contactChargeSpeedMultiplier ?? ConstructionRules.chargeSpeedMultiplier),
                );
            if (readyToCharge)
                pending?.push({
                    unit: this,
                    targetId: t.id,
                    isBuilding: found.isBuilding,
                    cooldown,
                    beforeDistance: dist,
                    fromX,
                    fromY,
                });
            return null;
        }
        beginContactRecovery(sim, target, cooldownMs, rebound = null) {
            const dx = this.x - target.x,
                dy = this.y - target.y,
                length = fixedMath.hypot(dx, dy) || 1;
            if (rebound) {
                const mass = sim.mass(this),
                    speed = LaunchImpactRules.speedForDistance(
                        rebound.distance,
                        rebound.lift,
                        sim.tps,
                    );
                this.contactAttack = null;
                sim.navigation.motion.applyImpulse(
                    this,
                    {
                        x: (dx / length) * speed * mass,
                        y: (dy / length) * speed * mass,
                        z: rebound.lift * mass,
                    },
                    { sourceId: target.id },
                );
                return;
            }
            this.contactAttack = {
                phase: 'recover',
                retreatX: this.x + (dx / length) * ConstructionRules.retreatDistance,
                retreatY: this.y + (dy / length) * ConstructionRules.retreatDistance,
                untilTick:
                    sim.tick +
                    // At least two ticks: the first one is the step back, so a short interval still separates the pair.
                    Math.max(
                        2,
                        Math.round(
                            sim.time.ceilTicks(cooldownMs) *
                                ConstructionRules.phaseRatios.recoverEnd,
                        ),
                    ),
            };
        }
    };
