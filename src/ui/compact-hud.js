import { RallyLocale } from '../i18n/locale.js';
import { RESOURCES } from './resource-display.js';

// Live-only screen layout. Game state and commands remain owned by LaunchPresentation / the sim.
export class CompactHud {
    constructor(root, redrawMinimap) {
        this.root = root;
        this.redrawMinimap = redrawMinimap;
        this.live = false;
        this.mode = '';
        this.walletExpanded = false;
        this.sideExpanded = false;
        this.mapExpanded = false;
        this.insets = { left: 30, right: 30, top: 120, bottom: 30 };
        this.portrait = matchMedia('(orientation: portrait) and (max-width: 600px)');
        this.landscape = matchMedia('(orientation: landscape) and (max-height: 600px)');
        this.wallet = root.querySelector('#launchWalletToggle');
        this.panel = root.querySelector('#launchWalletPanel');
        this.side = root.querySelector('#campaignSideToggle');
        this.map = root.querySelector('#minimapExpandBtn');
        this.summary = [...this.wallet.querySelectorAll('[data-wallet-summary]')];
        this.topElements = [
            '#launchHud',
            '#campaignObjective',
            '#minimapWrap',
            '#minimapExpandBtn',
            '#enemyBaseArrow',
        ].map((selector) => root.querySelector(selector));
        this.objective = root.querySelector('#campaignObjective');
        this.economy = root.querySelector('.launch-economy');
        this.portrait.addEventListener('change', () => this.syncMode());
        this.landscape.addEventListener('change', () => this.syncMode());
        this.wallet.addEventListener('click', () => this.setWallet(!this.walletExpanded));
        this.side.addEventListener('click', () => this.setSide(!this.sideExpanded));
        this.map.addEventListener('click', () => this.setMap(!this.mapExpanded));
        // Outside dismissal does not consume a battlefield pointer or change the canvas size.
        document.addEventListener('pointerdown', (event) => {
            if (
                this.walletExpanded &&
                !this.wallet.contains(event.target) &&
                !this.panel.contains(event.target)
            )
                this.setWallet(false);
            if (this.sideExpanded && !this.objective.contains(event.target)) this.setSide(false);
        });
        document.addEventListener(
            'keydown',
            (event) => {
                if (event.key !== 'Escape' || !this.mode) return;
                if (this.walletExpanded) this.setWallet(false);
                else if (this.sideExpanded) this.setSide(false);
                else if (this.mapExpanded) this.setMap(false);
                else return;
                event.preventDefault();
                event.stopPropagation();
            },
            true,
        );
    }

    setLive(live) {
        if (this.live === live) return;
        this.live = live;
        this.root.removeAttribute('data-has-fired');
        this.syncMode();
    }

    syncMode() {
        const next = !this.live
            ? ''
            : this.portrait.matches
              ? 'portrait'
              : this.landscape.matches
                ? 'landscape'
                : '';
        if (next === this.mode) return;
        this.mode = next;
        if (next) this.root.dataset.compactHud = next;
        else delete this.root.dataset.compactHud;
        this.setWallet(false);
        this.setSide(false);
        this.setMap(false);
    }

    setWallet(open) {
        this.walletExpanded = !!this.mode && open;
        this.root.toggleAttribute('data-wallet-expanded', this.walletExpanded);
        this.wallet.setAttribute('aria-expanded', String(this.walletExpanded));
    }

    setSide(open) {
        this.sideExpanded = !!this.mode && open;
        this.root.toggleAttribute('data-side-expanded', this.sideExpanded);
        this.side.setAttribute('aria-expanded', String(this.sideExpanded));
    }

    setMap(open) {
        this.mapExpanded = !!this.mode && open;
        this.root.toggleAttribute('data-map-expanded', this.mapExpanded);
        this.map.setAttribute('aria-pressed', String(this.mapExpanded));
        this.map.setAttribute(
            'aria-label',
            RallyLocale.t(this.mapExpanded ? '미니맵 축소' : '미니맵 확대'),
        );
        this.map.textContent = this.mapExpanded ? '↙' : '↗';
        requestAnimationFrame(() => this.redrawMinimap());
    }

    renderSummary(balance, total, limit) {
        if (!this.mode) return;
        const values = [...RESOURCES.map(({ key }) => String(balance[key])), `${total}/${limit}`];
        for (const [index, element] of this.summary.entries()) {
            const value = element.querySelector('.wallet-value');
            if (value.textContent !== values[index]) value.textContent = values[index];
        }
        this.summary[2].toggleAttribute('data-limit', total >= limit);
        this.wallet.setAttribute(
            'aria-label',
            RallyLocale.msg(
                '자원과 인구 상세 · {0} · {1} · {2}',
                `${RallyLocale.t(RESOURCES[0].name)} ${balance.basic}`,
                `${RallyLocale.t(RESOURCES[1].name)} ${balance.premium}`,
                RallyLocale.msg('인구 {0} / {1}{2}', total, limit, ''),
            ),
        );
    }

    confirmLaunch() {
        this.root.setAttribute('data-has-fired', '');
        return this.mode ? this.wallet : null;
    }

    // Read layout once per HUD snapshot, not on every animation frame.
    // The aim gesture retains a copy of these insets for its entire duration.
    measure(canvas) {
        const field = canvas.getBoundingClientRect();
        if (!(field.width > 0 && field.height > 0)) return;
        const visibleRect = (element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 ? rect : null;
        };
        const objective = visibleRect(this.objective);
        if (this.mode && objective) {
            const bottom = `${Math.ceil(objective.bottom - field.top)}px`;
            if (this.root.style.getPropertyValue('--compact-objective-bottom') !== bottom)
                this.root.style.setProperty('--compact-objective-bottom', bottom);
        }
        const top = Math.max(
            30,
            ...this.topElements.map((element) => {
                const rect = visibleRect(element);
                return rect ? rect.bottom - field.top + 12 : 0;
            }),
        );
        const economy = visibleRect(this.economy);
        const overlap =
            economy && economy.top < field.bottom && economy.bottom > field.top
                ? field.bottom - economy.top + 6
                : 0;
        const maxY = Math.max(0, field.height / 2 - 4);
        const maxX = Math.max(0, field.width / 2 - 4);
        this.insets = {
            left: Math.min(30, maxX),
            right: Math.min(30, maxX),
            top: Math.min(top, maxY),
            bottom: Math.min(Math.max(30, overlap), maxY),
        };
    }
}
