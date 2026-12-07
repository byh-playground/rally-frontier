import { LaunchRules } from './launch-rules.js';

// What each side opens a match with: the one place that decides it. Food and oil, a plain match and a campaign stage,
// the host and the guest all come out of `create`, so no other code sets a wallet at the start of a match.
//   food  LaunchRules.startingWallet for every match. A campaign enemy's food follows the stage's pace
//         (definitions/campaign-pace.js), like its income does.
//   oil   0, unless a campaign stage declares `mission.startingPremium[side]` (the oil to teach its card with).
// Either amount stays within its wallet cap.
export class StartingResources {
    static food(rules, side) {
        const scale = side === 1 ? (rules.campaign?.pace?.incomeScale ?? 1) : 1;
        return Math.min(
            LaunchRules.walletLimit('basic'),
            Math.round(LaunchRules.startingWallet * scale),
        );
    }

    static oil(rules, side) {
        const amount = rules.campaign?.mission?.startingPremium?.[side] ?? 0;
        return Math.min(LaunchRules.walletLimit('premium'), amount);
    }

    static create(rules) {
        const sides = [0, 1];
        return {
            wallet: sides.map((side) => this.food(rules, side)),
            premiumWallet: sides.map((side) => this.oil(rules, side)),
        };
    }
}
