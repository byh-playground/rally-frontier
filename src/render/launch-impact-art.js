import { UnitVisualDefinition } from '../definitions/units.js';

// Grain husk colors; a unit's visual definition may carry its own `husk` pair.
const DEFAULT_HUSK = Object.freeze(['#e8c078', '#bd8744']);

class LaunchImpactArt {
    // Presentation of authoritative launch motion. Positions, height and control recovery belong to the simulation.
    static clamp01(value) {
        return Math.max(0, Math.min(1, value));
    }
    static smooth(value) {
        const t = LaunchImpactArt.clamp01(value);
        return t * t * (3 - 2 * t);
    }
    static hash(seed, index) {
        let h = (Number(seed) >>> 0) ^ Math.imul(index + 1, 0x9e3779b1);
        h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
        h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
        return (h ^ (h >>> 16)) >>> 0;
    }
    static identity() {
        return {
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
            active: false,
            expression: null,
        };
    }

    static style(profile) {
        if (!profile) return null;
        // Ground damage can favor a building or a unit. The flash shows the stronger base damage,
        // while the contact effects read the pop's independent shove speed.
        return {
            damage: LaunchImpactArt.clamp01(
                Math.max(Number(profile.unitDamage) || 0, Number(profile.buildingDamage) || 0) / 50,
            ),
            shove: LaunchImpactArt.clamp01((Number(profile.shove) || 0) / 600),
        };
    }

    static unitPose(unit, renderTick, tps = 20) {
        const motion = unit?.impactMotion;
        if (!motion || !['deploy', 'knockback', 'leap'].includes(motion.kind))
            return LaunchImpactArt.identity();
        const tick = Number(renderTick),
            start = Number(motion.startTick),
            end = Number(motion.endTick),
            recover = Number(motion.recoverUntilTick);
        const heightFP = Number(motion.heightFP);
        if (
            ![tick, start, end, recover, heightFP].every(Number.isFinite) ||
            end < start ||
            recover < end ||
            tick < start ||
            tick >= recover
        )
            return LaunchImpactArt.identity();
        const duration = Math.max(1, end - start),
            flight = LaunchImpactArt.clamp01((tick - start) / duration);
        const airborne = heightFP > 1;
        const recovery = LaunchImpactArt.clamp01((tick - end) / Math.max(1, recover - end));
        const settle = 1 - LaunchImpactArt.smooth(recovery);
        if (motion.kind === 'leap') {
            // A deliberate dive stays upright and compresses at the actual ground contact.
            const dive = LaunchImpactArt.smooth(Math.max(0, flight * 2 - 1));
            const landing = tick >= end ? settle : 0;
            return {
                rotation: 0,
                scaleX: airborne ? 1 - 0.1 * dive : 1 + 0.15 * landing,
                scaleY: airborne ? 1 + 0.15 * dive : 1 - 0.22 * landing,
                active: true,
                expression: 'attack',
            };
        }
        const driftX = (Number(unit.x) || 0) - (Number(motion.originX) || 0),
            turn =
                Math.abs(driftX) > 0.1 ? driftX : Number(motion.vxFP) || Number(motion.vyFP) || 1;
        const direction = turn < 0 ? -1 : 1;
        const deployed = motion.kind === 'deploy';
        // A fixed quarter/half turn reads as tumbling without spinning every body through several revolutions.
        const rate = Number.isFinite(Number(tps)) ? Math.max(1, Number(tps)) : 20;
        const ageMs = (Math.max(0, tick - start) * 1000) / rate;
        const open = deployed ? LaunchImpactArt.smooth(ageMs / 95) : 1;
        return {
            rotation:
                direction *
                (airborne
                    ? Math.sin(flight * Math.PI) * (0.95 + (deployed ? 0.35 : 0))
                    : 0.26 * settle),
            scaleX: airborne ? 1.06 : 1 + 0.15 * settle,
            scaleY: airborne ? 0.72 + 0.28 * open : 1 - 0.22 * settle,
            active: true,
            expression: deployed ? 'neutral' : 'hurt',
        };
    }

    // Retain the arriving bundle briefly: impact compression, opening and disappearance into its visible contents.
    // Draw the original ammo asset at this pose before drawBurst, centred at the impact's ground point.
    static bundlePose(ageMs) {
        const age = Math.max(0, Number(ageMs) || 0),
            life = 180;
        if (age >= life) return { visible: false, scaleX: 1, scaleY: 1, rotation: 0 };
        const hit = LaunchImpactArt.smooth(age / 45),
            open = LaunchImpactArt.smooth((age - 45) / (life - 45));
        return {
            visible: true,
            scaleX: 1 + 0.24 * hit + 0.38 * open,
            scaleY: 1 - 0.48 * hit - 0.35 * open,
            rotation: -0.05 * Math.sin((age / life) * Math.PI),
        };
    }

    static drawBurst(ctx, { x, y, ageMs, scale = 1, seed = 0, grainType, impactStyle }) {
        const age = Number(ageMs) || 0;
        if (age < 0 || age > 680) return;
        const shove = impactStyle?.shove ?? 1;
        const time = age / 1000,
            size = Math.max(0.01, scale),
            strength = 0.55 + 0.45 * shove;
        const colors = UnitVisualDefinition.get(grainType)?.husk || DEFAULT_HUSK;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(size, size);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        // Short strokes remain on the ground: a small contact mark, never an opaque explosion over the soldiers.
        if (age < 150) {
            const fade = 1 - age / 150;
            ctx.globalAlpha = 0.6 * fade;
            ctx.strokeStyle = '#7c623b';
            ctx.lineWidth = 2;
            const marks = Math.round(2 + 5 * shove);
            for (let i = 0; i < marks; i++) {
                const a = (LaunchImpactArt.hash(seed, i) % 6283) / 1000,
                    r = 8 + ((LaunchImpactArt.hash(seed, i + 9) >>> 8) % 16);
                ctx.beginPath();
                ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r * 0.45);
                ctx.lineTo(Math.cos(a) * (r + 9), Math.sin(a) * (r + 9) * 0.45);
                ctx.stroke();
            }
        }
        // Packaging straps break radially and fall. The same seed and time always produce the same fragments.
        const fragmentAge = Math.max(0, age - 25),
            ft = fragmentAge / 1000,
            fragments = Math.round(3 + 9 * shove),
            straps = Math.ceil(fragments * 0.4);
        if (age >= 25)
            for (let i = 0; i < fragments; i++) {
                const h = LaunchImpactArt.hash(seed, i + 23),
                    a = (h % 6283) / 1000,
                    speed = (45 + ((h >>> 9) % 85)) * strength;
                const distance = speed * ft,
                    px = Math.cos(a) * distance,
                    ground = Math.sin(a) * distance * 0.5;
                const lift = Math.max(0, (90 + ((h >>> 17) % 65)) * ft - 300 * ft * ft),
                    py = ground - lift;
                const fade = 1 - LaunchImpactArt.smooth((fragmentAge - 260) / 360);
                if (!fade) continue;
                ctx.save();
                ctx.translate(px, py);
                ctx.rotate(a + ft * (i % 2 ? 5 : -5));
                ctx.globalAlpha = fade;
                if (i < straps) {
                    ctx.strokeStyle = '#75512c';
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(-9, 0);
                    ctx.quadraticCurveTo(0, -5, 11, 2);
                    ctx.stroke();
                    ctx.strokeStyle = '#e6be74';
                    ctx.lineWidth = 1.4;
                    ctx.stroke();
                } else {
                    ctx.fillStyle = colors[0];
                    ctx.strokeStyle = colors[1];
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(-7, 0);
                    ctx.quadraticCurveTo(-1, -7, 8, 1);
                    ctx.quadraticCurveTo(0, 6, -7, 0);
                    ctx.fill();
                    ctx.stroke();
                }
                ctx.restore();
            }
        // Sparse low-opacity dust leaves gaps so the physical shove and rolling bodies stay readable.
        const puffs = Math.round(7 * shove);
        for (let i = 0; i < puffs; i++) {
            const h = LaunchImpactArt.hash(seed, i + 61),
                a = (h % 6283) / 1000,
                d = (12 + ((h >>> 10) % 27)) * (1 - Math.exp(-time * 6)) * strength;
            const radius = (3 + time * 9) * (1 + ((h >>> 20) % 5) / 5),
                fade = 1 - LaunchImpactArt.smooth(age / 580);
            ctx.globalAlpha = 0.19 * fade * strength;
            ctx.fillStyle = i % 2 ? '#d5bd91' : '#aa8e63';
            ctx.beginPath();
            ctx.ellipse(
                Math.cos(a) * d,
                Math.sin(a) * d * 0.42 - time * 9,
                radius,
                radius * 0.6,
                0,
                0,
                Math.PI * 2,
            );
            ctx.fill();
        }
        ctx.restore();
    }
}

export { LaunchImpactArt };
