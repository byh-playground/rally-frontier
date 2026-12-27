const START_TIMEOUT_MS = 35_000;

// One local participant's launch. The bridge owns room negotiation; the game session owns the match.
export class CommunityDuel {
    #connection;
    #session;
    #phase = 'starting';
    #profilePending = false;
    #timer;

    static start({ connection, deck, connect }) {
        connection.signal.throwIfAborted();
        let invite;
        try {
            invite = connection.duel();
        } catch (error) {
            if (!(error instanceof TypeError)) throw error;
            void connection.requestReturn();
            return;
        }
        const duel = new CommunityDuel(connection, deck);
        try {
            connect(invite.role === 'host' ? 'host' : 'guest', invite.room, 'own', invite, duel);
        } catch (error) {
            duel.close();
            throw error;
        }
        return duel.close;
    }
    constructor(connection, deck) {
        this.#connection = connection;
        this.deck = [...deck];
        // The SDK and startup gate retain these callbacks without their original receiver.
        this.close = this.close.bind(this);
        this.failed = this.failed.bind(this);
        this.peerLeft = this.failed;
        this.advance = this.advance.bind(this);
        this.#timer = setTimeout(this.failed, START_TIMEOUT_MS);
        connection.signal.addEventListener('abort', this.close, { once: true });
    }
    close() {
        if (this.#phase === 'closed') return;
        this.#phase = 'closed';
        clearTimeout(this.#timer);
        this.#connection.signal.removeEventListener('abort', this.close);
        this.#session?.dispose();
    }
    failed() {
        if (this.#phase !== 'starting') return;
        this.close();
        void this.#connection.requestReturn();
    }
    attach(session) {
        this.#session = session;
        void session.ready.then((ready) => {
            if (!ready) this.failed();
        });
    }
    syncing() {}
    profilePending() {
        this.#profilePending = true;
    }
    profileReceived() {
        this.#profilePending = false;
    }
    advance(_now, ready) {
        return this.#phase === 'starting' && ready && !this.#profilePending;
    }
    started() {
        if (this.#phase !== 'starting') return;
        this.#phase = 'playing';
        clearTimeout(this.#timer);
        this.#connection.ready();
    }
}
