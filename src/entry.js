import { bootCommunityGame } from './community/bridge.js';
import { actions, communityLaunch } from './community/launch.js';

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
        // No start cleanup: the demo binds the showcase pause convention
        // itself, so closing the panel pauses it and reopening resumes the
        // same scene instead of disposing it.
    },
    load(connection, importGame) {
        if (!connection) return boot(importGame);
        communityLaunch.activate(connection);
        return boot(importGame);
    },
});
