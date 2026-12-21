const START_TIMEOUT_MS = 35_000;

// The hall routes these envelopes to the other authenticated seat only. GameKit
// still owns peer identities, discovery, negotiation, version checks and recovery.
function hallSignaler(connection, { identity, signal }) {
    signal.throwIfAborted();
    connection.signal.throwIfAborted();
    const id = identity.id;
    const listeners = new Set();
    let closed = false;
    const unsubscribe = connection.onSignal((packet) => {
        if (closed || packet.from === id || (packet.to !== '*' && packet.to !== id)) return;
        for (const listener of listeners) listener(packet);
    });
    function close() {
        if (closed) return;
        closed = true;
        unsubscribe();
        listeners.clear();
        signal.removeEventListener('abort', close);
        connection.signal.removeEventListener('abort', close);
        identity.close();
    }
    signal.addEventListener('abort', close, { once: true });
    connection.signal.addEventListener('abort', close, { once: true });
    return {
        id,
        close,
        subscribe(listener) {
            if (closed) throw Error('Community signaling has ended');
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async send(to, message) {
            if (closed || (await connection.sendSignal({ from: id, to, message })) === false)
                throw Error('Community signal unavailable');
        },
    };
}

export function startCommunityDuel({ connection, deck, connect }) {
    const { party, signal } = connection;
    signal.throwIfAborted();
    if (
        party?.size !== 2 ||
        ![0, 1].includes(party.slot) ||
        !/^[a-f0-9]{8}-/i.test(party.key) ||
        typeof connection.sendSignal !== 'function' ||
        typeof connection.onSignal !== 'function'
    ) {
        void connection.requestReturn();
        return;
    }

    // This public replay/seed field is not a capability and never contains the launch key.
    const room = String(parseInt(party.key.slice(0, 8), 16) % 10000).padStart(4, '0');
    let session;
    let phase = 'starting';
    let profilePending = false;
    const timer = setTimeout(failed, START_TIMEOUT_MS);
    function close() {
        if (phase === 'closed') return;
        phase = 'closed';
        clearTimeout(timer);
        signal.removeEventListener('abort', close);
        session?.dispose();
    }
    function failed() {
        if (phase !== 'starting') return;
        close();
        void connection.requestReturn();
    }
    signal.addEventListener('abort', close, { once: true });
    const invite = {
        namespace: 'ssalkongpang:community',
        signalerFactory: (options) => hallSignaler(connection, options),
    };
    const controls = {
        deck: [...deck],
        attach(value) {
            session = value;
            void session.ready.then((ready) => {
                if (!ready) failed();
            });
        },
        syncing() {},
        profilePending() {
            profilePending = true;
        },
        profileReceived() {
            profilePending = false;
        },
        // The hall counted down before launch. Still wait for both the peer and the simulation.
        advance: (_now, ready) => phase === 'starting' && ready && !profilePending,
        started() {
            if (phase !== 'starting') return;
            phase = 'playing';
            clearTimeout(timer);
            connection.ready();
        },
        failed,
        peerLeft: failed,
    };
    try {
        connect(party.slot === 0 ? 'host' : 'guest', room, 'own', invite, controls);
    } catch (error) {
        close();
        throw error;
    }
    return close;
}
