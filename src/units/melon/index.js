import { COCONUT_MASS, HERO_DASH, HERO_MOVE_SPEED, HERO_POISE, HERO_SHELL } from '../baseline.js';
import { defineUnit } from '../define-unit.js';
import { VIEW_W } from '../../definitions/world-rules.js';

const MELON_SIZE = 30;
// The dashes to a stopped ball (HeroBowling recovery): short bursts, one after another, as the duck bowler dashes.
const RECOVERY = Object.freeze({
    reach: 300,
    // It goes for the ball only with an enemy soldier this near it (half the design view width, the spin ball's
    // own trigger reach); otherwise the ball just goes.
    enemyWithin: VIEW_W / 2,
    chain: 1,
    dashSpeed: HERO_DASH.speed,
    dashMs: HERO_DASH.durationMs,
    restMs: HERO_DASH.restMs,
    pickupMs: 200,
});

export const Melon = defineUnit({
    id: 'melon',
    hero: true,
    // A match card only: never a campaign deck's, and in the match deck editor from the start.
    versusOnly: true,
    unit: {
        requiresContactTerrain: true,
        name: '멜론',
        // The watermelon's base, lighter and less tough.
        hp: 450,
        atk: 20,
        range: 25,
        speed: HERO_MOVE_SPEED,
        poise: HERO_POISE,
        attackIntervalMs: 500,
        size: MELON_SIZE,
        mass: COCONUT_MASS,
        sizeClass: 'medium',
        role: 'bruiser',
        attackVisual: { sourceMotion: 'smash', travel: 'none', impact: 'light' },
        sight: 275,
        // The basic attack also hits the soldiers around the struck one (BasicSplash), as the watermelon's does.
        basicSplash: Object.freeze({ radius: 25, damageRatio: 0.5 }),
        // Four melee hits, then the melon ball (HeroBowling).
        bowlingAttack: Object.freeze({
            ball: 'melon',
            every: 5,
            windupMs: 300,
            swingMs: 200,
            followMs: 300,
            // A delivery knocked down before the ball left waits this long for the melon to stand again.
            holdMs: 4000,
        }),
        // Level unlocks (HeroGrowth.unlocked). Level 2: a basic-attack kill fills one more gauge step. Level 3: it
        // dashes to its stopped ball and throws it again (once). Level 4: the allies within 150 (not the hero
        // itself) attack 15% faster (HeroAllyAura). Level 5: with more than 5 enemies within 450 it throws the
        // giant spin ball, at most once every 20 s (HeroUltimate spinBall). Level 6: three recovered throws in a
        // row, each faster and hooking harder.
        growth: Object.freeze({
            2: Object.freeze({ bowlGauge: Object.freeze({ killGauge: 1 }) }),
            3: Object.freeze({ recovery: RECOVERY }),
            4: Object.freeze({
                allyAura: Object.freeze({ radius: 150, refreshMs: 500, attackSpeedPct: 115 }),
            }),
            5: Object.freeze({
                ultimate: Object.freeze({
                    cooldownMs: 20000,
                    checkMs: 500,
                    spinBall: Object.freeze({
                        ball: 'melonGiant',
                        reach: 450,
                        moreThan: 5,
                        windupMs: 500,
                    }),
                }),
            }),
            6: Object.freeze({
                recovery: Object.freeze({ ...RECOVERY, chain: 3, speedStep: 0.12, spinStep: 0.3 }),
            }),
        }),
    },
    payload: {
        ...HERO_SHELL,
        shellHp: 55,
        // Landing (HeroBowling): the opening delivery, forward.
        landingStrike: Object.freeze({ delivery: true }),
    },
    visual: {
        family: 'grain',
        billboard: true,
        visualScale: 1,
        accent: [0.72, 0.84, 0.42, 1],
        // The ally aura ring (HeroAllyAura): a brighter lime than the rind, which is lost on the grass.
        auraColor: Object.freeze([0.8, 1, 0.1, 1]),
        fx: 'melee',
    },
    card: {
        role: '볼링 근접 영웅',
        feature: '근접 공격 4번 → 멜론볼 투구',
        land: '영웅 한 명 출격',
        fire: '영웅 단발',
        notes: [
            '착지하면 앞으로 멜론볼을 던져요. 공은 휘어 구르고 벽에 튕겨요.',
            '기본 공격 4번 뒤 다섯 번째에 멜론볼을 던져요. 방향과 훅은 스스로 골라요.',
            '2레벨: 기본 공격으로 마지막 일격을 치면 공 게이지 1칸 추가',
            '3레벨: 적이 가까우면 멈춘 공까지 대시해 줍고 다시 던지기',
            '4레벨: 주변 아군 공격 속도 15% 증가',
            '5레벨: 적이 몰리면 큰 스핀볼',
            '6레벨: 공 회수 최대 3연속, 던질수록 빠르고 크게 휘어요',
        ],
    },
    help: [
        {
            section: 'hero',
            summary: '멜론의 멜론볼',
            paragraphs: [
                '멜론은 대전 덱에서만 써요. 캠페인 편성에는 나오지 않아요.',
                '멜론은 가까이 붙어 때려요. 기본 공격은 맞은 적 주변 병력에게도 피해를 줘요. 기본 공격을 4번 하면 다음 공격 자리에 멜론볼을 던져요. 카드의 점이 모두 차면 다음이 투구예요. 던지는 방향과 휘는 정도는 적이 많이 맞는 쪽으로 스스로 골라요.',
                '멜론볼은 휘어 구르며 벽·바위·건물에 튕기고, 맞은 적 병력에게 피해를 주고 날려 보내요. 날아간 병사는 다른 적과 부딪혀요. 아군은 통과하고, 날고 있는 병사는 맞지 않아요.',
                '착지하자마자 앞에 맞힐 것이 있으면 멜론볼을 던져요.',
                '멜론볼은 맞힐 적 병력이나 적 건물이 있을 때만 던져요. 없으면 점을 모은 채 가까이서 계속 때려요.',
                '던지기 전에 밀려 넘어지면 일어난 뒤 다시 던져요. 모은 점은 공을 놓을 때 비워져요.',
                '2레벨: 멜론이 기본 공격으로 마지막 일격을 치면 공 게이지가 1칸 더 차요.',
                '3레벨: 자기 공이 300 안에 멈추고 450 안에 적 병력이 있으면 짧은 대시를 이어서 달려가 줍고 곧바로 다시 던져요. 다시 던진 공은 또 줍지 않아요. 대시 중에는 병사를 통과하고 밀려나지 않아요.',
                '4레벨: 멜론 주변 150 안의 아군 공격 속도가 15% 빨라져요. 아군 발밑에 연두 고리가 보여요.',
                '5레벨: 450 안에 적 병력이 6명 이상이면 두 배 크기의 스핀볼을 던져요. 크게 휘고 벽에서 더 세게 꺾여요. (재사용 대기시간 20초, 이 공은 줍지 않아요.)',
                '6레벨: 다시 던진 공도 이어서 줍고, 최대 3번까지 연속으로 던져요. 던질수록 공이 빠르고 크게 휘어요.',
            ],
        },
    ],
    sprite: () => import('./sprite.js').then((art) => art.SPRITE),
});
