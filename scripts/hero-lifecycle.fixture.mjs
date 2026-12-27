import { Unit } from '../src/sim/entities.js';
import { HeroGrowth } from '../src/sim/hero-growth.js';
import { StrategySim } from '../src/sim/strategy-sim.js';
import { GameRuleDefinition } from '../src/core/game-rules.js';
import { HeroDeployment } from '../src/sim/hero-deployment.js';

class HeroLifecycleScenario {
    static run() {
        const sim = StrategySim.createForMatch({
            seed: 135,
            rules: { ...GameRuleDefinition.resolve({ presetId: 'wind-ravines' }), roundNumber: 1 },
            decks: [
                ['grape', 'rice'],
                ['watermelon', 'rice'],
            ],
        });
        try {
            const grape = sim.spawnUnit(0, 'grape', 1400, 2800),
                melon = sim.spawnUnit(1, 'watermelon', 1430, 2800);
            const land = (u, side, sortieId) => {
                sim.seedHeroLevel(side, u.type, 5);
                sim.heroes[side][u.type] = { sortieId, mode: 'advance', unitId: null };
                return HeroDeployment.land(sim, { side, type: u.type, projectileId: sortieId }, u);
            };
            const landed = land(grape, 0, 'p1') && land(melon, 1, 'p2');
            melon.heroPassive.onDamaged(sim, melon, 23);
            grape.heroPassive.lobLanded(sim, grape, grape.x, grape.y, 0);
            grape.heroUltimate.recharge(121);
            const aura = HeroGrowth.unlocked(grape, 'allyAura');
            const ally = sim.spawnUnit(0, 'rice', 1410, 2800);
            grape.heroAura.advance(sim, grape, aura);
            const hadAlly = grape.heroAura.allyIds.includes(ally.id);
            grape.heroAura.removeAlly(ally.id);
            const saved = grape.toState('save');
            const restored = Unit.fromState(saved);
            const independent =
                restored.heroPassive !== grape.heroPassive &&
                restored.heroPassive.puddles[0].sustain !== grape.heroPassive.puddles[0].sustain &&
                restored.heroUltimate !== grape.heroUltimate;
            const exact = JSON.stringify(saved) === JSON.stringify(restored.toState('save'));
            restored.heroPassive.reset();
            restored.heroUltimate.reset();
            const record = grape.releaseHeroGrowth();
            sim.reserveHeroGrowth(0, 'grape', record);
            const transferred =
                grape.heroGrowth === null && sim.takeHeroGrowth(0, 'grape') === record;
            return {
                landed,
                clearedOnLanding: sim.heroGrowth[1].watermelon === null,
                meter: melon.heroPassive.taken,
                puddles: grape.heroPassive.puddles.length,
                ready: grape.heroUltimate.readyTick,
                hadAlly,
                removed: !grape.heroAura.allyIds.includes(ally.id),
                exact,
                independent,
                reset:
                    restored.heroPassive.puddles.length === 0 &&
                    restored.heroUltimate.readyTick === 0,
                transferred,
                valid: HeroGrowth.valid(record),
                snapshotPlain: typeof saved.heroPassive.reset === 'undefined',
            };
        } finally {
            sim.dispose();
        }
    }
}
globalThis.testHeroLifecycle = () => HeroLifecycleScenario.run();
