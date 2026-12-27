import { CaptureSite } from '../sim/outpost-field.js';
import {
    FramePresentationEvent,
    FramePresentationJournal,
} from '../core/presentation-frame-event.js';
import { RollingBody } from '../sim/capabilities/rolling-body.js';
import { UnitFlight } from '../sim/capabilities/unit-flight.js';
import { UnitBreathAttack } from '../sim/capabilities/unit-breath-attack.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { BattlefieldProjection } from '../sim/terrain.js';

// One StrategySim on the GameKit scenario timeline, drawn by the match renderer with the match's presentation
// events. Card previews (unit-showcase.js), the title scenes (title-scenes.js) and the debug scenes
// (src/debug-scenes.js) open their scenes here.
// Every run (a loop's repeat included) restarts from the sim's state at this call. `start` sets the camera and
// queues the run's commands, `beforeStep` adds commands for the tick about to run, `render` follows the camera.
// The returned handle starts paused: play() for the real-time loop, play({ automatic: false }) then step() for
// exact ticks.
export class SimScene {
    // Staging helpers shared by the card previews, the title scenes (title-scenes.js) and the debug scenes
    // (src/debug-scenes.js): they place what a scene starts with through the sim's own spawn and command paths.

    // The axis between the two main bases: the way each side's units walk by default.
    static baseAxis(sim) {
        const host = sim.buildings.find((b) => b.id === 'base0'),
            guest = sim.buildings.find((b) => b.id === 'base1');
        const length = Math.hypot(guest.x - host.x, guest.y - host.y);
        return {
            host,
            guest,
            center: { x: (host.x + guest.x) / 2, y: (host.y + guest.y) / 2 },
            dir: { x: (guest.x - host.x) / length, y: (guest.y - host.y) / length },
        };
    }
    // The distance between neighbours in a block of these types: the widest body plus a small gap.
    static blockSpacing(sim, types) {
        return 2 * Math.max(...types.map((type) => sim.unitRadius(type))) + 4;
    }
    // Fills a square block of `count` units around `center`, rows across `dir` (the side's facing), types taken in
    // turn. A rolling unit starts rolling along `dir`, as one landing from a shell fired that way, and a breathing unit
    // aims along it. Returns the block's
    // depth along `dir`.
    static placeBlock(sim, side, types, count, center, dir) {
        const spacing = SimScene.blockSpacing(sim, types);
        const columns = Math.ceil(Math.sqrt(count)),
            rows = Math.ceil(count / columns);
        for (let i = 0; i < count; i++) {
            const along = (Math.floor(i / columns) - (rows - 1) / 2) * spacing,
                across = ((i % columns) - (columns - 1) / 2) * spacing;
            const unit = sim.spawnUnit(
                side,
                types[i % types.length],
                center.x + dir.x * along - dir.y * across,
                center.y + dir.y * along + dir.x * across,
            );
            unit.aimRollingBody?.(dir.x, dir.y);
            unit.aimBreath?.(dir.x, dir.y);
            unit.setFlightFormation?.(center.x, center.y);
        }
        return rows * spacing;
    }
    // A finished, full-health outpost of `side` on `point` (a capture point, or any { id, x, y }).
    static buildOutpost(sim, point, side) {
        // Title/showcase layouts use a detached placement DTO; match-owned sites retain identity.
        const site = point instanceof CaptureSite ? point : new CaptureSite(point);
        const outpost = sim.spawnOutpost(site, side);
        sim.completeConstruction(outpost);
        outpost.initializeScenarioHealth(outpost.maxHp);
        return outpost;
    }
    // Queues the launch a player makes by holding `cannon` just long enough to land `unitType` on (x, y) at the
    // side's current range level.
    static queueLaunch(sim, { tick, seq, side, cannon, unitType, x, y }) {
        const distance = Math.hypot(x - cannon.x, y - cannon.y);
        sim.queueCommand({
            tick,
            seq,
            actor: side ? 'guest' : 'host',
            action: {
                type: 'LAUNCH',
                cannonId: cannon.id,
                unitType,
                holdMs: Math.round(
                    LaunchRules.holdFor(distance, unitType, sim.launchRangeLevel[side]),
                ),
                x,
                y,
            },
        });
    }
    // Centres the camera on a world point standing at the given terrain height. The zoom stays the caller's.
    static centerCamera(renderer, x, y, height = 0) {
        renderer.cameraLeft = x - renderer.viewWorldW() / 2;
        renderer.cameraTop = renderer.clampCameraTop(
            BattlefieldProjection.planarY(y, height) - renderer.viewWorldH() / 2,
        );
    }
    // Where the fighting is: the mean position of live units engaging a nearby enemy, else the map centre.
    static battleFocus(sim) {
        const units = new Map(
            sim.units.filter((unit) => unit.alive).map((unit) => [unit.id, unit]),
        );
        let x = 0,
            y = 0,
            count = 0;
        for (const unit of units.values()) {
            const target = units.get(unit.target);
            if (
                !target ||
                target.side === unit.side ||
                Math.hypot(unit.x - target.x, unit.y - target.y) > 250
            )
                continue;
            x += unit.x;
            y += unit.y;
            count++;
        }
        return count ? { x: x / count, y: y / count } : sim.world.center;
    }

    #renderer;
    #scenario;
    #initialState;
    #hooks;
    #run;
    #disposed = false;
    #active = false;
    constructor({
        renderer,
        createScenario,
        FramePresentationView,
        sim,
        seed,
        endTick,
        loop,
        ...hooks
    }) {
        this.sim = sim;
        this.#renderer = renderer;
        this.#hooks = hooks;
        this.#initialState = sim.exportState();
        this.view = new FramePresentationView(this, () => renderer, { hud: false, audio: false });
        try {
            renderer.onPresentationFrame = this.#presentFrame;
            this.#scenario = createScenario({
                definition: { seed, tickRate: sim.tps, endTick, loop },
                onEnd: (snapshot) => {
                    if (!this.#disposed) hooks.onEnd?.(snapshot);
                },
                createRun: () => this.#createRun(),
            });
            this.#scenario.play();
            this.#scenario.pause();
        } catch (error) {
            this.dispose();
            throw error;
        }
    }
    #presentFrame = (frame) => {
        if (this.#disposed || frame?.timeMs == null) return;
        this.#run?.present(frame);
        if (!this.#disposed) this.#hooks.onPresent?.(frame);
    };
    finishPresentationEvent(record) {
        return this.#run?.finish(record);
    }
    #createRun() {
        this.sim.importState(this.#initialState, { rollback: true });
        this.#renderer.setSnapshot(this.sim.snapshot(), { snapTargets: true });
        this.#hooks.start?.();
        this.#run = new SimSceneRun(
            this.sim,
            this.view,
            this.#renderer,
            this.#hooks,
            this.#active,
            (error) => {
                this.dispose();
                this.#renderer.stopLoop();
                this.#hooks.onError?.(error);
            },
        );
        return this.#run;
    }
    play({ automatic = true } = {}) {
        if (this.#disposed) return;
        this.#active = true;
        this.#run.setActive(true);
        this.#scenario.play({ automatic });
    }
    pause() {
        if (this.#disposed) return;
        this.#active = false;
        this.#scenario.pause();
        this.#run.setActive(false);
    }
    step() {
        return this.#scenario.step();
    }
    render() {
        return this.#scenario.render();
    }
    dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        if (this.#renderer.onPresentationFrame === this.#presentFrame)
            this.#renderer.onPresentationFrame = null;
        this.#scenario?.dispose();
        this.#run?.dispose();
        this.sim.dispose('sim-scene');
    }
}

// GameKit calls one run for a scenario playback. A looping replacement owns a distinct journal.
class SimSceneRun {
    #sim;
    #renderer;
    #view;
    #journal;
    #hooks;
    #onError;
    constructor(sim, view, renderer, hooks, active, onError) {
        this.#sim = sim;
        this.#view = view;
        this.#renderer = renderer;
        this.#hooks = hooks;
        this.#onError = onError;
        this.render = hooks.render;
        this.isComplete = hooks.isComplete;
        this.#journal = new FramePresentationJournal({
            getView: () => view,
            onImmediate: () => {},
        });
        this.#journal.configureView(view, sim.tps, active);
    }
    setActive(value) {
        this.#journal.setPresentationActive(value);
    }
    finish(record) {
        return this.#journal?.finish(record);
    }
    present(frame) {
        this.#journal?.present(frame);
    }
    step(frame) {
        try {
            this.#hooks.beforeStep?.(frame);
            if (this.#hooks.advanceTick) this.#hooks.advanceTick();
            else this.#sim.step();
            const snapshot = this.#sim.snapshot();
            const events = FramePresentationEvent.capture(snapshot.events, this.#sim);
            this.#renderer.setSnapshot(snapshot, { liveTargets: false });
            this.#journal.update(performance.now());
            this.#journal.emitFrame(
                this.#view,
                this.#sim.tick,
                FramePresentationEvent.attachVisibility(events, this.#view),
            );
        } catch (error) {
            this.#onError(error);
        }
    }
    dispose() {
        this.#journal?.dispose();
        this.#journal = null;
    }
}
