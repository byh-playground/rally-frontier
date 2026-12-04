import { LaunchImpactRules } from './launch-impact-rules.js';
import { NAV_BUILDING_MARGIN } from './combat-rules.js';

const TOWER_ATTACK = Object.freeze({
    canAttackGround: true,
    canAttackAir: true,
    range: 500,
    atk: 8,
    cooldownMs: 500,
    damageClass: 'normal',
    attackVisual: Object.freeze({ travel: 'hitscan', impact: 'light' }),
    mortar: Object.freeze({
        attackInterval: 5,
        damage: 20,
        damageClass: 'area',
        radius: 100,
        flightMs: 750,
        arcHeight: 150,
    }),
});
// A launch cannon: the player fires troops from it and its shells leave this far from the centre.
// Base and outpost share cannon.svg, whose muzzle socket sits LaunchImpactRules.muzzleReach out.
const CANNON_LAUNCH = Object.freeze({ muzzleReach: LaunchImpactRules.muzzleReach });

// Building definitions: each side's main base, the outposts spawned on captured points, the
// forward cannons that potatoes grow into, the blight's spore sacs and its roots.
class BuildingDefinition {
    static all = {
        base: {
            ...TOWER_ATTACK,
            name: '본진',
            showsFactionPennant: true,
            visualCategory: 'base',
            isMainBase: true,
            launch: CANNON_LAUNCH,
            hp: 2400,
            size: 55,
            sight: 475,
        },
        outpost: {
            ...TOWER_ATTACK,
            name: '전진 거점',
            showsFactionPennant: true,
            visualCategory: 'outpost',
            isOutpost: true,
            rebuildCooldownMs: 5000,
            launch: CANNON_LAUNCH,
            construction: {
                cost: 100,
                workRequired: 250,
                paymentWork: 5,
                initialHpRatio: 0.1,
            },
            hp: 500,
            size: 45,
            sight: 425,
        },
        // A launch cannon only: no turret, no production, no capture point, never under construction.
        // Its health drains from the moment it stands, so 150 lasts 15 seconds unless enemies cut it short.
        'forward-cannon': {
            name: '전진 대포',
            showsFactionPennant: true,
            visualCategory: 'forward-cannon',
            // forward-cannon.svg puts its muzzle socket 92 SVG units out, drawn at the cannon art scale (1/4).
            launch: Object.freeze({ muzzleReach: 23 }),
            decay: Object.freeze({ hpPerSecond: 10 }),
            hp: 150,
            // 초안: 받침이 거점 대포의 약 68%라 충돌 반경도 거점(45)의 같은 비율로 둔다.
            size: 30,
            // 초안: 감자 병사와 같은 시야.
            sight: 275,
        },
        // The blight's black cannon (sim/black-cannon.js): what a black potato stands up as. A forward cannon that
        // wears away more slowly (초안: 500 at 10 a second, 50 seconds) with a small blight field of its own.
        'black-cannon': {
            name: '검은 대포',
            // The black potato stands up as it this long after landing.
            rootMs: 2000,
            // Its seed's shell (BlackCannon): `seated`, it flies to its declared place past whatever is under it and
            // the soldier roots fixed there, not pushed by anything; `lostWhenShotDown`, shot out of the air it drops
            // no soldier.
            seedShell: Object.freeze({ seated: true, lostWhenShotDown: true }),
            // The player sees where it is, out of sight too, with a bright outline round it and its potato.
            beacon: Object.freeze({ outline: Object.freeze([1, 0.93, 0.62, 1]), color: '#ffed9e' }),
            showsFactionPennant: true,
            visualCategory: 'forward-cannon',
            launch: Object.freeze({ muzzleReach: 23 }),
            decay: Object.freeze({ hpPerSecond: 10 }),
            blightPatch: Object.freeze({ radius: 75 }),
            // Drawn as the forward cannon under the blight's black paint (BLIGHT_LOOK.black).
            blackened: true,
            // It keeps firing soldiers while it stands (BlackCannon): what the campaign's ally AI goes after.
            firesVolleys: true,
            hp: 500,
            size: 30,
            sight: 275,
        },
        // The blight's spore sac (sim/spore-sac.js): it does not attack, launch, produce or hold a capture point,
        // and it is no main base. Destroying it frees its captives: every living blighted soldier bound to it joins
        // the other side.
        'spore-sac': {
            name: '포자 주머니',
            visualCategory: 'spore-sac',
            // 초안: the captives stand in rings around the sac, the first this far out, `spacing` apart.
            sporeSac: Object.freeze({ ringRadius: 75, spacing: 34 }),
            hp: 100,
            // 초안: 전진 대포와 같은 몸 크기.
            size: 30,
        },
        // The blight's root (sim/blight-field.js): it does nothing of its own; the ground around it is a blight
        // field, and breaking it is the only way to remove that field.
        'blight-root': {
            name: '깜부기 뿌리',
            visualCategory: 'blight-root',
            blightRoot: true,
            // 초안. The body is as wide as the root's drawn bulb (BLACK_FOG_LOOK.rootUnit): what is seen is what
            // blocks, is struck and is hit by a shell.
            hp: 300,
            size: 37,
        },
    };
    static get(type) {
        return this.all[type] || null;
    }
    static collisionRadius(type) {
        return (Number(this.get(type)?.size) || 35) + NAV_BUILDING_MARGIN;
    }
    static isMainBase(type) {
        return !!this.get(type)?.isMainBase;
    }
    static byRole = Object.freeze({ mainBase: 'base', outpost: 'outpost' });
    static forRole(role) {
        return this.byRole[role] || null;
    }
}

export { BuildingDefinition };
