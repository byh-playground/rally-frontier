export const actions = [
    { id: 'campaign', surface: 'game' },
    { id: 'ai', surface: 'game' },
    { id: 'online', surface: 'game', party: true },
];

export let community = null;
export function activateCommunity(connection) {
    if (community) throw Error('Game already active');
    community = connection;
}
