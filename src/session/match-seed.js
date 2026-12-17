import { HashUtil } from '../sim/map-generation.js';

export class MatchSeed {
    static forRoom(roomCode) {
        return HashUtil.hash(`${roomCode}|launch`);
    }
}
