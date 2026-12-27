// Browser recovery actions and correction log download.
import { ActiveViewState } from '../session/runtime-state.js';
import { BUILD_META } from '../core/build-info.js';
import { ConnectionPresentation, LogUtil, MatchLifecycle } from '../main.js';

class RecoveryTelemetry {
    static exportCorrectionFlightLog() {
        const events = correctionFlightRecorder.all(),
            active = MatchLifecycle.activeSession?.();
        const payload = {
            exportedAt: new Date().toISOString(),
            build: BUILD_META.id,
            buildMetadata: BUILD_META.snapshot(),
            role: active?.role || null,
            tps: active?.sim?.tps ?? null,
            currentTick: active?.sim?.tick ?? null,
            runtimeSeq: active?.runtimeSeq ?? null,
            events,
        };
        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' }),
            url = URL.createObjectURL(blob),
            a = document.createElement('a');
        a.href = url;
        a.download = `ssalkongpang-corrections-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        LogUtil.log(`보정 로그 ${events.length}개 JSON 저장`);
    }
    static requestManualRecovery() {
        const active = MatchLifecycle.activeSession?.();

        if (!active?.sim || active.simEnded || !active.transport) {
            LogUtil.log('복구할 진행 중 게임이 없습니다.');
            return false;
        }

        const started = active.startSimpleRecovery('manual-host-snapshot');

        if (started) {
            LogUtil.log('공통 코어 복구 시작 · 입력 이력 보존 · 검증한 과거 snapshot 재실행');
            ConnectionPresentation.renderLockstepDebugPanel();
        } else {
            LogUtil.log('복구를 시작하지 못했습니다.');
        }
        return started;
    }

    static localRecoverySession() {
        return ActiveViewState.session || null;
    }
}

const CORRECTION_LOG_LIMIT = 32;
class CorrectionFlightRecorder {
    #memory = [];
    #seq = 0;
    record(kind, sess, data = {}) {
        const event = {
            seq: ++this.#seq,
            at: new Date().toISOString(),
            kind,
            role: sess?.role || null,
            tick: sess?.sim?.tick ?? data.tick ?? null,
            peerTick: sess?.lastRemoteTick ?? null,
            runtimeSeq: sess?.runtimeSeq ?? null,
            ...data,
        };
        this.#memory.push(event);
        if (this.#memory.length > CORRECTION_LOG_LIMIT)
            this.#memory.splice(0, this.#memory.length - CORRECTION_LOG_LIMIT);
        return event;
    }
    all() {
        return this.#memory.slice();
    }
    clear() {
        this.#memory.length = 0;
    }
}
const correctionFlightRecorder = new CorrectionFlightRecorder();

export { RecoveryTelemetry };
