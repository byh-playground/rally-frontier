// How the campaign's ally AI plays a defence that keeps several cannons (CampaignDefense, the snapshot's `assault`).
// Only the player's side of a campaign match uses it (BotController.runLaunch). Each decision fires at most one shot:
//   1. the enemy nearest a kept cannon: the one the enemy is after first, then the one it turns to next, then others
//   2. a black cannon, or the potato still growing into one
//   3. a range upgrade, while a black cannon is out of reach
//   4. with food to spare, a squad in front of the cannon the enemy is after
import { BuildingDefinition } from '../definitions/buildings.js';
import { LaunchRules } from '../sim/launch-rules.js';

// World units around a kept cannon within which an enemy is answered: the ones the enemy is on its way to, and the rest.
const AWAITED = 650,
    OTHER = 450,
    // A waiting squad stands this far from the cannon toward the enemy's base.
    FRONT = 200,
    // Food in hand, as a multiple of the dearest card, before a squad is sent with nothing to answer.
    SPARE = 2;

export class BotDefense {
    static run(bot, { state, cards, groundDeck, cannons, enemies, hostile, enemyBase, hasIncome }) {
        const { assault } = state,
            level = state.launchRangeLevel[bot.side],
            Controller = bot.constructor,
            distance = Controller.distance,
            answer = (shot) => {
                if (!shot) return false;
                const unit = bot.chooseCombatUnit(
                    shot,
                    state,
                    state.wallet[bot.side],
                    hasIncome,
                    enemies,
                    true,
                );
                return !!unit && bot.fire(shot, unit, level, state.tick, true);
            };
        if (!cannons.length) return;
        const warned = assault.warnTick !== null && state.tick >= assault.warnTick,
            rank = (i) => (i === assault.target ? 0 : warned && i === assault.next ? 1 : 2),
            kept = assault.cannons
                .map((cannon, i) => ({ ...cannon, rank: rank(i) }))
                .filter(({ held }) => held)
                .sort((a, b) => a.rank - b.rank);
        for (const cannon of kept) {
            const reach = cannon.rank < 2 ? AWAITED : OTHER,
                near = enemies
                    .filter((unit) => distance(unit, cannon) <= reach)
                    .sort((a, b) => distance(a, cannon) - distance(b, cannon));
            for (const unit of near)
                if (answer(Controller.shotAt(cannons, unit, groundDeck, level))) return;
        }
        const raisers = hostile.filter((b) => BuildingDefinition.get(b.type).firesVolleys),
            growing = enemies.filter((unit) => unit.rootsAs),
            targets = [...growing, ...raisers];
        if (answer(Controller.nearestShot(cannons, targets, groundDeck, level))) return;
        if (
            level < 2 &&
            targets.length &&
            !Controller.nearestShot(cannons, targets, groundDeck, level) &&
            Controller.nearestShot(cannons, targets, groundDeck, level + 1) &&
            state.wallet[bot.side] >= LaunchRules.upgradeCost(level)
        ) {
            bot.commandExecutor.offer({ type: 'UPGRADE_LAUNCH_RANGE' });
            return;
        }
        const target = assault.cannons[assault.target],
            dearest = Math.max(0, ...cards.map(({ cost }) => cost));
        if (!enemyBase || state.wallet[bot.side] < dearest * SPARE) return;
        const length = distance(target, enemyBase) || 1,
            front = {
                x: target.x + ((enemyBase.x - target.x) / length) * FRONT,
                y: target.y + ((enemyBase.y - target.y) / length) * FRONT,
            };
        answer(Controller.shotAt(cannons, front, groundDeck, level));
    }
}
