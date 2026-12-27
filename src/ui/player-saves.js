import { CampaignPace } from '../definitions/campaign-pace.js';
import { RosterRecord } from '../definitions/roster.js';

// Player records on this device, kept through the GameKit save module. Only this file picks the storage:
// a debug address (`?debug=1&scene=…`) and automated tests (navigator.webdriver) keep every record in memory,
// so they neither read nor write the real saves.
//   roster: the owned cards plus the new campaign's progress and sunshine (the single source of what is owned).
//   decks: the three loadouts and the selected one. hints: one-time notices seen. sound: music and effects on or off.
// Each record lives at `ssalkongpang/<key>` with the module's schema and revision. When it does not exist yet,
// `create()` copies the record the game kept before the save module (the old keys stay untouched).
const PREFIX = 'ssalkongpang/';
const LEGACY_KEYS = Object.freeze({
    decks: 'ssalkongpang.decks.v1',
    volleyAimHint: 'ssalkongpang.volley-aim-hint.v1',
});
// The loadout shape the deck editor saved before the save module (`version` there is not the record schema).
const LEGACY_LOADOUT_VERSION = 3;

class SaveStorage {
    static readLegacy(key) {
        try {
            return JSON.parse(localStorage.getItem(key) ?? 'null');
        } catch {
            return null;
        }
    }
}
class PlayerSaveSchema {
    static isStringList(value) {
        return Array.isArray(value) && value.every((item) => typeof item === 'string');
    }

    static validateDecks(data) {
        if (
            !Number.isInteger(data.selected) ||
            !Array.isArray(data.decks) ||
            !data.decks.every(
                (deck) =>
                    Array.isArray(deck) &&
                    deck.every((type) => type === null || typeof type === 'string'),
            )
        )
            throw new TypeError('deck record');
    }

    // `decks` is optional: a record saved before the campaign deck existed has none.
    static isDeckMap(decks) {
        return (
            decks === undefined ||
            (!!decks &&
                typeof decks === 'object' &&
                !Array.isArray(decks) &&
                Object.values(decks).every(PlayerSaveSchema.isStringList))
        );
    }

    static validateRoster(data) {
        const progress = data.campaign;
        if (
            !PlayerSaveSchema.isStringList(data.owned) ||
            !progress ||
            !PlayerSaveSchema.isStringList(progress.firstCleared) ||
            !PlayerSaveSchema.isStringList(progress.sideGoalCleared) ||
            !PlayerSaveSchema.isStringList(progress.hardCleared) ||
            !Number.isInteger(progress.sunshine) ||
            progress.sunshine < 0 ||
            !PlayerSaveSchema.isStringList(progress.upgrades) ||
            !PlayerSaveSchema.isStringList(progress.regionOrder) ||
            !CampaignPace.isDifficulty(progress.difficulty) ||
            !PlayerSaveSchema.isDeckMap(progress.decks)
        )
            throw new TypeError('roster record');
    }

    static validateHints(data) {
        if (typeof data.volleyAim !== 'boolean') throw new TypeError('hint record: volleyAim');
        if (data.campaignIntroRead !== undefined && typeof data.campaignIntroRead !== 'boolean')
            throw new TypeError('hint record: campaignIntroRead');
    }

    static validateSound(data) {
        if (typeof data.music !== 'boolean' || typeof data.effects !== 'boolean')
            throw new TypeError('sound record');
    }
}
export class PlayerSaves {
    static openAdapter(gamekit, isolated) {
        if (isolated) return { adapter: gamekit.memoryAdapter(), legacy: () => null };
        try {
            return {
                adapter: gamekit.localStorageAdapter({
                    prefix: PREFIX,
                    storage: window.localStorage,
                }),
                legacy: SaveStorage.readLegacy,
            };
        } catch (error) {
            console.warn('이 기기 저장소를 열 수 없어 이번 접속에서만 유지합니다.', error);
            return { adapter: gamekit.memoryAdapter(), legacy: () => null };
        }
    }

    constructor(gamekit, { isolated }) {
        const { adapter, legacy } = PlayerSaves.openAdapter(gamekit, isolated);
        const decks = gamekit.createSave({
            adapter,
            key: 'decks',
            version: 1,
            create: () => {
                const old = legacy(LEGACY_KEYS.decks);
                if (old?.version === LEGACY_LOADOUT_VERSION) {
                    const copy = { selected: old.selected, decks: old.decks };
                    try {
                        PlayerSaveSchema.validateDecks(copy);
                        return structuredClone(copy);
                    } catch {
                        // An unusable old loadout starts from the starter decks, as it did before.
                    }
                }
                return { selected: 0, decks: [] };
            },
            validate: PlayerSaveSchema.validateDecks,
        });
        const hints = gamekit.createSave({
            adapter,
            key: 'hints',
            version: 1,
            create: () => ({
                volleyAim: legacy(LEGACY_KEYS.volleyAimHint) === 1,
                campaignIntroRead: false,
            }),
            validate: PlayerSaveSchema.validateHints,
        });
        const roster = gamekit.createSave({
            adapter,
            key: 'roster',
            version: 1,
            create: RosterRecord.newRosterRecord,
            validate: PlayerSaveSchema.validateRoster,
        });
        const sound = gamekit.createSave({
            adapter,
            key: 'sound',
            version: 1,
            create: () => ({ music: true, effects: true }),
            validate: PlayerSaveSchema.validateSound,
        });
        this.decks = new PlayerSaveRecord(decks);
        this.hints = new PlayerSaveRecord(hints);
        this.roster = new PlayerSaveRecord(roster);
        this.sound = new PlayerSaveRecord(sound);
    }
}
export class PlayerSaveRecord {
    #store;
    constructor(store) {
        this.#store = store;
    }
    get data() {
        return this.#store.data;
    }
    get locked() {
        return this.#store.locked;
    }
    onExternalChange(listener) {
        return this.#store.onExternalChange(listener);
    }
    // Loads a record; an unreadable one stays locked (the module never overwrites it) and the game runs on defaults.
    async load(label) {
        try {
            return await this.#store.load();
        } catch (error) {
            console.warn(`${label} 저장을 읽지 못해 이번 접속에서만 유지합니다.`, error);
            return null;
        }
    }

    // Saves through `mutate`; when another tab saved first, reads the newer record once and applies `mutate` to it.
    async update(mutate) {
        try {
            return await this.#store.update(mutate);
        } catch (error) {
            if (error?.kind !== 'conflict') throw error;
            await this.#store.load();
            return this.#store.update(mutate);
        }
    }
}
