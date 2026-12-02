// Campaign extraShot: extend a burst or a bouncing carrier with additional soldiers.
// A bounce adds another physical leg rather than firing from the cannon again.
import { CampaignUpgrades } from '../campaign-upgrades.js';
import { LaunchRules } from '../launch-rules.js';

export class UpgradeExtraShot {
    // `volley` is the launch's cannon groups (LaunchRules.sharedVolley); the extra shells are added to each.
    static apply(sim, side, type, volley) {
        const spec = CampaignUpgrades.effect(sim, side, type, 'extraShot');
        if (!spec) return;
        const gapMs = LaunchRules.grain(type).fire.gapMs ?? 0;
        for (let g = 0; g < volley.length; g++) {
            const shots = volley[g].shots,
                last = shots[shots.length - 1],
                // This cannon's share of the extra soldiers, then each extra shell's share of that.
                soldiers =
                    Math.floor(spec.soldiers / volley.length) +
                    (g < spec.soldiers % volley.length ? 1 : 0);
            for (let k = 0; k < spec.shots; k++) {
                const count =
                    Math.floor(soldiers / spec.shots) + (k < soldiers % spec.shots ? 1 : 0);
                if (count > 0)
                    shots.push({ ...last, delayMs: last.delayMs + (k + 1) * gapMs, count });
            }
        }
    }
    // How much longer the volley keeps its cannons busy.
    static ms(sim, side, type) {
        const spec = CampaignUpgrades.effect(sim, side, type, 'extraShot');
        return spec ? spec.shots * (LaunchRules.grain(type).fire.gapMs ?? 0) : 0;
    }
}
