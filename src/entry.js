import { bootCommunityGame } from './community/bridge.js';
import { actions, activateCommunity } from './community/launch.js';

// The hidden building advertises its capabilities without opening saves, a GPU or a match.
async function boot(importGame) {
    try {
        await importGame();
    } catch (error) {
        window.__RALLY_STARTUP__.fail(error);
        throw error;
    }
}
void bootCommunityGame({
    actions,
    showcase: {
        src: './?showcaseDemo=1',
        title: { ko: '쌀콩팡!', en: 'Rice, Beans & Boom!' },
        tips: [
            {
                ko: '병종을 고르고 전장을 눌렀다 떼면 대포가 발사돼요.',
                en: 'Pick a unit, then press and release on the field to fire.',
            },
            {
                ko: '거점을 점령해 식량과 기름을 확보하세요.',
                en: 'Capture outposts to secure food and oil.',
            },
            {
                ko: '사거리를 늘리고 상대 본진을 공략하세요!',
                en: 'Extend your range and attack the enemy base!',
            },
        ],
        ready: (win) => win.document.documentElement.dataset.battlePreview === 'playing',
        start: (win) => () => win.stopBattlePreview?.(),
    },
    load(connection, importGame) {
        if (!connection) return boot(importGame);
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
        return boot(importGame);
    },
});
