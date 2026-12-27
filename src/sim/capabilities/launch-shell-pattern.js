import { fixedMath } from '../../core/simulation-math.js';
// Authoritative continuation of a carrier shell. One cannon command spends once;
// all not-yet-deployed soldiers belong to exactly one live shell.
import { FP } from '../../core/config.js';
import { LaunchImpactRules } from '../../definitions/launch-impact-rules.js';
import { LaunchImpact } from '../launch-impact.js';
import { LaunchRules } from '../launch-rules.js';

export class LaunchShellPattern {
    // The preview describes terminal impacts. Collapse those into one carrier
    // at the muzzle for patterns whose next leg depends on its actual flight.
    static carriers(type, cannon, aim, shots) {
        const { fire } = LaunchRules.grain(type);
        if (shots.length < 2 || !['airSplit', 'bounce'].includes(fire.mode)) return shots;
        const count = shots.reduce((sum, shot) => sum + shot.count, 0);
        if (fire.mode === 'bounce')
            return [
                {
                    ...shots[0],
                    count,
                    pattern: {
                        kind: 'bounce',
                        next: shots.slice(1).map(({ count, impact, splash }) => ({
                            count,
                            impact,
                            splash,
                        })),
                    },
                },
            ];
        const dx = aim.x - cannon.x,
            dy = aim.y - cannon.y,
            distance = fixedMath.hypot(dx, dy) || 1,
            muzzle = LaunchRules.muzzleReach(cannon),
            length = Math.max(1, distance - muzzle),
            fraction = fire.splitPct / 100,
            travel = muzzle + length * fraction,
            height = LaunchRules.arcHeight(length, type),
            start = LaunchImpactRules.launchHeight;
        return [
            {
                ...shots[0],
                count,
                x: Math.round(cannon.x + (dx / distance) * travel),
                y: Math.round(cannon.y + (dy / distance) * travel),
                flightArc: {
                    height: Math.round((start - (start - 4 * height) * fraction ** 2) / 4),
                    arrivalHeight: LaunchImpactRules.flightHeight(fraction, height),
                },
                pattern: {
                    kind: 'airSplit',
                    next: shots.map(({ x, y, count, impact, splash }) => ({
                        x,
                        y,
                        count,
                        impact,
                        splash,
                    })),
                },
            },
        ];
    }

    static spawn(sim, parent, shot, x, y, flightArc, speed, hp, pattern = null) {
        const id = 'p' + ++sim.seq;
        sim.spawnProjectile({
            id,
            owner: parent.owner,
            side: parent.side,
            type: parent.type,
            x,
            y,
            target: null,
            isBuilding: false,
            trajectoryPolicy: 'lockedPoint',
            lockedAimX: shot.x,
            lockedAimY: shot.y,
            speed,
            arcDistance: null,
            flightArc,
            ...(pattern && { pattern }),
            damage: shot.impact,
            splash: shot.splash,
            splashUnitDamage: shot.impact * LaunchRules.unitImpactScale,
            splashBuildingDamage: shot.impact,
            damageClass: 'normal',
            sourceDamageResolved: true,
            hp,
            payload: {
                type: parent.type,
                count: shot.count,
                ...(parent.payload.sharedVolley && { sharedVolley: true }),
            },
        });
        return id;
    }

    // Split only on successful arrival at the airborne opening point. A collision
    // or interception releases the unsplit cargo via the ordinary emergency path.
    static split(sim, parent, x, y, contact) {
        if (parent.pattern?.kind !== 'airSplit' || contact) return false;
        const shots = parent.pattern.next,
            height = LaunchRules.arrivalHeightOf(parent),
            hpBase = Math.floor(parent.hp / shots.length),
            hpExtra = parent.hp % shots.length;
        sim.retireProjectile(parent, x, y);
        let stranded = 0;
        const children = [];
        for (let i = 0; i < shots.length; i++) {
            const shot = shots[i],
                hp = hpBase + (i < hpExtra ? 1 : 0);
            if (!hp) {
                stranded += shot.count;
                continue;
            }
            const distance = fixedMath.hypot(shot.x - x, shot.y - y);
            children.push(
                this.spawn(
                    sim,
                    parent,
                    shot,
                    x,
                    y,
                    {
                        startHeight: height,
                        height: Math.max(
                            30,
                            Math.round(LaunchRules.arcHeight(distance, parent.type) / 2),
                        ),
                    },
                    LaunchRules.shellSpeed(parent.type),
                    hp,
                ),
            );
        }
        const impactHeightFP = Math.round(
            (sim.world.terrain.surfaces.heightAt(x, y) + height) * FP,
        );
        if (stranded)
            LaunchImpact.enqueue(
                sim,
                { ...parent, payload: { ...parent.payload, count: stranded } },
                x,
                y,
                impactHeightFP,
                { emergencyDrop: true },
            );
        sim.events.push({
            type: 'launchSplit',
            side: parent.side,
            unit: parent.type,
            x,
            y,
            radius: 40,
            impactHeightFP,
            projectileId: parent.id,
            children,
        });
        return true;
    }

    // A ground strike releases this leg's share and transfers the remaining
    // passengers and surviving shell HP into a fresh, rebounding flight.
    // Wall, body and map-edge collisions terminate the chain and release all cargo.
    static bounce(sim, parent, x, y, contact, impactHeightFP) {
        if (parent.pattern?.kind !== 'bounce') return null;
        const next = parent.pattern.next,
            atlas = sim.world.terrain.surfaces,
            ground = atlas.heightAt(x, y);
        const gradient = atlas.sample(x, y).gradient;
        if (
            (contact && !contact.isTerrain) ||
            Math.abs(impactHeightFP / FP - ground) > 1 / FP ||
            (gradient && fixedMath.hypot(gradient.x, gradient.z) > 0.001)
        )
            return null;
        const dx = parent.lockedAimX - parent.launchX,
            dy = parent.lockedAimY - parent.launchY,
            distance = fixedMath.hypot(dx, dy);
        if (!(distance > 0)) return null;
        const leg = LaunchRules.bounceLeg(parent.type, {
            distance,
            speed: parent.speed,
            arcHeight: parent.arcHeight,
            startHeight: LaunchRules.startHeightOf(parent),
            continued: parent.flightArc !== undefined,
            progress: Math.min(
                1,
                fixedMath.hypot(x - parent.launchX, y - parent.launchY) / distance,
            ),
            terrainDelta:
                atlas.heightAt(parent.lockedAimX, parent.lockedAimY) -
                atlas.heightAt(parent.launchX, parent.launchY),
        });
        if (!leg) return null;
        const nextX = x + (dx / distance) * leg.distance,
            nextY = y + (dy / distance) * leg.distance,
            target = LaunchRules.boundedPoint(nextX, nextY, sim.world);
        if (
            fixedMath.hypot(target.x - nextX, target.y - nextY) > 1 ||
            fixedMath.hypot(target.x - x, target.y - y) < 2
        )
            return null;
        const count = next.reduce((sum, shot) => sum + shot.count, 0);
        parent.payload.count -= count;
        return {
            shot: { ...next[0], ...target, count },
            flightArc: { startHeight: leg.startHeight, height: leg.height },
            speed: leg.speed,
            pattern: next.length > 1 ? { kind: 'bounce', next: next.slice(1) } : null,
        };
    }

    static continueBounce(sim, parent, x, y, continuation) {
        if (!continuation) return;
        const { shot, flightArc, speed, pattern } = continuation;
        const child = this.spawn(sim, parent, shot, x, y, flightArc, speed, parent.hp, pattern);
        sim.events.push({
            type: 'launchRebound',
            side: parent.side,
            unit: parent.type,
            x,
            y,
            projectileId: parent.id,
            children: [child],
        });
    }

    static validate(projectile, world) {
        const { pattern, flightArc, payload } = projectile;
        const finite = (n) => Number.isFinite(n) && n >= 0;
        if (
            flightArc !== undefined &&
            (!payload ||
                !flightArc ||
                !finite(flightArc.height) ||
                flightArc.height > 4000 ||
                (flightArc.startHeight !== undefined &&
                    (!finite(flightArc.startHeight) || flightArc.startHeight > 4000)) ||
                (flightArc.arrivalHeight !== undefined &&
                    (!finite(flightArc.arrivalHeight) || flightArc.arrivalHeight > 4000)))
        )
            throw new Error('게임 snapshot의 포탄 궤적 상태가 잘못되었습니다.');
        if (pattern === undefined) return;
        const kind = LaunchRules.grain(payload?.type)?.fire.mode;
        if (
            !pattern ||
            !payload ||
            !['airSplit', 'bounce'].includes(kind) ||
            pattern.kind !== kind ||
            !Array.isArray(pattern.next) ||
            pattern.next.length < 1 ||
            pattern.next.length > 8 ||
            pattern.next.some(
                (shot) =>
                    !Number.isSafeInteger(shot.count) ||
                    shot.count < 1 ||
                    !finite(shot.impact) ||
                    !finite(shot.splash) ||
                    (kind === 'airSplit' &&
                        (!finite(shot.x) ||
                            shot.x > world.width ||
                            !finite(shot.y) ||
                            shot.y > world.height)),
            )
        )
            throw new Error('게임 snapshot의 연쇄 포탄 상태가 잘못되었습니다.');
        const count = pattern.next.reduce((sum, shot) => sum + shot.count, 0);
        if (kind === 'airSplit' ? count !== payload.count : count >= payload.count)
            throw new Error('게임 snapshot의 연쇄 포탄 병력 수가 잘못되었습니다.');
    }
}
