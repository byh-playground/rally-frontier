import { GRAIN_SIZE, RESOURCE_SCALE, SINGLE_BUNDLE_SHELL } from '../baseline.js';
import { defineUnit } from '../define-unit.js';
import { COLLISION_RADIUS_SCALE } from '../../definitions/world-rules.js';

// 확정 규칙: 불줄기 길이 225(밤톨 사거리 200보다 길다)·각도 30°, 6명·체력 60, 한 명이 줄기 안의 적 모두에게 뿜는 동안 초당 20, 멈춰서 뿜고
// 천천히 돌린다, 지상 유닛만 태우고 건물은 절반, 가격 150+50. 지속 피해형 공격의 문법(sustain)을 따른다: 한 번에
// 1초 뿜고 그동안 0.2초마다 4(5회 20), 끝나면 1초 재사용 대기.
// 초안(되돌릴 수 있음): 방향 전환 초당 90°, 걷는 속도 50, 포탄은 단발 기본값.
// 피해 간격은 경기 10TPS의 틱(0.1초)에 맞춘다: 0.25초는 3틱(0.3초)으로 반올림된다.
const BREATH_LENGTH = 225;
const BREATH_DAMAGE_PER_SECOND = 20;
const BREATH_TICK_MS = 200;

export const Chili = defineUnit({
    id: 'chili',
    unit: {
        requiresContactTerrain: false,
        construction: { range: 5, workPerHit: 1 },
        name: '고추',
        hp: 60,
        // One burn of the flame per damage tick of the sustained attack (UnitBreathAttack, SustainedAttack).
        atk: (BREATH_DAMAGE_PER_SECOND * BREATH_TICK_MS) / 1000,
        sustain: Object.freeze({ durationMs: 1000, tickMs: BREATH_TICK_MS, cooldownMs: 1000 }),
        // The flame's tip is the attack reach, measured from the body's edge.
        range: BREATH_LENGTH - GRAIN_SIZE * COLLISION_RADIUS_SCALE,
        speed: 50,
        size: GRAIN_SIZE,
        sizeClass: 'light',
        role: 'ranged',
        attackVisual: { sourceMotion: null, travel: 'none', impact: 'light' },
        sight: 275,
        breathAttack: Object.freeze({
            length: BREATH_LENGTH,
            arcDegrees: 30,
            turnDegreesPerSecond: 90,
            buildingDamageScale: 0.5,
            // 감염 밭(BlightField)을 태운다: 피해 틱 한 번에 감염 칸 하나를 정화하고, 공격할 적이 사거리에 없으면
            // 불줄기가 닿는 가장 가까운 감염 칸을 겨눠 스스로 뿜는다.
            blightBurn: Object.freeze({ cellsPerPulse: 1 }),
        }),
        // 캠페인 강화: 불줄기 길이가 1.5배(225 → 337.5)가 된다. 각도 30°는 그대로다.
        campaignUpgrade: {
            name: '긴 불줄기',
            summary: '불줄기가 1.5배 길어져요. 폭(각도)은 그대로예요.',
            longBreath: { lengthScale: 1.5 },
        },
    },
    payload: {
        ...SINGLE_BUNDLE_SHELL,
        cost: 30 * RESOURCE_SCALE,
        premiumCost: 10 * RESOURCE_SCALE,
        count: 6,
        shellHp: 25,
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 0.85,
        accent: [0.86, 0.16, 0.12, 1],
        fx: 'ranged',
    },
    card: {
        role: '화염 방사',
        feature: '좁고 긴 불줄기 · 1초 뿜고 1초 쉼 · 안의 적 모두 태움',
        land: '착지점에서 사방으로 튀어나옴',
        fire: '단발',
        notes: [
            '멈춰 서서 앞쪽으로 길고 좁은 불줄기를 1초 동안 뿜고, 1초 쉬었다가 다시 뿜어요. 줄기 안의 적은 모두 함께 타요.',
            '방향을 천천히 돌려서 옆이나 뒤로 돌아오는 적, 빠른 적에 약해요.',
            '지상 적만 태우며, 공중 적과 포탄에는 닿지 않아요. 건물에는 피해가 절반만 들어가요.',
        ],
    },
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
