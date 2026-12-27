// A hero's growth within one match: the enemy soldiers it struck the killing blow on (one each, whatever their
// kind) and the level they reach (HERO_LEVEL_KILLS). The record has one owner at a time: the deployed hero unit
// (`unit.heroGrowth`) while it is on the field, the deployment slot (`sim.heroGrowth[side][type]`) while it waits
// at the cannons. HeroDeployment hands it over on landing and on recovery; a fallen hero takes it with it.
// A hero Definition declares what each level unlocks in `growth { <level>: { <effect>: spec } }` (levels 2 to
// maxLevel); `unlocked` gives the spec of an effect once the hero's level reaches it. Each level also raises the
// hero's health and attack by a share of its level-1 values (HERO_LEVEL_HP_PCT, HERO_LEVEL_ATK_PCT): `maxHp` and
// `atk` give them, the body's `maxHp` follows its level (set on landing and on each level-up), and every hero damage
// path reads `atk(unit, definition)` instead of the Definition's `atk`.
// The awakening (`awaken`, level 6) overrides blocks of the hero's own Definition (`spinAttack`, `fruitAttack`) and its
// body scale; ability code reads the block through `spec(hero, block)` (the effective spec for its level) and the body
// through `bodyScale`, so no ability branches on the awakening itself.
import { HERO_LEVEL_ATK_PCT, HERO_LEVEL_HP_PCT, HERO_LEVEL_KILLS } from '../units/baseline.js';
import { UnitDefinition } from '../definitions/units.js';
import { BlightBoss } from './blight-boss.js';
import { LaunchRules } from './launch-rules.js';

const GROWTH_KEYS = 'kills,level';
// The Definition blocks an awakening may override, merged once per hero type on first use.
const AWAKEN_BLOCKS = Object.freeze(['spinAttack', 'fruitAttack']);

export class HeroGrowth {
    static #awakened = new Map();
    // `base` with the fields of `patch` laid over it, nested plain objects merged field by field.
    static overlay(base, patch) {
        const out = { ...base };
        for (const [key, value] of Object.entries(patch))
            out[key] =
                value && typeof value === 'object' && !Array.isArray(value) && base?.[key]
                    ? HeroGrowth.overlay(base[key], value)
                    : value;
        return Object.freeze(out);
    }

    static maxLevel = HERO_LEVEL_KILLS.length;

    constructor(state = { kills: 0, level: 1 }) {
        Object.assign(this, state);
    }
    static atLevel(level) {
        return new HeroGrowth({ kills: HERO_LEVEL_KILLS[level - 1], level });
    }
    static restoreSlots(slots) {
        for (const side of slots)
            for (const [type, state] of Object.entries(side))
                if (state) side[type] = new HeroGrowth(state);
        return slots;
    }

    static emptySlots(deck) {
        return Object.fromEntries(
            deck
                .filter((type) => LaunchRules.isHeroType(type))
                .map((type) => [type, new HeroGrowth()]),
        );
    }

    static levelFor(kills) {
        let level = 1;
        while (level < this.maxLevel && kills >= HERO_LEVEL_KILLS[level]) level++;
        return level;
    }

    // Kills needed for the next level, or null at the top level.
    static nextLevelKills(level) {
        return level < this.maxLevel ? HERO_LEVEL_KILLS[level] : null;
    }

    // The hero's full health at `level`: the Definition's level-1 health plus HERO_LEVEL_HP_PCT of it per level above
    // 1, floored (an integer, the deterministic sim).
    static maxHp(type, level = 1) {
        return Math.floor(
            (UnitDefinition.get(type).hp * (100 + HERO_LEVEL_HP_PCT * (level - 1))) / 100,
        );
    }

    // The hero's attack at `level`, the same way with HERO_LEVEL_ATK_PCT.
    static atkAt(type, level = 1) {
        return Math.floor(
            (UnitDefinition.get(type).atk * (100 + HERO_LEVEL_ATK_PCT * (level - 1))) / 100,
        );
    }

    // The attack `unit` hits with: a deployed hero's at its level, every other unit's Definition `atk`. Effects that
    // scale the basic hit (the boomerang's echo, the retreat roll) multiply this value.
    static atk(unit, definition = UnitDefinition.get(unit.type)) {
        const level = unit?.heroGrowth?.level;
        return level ? this.atkAt(unit.type, level) : definition.atk;
    }

    // The full health of a hero waiting at the cannons: its slot's growth record, level 1 without one.
    static slotMaxHp(state, side, type) {
        return this.maxHp(type, state.heroGrowth[side][type]?.level ?? 1);
    }

    // The spec of `effect` the hero's current level has unlocked (the highest level up to it that declares it), or
    // null: a hero below that level, a unit that is not a deployed hero, or a Definition without it.
    static unlocked(hero, effect) {
        const growth = UnitDefinition.get(hero.type)?.growth,
            level = hero.heroGrowth?.level;
        if (!growth || !level) return null;
        for (let at = level; at >= 2; at--) {
            const spec = growth[at]?.[effect];
            if (spec) return spec;
        }
        return null;
    }

    // The spec of `effect` the Definition declares at any level (the state it needs), or null.
    static declared(type, effect) {
        const growth = UnitDefinition.get(type)?.growth;
        for (const level in growth) if (growth[level][effect]) return growth[level][effect];
        return null;
    }

    // The Definition block `block` (spinAttack, fruitAttack) as the hero's level has it: the awakened block once the
    // awakening is unlocked, the Definition's own otherwise (and for every unit that is not a deployed hero).
    static spec(unit, block) {
        const base = UnitDefinition.get(unit.type)?.[block];
        if (!unit.heroGrowth || !base) return base;
        const awaken = this.unlocked(unit, 'awaken');
        if (!awaken?.[block]) return base;
        let blocks = HeroGrowth.#awakened.get(unit.type);
        if (!blocks) {
            blocks = {};
            for (const key of AWAKEN_BLOCKS)
                if (awaken[key])
                    blocks[key] = HeroGrowth.overlay(
                        UnitDefinition.get(unit.type)[key],
                        awaken[key],
                    );
            HeroGrowth.#awakened.set(unit.type, blocks);
        }
        return blocks[block];
    }

    // How much larger the hero's body is (drawing and collision) at its level: the awakening's `bodyScale`, else 1.
    // A unit that is not a deployed hero has no growth record and is 1 at once.
    static bodyScale(unit) {
        if (!unit?.heroGrowth) return 1;
        return this.unlocked(unit, 'awaken')?.bodyScale ?? 1;
    }

    // The largest body scale a type ever reaches (the collision grid's widest unit, the prepared path fields).
    static maxBodyScale(type) {
        return this.declared(type, 'awaken')?.bodyScale ?? 1;
    }

    // The killing blow on `target` came from the entity `sourceEntityId`. Only a living deployed hero of the other
    // side counts it; a blow from an ally beside it, or a building, gives the hero nothing, nor does one from a
    // subdued boss (BlightBoss: no kill, no level, no kill effect). Returns the hero that counted it (its level
    // already raised), or null.
    static recordKill(sim, sourceEntityId, target) {
        if (!sourceEntityId) return;
        const hero = sim.liveEntityRefById(sourceEntityId, 'unit')?.entity;
        const growth = hero?.heroGrowth;
        if (!growth || hero.side !== 1 - target.side || BlightBoss.subdued(hero)) return null;
        growth.countKill(sim, hero);
        return hero;
    }

    countKill(sim, hero) {
        this.kills++;
        const level = HeroGrowth.levelFor(this.kills);
        if (level === this.level) return;
        this.level = level;
        // The full health rises to the new level's and the current health by the same amount.
        const maxHp = HeroGrowth.maxHp(hero.type, level),
            hpGain = hero.increaseHealthCapacity(maxHp);
        sim.events.push({
            type: 'heroLevelUp',
            side: hero.side,
            heroType: hero.type,
            unitId: hero.id,
            level,
            kills: this.kills,
            hp: hero.hp,
            maxHp,
            hpGain,
            x: hero.x,
            y: hero.y,
        });
    }

    static valid(growth) {
        return (
            !!growth &&
            Object.keys(growth).sort().join(',') === GROWTH_KEYS &&
            Number.isSafeInteger(growth.kills) &&
            growth.kills >= 0 &&
            growth.level === this.levelFor(growth.kills)
        );
    }
}
