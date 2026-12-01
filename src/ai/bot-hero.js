// How a bot that uses its deck's hero plays it (a solo theme with a hero, or the debug AI match's `heroAi=1`): it fires
// the waiting hero at the nearest enemy (else toward their base) once most of its health is back, and recalls a
// badly hurt one. Campaign enemies and profiles without a hero never use this.
import { HeroGrowth } from '../sim/hero-growth.js';
import { LaunchRules } from '../sim/launch-rules.js';

const RECALL_BELOW = 0.3;
const RELAUNCH_FROM = 0.7;

export class BotHero {
    // Offers at most one hero command; returns whether it did.
    static run(bot, { state, cannons, enemies, enemyBase, level, nearestShot, advanceShot }) {
        const side = bot.side,
            type = state.decks[side].find((card) => LaunchRules.isHeroType(card));
        if (!type) return false;
        const pending = bot.commandExecutor
            .reservations()
            .some(({ action }) => action.unitType === type || action.type === 'TOGGLE_HERO');
        if (pending) return false;
        const slot = state.heroes[side][type];
        if (slot) {
            if (slot.mode !== 'advance' || slot.unitId === null) return false;
            const unit = state.units.find((u) => u.id === slot.unitId);
            if (!unit?.alive || !(unit.hp < unit.maxHp * RECALL_BELOW)) return false;
            return bot.commandExecutor.offer({ type: 'TOGGLE_HERO', sortieId: slot.sortieId });
        }
        const max = HeroGrowth.maxHp(type, state.heroGrowth?.[side]?.[type]?.level ?? 1),
            hp = state.heroReserveHp?.[side]?.[type] ?? max;
        if (hp < max * RELAUNCH_FROM || !cannons.length || !enemyBase) return false;
        const card = { type, ...LaunchRules.payload(type) };
        const shot =
            nearestShot(cannons, enemies, [card], level) ?? advanceShot(cannons, enemyBase, [card]);
        return bot.fire(shot, card, level, state.tick, true);
    }
}
