import { RESOURCE_SCALE } from '../baseline.js';
import { defineUnit } from '../define-unit.js';

export const Chestnut = defineUnit({
    id: 'chestnut',
    unit: {
        requiresContactTerrain: false,
        construction: { range: 5, workPerHit: 1 },
        name: '밤톨',
        hp: 50,
        atk: 13,
        range: 200,
        minRange: 40,
        speed: 75,
        cooldownMs: 1000,
        attackWindupMs: 300,
        size: 10,
        sizeClass: 'light',
        role: 'ranged',
        canAttackAir: true,
        projectile: true,
        damageClass: 'ranged',
        attackVisual: { sourceMotion: null, travel: 'thorn', impact: 'light' },
        thornAttack: Object.freeze({
            // 느린 가시: 발사 순간의 자리로 날아가 움직이는 적은 자주 빗나간다(단단한 대신의 약점).
            durationMs: 600,
            radius: 2,
            launchHeight: 15,
            targetHeight: 10,
        }),
        sight: 275,
        // 캠페인 강화: 병사마다 3번째 가시가 두 배 굵고 피해가 2배(10 → 20)다.
        campaignUpgrade: {
            name: '굵은 가시',
            summary: '세 번째 가시가 굵어져 피해가 2배예요.',
            heavyThorn: { every: 3, radiusScale: 2, damageScale: 2 },
        },
    },
    payload: {
        shellHp: 25,
        cost: 25 * RESOURCE_SCALE,
        premiumCost: 10 * RESOURCE_SCALE,
        count: 10,
        reach: 0.85,
        speed: 1250,
        arcScale: 0.4,
        impact: 10,
        splash: 50,
        land: 'burst',
        fire: Object.freeze({ mode: 'single' }),
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 0.85,
        accent: [0.55, 0.28, 0.18, 1],
        fx: 'ranged',
        husk: ['#a5aa55', '#6f7834'],
    },
    card: {
        role: '단일 원거리',
        feature: '튼튼한 몸 · 느리고 센 가시',
        land: '착지점에서 사방으로 튀어나옴',
        fire: '저각 초고속 단발',
        notes: [
            '착지점에서 흩어져 거리를 두고 가시를 쏴요. 가시가 느려 움직이는 적은 자주 빗나가요.',
        ],
    },
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
