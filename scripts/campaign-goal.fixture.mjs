import { StrategySim } from '../src/sim/strategy-sim.js';
import { GameRuleDefinition } from '../src/core/game-rules.js';
import { CampaignPace } from '../src/definitions/campaign-pace.js';
import { CAMPAIGN_ACT_STAGES } from '../src/definitions/campaign.js';
import { SideGoal } from '../src/sim/side-goal.js';
globalThis.exerciseOwnedCampaignGoals = () => {
    const selected = new Map();
    for (const stage of CAMPAIGN_ACT_STAGES)
        if (stage.sideGoal && !selected.has(stage.sideGoal.kind))
            selected.set(stage.sideGoal.kind, stage);
    const results = [];
    for (const [kind, stage] of selected) {
        const rules = {
            ...GameRuleDefinition.resolve({ presetId: stage.map ?? 'standard' }),
            campaign: CampaignPace.stageRules(
                stage,
                CampaignPace.campaignPace('normal', 0, stage.paceScale ?? 1),
            ),
        };
        const create = () =>
            StrategySim.createForMatch({
                seed: stage.seed,
                rules,
                decks: [stage.deck, stage.enemyDeck],
                campaignUpgrades: [[], []],
            });
        const original = create(),
            restored = create();
        try {
            original.stepSimulation();
            const saved = original.exportState();
            restored.importState(saved);
            const notShared = original.sideGoal !== restored.sideGoal;
            const states = [];
            for (let i = 0; i < 6; i++) {
                original.stepSimulation();
                restored.stepSimulation();
                states.push(
                    original.checksum() === restored.checksum() &&
                        JSON.stringify(SideGoal.view(original)) ===
                            JSON.stringify(SideGoal.view(restored)),
                );
            }
            results.push({
                kind,
                owned:
                    original.sideGoal instanceof SideGoal && restored.sideGoal instanceof SideGoal,
                notShared,
                savedKeys: Object.keys(saved.sideGoal).sort(),
                states,
            });
        } finally {
            original.dispose();
            restored.dispose();
        }
    }
    return results;
};
