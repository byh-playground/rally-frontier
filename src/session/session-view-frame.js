import { StateValue } from '../sim/components.js';
import { GinkgoCloud } from '../sim/capabilities/ginkgo-cloud.js';
import { PlumAcid } from '../sim/capabilities/plum-acid.js';
import { BowlingBall } from '../sim/capabilities/bowling-ball.js';
import { RallyStateCodec } from '../core/rally-state-codec.js';

// Wire data for the render and UI boundary, never a simulation checkpoint.
// Frame slots use the same byte ceiling as the game's validated value codec.
export class SessionViewFrame {
    static frameBytes = RallyStateCodec.maxBytes;
    static renderEventTypes = new Set([
        'unitLobLaunch',
        'unitLobExplosion',
        'projectileRetire',
        'unitThornHit',
        'unitThornMiss',
    ]);

    static pose(sim, unitSnapshot) {
        const tick = sim.tick;
        return {
            tick,
            tps: sim.tps,
            units:
                unitSnapshot ??
                sim.units
                    .filter((unit) => unit.alive !== false || unit.impactMotion)
                    .map((unit) => unit.toState('view')),
            projectiles: sim.projectiles
                .filter((projectile) => projectile.alive !== false)
                .map((projectile) => projectile.toState()),
            unitLobProjectiles: StateValue.copy(
                sim.unitLobProjectiles.filter((projectile) => projectile.startTick <= tick),
            ),
            unitThornProjectiles: StateValue.copy(
                sim.unitThornProjectiles.filter((projectile) => projectile.startTick <= tick),
            ),
            launchDeployments: StateValue.copy(sim.launchDeployments),
            capturePoints: sim.capturePoints.map(({ outpostId, harvest }) => ({
                outpostId,
                ...(harvest && { harvest: { pickups: StateValue.copy(harvest.pickups ?? []) } }),
            })),
            flags: StateValue.copy(sim.flags),
            ginkgoClouds: GinkgoCloud.view(sim),
            plumMarks: PlumAcid.view(sim),
            ...(sim.bowling && { bowlingBalls: StateValue.copy(BowlingBall.view(sim)) }),
            renderEvents: StateValue.copy(
                sim.events.filter(({ type }) => this.renderEventTypes.has(type)),
            ),
        };
    }

    static write(frame, bytes) {
        const source = RallyStateCodec.encode(frame);
        if (source.byteLength > bytes.byteLength - Uint32Array.BYTES_PER_ELEMENT)
            throw new RangeError('쌀콩팡 표시 프레임 크기 제한을 넘었습니다.');
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(
            0,
            source.byteLength,
        );
        bytes.set(source, Uint32Array.BYTES_PER_ELEMENT);
    }

    static read(bytes) {
        const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
        const start = Uint32Array.BYTES_PER_ELEMENT;
        if (length < 1 || length > bytes.byteLength - start)
            throw new RangeError('쌀콩팡 표시 프레임 크기가 잘못되었습니다.');
        return RallyStateCodec.codec.decode(bytes.subarray(start, start + length));
    }
}
