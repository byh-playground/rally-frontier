import {
    BASIC_MELEE,
    COCONUT_MASS,
    GRAIN_SIZE,
    RESOURCE_SCALE,
    SINGLE_BUNDLE_SHELL,
} from '../baseline.js';
import { defineUnit } from '../define-unit.js';
import { KnockbackRules } from '../../definitions/knockback-rules.js';

// 초안: the coconut's rolling numbers. Its top speed is four times a plain soldier's walk.
const COCONUT_TOP_SPEED = BASIC_MELEE.speed * 4;
// A plain soldier's mass (UnitDefinition's light default).
const SOLDIER_MASS = 100;
// The momentum exchange of a head-on hit on a standing plain soldier at 80 % of the top speed
// takes all of its health, so a hit at full speed always kills it.
const SOLDIER_KILL_IMPULSE = KnockbackRules.impulse(
    COCONUT_MASS,
    COCONUT_TOP_SPEED * 0.8,
    SOLDIER_MASS,
    1,
);

export const Coconut = defineUnit({
    id: 'coconut',
    // 초안: 체력·크기·rolling 수치. 한 번에 하나, 멈추지 않고 구르며 닿는 적을 쳐 내는 규칙은 확정이다.
    // It never attacks the usual way: RollingBody (src/sim/capabilities/rolling-body.js) drives it,
    // and its contacts deal the damage.
    unit: {
        requiresContactTerrain: true,
        name: '코코넛',
        hp: 300,
        atk: 0,
        range: 0,
        speed: COCONUT_TOP_SPEED,
        size: GRAIN_SIZE * 2,
        mass: COCONUT_MASS,
        sizeClass: 'heavy',
        role: 'bruiser',
        canAttackGround: true,
        canAttackBuildings: true,
        // Crowd separation leaves it alone; the impulse contacts carry it through a crowd.
        crowdCollision: false,
        attackVisual: { sourceMotion: null, travel: 'none', impact: 'light' },
        sight: 275,
        rolling: Object.freeze({
            topSpeed: COCONUT_TOP_SPEED,
            // Lands at half the top speed along the launch direction.
            launchSpeedRatio: 0.5,
            // Drive minus linear drag: speed = top - (top - v0)·e^(-drag·t), 95 % of top by 4 s.
            drag: 0.6,
            // Degrees per second at rest and at top speed, linear in between.
            turnRateSlow: 180,
            turnRateTop: 45,
            wallRestitution: 0.6,
            damagePerImpulse: BASIC_MELEE.hp / SOLDIER_KILL_IMPULSE,
            // Damage to an enemy building hit straight on at the top speed.
            buildingDamageAtTop: 40,
            rehitMs: 500,
        }),
        // 캠페인 강화: 벽·건물에서 튕길 때 속도를 잃지 않는다(반발 0.6 → 1).
        campaignUpgrade: {
            name: '반사 가속',
            summary: '벽에 부딪혀도 속도를 잃지 않고 튕겨 나와요.',
            wallRebound: { restitution: 1 },
        },
    },
    // 비용(식량 50·기름 75)·한 발에 하나는 확정, 포탄 체력·위력·반경은 찹쌀과 같은 초안이다.
    // The shell's flight direction becomes the coconut's first rolling heading.
    payload: {
        ...SINGLE_BUNDLE_SHELL,
        cost: 10 * RESOURCE_SCALE,
        premiumCost: 30 * RESOURCE_SCALE,
        count: 1,
        shellHp: 25,
        impact: 15,
        reach: 0.75,
        splash: 50,
        rollingDeployPct: 90,
    },
    // 초안: visualScale.
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 0.85,
        accent: [0.82, 0.62, 0.36, 1],
        fx: 'melee',
    },
    card: {
        role: '구르는 볼링공',
        feature: '멈추지 않고 가속하며 닿는 적을 밀쳐 냄',
        land: '착지점에 한 알, 발사 방향으로 굴러감',
        fire: '착지 즉시 구르는 볼링탄',
        notes: [
            '착지하면 발사 방향으로 굴러가며 최고 속도의 90%에서 출발해 더 빨라져요. 멈춰서 싸우지 않아요.',
            '시야 안의 가장 가까운 적을 향해 방향을 틀지만 빠를수록 크게 돌아요. 적이 없으면 적 본진으로 굴러가요. 벽이 가로막으면 돌아가는 길을 따라 굴러가요.',
            '닿은 적은 부딪힌 세기만큼 피해를 입고 멀리 날아가요. 가벼운 적일수록 더 멀리 날아가고, 무거운 적일수록 코코넛이 더 많이 느려지고, 같은 적은 0.5초 안에 다시 맞지 않아요.',
            '벽과 건물에서는 튕겨 나오고, 적 건물은 속도만큼 피해를 입어요. 아군은 피해 없이 옆으로 밀려나고 코코넛은 느려지지 않아요.',
        ],
    },
    help: [
        {
            section: 'construction',
            summary: '코코넛의 구르기',
            paragraphs: [
                '코코넛은 한 번에 하나만 떨어져 멈추지 않고 굴러요. 최고 속도의 90%에서 출발해 구를수록 빨라지고, 빠를수록 크게 돌아요. 가장 가까운 적을 향해 굴러가고, 벽이 가로막으면 돌아가는 길을 따라가요.',
                '부딪힌 적은 속도가 빠를수록 세게 튕겨 나가며 피해를 입어요. 같은 적은 0.5초 뒤에야 다시 타격할 수 있어요. 아군은 피해 없이 옆으로 밀려나요. 벽과 건물에는 튕겨 나오고, 적 건물은 속도가 빠를수록 큰 피해를 입어요.',
            ],
        },
    ],
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
