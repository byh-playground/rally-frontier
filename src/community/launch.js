export const actions = [
    { id: 'campaign', surface: 'game' },
    { id: 'ai', surface: 'game' },
    { id: 'online', surface: 'game', party: true },
];

// Exactly one authenticated community launch belongs to this document.
export class CommunityLaunch {
    #connection = null;
    get connection() {
        return this.#connection;
    }
    activate(connection) {
        if (this.#connection) throw Error('Game already active');
        this.#connection = connection;
    }
}
export const communityLaunch = new CommunityLaunch();
