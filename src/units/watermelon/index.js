import {
    COCONUT_MASS,
    GRAIN_SIZE,
    GRAIN_SPRITE_BASE_SCALE,
    HERO_MOVE_SPEED,
    HERO_POISE,
    HERO_SHELL,
    UNIT_RENDER_RADIUS_SCALE,
} from '../baseline.js';
import { defineUnit } from '../define-unit.js';
import { VIEW_W } from '../../definitions/world-rules.js';

// Approved rind half-width in sheet units; the roll's hit radius and the roll art both read it.
export const WATERMELON_RIND_RADIUS_X = 118;
const WATERMELON_SIZE = GRAIN_SIZE * 3.5;
const WATERMELON_VISUAL_SCALE = 1;
// The roll hits what the drawn rind touches.
const WATERMELON_RIND_WORLD_RADIUS =
    WATERMELON_SIZE *
    UNIT_RENDER_RADIUS_SCALE *
    GRAIN_SPRITE_BASE_SCALE *
    WATERMELON_VISUAL_SCALE ** 2 *
    WATERMELON_RIND_RADIUS_X;

export const Watermelon = defineUnit({
    id: 'watermelon',
    hero: true,
    unit: {
        requiresContactTerrain: true,
        name: '수박',
        hp: 550,
        atk: 20,
        range: 25,
        speed: HERO_MOVE_SPEED,
        poise: HERO_POISE,
        attackIntervalMs: 500,
        size: WATERMELON_SIZE,
        // The big rind weighs twice a coconut, so its roll throws harder than a coconut at the same speed.
        mass: COCONUT_MASS * 2,
        sizeClass: 'heavy',
        role: 'bruiser',
        attackVisual: { sourceMotion: 'smash', travel: 'none', impact: 'light' },
        sight: 275,
        // The basic attack also hits the soldiers around the struck one (BasicSplash).
        basicSplash: Object.freeze({ radius: 25, damageRatio: 0.5 }),
        // The rolling rind (HeroRollAttack): the landing strike's retreat roll and the level-5 siege roll. It hits
        // what the drawn rind touches.
        rollAttack: Object.freeze({
            speed: 250,
            hitRadius: WATERMELON_RIND_WORLD_RADIUS,
            unfoldMs: 100,
            damageRatio: 1,
        }),
        spinAttack: Object.freeze({
            radius: 150,
            windupMs: 500,
            activeMs: 500,
            recoverMs: 300,
            arcSweep: true,
            rhythm: Object.freeze({ basicsPerSweep: 4 }),
            tangentRatio: 0,
        }),
        // Level unlocks (HeroGrowth.unlocked). Level 2: juice splashes from each soldier it finishes and heals it.
        // Level 3: every 50 damage it takes throws 3 seeds at the enemies within 75 (HeroPassive). Level 4: the
        // allies within 150 (not the hero itself, refreshed every 0.5 s) take 75% of enemy damage (HeroAllyAura).
        // Level 5: with more than 10 enemies within 250 ahead it hops, shakes the ground and rolls 600 at them twice
        // its size, at most once every 20 s (HeroUltimate siegeRoll). Level 6: 1.5 times the body and a sweep every
        // second basic hit (awaken).
        growth: Object.freeze({
            2: Object.freeze({ killEffect: Object.freeze({ heal: 15 }) }),
            3: Object.freeze({
                passive: Object.freeze({
                    seedBurst: Object.freeze({
                        takenPerBurst: 50,
                        seeds: 3,
                        radius: 75,
                        damage: 10,
                        flightMs: 300,
                    }),
                }),
            }),
            4: Object.freeze({
                allyAura: Object.freeze({ radius: 150, refreshMs: 500, takenScale: 0.75 }),
            }),
            5: Object.freeze({
                ultimate: Object.freeze({
                    cooldownMs: 20000,
                    checkMs: 500,
                    siegeRoll: Object.freeze({
                        reach: 250,
                        moreThan: 10,
                        hopMs: 500,
                        hopHeight: WATERMELON_SIZE * 3,
                        landing: Object.freeze({ radius: VIEW_W / 6, damage: 40 }),
                        distance: 600,
                        speed: 400,
                        bodyScale: 2,
                        damage: 100,
                        buildingDamage: 400,
                    }),
                }),
            }),
            6: Object.freeze({
                awaken: Object.freeze({
                    bodyScale: 1.5,
                    spinAttack: Object.freeze({ rhythm: Object.freeze({ basicsPerSweep: 2 }) }),
                }),
            }),
        }),
    },
    payload: {
        ...HERO_SHELL,
        shellHp: 65,
        // Landing (HeroLandingStrike): the ground shakes, then the rind rolls two of its widths back home.
        landingStrike: Object.freeze({
            radius: 150,
            damage: 40,
            knockback: 'area',
            retreat: Object.freeze({
                motion: 'roll',
                distance: WATERMELON_RIND_WORLD_RADIUS * 2 * 2,
            }),
        }),
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: WATERMELON_VISUAL_SCALE,
        accent: [0.26, 0.69, 0.38, 1],
        fx: 'melee',
    },
    card: {
        role: '범위 근접 영웅',
        feature: '범위 기본 공격 4회 → 양팔 360도 휩쓸기',
        land: '영웅 한 명 출격',
        fire: '영웅 단발',
        notes: [
            '착지하면 땅을 울려 주변 적을 밀치고 본진 쪽으로 굴러 빠져요.',
            '기본 공격 4번 뒤 양팔로 적을 휩쓸어요.',
            '2레벨: 마지막 일격을 치면 과즙이 튀어 체력 15 회복',
            '3레벨: 피해 50을 받을 때마다 씨앗 3알이 튀어 알마다 피해 10',
            '4레벨: 주변 아군이 받는 피해 25% 감소',
            '5레벨: 앞에 적이 몰리면 몸집이 커져 600만큼 굴러 피해 100, 건물 피해 400',
            '6레벨: 몸집 1.5배, 기본 공격 2번마다 휩쓸기',
        ],
    },
    help: [
        {
            section: 'hero',
            summary: '수박의 범위 기본 공격과 휩쓸기',
            paragraphs: [
                '수박의 기본 공격은 맞은 적 주변 병력에게도 피해를 주고 살짝 밀어내요. 적 병력에게 기본 공격을 4번 맞히면 다음 공격 때 양팔로 주변을 휩쓸어 같은 피해를 주고 적을 밀어내요.',
                '수박 카드의 점이 모두 차면 다음 공격에 휩쓸기를 써요.',
                '착지하는 순간 땅을 울려 반경 150 안의 적에게 피해 40을 주고 밀쳐낸 뒤, 몸집 두 배 거리만큼 본진 쪽으로 굴러 물러나요.',
                '2레벨: 수박이 마지막 일격으로 적 병력을 쓰러뜨리면 과즙이 튀어 체력이 15 차요.',
                '3레벨: 수박이 피해를 50 받을 때마다 씨앗 3알이 튀어 반경 75 안의 적 병력에게 알마다 피해 10을 줘요.',
                '4레벨: 수박 주변 150 안의 아군이 받는 피해가 25% 줄어요. 아군 발밑에 초록 고리가 보여요.',
                '5레벨: 앞쪽 250 안에 적 병력이 11명 이상이면 뛰어올라 땅을 울리고(반경 150, 피해 40) 두 배로 커진 채 그쪽으로 600만큼 굴러가요. 경로 위의 병력에게 피해 100을 주고 쳐 내며, 부딪힌 적 건물에는 피해 400을 주고 멈춰요. 한 번 쓰면 20초 동안 다시 쓰지 않아요.',
                '6레벨: 수박이 1.5배로 커지고, 기본 공격 2번마다 휩쓸기를 써요.',
            ],
        },
    ],
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
