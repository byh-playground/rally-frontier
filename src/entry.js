import { joinCommunity, wantsCommunity } from './community/bridge.js';
import { actions, activateCommunity } from './community/launch.js';

// The hidden building advertises its capabilities without opening saves, a GPU or a match.
async function boot() {
    try {
        await import('./main.js');
    } catch (error) {
        window.__RALLY_STARTUP__.fail(error);
        throw error;
    }
}
if (wantsCommunity()) {
    joinCommunity({
        actions,
        activate(connection) {
            activateCommunity(connection);
            return boot();
        },
    });
} else void boot();
