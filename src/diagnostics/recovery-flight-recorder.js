const RECOVERY_EVENT_LIMIT = 300;
class RecoveryFlightRecorder {
    #events = [];
    #sequence = 0;

    static transportState(transport) {
        const room = transport?.room;
        const peerConnection = room?.peerConnection;
        return {
            role: transport?.role || null,
            roomCode: transport?.roomCode || null,
            peerId: room?.peerId || null,
            roomState: room?.state || 'idle',
            generation: Number(room?.generation) || 0,
            connOpen: !!transport?.isOpen?.(),
            netcodeState: transport?.netcodeState || 'closed',
            rtcConnectionState: peerConnection?.connectionState || null,
            iceConnectionState: peerConnection?.iceConnectionState || null,
            iceGatheringState: peerConnection?.iceGatheringState || null,
            signalingState: peerConnection?.signalingState || null,
        };
    }

    static sessionState(session) {
        return {
            role: session?.role || null,
            roomCode: session?.roomCode || null,
            tick: session?.sim?.tick ?? null,
            runtimeSeq: Number(session?.runtimeSeq) || 0,
            transportConnected: !!session?.transportConnected,
            syncHold: !!session?.syncHold,
            recoveryPhase: session?.recoveryPhase || 'idle',
            simulationFatal: !!session?.simulationFatal,
            fatalMessage: session?.simulationFatalInfo?.message || '',
            simpleToken: session?.simpleRecoveryToken || '',
            manualNeeded: !!session?.simpleRecoveryNeedsManual,
        };
    }

    record(type, session = null, transport = null, extra = {}) {
        const sessionState = RecoveryFlightRecorder.sessionState(session);
        const transportState = RecoveryFlightRecorder.transportState(
            transport || session?.transport,
        );
        const event = {
            seq: ++this.#sequence,
            wallTime: new Date().toISOString(),
            wallMs: Date.now(),
            perfMs: Math.round(performance.now()),
            visibility: globalThis.document?.visibilityState ?? null,
            type,
            session: sessionState,
            transport: transportState,
            ...extra,
        };
        this.#events.push(event);
        if (this.#events.length > RECOVERY_EVENT_LIMIT) this.#events.shift();
        return event;
    }
}
export const recoveryFlight = new RecoveryFlightRecorder();
