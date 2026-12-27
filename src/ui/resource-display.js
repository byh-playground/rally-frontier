import { locale, RallyLocale } from '../i18n/locale.js';
import { SIM_TPS } from '../core/game-rules.js';
import { SimulationTiming } from '../core/simulation-timing.js';
import { LaunchRules } from '../sim/launch-rules.js';

// Shared display rules for both currencies. Amounts are owned by the simulation.
export const RESOURCES = Object.freeze([
    { key: 'basic', name: '식량', symbol: '◆', color: '#9bd7ff', costKey: 'cost' },
    { key: 'premium', name: '기름', symbol: '✦', color: '#f6ca76', costKey: 'premiumCost' },
]);

const INCOME_WINDOW_MS = 5000;
class IncomeWindows {
    #windows = new WeakMap();
    reset(host) {
        this.#windows.delete(host);
    }

    // Read credited totals directly. Comparing the wallet balance would count buying cards
    // against the actual income, while counting active carriers would count undelivered cargo.
    observe(host, s, side, session) {
        const tps = s.tps || SIM_TPS;
        const tick = s.tick;
        const sample = {
            tick,
            basic: s.harvestIncome.basic[side],
            premium: s.harvestIncome.premium[side],
        };
        let window = this.#windows.get(host);
        const last = window?.samples.at(-1);
        if (
            !last ||
            window.session !== session ||
            window.side !== side ||
            window.tps !== tps ||
            tick < last.tick ||
            sample.basic < last.basic ||
            sample.premium < last.premium
        ) {
            window = { session, side, tps, samples: [] };
            this.#windows.set(host, window);
        }
        const { samples } = window;
        if (samples.at(-1)?.tick === tick) samples[samples.length - 1] = sample;
        else samples.push(sample);

        const cutoff = tick - SimulationTiming.time(tps).ceilTicks(INCOME_WINDOW_MS);
        while (samples.length > 1 && samples[1].tick <= cutoff) samples.shift();
        const first = samples[0];
        if (first.tick > cutoff || samples.length < 2) return null;

        // Publications can skip a tick. Interpolate between the observed totals around the
        // boundary so a burst of extra snapshot traffic does not change the averaging window.
        const second = samples[1];
        const fraction = (cutoff - first.tick) / (second.tick - first.tick);
        const rate = (key) =>
            Math.max(
                0,
                ((sample[key] - first[key] - fraction * (second[key] - first[key])) * tps) /
                    (tick - cutoff),
            );
        return { basic: rate('basic'), premium: rate('premium') };
    }
}

export class ResourceDisplay {
    static income = new IncomeWindows();
    static translatePointLabel(label) {
        const numbered = /^(.+) (\d+)$/.exec(label);
        return numbered ? `${RallyLocale.t(numbered[1])} ${numbered[2]}` : RallyLocale.t(label);
    }

    static pointLabel(point) {
        return ResourceDisplay.translatePointLabel(point.label || point.lane);
    }

    static depositName(point, kind) {
        // Map descriptors are part of match identity, so translate their stored names at display time.
        const label = point.label || point.lane;
        const name = kind.key === 'basic' ? label.replace(/보급(?= 거점$)/, kind.name) : label;
        const display = ResourceDisplay.translatePointLabel(name);
        if (name.includes(kind.name)) return display;
        return locale === 'en' && / 거점(?: \d+)?$/.test(name)
            ? `${display} · ${RallyLocale.t(kind.name)}`
            : RallyLocale.msg('{0} {1} 거점', display, RallyLocale.t(kind.name));
    }

    static harvestWorkersByPoint(snapshot, side) {
        const counts = new Map();
        for (const unit of snapshot.units || []) {
            if (unit.alive !== false && unit.side === side && unit.harvestJob) {
                const pointId = unit.harvestJob.pointId;
                counts.set(pointId, (counts.get(pointId) ?? 0) + 1);
            }
        }
        return counts;
    }

    static renderWallet(host, s, side, balance, session) {
        if (!host.childElementCount) {
            host.innerHTML = RESOURCES.map(
                ({ key, symbol, name }) =>
                    `<div class="launch-resource" data-resource="${key}"><span class="launch-resource-name"><span class="ui-resource-symbol">${symbol}</span> ${RallyLocale.t(name)}</span><b class="launch-resource-balance"></b><span class="launch-resource-meter" aria-hidden="true"><span></span></span><span class="launch-resource-state"></span></div>`,
            ).join('');
        }
        const workers = this.harvestWorkersByPoint(s, side);
        const rate = this.income.observe(host, s, side, session);
        for (const [index, { key }] of RESOURCES.entries()) {
            const panel = host.children[index];
            const cap = LaunchRules.walletLimit(key);
            const amount = balance[key];
            const sites = s.capturePoints.filter(
                (point) => point.owner === side && point.resourceType === key,
            );
            const full = cap - amount < LaunchRules.harvestPickupValue;
            panel.querySelector('.launch-resource-balance').textContent = `${amount}/${cap}`;
            panel.style.setProperty(
                '--balance',
                `${Math.min(100, Math.round((100 * amount) / cap))}%`,
            );
            let status;
            if (full) status = RallyLocale.t('한도 대기');
            else if (rate?.[key] > 0)
                status = RallyLocale.msg('최근 5초 +{0}/초', +rate[key].toFixed(1));
            else if (key === 'premium' && !sites.length) status = RallyLocale.t('기름 거점 필요');
            else if (sites.length && !sites.some((point) => workers.has(point.id)))
                status = RallyLocale.t('운반 병력 필요');
            else
                status = rate
                    ? RallyLocale.msg('최근 5초 +{0}/초', 0)
                    : RallyLocale.t('수입 집계 중');
            panel.querySelector('.launch-resource-state').textContent = status;
        }
    }

    static drawDepositMarker(ctx, x, y, radius, type, ownerColor, locked = false) {
        const oil = type === 'premium';
        const kind = oil ? RESOURCES[1] : RESOURCES[0];
        ctx.save();
        if (locked) ctx.globalAlpha *= 0.6;
        ctx.beginPath();
        ctx.arc(x, y, radius + 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#14261d';
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = ownerColor;
        ctx.stroke();

        const arm = radius * 0.28;
        ctx.beginPath();
        ctx.moveTo(x, y - radius);
        if (oil) ctx.lineTo(x + arm, y - arm);
        ctx.lineTo(x + radius, y);
        if (oil) ctx.lineTo(x + arm, y + arm);
        ctx.lineTo(x, y + radius);
        if (oil) ctx.lineTo(x - arm, y + arm);
        ctx.lineTo(x - radius, y);
        if (oil) ctx.lineTo(x - arm, y - arm);
        ctx.closePath();
        ctx.fillStyle = kind.color;
        ctx.fill();
        ctx.restore();
    }

    static costs(price) {
        return RESOURCES.flatMap((kind) =>
            price[kind.costKey] > 0 ? [{ ...kind, amount: price[kind.costKey] }] : [],
        );
    }

    static costText(price, named = false) {
        return (
            this.costs(price)
                .map(
                    ({ name, symbol, amount }) =>
                        `${named ? RallyLocale.t(name) : symbol} ${amount}`,
                )
                .join(' · ') || RallyLocale.t('무료')
        );
    }

    static shortfalls(price, balance) {
        return this.costs(price).filter(({ key, amount }) => balance[key] < amount);
    }

    static shortageText(price, balance) {
        return this.shortfalls(price, balance)
            .map(({ key, name, amount }) =>
                RallyLocale.msg('{0} {1} 부족', RallyLocale.t(name), amount - balance[key]),
            )
            .join(' · ');
    }

    static costMarkup(price) {
        return (
            this.costs(price)
                .map(
                    ({ key, symbol, amount }) =>
                        `<span data-cost-resource="${key}"><span class="ui-resource-symbol">${symbol}</span>${amount}</span>`,
                )
                .join('') || RallyLocale.t('무료')
        );
    }
}
