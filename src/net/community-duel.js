const START_TIMEOUT_MS = 35_000;

export function startCommunityDuel({ connection, deck, connect }) {
    const { signal } = connection;
    signal.throwIfAborted();
    let invite;
    try {
        invite = connection.duel();
    } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        void connection.requestReturn();
        return;
    }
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
        connect(invite.role === 'host' ? 'host' : 'guest', invite.room, 'own', invite, controls);
    } catch (error) {
        close();
        throw error;
    }
    return close;
}
