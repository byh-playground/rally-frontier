import { fixedMath } from '../core/simulation-math.js';
// Cannon launch rules: income, wallet and grain data.
import { RangeUtil } from '../core/game-rules.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { LaunchImpactRules } from '../definitions/launch-impact-rules.js';
import { UnitDefinition } from '../definitions/units.js';
import { StickyCling } from './capabilities/sticky-cling.js';
import { FOOD_CARD_AMMO, OIL_CARD_AMMO, RESOURCE_SCALE } from '../units/baseline.js';
import { UNITS } from '../units/index.js';

// 발사전: 대포가 유닛 뭉치를 쏜다. 거리는 누른 시간만으로 정해지고, 조준 중에는 착지 원으로 미리 보인다(D-196).
// 한 발이 무겁다: 자원 단위는 기존 경제의 5배 환산 기준(D-233·D-235), 폭발 중심일수록 피해가 크다(D-230), 곡물마다 발사 방식이 다르다(D-234).
class LaunchRules {
    static resourceScale = RESOURCE_SCALE;
    static walletCap = 100 * this.resourceScale;
    static populationLimit = 300;
    // Every match, a campaign stage too, opens with half a wallet (StartingResources): a full wallet makes carriers wait
    // with their crops, so the first harvests are wasted, and a side with sesame workers would out-expand a side without.
    static startingWallet = this.walletCap / 2;
    static premiumWalletCap = this.walletCap;
    static harvestPickupValue = 5;
    static baseIncomePerSecond = 3 * this.harvestPickupValue;
    static startingBaseRiceCount = 5;
    static outpostIncomePerSecond = this.harvestPickupValue;
    // An oil outpost yields half a food outpost's rate: oil has fewer uses than food, so at the full rate it sat at the
    // wallet cap and the crop-carriers waited with it. At this rate one outpost fills the wallet in about 200 seconds.
    static oilOutpostIncomePerSecond = this.harvestPickupValue / 2;
    static outpostIncomeFor(resource) {
        return resource === 'premium'
            ? this.oilOutpostIncomePerSecond
            : this.outpostIncomePerSecond;
    }
    static outpostCarrierLimit = 5;
    static minReach = 250;
    static maxReach = 500;
    static chargeMs = 1500;
    static overheatGraceMs = 180;
    static overheatMs = 2000;
    static reloadMs = 400;
    static maxVolleyCannons = 3;
    static volleyReinforcementPctPerExtraCannon = 20;
    static speed = 750;
    static shellFlight = Object.freeze({ speedScale: 0.8, arcScale: 1.25, sightRadius: 200 });
    static landingMarkMs = 1500;
    static captureHoldRadius = 400;
    static captureHoldPoint(points, type, x, y) {
        if (UnitDefinition.onlyAttacksBuildings(type)) return null;
        let closest = null;
        let distance = this.captureHoldRadius;
        for (const point of points) {
            if (point.owner != null || !point.enabled) continue;
            const candidate = fixedMath.hypot(point.x - x, point.y - y);
            if (candidate < distance) {
                closest = point.id;
                distance = candidate;
            }
        }
        return closest;
    }
    static rangeMultipliers = Object.freeze([1, 2, 3, 4, 5]);
    static rangeUpgradeCosts = Object.freeze(
        [50, 75, 75, 100].map((cost) => cost * this.resourceScale),
    );
    static rangeUpgradePremiumCosts = Object.freeze(
        [0, 0, 25, 50].map((cost) => cost * this.resourceScale),
    );
    static rangeMultiplier(level = 0) {
        return this.rangeMultipliers[level] ?? this.rangeMultipliers[0];
    }
    static upgradeCost(level) {
        return this.rangeUpgradeCosts[level] ?? null;
    }
    static upgradePremiumCost(level) {
        return this.rangeUpgradePremiumCosts[level] ?? null;
    }
    static productionChannels(incomePerSecond, resource = 'basic') {
        return { [resource]: { incomePerSecond } };
    }
    static walletLimit(resource) {
        return resource === 'premium' ? this.premiumWalletCap : this.walletCap;
    }
    static productionRate(point, resource) {
        return point.production[resource]?.incomePerSecond ?? 0;
    }
    static incomePerSecondFor(producers, side, resource = 'basic') {
        return producers.reduce(
            (sum, point) => sum + (point.owner === side ? this.productionRate(point, resource) : 0),
            0,
        );
    }
    // Artillery damage falls off from the center to 1× at the edge.
    static unitImpactScale = 0.75;
    static unitImpactPeak = 4;
    static buildingImpactPeak = 3;
    // Each card's cannon shell comes from its unit folder; heroes are the cards marked hero.
    static grains = Object.freeze(Object.fromEntries(UNITS.map((card) => [card.id, card.payload])));
    static heroTypes = Object.freeze(UNITS.filter((card) => card.hero).map((card) => card.id));
    // The starter deck's hero.
    static heroCard = LaunchRules.heroTypes[0];
    static deck = Object.freeze(
        Object.keys(LaunchRules.grains).filter((type) => !LaunchRules.isHeroType(type)),
    );
    static deckLimit = 8;
    static deckHeroLimit = 1;
    static starterDeck = Object.freeze([
        LaunchRules.heroCard,
        ...LaunchRules.deck.slice(0, LaunchRules.deckLimit - 1),
    ]);
    // Cards of matches only (unit `versusOnly`).
    static versusOnlyTypes = Object.freeze(
        UNITS.filter((card) => card.versusOnly).map((card) => card.id),
    );
    static isVersusOnly(type) {
        return this.versusOnlyTypes.includes(type);
    }
    static isHeroType(type) {
        return this.heroTypes.includes(type);
    }
    static normalizeDeck(deck) {
        if (
            !Array.isArray(deck) ||
            deck.length < 1 ||
            deck.length > this.deckLimit ||
            deck.includes(undefined) ||
            new Set(deck).size !== deck.length ||
            deck.some((type) => typeof type !== 'string' || !this.grain(type))
        )
            throw new Error(`덱은 중복 없이 유효한 카드를 1~${this.deckLimit}장 포함해야 합니다.`);
        if (deck.filter((type) => this.isHeroType(type)).length > this.deckHeroLimit)
            throw new Error(`덱에 장착할 수 있는 영웅은 최대 ${this.deckHeroLimit}명이에요.`);
        return deck.slice();
    }
    static normalizeDeckPair(decks) {
        if (!Array.isArray(decks) || decks.length !== 2)
            throw new Error('양쪽 플레이어의 덱이 필요합니다.');
        return decks.map((deck) => this.normalizeDeck(deck));
    }
    static strike(distance, radius, peak) {
        const k = RangeUtil.clamp(1 - distance / Math.max(1, radius), 0, 1);
        return 1 + (peak - 1) * k * k;
    }
    static grain(type) {
        return Object.hasOwn(this.grains, type) ? this.grains[type] : null;
    }
    static payload(type) {
        const g = this.grain(type);
        return g ? { count: g.count, cost: g.cost, premiumCost: g.premiumCost || 0 } : null;
    }
    // A card's ammo { max, rechargeMs } (CardAmmo): payload.ammo, else the food or oil default. Heroes have none.
    static ammo(type) {
        const g = this.grain(type);
        if (!g || this.isHeroType(type)) return null;
        return g.ammo ?? (g.premiumCost ? OIL_CARD_AMMO : FOOD_CARD_AMMO);
    }
    static isLaunchCannon(building, side) {
        const definition = BuildingDefinition.get(building.type);
        return (
            building.side === side &&
            building.alive !== false &&
            !building.construction &&
            !!definition?.launch
        );
    }
    // Where a shell leaves this cannon, measured from its centre toward the aim.
    static muzzleReach(cannon) {
        return BuildingDefinition.get(cannon.type).launch.muzzleReach;
    }
    static launchCannons(state, side) {
        return (state?.buildings || []).filter((building) => this.isLaunchCannon(building, side));
    }
    // A sticky-rice soldier wrapped around the muzzle stops launches and turret fire.
    static jammed(state, cannon) {
        return !!StickyCling.clingerOf(state, cannon);
    }
    static readyToLaunch(state, cannon) {
        return (
            this.isLaunchCannon(cannon, cannon.side) &&
            Number(state.tick) >= (Number(cannon.launchReadyTick) || 0) &&
            !this.jammed(state, cannon)
        );
    }
    // Live units plus every already-authorized soldier who has not spawned yet. A spore sac's captive
    // (sim/spore-sac.js `unit.sporeSac`) is in nobody's army while it is bound.
    static population(state, side) {
        let alive = 0,
            reserved = 0;
        for (const unit of state?.units || [])
            if (unit.side === side && unit.alive !== false && unit.sporeSac === undefined) alive++;
        for (const projectile of state?.projectiles || [])
            if (projectile.side === side && projectile.alive !== false && projectile.payload)
                reserved += projectile.payload.count;
        for (const group of state?.launchDeployments || [])
            if (group.side === side) reserved += Math.max(0, group.count - group.index);
        for (const cannon of state?.buildings || [])
            if (cannon.side === side && cannon.alive !== false)
                for (const shot of cannon.salvo || []) reserved += shot.count;
        return { alive, reserved, total: alive + reserved };
    }
    static overheated(holdMs) {
        return holdMs > this.chargeMs + this.overheatGraceMs;
    }
    static power(holdMs) {
        return RangeUtil.clamp(holdMs / this.chargeMs, 0, 1);
    }
    static maxReachOf(type, level = 0) {
        return Math.round(
            this.maxReach * this.rangeMultiplier(level) * (this.grain(type)?.reach ?? 1),
        );
    }
    static reach(holdMs, type, level = 0) {
        return Math.round(
            this.minReach + (this.maxReachOf(type, level) - this.minReach) * this.power(holdMs),
        );
    }
    // Inverse of reach(): the hold that lands a grain at this distance.
    static holdFor(distance, type, level = 0) {
        return (
            RangeUtil.clamp(
                (distance - this.minReach) /
                    Math.max(1, this.maxReachOf(type, level) - this.minReach),
                0,
                1,
            ) * this.chargeMs
        );
    }
    static shellSpeed(type) {
        return this.grain(type).speed * this.shellFlight.speedScale;
    }
    static arcHeight(distance, type) {
        const height = RangeUtil.clamp(Math.round(distance * 0.3), 80, 600);
        return Math.round(height * (this.grain(type)?.arcScale ?? 1) * this.shellFlight.arcScale);
    }
    static startHeightOf(projectile) {
        return projectile.flightArc?.startHeight ?? LaunchImpactRules.launchHeight;
    }
    static arrivalHeightOf(projectile) {
        return (
            projectile.flightArc?.arrivalHeight ??
            (projectile.payload ? (this.grain(projectile.payload.type)?.airReleaseHeight ?? 0) : 0)
        );
    }
    static flightHeight(projectile, progress, arcHeight = projectile.arcHeight) {
        return LaunchImpactRules.flightHeight(
            progress,
            arcHeight,
            this.arrivalHeightOf(projectile),
            this.startHeightOf(projectile),
        );
    }
    static boundedPoint(x, y, world) {
        return {
            x: RangeUtil.clamp(Math.round(x), 40, world.width - 40),
            y: RangeUtil.clamp(Math.round(y), 40, world.height - 40),
        };
    }
    // The previous arc's derivative gives its incoming vertical velocity.
    // Reflect it with restitution, damp horizontal velocity and integrate the
    // next ballistic arc under the shared gravity. The preview uses the same leg.
    static bounceLeg(
        type,
        {
            distance,
            speed,
            arcHeight,
            startHeight,
            progress = 1,
            terrainDelta = 0,
            continued = false,
        },
    ) {
        const rebound = this.grain(type).fire.rebound,
            spec = continued ? (rebound?.repeat ?? rebound) : rebound;
        if (!spec || !(distance > 0) || !(speed > 0)) return null;
        const duration = distance / speed;
        const vz =
            (4 * arcHeight -
                2 * startHeight +
                2 * (startHeight - 4 * arcHeight) * progress +
                terrainDelta) /
            duration;
        if (!(vz < 0)) return null;
        const upward = (-vz * spec.verticalPct) / 100,
            horizontal = Math.round(speed * spec.horizontalPct) / 100,
            start = LaunchImpactRules.projectileRadius + 2,
            gravity = LaunchImpactRules.gravity;
        const seconds = (upward + fixedMath.sqrt(upward ** 2 + 2 * gravity * start)) / gravity;
        return {
            distance: horizontal * seconds,
            speed: horizontal,
            startHeight: start,
            height: Math.round(((gravity * seconds ** 2) / 2 + start) * 25) / 100,
        };
    }
    static bouncePreview(type, aim, cannon, world, shots) {
        const dx = aim.x - cannon.x,
            dy = aim.y - cannon.y,
            length = fixedMath.hypot(dx, dy) || 1,
            ux = dx / length,
            uy = dy / length,
            muzzle = this.muzzleReach(cannon);
        let x = cannon.x + ux * muzzle,
            y = cannon.y + uy * muzzle,
            target = aim,
            speed = this.shellSpeed(type),
            startHeight = LaunchImpactRules.launchHeight,
            arcHeight = this.arcHeight(Math.max(1, length - muzzle), type),
            anchorX = 0,
            anchorY = 0,
            last = aim,
            stopped = false;
        return shots.map((shot, i) => {
            if (stopped) return { x: last.x, y: last.y, ...shot };
            const legX = target.x - x,
                legY = target.y - y,
                distance = fixedMath.hypot(legX, legY) || 1,
                progress = LaunchImpactRules.groundContactProgress(arcHeight, startHeight);
            x += legX * progress;
            y += legY * progress;
            // The first ring keeps the charged nominal range. The later rings
            // show the physically predicted distances relative to that contact.
            if (!i) {
                anchorX = aim.x - x;
                anchorY = aim.y - y;
            }
            last = this.boundedPoint(x + anchorX, y + anchorY, world);
            const leg = this.bounceLeg(type, {
                distance,
                speed,
                startHeight,
                arcHeight,
                progress,
                continued: i > 0,
            });
            if (leg) {
                const nextX = x + (legX / distance) * leg.distance,
                    nextY = y + (legY / distance) * leg.distance;
                target = this.boundedPoint(nextX, nextY, world);
                stopped =
                    fixedMath.hypot(target.x - nextX, target.y - nextY) > 1 ||
                    fixedMath.hypot(target.x - x, target.y - y) < 2;
                speed = leg.speed;
                startHeight = leg.startHeight;
                arcHeight = leg.height;
            } else stopped = true;
            return { ...last, ...shot };
        });
    }
    // A single cannon's shell stats are independent of aim and map position. `impact` and `splash` are the shell's
    // landing shock; a hero's shell has none (0), its landing strike (payload.landingStrike) replaces it.
    static volleyStats(type) {
        const g = this.grain(type),
            fire = g.fire,
            count = fire.pellets ?? fire.shots ?? fire.offsets?.length ?? 1,
            base = Math.floor(g.count / count),
            extra = g.count % count,
            impactScale = fire.mode === 'shotgun' ? fire.impactScale : 1,
            splashScale = fire.mode === 'shotgun' ? fire.splashScale : 1;
        const shock = !g.landingStrike;
        return Array.from({ length: count }, (_, i) => ({
            delayMs: fire.mode === 'burst' ? i * fire.gapMs : 0,
            count: base + (i < extra ? 1 : 0),
            impact: shock
                ? (fire.impacts?.[i] ?? Math.max(1, Math.round(g.impact * impactScale)))
                : 0,
            ...(shock && g.buildingImpact != null
                ? { buildingImpact: Math.max(1, Math.round(g.buildingImpact * impactScale)) }
                : {}),
            splash: shock
                ? (fire.splashes?.[i] ?? Math.max(1, Math.round(g.splash * splashScale)))
                : 0,
        }));
    }
    // How far from a shell's landing point its landing reaches, drawn as its aim ring: its shock, or for a hero
    // the circles of its landing strike (HeroLandingStrike).
    static landingArea(type, shot) {
        const grain = this.grain(type),
            strike = grain.landingStrike;
        // A delivery strike (HeroBowling) hits nothing where it lands: the ring marks where the hero comes out.
        if (strike?.delivery) return grain.deployRadius;
        return strike ? (strike.scatter?.ring ?? 0) + strike.radius : shot.splash;
    }
    // The held range is the nearest nominal shell centre, not the far edge of the pattern.
    // Translate the whole formation so its nearest centre lies at the held range.
    // Map boundaries can clip the pattern.
    static volley(type, aim, cannon, world) {
        const { fire } = this.grain(type),
            shots = this.volleyStats(type),
            n = shots.length,
            dx = aim.x - cannon.x,
            dy = aim.y - cannon.y,
            len = fixedMath.hypot(dx, dy);
        if (n === 1 || len === 0) return shots.map((shot) => ({ x: aim.x, y: aim.y, ...shot }));
        if (fire.mode === 'bounce') return this.bouncePreview(type, aim, cannon, world, shots);
        const ux = dx / len,
            uy = dy / len;
        const offsets = shots.map((_, i) => ({
            forward: fire.offsets?.[i] ?? 0,
            lateral:
                fire.laterals?.[i] ??
                (i / (n - 1) - 0.5) *
                    (fire.mode === 'shotgun' ? fire.spread : (fire.lateralSpread ?? 0)),
        }));
        // Solve (along + forward)^2 + lateral^2 = len^2.
        // The greatest root puts every shell at least len away and one exactly len away.
        const roots = offsets
            .filter(({ lateral }) => Math.abs(lateral) <= len)
            .map(({ forward, lateral }) => fixedMath.sqrt(len * len - lateral * lateral) - forward);
        const along = roots.length ? Math.max(...roots) : len;
        return shots.map((shot, i) => {
            const { forward, lateral } = offsets[i];
            const distance = along + forward;
            return {
                x: RangeUtil.clamp(
                    Math.round(cannon.x + ux * distance - uy * lateral),
                    40,
                    world.width - 40,
                ),
                y: RangeUtil.clamp(
                    Math.round(cannon.y + uy * distance + ux * lateral),
                    40,
                    world.height - 40,
                ),
                ...shot,
            };
        });
    }
    static sharedVolley(type, aim, primary, world, state, level) {
        const original = this.volley(type, aim, primary, world),
            grain = this.grain(type),
            // A per-cannon load fills every joining cannon; otherwise each shell must keep a passenger.
            limit = grain.perCannonLoad
                ? this.maxVolleyCannons
                : Math.min(this.maxVolleyCannons, Math.floor(grain.count / original.length));
        const groups = [{ cannon: primary, shots: original }];
        if (limit <= 1 || this.isHeroType(type)) return groups;

        const maxReach = this.maxReachOf(type, level),
            candidates = [];
        for (const cannon of this.launchCannons(state, primary.side)) {
            if (cannon.id === primary.id || !this.readyToLaunch(state, cannon)) continue;
            const distanceSquared = (aim.x - cannon.x) ** 2 + (aim.y - cannon.y) ** 2;
            if (distanceSquared >= this.minReach ** 2 && distanceSquared <= maxReach ** 2)
                candidates.push({ cannon, distanceSquared });
        }
        candidates.sort(
            (a, b) =>
                a.distanceSquared - b.distanceSquared ||
                (a.cannon.id < b.cannon.id ? -1 : a.cannon.id > b.cannon.id ? 1 : 0),
        );
        const seen = new Set([primary.id]);
        for (const { cannon } of candidates) {
            if (groups.length === limit) break;
            if (seen.has(cannon.id)) continue;
            seen.add(cannon.id);
            groups.push({ cannon, shots: this.volley(type, aim, cannon, world) });
        }
        if (groups.length === 1 || grain.perCannonLoad) return groups;

        const bonus = Math.round(
            (grain.count * (groups.length - 1) * this.volleyReinforcementPctPerExtraCannon) / 100,
        );
        const total = grain.count + bonus,
            slotBase = Math.floor(total / original.length),
            slotExtra = total % original.length;
        // Rotate the extra passengers between cannons while keeping each
        // cannon's usual shell impact and durability.
        let offset = 0;
        for (let slot = 0; slot < original.length; slot++) {
            const slotCount = slotBase + (slot < slotExtra ? 1 : 0),
                perCannon = Math.floor(slotCount / groups.length),
                extra = slotCount % groups.length;
            for (let index = 0; index < groups.length; index++) {
                const extraIndex = (index - offset + groups.length) % groups.length;
                groups[index].shots[slot].count = perCannon + (extraIndex < extra ? 1 : 0);
            }
            offset = (offset + extra) % groups.length;
        }
        return groups;
    }
    static volleyPassengerCount(groups) {
        return groups.reduce(
            (total, { shots }) => total + shots.reduce((count, shot) => count + shot.count, 0),
            0,
        );
    }
    static volleyMs(type) {
        const fire = this.grain(type).fire;
        return fire.mode === 'burst' ? (fire.shots - 1) * fire.gapMs : 0;
    }
    // Direction comes from the press point; distance comes only from hold time.
    static target(cannon, x, y, holdMs, world, fallback, type, level = 0) {
        let dx = x - cannon.x,
            dy = y - cannon.y,
            len = fixedMath.hypot(dx, dy);
        if (len < 1) {
            dx = fallback.x - cannon.x;
            dy = fallback.y - cannon.y;
            len = fixedMath.hypot(dx, dy) || 1;
        }
        const reach = this.reach(holdMs, type, level);
        return {
            x: Math.round(RangeUtil.clamp(cannon.x + (dx / len) * reach, 40, world.width - 40)),
            y: Math.round(RangeUtil.clamp(cannon.y + (dy / len) * reach, 40, world.height - 40)),
            reach,
        };
    }
}

export { LaunchRules };
