import { BASIC_MELEE, GRAIN_LEAP, RESOURCE_SCALE, SINGLE_BUNDLE_SHELL } from '../baseline.js';
import { defineUnit } from '../define-unit.js';

export const Popcorn = defineUnit({
    id: 'popcorn',
    unit: {
        ...BASIC_MELEE,
        name: '팝콘',
        hp: 15,
        speed: 100,
        leapAttack: Object.freeze({
            ...GRAIN_LEAP,
            range: 250,
            lift: GRAIN_LEAP.lift * Math.SQRT1_2,
            // The landing is chosen by what the self-destruct would catch there (BurstLeapAim).
            aimBurst: true,
        }),
        selfDestruct: Object.freeze({
            onLeapLanding: true,
            windupMs: 500,
            radius: 80,
            damage: 40,
            // Every grounded enemy inside the radius is thrown as hard as one at the centre.
            knockbackFalloff: false,
            // Killed before its fuse is lit: it still bursts, the damage halved, same radius and shove.
            onDeath: Object.freeze({ damageScale: 0.5 }),
        }),
        // 캠페인 강화: 자폭 피해가 1.5배(40 → 60)가 된다. 반경과 넉백은 그대로다.
        campaignUpgrade: {
            name: '왕 팝콘',
            summary: '더 크게 터져서 더 아파요. 폭발 피해가 1.5배예요.',
            bigPop: { damageScale: 1.5 },
        },
    },
    payload: {
        ...SINGLE_BUNDLE_SHELL,
        shellHp: 15,
        impact: 15,
        splash: 60,
        fire: Object.freeze({
            mode: 'split',
            offsets: Object.freeze([0, 0]),
            lateralSpread: 160,
        }),
        cost: 35 * RESOURCE_SCALE,
        count: 10,
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 0.85,
        accent: [0.95, 0.75, 0.25, 1],
        fx: 'melee',
    },
    card: {
        role: '자폭 근접',
        feature: '낮게 도약 · 착지 자폭',
        land: '좌우에 5명씩 투입',
        fire: '좌우 2발',
        notes: [
            '좌우에 착지한 뒤 적이 많이 모인 곳으로 뛰어들어 자폭해요.',
            '터지기 전에 쓰러져도 절반 피해로 폭발해요.',
        ],
    },
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
