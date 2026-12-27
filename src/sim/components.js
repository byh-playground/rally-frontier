// Entity state contracts and components.

/* =========================
   3. Deterministic strategy simulation
   ========================= */

// State owners declare defaults and classify non-authoritative fields once.
// Extra fields in trusted scenario state remain serializable AND hash-visible;
// only explicitly declared presentation/derived fields are excluded.
class StateValue {
    static freeze(value) {
        if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
        for (const v of Object.values(value)) this.freeze(v);
        return Object.freeze(value);
    }
    static numberBits = new DataView(new ArrayBuffer(8));
    static copy(value) {
        if (value === null || typeof value !== 'object') return value;
        if (Array.isArray(value)) return value.map((v) => this.copy(v));
        if (ArrayBuffer.isView(value)) return new value.constructor(value);
        if (value instanceof ArrayBuffer) return value.slice(0);
        if (value instanceof Date) return new Date(value);
        const out = {};
        for (const key of Object.keys(value))
            if (typeof value[key] !== 'function') out[key] = this.copy(value[key]);
        return out;
    }
    static hash(h, value) {
        if (value === null) {
            h.m(0);
            return;
        }
        switch (typeof value) {
            case 'undefined':
                h.m(1);
                return;
            case 'boolean':
                h.m(2);
                h.m(value ? 1 : 0);
                return;
            case 'number':
                h.m(3);
                if (Number.isNaN(value)) {
                    h.m(0x7ff80000);
                    return;
                }
                this.numberBits.setFloat64(0, value === 0 ? 0 : value, true);
                h.m(this.numberBits.getUint32(0, true));
                h.m(this.numberBits.getUint32(4, true));
                return;
            case 'string':
                h.m(4);
                h.m(value.length);
                h.ms(value);
                return;
            case 'bigint':
                h.m(5);
                h.ms(value.toString());
                return;
            case 'function':
                throw new Error('A function is not simulation state');
        }
        if (Array.isArray(value) || ArrayBuffer.isView(value)) {
            h.m(6);
            h.m(value.length);
            for (const v of value) this.hash(h, v);
            return;
        }
        h.m(7);
        const keys = Object.keys(value)
            .filter((k) => typeof value[k] !== 'function')
            .sort();
        h.m(keys.length);
        for (const key of keys) {
            h.ms(key);
            this.hash(h, value[key]);
        }
    }
}
class StateContract {
    // mode "save" is the canonical sorted state; "snapshot" adds presentation fields;
    // "view" is what UI/renderer/bot read. A contract with a view list copies only
    // those keys there, so view snapshots skip simulation-only internals.
    constructor(
        defaults = {},
        { presentation = [], derived = [], children = {}, view = null } = {},
    ) {
        this.defaults = Object.freeze(defaults);
        this.presentation = new Set(presentation);
        this.derived = new Set(derived);
        this.children = children;
        this.view = view && Object.freeze([...view]);
    }
    create(state = {}) {
        const out = StateValue.copy(this.defaults);
        for (const key of Object.keys(state || {}))
            if (!this.derived.has(key)) out[key] = StateValue.copy(state[key]);
        return out;
    }
    keys(value, mode) {
        if (mode === 'view' && this.view) return this.view.filter((k) => k in value);
        const keys = Object.keys(value).filter(
            (k) =>
                !this.derived.has(k) &&
                (mode !== 'save' || !this.presentation.has(k)) &&
                typeof value[k] !== 'function',
        );
        return mode === 'save' ? keys.sort() : keys;
    }
    capture(value, mode = 'snapshot') {
        const out = {};
        // Filter view fields in the copy loop, without creating a second array per component.
        const view = mode === 'view';
        const keys = view ? (this.view ?? Object.keys(value)) : this.keys(value, mode);
        for (const key of keys) {
            if (view && this.view && !(key in value)) continue;
            if (view && !this.view && (this.derived.has(key) || typeof value[key] === 'function'))
                continue;
            const child = this.children[key];
            out[key] = child ? child.capture(value[key], mode) : StateValue.copy(value[key]);
        }
        return out;
    }
    hash(h, value) {
        const keys = this.keys(value, 'save');
        h.m(keys.length);
        for (const key of keys) {
            h.ms(key);
            const child = this.children[key];
            if (child) child.hash(h, value[key]);
            else StateValue.hash(h, value[key]);
        }
    }
}

class StatusComponent {
    static stateContract = new StateContract(
        { timedModifiers: {}, terrainRevealUntil0: 0, terrainRevealUntil1: 0 },
        { view: ['terrainRevealUntil0', 'terrainRevealUntil1'] },
    );
    constructor(state = {}) {
        Object.assign(this, StatusComponent.stateContract.create(state));
    }
    revealTerrainTo(side, until) {
        const key = side === 0 ? 'terrainRevealUntil0' : 'terrainRevealUntil1';
        this[key] = Math.max(Number(this[key]) || 0, until);
    }
    resetOnMovement() {
        if (this.timedModifiers)
            for (const [key, mod] of Object.entries(this.timedModifiers))
                if (mod?.resetOnMove) delete this.timedModifiers[key];
    }
    applyModifier(
        tick,
        key,
        {
            until = null,
            durationTicks = 0,
            movePct = 100,
            attackSpeedPct = 100,
            maxStacks = 1,
            refresh = true,
            persistent = false,
            resetOnMove = false,
        } = {},
    ) {
        if (!this.timedModifiers) this.timedModifiers = {};
        const prev = this.timedModifiers[key];
        const expire = persistent
            ? 0
            : (until ?? tick + Math.max(1, Math.round(durationTicks || 1)));
        if (prev && (prev.persistent || prev.until > tick)) {
            if (!prev.persistent) prev.until = refresh ? Math.max(prev.until, expire) : prev.until;
            prev.persistent = !!(prev.persistent || persistent);
            prev.resetOnMove = !!(prev.resetOnMove || resetOnMove);
            prev.stacks = Math.min(maxStacks, Math.max(1, (prev.stacks || 1) + 1));
            prev.movePct = Math.max(prev.movePct || 100, movePct);
            prev.attackSpeedPct = Math.max(prev.attackSpeedPct || 100, attackSpeedPct);
        } else {
            this.timedModifiers[key] = {
                until: expire,
                stacks: 1,
                movePct,
                attackSpeedPct,
                persistent: !!persistent,
                resetOnMove: !!resetOnMove,
            };
        }
    }
    modifierPercent(tick, field) {
        let pct = 100;
        for (const [key, m] of Object.entries(this.timedModifiers || {})) {
            if (!m || (!m.persistent && m.until <= tick)) {
                delete this.timedModifiers[key];
                continue;
            }
            const stacks = Math.max(1, m.stacks || 1);
            const one = Math.max(100, Number(m[field]) || 100);
            pct = Math.max(pct, 100 + (one - 100) * stacks);
        }
        return pct;
    }
}
class MovementComponent {
    static stateContract = new StateContract({ lastMoveTick: -999999 }, { view: ['lastMoveTick'] });
    constructor(state = {}) {
        Object.assign(this, MovementComponent.stateContract.create(state));
    }
    recordMove(tick) {
        this.lastMoveTick = tick;
    }
}
class CombatComponent {
    static stateContract = new StateContract(
        {
            cooldownUntil: 0,
            attackCooldownPhase: 0,
            attackArcTargetId: null,
            attackArcUntilTick: 0,
            attackWindupUntil: 0,
            attackWindupStartedAt: 0,
            basicAttackTick: null,
            attackWindupTargetId: null,
            attackWindupTargetKind: null,
            moveRecoveryUntil: 0,
            hitBurstCooldownUntil: 0,
            recentImpactUntil: 0,
        },
        {
            presentation: ['attackArcTargetId', 'attackArcUntilTick', 'basicAttackTick'],
            derived: ['lastTimerTick'],
            view: [
                'attackArcTargetId',
                'attackArcUntilTick',
                'attackWindupStartedAt',
                'attackWindupUntil',
                'attackWindupTargetId',
                'attackWindupTargetKind',
                'basicAttackTick',
                'cooldownUntil',
                'lobLaunchTick',
                'thornLaunchTick',
                'thornAimX',
                'contactHitTick',
                'burstAttack',
            ],
        },
    );
    constructor(state = {}) {
        Object.assign(this, CombatComponent.stateContract.create(state));
    }
    cooldownActive(sim) {
        return sim.tick < (Number(this.cooldownUntil) || 0);
    }
    windupPending() {
        return (Number(this.attackWindupUntil) || 0) > 0;
    }
    beginWindup(tick, durationTicks, targetId, targetKind) {
        this.attackWindupStartedAt = tick;
        this.attackWindupUntil = tick + durationTicks;
        this.attackWindupTargetId = targetId;
        this.attackWindupTargetKind = targetKind;
    }
    recordTimerTick(tick) {
        this.lastTimerTick = tick;
    }
    commitAttackTiming(tick, scheduled, windupTicks, recoveryTicks, basic) {
        this.attackCooldownPhase = scheduled.carry;
        this.cooldownUntil = tick + Math.max(1, scheduled.ticks - windupTicks);
        this.moveRecoveryUntil = tick + recoveryTicks;
        if (basic) this.basicAttackTick = tick;
    }
    clearAttackArc() {
        this.attackArcTargetId = null;
        this.attackArcUntilTick = 0;
    }
    recordContactHit(tick) {
        this.contactHitTick = tick;
    }
    recordLobLaunch(tick) {
        this.lobLaunchTick = tick;
    }
    recordThornLaunch(aimX, tick) {
        this.thornAimX = aimX;
        this.thornLaunchTick = tick;
    }
    beginBurst(targetId, targetKind, aimX, aimY, aimHeightFP) {
        this.burstAttack = { targetId, targetKind, aimX, aimY, aimHeightFP };
    }
    updateBurstAim(aimX, aimY, aimHeightFP) {
        this.burstAttack.aimX = aimX;
        this.burstAttack.aimY = aimY;
        this.burstAttack.aimHeightFP = aimHeightFP;
    }
    clearBurst() {
        delete this.burstAttack;
    }
    scheduleActionsAt(tick) {
        this.cooldownUntil = tick;
        this.moveRecoveryUntil = tick;
    }
    finishWindupImmediately(tick) {
        this.attackWindupUntil = tick;
    }
    cancelWindup() {
        this.attackWindupUntil = 0;
        this.attackWindupStartedAt = 0;
        this.attackWindupTargetId = null;
        this.attackWindupTargetKind = null;
    }
    moveRecoveryActive(sim) {
        return sim.tick < (Number(this.moveRecoveryUntil) || 0);
    }
    recordImpact(sim, ticks) {
        this.recentImpactUntil =
            sim.tick + Math.max(0, ticks) - (this.lastTimerTick === sim.tick ? 0 : 1);
    }
    recentlyImpacted(sim) {
        return sim.tick < (Number(this.recentImpactUntil) || 0);
    }
    windupElapsedTicks(sim) {
        return Math.max(0, sim.tick - (Number(this.attackWindupStartedAt) || sim.tick));
    }
}
export { CombatComponent, MovementComponent, StateContract, StateValue, StatusComponent };
