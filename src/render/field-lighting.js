import { FieldLightOcclusion } from './field-light-occlusion.js';
import { FieldLightHalos } from './field-light-halos.js';

const FLASHES = Object.freeze({
    launchMuzzle: [180, 208, 0.98, [1, 0.53, 0.2]],
    launchBlast: [235, 208, 0.9, [1, 0.61, 0.26]],
});
const LIMIT = 3;
const STEPS = 20;
const RING = Array.from({ length: STEPS }, (_, i) => {
    const a = (i / STEPS) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
});

// Light is presentation-only. The existing event clock and fog eligibility govern both
// the ground receiver and the source halo. Preserve the original flash, smoke and ring art.
export class FieldLighting {
    constructor(device, enabled) {
        this.enabled = enabled;
        this.halos = new FieldLightHalos(device);
        this.emitters = Array.from({ length: LIMIT }, () => ({}));
        this.center = {};
        this.inner = RING.map(() => ({}));
        this.outer = RING.map(() => ({}));
        this.world = { x: 0, y: 0, z: 0, groundY: 0 };
        this.fill = [1, 1, 1, 0];
        this.soft = [1, 1, 1, 0];
        this.clear = [1, 1, 1, 0];
        this.count = 0;
    }
    prepare(r) {
        this.count = 0;
        this.bloomEnabled = !r.reducedMotion.matches;
        this.atlas = r.world?.terrain?.surfaces;
        if (!this.enabled || !r.snapshot || !this.atlas) return;
        const scale = r.sc();
        for (let i = r.combatFx.length - 1; i >= 0 && this.count < LIMIT; i--) {
            const fx = r.combatFx[i];
            const config = FLASHES[fx.kind];
            if (!config || fx.clock.expired || fx.mode === 'overheat') continue;
            const [life, radius, gain, color] = config;
            const age = fx.clock.ageMs;
            if (age < 0 || age >= life || !r.onScreenAuth(fx.x, fx.y, radius)) continue;
            if (!r.eventVisible(fx)) continue;
            const f = this.emitters[this.count++];
            f.kind = fx.kind;
            f.x = fx.x;
            f.z = fx.y;
            f.radius = radius;
            f.radiusPx = radius * scale;
            f.color = color;
            const muzzle = fx.kind === 'launchMuzzle';
            const source = r.fieldLightSource(fx, muzzle);
            f.xScreen = source.x;
            f.yScreen = source.y;
            f.height = source.height;
            f.depth = r.spriteDepthForWorld({ x: f.x, z: f.z, y: f.height, groundY: 0 }, 0.0024);
            const tf = 1 - age / life;
            f.alpha = gain * tf * (0.56 + 0.44 * tf) * (this.bloomEnabled ? 1 : 0.45);
        }
    }
    blocked(f, x, z, height) {
        return FieldLightOcclusion.bridgeBlocksLight(this.atlas, f.x, f.z, f.height, x, z, height);
    }
    drawHalos(r) {
        this.halos.draw(r, this);
    }
    dispose() {
        this.halos.dispose();
    }

    groundPoint(r, x, z, into, emitter) {
        const w = this.world;
        const bridge = r.renderBridgeAt(x, z);
        const terrain = this.atlas.sampleTerrain(x, z).elevation;
        w.x = x;
        w.z = z;
        w.y =
            bridge && emitter.height >= bridge.elevation
                ? Math.max(terrain, bridge.elevation)
                : terrain;
        r.projectRenderWorldPosition(w, into);
        into.depth = r.spriteDepthForWorld(w, 0.00055);
        into.height = w.y;
        into.blocked = this.blocked(emitter, x, z, w.y + 1);
        return into;
    }

    paintGround(r) {
        if (!this.count) return;
        const prev = r._renderDepth;
        const { center, inner, outer } = this;
        const add = (p, c) => {
            r.setRenderDepth(p.depth);
            r.v(p.x, p.y, c);
        };
        for (let i = 0; i < this.count; i++) {
            const f = this.emitters[i];
            const [red, green, blue] = f.color;
            for (const c of [this.fill, this.soft, this.clear]) {
                c[0] = red;
                c[1] = green;
                c[2] = blue;
            }
            this.fill[3] = f.alpha * 0.43;
            this.soft[3] = f.alpha * 0.15;
            const rad = f.radius * 0.88;
            this.groundPoint(r, f.x, f.z, center, f);
            if (center.blocked) continue;
            for (let a = 0; a < STEPS; a++) {
                const [ax, az] = RING[a];
                this.groundPoint(r, f.x + ax * rad * 0.45, f.z + az * rad * 0.45, inner[a], f);
                this.groundPoint(r, f.x + ax * rad, f.z + az * rad, outer[a], f);
            }
            for (let a = 0; a < STEPS; a++) {
                const b = (a + 1) % STEPS;
                const innerA = inner[a],
                    innerB = inner[b],
                    outerA = outer[a],
                    outerB = outer[b];
                // Do not stretch a light decal across a cliff or a deck edge.
                if (
                    innerA.blocked ||
                    innerB.blocked ||
                    Math.max(innerA.height, innerB.height, center.height) -
                        Math.min(innerA.height, innerB.height, center.height) >
                        24
                )
                    continue;
                add(center, this.fill);
                add(innerA, this.soft);
                add(innerB, this.soft);
                if (
                    innerA.blocked ||
                    innerB.blocked ||
                    outerA.blocked ||
                    outerB.blocked ||
                    Math.max(innerA.height, innerB.height, outerA.height, outerB.height) -
                        Math.min(innerA.height, innerB.height, outerA.height, outerB.height) >
                        24
                )
                    continue;
                add(innerA, this.soft);
                add(outerA, this.clear);
                add(outerB, this.clear);
                add(innerA, this.soft);
                add(outerB, this.clear);
                add(innerB, this.soft);
            }
        }
        r.setRenderDepth(prev);
    }
}
