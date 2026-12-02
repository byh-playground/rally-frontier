import { GRAIN_LEAP, RESOURCE_SCALE } from '../baseline.js';
import { defineUnit } from '../define-unit.js';

export const Redbean = defineUnit({
    id: 'redbean',
    unit: {
        requiresContactTerrain: true,
        construction: { range: 5, workPerHit: 1 },
        name: '팥',
        hp: 50,
        atk: 15,
        range: 25,
        speed: 50,
        cooldownMs: 1000,
        size: 10,
        sizeClass: 'light',
        role: 'bruiser',
        attackVisual: { sourceMotion: 'smash', travel: 'none', impact: 'light' },
        sight: 275,
        // Trial values; retain the existing bundle size while balancing combat.
        leapAttack: Object.freeze({
            ...GRAIN_LEAP,
            impact: Object.freeze({
                radius: 50,
                damageScale: 1,
                // The ring is about the body itself: everyone under the landing is thrown alike.
                knockbackFalloff: false,
            }),
        }),
        // 캠페인 강화: 도약 착지 충격의 반경이 1.5배(50 → 75)가 된다. 피해는 그대로다.
        campaignUpgrade: {
            name: '큰 착지 고리',
            summary: '도약 착지 충격이 1.5배 넓게 퍼져요.',
            leapImpact: { radiusScale: 1.5 },
        },
    },
    // 연사: 같은 곳에 시간차로 세 번 떨어진다.
    payload: {
        cost: 60 * RESOURCE_SCALE,
        count: 10,
        shellHp: 18,
        reach: 0.75,
        speed: 750,
        impact: 20,
        splash: 95,
        land: 'burst',
        rushMs: 2000,
        rushPct: 150,
        fire: Object.freeze({
            mode: 'burst',
            shots: 3,
            gapMs: 300,
            offsets: Object.freeze([0, 110, 220]),
        }),
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 0.9,
        accent: [0.66, 0.2, 0.23, 1],
        fx: 'melee',
        husk: ['#c76a60', '#8a393a'],
    },
    card: {
        role: '돌격 근접',
        feature: '높이 뛰어 내려찍기 · 착지 충격파',
        land: '착지 후 돌격',
        fire: '적진 깊숙이 3연사',
        notes: ['시간차로 투입되어 적에게 뛰어들어 내려찍어요.'],
    },
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
