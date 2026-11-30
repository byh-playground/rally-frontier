// The blight's boss (깜부기에 지배당한 영웅): a hero the blight rules, the last fight of a chapter. A blighted stage
// declares it (campaign.js):
//     boss: { type: 'watermelon', level: 5, x: 1400, y: 2500,
//             escorts: [{ type: 'rice', x: 1400, y: 2400, count: 12, columns: 4 }] }
// At the match start the enemy's main base fires the hero at (x, y) on the ordinary hero sortie: its deployment
// slot waits with the kills of `level` (HERO_LEVEL_KILLS) and StrategySim.fireLaunchShell -> LaunchImpact ->
// HeroDeployment.land bring it out with that level's health, attack and growth (landing strike, kill effect,
// passive, ally aura, automatic strike), blighted as every unit of the blight's side is (Blight.mark). It levels on
// the player's soldiers it strikes down as any hero does, so a level-5 boss awakens (level 6) at the 100th kill,
// 30 after its 70. The escorts are ordinary enemy formations (CampaignMission.spawnFormations). Both come at the
// mission's start (`start`): the first tick, or in a stage with a practice the tick it ends. The boss must be a hero
// card of the stage's enemy deck. The enemy AI never launches or recalls a hero; a hero boss that declares
// `heroAi { retreatHp, advanceHp }` is switched as a player switches a hero (`update`): at `retreatHp` of its whole
// health or less it turns back to its cannon under the ordinary return rule (HeroDeployment: it walks home, leaves
// the field and heals as a recovered hero does), and once it has `advanceHp` the main base fires it at its place
// again. With its main base gone while it is away it has nowhere to come back from and counts as subdued.
// The boss's shell is the ordinary hero shell (LaunchRules.volley: no shock of its own). Its landing strike shows its
// shock but hurts and shoves nobody (`landsHarmless`, HeroLandingStrike.land): the fight starts with the player's
// soldiers standing. A boss with no open ground where its shell came down keeps waiting there for it
// (`waitsToLand`, HeroDeployment.landingFailed) instead of going back to the cannons, so it always comes out once.
// The boss does not die: the hit that would take its health to 0 subdues it instead (StrategySim.applyDamage). Its
// health stays 0, the blight leaves it (Blight.free: the freeing presentation) and it stands where it is: it takes no
// turn, uses no hero ability and counts no kill (HeroGrowth.recordKill), nobody targets it and nothing hurts it.
// Only a subdued boss wins the stage (`resolve`): the enemy main base falling does not end it, the player's own main
// base falling loses it (that same tick too). A boss stage has no survival defence.
// A stage may instead name a field boss (`field`, the black fog): `boss: { type: 'black-fog', x, y, hp?,
// whisperRadius?, escorts? }`. It stands on the ground from the mission's start, needs no deck card or level, and
// dies at 0 health, which wins the stage.
// `sim.blightBoss { subduedTick }` (a field boss's `unitId` beside it) is the only state (null until subdued) and
// `unit.subdued` marks a subdued hero's body. Both
// exist only in a stage that declares a boss, so every other match's state and checksum are what they were.
import { UnitDefinition } from '../definitions/units.js';
import { HERO_LEVEL_KILLS } from '../units/baseline.js';
import { Blight } from './blight.js';
import { CampaignMission } from './campaign-mission.js';
import { CampaignPractice } from './campaign-practice.js';
import { HeroDeployment } from './hero-deployment.js';
import { HeroGrowth } from './hero-growth.js';
import { LaunchRules } from './launch-rules.js';
import { UnitSpinAttack } from './capabilities/unit-spin-attack.js';

const SIDE = Blight.ENEMY_SIDE,
    // The enemy main base, which fires the boss.
    BASE_ID = 'base' + SIDE;

export class BlightBoss {
    // The stage's declared boss, checked, or null: only a blighted stage has one, a hero card of the enemy deck.
    static declared(sim) {
        const boss = sim.rules.campaign?.boss;
        if (boss === undefined) return null;
        if (!Blight.declared(sim))
            throw new Error('보스는 감염(blight: true)을 선언한 판에만 둘 수 있습니다.');
        const { type, level, x, y, escorts, heroAi } = boss ?? {};
        if (!this.field(type)) {
            if (!LaunchRules.isHeroType(type))
                throw new Error(`보스는 영웅 병종이거나 필드 보스여야 합니다: ${type}`);
            if (!sim.decks[SIDE].includes(type))
                throw new Error(`보스 영웅은 적 덱(enemyDeck)에 있어야 합니다: ${type}`);
            if (!Number.isSafeInteger(level) || level < 1 || level > HeroGrowth.maxLevel)
                throw new Error(`보스 레벨은 1~${HeroGrowth.maxLevel}의 정수여야 합니다: ${level}`);
        }
        if (
            heroAi !== undefined &&
            !(
                !this.field(type) &&
                heroAi.retreatHp > 0 &&
                heroAi.retreatHp < heroAi.advanceHp &&
                heroAi.advanceHp <= 1
            )
        )
            throw new Error(
                '보스의 heroAi는 영웅 보스에만 두고 0 < retreatHp < advanceHp <= 1이어야 합니다.',
            );
        if (!this.onMap(sim, x, y)) throw new Error('보스 선언에는 맵 안의 x, y가 필요합니다.');
        const { mission } = sim.rules.campaign;
        if (mission?.surviveMs)
            throw new Error(
                '보스 판은 보스를 쓰러뜨려야 이기므로 버티기·영웅 수업·발사 목표 임무와 함께 둘 수 없습니다.',
            );
        if (escorts !== undefined) {
            if (!Array.isArray(escorts) || !escorts.length)
                throw new Error('보스 호위(escorts)는 비어 있지 않은 목록이어야 합니다.');
            for (const formation of escorts) {
                const { type: escort, count, side } = formation ?? {};
                if (
                    !UnitDefinition.get(escort) ||
                    LaunchRules.isHeroType(escort) ||
                    !Number.isSafeInteger(count) ||
                    count < 1 ||
                    side !== undefined
                )
                    throw new Error(`보스 호위로 둘 수 없는 병사 선언입니다: ${escort} × ${count}`);
                if (!this.onMap(sim, formation.x, formation.y))
                    throw new Error('보스 호위의 formations에는 맵 안의 x, y가 필요합니다.');
            }
        }
        return boss;
    }

    // A field boss (UnitDefinition `fieldBoss`) is no hero: it stands on the ground at its place when the mission
    // starts, without a level, and the hit that takes its health to 0 kills it and wins the stage.
    static field(type) {
        return UnitDefinition.get(type)?.fieldBoss === true;
    }

    static onMap(sim, x, y) {
        return (
            Number.isFinite(x) &&
            Number.isFinite(y) &&
            x >= 0 &&
            y >= 0 &&
            x <= sim.world.width &&
            y <= sim.world.height
        );
    }

    // Match start (StrategySim constructor, after the main bases): the boss's slot holds the kills of its level, and
    // the mission starts now unless a practice runs first (CampaignPractice: then `start` comes the tick it ends).
    static initialize(sim) {
        const boss = this.declared(sim);
        if (!boss) return;
        sim.blightBoss = { subduedTick: null };
        if (!this.field(boss.type))
            sim.heroGrowth[SIDE][boss.type] = {
                kills: HERO_LEVEL_KILLS[boss.level - 1],
                level: boss.level,
            };
        if (!CampaignPractice.declared(sim)) this.start(sim);
    }

    // The mission starts (the match start, or the tick the practice ends): the escorts stand and the enemy main base
    // fires the boss. Nothing without a boss.
    static start(sim) {
        if (!sim.blightBoss) return;
        const boss = sim.rules.campaign.boss;
        CampaignMission.spawnFormations(sim, boss.escorts);
        if (!this.field(boss.type)) {
            this.fire(sim, boss);
            return;
        }
        const { type, x, y, hp, whisperRadius } = boss;
        [sim.blightBoss.unitId] = CampaignMission.spawnFormations(sim, [
            { type, x, y, hp, whisperRadius, count: 1 },
        ]);
    }

    // The enemy main base fires the boss at its place with the ordinary hero shell (LaunchRules.volley).
    static fire(sim, boss) {
        const cannon =
                sim.buildingById.get(BASE_ID) || sim.buildings.find(({ id }) => id === BASE_ID),
            [shot] = LaunchRules.volley(boss.type, boss, cannon, sim.world);
        sim.fireLaunchShell({
            side: SIDE,
            cannonId: BASE_ID,
            type: boss.type,
            mode: LaunchRules.grain(boss.type).fire.mode,
            shot: 0,
            shots: 1,
            power: LaunchRules.power(0),
            holdMs: 0,
            arcDistance: null,
            ...shot,
        });
    }

    // One tick (StrategySim.stepSimulation, after HeroDeployment.settle): the boss hero's switch between walking on
    // and going back (`heroAi`). Its slot and recovery record (HeroDeployment) are the only state.
    static update(sim) {
        const state = sim.blightBoss;
        if (!state || state.subduedTick !== null) return;
        const boss = sim.rules.campaign.boss,
            ai = boss.heroAi;
        if (!ai || CampaignMission.startTick(sim) === null) return;
        const slot = sim.heroes[SIDE][boss.type],
            base = sim.buildingById.get(BASE_ID),
            // It relaunches from the main base alone: an outpost cannon left standing is no home.
            home = !!base && base.alive !== false && base.hp > 0;
        if (!slot) {
            // It is away at its base (or its shell was shot down).
            if (!home) state.subduedTick = sim.tick;
            else if (
                HeroDeployment.reserveHp(sim, SIDE, boss.type) >=
                HeroGrowth.slotMaxHp(sim, SIDE, boss.type) * ai.advanceHp
            )
                this.fire(sim, boss);
            return;
        }
        const unit = this.unit(sim);
        if (!unit?.alive) return;
        const back =
            home &&
            (slot.mode === 'return'
                ? unit.hp < unit.maxHp * ai.advanceHp
                : unit.hp <= unit.maxHp * ai.retreatHp);
        if (back !== (slot.mode === 'return')) HeroDeployment.toggle(sim, SIDE, slot.sortieId);
    }

    // Is this landing deployment the boss's sortie? (HeroDeployment.landingFailed: it keeps waiting for open ground.)
    static waitsToLand(sim, group) {
        return (
            !!sim.blightBoss && group.side === SIDE && group.type === sim.rules.campaign.boss.type
        );
    }

    // Does this hero's landing strike hurt and shove nobody? The boss's does not (HeroLandingStrike.land).
    static landsHarmless(sim, unit) {
        return !!sim.blightBoss && unit === this.unit(sim);
    }

    // Is this unit the subdued boss? (Out of the fight: no turn, no ability, no target, StrategySim.)
    static subdued(unit) {
        return unit.subdued === true;
    }

    // The boss on the field, or null (before it lands).
    static unit(sim) {
        const type = sim.rules.campaign.boss.type,
            unitId = this.field(type) ? sim.blightBoss.unitId : sim.heroes[SIDE][type]?.unitId;
        return unitId == null ? null : (sim.unitById.get(unitId) ?? null);
    }

    // `unit` is at 0 health (StrategySim.applyDamage, before a death). The boss is subdued instead of killed: returns
    // true and the caller does not kill it. Any other unit: false.
    static subdue(sim, unit) {
        const state = sim.blightBoss;
        if (!state || unit.side !== SIDE || unit !== this.unit(sim)) return false;
        if (this.field(unit.type)) {
            state.subduedTick = sim.tick;
            return false;
        }
        unit.hp = 0;
        if (state.subduedTick !== null) return true;
        state.subduedTick = sim.tick;
        unit.target = null;
        unit.combat.cancelWindup();
        if (UnitDefinition.get(unit.type).spinAttack) UnitSpinAttack.cancel(sim, unit);
        HeroDeployment.stopAbilities(unit);
        Blight.free(sim, unit);
        unit.subdued = true;
        sim.events.push({
            type: 'blightBossSubdued',
            id: unit.id,
            unitType: unit.type,
            x: unit.x,
            y: unit.y,
        });
        return true;
    }

    // The match's winner with the boss counted (StrategySim.step, from the main bases, before the mission): the
    // player's main base falling (a draw too) loses, a subdued boss wins, nothing else ends it. A read.
    static resolve(sim, winner) {
        if (!sim.blightBoss) return winner;
        if (winner === 'guest' || winner === 'draw') return 'guest';
        return sim.blightBoss.subduedTick !== null ? 'host' : null;
    }

    // What the battle screen reads (StrategySim.snapshot): the boss's level, kills, the kills still between it and
    // its awakening (0 once awakened), its health and the tick it was subdued. Undefined without a boss.
    static view(sim) {
        const state = sim.blightBoss;
        if (!state) return undefined;
        const { type, hp } = sim.rules.campaign.boss;
        if (this.field(type)) {
            const body = this.unit(sim),
                maxHp = hp ?? UnitDefinition.get(type).hp;
            return {
                type,
                // Full before it stands (a practice), 0 once it is gone.
                hp: body ? Math.max(0, body.hp) : state.unitId === undefined ? maxHp : 0,
                maxHp,
                subduedTick: state.subduedTick,
                retreating: !!body?.retreating,
            };
        }
        const slot = sim.heroes[SIDE][type],
            unit = this.unit(sim),
            growth = unit ? unit.heroGrowth : sim.heroGrowth[SIDE][type],
            awakenKills = HERO_LEVEL_KILLS[HeroGrowth.maxLevel - 1];
        return {
            type,
            level: growth.level,
            kills: growth.kills,
            untilAwaken: Math.max(0, awakenKills - growth.kills),
            hp: unit ? unit.hp : HeroDeployment.reserveHp(sim, SIDE, type),
            maxHp: unit ? unit.maxHp : HeroGrowth.slotMaxHp(sim, SIDE, type),
            subduedTick: state.subduedTick,
            // Going back, or away at its base (`heroAi`).
            retreating: slot ? slot.mode === 'return' : this.away(sim),
        };
    }

    // Is the boss hero at its base now, to come out again? (Not before it first came out.)
    static away(sim) {
        const { type, heroAi } = sim.rules.campaign.boss;
        return (
            !!heroAi &&
            sim.blightBoss.subduedTick === null &&
            !sim.heroes[SIDE][type] &&
            CampaignMission.startTick(sim) !== null
        );
    }
}
