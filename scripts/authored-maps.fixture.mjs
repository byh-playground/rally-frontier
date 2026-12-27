import { AuthoredPvpMaps } from '../src/definitions/authored-pvp-maps.js';
globalThis.buildAuthoredMap = (name) => AuthoredPvpMaps[name]();
