import { fixedMath } from '../core/simulation-math.js';
// The blight's boss (깜부기에 지배당한 영웅): a hero the blight rules, which fights beside the enemy AI's soldiers in
// the last stage of a chapter. The stage is won as any attack is, on the enemy main base falling; the boss is no goal.
// A blighted stage declares it (campaign.js):
//     boss: { type: 'watermelon', level: 5, x: 1400, y: 2500, heroAi, advance,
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
// again.
// The boss's shell is the ordinary hero shell (LaunchRules.volley: no shock of its own). Its landing strike shows its
// shock but hurts and shoves nobody (`landsHarmless`, HeroLandingStrike.land): the fight starts with the player's
// soldiers standing. A boss with no open ground where its shell came down keeps waiting there for it
// (`waitsToLand`, HeroDeployment.landingFailed) instead of going back to the cannons, so it always comes out once.
// The boss does not die: the hit that would take its health to 0 subdues it instead (StrategySim.applyDamage). Its
// health stays 0, the blight leaves it (Blight.free: the freeing presentation) and it stands where it is: it takes no
// turn, uses no hero ability and counts no kill (HeroGrowth.recordKill), nobody targets it and nothing hurts it.
// The match goes on.
// A stage may instead name a field boss (`field`, the black fog): `boss: { type: 'black-fog', x, y, hp?,
// whisperRadius?, advance?, escorts? }`. It stands on the ground from the mission's start, needs no deck card or
// level, and dies at 0 health; the match goes on.
// `advance { radius, go, stop, guard, margin, settleMs, cover: { go, stop } }` keeps a boss from walking in alone (`steer`,
// once a tick while it is on the field and not going back). `stance` says what it does:
//   'push'    it marches and fights as any soldier. It starts once `go` of its side's ground soldiers that will walk
//             on with it (`follows`: no hero, garrison, builder, point holder or other fixed soldier) are within
//             `radius`, and goes on while `stop` are.
//   'gather'  too few around it: it walks to its place (x, y) and waits there, fighting only what it can already hit
//             or an enemy soldier within `guard`.
//   'hold'    a finished armed player cannon is within `margin` of reaching it and too few of its soldiers stand in
//             that cannon's range (`cover.go` to walk in, `cover.stop` to stay): it stands outside the range.
//   'leave'   it is inside such a range uncovered: it walks back toward its place without fighting.
// A stance is kept at least `settleMs`, so soldiers passing by do not turn it back and forth. What keeps it out of a
// range never waits: turning to 'leave', and stopping a push at a blocking cannon.
// It does not rush (a siege roll, `allowsDash`) unless it pushes, nor into an uncovered range. While it does not
// push, the snapshot names where it wants soldiers (`view().call`: the blocking cannon, else itself) and the enemy
// AI fires there (BotController).
// `sim.blightBoss { subduedTick }` (a field boss's `unitId` beside it; with `advance` also `stance`, `stanceTick`,
// `escorted`, `covered`, `towerId`) is the only state and `unit.subdued` marks a subdued hero's body. Both exist only in a stage
// that declares a boss, so every other match's state and checksum are what they were.
import { BuildingDefinition } from '../definitions/buildings.js';
import { UnitDefinition } from '../definitions/units.js';
import { HERO_LEVEL_KILLS } from '../units/baseline.js';
import { Blight } from './blight.js';
import { CampaignMission } from './campaign-mission.js';
import { CampaignPractice } from './campaign-practice.js';
import { HeroDeployment } from './hero-deployment.js';
import { HeroGrowth } from './hero-growth.js';
import { IndexList } from './index-list.js';
import { LaunchRules } from './launch-rules.js';
import { SporeSac } from './spore-sac.js';
import { CannonRider } from './capabilities/cannon-rider.js';
import { UnitSpinAttack } from './capabilities/unit-spin-attack.js';

const SIDE = Blight.ENEMY_SIDE,
    // The enemy main base, which fires the boss.
    BASE_ID = 'base' + SIDE,
    // The soldiers counted around the boss or in a cannon's range.
    NEAR = new IndexList();

export class BlightBoss {
    // The stage's declared boss, checked, or null: only a blighted stage has one, a hero card of the enemy deck.
    static declared(sim) {
        const boss = sim.rules.campaign?.boss;
        if (boss === undefined) return null;
        if (!Blight.declared(sim))
            throw new Error('보스는 감염(blight: true)을 선언한 판에만 둘 수 있습니다.');
        const { type, level, x, y, escorts, heroAi, advance } = boss ?? {};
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
        if (
            advance !== undefined &&
            !(
                advance.radius > 0 &&
                advance.guard >= 0 &&
                advance.margin > 0 &&
                advance.settleMs > 0 &&
                advance.stop > 0 &&
                advance.stop < advance.go &&
                advance.cover?.stop > 0 &&
                advance.cover.stop < advance.cover.go
            )
        )
            throw new Error(
                '보스의 advance는 radius·margin·settleMs > 0, guard >= 0, 0 < stop < go, 0 < cover.stop < cover.go여야 합니다.',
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
    // starts, without a level, and the hit that takes its health to 0 kills it.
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
        sim.blightBoss = {
            subduedTick: null,
            ...(boss.advance && {
                stance: null,
                stanceTick: 0,
                escorted: false,
                covered: false,
                towerId: null,
            }),
        };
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

    // One tick (StrategySim.stepSimulation, after HeroDeployment.settle).
    static update(sim) {
        const state = sim.blightBoss;
        if (!state || state.subduedTick !== null || CampaignMission.startTick(sim) === null) return;
        const boss = sim.rules.campaign.boss;
        if (boss.heroAi) this.cycle(sim, boss);
        if (boss.advance) this.steer(sim, boss);
    }

    // The boss hero's switch between walking on and going back (`heroAi`). Its slot and recovery record
    // (HeroDeployment) are the only state.
    static cycle(sim, boss) {
        const ai = boss.heroAi,
            slot = sim.heroes[SIDE][boss.type],
            base = sim.buildingById.get(BASE_ID),
            // It relaunches from the main base alone: an outpost cannon left standing is no home.
            home = !!base && base.alive !== false && base.hp > 0;
        if (!slot) {
            // It is away at its base (or its shell was shot down).
            if (
                home &&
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

    // The boss's stance for the next tick (`advance`, see the head of this file).
    static steer(sim, boss) {
        const state = sim.blightBoss,
            unit = this.unit(sim),
            rule = boss.advance;
        if (
            !unit?.alive ||
            unit.retreating ||
            (!this.field(boss.type) && sim.heroes[SIDE][boss.type].mode !== 'advance')
        ) {
            state.stance = null;
            state.escorted = false;
            state.covered = false;
            state.towerId = null;
            return;
        }
        state.escorted =
            this.soldiers(sim, unit.x, unit.y, rule.radius, unit, true) >=
            (state.escorted ? rule.stop : rule.go);
        const need = state.covered ? rule.cover.stop : rule.cover.go,
            buildings = sim.buildings;
        let close = 0,
            blocking = null,
            blockingGap = Infinity;
        for (let i = 0; i < buildings.length; i++) {
            const building = buildings[i],
                range = this.towerRange(building);
            if (!range) continue;
            const gap = fixedMath.hypot(building.x - unit.x, building.y - unit.y) - range;
            if (gap >= rule.margin) continue;
            close++;
            if (
                gap < blockingGap &&
                this.soldiers(sim, building.x, building.y, range, unit) < need
            ) {
                blocking = building;
                blockingGap = gap;
            }
        }
        state.covered = close > 0 && !blocking;
        state.towerId = blocking ? blocking.id : null;
        const atPlace = fixedMath.hypot(boss.x - unit.x, boss.y - unit.y) <= rule.guard;
        let next = state.escorted ? 'push' : 'gather';
        if (blocking && blockingGap < 0 && !atPlace) next = 'leave';
        else if (blocking && state.escorted) next = 'hold';
        if (next === state.stance) return;
        const urgent = next === 'leave' || (!!blocking && state.stance === 'push');
        if (
            state.stance !== null &&
            !urgent &&
            sim.tick - state.stanceTick < sim.time.ceilTicks(rule.settleMs)
        )
            return;
        state.stance = next;
        state.stanceTick = sim.tick;
    }

    // The attack range of a finished armed cannon of the player's, else 0.
    static towerRange(building) {
        if (building.side === SIDE || building.alive === false || building.construction) return 0;
        const d = BuildingDefinition.get(building.type);
        return d.atk > 0 ? d.range : 0;
    }

    // Will `unit` walk on with an attack? Not a garrison, a builder, a soldier holding a capture point until it is
    // owned, or one that roots, clings or sits on a muzzle.
    static follows(sim, unit) {
        if (unit.holdPost || unit.constructionWork || UnitDefinition.get(unit.type).growsCannon)
            return false;
        if (unit.stickyCling?.buildingId != null) return false;
        if (unit.cannonRide && CannonRider.occupiesMuzzle(unit.cannonRide)) return false;
        const held = unit.launchHoldPointId;
        if (held) {
            const points = sim.capturePoints;
            for (let i = 0; i < points.length; i++)
                if (points[i].id === held) return points[i].owner != null || !points[i].enabled;
        }
        return true;
    }

    // The boss's side's ground soldiers within `radius` of (x, y), without heroes and bound captives; `following`
    // counts only those that will walk on with it.
    static soldiers(sim, x, y, radius, boss, following = false) {
        const found = sim.nearbyUnits(x, y, radius, SIDE, NEAR);
        let count = 0;
        for (let k = 0; k < found; k++) {
            const unit = sim.units[NEAR.items[k]];
            if (
                unit === boss ||
                !unit.alive ||
                LaunchRules.isHeroType(unit.type) ||
                SporeSac.bound(unit) ||
                (following && !this.follows(sim, unit))
            )
                continue;
            const dx = unit.x - x,
                dy = unit.y - y;
            if (dx * dx + dy * dy <= radius * radius) count++;
        }
        return count;
    }

    // Is `unit` the boss under an `advance` rule that is not pushing now?
    static waiting(sim, unit) {
        const stance = sim.blightBoss?.stance;
        return !!stance && stance !== 'push' && unit.side === SIDE && unit === this.unit(sim);
    }

    // Does the boss walk out of a range it is not covered in? (StrategySim.updateCombat: in place of fighting.)
    static leaves(sim, unit) {
        return sim.blightBoss?.stance === 'leave' && this.waiting(sim, unit);
    }

    // Where the boss goes with nothing to fight (StrategySim.unitRallyPoint): its place while it gathers, where it
    // stands while it holds. Null for any other unit and while it pushes.
    static waitPoint(sim, unit) {
        if (!this.waiting(sim, unit)) return null;
        return sim.blightBoss.stance === 'hold' ? unit : sim.rules.campaign.boss;
    }

    // May the boss take on `found` (StrategySim.updateCombat)? While it waits only what it can already hit, or a
    // soldier within `guard` of it while it gathers. Any other unit: always.
    static engages(sim, unit, found) {
        if (!this.waiting(sim, unit)) return true;
        if (sim.combatTargetInAttackRange(unit, found)) return true;
        const { guard } = sim.rules.campaign.boss.advance,
            { entity } = found;
        return (
            sim.blightBoss.stance === 'gather' &&
            !found.isBuilding &&
            fixedMath.hypot(entity.x - unit.x, entity.y - unit.y) <= guard
        );
    }

    // May the boss rush to (x, y) (HeroUltimate siege roll)? Only while it pushes, and not into a range it is not
    // covered in. Any other unit: always.
    static allowsDash(sim, unit, x, y) {
        if (!sim.blightBoss?.stance || unit.side !== SIDE || unit !== this.unit(sim)) return true;
        if (sim.blightBoss.stance !== 'push') return false;
        if (sim.blightBoss.covered) return true;
        const buildings = sim.buildings;
        for (let i = 0; i < buildings.length; i++) {
            const building = buildings[i],
                range = this.towerRange(building);
            if (range && fixedMath.hypot(building.x - x, building.y - y) <= range) return false;
        }
        return true;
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
        unit.subdueHealth();
        if (state.subduedTick !== null) return true;
        state.subduedTick = sim.tick;
        unit.clearCombatTarget();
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
                ...this.stanceView(sim),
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
            ...this.stanceView(sim),
        };
    }

    // `stance` and, while it waits, `call`: where it wants soldiers. Nothing without an `advance` rule.
    static stanceView(sim) {
        const { stance, towerId, subduedTick } = sim.blightBoss;
        if (stance === undefined) return null;
        if (!stance || stance === 'push' || subduedTick !== null) return { stance };
        const at = (towerId !== null && sim.buildingById.get(towerId)) || this.unit(sim);
        return { stance, ...(at && { call: { x: at.x, y: at.y } }) };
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
