import { BASIC_MELEE, GRAIN_LEAP, RESOURCE_SCALE, SINGLE_BUNDLE_SHELL } from '../baseline.js';
import { defineUnit } from '../define-unit.js';

export const Popcorn = defineUnit({
    id: 'popcorn',
    unit: {
        ...BASIC_MELEE,
        name: '팝콘',
        hp: 15,
        speed: 125,
        leapAttack: Object.freeze({
            ...GRAIN_LEAP,
            range: 250,
            lift: GRAIN_LEAP.lift * Math.SQRT1_2,
            // The landing is chosen by what the self-destruct would catch there (BurstLeapAim).
            aimBurst: true,
        }),
        selfDestruct: Object.freeze({
            radius: 80,
            damage: 40,
            // Every grounded enemy inside the radius is thrown as hard as one at the centre.
            knockbackFalloff: false,
            // Killed without having touched an enemy: it still bursts, the damage halved, same radius and shove.
            onDeath: Object.freeze({ damageScale: 0.5 }),
        }),
        // 캠페인 강화: 자폭 피해가 1.5배(40 → 60)가 된다. 반경과 넉백은 그대로다.
        campaignUpgrade: {
            name: '왕 팝콘',
            summary: '더 크게 터져 폭발 피해가 1.5배예요.',
            bigPop: { damageScale: 1.5 },
        },
    },
    payload: {
        ...SINGLE_BUNDLE_SHELL,
        shellHp: 30,
        impact: 6,
        splash: 50,
        fire: Object.freeze({
            mode: 'airSplit',
            splitPct: 55,
            offsets: Object.freeze([0, 0, 0, 0, 0]),
            lateralSpread: 240,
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
        feature: '낮게 도약 · 닿으면 자폭',
        land: '공중 분열 후 두 명씩 투입',
        fire: '공중 5갈래 분열탄',
        notes: [
            '한 발이 공중에서 다섯 갈래로 갈라져 적이 모인 곳에 내려요. 병사는 닿으면 바로 터져요.',
            '닿기 전에 쓰러져도 절반 피해로 폭발해요.',
        ],
    },
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
