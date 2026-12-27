import { RallyGamekit } from './gamekit.js';

// Preserve only the source pose needed by presentation at the tick that produced
// an event. The authoritative event and simulation state remain untouched.
export class FramePresentationEvent {
    static capture(events, sim) {
        return events.map((event) => {
            const id =
                event.type === 'hit'
                    ? event.sourceId
                    : event.type === 'launchOverheat'
                      ? event.cannonId
                      : null;
            if (!id) return event;
            const source = sim.unitById?.get(id) || sim.buildingById?.get(id);
            const target =
                source?.targetId &&
                (sim.unitById?.get(source.targetId) || sim.buildingById?.get(source.targetId));
            return {
                ...event,
                presentationSource: source
                    ? {
                          id: source.id,
                          x: source.x,
                          y: source.y,
                          side: source.side,
                          alive: source.alive !== false,
                          targetId: source.targetId,
                          presentationTarget:
                              target && target.alive !== false
                                  ? { x: target.x, y: target.y }
                                  : null,
                      }
                    : null,
            };
        });
    }

    // Stamp visibility only after the published snapshot has refreshed the renderer's
    // fields. The GameKit journal remains the sole owner of confirmed identities.
    static attachVisibility(events, view) {
        return events.map((event) => ({ ...event, presentationVisible: view.visibility(event) }));
    }

    // Preserve the source frame order and identity; GameKit owns event deduplication.
    static record(tick, sequence, payload) {
        return {
            tick,
            sequence,
            entityId: payload.entityId ?? payload.id ?? payload.sourceId ?? 'world',
            generation: 0,
            kind: 'frame',
            payload,
            policy: 'confirmed',
            durationMs: 0,
        };
    }
}

// A single journal owns both confirmation identity and presentation delivery.
export class FramePresentationAdapter {
    constructor(getView, onImmediate) {
        this.getView = getView;
        this.onImmediate = onImmediate;
    }
    start(record, at, age) {
        const view = this.getView();
        if (view?.classify(record).delivery === 'presentation') return view.start(record, at, age);
        this.onImmediate(record);
    }
    update(handle, age, record) {
        this.getView()?.update(handle, age, record);
    }
    stop(handle, reason, record) {
        this.getView()?.stop(handle, reason, record);
    }
}

export class FramePresentationJournal extends RallyGamekit.PresentationEventQueue {
    constructor({ getView, onImmediate, retentionTicks = 120 }) {
        const adapter = new FramePresentationAdapter(getView, onImmediate);
        super({
            adapters: { frame: adapter, audio: adapter },
            retentionTicks,
        });
    }

    configureView(view, tps, active = true) {
        if (!view) return false;
        this.configureDisplay({
            stepMs: 1000 / tps,
            maxLatenessMs: view.maxLatenessMs,
            classify: view.classify,
        });
        if (!active) this.setPresentationActive(false);
        return true;
    }

    emitFrame(view, tick, events) {
        for (const [sequence, event] of events.entries()) {
            const record = FramePresentationEvent.record(tick, sequence, event);
            this.emit(record);
            if (view?.hasAudio(event)) this.emit({ ...record, kind: 'audio' });
        }
        this.confirmThrough(tick);
    }
}
