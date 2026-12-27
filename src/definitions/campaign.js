import { fixedMath } from '../core/simulation-math.js';
// The campaign: three acts of stages (CAMPAIGN_ACT_STAGES), the regions of act 2 (CAMPAIGN_REGIONS). Timing and
// map seeds are provisional play-test values.
import { LaunchRules } from '../sim/launch-rules.js';
export class CampaignCatalog {
    // One scripted attack of a survival defence: it is fired `atMs` after the match starts, whatever is still standing, by the
    // enemy's main cannon at each formation's place (CampaignMission.launchWave; a `hold` garrison is placed on the ground).
    static attack(atMs, ...formations) {
        return { atMs, formations };
    }
    static premiumFor(type) {
        return LaunchRules.payload(type).premiumCost;
    }
    // One shot of the black granary's last stage: `count` enemy soldiers fired onto the road to the player's outpost.
    static darkRain(atMs, type, count) {
        return CampaignCatalog.attack(atMs, {
            type,
            x: 1250,
            y: 2950,
            count,
            columns: Math.ceil(fixedMath.sqrt(count)),
        });
    }
    // What one broken sac of the nut forest's boss stage brings the player: 30 redbeans and 3 chestnuts where it stood.
    static sacHelp(x, y) {
        return [
            { type: 'redbean', x, y, count: 30, columns: 6 },
            { type: 'chestnut', x, y: y + 90, count: 3, columns: 3 },
        ];
    }
    // What one broken sac of the field town's boss stage brings the player: 33 redbeans and 7 buckwheat where it stood.
    static bananaHelp(x, y) {
        return [
            { type: 'redbean', x, y, count: 33, columns: 6 },
            { type: 'buckwheat', x, y: y + 100, count: 7, columns: 7 },
        ];
    }
    // What one broken sac of the wind hill's boss stage brings the player: 33 redbeans and 3 sunflower seeds.
    static grapeHelp(x, y) {
        return [
            { type: 'redbean', x, y, count: 33, columns: 6 },
            { type: 'sunflower-seed', x, y: y + 90, count: 3, columns: 3 },
        ];
    }
    // One black fog's announced arrival; `fog` is what its formation declares besides its place.
    static fogArrival(atMs, x, y, fog) {
        return { atMs, warnMs: 5_000, formation: { type: 'black-fog', x, y, count: 1, ...fog } };
    }
    // A defence's cannons (CampaignDefense) in the order the enemy goes after them, a new one every 30 s.
    static guard(...cannons) {
        return {
            everyMs: 30_000,
            warnMs: 5_000,
            cannons: cannons.map(([point, name]) => ({ point, name })),
        };
    }
    // A defence's black cannons (BlackCannon): two at once in two directions, each firing a volley every `everyMs`.
    static blackCannons({ startMs = [5_000, 10_000], everyMs = 10_000, volleys, sites }) {
        return {
            max: startMs.length,
            againMs: 3_000,
            // A black potato shot out of the air: its direction waits this long.
            shotDownMs: 15_000,
            startMs,
            warnMs: 3_000,
            firstMs: 2_000,
            everyMs,
            reach: 300,
            volleys,
            sites,
        };
    }
    // The map look a stage asks for: its region's theme, else its own `theme`, else null (the map's own).
    static campaignStageTheme(stage) {
        return (
            CAMPAIGN_REGIONS.find((region) => region.id === stage?.region)?.theme ??
            stage?.theme ??
            null
        );
    }
    static campaignStage(id) {
        return CAMPAIGN_ACT_STAGES.find((stage) => stage.id === id) || null;
    }
}

// A stage whose whole pressure is scripted attacks keeps the enemy AI off (`enemyPacing: SCRIPTED_ONLY`);
// every other stage's enemy plays as the match AI does, and the difficulty is its income rate (campaign-pace.js).
const SCRIPTED_ONLY = Object.freeze({ disabled: true });

// A stage's starting oil: this many of the oil card it teaches (the dearest oil card the stage names), so a price change
// keeps the same number of launches and the amount stays under the wallet cap.
const STARTING_OIL_CARDS = 2;
// How a boss hero is played (sim/blight-boss.js): back to its base at this share of its health, out again at that.
const BOSS_HERO_AI = Object.freeze({ retreatHp: 0.3, advanceHp: 0.9 });
// When a boss walks on (sim/blight-boss.js `advance`): only with soldiers of its side around it, and into a player
// cannon's range only behind soldiers already standing in it.
const BOSS_ADVANCE = Object.freeze({
    radius: 300,
    go: 8,
    stop: 4,
    guard: 150,
    margin: 50,
    settleMs: 3_000,
    cover: Object.freeze({ go: 6, stop: 3 }),
});
// The black fog's health in the stages before its last one (definitions/creatures.js has the whole 30000 of 27).
const FOG_HP = Object.freeze({ veil: 6_000, gates: 9_000, line: 12_000 });

// Where the small field's defences raise theirs: on the low ground beyond the guarded cannons' towers, within a
// player's shells.
// `way` is the direction from the cannons kept: north beyond the west hill, east past the front yard.
const SMALL_FIELD_CANNON_SITES = Object.freeze([
    { x: 670, y: 1500, way: 'north' },
    { x: 1340, y: 2520, way: 'east' },
    { x: 870, y: 1780, way: 'north' },
    { x: 1135, y: 2230, way: 'east' },
]);
// A stage may declare `blight: true`: every soldier and hero then created for its enemy side is blighted
// (sim/blight.js). The new campaign's stages declare it.
// A blighted stage may declare its spore sacs (sim/spore-sac.js), each with the blighted soldiers bound to it:
//     sporeSacs: [{ x: 1400, y: 2600, captives: [{ type: 'rice', count: 8 }, { type: 'pea', count: 4 }] }],
// The sac is an enemy building (health 100, no attack). Its captives stand in rings around it and take no part in
// the fight while it stands: they do not move or attack, nobody targets them and nothing hurts or pushes them.
// When it is destroyed every living captive is freed and joins the player's side. A captive is any soldier but a
// hero. The match start rejects a declaration on a stage without `blight: true`. paddy-stained-beans declares one.
// A blighted stage may declare its blight roots (sim/blight-field.js, numbers in definitions/blight-field.js):
//     blightRoots: [{ x: 1500, y: 2790 }],
// A root is an enemy building (health 300, no attack) any soldier or shell may hit. The ground around it is its
// field: radius 50 at the start, 25 wider every 3 seconds up to 200. The player's ground soldiers and heroes on it
// lose 5 health a second; the blight's own ground soldiers on it walk 25% faster and take three quarters of every
// hit. Breaking the root is the only way to remove the field, which then dries up from its edge. The black fog
// plants roots of its own as it walks. The match start rejects roots on a stage without `blight: true`.
// A survival defence (`mission.surviveMs`) may declare the cannons it keeps (sim/campaign-defense.js):
//     guard: { everyMs: 30_000, warnMs: 5_000,
//              cannons: [{ point: 'west-1', name: '서쪽 대포' }, { point: 'base', name: '본진' }] }
// Losing any one of them loses the stage. The enemy marches on one of them at a time, in this order, changing every
// `everyMs`; the next is announced `warnMs` before.
// A blighted stage may declare black cannons (sim/black-cannon.js), which the enemy base raises with black potato
// shells and which keep firing soldiers until broken or worn away:
//     blackCannons: { max: 2, againMs: 8_000, shotDownMs: 15_000, startMs: [5_000, 20_000], warnMs: 3_000,
//                     firstMs: 2_000, everyMs: 8_000, reach: 300, volleys: [{ type: 'rice', count: 8 }],
//                     sites: [{ x: 450, y: 1420, way: 'north' }, { x: 1450, y: 2420, way: 'east' }] }
// Each landing is announced `warnMs` ahead, and no two stand in the same `way`.
// A blighted stage may declare a black fog's announced arrivals (sim/fog-arrival.js), each once:
//     fogArrivals: [{ atMs: 10_000, warnMs: 5_000,
//                     formation: { type: 'black-fog', x: 590, y: 1500, count: 1, hp: 6_000 } }]
// paddy-hold-the-line declares all three.
// A blighted stage may declare its boss (sim/blight-boss.js), a hero the blight rules, and the escorts beside it:
//     boss: { type: 'watermelon', level: 5, x: 1400, y: 2500,
//             escorts: [{ type: 'rice', x: 1400, y: 2380, count: 12, columns: 4 }] },
// At the start the enemy main base fires the hero at (x, y) on the ordinary hero sortie, at the kills of `level`
// (5: 70 kills, so it awakens at 100, 30 more). The escorts (wave formations without `side`, never a hero) stand
// from the first tick. Its landing strike hurts nobody. The boss is no goal: the stage is won on the enemy main base
// falling, as any attack is, and its enemy plays as the match AI does. The boss does not die: at 0 health the blight
// leaves it and it stands out of the fight while the match goes on. `type` must be a hero card of `enemyDeck`. A stage that
// rewards the hero it frees (`rewardCard`) names the same card. The match start rejects a boss on a stage without
// `blight: true`, a soldier card or a card the enemy deck lacks, and a place outside the map.
// A boss may instead be a field boss, a creature no deck has (definitions/creatures.js, the black fog):
//     boss: { type: 'black-fog', x: 1900, y: 2100, escorts: [...] },
// It stands from the mission's start and dies at 0 health. A formation (wave, cloud or escort)
// and a field boss may give `hp` and `whisperRadius` for a weaker one, and a formation `whisperDelayMs` and
// `maxRoots` (0: it plants none). A hero boss declares `heroAi` (BOSS_HERO_AI) to go back to its base when hurt and
// come out again, and every boss `advance` (BOSS_ADVANCE) so it does not walk in alone.
// A stage where a new card joins may declare a practice step (sim/campaign-practice.js): the player first tries the
// card on targets that stand still, and the stage's own mission begins when they are all down. The stage stays one
// match:
//     practice: { card: 'pea', cue: '콩을 쏴서 허수아비를 쓰러뜨려요',
//                 targets: [{ type: 'rice', x: 1300, y: 2500, count: 6, columns: 3 }] },
// `targets` are wave formations without `side` and `hold`, never a hero: enemy soldiers that never move or attack but
// can be hit and killed (blighted on a blighted stage). `card` must be in `deck`; `cue` is the battle screen's one line
// while the practice runs. Until the last target is down the enemy AI makes no decision and the mission's clock
// (CampaignMission.clock) stands at 0: defence waves, the survival countdown, fog arrivals, black cannons, the
// enemy's target and blight field growth all count their ms from that tick. The match start rejects a card outside `deck`, an empty cue and a place outside the
// map. The new campaign's act 1 stages declare one.
// A practice may name an enemy outpost to bring down instead of (or beside) soldier targets: `building: '<point id>'`, a
// point of `enemyOutposts` (nuts-crack-the-gate: peanuts only attack buildings). A boss stage may declare sacs that
// bring the player reinforcements (sim/spore-sac.js): `sporeReinforceMs` and, on each sac, `reinforce: [{ type, count,
// x, y }]`; the sacs broken when that time comes bring theirs (nuts-watermelon-warden).
// A stage may declare one side goal (sim/side-goal.js), paid once with sunshine (SUNSHINE.sideGoal) beside the clear;
// winning without it is still winning. Its kinds: `{ kind: 'freeCaptives', count? }` (the spore sacs' captives freed,
// all or at least `count`), `{ kind: 'breakRoots' }` (no blight root left standing), `{ kind: 'withinMs', ms }` (won within
// `ms` on the mission's clock) and `{ kind: 'keepAlive', hpRatio, point? }` (won with the main base, or the player's
// starting outpost on `point`, never below `hpRatio` of its health). `{ kind: 'lossesAtMost', count }` (won with at most `count` of the player's soldiers lost) and
// `{ kind: 'allReinforcements' }` (a boss stage's sacs all broken when its reinforcements come). The match start rejects another kind and a goal
// its stage cannot judge (captives without sacs, roots without roots, a point the player does not hold). The new
// campaign's act 1 stages declare one each.
// A stage of the new campaign declares `act` (1, 2 or 3, the act it belongs to): its won result is recorded in the
// roster (Roster.recordClear: progress, sunshine, owned cards) and the result screen shows the sunshine it paid. Those
// stages are CAMPAIGN_ACT_STAGES below.
// The new campaign (재구성 초안 docs/campaign-stage-draft): act 1 in order, then act 2's three regions (a stage of
// act 2 also declares `region`, campaign-pace.js), then act 3. Which stage is open is computed from these
// declarations and the roster's cleared stages (src/ui/campaign-acts.js); a region with no stage here does not show.
// Every stage of it declares its story for the briefing and the result: `story.text` the story line that follows the
// stage before it, `story.brief` the mission line (the rules this stage teaches; the briefing only) and
// `story.captain` the commander's one-line tip, shown together (no dialogue to step through).
// `story.after` tells what happens after the win without assuming optional goals were met.
export const CAMPAIGN_REGIONS = Object.freeze([
    // `theme` is the map look of the region's stages (map-themes.js); a region without one keeps its map's own.
    {
        id: 'nut-forest',
        title: '견과 숲',
        blurb: '밤톨·도토리·땅콩·호두·코코넛이 합류해 숲길을 뚫고 단단히 지켜요.',
        theme: 'nut-forest',
    },
    {
        id: 'field-town',
        title: '밭 마을',
        blurb: '옥수수·팝콘·감자·참깨·메밀·고추가 합류해 전선을 넓히고 길을 열어요.',
        theme: 'field-town',
    },
    {
        id: 'wind-hill',
        title: '바람 언덕',
        blurb: '민들레씨·해바라기씨·목화솜·검은콩·찹쌀이 합류해 절벽과 하늘을 넘어요.',
        theme: 'wind-hill',
    },
]);
export const CAMPAIGN_ACT_STAGES = Object.freeze([
    {
        id: 'paddy-first-shot',
        act: 1,
        paceScale: 0.8,
        map: 'small-field',
        title: '첫 발사',
        story: {
            text: '변방 밭에 검은 가루가 묻은 쌀 병사들이 서 있다.',
            brief: '본진의 쌀 다섯 마리가 논에서 식량을 나른다. 앞마당에 쌀을 보내 전진 거점을 세우면 그곳에서도 식량을 모을 수 있다. 전진 대포로 적 본진을 공격한다.',
            captain: '앞마당 논에 쌀을 보내 거점을 세워요.',
            after: '전진 거점을 세운 끝에 변방의 적 본진을 무너뜨렸다.',
        },
        deck: ['rice'],
        enemyDeck: ['rice'],
        rewardCard: 'rice',
        enemyOutposts: [],
        seed: 200,
        blight: true,
        practice: {
            card: 'rice',
            cue: '쌀을 쏴서 깜부기 쌀 셋을 쓰러뜨려요',
            targets: [{ type: 'rice', x: 800, y: 3290, count: 3, columns: 3 }],
        },
        mission: { firstCapture: 'natural-1' },
        sideGoal: { kind: 'withinMs', ms: 300_000 },
    },
    {
        id: 'paddy-stained-beans',
        act: 1,
        map: 'small-field',
        title: '물든 콩밭',
        story: {
            text: '감염된 병사들이 대포를 돌리며 이웃 콩밭까지 덮쳐왔다.',
            brief: '본진과 전진 거점의 대포 사거리가 겹치는 곳에 쏘면 대포가 최대 3대까지 함께 발사한다. 포자 주머니를 부수면 묶여 있던 콩이 아군이 된다.',
            captain: '대포 사거리가 겹친 자리에 콩을 쏘면 함께 발사돼요.',
            after: '함께 발사한 포탄으로 적 본진을 부수며 합동 포격을 익혔다.',
            resultPreview: '갇힌 콩 {0}명 구하기',
        },
        deck: ['pea', 'rice'],
        enemyDeck: ['rice', 'millet'],
        rewardCard: 'pea',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 201,
        blight: true,
        practice: {
            card: 'pea',
            cue: '콩을 쏴서 깜부기 조 여덟을 한꺼번에 맞혀요',
            targets: [{ type: 'millet', x: 800, y: 3290, count: 8, columns: 4 }],
        },
        mission: {
            waves: [
                CampaignCatalog.attack(10_000, {
                    type: 'rice',
                    x: 1600,
                    y: 1500,
                    count: 12,
                    columns: 4,
                }),
            ],
        },
        sporeSacs: [{ x: 1200, y: 2200, captives: [{ type: 'pea', count: 12 }] }],
        sideGoal: { kind: 'freeCaptives', count: 12 },
    },
    {
        id: 'paddy-redbean-pass',
        act: 1,
        map: 'twin-gates',
        title: '팥죽 고개',
        story: {
            text: '고개 너머 해바라기씨 병사들이 멀리서 씨를 날려왔다.',
            brief: '팥은 조준점부터 적진 깊숙이 세 번 연달아 떨어지고, 병사는 적에게 뛰어올라 착지하며 충격을 준다. 해바라기씨는 사거리가 길지만 거의 움직이지 못한다. 팥을 가까이 떨어뜨려 덮치면 된다.',
            captain: '팥을 적 바로 앞에 쏘면 뛰어올라 진형을 무너뜨려요.',
            after: '팥의 돌격으로 고개를 뚫고 바람에 실린 가루를 쫓았다.',
        },
        deck: ['redbean', 'rice', 'pea'],
        enemyDeck: ['sunflower-seed', 'chestnut'],
        rewardCard: 'redbean',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        startingLaunchRangeLevel: 1,
        seed: 202,
        blight: true,
        practice: {
            card: 'redbean',
            cue: '팥을 해바라기씨 바로 앞에 쏴서 덮쳐요',
            targets: [{ type: 'sunflower-seed', x: 560, y: 3200, count: 2, columns: 2 }],
        },
        mission: {
            startingPremium: [0, CampaignCatalog.premiumFor('sunflower-seed') * STARTING_OIL_CARDS],
            waves: [
                CampaignCatalog.attack(1_000, {
                    type: 'sunflower-seed',
                    x: 480,
                    y: 1150,
                    count: 4,
                    columns: 4,
                    hold: true,
                }),
            ],
        },
        sideGoal: { kind: 'withinMs', ms: 240_000 },
    },
    {
        id: 'paddy-hold-the-line',
        act: 1,
        map: 'small-field',
        title: '논두렁 사수',
        story: {
            text: '적 본진이 검은 감자를 쏘아 거점 앞에 검은 대포를 키웠다.',
            brief: '조는 20명이 다섯 명씩 전방으로 네 번 나뉘어 떨어지며 걸음이 빠르다. 검은 대포는 부수거나 닳아 사라질 때까지 병력을 쏜다. 적의 목표는 30초마다 바뀌고 5초 전에 예고된다. 흩어진 병사는 작은 검은 안개의 속삭임에 넘어가 적이 되며, 안개는 맞으면 작아져 흩어진다. 본진과 서쪽 대포를 모두 120초간 지킨다.',
            captain: '과녁이 뜬 대포 앞에 병사를 모아 쏘고 검은 대포를 부숴요.',
            after: '흩어진 병사가 속삭임에 넘어갔지만 뭉쳐 버텨 안개를 흩었다.',
        },
        deck: ['millet', 'pea', 'redbean', 'rice'],
        enemyDeck: ['corn', 'rice'],
        rewardCard: 'millet',
        enemyOutposts: [],
        friendlyOutposts: ['west-1'],
        seed: 203,
        blight: true,
        enemyPacing: SCRIPTED_ONLY,
        practice: {
            card: 'millet',
            cue: '조를 옥수수 바로 옆에 쏴서 들이받아요',
            targets: [{ type: 'corn', x: 800, y: 3290, count: 2, columns: 2, spacing: 40 }],
        },
        mission: {
            surviveMs: 120_000,
            guard: CampaignCatalog.guard(['west-1', '서쪽 대포'], ['base', '본진']),
            // 검은 안개가 내릴 자리 앞에 아군 몇이 흩어져 서 있다: 혼자인 병사가 넘어가는 것을 한 번은 본다.
            formations: [
                { type: 'buckwheat', x: 700, y: 2400, count: 1, side: 0, hold: true },
                { type: 'buckwheat', x: 610, y: 2260, count: 1, side: 0, hold: true },
                { type: 'buckwheat', x: 790, y: 2260, count: 1, side: 0, hold: true },
            ],
            waves: [],
        },
        // The first black cannons: two as everywhere, but each fires less and less often, and the second comes later.
        // The first black fog.
        blackCannons: CampaignCatalog.blackCannons({
            startMs: [5_000, 15_000],
            everyMs: 13_000,
            volleys: [
                { type: 'rice', count: 7 },
                { type: 'corn', count: 5 },
            ],
            sites: [
                { x: 445, y: 1560, way: 'north' },
                { x: 1340, y: 2520, way: 'east' },
                { x: 850, y: 1880, way: 'north' },
                { x: 980, y: 2290, way: 'east' },
            ],
        }),
        // 검은 안개를 처음 만나는 자리: 체력과 속삭임 반경을 낮춘 작은 개체 하나.
        // 대포가 닿기 전에 첫 전향이 보이도록 속삭임이 짧다. 뿌리는 심지 않는다.
        fogArrivals: [
            CampaignCatalog.fogArrival(35_000, 700, 2300, {
                hp: 800,
                whisperRadius: 110,
                whisperDelayMs: 1000,
                maxRoots: 0,
            }),
        ],
        sideGoal: { kind: 'keepAlive', hpRatio: 0.5, point: 'west-1', name: '서쪽 대포' },
    },
    {
        id: 'nuts-thorn-watch',
        act: 2,
        region: 'nut-forest',
        map: 'twin-gates',
        title: '가시 초소',
        story: {
            text: '견과 숲 초입까지 검은 가루를 뒤집어쓴 적들이 들이닥쳤다.',
            brief: '적 대포가 아군 본진 가까이에 깜부기 병력을 쏘아 보낸다. 밤톨을 내려, 적이 다가오기 전에 가시로 막는다.',
            captain: '본진 앞에 밤톨을 먼저 내리면 가시를 쏘아 적을 막아요.',
            after: '밤톨이 쏜 가시로 적을 막고 숲 초입의 적 본진까지 부수었다.',
        },
        deck: ['chestnut', 'pea', 'redbean', 'rice'],
        enemyDeck: ['pea', 'acorn'],
        rewardCard: 'chestnut',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        startingLaunchRangeLevel: 1,
        seed: 204,
        blight: true,
        practice: {
            card: 'chestnut',
            cue: '밤톨을 쏴서 깜부기 콩 둘을 쓰러뜨려요',
            targets: [{ type: 'pea', x: 560, y: 3200, count: 2, columns: 2 }],
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('chestnut') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('acorn') * STARTING_OIL_CARDS,
            ],
        },
        sideGoal: { kind: 'lossesAtMost', count: 25 },
    },
    {
        id: 'nuts-whirling-path',
        act: 2,
        region: 'nut-forest',
        map: 'small-field',
        title: '빙글 숲길',
        story: {
            text: '좁은 숲길을 따라 감염된 병사들이 무리를 지어 밀려왔다.',
            brief: '도토리 포탄 한 발은 땅에 닿은 뒤 두 번 더 튕기며, 착탄할 때마다 한 명씩 내린다. 병사는 회전하며 주변 적을 연속 공격하고 마지막 타격에 밀어낸다. 좁은 길에 뭉친 적을 노린다.',
            captain: '뭉친 적 한가운데 도토리를 쏘면 회전하며 연속으로 때리고 마지막에 밀어내요.',
            after: '함께 회전하며 밀고 나간 도토리들이 숲길을 뚫어냈다.',
        },
        deck: ['acorn', 'chestnut', 'pea', 'rice', 'redbean'],
        enemyDeck: ['rice', 'millet'],
        rewardCard: 'acorn',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 205,
        blight: true,
        practice: {
            card: 'acorn',
            cue: '도토리를 쏴서 빽빽이 모인 깜부기 쌀 열둘을 쓸어요',
            targets: [{ type: 'rice', x: 800, y: 3290, count: 12, columns: 4 }],
        },
        mission: { startingPremium: [CampaignCatalog.premiumFor('acorn') * STARTING_OIL_CARDS, 0] },
        sideGoal: { kind: 'withinMs', ms: 240_000 },
    },
    {
        id: 'nuts-crack-the-gate',
        act: 2,
        paceScale: 0.8,
        region: 'nut-forest',
        map: 'artillery-basin',
        title: '거점 돌파',
        story: {
            text: '적들이 숲 곳곳에 세운 거점에서 계속 병력을 쏘아 보냈다.',
            brief: '땅콩은 적 병사를 공격하지 못하는 대신 건물만 노려 들이받고, 한 번의 피해가 일반 병종보다 훨씬 크다. 병사가 길을 막으면 다른 병종이 엄호해야 한다. 포자 주머니를 부수면 땅콩 포로 5명이 합류한다.',
            captain: '다른 병종이 앞길을 열고 땅콩은 건물에 쏘아 함께 뚫어요.',
            after: '적의 거점과 본진을 모두 무너뜨리며 포위망을 뚫어냈다.',
        },
        deck: ['peanut', 'acorn', 'chestnut', 'pea', 'rice'],
        enemyDeck: ['chestnut', 'rice'],
        rewardCard: 'peanut',
        // The first of them is the practice's building, standing in the opening view.
        enemyOutposts: [
            'basin-natural-1',
            'basin-natural-2',
            'basin-shoulder-2',
            'basin-edge-2',
            'basin-rim-2',
        ],
        friendlyOutposts: ['basin-oil-1'],
        seed: 208,
        blight: true,
        practice: {
            card: 'peanut',
            cue: '땅콩을 쏴서 깜부기가 차지한 거점을 부숴요',
            building: 'basin-natural-1',
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('acorn') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('chestnut') * STARTING_OIL_CARDS,
            ],
        },
        sporeSacs: [{ x: 1650, y: 3000, captives: [{ type: 'peanut', count: 5 }] }],
        sideGoal: { kind: 'freeCaptives', count: 5 },
    },
    {
        id: 'nuts-last-shell',
        act: 2,
        paceScale: 0.8,
        region: 'nut-forest',
        map: 'causeway-flats',
        title: '마지막 껍질',
        story: {
            text: '숲 안쪽 밭까지 검은 가루에 물들어 아군의 발목을 잡았다.',
            brief: '호두는 받는 피해가 25% 줄어 앞줄에서 오래 버티며 주변 적도 때린다. 감염 밭 위의 감염 병사는 빨라지고 단단해지며 체력을 회복한다. 가운데 뿌리를 부수면 밭이 사라진다. 감염 밭 정화는 선택 목표이며, 적 본진을 부수면 승리한다.',
            captain: '튼튼한 호두를 앞세우고 뿌리를 부숴 감염 밭을 없애요.',
            after: '호두가 버티고 아군이 곁을 채워 숲 깊은 본진을 부수었다.',
        },
        deck: ['walnut', 'chestnut', 'peanut', 'pea', 'rice', 'redbean'],
        enemyDeck: ['rice', 'buckwheat'],
        rewardCard: 'walnut',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 206,
        blight: true,
        practice: {
            card: 'walnut',
            cue: '단단한 호두를 메밀 앞에 내려 가시를 받아내요',
            targets: [{ type: 'buckwheat', x: 811, y: 3559, count: 3, columns: 3 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('chestnut') * STARTING_OIL_CARDS, 0],
        },
        blightRoots: [{ x: 1020, y: 1840 }],
        sideGoal: { kind: 'breakRoots' },
    },
    {
        id: 'nuts-rolling-hollow',
        act: 2,
        region: 'nut-forest',
        map: 'twin-gates',
        title: '굴러가는 골짜기',
        story: {
            text: '가파른 골짜기 길을 따라 감염된 적들이 줄지어 내려왔다.',
            brief: '코코넛은 착지하자마자 빠르게 굴러 닿는 적을 쳐서 날려 보낸다. 멈춰서 싸우지 않고, 가벼운 적일수록 멀리 날아간다.',
            captain: '줄지은 적 방향으로 코코넛을 쏘면 굴러가며 날려 보내요.',
            after: '골짜기 병력을 뚫고 수박 영웅이 있는 숲 중심에 닿았다.',
        },
        deck: ['coconut', 'walnut', 'chestnut', 'peanut', 'pea', 'redbean'],
        enemyDeck: ['rice', 'millet'],
        rewardCard: 'coconut',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        startingLaunchRangeLevel: 1,
        seed: 207,
        blight: true,
        practice: {
            card: 'coconut',
            cue: '코코넛을 굴려서 길게 늘어선 깜부기 쌀을 밀어내요',
            targets: [{ type: 'rice', x: 560, y: 3200, count: 12, columns: 12, spacing: 40 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('coconut') * STARTING_OIL_CARDS, 0],
        },
        sideGoal: { kind: 'withinMs', ms: 300_000 },
    },
    {
        id: 'nuts-watermelon-warden',
        act: 2,
        region: 'nut-forest',
        map: 'small-field',
        title: '수박 숲지기',
        story: {
            text: '홀로 가루를 막던 수박 영웅마저 감염되어 숲길을 가로막았다.',
            brief: '5레벨 영웅 수박은 아군 병사 30명을 쓰러뜨리면 각성한다. 75초 안에 검은 포자 주머니 세 개를 부술 때마다 지원군이 온다. 영웅은 곁에 병사가 모여야 전진하고, 아군 대포 사거리에는 병사가 앞설 때만 들어온다. 체력이 낮아지면 물러나 회복한 뒤 다시 전진한다. 적 본진을 부수면 승리한다.',
            captain: '병력을 아끼며 75초 안에 포자 주머니 셋을 노려 보세요.',
            after: '적 본진이 무너지자 감염을 이겨낸 수박 영웅은 속삭임에 맞서는 법을 깨달았다.',
        },
        // The hero the stage frees is not lent beforehand: the guardian is its own lesson.
        deck: ['redbean', 'chestnut', 'walnut', 'peanut', 'pea', 'rice'],
        enemyDeck: ['watermelon', 'rice', 'chestnut', 'acorn', 'walnut'],
        rewardCard: 'watermelon',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 209,
        blight: true,
        boss: {
            type: 'watermelon',
            level: 5,
            x: 1900,
            y: 1300,
            heroAi: BOSS_HERO_AI,
            advance: BOSS_ADVANCE,
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('chestnut') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('acorn') * STARTING_OIL_CARDS,
            ],
            waves: [
                CampaignCatalog.attack(1_000, {
                    type: 'rice',
                    x: 1900,
                    y: 1400,
                    count: 4,
                    columns: 4,
                    hold: true,
                }),
            ],
        },
        // Three sacs on the way; the ones broken when the reinforcements come each bring redbeans and chestnuts.
        sporeReinforceMs: 75_000,
        sporeSacs: [
            { x: 1100, y: 2150, captives: [], reinforce: CampaignCatalog.sacHelp(1100, 2150) },
            { x: 1900, y: 2400, captives: [], reinforce: CampaignCatalog.sacHelp(1900, 2400) },
            { x: 1500, y: 1250, captives: [], reinforce: CampaignCatalog.sacHelp(1500, 1250) },
        ],
        sideGoal: { kind: 'allReinforcements' },
    },
    {
        id: 'fields-kernel-rain',
        act: 2,
        paceScale: 0.7,
        region: 'field-town',
        map: 'artillery-basin',
        title: '알맹이 비',
        story: {
            text: '밭 마을 낮은 분지에 검은 가루를 뒤집어쓴 무리가 진을 쳤다.',
            brief: '옥수수는 고각 포탄 세 발로 전방에 나뉘어 떨어진다. 병사는 착지한 뒤 알을 던져 0.5초 뒤 폭발시킨다. 폭발은 뭉친 적을 한꺼번에 맞히며, 공중의 적에게도 닿는다.',
            captain: '앞에서 버틸 병력을 먼저 세우고 옥수수를 함께 쏘아 올려요.',
            after: '분지의 적진을 쓸어버리고 마을 안쪽 길목까지 들어섰다.',
        },
        deck: ['corn', 'pea', 'redbean', 'rice'],
        enemyDeck: ['pea', 'rice'],
        rewardCard: 'corn',
        enemyOutposts: ['basin-natural-2'],
        friendlyOutposts: ['basin-oil-1'],
        seed: 210,
        blight: true,
        practice: {
            card: 'corn',
            cue: '옥수수를 쏴서 뭉친 깜부기 콩 셋을 한꺼번에 맞혀요',
            targets: [{ type: 'pea', x: 820, y: 3470, count: 3, columns: 3, spacing: 40 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('corn') * STARTING_OIL_CARDS, 0],
            // The low floor of the basin: a tight clump the player's shells can reach over the rim.
            waves: [
                CampaignCatalog.attack(1_000, {
                    type: 'pea',
                    x: 1800,
                    y: 2300,
                    count: 6,
                    columns: 3,
                    hold: true,
                }),
            ],
        },
        sideGoal: { kind: 'withinMs', ms: 270_000 },
    },
    {
        id: 'fields-pop-the-line',
        act: 2,
        region: 'field-town',
        map: 'small-field',
        title: '팡! 하고 빈틈',
        story: {
            text: '길목을 내준 적들이 촘촘하게 대열을 짜서 앞을 가로막았다.',
            brief: '팝콘 포탄은 공중에서 다섯 발로 분열한다. 병사는 한 번 터지면 사라지는 대신, 자폭 반경 안의 지상 적을 모두 같은 힘으로 날려 보내 촘촘한 전열에 구멍을 낸다.',
            captain: '팝콘으로 촘촘한 전열에 틈을 낸 뒤 바로 후속 병력을 쏘세요.',
            after: '굳게 닫힌 방어선에 틈을 내며 마을 중심부로 파고들었다.',
        },
        deck: ['popcorn', 'corn', 'pea', 'redbean', 'rice'],
        enemyDeck: ['pea', 'millet'],
        rewardCard: 'popcorn',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 211,
        blight: true,
        practice: {
            card: 'popcorn',
            cue: '팝콘을 터뜨려서 촘촘한 깜부기 콩 여섯을 쓰러뜨려요',
            targets: [{ type: 'pea', x: 800, y: 3290, count: 6, columns: 3, spacing: 36 }],
        },
        mission: { startingPremium: [CampaignCatalog.premiumFor('corn') * STARTING_OIL_CARDS, 0] },
        sideGoal: { kind: 'keepAlive', hpRatio: 0.75 },
    },
    {
        id: 'fields-forward-battery',
        act: 2,
        paceScale: 0.6,
        region: 'field-town',
        map: 'artillery-basin',
        title: '한 발 더 앞으로',
        story: {
            text: '후퇴한 적들이 대포조차 닿지 않는 높은 고지에 거점을 세웠다.',
            brief: '감자는 착지한 자리에 파고들어 5초 뒤 전진 대포가 된다. 전진 대포는 체력이 서서히 줄어 약 15초 뒤 사라지고, 뿌리내리는 동안 쓰러지면 생기지 않는다. 먼 거점을 전진 대포로 노린다.',
            captain: '감자를 적진 근처에 쏘아 임시 대포로 고지 거점을 노려요.',
            after: '임시 포격으로 고지 거점을 무너뜨리고 마을 일대를 장악했다.',
        },
        deck: ['potato', 'popcorn', 'corn', 'pea', 'redbean', 'rice'],
        enemyDeck: ['chestnut', 'rice'],
        rewardCard: 'potato',
        // The far rim's outposts are the stage's point: the shells reach them from a forward cannon.
        enemyOutposts: ['basin-rim-2', 'basin-edge-2', 'basin-natural-2'],
        friendlyOutposts: ['basin-oil-1'],
        seed: 212,
        blight: true,
        practice: {
            card: 'potato',
            cue: '감자를 쏴서 빈터에 전진 대포를 세워요',
            forwardCannon: true,
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('potato') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('chestnut') * STARTING_OIL_CARDS,
            ],
        },
        sideGoal: { kind: 'withinMs', ms: 360_000 },
    },
    {
        id: 'fields-sesame-crew',
        act: 2,
        region: 'field-town',
        map: 'standard',
        title: '깨알 공사대',
        story: {
            text: '넓은 전선을 잇기 위해 빈 거점 자리에 대포를 세운다.',
            brief: '참깨는 거점을 두 배 빠르게 짓고 건설 중 받는 피해가 4분의 1로 줄지만 싸우지 못한다. 포자 주머니를 부수면 참깨 30명이 합류한다.',
            captain: '싸우지 못하는 참깨는 안전하게 빈 거점 자리에 쏘아 주세요.',
            after: '새 거점을 빠르게 세운 힘으로 마을 적 본진을 부수었다.',
        },
        deck: ['sesame', 'potato', 'corn', 'pea', 'redbean', 'rice'],
        enemyDeck: ['rice', 'buckwheat'],
        rewardCard: 'sesame',
        enemyOutposts: ['natural-2'],
        seed: 213,
        blight: true,
        practice: {
            card: 'sesame',
            cue: '참깨를 빈 거점 주변에 내려 첫 거점을 지어요',
            built: 'natural-1',
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('potato') * STARTING_OIL_CARDS, 0],
        },
        sporeSacs: [{ x: 1500, y: 3000, captives: [{ type: 'sesame', count: 30 }] }],
        sideGoal: { kind: 'freeCaptives', count: 30 },
    },
    {
        id: 'fields-triangle-volley',
        act: 2,
        region: 'field-town',
        map: 'small-field',
        title: '세모 탄막',
        story: {
            text: '전선을 잃은 적들이 거점을 되찾으려 파상공세를 펼쳤다.',
            brief: '메밀은 20명이 가로 일자 진형으로 착지해 가까운 적에게 0.5초마다 씨앗을 던진다. 원거리 병종 중 사거리가 가장 짧고 몸이 약하다. 적 본진은 30초마다 쌀과 조를 번갈아 쏘고, 검은 대포도 병력을 계속 쏜다. 적의 목표는 30초마다 바뀐다. 대포 세 곳을 모두 150초간 지킨다.',
            captain: '과녁이 뜬 대포에 앞줄을 세우고 그 뒤에 메밀을 쏘아요.',
            after: '앞줄과 메밀이 서로 곁을 지키며 대포 세 곳을 모두 지켜냈다.',
        },
        deck: ['buckwheat', 'sesame', 'corn', 'pea', 'redbean', 'rice'],
        enemyDeck: ['rice', 'millet'],
        rewardCard: 'buckwheat',
        enemyOutposts: [],
        friendlyOutposts: ['west-1', 'natural-1'],
        seed: 214,
        blight: true,
        enemyPacing: SCRIPTED_ONLY,
        practice: {
            card: 'buckwheat',
            cue: '메밀을 콩 뒤에서 쏴서 깜부기 쌀 여섯을 쓰러뜨려요',
            targets: [{ type: 'rice', x: 800, y: 3290, count: 6, columns: 3 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('corn') * STARTING_OIL_CARDS, 0],
            surviveMs: 150_000,
            guard: CampaignCatalog.guard(
                ['west-1', '서쪽 대포'],
                ['natural-1', '앞마당 대포'],
                ['base', '본진'],
            ),
            // A wave every 30 s, rice and millet in turn, from the low ground north of the guarded hill.
            waves: [
                CampaignCatalog.attack(30_000, {
                    type: 'rice',
                    x: 590,
                    y: 1490,
                    count: 12,
                    columns: 4,
                }),
                CampaignCatalog.attack(60_000, {
                    type: 'millet',
                    x: 910,
                    y: 1930,
                    count: 8,
                    columns: 4,
                }),
                CampaignCatalog.attack(90_000, {
                    type: 'rice',
                    x: 340,
                    y: 1500,
                    count: 12,
                    columns: 4,
                }),
                CampaignCatalog.attack(120_000, {
                    type: 'millet',
                    x: 590,
                    y: 1490,
                    count: 8,
                    columns: 4,
                }),
            ],
        },
        blackCannons: CampaignCatalog.blackCannons({
            volleys: [
                { type: 'rice', count: 8 },
                { type: 'millet', count: 8 },
            ],
            sites: SMALL_FIELD_CANNON_SITES,
        }),
        sideGoal: { kind: 'keepAlive', hpRatio: 0.5, point: 'west-1', name: '서쪽 대포' },
    },
    {
        id: 'fields-burn-a-road',
        act: 2,
        region: 'field-town',
        map: 'causeway-flats',
        title: '부채꼴 불길',
        story: {
            text: '본진으로 향하는 두 갈래 길목에 감염 밭이 깔려 있다.',
            brief: '고추는 멈춰 서서 앞으로 뻗는 좁은 부채꼴(30°) 불을 1초 뿜고 1초 쉬며 범위 안의 적을 모두 태운다. 감염 밭 위의 감염 병사는 빨라지고 단단해지며 체력을 회복한다. 밭은 가운데 뿌리를 부숴야 사라진다. 길 두 곳의 감염 밭 정화는 선택 목표이며, 적 본진을 무너뜨리면 승리한다.',
            captain: '고추의 불길로 몰려온 적을 태우고 뿌리부터 부수세요.',
            after: '짙은 오염이 깔린 길목을 돌파해 마을의 적 본진을 무너뜨렸다.',
        },
        deck: ['chili', 'pea', 'buckwheat', 'sesame', 'potato', 'redbean', 'rice'],
        enemyDeck: ['rice', 'millet'],
        rewardCard: 'chili',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 215,
        blight: true,
        practice: {
            card: 'chili',
            cue: '고추를 내려 좁은 부채꼴 불로 깜부기 쌀 여섯을 태워요',
            targets: [{ type: 'rice', x: 811, y: 3559, count: 6, columns: 3 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('potato') * STARTING_OIL_CARDS, 0],
            // A crowd of rice stands before each root: what one flame burns together.
            waves: [
                CampaignCatalog.attack(
                    1_000,
                    { type: 'rice', x: 1050, y: 2190, count: 12, columns: 4, hold: true },
                    { type: 'rice', x: 2210, y: 3300, count: 12, columns: 3, hold: true },
                ),
            ],
        },
        // One on each causeway road, both outside the opening view.
        blightRoots: [
            { x: 1050, y: 2100 },
            { x: 2300, y: 3300 },
        ],
        sideGoal: { kind: 'breakRoots' },
    },
    {
        id: 'fields-banana-bend',
        act: 2,
        region: 'field-town',
        map: 'small-field',
        title: '돌아오는 칼날',
        story: {
            text: '마을을 지키던 바나나 영웅마저 감염되어 부메랑을 휘둘렀다.',
            brief: '5레벨 영웅 바나나는 기본 공격 4번마다 오가는 부메랑을 던진다. 75초 안에 검은 포자 주머니 세 개를 부술 때마다 지원군이 온다. 영웅은 곁에 병사가 모여야 전진하고, 아군 대포 사거리에는 병사가 앞설 때만 들어온다. 체력이 낮아지면 물러나 회복한 뒤 다시 전진한다. 적 본진을 부수면 승리한다.',
            captain: '부메랑에 쓸리지 않게 거리를 두고 쏘아 주머니를 노려요.',
            after: '적 본진이 무너지자 정신을 차린 바나나 영웅이 부메랑을 쥐고 아군 곁에 섰다.',
        },
        deck: ['redbean', 'pea', 'buckwheat', 'corn', 'sesame', 'chili'],
        enemyDeck: ['banana', 'rice', 'buckwheat', 'corn', 'popcorn'],
        rewardCard: 'banana',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 216,
        blight: true,
        boss: {
            type: 'banana',
            level: 5,
            x: 1900,
            y: 1300,
            heroAi: BOSS_HERO_AI,
            advance: BOSS_ADVANCE,
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('chili') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('corn') * STARTING_OIL_CARDS,
            ],
            waves: [
                CampaignCatalog.attack(1_000, {
                    type: 'rice',
                    x: 1900,
                    y: 1400,
                    count: 4,
                    columns: 4,
                    hold: true,
                }),
            ],
        },
        // Redbeans 100 and buckwheat 20 in all, in three helps; the sacs broken when they come bring theirs.
        sporeReinforceMs: 75_000,
        sporeSacs: [
            { x: 1100, y: 2150, captives: [], reinforce: CampaignCatalog.bananaHelp(1100, 2150) },
            { x: 1900, y: 2400, captives: [], reinforce: CampaignCatalog.bananaHelp(1900, 2400) },
            { x: 1500, y: 1250, captives: [], reinforce: CampaignCatalog.bananaHelp(1500, 1250) },
        ],
        sideGoal: { kind: 'allReinforcements' },
    },
    {
        id: 'winds-over-the-wall',
        act: 2,
        region: 'wind-hill',
        map: 'wind-ravines',
        title: '벽 너머 한 줌',
        story: {
            text: '가파른 절벽 위에 자리 잡은 적들이 언덕 길을 막았다.',
            brief: '민들레씨는 포탄이 공중에서 열리면 날아가 벽과 절벽, 건물을 넘고 적이 사거리에 들어오면 내려앉아 싸운다. 감염 밭 위의 감염 병사는 빨라지고 단단해지며 체력을 회복한다. 밭은 가운데 뿌리를 부숴야 없어진다. 밭 정화는 선택 목표이며, 절벽 너머 적 본진을 부수면 승리한다.',
            captain: '절벽을 넘는 민들레씨를 날려 뿌리와 본진을 공략해요.',
            after: '절벽 너머 방어선을 허물고 언덕 중턱의 적 본진까지 부수었다.',
        },
        deck: ['dandelion', 'redbean', 'pea', 'rice'],
        enemyDeck: ['rice', 'pea'],
        rewardCard: 'dandelion',
        enemyOutposts: ['ravine-2'],
        friendlyOutposts: ['ravine-1'],
        seed: 217,
        blight: true,
        // The target stands just north of the middle wall, in reach of the forward cannon south of it.
        practice: {
            card: 'dandelion',
            cue: '민들레씨를 쏴서 절벽 너머 깜부기 쌀 넷을 쓰러뜨려요',
            targets: [{ type: 'rice', x: 1500, y: 2080, count: 4, columns: 2, spacing: 40 }],
        },
        mission: {},
        blightRoots: [{ x: 2000, y: 1700 }],
        sideGoal: { kind: 'breakRoots' },
    },
    {
        id: 'winds-sky-watch',
        act: 2,
        region: 'wind-hill',
        map: 'small-field',
        title: '하늘을 지켜라',
        story: {
            text: '빼앗긴 언덕을 되찾으려 검은 대포가 하늘로 병력을 쏘아 올렸다.',
            brief: '해바라기씨는 적 투입탄과 공중 적부터 쏘고, 공중에 적이 없으면 지상을 쏜다. 검은 대포는 부수거나 닳아 사라질 때까지 민들레씨와 쌀을 쏜다. 적의 목표는 30초마다 바뀐다. 대포 세 곳을 모두 150초간 지킨다.',
            captain: '과녁이 뜬 대포에 해바라기씨를 먼저 세워 공중을 막아요.',
            after: '하늘에서 쏟아지는 공세를 모두 꺾고 대포 세 곳을 지켜냈다.',
        },
        deck: ['sunflower-seed', 'pea', 'dandelion', 'redbean', 'rice'],
        enemyDeck: ['dandelion', 'rice'],
        rewardCard: 'sunflower-seed',
        enemyOutposts: [],
        friendlyOutposts: ['west-1', 'natural-1'],
        seed: 218,
        blight: true,
        enemyPacing: SCRIPTED_ONLY,
        practice: {
            card: 'sunflower-seed',
            cue: '해바라기씨를 쏴서 깜부기 쌀 둘을 연달아 쓰러뜨려요',
            targets: [{ type: 'rice', x: 800, y: 3290, count: 2, columns: 2 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('sunflower-seed') * STARTING_OIL_CARDS, 0],
            surviveMs: 150_000,
            guard: CampaignCatalog.guard(
                ['west-1', '서쪽 대포'],
                ['natural-1', '앞마당 대포'],
                ['base', '본진'],
            ),
            waves: [],
        },
        // Mostly flying soldiers: the anti-air lesson.
        blackCannons: CampaignCatalog.blackCannons({
            volleys: [
                { type: 'dandelion', count: 6 },
                { type: 'rice', count: 8 },
                { type: 'dandelion', count: 8 },
            ],
            sites: SMALL_FIELD_CANNON_SITES,
        }),
        sideGoal: { kind: 'keepAlive', hpRatio: 0.5, point: 'west-1', name: '서쪽 대포' },
    },
    {
        id: 'winds-linked-lightning',
        act: 2,
        paceScale: 0.9,
        region: 'wind-hill',
        map: 'kings-hill',
        title: '이어지는 번개',
        story: {
            text: '하늘길이 막히자 적들이 지상과 공중 병력을 동시에 내보냈다.',
            brief: '목화솜의 번개는 가까운 적으로 튀어 4명까지 이어져 1초 동안 감전시키고 1초 쉰다. 공중 적에게도 닿는다. 몸이 약해, 쓰러지면 번개가 끊긴다.',
            captain: '수비 병력 뒤에 목화솜을 쏘아 서로 곁을 지키며 싸워요.',
            after: '지상과 공중의 협공을 뚫고 언덕 너머의 넓은 능선에 올라섰다.',
        },
        deck: ['cotton', 'sunflower-seed', 'pea', 'dandelion', 'redbean', 'rice'],
        enemyDeck: ['rice', 'dandelion'],
        rewardCard: 'cotton',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 219,
        blight: true,
        practice: {
            card: 'cotton',
            cue: '목화솜을 쏴서 흩어진 깜부기 쌀 넷을 번개로 이어 쓰러뜨려요',
            targets: [{ type: 'rice', x: 770, y: 3410, count: 4, columns: 4, spacing: 60 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('cotton') * STARTING_OIL_CARDS, 0],
        },
        sideGoal: { kind: 'withinMs', ms: 300_000 },
    },
    {
        id: 'winds-cannon-relay',
        act: 2,
        region: 'wind-hill',
        map: 'artillery-basin',
        title: '대포 징검다리',
        story: {
            text: '능선 끝 적 본진이 너무 멀어 기존 대포로는 닿지 않는다.',
            brief: '검은콩은 전방으로 세 발을 나누어 쏜다. 병사는 단독 전투력은 약하지만, 적에게 떨어져 2.5초 싸운 뒤 앞쪽 아군 대포를 타고 다시 적 쪽으로 날아간다. 이때는 비용도 재장전 시간도 들지 않는다.',
            captain: '이어진 아군 대포를 타고 다시 날아가는 검은콩을 쏘아 보내요.',
            after: '대포를 징검다리 삼아 이어진 공격으로 적 본진을 부수었다.',
        },
        deck: ['black-bean', 'cotton', 'sunflower-seed', 'pea', 'redbean', 'rice'],
        enemyDeck: ['rice', 'millet'],
        rewardCard: 'black-bean',
        enemyOutposts: ['basin-natural-2'],
        // Two forward outposts of the player's: the black beans ride from one to the next.
        friendlyOutposts: ['basin-oil-1', 'basin-shoulder-1'],
        seed: 220,
        blight: true,
        practice: {
            card: 'black-bean',
            cue: '검은콩을 쏴서 깜부기 쌀 넷을 쓰러뜨려요',
            targets: [{ type: 'rice', x: 820, y: 3470, count: 4, columns: 2, spacing: 40 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('black-bean') * STARTING_OIL_CARDS, 0],
        },
        sideGoal: { kind: 'withinMs', ms: 300_000 },
    },
    {
        id: 'winds-silence-the-muzzle',
        act: 2,
        paceScale: 0.5,
        region: 'wind-hill',
        map: 'artillery-basin',
        title: '입 다물 대포',
        story: {
            text: '본진을 감싼 적의 대포 거점들이 쉴 새 없이 포탄을 퍼부었다.',
            brief: '찹쌀은 좌우로 나누어 투입된다. 병사는 적 건물로 달려가 완공된 거점의 포구에 붙으면 그 거점의 발사와 포탑을 1초 멈춘다. 붙은 병사는 5초 뒤 다시 붙을 수 있다.',
            captain: '대포 입구에 찹쌀을 붙여 발사가 멈춘 틈에 병력을 투입해요.',
            after: '찹쌀이 대포를 묶고 아군이 함께 들이쳐 본진을 무너뜨렸다.',
        },
        deck: ['sticky-rice', 'black-bean', 'cotton', 'sunflower-seed', 'redbean', 'pea', 'rice'],
        enemyDeck: ['black-bean', 'rice'],
        rewardCard: 'sticky-rice',
        // The first is the practice's: a finished outpost in the opening view, whose muzzle the rice holds.
        enemyOutposts: ['basin-natural-1', 'basin-natural-2', 'basin-shoulder-2'],
        friendlyOutposts: ['basin-oil-1'],
        seed: 221,
        blight: true,
        practice: {
            card: 'sticky-rice',
            cue: '찹쌀을 쏴서 적 거점의 포구에 붙여요',
            clamp: 'basin-natural-1',
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('black-bean') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('black-bean') * STARTING_OIL_CARDS,
            ],
        },
        sideGoal: { kind: 'keepAlive', hpRatio: 0.75 },
    },
    {
        id: 'winds-grape-crown',
        act: 2,
        region: 'wind-hill',
        map: 'small-field',
        title: '보랏빛 왕관',
        story: {
            text: '꼭대기를 지키던 포도 영웅마저 감염되어 곡사탄을 날려댔다.',
            brief: '5레벨 영웅 포도는 4회 공격마다 표적의 앞·가운데·뒤에 곡사탄을 날린다. 75초 안에 검은 포자 주머니 세 개를 부술 때마다 지원군이 온다. 영웅은 곁에 병사가 모여야 전진하고, 아군 대포 사거리에는 병사가 앞설 때만 들어온다. 체력이 낮아지면 물러나 회복한 뒤 다시 전진한다. 적 본진을 부수면 승리한다.',
            captain: '곡사탄을 피해 병력을 넓게 흩어 쏘며 주머니 셋을 부숴요.',
            after: '적 본진이 무너지자 깊은 감염에서 깨어난 포도 영웅이 언덕을 내려와 합류했다.',
        },
        deck: ['redbean', 'sunflower-seed', 'cotton', 'sticky-rice', 'pea', 'rice'],
        enemyDeck: ['grape', 'rice', 'dandelion', 'cotton', 'black-bean'],
        rewardCard: 'grape',
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 222,
        blight: true,
        boss: {
            type: 'grape',
            level: 5,
            x: 1900,
            y: 1300,
            heroAi: BOSS_HERO_AI,
            advance: BOSS_ADVANCE,
        },
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('sunflower-seed') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('cotton') * STARTING_OIL_CARDS,
            ],
            waves: [
                CampaignCatalog.attack(1_000, {
                    type: 'rice',
                    x: 1900,
                    y: 1400,
                    count: 4,
                    columns: 4,
                    hold: true,
                }),
            ],
        },
        // Redbeans 99 and sunflower seeds 9 in all, in three helps.
        sporeReinforceMs: 75_000,
        sporeSacs: [
            { x: 1100, y: 2150, captives: [], reinforce: CampaignCatalog.grapeHelp(1100, 2150) },
            { x: 1900, y: 2400, captives: [], reinforce: CampaignCatalog.grapeHelp(1900, 2400) },
            { x: 1500, y: 1250, captives: [], reinforce: CampaignCatalog.grapeHelp(1500, 1250) },
        ],
        sideGoal: { kind: 'allReinforcements' },
    },
    {
        id: 'interlude-fallen-captain',
        act: 3,
        theme: 'black-granary',
        map: 'small-field',
        title: '검은 장막',
        story: {
            text: '어두운 골짜기에서 검은 가루가 뭉쳐 거대한 안개가 되었다.',
            brief: '검은 대포가 쌀·조·민들레씨를 계속 쏘고, 적의 목표는 30초마다 바뀐다. 검은 안개는 곁에 동료가 없는 병사를 적으로 만들며 영웅은 넘어가지 않는다. 안개가 심은 뿌리의 감염 밭 위에서 감염 병사는 빨라지고 단단해지며 체력을 회복한다. 뿌리를 부수면 밭이 사라진다. 대포 세 곳을 모두 100초간 지키면 승리한다.',
            captain: '과녁이 뜬 대포를 먼저 막고, 안개를 흩으면 속삭임이 멎어요.',
            after: '대포 세 곳이 버텨내자 검은 가루가 씨앗 창고를 향해 움직였다.',
        },
        deck: ['watermelon', 'pea', 'redbean', 'sunflower-seed', 'cotton', 'sesame', 'rice'],
        enemyDeck: ['rice', 'millet', 'dandelion'],
        enemyOutposts: [],
        friendlyOutposts: ['west-1', 'natural-1'],
        seed: 223,
        blight: true,
        enemyPacing: SCRIPTED_ONLY,
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('sunflower-seed') * STARTING_OIL_CARDS, 0],
            surviveMs: 100_000,
            guard: CampaignCatalog.guard(
                ['west-1', '서쪽 대포'],
                ['natural-1', '앞마당 대포'],
                ['base', '본진'],
            ),
            waves: [],
        },
        blackCannons: CampaignCatalog.blackCannons({
            volleys: [
                { type: 'rice', count: 8 },
                { type: 'millet', count: 8 },
                { type: 'dandelion', count: 6 },
            ],
            sites: SMALL_FIELD_CANNON_SITES,
        }),
        // 검은 안개: 흩어 버리면 속삭임이 멎는다. 판은 버티면 이긴다.
        fogArrivals: [CampaignCatalog.fogArrival(10_000, 910, 1930, { hp: FOG_HP.veil })],
        sideGoal: { kind: 'keepAlive', hpRatio: 0.5, point: 'west-1', name: '서쪽 대포' },
    },
    {
        id: 'granary-find-the-captain',
        act: 3,
        theme: 'black-granary',
        map: 'twin-gates',
        title: '두 갈래 관문',
        story: {
            text: '검은 안개가 씨 뿌리는 날을 노리고 창고 가는 관문을 막았다.',
            brief: '갈림길의 포자 주머니 세 개를 부수면 땅콩, 검은콩, 호두 포로가 각각 합류한다. 북서 관문에서 내려오는 검은 안개는 곁에 동료가 없는 병사를 적으로 만든다. 적은 두 관문을 나누어 지킨다.',
            captain: '안개를 흩으며 관문을 돌파해 적 본진을 부숴요.',
            after: '창고를 덮으려는 깜부기의 정체가 바로 이 검은 안개였다.',
        },
        deck: ['banana', 'peanut', 'black-bean', 'walnut', 'chestnut', 'redbean', 'sesame', 'rice'],
        enemyDeck: ['chestnut', 'pea', 'rice'],
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        startingLaunchRangeLevel: 1,
        seed: 224,
        blight: true,
        mission: {
            startingPremium: [
                CampaignCatalog.premiumFor('black-bean') * STARTING_OIL_CARDS,
                CampaignCatalog.premiumFor('chestnut') * STARTING_OIL_CARDS,
            ],
            // The guards stand at the two gates, apart.
            formations: [
                { type: 'rice', x: 480, y: 1150, count: 4, columns: 4 },
                { type: 'pea', x: 3320, y: 3050, count: 4, columns: 4 },
                // 검은 안개는 북서 관문에서 걸어 내려온다.
                { type: 'black-fog', x: 520, y: 1500, count: 1, hp: FOG_HP.gates },
            ],
        },
        // Three sacs at the forks, each holding a different help.
        sporeSacs: [
            { x: 700, y: 2200, captives: [{ type: 'peanut', count: 8 }] },
            { x: 1700, y: 3000, captives: [{ type: 'black-bean', count: 8 }] },
            { x: 2450, y: 3150, captives: [{ type: 'walnut', count: 8 }] },
        ],
        sideGoal: { kind: 'freeCaptives', count: 24 },
    },
    {
        id: 'granary-black-fields',
        act: 3,
        theme: 'black-granary',
        map: 'causeway-flats',
        title: '불꽃 방어선',
        story: {
            text: '창고로 향하는 길목까지 검은 안개가 짙게 밀려왔다.',
            brief: '처음부터 배치된 고추와 함께 검은 대포의 병력을 막는다. 적의 목표는 30초마다 바뀐다. 검은 안개 근처의 홀로 된 병사는 적이 되며, 안개가 심은 뿌리의 감염 밭 위에서 감염 병사는 빨라지고 단단해지며 체력을 회복한다. 대포 세 곳을 모두 180초간 지키면 승리한다.',
            captain: '과녁이 뜬 대포 앞에 병사를 모으고 검은 대포를 부숴요.',
            after: '대포 세 곳이 길목을 막자 가루가 병력을 버리고 창고로 갔다.',
        },
        deck: ['grape', 'chili', 'walnut', 'sesame', 'sunflower-seed', 'cotton', 'redbean', 'rice'],
        enemyDeck: ['rice', 'millet', 'dandelion'],
        enemyOutposts: [],
        friendlyOutposts: ['west-head-1', 'natural-1'],
        seed: 225,
        blight: true,
        enemyPacing: SCRIPTED_ONLY,
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('chili') * STARTING_OIL_CARDS, 0],
            surviveMs: 180_000,
            guard: CampaignCatalog.guard(
                ['west-head-1', '길목 대포'],
                ['natural-1', '앞마당 대포'],
                ['base', '본진'],
            ),
            // Six chili soldiers keep their post by the front outpost from the start: they burn what comes into reach
            // and leave the roots ahead to the player.
            formations: [
                { type: 'chili', x: 960, y: 2150, count: 6, columns: 3, side: 0, hold: true },
            ],
            waves: [],
        },
        // One root on each road to the front outpost, beyond its tower's reach: only the player's troops and shells
        // break them.
        blightRoots: [
            { x: 480, y: 1700 },
            { x: 1450, y: 2400 },
        ],
        blackCannons: CampaignCatalog.blackCannons({
            volleys: [
                { type: 'rice', count: 8 },
                { type: 'millet', count: 8 },
                { type: 'dandelion', count: 6 },
            ],
            sites: [
                { x: 920, y: 1580, way: 'north' },
                { x: 1630, y: 3145, way: 'east' },
                { x: 355, y: 1590, way: 'north' },
                { x: 1455, y: 2075, way: 'north' },
            ],
        }),
        fogArrivals: [CampaignCatalog.fogArrival(45_000, 1100, 1500, { hp: FOG_HP.line })],
        sideGoal: { kind: 'breakRoots' },
    },
    {
        id: 'granary-black-ear',
        act: 3,
        paceScale: 0.8,
        theme: 'black-granary',
        map: 'kings-hill',
        title: '씨앗 창고 사수',
        story: {
            text: '씨 뿌리는 날을 앞두고 검은 안개가 창고 앞까지 들이닥쳤다.',
            brief: '적은 수의 지원 병력이 비용 없이 나뉘어 도착한다. 검은 안개는 혼자 있는 병사를 적으로 만들고 뿌리를 심는다. 그 감염 밭 위에서 감염 병사는 빨라지고 단단해지며 체력을 회복한다. 안개는 곁에 병사가 모여야 전진하고, 아군 대포 사거리에는 병사가 앞설 때만 들어온다. 뿌리를 부수고 적 본진을 부수면 승리하며, 씨앗 창고가 부서지면 패배한다.',
            captain: '병사를 같은 자리에 쏘아 안개를 막고 적 본진을 부숴요.',
            after: '서로 곁을 지킨 병사들의 포탄에 검은 안개의 본진이 무너졌다.',
        },
        deck: [
            'grape',
            'redbean',
            'walnut',
            'chili',
            'sesame',
            'sunflower-seed',
            'cotton',
            'black-bean',
        ],
        // 마지막 보스는 검은 안개다(BlightBoss의 필드 보스).
        enemyDeck: ['rice', 'millet', 'dandelion', 'buckwheat'],
        enemyOutposts: ['natural-2'],
        friendlyOutposts: ['natural-1'],
        seed: 226,
        blight: true,
        boss: {
            type: 'black-fog',
            x: 1900,
            y: 2100,
            advance: BOSS_ADVANCE,
            escorts: [{ type: 'rice', x: 1900, y: 1960, count: 8, columns: 4 }],
        },
        mission: {
            startingPremium: [CampaignCatalog.premiumFor('chili') * STARTING_OIL_CARDS, 0],
            // The free help is small and comes in parts: it holds the first attacks, not the whole fight. The enemy
            // main cannon keeps firing at the road to the player's outpost, heavier each time.
            waves: [
                CampaignCatalog.attack(1_000, {
                    type: 'chili',
                    x: 1500,
                    y: 3000,
                    count: 6,
                    columns: 3,
                    side: 0,
                }),
                CampaignCatalog.darkRain(20_000, 'rice', 8),
                CampaignCatalog.attack(45_000, {
                    type: 'redbean',
                    x: 1200,
                    y: 3100,
                    count: 20,
                    columns: 5,
                    side: 0,
                }),
                CampaignCatalog.darkRain(50_000, 'millet', 7),
                CampaignCatalog.darkRain(75_000, 'rice', 15),
                CampaignCatalog.attack(
                    90_000,
                    { type: 'redbean', x: 1200, y: 3100, count: 20, columns: 5, side: 0 },
                    { type: 'walnut', x: 1200, y: 3000, count: 1, side: 0 },
                ),
                CampaignCatalog.darkRain(100_000, 'millet', 15),
                CampaignCatalog.darkRain(125_000, 'rice', 23),
                CampaignCatalog.darkRain(150_000, 'millet', 23),
                CampaignCatalog.darkRain(175_000, 'rice', 30),
                CampaignCatalog.darkRain(200_000, 'millet', 30),
                CampaignCatalog.darkRain(225_000, 'rice', 40),
                CampaignCatalog.darkRain(250_000, 'millet', 40),
                CampaignCatalog.darkRain(275_000, 'rice', 50),
                CampaignCatalog.darkRain(300_000, 'millet', 50),
            ],
        },
        // One root on each of the two roads up to the boss; the fog plants more as it comes.
        blightRoots: [
            { x: 1500, y: 2650 },
            { x: 2300, y: 2650 },
        ],
        sideGoal: { kind: 'breakRoots' },
    },
]);
