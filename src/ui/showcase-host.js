import { RallyGamekit } from '../core/gamekit.js';
import { FramePresentationView } from '../render/presentation-effects.js';
import { TitleSceneDirection } from './title-scenes.js';

// One surface owns its renderer. A stale asynchronous preparation cannot release its successor.
export class ShowcaseSurface {
    #owner;
    constructor(createRenderer) {
        this.element = document.createElement('div');
        this.element.className = 'launch-showcase-surface';
        this.element.setAttribute('aria-hidden', 'true');
        const canvas = document.createElement('canvas');
        const fxCanvas = document.createElement('canvas');
        fxCanvas.className = 'fx-canvas';
        this.element.append(canvas, fxCanvas);
        this.renderer = createRenderer(canvas, fxCanvas);
    }
    claim(owner) {
        this.#owner = owner;
    }
    owns(owner) {
        return owner === this.#owner;
    }
    release(owner) {
        if (!this.owns(owner)) return;
        this.#owner = null;
        this.renderer.releaseShowcaseScene();
    }
    dispose() {
        this.#owner = null;
        this.renderer.disposeShowcase();
    }
    static createHost(createRenderer) {
        return RallyGamekit.createScenarioSurface({
            createSurface: () => new ShowcaseSurface(createRenderer),
            prepare: ShowcasePlayback.prepare,
        });
    }
}
class ShowcasePlayback {
    #surface;
    #scene;
    #scenario;
    #onFirstFrame;
    constructor(surface, scene, present) {
        this.#surface = surface;
        this.#scene = scene;
        this.#onFirstFrame = () => {
            this.#onFirstFrame = null;
            present();
        };
        surface.claim(this);
    }
    #onError = (error) => {
        if (!this.#surface.owns(this)) return;
        console.error(error);
        this.#scene.onError?.(error);
    };
    static async prepare({ surface, scene, signal, present }) {
        let prepare = TitleSceneDirection.prepareTitleScenes;
        if (scene.kind !== 'title')
            prepare = (await import('./unit-showcase.js')).UnitShowcase.prepareUnitShowcase;
        signal.throwIfAborted();
        const playback = new ShowcasePlayback(surface, scene, present);
        const { renderer } = surface;
        try {
            renderer.prepareGameResources();
            renderer.resize();
            playback.#scenario = await prepare({
                renderer,
                createScenario: RallyGamekit.createScenario,
                FramePresentationView,
                unitType: scene.unitType,
                signal,
                onError: playback.#onError,
                onLaunch: scene.onLaunch,
                onComplete: scene.onComplete,
            });
            return playback;
        } catch (error) {
            surface.release(playback);
            throw error;
        }
    }
    play() {
        if (!this.#surface.owns(this)) return;
        this.#surface.renderer.playShowcase(this.#onError, this.#onFirstFrame);
        this.#scenario.play();
    }
    pause() {
        this.#scenario.pause();
        if (this.#surface.owns(this)) this.#surface.renderer.stopLoop();
    }
    dispose() {
        try {
            this.#scenario.dispose();
        } finally {
            this.#surface.release(this);
        }
    }
}
