import { MAP_THEMES } from '../definitions/map-themes.js';
import { Blight } from '../sim/blight.js';
import { ShowcaseSurface } from '../ui/showcase-host.js';
import {
    BlightFieldProbe,
    BlightProbe,
    BossProbe,
    DefenseProbe,
    WhisperProbe,
} from './campaign-probes.js';
import { TickLog } from './combat-probes.js';
import { MissionScenario, ScenarioParameters } from './scenario-fixtures.js';
import { ScenarioCombatReadout } from './scenario-readout.js';

// The virtual clock starts here, so absolute-time animation is the same on every open. A page must open its
// scene before this much real time has passed, or a published presentation time would run backwards.
const EPOCH_MS = 10_000_000;

// The debug-host handle of one scene. `open(advanceTick, onError)` builds the SimScene handle.
export class DebugSceneSession {
    #stage;
    #name;
    #params;
    #open;
    #extra;
    #freeable;
    #log;
    #times;
    #blight;
    #field;
    #defense;
    #boss;
    #whisper;
    #freeAtMs;
    #restoreAtMs;
    #failure;
    #run;
    #openMs;

    constructor(stage, name, params, open, extra = () => ({}), freeable = () => true) {
        this.#stage = stage;
        this.#name = name;
        this.#params = params;
        this.#open = open;
        this.#extra = extra;
        this.#freeable = freeable;
        this.#log = new TickLog();
        this.#times = ScenarioParameters.flag(this.#name, 'times', this.#params.times);
        this.#blight = new BlightProbe();
        this.#field = new BlightFieldProbe();
        this.#defense = new DefenseProbe();
        this.#boss = new BossProbe();
        this.#whisper = new WhisperProbe();
        this.#freeAtMs =
            this.#params.freeAtMs === undefined
                ? null
                : ScenarioParameters.integer(this.#name, 'freeAtMs', this.#params.freeAtMs);
        this.#restoreAtMs =
            this.#params.restoreAtMs === undefined
                ? null
                : ScenarioParameters.integer(this.#name, 'restoreAtMs', this.#params.restoreAtMs);
        this.#failure = null;
        try {
            const opened = this.#stage.realNow();
            this.#run = this.#open(
                () => {
                    this.#stage.realTime(() => this.#run.sim.step());
                    if (
                        this.#freeAtMs !== null &&
                        this.#run.sim.tick === this.#run.sim.time.ceilTicks(this.#freeAtMs)
                    )
                        for (const unit of this.#run.sim.units)
                            if (this.#freeable(unit)) Blight.free(this.#run.sim, unit);
                    // The match state is saved and put back into the same simulation after that tick.
                    if (
                        this.#restoreAtMs !== null &&
                        this.#run.sim.tick === this.#run.sim.time.ceilTicks(this.#restoreAtMs)
                    )
                        this.#run.sim.importState(this.#run.sim.exportState());
                    this.#blight.observe(this.#run.sim);
                    this.#field.observe(this.#run.sim);
                    this.#defense.observe(this.#run.sim);
                    this.#boss.observe(this.#run.sim);
                    this.#whisper.observe(this.#run.sim);
                    this.#log.record(this.#run.sim);
                },
                (error) => {
                    this.#failure = error;
                },
            );
            this.#openMs = ScenarioCombatReadout.round(this.#stage.realNow() - opened);
            this.#run.play({ automatic: false });
        } catch (error) {
            this.#run?.dispose();
            this.#stage.dispose();
            throw error;
        }
    }
    #alive(side) {
        return this.#run.sim.units.filter((unit) => unit.alive && unit.side === side).length;
    }
    step() {
        this.#stage.advance(1000 / this.#run.sim.tps);
        const result = this.#run.step();
        if (this.#failure) throw this.#failure;
        if (result.status !== 'advanced')
            throw new Error(`${this.#name} ended at tick ${this.#run.sim.tick}`);
    }
    render() {
        this.#run.render();
        this.#stage.renderer.loop();
    }
    state() {
        return {
            simTick: this.#run.sim.tick,
            checksum: this.#run.sim.checksum(),
            openMs: this.#openMs,
            units: { host: this.#alive(0), guest: this.#alive(1) },
            render: ScenarioCombatReadout.renderStats(this.#stage.renderer),
            blight: this.#blight.state(this.#run.sim),
            ...(this.#run.sim.blightField ? { blightField: this.#field.state(this.#run.sim) } : {}),
            ...(this.#run.sim.blackCannon ||
            this.#run.sim.fogArrival ||
            this.#run.sim.rules.campaign?.mission?.guard
                ? { defense: this.#defense.state(this.#run.sim) }
                : {}),
            ...(this.#run.sim.blightBoss ? { boss: this.#boss.state(this.#run.sim) } : {}),
            ...(this.#run.sim.whispering ? { whisper: this.#whisper.state(this.#run.sim) } : {}),
            ...MissionScenario.missionDevicesState(this.#run.sim),
            ...this.#extra(this.#run.sim),
            ...this.#log.state(this.#times),
            overlap: ScenarioCombatReadout.overlap(this.#run.sim),
        };
    }
    hash() {
        return this.#run.sim.checksum();
    }
    dispose() {
        this.#run.dispose();
        this.#stage.dispose();
    }
}

export class DebugStage {
    #surface;
    #container;
    #clock;
    #realNow;
    #virtualNow;
    constructor(createRenderer, fog, view = 'host', theme = undefined) {
        if (theme !== undefined && !Object.hasOwn(MAP_THEMES, theme))
            throw new Error(`theme must be one of ${Object.keys(MAP_THEMES).join(', ')}: ${theme}`);
        if (view !== 'host' && view !== 'guest')
            throw new Error(`view must be host or guest: ${view}`);
        if (fog !== undefined && fog !== 'host' && fog !== 'guest')
            throw new Error(`fog must be host or guest: ${fog}`);
        const realNow = (this.#realNow = performance.now.bind(performance));
        if (realNow() >= EPOCH_MS) throw new Error(`a scene must open within ${EPOCH_MS} ms`);
        this.#clock = EPOCH_MS;
        const virtualNow = (this.#virtualNow = () => this.#clock);
        performance.now = virtualNow;
        const container = (this.#container = document.createElement('div'));
        container.className = 'debug-scene';
        container.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000';
        document.body.append(container);
        let surface;
        try {
            this.#surface = surface = new ShowcaseSurface(createRenderer);
            container.append(surface.element);
            surface.renderer.prepareGameResources();
            surface.renderer.resize();
        } catch (error) {
            surface?.dispose();
            container.remove();
            performance.now = realNow;
            throw error;
        }
        const renderer = (this.renderer = surface.renderer);
        renderer.role = fog ?? 'host';
        // Which way up the map is drawn (`view=guest` turns it half a turn, as the guest sees it).
        renderer.replayOrientationRole = view;
        renderer.replayObserverAll = !fog;
        renderer.mapThemeOverride = theme ?? null;
    }
    realNow() {
        return this.#realNow();
    }
    realTime(operation) {
        performance.now = this.#realNow;
        try {
            return operation();
        } finally {
            performance.now = this.#virtualNow;
        }
    }
    advance(ms) {
        this.#clock += ms;
    }
    dispose() {
        this.#surface.dispose();
        this.#container.remove();
        performance.now = this.#realNow;
    }
}

export class DebugCameraFocus {
    #point;
    #sim;
    #keep;
    constructor(sim, from, keep) {
        this.#sim = sim;
        this.#point = from;
        this.#keep = keep;
    }
    sample() {
        const units = this.#sim.units.filter((u) => u.alive && this.#keep(u));
        if (units.length)
            this.#point = {
                x: units.reduce((s, u) => s + u.x, 0) / units.length,
                y: units.reduce((s, u) => s + u.y, 0) / units.length,
            };
        return this.#point;
    }
    static track(sim, from, keep = () => true) {
        const tracker = new DebugCameraFocus(sim, from, keep);
        return tracker.sample.bind(tracker);
    }
}
