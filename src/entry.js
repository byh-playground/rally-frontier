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
            // The standalone boot gate can stay open for a manual reload. A hall
            // must cancel the joint launch as soon as that gate reports failure.
            const gate = document.documentElement;
            const watch = new MutationObserver(() => {
                if (gate.dataset.bootState === 'failed')
                    connection.fail('쌀콩팡 리소스를 불러오지 못했어요.');
                if (['failed', 'ready'].includes(gate.dataset.bootState)) watch.disconnect();
            });
            watch.observe(gate, { attributes: true, attributeFilter: ['data-boot-state'] });
            connection.signal.addEventListener('abort', () => watch.disconnect(), { once: true });
            return boot();
        },
    });
} else void boot();
