import { GRAIN_SIZE, RESOURCE_SCALE } from '../baseline.js';
import { defineUnit } from '../define-unit.js';
import { COLLISION_RADIUS_SCALE } from '../../definitions/world-rules.js';
import {
    DEFAULT_ATTACK_WINDUP_MS,
    DEFAULT_MELEE_MOVE_RECOVERY_MS,
} from '../../definitions/combat-rules.js';

const ACORN_SIZE = GRAIN_SIZE * 2;
const ACORN_SPIN_RADIUS = ACORN_SIZE * (55 / 20);

export const Acorn = defineUnit({
    id: 'acorn',
    unit: {
        requiresContactTerrain: true,
        construction: { range: 5, workPerHit: 1 },
        name: '도토리',
        hp: 150,
        atk: 13,
        range: ACORN_SPIN_RADIUS - ACORN_SIZE * COLLISION_RADIUS_SCALE,
        speed: 50,
        size: ACORN_SIZE,
        mass: 900,
        sizeClass: 'heavy',
        role: 'bruiser',
        attackVisual: { sourceMotion: null, travel: 'none', impact: 'light' },
        sight: 275,
        // A sustained attack (SustainedAttack): wind up as a basic attack does, spin 1 s with a hit every 0.2 s (5),
        // recover as a melee soldier does, then 1 s before the next spin. The cadence follows the reviewed motion.
        sustain: Object.freeze({
            windupMs: DEFAULT_ATTACK_WINDUP_MS,
            durationMs: 1000,
            tickMs: 200,
            recoverMs: DEFAULT_MELEE_MOVE_RECOVERY_MS,
            cooldownMs: 1000,
        }),
        // Damage, reach and impulse are trial values; every spin hit (UnitSpinAttack) deals atk.
        spinAttack: Object.freeze({
            radius: ACORN_SPIN_RADIUS,
            maxUnitHitsPerPulse: 3,
            tangentRatio: 0.5,
        }),
        // 캠페인 강화: 한 번 더 튕겨 두 명을 더 투입한다(6 → 8명).
        campaignUpgrade: {
            name: '네 번째 포탄',
            summary: '한 번 더 튕겨 2명이 더 나와요.',
            extraShot: { shots: 1, soldiers: 2 },
        },
    },
    // 한 포탄이 땅에 닿을 때 두 명씩 내리고 최대 두 번 더 튕긴다.
    payload: {
        shellHp: 35,
        cost: 35 * RESOURCE_SCALE,
        premiumCost: 10 * RESOURCE_SCALE,
        count: 6,
        reach: 0.85,
        speed: 750,
        impact: 25,
        splash: 100,
        land: 'burst',
        fire: Object.freeze({
            mode: 'bounce',
            shots: 3,
            // The first impact releases its first passengers. A lighter continuing shell
            // retains more momentum, avoiding an abrupt collapse of the second hop.
            rebound: Object.freeze({
                horizontalPct: 65,
                verticalPct: 35,
                repeat: Object.freeze({ horizontalPct: 85, verticalPct: 75 }),
            }),
            impacts: Object.freeze([35, 25, 20]),
            splashes: Object.freeze([90, 60, 40]),
        }),
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 0.85,
        accent: [0.62, 0.37, 0.18, 1],
        fx: 'melee',
    },
    card: {
        role: '범위 근접',
        feature: '회전 공격 · 밀쳐내기',
        land: '단독 발사 시 착탄마다 두 명',
        fire: '두 번 튕기는 도탄',
        notes: ['한 발이 바닥에서 두 번 더 튕겨요. 착탄마다 병력을 내리고 적을 밀어요.'],
    },
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
