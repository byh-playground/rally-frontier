import { ResourceDisplay } from './resource-display.js';
import { BattleGuide } from './battle-ftue.js';
import { locale, RallyLocale } from '../i18n/locale.js';
import { CAMPAIGN_DIFFICULTIES } from '../definitions/campaign-pace.js';
import { SUNSHINE } from '../definitions/roster.js';
import { CampaignActs } from './campaign-acts.js';
import { CampaignPresentation } from './campaign-presentation.js';
import { CampaignScreen } from './campaign-screen.js';
import { UnitCardStats } from './unit-card-stats.js';
import './grain-portrait.js';
import { UNITS, UnitCatalog } from '../units/index.js';
import { DEFAULT_LIVE_ZOOM, MAX_VIEW_ZOOM, ViewZoom } from '../render/view-zoom.js';

// The result line's name of each sunshine item (definitions/roster.js SUNSHINE).
const SUNSHINE_LABELS = Object.freeze({
    firstClear: '처음 클리어',
    sideGoal: '보조 목표',
    hardFirstClear: '어려움',
});

// Launch match screens (title, friend, help, in-game HUD and cards, match menu, result) and their addresses.
// Routes: #/ title, #/versus, #/settings, #/friend, #/online, #/help, #/play, #/play/menu, #/play/help, #/play/<grain> card detail, #/result, and
// and the campaign: #/campaign/intro, #/campaign, #/campaign/<chapter>?stage=<id> (CampaignScreen).
// The game owns matches; this module owns which screen and sheet the address shows, and asks the game through `actions`.
// Campaign styles are not boot-critical: neither the title nor the showcase
// demo needs them, so they load on first campaign/match entry instead of
// competing with the entry graph in index.html.
class CampaignStyles {
    #loaded = false;
    load() {
        if (this.#loaded) return;
        this.#loaded = true;
        for (const file of ['campaign-presentation.css', 'campaign-screen.css']) {
            const style = document.createElement('link');
            style.rel = 'stylesheet';
            style.href = new URL('../styles/' + file, import.meta.url).href;
            document.head.append(style);
        }
    }
}
const campaignStyles = new CampaignStyles();

const SCREENS = new Set([
    'main',
    'versus',
    'settings',
    'friend',
    'online',
    'help',
    'play',
    'result',
]);
const TITLE_SHEETS = Object.freeze({
    versus: 'versusSheet',
    settings: 'settingsSheet',
    friend: 'friendSheet',
    online: 'onlineSheet',
    help: 'launchHelpSheet',
});
// Holding the settings button this long opens the debug mode, which is its own address (`?debug=1`).
const DEBUG_HOLD_MS = 800;
const TITLE_FIRST_FRAME_TIMEOUT_MS = 3000;

export class LaunchScreens {
    // Give the browser a paint opportunity before starting or releasing an expensive
    // scene. The timer also retires resources if animation frames stop in a hidden tab.
    static afterPaint(task) {
        let first, second, fallback;
        let pending = true;
        const cancel = () => {
            pending = false;
            cancelAnimationFrame(first);
            cancelAnimationFrame(second);
            clearTimeout(fallback);
        };
        const run = () => {
            if (!pending) return;
            cancel();
            task();
        };
        first = requestAnimationFrame(() => {
            second = requestAnimationFrame(run);
        });
        fallback = setTimeout(run, 100);
        return cancel;
    }
    static formatNumber(value) {
        return value.toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR');
    }
    static formatClock(ms) {
        const SECONDS = Math.max(0, Math.floor(ms / 1000));
        return `${Math.floor(SECONDS / 60)}:${String(SECONDS % 60).padStart(2, '0')}`;
    }

    static grainInfo(type) {
        return (
            UnitCatalog.card(type)?.card || {
                role: '병사',
                feature: '',
                land: '',
                fire: '',
                notes: [],
            }
        );
    }
    // actions: { onScreen(screen), inMatch(), hasResult(), startAiMatch(), openMenu(), closeMenu(), grains(), grainName(type), grainStats(type),
    //           portraitSource(type), toggleMusic(), musicOn(), toggleEffects(), effectsOn(), createRoom(), joinRoom(code), leaveToTitle() }
    static install({ createNavigation, showcaseSurface, actions }) {
        this.actions = actions;
        this.showcaseSurface = showcaseSurface;
        this.$ = (id) => document.getElementById(id);
        CampaignPresentation.install(this.$);
        this.navigation = createNavigation({
            normalize: (route) =>
                SCREENS.has(route.screen) || route.screen === 'campaign'
                    ? route
                    : { screen: '', item: '', query: '' },
        });
        CampaignScreen.install({
            actions,
            nav: {
                title: () => this.go(''),
                home: () => this.go('campaign'),
                finishIntro: () => {
                    const { screen, item } = this.navigation.snapshot();
                    if (screen === 'campaign' && item === CampaignScreen.introRoute)
                        this.replace('campaign');
                },
                // Picking another stage of the same chapter replaces the address; a new chapter is a step.
                chapter: (id, stageId) => {
                    const route = {
                        screen: 'campaign',
                        item: id,
                        query: stageId ? `stage=${encodeURIComponent(stageId)}` : '',
                    };
                    if (this.navigation.snapshot().item === id) this.navigation.replace(route);
                    else this.navigation.navigate(route);
                },
            },
            difficulty: (host) => this.renderCampaignDifficulty(host),
        });
        this.renderHelp();
        this.bindButtons();
        this.installTitleBattle();
        this.navigation.subscribe((route, { previous }) => this.apply(route, previous), {
            immediate: true,
        });
    }
    // Unit-specific help lives with each unit (src/units/<id>/index.js `help`); the page holds only the slots.
    static renderHelp() {
        const guide = document.querySelector('#launchHelpSheet .help-guide');
        guide.querySelector('[data-help-start-zoom]').textContent =
            ViewZoom.formatViewZoom(DEFAULT_LIVE_ZOOM);
        guide.querySelector('[data-help-max-zoom]').textContent =
            ViewZoom.formatViewZoom(MAX_VIEW_ZOOM);
        const names = UNITS.filter((card) => card.hero).map((card) =>
            RallyLocale.t(card.unit.name),
        );
        for (const slot of guide.querySelectorAll('[data-unit-hero-names]'))
            slot.replaceWith(
                locale === 'en' ? new Intl.ListFormat('en').format(names) : names.join(', '),
            );
        for (const slot of guide.querySelectorAll('[data-unit-help]')) {
            const entries = UNITS.flatMap((card) =>
                card.help.filter((entry) => entry.section === slot.dataset.unitHelp),
            );
            slot.replaceWith(
                ...entries.map(({ summary, paragraphs }) => {
                    const details = document.createElement('details'),
                        title = document.createElement('summary');
                    title.textContent = RallyLocale.t(summary);
                    details.append(title);
                    for (const text of paragraphs) {
                        const p = document.createElement('p');
                        p.textContent = RallyLocale.t(text);
                        details.append(p);
                    }
                    return details;
                }),
            );
        }
    }
    static go(screen, item = '') {
        this.navigation?.navigate({ screen, item, query: '' });
    }
    static replace(screen, item = '') {
        this.navigation?.replace({ screen, item, query: '' });
    }
    static back() {
        this.navigation?.back();
    }
    // The game moved to another screen on its own (match started, result, back to the lobby).
    static syncScreen(screen) {
        if (!this.navigation) {
            return;
        }
        const ROUTE = this.navigation.snapshot();
        if (screen === 'game' && ROUTE.screen !== 'play') {
            this.replace('play');
        } else if (screen === 'result' && ROUTE.screen !== 'result') {
            this.replace('result');
        } else if (screen === 'lobby' && ROUTE.screen === 'result') {
            this.replace('');
        }
    }
    static apply(route, previousRoute) {
        const A = this.actions,
            SCREEN = route.screen,
            ITEM = route.item;
        if (previousRoute?.screen === 'online' && SCREEN !== 'online') A.cancelOnlineSearch();
        // A running match keeps the battlefield: leaving its address opens the menu instead.
        if (SCREEN !== 'play' && A.inMatch()) {
            this.replace('play', 'menu');
            return;
        }
        if (SCREEN === 'play' && !A.inMatch()) {
            if (A.hasResult()) {
                this.replace('result');
                return;
            }
            A.startAiMatch();
        }
        if (SCREEN === 'result' && !A.hasResult()) {
            this.replace('');
            return;
        }
        // The one screen-entry point for metrics: after the redirects above, on the address that stays.
        A.onScreen(SCREEN);
        if (SCREEN === 'versus') this.syncOnlineDeck();
        if (SCREEN === 'online') A.renderOnlineSearch();
        const MENU = SCREEN === 'play' && ITEM === 'menu';
        if (MENU) {
            A.openMenu();
        } else {
            A.closeMenu();
        }
        this.renderSoundButtons();
        const CAMPAIGN = SCREEN === 'campaign';
        if (CAMPAIGN || SCREEN === 'play') campaignStyles.load();
        if (CAMPAIGN && !CampaignScreen.render(ITEM, route.query)) {
            this.replace('campaign');
            return;
        }
        CampaignScreen.show(CAMPAIGN);
        this.renderTitleCampaign();
        const previous = TITLE_SHEETS[previousRoute?.screen] ? previousRoute.screen : null;
        const titleSheet = TITLE_SHEETS[SCREEN];
        this.$('lobby').querySelector('.launch-title-actions').inert = !!titleSheet;
        this.$('titleSettingsBtn').inert = !!titleSheet;
        this.$('titleVersusBtn').setAttribute('aria-expanded', String(SCREEN === 'versus'));
        this.showSheet('versusSheet', SCREEN === 'versus');
        this.showSheet('onlineSheet', SCREEN === 'online');
        this.setInspect(false);
        if (SCREEN === 'friend') this.syncFriendDeckChoice();
        this.showSheet('friendSheet', SCREEN === 'friend');
        this.showSheet('settingsSheet', SCREEN === 'settings');
        this.showSheet(
            'launchHelpSheet',
            SCREEN === 'help' || (SCREEN === 'play' && ITEM === 'help'),
        );
        const CARD = SCREEN === 'play' && A.grains().includes(ITEM) ? ITEM : null;
        if (CARD) this.renderCardDetail(CARD);
        else if (this.cardDetail?.host === this.$('cardDetail')) this.closeCardDetail();
        this.showSheet('cardSheet', !!CARD);
        if (titleSheet && previous !== SCREEN) {
            this.$(titleSheet).querySelector('button:not(:disabled), select')?.focus();
        } else if (SCREEN === 'main' && previous) {
            const trigger = ['versus', 'friend', 'online'].includes(previous)
                ? 'titleVersusBtn'
                : 'titleSettingsBtn';
            // Wait until the browser has applied the removal of inert and the sheet is hidden.
            requestAnimationFrame(() => {
                if (this.navigation.snapshot().screen === 'main')
                    this.$(trigger).focus({ preventScroll: true });
            });
        }
        if (CARD) this.$('cardDetail').querySelector('[data-sheet-close]')?.focus();
        else if (this.cardDetailTrigger) {
            if (SCREEN === 'play' && !ITEM && this.cardDetailTrigger.isConnected)
                this.cardDetailTrigger.focus();
            this.cardDetailTrigger = null;
        }
    }
    // The music and effects switches, in the settings and in the match menu.
    static renderTitleCampaign() {
        const { roster, campaignProgress } = this.actions;
        const cleared = roster.clearedStages;
        const stages = CampaignActs.chapters.flatMap((chapter) => chapter.stages);
        const total = stages.length;
        const done = stages.filter((stage) => cleared.has(stage.id)).length;
        const complete = done === total;
        const started = done > 0 || !campaignProgress.needsIntroduction;
        const button = this.$('campaignBtn');
        button.querySelector('span').textContent = RallyLocale.t(
            complete ? '캠페인 다시 보기' : started ? '캠페인 이어하기' : '캠페인 시작',
        );
        button.querySelector('small').textContent = started
            ? RallyLocale.msg('{0}/{1}판 해방', done, total)
            : RallyLocale.t('병종을 익히고 해금하세요');
    }

    static openTitleCampaign() {
        campaignStyles.load();
        const { roster, campaignProgress } = this.actions;
        if (campaignProgress.needsIntroduction) {
            this.go('campaign', CampaignScreen.introRoute);
            return;
        }
        const cleared = roster.clearedStages;
        const available = CampaignActs.chapters.filter((chapter) =>
            CampaignActs.nextIn(chapter, cleared),
        );
        if (cleared.size && available.length === 1) {
            this.go('campaign', available[0].id);
            return;
        }
        this.go('campaign');
    }

    static renderSoundButtons() {
        const A = this.actions,
            music = RallyLocale.t(A.musicOn() ? '음악 끄기' : '음악 켜기'),
            effects = RallyLocale.t(A.effectsOn() ? '효과음 끄기' : '효과음 켜기');
        for (const id of ['settingsMusicBtn', 'matchMenuMusicBtn']) this.$(id).textContent = music;
        for (const id of ['settingsEffectsBtn', 'matchMenuEffectsBtn'])
            this.$(id).textContent = effects;
    }
    static showSheet(id, on) {
        this.$(id).classList.toggle('hidden', !on);
    }
    static syncOnlineDeck() {
        const size = this.actions.onlineDeckSize();
        this.$('onlineDeckSummary').textContent = size
            ? RallyLocale.msg('내 덱 · {0}장', size)
            : RallyLocale.t('추천 덱으로 출전');
    }

    static syncFriendDeckChoice() {
        const size = this.actions.ownDeckSize(),
            own = this.$('friendDeckOwn');
        own.disabled = size === 0;
        this.$('friendDeckOwnLabel').textContent = size
            ? RallyLocale.msg('내 덱 · {0}장', size)
            : RallyLocale.t('내 덱 · 비어 있음');
        if (own.disabled) this.$('friendDeckRandom').checked = true;
    }
    // A tap opens the settings; a long press goes to the debug mode's address.
    static bindSettingsButton(button) {
        let timer = 0,
            held = false;
        const release = () => clearTimeout(timer);
        button.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;
            held = false;
            release();
            timer = setTimeout(() => {
                held = true;
                location.assign(`${location.pathname}?debug=1`);
            }, DEBUG_HOLD_MS);
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave'])
            button.addEventListener(type, release);
        button.addEventListener('contextmenu', (event) => event.preventDefault());
        button.onclick = () => {
            if (!held) this.go('settings');
        };
    }
    static inspecting = false;

    static setInspect(open) {
        this.inspecting = open;
        this.$('launchHand').toggleAttribute('data-inspecting', open);
        this.$('launchInspectBtn').setAttribute('aria-pressed', String(open));
        this.$('launchInspectBtn').setAttribute(
            'aria-label',
            RallyLocale.t(open ? '정보를 볼 병종을 선택하세요' : '병종 정보'),
        );
    }

    static friendDeckMode() {
        return this.$('friendDeckRandom').checked ? 'random' : 'own';
    }
    static bindButtons() {
        const A = this.actions,
            $ = this.$;
        // A start that failed leaves the address on #/play, so the button starts again without an address change.
        $('gameStartBtn').onclick = () => {
            A.selectCampaign(null);
            if (this.navigation.snapshot().screen === 'play') A.startAiMatch();
            else this.go('play');
        };
        $('campaignBtn').onclick = () => this.openTitleCampaign();
        $('titleVersusBtn').onclick = () => this.go('versus');
        $('onlineMatchBtn').onclick = () => {
            this.go('online');
            A.startOnlineMatch();
        };
        $('onlineMatchRetry').onclick = () => A.startOnlineMatch();
        $('onlineMatchKeepWaiting').onclick = () => {
            $('onlineMatchCancel').focus();
            A.keepOnlineWaiting();
        };
        $('onlineMatchAi').onclick = () => {
            A.selectCampaign(null);
            this.replace('play');
        };
        $('onlineMatchCancel').onclick = () => this.closeSheet();
        $('onlineDeckEdit').onclick = () => A.openRewardDeck();
        $('deckDialog').addEventListener('close', () => this.syncOnlineDeck());
        $('friendMatchBtn').onclick = () => this.go('friend');
        this.bindSettingsButton($('titleSettingsBtn'));
        $('settingsHelpBtn').onclick = () => this.go('help');
        $('friendCreateBtn').onclick = () => {
            const deckMode = this.friendDeckMode();
            this.replace('');
            A.createRoom(deckMode);
        };
        $('friendJoinBtn').onclick = () => {
            const CODE = $('friendCodeInput').value.replace(/\D/g, '').slice(0, 4);
            if (CODE.length !== 4) {
                $('friendCodeInput').focus();
                return;
            }
            const deckMode = this.friendDeckMode();
            this.replace('');
            A.joinRoom(CODE, deckMode);
        };
        $('friendCodeInput').oninput = (e) => {
            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
        };
        // The menu can close without an address change (Esc), so a tap on the same address opens it directly.
        $('matchMenuBtnGame').onclick = () =>
            this.navigation.snapshot().item === 'menu' ? A.openMenu() : this.go('play', 'menu');
        $('matchMenuHelpBtn').onclick = () => this.replace('play', 'help');
        for (const [ids, toggle] of [
            [['settingsMusicBtn', 'matchMenuMusicBtn'], () => A.toggleMusic()],
            [['settingsEffectsBtn', 'matchMenuEffectsBtn'], () => A.toggleEffects()],
        ])
            for (const id of ids)
                $(id).onclick = () => {
                    toggle();
                    this.renderSoundButtons();
                };
        for (const id of ['matchMenuContinueBtn', 'matchMenuCloseBtn', 'matchMenuBackdrop']) {
            $(id).onclick = () => this.replace('play');
        }
        for (const id of [
            'versusSheet',
            'friendSheet',
            'onlineSheet',
            'settingsSheet',
            'launchHelpSheet',
            'cardSheet',
        ]) {
            $(id).addEventListener('click', (e) => {
                if (e.target.id === id || e.target.closest('[data-sheet-close]')) {
                    this.closeSheet();
                }
            });
        }
        document.addEventListener('keydown', (event) => {
            const sheet = TITLE_SHEETS[this.navigation.snapshot().screen];
            if (!sheet || !['Escape', 'Tab'].includes(event.key)) return;
            if (event.key === 'Escape') {
                // The install guide sits above the settings sheet and owns its own Escape.
                if (!$('installGuideModal').classList.contains('hidden')) return;
                this.closeSheet();
                event.preventDefault();
                return;
            }
            if (!$('installGuideModal').classList.contains('hidden')) return;
            const focusable = [
                ...$(sheet).querySelectorAll('button, select, input, summary, [tabindex]'),
            ].filter(
                (element) =>
                    !element.disabled && element.tabIndex >= 0 && element.getClientRects().length,
            );
            if (!focusable.length) return;
            const index = focusable.indexOf(document.activeElement);
            if (index < 0 || (event.shiftKey ? index === 0 : index === focusable.length - 1)) {
                (event.shiftKey ? focusable.at(-1) : focusable[0]).focus();
                event.preventDefault();
            }
        });
        $('launchInspectBtn').onclick = () => this.setInspect(!this.inspecting);
        $('launchCards').addEventListener(
            'click',
            (e) => {
                const INFO = e.target.closest('[data-card-info]');
                if (INFO) {
                    e.stopPropagation();
                    this.cardDetailTrigger = $('launchInspectBtn');
                    this.setInspect(false);
                    this.go('play', INFO.dataset.cardInfo);
                }
            },
            true,
        );
        document.addEventListener('pointerdown', (event) => {
            if (
                this.inspecting &&
                !$('launchCards').contains(event.target) &&
                !$('launchInspectBtn').contains(event.target)
            )
                this.setInspect(false);
        });
        document.addEventListener(
            'keydown',
            (event) => {
                if (event.key !== 'Escape' || !this.inspecting) return;
                this.setInspect(false);
                $('launchInspectBtn').focus();
                event.preventDefault();
                event.stopPropagation();
            },
            true,
        );
        $('resultTitleBtn').onclick = () => A.leaveToTitle();
        $('resultDeckBtn').onclick = () => A.openRewardDeck(this.resultReward);
        // The next stage opens on its chapter's screen.
        $('resultNextCampaignBtn').onclick = () =>
            A.openCampaignStage(
                CampaignActs.chapterOf(this.resultNextStage).id,
                this.resultNextStage.id,
            );
    }
    // The difficulty toggle (above the list, or on the new campaign's briefing): one of three, remembered in the
    // roster save.
    static renderCampaignDifficulty(host) {
        const picked = this.actions.difficulty();
        host.replaceChildren(
            ...CAMPAIGN_DIFFICULTIES.map(({ id, title }) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'campaign-difficulty-option';
                button.textContent = RallyLocale.t(title);
                button.dataset.difficulty = id;
                button.setAttribute('aria-pressed', String(id === picked));
                button.onclick = async () => {
                    if (id !== this.actions.difficulty()) await this.actions.setDifficulty(id);
                    this.renderCampaignDifficulty(host);
                    host.querySelector(`[data-difficulty="${id}"]`)?.focus();
                };
                return button;
            }),
        );
    }
    // `stage` is the won campaign stage (null outside the campaign or on a loss): a new-campaign stage shows its story.
    static renderCampaignResult(nextStage, stage = null) {
        const $ = this.$;
        const story = $('resultCampaignStory');
        story.hidden = !stage?.story;
        story.innerHTML = stage?.story ? CampaignScreen.storyMarkup(stage, { result: true }) : '';
        this.resultNextStage = nextStage;
        const nextButton = $('resultNextCampaignBtn');
        nextButton.hidden = !nextStage;
        const preview = $('resultNextCampaignPreview');
        const teaser = nextStage?.story?.resultPreview;
        const count = nextStage?.sideGoal?.count;
        const showPreview = Boolean(teaser && Number.isSafeInteger(count) && count > 0);
        preview.hidden = !showPreview;
        if (showPreview) {
            $('resultNextCampaignTitle').textContent = RallyLocale.t(nextStage.title);
            $('resultNextCampaignGoal').textContent =
                `${RallyLocale.t('보조 목표')} · ${RallyLocale.msg(teaser, count)}`;
            nextButton.setAttribute('aria-describedby', preview.id);
        } else nextButton.removeAttribute('aria-describedby');
        $('rematchBtn').hidden = !!nextStage;
        this.renderCampaignReward(null);
    }

    static renderCampaignReward(reward) {
        const $ = this.$;
        this.resultReward = reward;
        $('resultCampaignReward').hidden = !reward;
        if (!reward) return;
        $('resultRewardText').textContent = RallyLocale.msg(
            '{0} 카드를 얻었어요',
            RallyLocale.t(this.actions.grainName(reward)),
        );
        const portrait = $('resultRewardPortrait');
        portrait.removeAttribute('src');
        this.actions.portraitSource(reward).then(
            (src) => {
                if (this.resultReward === reward) portrait.src = src;
            },
            () => {},
        );
    }
    // The sunshine a new-campaign result paid (Roster.recordClear: { sunshine, paid }), one line on the result screen;
    // nothing paid (a replay of a cleared stage, or no result yet) hides it.
    static renderCampaignSunshine(result) {
        const line = this.$('resultSunshine');
        line.hidden = !result?.sunshine;
        if (line.hidden) return;
        line.textContent = `☀ +${result.sunshine} · ${result.paid
            .map((key) => `${RallyLocale.t(SUNSHINE_LABELS[key])} ${SUNSHINE[key]}`)
            .join(' · ')}`;
    }
    static closeSheet() {
        const ROUTE = this.navigation.snapshot();
        this.replace(
            ROUTE.screen === 'play'
                ? 'play'
                : ['friend', 'online'].includes(ROUTE.screen)
                  ? 'versus'
                  : '',
        );
    }
    static closeTitleBattle() {
        this.cancelTitlePrepare?.();
        this.cancelTitlePrepare = null;
        const mount = this.titleBattleMount;
        this.titleBattleMount = null;
        mount?.dispose();
    }

    static titleLobbyVisible() {
        const lobby = this.$('lobby');
        return !lobby.inert && !lobby.classList.contains('hidden');
    }

    static canPlayTitleBattle(lobbyVisible = this.titleLobbyVisible()) {
        return (
            lobbyVisible &&
            !this.titleBattleMotion.matches &&
            !this.$('deckDialog').open &&
            !document.hidden &&
            !this.cardDetail
        );
    }

    static async prepareTitleBattle({ underBootGate = false } = {}) {
        const host = this.$('titleBattle');
        if (
            !this.canPlayTitleBattle() ||
            (!underBootGate && document.body.classList.contains('boot-loading')) ||
            this.titleBattleMount ||
            host.hasAttribute('data-unavailable') ||
            !host.clientWidth ||
            !host.clientHeight
        )
            return;
        let mount, firstFrameTimeout;
        const fail = (error) => {
            if (mount && this.titleBattleMount !== mount) return;
            host.setAttribute('data-unavailable', '');
            this.closeTitleBattle();
            console.error(error);
        };
        try {
            mount = this.showcaseSurface.mount({
                container: host,
                scene: { kind: 'title', onError: fail },
                active: true,
            });
            this.titleBattleMount = mount;
            if (!(await mount.ready) || this.titleBattleMount !== mount) return;
            this.syncTitleBattle();
            if (underBootGate) {
                // The optional scene can prepare successfully and then lose its WebGL
                // context before presenting. Start this deadline after preparation.
                await Promise.race([
                    mount.presented,
                    new Promise((_, reject) => {
                        firstFrameTimeout = setTimeout(
                            () => reject(new Error('타이틀 전투 첫 프레임 대기 시간 초과')),
                            TITLE_FIRST_FRAME_TIMEOUT_MS,
                        );
                    }),
                ]);
            }
        } catch (error) {
            fail(error);
        } finally {
            clearTimeout(firstFrameTimeout);
        }
    }
    static installTitleBattle() {
        const LOBBY = this.$('lobby');
        const DECK = this.$('deckDialog');
        const HOST = this.$('titleBattle');
        const MOTION = (this.titleBattleMotion = matchMedia('(prefers-reduced-motion: reduce)'));
        const sync = () => {
            const lobbyVisible = this.titleLobbyVisible();
            const active = this.canPlayTitleBattle(lobbyVisible);
            const loading = document.body.classList.contains('boot-loading');
            // A paused optional scene cannot present its first frame to boot. Disposing settles
            // that wait if the player leaves the title, hides the tab, or changes motion settings.
            if (!lobbyVisible || (loading && !active)) this.closeTitleBattle();
            if (!active || loading) {
                this.cancelTitlePrepare?.();
                this.cancelTitlePrepare = null;
            } else if (
                !this.titleBattleMount &&
                !HOST.hasAttribute('data-unavailable') &&
                !this.cancelTitlePrepare
            ) {
                this.cancelTitlePrepare = LaunchScreens.afterPaint(() => {
                    this.cancelTitlePrepare = null;
                    void this.prepareTitleBattle();
                });
            }
            this.titleBattleMount?.setActive(active);
            this.cardDetail?.syncPlayback?.();
        };
        this.syncTitleBattle = sync;
        new MutationObserver(sync).observe(LOBBY, {
            attributes: true,
            attributeFilter: ['class', 'inert'],
        });
        new MutationObserver(sync).observe(document.body, {
            attributes: true,
            attributeFilter: ['class'],
        });
        // The title is behind a modal deck, so don't run or recreate its battle
        // every time the player opens and closes a card's detail.
        new MutationObserver(sync).observe(DECK, {
            attributes: true,
            attributeFilter: ['open'],
        });
        document.addEventListener('visibilitychange', sync);
        MOTION.addEventListener('change', sync);
    }
    // Card buttons with face portraits and, on an ammo card, its round dots and recharge bar (CardAmmo); the game
    // keeps their selected/unaffordable/ammo-empty classes, spent dots and bar fill.
    static cardMarkup(type, hero) {
        const A = this.actions,
            STATS = A.grainStats(type),
            NAME = RallyLocale.t(A.grainName(type)),
            AMMO = STATS.ammo
                ? `<span class="launch-card-ammo" aria-hidden="true"><span class="launch-card-rounds">${'<i></i>'.repeat(STATS.ammo.max)}</span><span class="launch-card-charge"></span></span>`
                : '';
        return `<div class="launch-card-slot"><button type="button" class="launch-card" data-launch-card="${type}">${AMMO}${hero ? '' : BattleGuide.patternMarkup(type)}<img class="launch-card-portrait" data-portrait="${type}" alt=""><b><span class="launch-card-name">${NAME}</span>${hero ? '' : ` <span class="launch-card-count">×${STATS.count}</span>`}</b><em>${ResourceDisplay.costMarkup(STATS)}</em></button><button type="button" class="launch-card-info" data-card-info="${type}" aria-label="${RallyLocale.msg('{0} 상세', NAME)}">i</button></div>`;
    }
    static fillCardPortraits(host) {
        for (const IMG of host.querySelectorAll('img[data-portrait]')) {
            this.actions.portraitSource(IMG.dataset.portrait).then(
                (src) => (IMG.src = src),
                () => {},
            );
        }
    }
    static renderCardDetail(type, host = this.$('cardDetail')) {
        if (this.cardDetail?.type === type && this.cardDetail.host === host)
            return this.cardDetail.close;
        this.closeCardDetail(false);
        const A = this.actions,
            copy = this.grainInfo(type),
            stats = UnitCardStats.unitCardStats(type, A.grainRangeLevel(), copy, A.heroLevel(type)),
            sections = ['소개', '병력', '포탄'].map(RallyLocale.t);
        const detail = new UnitCardDetail(this, type, host);
        this.cardDetail = detail;
        const renderStats = (groups) =>
            `<div class="unit-stat-groups">${groups
                .map(
                    ([title, rows, notes = []]) =>
                        `<section class="unit-stat-group"><h3>${RallyLocale.t(title)}</h3><dl>${rows.map(([label, value]) => `<div><dt>${RallyLocale.t(label)}</dt><dd>${RallyLocale.t(value)}</dd></div>`).join('')}</dl>${notes.map((line) => `<p>${RallyLocale.t(line)}</p>`).join('')}</section>`,
                )
                .join('')}</div>`;
        const panels = [
            `<div class="launch-unit-showcase"></div><p>${RallyLocale.t(copy.airNote ?? copy.notes[0] ?? copy.feature)}</p>`,
            renderStats(stats.troop),
            `<p class="unit-stat-note">${RallyLocale.t('대포 1대 · 현재 사거리 강화 기준')}</p>${renderStats(stats.shell)}`,
        ];
        host.innerHTML = `<div class="launch-detail"><img data-portrait="${type}" alt=""><div><h2>${RallyLocale.t(A.grainName(type))}</h2><p>${RallyLocale.t(copy.role)}</p></div></div>
<div class="deck-tabs" role="tablist" aria-label="${RallyLocale.t('병종 정보')}">${sections.map((label, index) => `<button type="button" role="tab" id="${host.id}-tab-${index}" aria-controls="${host.id}-panel-${index}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join('')}</div>
${panels.map((body, index) => `<section class="unit-info-panel" role="tabpanel" id="${host.id}-panel-${index}" aria-labelledby="${host.id}-tab-${index}"${index === 0 ? '' : ' hidden'}>${body}</section>`).join('')}
<button type="button" class="launch-btn primary" data-sheet-close>${RallyLocale.t('닫기')}</button>`;
        this.bindCardDetailTabs(detail);
        this.fillCardPortraits(host);
        const panel = host.querySelector('.launch-unit-showcase');
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        if (motion.matches) {
            panel.dataset.static = 'true';
            const play = document.createElement('button');
            play.type = 'button';
            play.className = 'launch-btn';
            play.textContent = RallyLocale.t('소개 재생');
            play.addEventListener('click', () => void detail.startShowcase(panel, motion, true), {
                once: true,
            });
            panel.append(play);
            this.syncTitleBattle?.();
        } else void detail.startShowcase(panel, motion, false);
        return detail.close;
    }

    static bindCardDetailTabs(detail) {
        const tabs = [...detail.host.querySelectorAll('[role="tab"]')],
            panels = [...detail.host.querySelectorAll('[role="tabpanel"]')];
        const select = (index) => {
            detail.selectTab(index);
            tabs.forEach((tab, i) => {
                tab.setAttribute('aria-selected', String(i === index));
                tab.tabIndex = i === index ? 0 : -1;
                panels[i].hidden = i !== index;
            });
            detail.syncPlayback?.();
        };
        tabs.forEach((tab, index) => {
            tab.addEventListener('click', () => select(index));
            tab.addEventListener('keydown', (event) => {
                let next;
                if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
                else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
                else if (event.key === 'Home') next = 0;
                else if (event.key === 'End') next = tabs.length - 1;
                else return;
                event.preventDefault();
                select(next);
                tabs[next].focus();
            });
        });
    }

    static closeCardDetail(resumeTitle = true) {
        const detail = this.cardDetail;
        if (!detail) return;
        this.cardDetail = null;
        detail.release();
        if (resumeTitle) this.syncTitleBattle?.();
    }

    static landingLabel(type) {
        return RallyLocale.t(UnitCatalog.card(type)?.card.land || '');
    }
    // Top HUD: both main bases' health and the elapsed match time. enemyDirection is null while the base is on screen.
    static renderHud({ myHpPct, enemyHpPct, elapsedMs, enemyDirection }) {
        const $ = this.$;
        for (const [id, hp, label] of [
            ['launchHudMine', myHpPct, '나 ♥ {0}%'],
            ['launchHudEnemy', enemyHpPct, '적 ♥ {0}%'],
        ]) {
            const team = $(id);
            const value = team.querySelector('.launch-team-health');
            const percent = `${hp}%`;
            if (value.textContent !== percent) {
                value.textContent = percent;
                team.style.setProperty('--base-hp', percent);
            }
            team.setAttribute('aria-label', RallyLocale.msg(label, hp));
        }
        $('launchHudTime').textContent = LaunchScreens.formatClock(elapsedMs);
        const ARROW = $('enemyBaseArrow');
        ARROW.classList.toggle('hidden', !enemyDirection);
        if (enemyDirection) {
            ARROW.querySelector('i').style.transform = `rotate(${enemyDirection.angle}rad)`;
            ARROW.querySelector('b').textContent = RallyLocale.msg(
                '적 본진 {0}',
                LaunchScreens.formatNumber(Math.round(enemyDirection.distance)),
            );
        }
    }
    // What is announced off screen (a black fog gathering, the enemy's next target): one badge each on the screen
    // edge, pointing at its place, with the seconds left; a tap moves the camera there. `alerts` = [{ id, kind:
    // 'fog'|'target', left, top, angle, seconds, focus }] in page px of the battlefield box (left/top), or [].
    static renderMapAlerts(alerts) {
        const host = this.$('mapAlerts');
        const wanted = new Set(alerts.map((alert) => alert.id));
        for (const badge of [...host.children])
            if (!wanted.has(badge.dataset.alert)) badge.remove();
        for (const alert of alerts) {
            let badge = host.querySelector(`[data-alert="${alert.id}"]`);
            if (!badge) {
                badge = document.createElement('button');
                badge.type = 'button';
                badge.className = `map-alert map-alert-${alert.kind}`;
                badge.dataset.alert = alert.id;
                badge.innerHTML = '<i aria-hidden="true"></i><b></b>';
                host.append(badge);
            }
            badge.onclick = alert.focus;
            badge.style.left = `${alert.left}px`;
            badge.style.top = `${alert.top}px`;
            badge.querySelector('i').style.transform = `rotate(${alert.angle}rad)`;
            const text = String(alert.seconds);
            if (badge.querySelector('b').textContent !== text)
                badge.querySelector('b').textContent = text;
            badge.setAttribute(
                'aria-label',
                alert.kind === 'fog'
                    ? RallyLocale.msg(
                          '검은 안개 {0}초 뒤 등장, 누르면 그 자리로 이동',
                          alert.seconds,
                      )
                    : alert.kind === 'cannon'
                      ? RallyLocale.msg(
                            '검은 감자 {0}초 뒤 착지, 누르면 그 자리로 이동',
                            alert.seconds,
                        )
                      : RallyLocale.msg(
                            '적의 다음 목표, {0}초 뒤 전환. 누르면 그 자리로 이동',
                            alert.seconds,
                        ),
            );
        }
    }
    // Label over the landing ring while aiming; at is the ring centre in page pixels, or null when not aiming.
    static renderAimLabel(
        at,
        type,
        maxReach,
        cannonCount,
        passengerCount,
        { showVolleyHint = false, charge = null, cannonLoads = [] } = {},
    ) {
        const LABEL = this.$('aimLabel');
        LABEL.classList.toggle('hidden', !at);
        if (!at) return;
        const SHARED = cannonCount > 1,
            NAME = RallyLocale.t(this.actions.grainName(type)),
            STATS = this.actions.grainStats(type),
            BONUS = passengerCount - STATS.count,
            TEXT = SHARED
                ? RallyLocale.msg(
                      '{0}대 · {1}명{2}',
                      cannonCount,
                      passengerCount,
                      BONUS > 0 ? ' (+' + BONUS + ')' : '',
                  )
                : RallyLocale.msg('{0} ×{1}', NAME, passengerCount),
            CUE = charge?.label ?? '',
            HINT = showVolleyHint && SHARED ? RallyLocale.t('비용 1회 · 나눠 싣기') : '',
            LOADS = SHARED ? RallyLocale.msg('대포별 {0}명', cannonLoads.join(' / ')) : '';
        LABEL.classList.toggle('shared', SHARED);
        LABEL.dataset.chargePhase = charge?.phase ?? 'charging';
        LABEL.style.setProperty('--launch-charge', (charge?.power ?? 0) * 100 + '%');
        const line =
            charge?.phase === 'overheated'
                ? CUE
                : [TEXT, LOADS, HINT, CUE].filter(Boolean).join(' · ');
        if (LABEL.textContent !== line) LABEL.textContent = line;
        LABEL.title =
            RallyLocale.t(UnitCatalog.card(type)?.card.fire || this.landingLabel(type)) +
            ' · ' +
            RallyLocale.msg('최대 사거리 {0}', LaunchScreens.formatNumber(maxReach));
        // A single compact badge, clamped within the existing battlefield, not a HUD row.
        LABEL.style.setProperty('--aim-x', Math.round(at.x) + 'px');
        LABEL.style.setProperty('--aim-y', Math.round(at.y) + 'px');
    }
    static renderResult({ durationMs, launches, sent, kills, unitStats, deck, partial = false }) {
        const $ = this.$;
        $('resultStats').innerHTML =
            `<div>${RallyLocale.t('경기 시간')}<b>${LaunchScreens.formatClock(durationMs)}</b></div><div>${RallyLocale.t('발사', 'stats')}<b>${RallyLocale.msg('{0}회', launches)}</b></div><div>${RallyLocale.t('내보낸 병사')}<b>${sent}</b></div><div>${RallyLocale.t('처치')}<b>${kills}</b></div>`;
        const section = $('resultByUnit'),
            rows = $('resultByUnitRows');
        rows.replaceChildren();
        section.hidden = !unitStats;
        $('resultByUnitPartial').hidden = !partial;
        if (!unitStats) return;
        const types = new Set([...this.actions.grains(), ...deck, ...Object.keys(unitStats)]);
        for (const type of types) {
            const stat = unitStats[type];
            if (!stat || (!deck.includes(type) && !Object.values(stat).some((value) => value > 0)))
                continue;
            const row = document.createElement('tr');
            const name = document.createElement('th');
            name.scope = 'row';
            name.textContent = RallyLocale.t(this.actions.grainName(type));
            row.append(name);
            for (const value of [
                stat.deployed,
                stat.kills,
                stat.unitDamage + stat.buildingDamage,
            ]) {
                const cell = document.createElement('td');
                cell.textContent = LaunchScreens.formatNumber(value);
                row.append(cell);
            }
            const damage = row.lastElementChild;
            damage.title = RallyLocale.msg(
                '병사 {0} · 건물 {1}',
                LaunchScreens.formatNumber(stat.unitDamage),
                LaunchScreens.formatNumber(stat.buildingDamage),
            );
            damage.setAttribute(
                'aria-label',
                RallyLocale.msg(
                    '유효 피해 {0}, 병사 {1}, 건물 {2}',
                    damage.textContent,
                    stat.unitDamage,
                    stat.buildingDamage,
                ),
            );
            rows.append(row);
        }
    }
}

class UnitCardDetail {
    #screen;
    tabIndex = 0;
    constructor(screen, type, host) {
        this.#screen = screen;
        this.type = type;
        this.host = host;
    }
    close = () => {
        if (this.#screen.cardDetail === this) this.#screen.closeCardDetail();
    };
    selectTab(index) {
        this.tabIndex = index;
    }
    release() {
        this.cancelPrepare?.();
        this.cancelPrepare = null;
        const mount = this.mount;
        this.mount = null;
        this.syncPlayback = null;
        if (mount) {
            // A pending import must abort immediately. A live scene stops now,
            // while the heavier GPU/scene release runs after the sheet closes.
            mount.setActive(false);
            if (this.prepared) LaunchScreens.afterPaint(() => mount.dispose());
            else mount.dispose();
        }
    }
    startShowcase(panel, motion, manual) {
        const detail = this;
        if (this.#screen.cardDetail !== this) return;
        delete panel.dataset.static;
        panel.innerHTML = `<p role="status">${RallyLocale.t('소개를 준비하고 있어요.')}</p>`;
        let mount;
        const active = () =>
            this.#screen.cardDetail === detail &&
            detail.tabIndex === 0 &&
            !document.hidden &&
            (manual || !motion.matches);
        const fail = (error) => {
            if (this.#screen.cardDetail !== detail || (mount && detail.mount !== mount)) return;
            detail.mount = null;
            detail.syncPlayback = null;
            mount?.dispose();
            panel.dataset.static = 'true';
            panel.innerHTML = `<p role="status">${RallyLocale.t('소개를 불러오지 못했어요.')}</p>`;
            console.error(error);
            this.#screen.syncTitleBattle?.();
        };
        const prepare = async () => {
            detail.cancelPrepare = null;
            if (!active()) return;
            try {
                this.#screen.closeTitleBattle();
                mount = this.#screen.showcaseSurface.mount({
                    container: panel,
                    scene: { kind: 'unit', unitType: detail.type, onError: fail },
                });
                detail.mount = mount;
                detail.syncPlayback();
                if (!(await mount.ready)) return;
                if (this.#screen.cardDetail !== detail || detail.mount !== mount) return;
                detail.prepared = true;
                if (
                    (await mount.presented) &&
                    this.#screen.cardDetail === detail &&
                    detail.mount === mount
                ) {
                    panel.querySelector('p')?.remove();
                }
            } catch (error) {
                fail(error);
            }
        };
        detail.syncPlayback = () => {
            const playing = active();
            if (detail.mount) {
                detail.mount.setActive(playing);
            } else if (!playing) {
                detail.cancelPrepare?.();
                detail.cancelPrepare = null;
            } else if (!detail.cancelPrepare) {
                detail.cancelPrepare = LaunchScreens.afterPaint(() => void prepare());
            }
        };
        // Stop the background title immediately, then let the sheet paint first.
        this.#screen.syncTitleBattle?.();
        detail.syncPlayback();
    }
}
