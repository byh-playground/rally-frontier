// Interpolated render tracks: which sim fields the presentation samples per entity kind.
import { RallyGamekit } from '../core/gamekit.js';
import { UnitDefinition } from '../definitions/units.js';
import { UnitChainAttack } from '../sim/capabilities/unit-chain-attack.js';

// Full UI snapshots stay at 10 Hz. Presentation targets are fed directly from the
// local authoritative sim at the selected SIM TPS without cloning sim.snapshot().
// Game-owned visual fields; the SDK owns sampling and display lifetime.
const RenderField = RallyGamekit.RenderObject;
// The most links any chainAttack card holds, its campaign upgrade (chainLinks) included.
const CHAIN_LINKS = Math.max(
    0,
    ...Object.entries(UnitDefinition.all).map(([type, d]) =>
        d?.chainAttack ? UnitChainAttack.capacity(type, d.chainAttack) : 0,
    ),
);
class UnitRenderObject extends RenderField {
    static unitRenderType(unit) {
        return capabilityKeys.some((key) => Object.hasOwn(unit, key))
            ? SpecialUnitRenderObject
            : UnitRenderObject;
    }

    static renderSchema = {
        tick: RenderField.LINEAR,
        plumExpires: RenderField.STEP,
        'entity.impactMotion.heightFP': RenderField.LINEAR,
        // A bundle stays in the worker's hands until the interpolated body reaches the delivery frame.
        'entity.harvestJob': RenderField.STEP,
        ...Object.fromEntries(
            [
                'kind',
                'startTick',
                'endTick',
                'recoverUntilTick',
                'vzFP',
                'vxFP',
                'vyFP',
                'originX',
                'originY',
                'sourceId',
            ].map((k) => ['entity.impactMotion.' + k, RenderField.STEP]),
        ),
        'delta.x': RenderField.STEP,
        'delta.y': RenderField.STEP,
        'entity.x': RenderField.POSITION_X,
        'entity.y': RenderField.POSITION_Y,
        ...Object.fromEntries(
            [
                'target',
                'attackFlash',
                'hitFlash',
                'combat.attackArcTargetId',
                'combat.attackArcUntilTick',
                'combat.attackWindupUntil',
                'combat.attackWindupStartedAt',
                'combat.attackWindupTargetId',
                'combat.attackWindupTargetKind',
                'combat.burstAttack',
                'combat.basicAttackTick',
                'combat.lobLaunchTick',
                'combat.thornLaunchTick',
                'combat.thornAimX',
                'combat.cooldownUntil',
                'constructionWork.targetId',
                'constructionWork.phase',
                'constructionWork.phaseStartedAtTick',
                'constructionWork.phaseEndsAtTick',
                'constructionWork.cycleStartedAtTick',
                'constructionWork.nextHitTick',
                'constructionWork.lastHitTick',
                'cannonTick',
            ].map((k) => ['entity.' + k, RenderField.STEP]),
        ),
    };
}
// Unit initializes these capabilities at birth, even when temporarily inactive.
// Keep the schema fixed for the lifetime of the track so delayed samples stay continuous.
class SpecialUnitRenderObject extends UnitRenderObject {
    static renderSchema = {
        'entity.heroRoll.distance': RenderField.LINEAR,
        'entity.flight.altitudeFP': RenderField.LINEAR,
        'entity.flight.phase': RenderField.STEP,
        // The flame turns smoothly between ticks (normalized when drawn).
        'entity.breath.aimX': RenderField.LINEAR,
        'entity.breath.aimY': RenderField.LINEAR,
        // A sustained attack runs (flame on, spin stages, shots) and then cools down until readyTick (SustainedAttack).
        'entity.sustain.active': RenderField.STEP,
        'entity.sustain.startTick': RenderField.STEP,
        'entity.sustain.endTick': RenderField.STEP,
        'entity.sustain.nextTick': RenderField.STEP,
        'entity.sustain.readyTick': RenderField.STEP,
        'entity.fruitAttack': RenderField.STEP,
        // A bowling hero's gauge, delivery and dash (HeroBowling).
        'entity.heroBowl': RenderField.STEP,
        'entity.heroReturnDash': RenderField.STEP,
        // A hero level's ground marks: its passive puddles (HeroPassive) and its ally aura's targets (HeroAllyAura).
        'entity.heroPassive': RenderField.STEP,
        'entity.heroAura': RenderField.STEP,
        // The hero's level (its awakened body, HeroGrowth.bodyScale) and its level-5 berry rain (HeroUltimate).
        'entity.heroGrowth': RenderField.STEP,
        'entity.heroUltimate': RenderField.STEP,
        // A chain's links (UnitChainAttack): who it holds, slot by slot, so a sampled tick keeps its own links.
        'entity.chain.count': RenderField.STEP,
        'entity.chain.building': RenderField.STEP,
        ...Object.fromEntries(
            Array.from({ length: CHAIN_LINKS }, (_, k) => [
                'entity.chain.ids.' + k,
                RenderField.STEP,
            ]),
        ),
        ...Object.fromEntries(
            [
                'spinAttack.startTick',
                'spinAttack.activeStartTick',
                'spinAttack.activeEndTick',
                'spinAttack.endTick',
                'heroRoll.mode',
                'heroRoll.phase',
                'heroRoll.phaseStartTick',
                'heroRoll.phaseEndTick',
                'heroRoll.dx',
                'heroRoll.dy',
                'heroRoll.length',
                'rolling.bumpTick',
                'rolling.wallTick',
            ].map((k) => ['entity.' + k, RenderField.STEP]),
        ),
    };
}
const capabilityKeys = [
    ...new Set(Object.keys(SpecialUnitRenderObject.renderSchema).map((path) => path.split('.')[1])),
];

class ThornRenderObject extends RenderField {
    static renderSchema = {
        tick: RenderField.LINEAR,
        'entity.x': RenderField.POSITION_X,
        'entity.y': RenderField.POSITION_Y,
        'entity.zFP': RenderField.LINEAR,
        ...Object.fromEntries(
            ['side', 'fromFx', 'fromFy', 'fromZFP', 'toFx', 'toFy', 'toZFP', 'retiredTick'].map(
                (k) => ['entity.' + k, RenderField.STEP],
            ),
        ),
    };
}
class ProjectileRenderObject extends RenderField {
    static renderPath = { x: 'entity.x', y: 'entity.y', durationMs: 250, maxPoints: 32 };
    static renderSchema = {
        tick: RenderField.LINEAR,
        'entity.x': RenderField.POSITION_X,
        'entity.y': RenderField.POSITION_Y,
        ...Object.fromEntries(
            [
                'launchX',
                'launchY',
                'lockedAimX',
                'lockedAimY',
                'trajectoryPolicy',
                'impactAtAimPoint',
                'target',
                'targetLost',
                'aimOffsetX',
                'aimOffsetY',
                'arcHeight',
                'flightArc',
            ].map((k) => ['entity.' + k, RenderField.STEP]),
        ),
    };
}
// Soldier lob projectiles carry their simulated absolute altitude. They must not
// reuse the deployment shell's reconstructed, fixed launch-to-target parabola.
class UnitLobRenderObject extends RenderField {
    static renderSchema = {
        tick: RenderField.LINEAR,
        'entity.x': RenderField.POSITION_X,
        'entity.y': RenderField.POSITION_Y,
        'entity.zFP': RenderField.LINEAR,
        ...Object.fromEntries(
            [
                'side',
                'sourceId',
                'sourceType',
                'grounded',
                'landedAtTick',
                'explodeTick',
                'retiredAtTick',
            ].map((k) => ['entity.' + k, RenderField.STEP]),
        ),
    };
}
class FlagRenderObject extends RenderField {
    static renderSchema = {
        tick: RenderField.LINEAR,
        'entity.x': RenderField.POSITION_X,
        'entity.y': RenderField.POSITION_Y,
        'entity.forced': RenderField.STEP,
    };
}
class HarvestPickupRenderObject extends RenderField {
    static renderSchema = {
        tick: RenderField.LINEAR,
        'entity.x': RenderField.STEP,
        'entity.y': RenderField.STEP,
    };
}
class BundleRenderObject extends RenderField {
    static renderSchema = {
        tick: RenderField.LINEAR,
        'entity.x': RenderField.POSITION_X,
        'entity.y': RenderField.POSITION_Y,
        'entity.heightFP': RenderField.LINEAR,
        ...Object.fromEntries(
            ['index', 'count', 'side', 'type', 'vzFP'].map((k) => [
                'entity.' + k,
                RenderField.STEP,
            ]),
        ),
    };
}
const RENDER_TRACKS = Object.freeze({
    bundle: { type: BundleRenderObject, snapDistance: 180 },
    unit: { typeFor: UnitRenderObject.unitRenderType, snapDistance: 120 },
    projectile: { type: ProjectileRenderObject, snapDistance: 180 },
    unitLob: { type: UnitLobRenderObject, snapDistance: 180 },
    thorn: { type: ThornRenderObject, snapDistance: 180 },
    flag: { type: FlagRenderObject, snapDistance: 80 },
    harvestPickup: { type: HarvestPickupRenderObject, snapDistance: 0 },
});

export { RENDER_TRACKS };

export { UnitRenderObject };
