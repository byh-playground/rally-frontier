// One unit card: everything the game knows about it, read by the shared systems through UNITS (./index.js).
//
//   id       stable identifier (decks, snapshots, replays, assets)
//   hero     hero card: one per deck, launched alone and free, recalled to a cannon
//   versusOnly  a card of matches only: open in the match deck editor without a campaign reward, never offered to a
//            campaign deck (campaign-deck.js)
//   unit     simulation Definition. A capability is a named field whose value is its parameters
//            (stickyCling, leapAttack, spinAttack, ...); the simulation reads it directly. A sustained attack
//            (breathAttack, a pulsing spinAttack, burstAttack, chainAttack) also has `sustain { durationMs, tickMs, cooldownMs,
//            windupMs?, recoverMs? }`, the shared timing of every damage-over-time attack (SustainedAttack) in
//            place of the unit's cooldownMs. `construction { range, workPerHit }`: work added per hit.
//            `damageTaken { scale, whileBuilding? }`: the share of enemy damage it takes (StrategySim.applyDamage,
//            floored, at least 1), always or with `whileBuilding` only while assigned to a project under way.
//            `basicSplash { radius, damageRatio }`: its basic melee hit on a soldier also hits the soldiers
//            around (BasicSplash). `workerCard` marks a card the bot launches only to build (BotController).
//            `growth { <level 2..6>: { <effect>: spec } }` (heroes only): what each hero level unlocks
//            (HeroGrowth.unlocked), checked by GROWTH_EFFECTS below. Levels raise no stats. Effects:
//              killEffect { heal?, fillCombo?, bounce? { radius, damage } } (HeroKillEffect)
//              passive { seedBurst? { takenPerBurst, seeds, radius, damage, flightMs }, echoHit? { ratio },
//                puddle? { durationMs, tickMs, radius, damage } } (HeroPassive)
//              allyAura { radius, refreshMs, takenScale?, movePct?, regen? { intervalMs, percent, min } } (HeroAllyAura)
//              ultimate { cooldownMs, checkMs, siegeRoll? | boomerang? | berryRain? } (HeroUltimate, the automatic
//                strike; siegeRoll needs rollAttack, boomerang a boomerang fruitAttack, berryRain a grape one)
//              awaken { bodyScale?, spinAttack? { rhythm { basicsPerSweep } }, fruitAttack? { every? | twinCurve? } }:
//                overrides of the hero's own blocks, read through HeroGrowth.spec and HeroGrowth.bodyScale
//            `rollAttack { speed, hitRadius, unfoldMs, damageRatio }` (a hero): its rolling body (HeroRollAttack),
//            the landing strike's retreat roll and the siege roll.
//            `campaignUpgrade { name, summary, <effect>: spec }`: the card's campaign-only upgrade, exactly one
//            effect (CAMPAIGN_UPGRADE_EFFECTS below checks it). On for a side for a whole match when the match start
//            carries the card (CampaignUpgrades.has); off, nothing reads it. `name`·`summary` are the card detail copy.
//              firstHitBlock { hits }: each soldier's first `hits` enemy hits deal nothing (UpgradeHitBlock)
//              echoShock { delayMs, ratio }: the shell's landing shock again at the same spot after `delayMs`, at
//                `ratio` of its damage and knockback (UpgradeEchoShock; needs payload impact·splash)
//              leapImpact { radiusScale }: the leap landing's radius times `radiusScale` (UnitLeapAttack; needs
//                leapAttack.impact)
//              firstStrike { hits, damageScale }: each soldier's first `hits` contact hits deal `damageScale` times
//                their damage, as the one hit (UpgradeFirstStrike; needs contactMelee)
//              heavyThorn { every, radiusScale, damageScale }: each soldier's every `every`th thorn is
//                `radiusScale` times as thick and deals `damageScale` times its damage (UpgradeHeavyThorn; needs
//                thornAttack)
//              extraShot { shots, soldiers }: a burst fires `shots` more shells like its last one, `gapMs` apart,
//                carrying `soldiers` more soldiers in all (UpgradeExtraShot; needs payload fire.mode 'burst')
//              chainCharge { approachSpeedScale }: when its hit destroys a building, the soldiers after that building
//                run on at `approachSpeedScale` times their walk to the next hit, no wait (UpgradeChainCharge;
//                needs contactMelee·contactRebound)
//              shellShards { takenRatio, radius, damage }: every `takenRatio` of its health taken, `damage` to the
//                enemy soldiers within `radius` of its body (UpgradeShellShards)
//              wallRebound { restitution }: its bounce off walls and buildings keeps `restitution` of the speed
//                instead of rolling.wallRestitution (RollingBody; needs rolling)
//              contactFuse { buildings }: its thrown egg goes off the moment it touches an enemy soldier on the
//                ground, and an enemy building too when `buildings` (UnitLobAttack; needs lobAttack)
//              bigPop { damageScale }: its self-destruct deals `damageScale` times its damage, same radius and
//                knockback (UnitSelfDestructAttack; needs selfDestruct)
//              quickRoot { delayMs }: it stands up as its cannon after `delayMs` instead of growsCannon.delayMs
//                (ForwardCannon; needs growsCannon)
//              extraSoldiers { soldiers }: a launch carries `soldiers` more soldiers (UpgradeExtraSoldiers)
//              doubleShot { gapMs }: every thorn it throws is followed by one more at the same target `gapMs` later,
//                the attack interval unchanged (UpgradeDoubleShot; needs thornAttack)
//              longBreath { lengthScale }: its flame is `lengthScale` times as long, the arc unchanged
//                (UnitBreathAttack.length; needs breathAttack)
//              interceptFan { shots, arcDegrees }: each burst shot at an air target is `shots` seeds, the others
//                hitting the other air targets inside the `arcDegrees` fan around the aim (UpgradeInterceptFan;
//                needs burstAttack·canAttackAir)
//              chainLinks { links }: its chain holds `links` enemies instead of chainAttack.links
//                (UnitChainAttack.links; needs chainAttack)
//              heavyShock { radiusScale }: its shell's landing shock damages within `radiusScale` times the
//                radius, the damage and the shove unchanged (UpgradeHeavyShock; needs payload impact·splash)
//              swiftFlight { speedScale }: it flies `speedScale` times as fast, the climb unchanged
//                (UnitFlight.speed; needs flight)
//              longCling { durationMs }: it holds a muzzle for `durationMs` instead of stickyCling.durationMs
//                (StickyCling.tryBegin; needs stickyCling)
//            `bowlingAttack { ball, every, windupMs, swingMs, followMs, holdMs }` (a hero): a melee basic whose `every`th
//            attack throws a bowling ball (HeroBowling). Its levels unlock bowlGauge { killGauge }, recovery { reach,
//            enemyWithin, chain, dashSpeed, dashMs, restMs, pickupMs, speedStep?, spinStep? } and the ultimate's spinBall; its
//            shell's landingStrike is `{ delivery: true }`, the opening throw.
//   payload  the cannon shell that carries the unit (LaunchRules). A hero's shell has no landing shock (impact,
//            splash) but `landingStrike { radius, damage, knockback?, scatter? { ring, count }, retreat { motion:
//            'roll'|'hop', distance } }`, the hero's own strike when it lands (HeroLandingStrike)
//            buildingImpact overrides a shell's base damage to buildings. cannonRider.relaunchImpact
//            overrides the base impact of a soldier's solo return shot.
//   visual   body scale, team accent, hit effect family, optional landing husk colors and a hero's `auraColor`
//            (the ally aura ring, else the accent)
//   card     deck card and card detail copy
//   help     optional in-game help entries { section, summary, paragraphs }; section names a
//            [data-unit-help] slot in index.html (hero, construction)
//   sprite   the art contract (./<id>/sprite.js SPRITE), imported statically by
//            src/render/grain-sprite-registry.js in UNITS order; the simulation
//            Worker reads UNITS but never the registry, so it never loads art. Fields:
//              load, renderer, portrait, groundY, art?, artScale?, heroBasic?, fruitAttack?
//              shell?      { draw, turn?, flight?: 'ear'|'cone'|'soldier', sheet?,
//                          particleTrail?, aimFallback?, depthTest? }; without it the cannon
//                          shell is its picture in src/render/painted-shells.js
//              landing?    'ear-burst'
//              pose?       'kernel-thrower'|'thorn-thrower'|'body-charge'
//              roll?       { progress, tuck, setMatrix }  (HeroRollAttack)
//              rolling?    { prepare(grain, entity, world, renderTick, now, tps, orientation) }: the
//                          self-propelled rolling body's per-frame art (RollingBody)
//              motion?     { juice: rgb, stain: rgb, swing?: 'slash'|'smash', spark?: rgb, lunge?: n,
//                            grainSwing?, walkMs?, siege?, ownFacing?, rigid?, bob? } livelier motion and combat effects
//                          (src/render/unit-motion-look.js, combat-fx.js); sprite renderers on the grain rig.
//              hitscanMuzzle?, fireHoldMs?, hitscanLook? { core, edge, width, length, flash }  a rapidHitscan
//                          unit's shot; `motion.impact: 'pellet'` draws its small mark on the struck body
//              lobShot?    { scale?, spinMs?, lower?, trail? { color, from, to, alpha, sway } }  the lobbed shot in flight
//              leapLandMark? { color, edge, reach }  its leap landing in place of the shared blast
//              effectArt?  ['grain-particles'|'self-destruct-burst'|'thorn']
//              breath?     { drawFlame(ctx, flame) }: paints a breathAttack unit's flame (UnitBreathAttack)
//                          on main.js's 2D effect canvas from the screen geometry main.js measures
//                          (drawBreathFlames); its actors then also have setAim(dx, dy, breathing,
//                          alive, clockMs, cooling), facing and mouthTip(out); flame.cooling marks the
//                          wait between breaths (SustainedAttack cooldown)
//              chain?      { drawBolt(ctx, bolt) }: paints a chainAttack unit's lightning (UnitChainAttack) on
//                          main.js's 2D effect canvas (drawChainBolts) through the screen points main.js
//                          measures for its links; its actors then also have setChannel(state, clockMs, alive)
//                          (state 'channel'|'telegraph'|null) and boltTip(out)
//            Optional renderer methods the shared drawing calls when present: prepareExtraArt,
//            drawThorn(matrix, depth) (this unit's own thornAttack shot; otherwise effectArt 'thorn' draws it),
//            drawHeldKernel, drawWrapOverlay (StickyCling), drawRide (CannonRider), drawFlight and
//            drawImpact (a 'soldier' shell), drawBehind (trailing effects just behind the body),
//            drawUnderlay (see-through art under every body and face, before any of them),
//            actor.setTeam, actor.setRootStage and actor.setFlight({ phase, alive, altitude, clockMs,
//            heightPx, landStartMs, landEndMs, dropFromPx }) (Unit.flight on the render tick's clock and the
//            landing fall, main.js). The renderer draws its body and face quads
//            through drawUnitQuads(context, this.paint, …) (render/dead-unit-look.js): main.js sets
//            `paint` around a stopped, greying corpse's drawBody/drawFace (null otherwise), and its `hurt` face is every corpse's.
import { COLLISION_RADIUS_SCALE } from '../definitions/world-rules.js';
import { GRAIN_SIZE, HERO_LEVEL_KILLS } from './baseline.js';
import { SustainedAttack } from '../sim/capabilities/sustained-attack.js';
import { ImpactPoise } from '../sim/capabilities/impact-poise.js';
export class UnitDefinition {
    static validateGrowth(id, growth, unit, hero) {
        if (!hero) throw new Error(`병종 ${id}: growth(레벨 해금 효과)는 영웅만 가집니다.`);
        for (const [level, unlocks] of Object.entries(growth)) {
            const number = Number(level);
            if (!Number.isInteger(number) || number < 2 || number > HERO_LEVEL_KILLS.length)
                throw new Error(
                    `병종 ${id}의 growth 레벨은 2~${HERO_LEVEL_KILLS.length}이어야 합니다.`,
                );
            for (const [effect, spec] of Object.entries(unlocks)) {
                if (!Object.hasOwn(GROWTH_EFFECTS, effect))
                    throw new Error(`병종 ${id}의 growth[${level}].${effect}는 없는 효과입니다.`);
                GROWTH_EFFECTS[effect](id, spec, unit);
            }
        }
    }
    static validateCampaignUpgrade(id, upgrade, unit, payload) {
        const { name, summary, ...effects } = upgrade;
        if (typeof name !== 'string' || !name || typeof summary !== 'string' || !summary)
            throw new Error(`병종 ${id}의 campaignUpgrade는 name·summary가 필요합니다.`);
        const [effect, ...more] = Object.keys(effects);
        if (!effect || more.length || !Object.hasOwn(CAMPAIGN_UPGRADE_EFFECTS, effect))
            throw new Error(
                `병종 ${id}의 campaignUpgrade는 효과 하나(${Object.keys(CAMPAIGN_UPGRADE_EFFECTS).join('·')})여야 합니다.`,
            );
        if (!effects[effect] || typeof effects[effect] !== 'object')
            throw new Error(`병종 ${id}의 campaignUpgrade.${effect}가 잘못되었습니다.`);
        CAMPAIGN_UPGRADE_EFFECTS[effect](id, effects[effect], unit, payload);
        return Object.freeze({ name, summary, [effect]: Object.freeze({ ...effects[effect] }) });
    }
    static defineUnit({ id, hero = false, versusOnly = false, help = [], ...parts }) {
        if (typeof id !== 'string' || !id) throw new Error('병종 id가 필요합니다.');
        for (const key of REQUIRED)
            if (!parts[key] || typeof parts[key] !== 'object')
                throw new Error(`병종 ${id}에 ${key}가 없습니다.`);
        const unit = { ...parts.unit };
        if (unit.poise !== undefined) ImpactPoise.validateDefinition(id, unit.poise);
        // A flight (UnitFlight) is a walking soldier's one way of moving: it takes the ordinary melee path once landed.
        if (unit.flight) {
            if (hero || unit.rolling || unit.growsCannon || unit.cannonRider)
                throw new Error(
                    `병종 ${id}의 flight는 영웅·rolling·growsCannon·cannonRider와 함께 쓸 수 없습니다.`,
                );
            for (const key of ['speed', 'altitude', 'climbSpeed'])
                if (!(Number(unit.flight[key]) > 0))
                    throw new Error(`병종 ${id}의 flight.${key}는 양수여야 합니다.`);
        }
        // A sustained attack (SustainedAttack): its own duration, damage step and cooldown replace the unit's attack
        // cadence, so the unit has no cooldownMs or attackIntervalMs of its own.
        if (unit.sustain) {
            SustainedAttack.validate(id, unit.sustain);
            if (!SUSTAINED.some((key) => unit[key]))
                throw new Error(
                    `병종 ${id}의 sustain은 지속 피해형 공격(${SUSTAINED.join('·')})에만 씁니다.`,
                );
            if (unit.cooldownMs != null || unit.attackIntervalMs != null)
                throw new Error(
                    `병종 ${id}는 sustain.cooldownMs를 쓰므로 cooldownMs·attackIntervalMs를 따로 둘 수 없습니다.`,
                );
        }
        // The burst and the pulsing spin are sustained attacks; the arc sweep keeps its own timing.
        if ((unit.burstAttack || (unit.spinAttack && !unit.spinAttack.arcSweep)) && !unit.sustain)
            throw new Error(
                `병종 ${id}의 burstAttack·회전 타격(spinAttack)은 sustain이 필요합니다.`,
            );
        if (unit.spinAttack?.arcSweep && unit.sustain)
            throw new Error(`병종 ${id}의 spinAttack.arcSweep은 sustain을 쓰지 않습니다.`);
        // A breath (UnitBreathAttack) is a sustained attack: the unit's atk on every damage tick; its flame tip is the
        // attack reach.
        if (unit.breathAttack) {
            const spec = unit.breathAttack;
            for (const key of [
                'length',
                'arcDegrees',
                'turnDegreesPerSecond',
                'buildingDamageScale',
            ])
                if (!(Number(spec[key]) > 0))
                    throw new Error(`병종 ${id}의 breathAttack.${key}는 양수여야 합니다.`);
            if (spec.arcDegrees >= 180)
                throw new Error(`병종 ${id}의 breathAttack.arcDegrees는 180보다 작아야 합니다.`);
            if (!(unit.atk > 0) || !unit.sustain)
                throw new Error(
                    `병종 ${id}의 breathAttack은 atk(피해 틱당 피해)와 sustain이 필요합니다.`,
                );
            if (unit.range + (unit.size || GRAIN_SIZE) * COLLISION_RADIUS_SCALE !== spec.length)
                throw new Error(
                    `병종 ${id}의 range는 breathAttack.length에서 몸 반경을 뺀 값이어야 합니다.`,
                );
            for (const other of BREATH_EXCLUSIVE)
                if (hero || unit[other])
                    throw new Error(
                        `병종 ${id}의 breathAttack은 영웅·${other}와 함께 쓸 수 없습니다.`,
                    );
        }
        // A chain (UnitChainAttack) is a sustained attack: the unit's atk on every link at each damage tick, its first
        // link within the attack range. Its combat action is the chain alone (the same exclusions as a breath, plus it).
        if (unit.chainAttack) {
            const spec = unit.chainAttack;
            for (const key of ['links', 'bounceRange', 'buildingDamageScale'])
                if (!(Number(spec[key]) > 0))
                    throw new Error(`병종 ${id}의 chainAttack.${key}는 양수여야 합니다.`);
            if (!Number.isInteger(spec.links))
                throw new Error(`병종 ${id}의 chainAttack.links는 정수여야 합니다.`);
            if (!(unit.atk > 0) || !unit.sustain || !(unit.range > 0))
                throw new Error(
                    `병종 ${id}의 chainAttack은 atk(피해 틱당 피해)·range·sustain이 필요합니다.`,
                );
            for (const other of [...BREATH_EXCLUSIVE, 'breathAttack'])
                if (hero || unit[other])
                    throw new Error(
                        `병종 ${id}의 chainAttack은 영웅·${other}와 함께 쓸 수 없습니다.`,
                    );
        }
        // A unit that takes less damage keeps a share in (0, 1]; only a builder can limit it to building.
        const taken = unit.damageTaken;
        if (taken !== undefined) {
            if (!(Number(taken.scale) > 0 && Number(taken.scale) <= 1))
                throw new Error(`병종 ${id}의 damageTaken.scale은 0보다 크고 1 이하여야 합니다.`);
            if (taken.whileBuilding && !unit.construction)
                throw new Error(
                    `병종 ${id}의 damageTaken.whileBuilding은 construction이 필요합니다.`,
                );
        }
        const splash = unit.basicSplash;
        if (
            splash !== undefined &&
            !(Number(splash.radius) > 0 && Number(splash.damageRatio) > 0 && unit.atk > 0)
        )
            throw new Error(
                `병종 ${id}의 basicSplash는 양수 radius·damageRatio와 atk가 필요합니다.`,
            );
        if (unit.ginkgoCloud) {
            const { radius, durationMs, tickMs, totalDamage, slowPct } = unit.ginkgoCloud;
            if (
                !unit.lobAttack ||
                unit.lobAttack.fuseMs !== 0 ||
                hero ||
                !Number.isInteger(radius) ||
                radius <= 0 ||
                !Number.isInteger(durationMs) ||
                !Number.isInteger(tickMs) ||
                tickMs <= 0 ||
                durationMs < tickMs ||
                durationMs % tickMs !== 0 ||
                !Number.isInteger(unit.atk) ||
                unit.atk <= 0 ||
                totalDamage !== unit.atk * 2 ||
                unit.atk % (durationMs / tickMs) !== 0 ||
                !(slowPct > 0 && slowPct < 100)
            )
                throw new Error(
                    `병종 ${id}의 ginkgoCloud에는 즉시 착탄과 같은 크기의 착탄·장판 피해가 필요합니다.`,
                );
        }
        if (unit.plumAcid) {
            const { radius, durationMs, maxStacks, bonusPerStack } = unit.plumAcid;
            if (
                hero ||
                unit.ginkgoCloud ||
                unit.lobAttack?.fuseMs !== 0 ||
                unit.lobAttack?.explosionRadius !== radius ||
                ![radius, durationMs, maxStacks, bonusPerStack].every(
                    (value) => Number.isSafeInteger(value) && value > 0,
                )
            )
                throw new Error(
                    `병종 ${id}의 plumAcid는 즉시 터지는 즙탄과 양의 정수 설정이 필요합니다.`,
                );
        }
        if (
            unit.rapidHitscan &&
            (hero ||
                unit.attackVisual?.travel !== 'hitscan' ||
                !(unit.attackIntervalMs > 0) ||
                !(unit.atk > 0) ||
                unit.lobAttack ||
                unit.thornAttack ||
                unit.sustain ||
                unit.canAttackAir)
        )
            throw new Error(
                `병종 ${id}의 rapidHitscan에는 주기와 피해를 가진 지상 즉시 사격이 필요합니다.`,
            );
        const bowling = unit.bowlingAttack;
        if (
            bowling !== undefined &&
            !(
                hero &&
                typeof bowling.ball === 'string' &&
                Number.isInteger(bowling.every) &&
                bowling.every > 1 &&
                [bowling.windupMs, bowling.swingMs, bowling.followMs, bowling.holdMs].every(
                    (ms) => ms > 0,
                )
            )
        )
            throw new Error(
                `병종 ${id}의 bowlingAttack은 영웅의 ball·every(2 이상)·windupMs·swingMs·followMs·holdMs입니다.`,
            );
        if (unit.growth !== undefined) UnitDefinition.validateGrowth(id, unit.growth, unit, hero);
        if (unit.campaignUpgrade !== undefined)
            unit.campaignUpgrade = UnitDefinition.validateCampaignUpgrade(
                id,
                unit.campaignUpgrade,
                unit,
                parts.payload,
            );
        if (unit.workerCard && !unit.construction)
            throw new Error(`병종 ${id}의 workerCard는 construction이 필요합니다.`);
        // A hero's shell lands with the hero's landing strike in place of the shell's shock (HeroLandingStrike).
        const {
            impact,
            splash: shellSplash,
            buildingImpact,
            landingStrike: strike,
        } = parts.payload;
        const hasShellShock = !hero && impact > 0 && shellSplash > 0;
        if (
            buildingImpact !== undefined &&
            !(hasShellShock && Number.isFinite(buildingImpact) && buildingImpact > 0)
        )
            throw new Error(
                `병종 ${id}의 buildingImpact는 착탄 충격이 있는 포탄의 양수 위력이어야 합니다.`,
            );
        const relaunchImpact = unit.cannonRider?.relaunchImpact;
        if (
            relaunchImpact !== undefined &&
            !(hasShellShock && Number.isFinite(relaunchImpact) && relaunchImpact > 0)
        )
            throw new Error(
                `병종 ${id}의 relaunchImpact는 착탄 충격이 있는 재발사 포탄의 양수 위력이어야 합니다.`,
            );
        if (hero !== !!strike)
            throw new Error(
                `병종 ${id}: 영웅 포탄만 landingStrike를 가지며 영웅 포탄에는 꼭 있어야 합니다.`,
            );
        if (strike?.delivery) {
            if (Object.keys(strike).join(',') !== 'delivery' || !unit.bowlingAttack)
                throw new Error(
                    `병종 ${id}의 landingStrike.delivery는 bowlingAttack이 필요합니다.`,
                );
        } else if (strike) {
            if (impact !== undefined || shellSplash !== undefined)
                throw new Error(
                    `병종 ${id}의 영웅 포탄은 착탄 충격(impact·splash) 대신 landingStrike를 씁니다.`,
                );
            if (
                !(
                    strike.radius > 0 &&
                    strike.damage > 0 !== strike.atkRatio > 0 &&
                    strike.retreat?.distance > 0
                ) ||
                !['roll', 'hop'].includes(strike.retreat.motion) ||
                (strike.retreat.motion === 'roll' && !unit.rollAttack) ||
                (strike.scatter &&
                    !(strike.scatter.ring > 0 && Number.isInteger(strike.scatter.count)))
            )
                throw new Error(`병종 ${id}의 landingStrike가 잘못되었습니다.`);
        }
        if (Number.isFinite(Number(unit.cooldownMs)))
            unit.cooldown = Number(unit.cooldownMs) / 1000;
        if (unit.canAttackGround == null) unit.canAttackGround = (unit.atk || 0) > 0;
        return Object.freeze({
            id,
            hero,
            versusOnly,
            unit,
            payload: Object.freeze({ ...parts.payload }),
            visual: Object.freeze({ ...parts.visual }),
            card: Object.freeze({ ...parts.card }),
            help: Object.freeze(help.map((entry) => Object.freeze({ ...entry }))),
        });
    }
}

const REQUIRED = ['unit', 'payload', 'visual', 'card'];
// The attacks timed by the shared sustained-attack grammar (Definition `sustain`, SustainedAttack).
const SUSTAINED = ['breathAttack', 'spinAttack', 'burstAttack', 'chainAttack'];
// Attacks and movements a breathing unit cannot also have: its combat action is the breath alone.
const BREATH_EXCLUSIVE = [
    'flight',
    'rolling',
    'growsCannon',
    'cannonRider',
    'spinAttack',
    'burstAttack',
    'lobAttack',
    'thornAttack',
    'leapAttack',
    'contactMelee',
    'selfDestruct',
    'canAttackAir',
];

// The effects a hero level can unlock (Definition `unit.growth[level]`) and each one's check.
const GROWTH_EFFECTS = Object.freeze({
    // HeroKillEffect: the hero's killing blow on an enemy soldier.
    killEffect(id, spec, unit) {
        const keys = Object.keys(spec || {});
        if (!keys.length || keys.some((key) => !['heal', 'fillCombo', 'bounce'].includes(key)))
            throw new Error(
                `병종 ${id}의 killEffect는 heal·fillCombo·bounce 중 하나 이상이어야 합니다.`,
            );
        if (spec.heal !== undefined && !(Number.isInteger(spec.heal) && spec.heal > 0))
            throw new Error(`병종 ${id}의 killEffect.heal은 양의 정수여야 합니다.`);
        if (spec.fillCombo !== undefined && (spec.fillCombo !== true || !unit.fruitAttack))
            throw new Error(
                `병종 ${id}의 killEffect.fillCombo는 true이고 fruitAttack이 있어야 합니다.`,
            );
        const bounce = spec.bounce;
        if (
            bounce !== undefined &&
            (!(bounce.radius > 0 && bounce.damage > 0) || !unit.fruitAttack?.lob)
        )
            throw new Error(
                `병종 ${id}의 killEffect.bounce는 양수 radius·damage와 fruitAttack.lob이 필요합니다.`,
            );
    },
    // HeroPassive: always on once unlocked.
    passive(id, spec, unit) {
        const keys = Object.keys(spec || {});
        if (keys.length !== 1 || !['seedBurst', 'echoHit', 'puddle'].includes(keys[0]))
            throw new Error(`병종 ${id}의 passive는 seedBurst·echoHit·puddle 중 하나여야 합니다.`);
        const positive = (block, fields) =>
            fields.every((field) => Number.isFinite(block[field]) && block[field] > 0);
        if (
            spec.seedBurst &&
            !(
                positive(spec.seedBurst, [
                    'takenPerBurst',
                    'seeds',
                    'radius',
                    'damage',
                    'flightMs',
                ]) &&
                Number.isInteger(spec.seedBurst.takenPerBurst) &&
                Number.isInteger(spec.seedBurst.seeds)
            )
        )
            throw new Error(
                `병종 ${id}의 passive.seedBurst는 양수(정수 takenPerBurst·seeds)여야 합니다.`,
            );
        if (
            spec.echoHit &&
            !(positive(spec.echoHit, ['ratio']) && unit.fruitAttack?.kind === 'boomerang')
        )
            throw new Error(
                `병종 ${id}의 passive.echoHit은 양수 ratio와 부메랑 fruitAttack이 필요합니다.`,
            );
        if (
            spec.puddle &&
            (!positive(spec.puddle, ['durationMs', 'tickMs', 'radius', 'damage']) ||
                spec.puddle.tickMs > spec.puddle.durationMs ||
                !unit.fruitAttack?.lob)
        )
            throw new Error(
                `병종 ${id}의 passive.puddle은 양수 값(tickMs ≤ durationMs)과 fruitAttack.lob이 필요합니다.`,
            );
    },
    // HeroUltimate: the automatic strike, one kind of it.
    ultimate(id, spec, unit) {
        const kinds = ['siegeRoll', 'boomerang', 'berryRain', 'spinBall'];
        const keys = Object.keys(spec || {});
        const kind = keys.filter((key) => kinds.includes(key));
        if (
            kind.length !== 1 ||
            keys.some((key) => !['cooldownMs', 'checkMs', ...kinds].includes(key)) ||
            !(spec.cooldownMs > 0 && spec.checkMs > 0 && spec.checkMs <= spec.cooldownMs)
        )
            throw new Error(
                `병종 ${id}의 ultimate는 양수 cooldownMs·checkMs(≤ cooldownMs)와 siegeRoll·boomerang·berryRain 중 하나가 필요합니다.`,
            );
        const block = spec[kind[0]];
        const fields = {
            siegeRoll: [
                'reach',
                'hopMs',
                'hopHeight',
                'distance',
                'speed',
                'bodyScale',
                'damage',
                'buildingDamage',
            ],
            boomerang: ['length', 'radius', 'travelMs', 'damage'],
            berryRain: [
                'clusterRadius',
                'radius',
                'berries',
                'durationMs',
                'fallMs',
                'dropHeight',
                'berryRadius',
                'damage',
            ],
            spinBall: ['reach', 'windupMs'],
        }[kind[0]];
        const needs = {
            siegeRoll: !!unit.rollAttack,
            boomerang: unit.fruitAttack?.kind === 'boomerang',
            berryRain: unit.fruitAttack?.kind === 'grape',
            spinBall: !!unit.bowlingAttack && typeof block.ball === 'string',
        }[kind[0]];
        if (
            !needs ||
            !fields.every((field) => Number.isFinite(block[field]) && block[field] > 0) ||
            !(Number.isInteger(block.moreThan) && block.moreThan >= 0) ||
            (kind[0] === 'siegeRoll' && !(block.landing?.radius > 0 && block.landing.damage > 0)) ||
            (kind[0] === 'berryRain' && !Number.isInteger(block.berries))
        )
            throw new Error(`병종 ${id}의 ultimate.${kind[0]}가 잘못되었습니다.`);
    },
    // The awakening: the hero's own blocks, overridden.
    awaken(id, spec, unit) {
        const keys = Object.keys(spec || {});
        if (
            !keys.length ||
            keys.some((key) => !['bodyScale', 'spinAttack', 'fruitAttack'].includes(key))
        )
            throw new Error(
                `병종 ${id}의 awaken은 bodyScale·spinAttack·fruitAttack 중 하나 이상이어야 합니다.`,
            );
        if (spec.bodyScale !== undefined && !(spec.bodyScale > 1))
            throw new Error(`병종 ${id}의 awaken.bodyScale은 1보다 커야 합니다.`);
        const spin = spec.spinAttack;
        if (
            spin !== undefined &&
            (Object.keys(spin).join(',') !== 'rhythm' ||
                Object.keys(spin.rhythm || {}).join(',') !== 'basicsPerSweep' ||
                !(Number.isInteger(spin.rhythm.basicsPerSweep) && spin.rhythm.basicsPerSweep > 0) ||
                !unit.spinAttack?.rhythm)
        )
            throw new Error(
                `병종 ${id}의 awaken.spinAttack은 rhythm.basicsPerSweep(양의 정수)만 바꾸고 spinAttack.rhythm이 있어야 합니다.`,
            );
        const fruit = spec.fruitAttack;
        if (
            fruit !== undefined &&
            (Object.keys(fruit).length !== 1 ||
                !unit.fruitAttack ||
                (fruit.every !== undefined &&
                    !(Number.isInteger(fruit.every) && fruit.every > 0)) ||
                (fruit.twinCurve !== undefined &&
                    !(fruit.twinCurve > 0 && unit.fruitAttack.kind === 'boomerang')) ||
                (fruit.every === undefined && fruit.twinCurve === undefined))
        )
            throw new Error(
                `병종 ${id}의 awaken.fruitAttack은 every(양의 정수) 또는 twinCurve(부메랑, 양수) 하나여야 합니다.`,
            );
    },
    // HeroBowling: a basic-attack kill fills the gauge further.
    bowlGauge(id, spec, unit) {
        if (
            Object.keys(spec || {}).join(',') !== 'killGauge' ||
            !(Number.isInteger(spec.killGauge) && spec.killGauge > 0) ||
            !unit.bowlingAttack
        )
            throw new Error(
                `병종 ${id}의 bowlGauge는 killGauge(양의 정수)와 bowlingAttack이 필요합니다.`,
            );
    },
    // HeroBowling: dashing to the stopped ball and throwing it again.
    recovery(id, spec, unit) {
        const positive = [
                'reach',
                'enemyWithin',
                'chain',
                'dashSpeed',
                'dashMs',
                'restMs',
                'pickupMs',
            ],
            optional = ['speedStep', 'spinStep'];
        if (
            !unit.bowlingAttack ||
            !positive.every((key) => spec?.[key] > 0) ||
            !Number.isInteger(spec.chain) ||
            Object.keys(spec).some((key) => !positive.includes(key) && !optional.includes(key)) ||
            optional.some((key) => spec[key] !== undefined && !(spec[key] >= 0))
        )
            throw new Error(
                `병종 ${id}의 recovery는 양수 ${positive.join('·')}와 bowlingAttack이 필요합니다.`,
            );
    },
    // HeroAllyAura: the allies around the hero.
    allyAura(id, spec) {
        const effects = ['takenScale', 'movePct', 'attackSpeedPct', 'regen'].filter(
            (key) => spec?.[key] !== undefined,
        );
        if (
            !(spec?.radius > 0 && spec.refreshMs > 0) ||
            !effects.length ||
            Object.keys(spec).some(
                (key) =>
                    ![
                        'radius',
                        'refreshMs',
                        'takenScale',
                        'movePct',
                        'attackSpeedPct',
                        'regen',
                    ].includes(key),
            )
        )
            throw new Error(
                `병종 ${id}의 allyAura는 양수 radius·refreshMs와 takenScale·movePct·attackSpeedPct·regen 중 하나 이상이 필요합니다.`,
            );
        if (
            spec.attackSpeedPct !== undefined &&
            !(Number.isInteger(spec.attackSpeedPct) && spec.attackSpeedPct > 100)
        )
            throw new Error(`병종 ${id}의 allyAura.attackSpeedPct는 100보다 큰 정수여야 합니다.`);
        if (spec.takenScale !== undefined && !(spec.takenScale > 0 && spec.takenScale < 1))
            throw new Error(`병종 ${id}의 allyAura.takenScale은 0과 1 사이여야 합니다.`);
        if (spec.movePct !== undefined && !(Number.isInteger(spec.movePct) && spec.movePct > 100))
            throw new Error(`병종 ${id}의 allyAura.movePct는 100보다 큰 정수여야 합니다.`);
        const regen = spec.regen;
        if (
            regen !== undefined &&
            !(
                regen.intervalMs > 0 &&
                regen.percent > 0 &&
                Number.isInteger(regen.min) &&
                regen.min > 0
            )
        )
            throw new Error(
                `병종 ${id}의 allyAura.regen은 양수 intervalMs·percent와 양의 정수 min이 필요합니다.`,
            );
    },
});

// The effects a campaign upgrade can be (Definition `campaignUpgrade.<effect>`) and each one's check.
const CAMPAIGN_UPGRADE_EFFECTS = Object.freeze({
    // UpgradeHitBlock: the soldier's first enemy hits.
    firstHitBlock(id, spec) {
        if (
            Object.keys(spec).join(',') !== 'hits' ||
            !(Number.isInteger(spec.hits) && spec.hits > 0)
        )
            throw new Error(`병종 ${id}의 firstHitBlock은 hits(양의 정수)만 가집니다.`);
    },
    // UpgradeEchoShock: the shell's landing shock, once more.
    echoShock(id, spec, unit, payload) {
        if (
            Object.keys(spec).sort().join(',') !== 'delayMs,ratio' ||
            !(spec.delayMs > 0 && spec.ratio > 0 && spec.ratio <= 1) ||
            !(payload.impact > 0 && payload.splash > 0)
        )
            throw new Error(
                `병종 ${id}의 echoShock은 양수 delayMs·ratio(1 이하)와 포탄의 impact·splash가 필요합니다.`,
            );
    },
    // UnitLeapAttack: the landing's reach.
    leapImpact(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'radiusScale' ||
            !(spec.radiusScale > 1) ||
            !unit.leapAttack?.impact
        )
            throw new Error(
                `병종 ${id}의 leapImpact는 1보다 큰 radiusScale과 leapAttack.impact가 필요합니다.`,
            );
    },
    // UpgradeFirstStrike: the soldier's first contact hits.
    firstStrike(id, spec, unit) {
        if (
            Object.keys(spec).sort().join(',') !== 'damageScale,hits' ||
            !(Number.isInteger(spec.hits) && spec.hits > 0) ||
            !(spec.damageScale > 1) ||
            !unit.contactMelee
        )
            throw new Error(
                `병종 ${id}의 firstStrike는 hits(양의 정수)·1보다 큰 damageScale과 contactMelee가 필요합니다.`,
            );
    },
    // UpgradeHeavyThorn: every `every`th thorn.
    heavyThorn(id, spec, unit) {
        if (
            Object.keys(spec).sort().join(',') !== 'damageScale,every,radiusScale' ||
            !(Number.isInteger(spec.every) && spec.every > 1) ||
            !(spec.radiusScale > 1) ||
            !(spec.damageScale > 1) ||
            !unit.thornAttack
        )
            throw new Error(
                `병종 ${id}의 heavyThorn은 every(2 이상의 정수)·1보다 큰 radiusScale·damageScale과 thornAttack이 필요합니다.`,
            );
    },
    // UpgradeExtraShot: more shells after a burst's last one.
    extraShot(id, spec, unit, payload) {
        if (
            Object.keys(spec).sort().join(',') !== 'shots,soldiers' ||
            !(Number.isInteger(spec.shots) && spec.shots > 0) ||
            !(Number.isInteger(spec.soldiers) && spec.soldiers >= spec.shots) ||
            !['burst', 'bounce'].includes(payload.fire?.mode)
        )
            throw new Error(
                `병종 ${id}의 extraShot은 shots(양의 정수)·soldiers(shots 이상의 정수)와 포탄의 fire.mode 'burst' 또는 'bounce'가 필요합니다.`,
            );
    },
    // UpgradeChainCharge: after a building falls to its hit.
    chainCharge(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'approachSpeedScale' ||
            !(spec.approachSpeedScale > 1) ||
            !unit.contactMelee ||
            !unit.contactRebound
        )
            throw new Error(
                `병종 ${id}의 chainCharge는 1보다 큰 approachSpeedScale과 contactMelee·contactRebound가 필요합니다.`,
            );
    },
    // UpgradeShellShards: the damage it has taken.
    shellShards(id, spec) {
        if (
            Object.keys(spec).sort().join(',') !== 'damage,radius,takenRatio' ||
            !(spec.takenRatio > 0 && spec.takenRatio <= 1) ||
            !(spec.radius > 0) ||
            !(spec.damage > 0)
        )
            throw new Error(
                `병종 ${id}의 shellShards는 takenRatio(0 초과 1 이하)·양수 radius·damage가 필요합니다.`,
            );
    },
    // RollingBody: the bounce off walls and buildings.
    wallRebound(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'restitution' ||
            !unit.rolling ||
            !(spec.restitution > unit.rolling.wallRestitution && spec.restitution <= 1)
        )
            throw new Error(
                `병종 ${id}의 wallRebound는 rolling과 그 wallRestitution보다 크고 1 이하인 restitution이 필요합니다.`,
            );
    },
    // UnitLobAttack: the thrown egg's fuse on an enemy body.
    contactFuse(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'buildings' ||
            typeof spec.buildings !== 'boolean' ||
            !unit.lobAttack
        )
            throw new Error(
                `병종 ${id}의 contactFuse는 buildings(참·거짓)와 lobAttack이 필요합니다.`,
            );
    },
    // UnitSelfDestructAttack: the burst's damage.
    bigPop(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'damageScale' ||
            !(spec.damageScale > 1) ||
            !unit.selfDestruct
        )
            throw new Error(
                `병종 ${id}의 bigPop은 1보다 큰 damageScale과 selfDestruct가 필요합니다.`,
            );
    },
    // ForwardCannon: the time until the cannon stands.
    quickRoot(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'delayMs' ||
            !unit.growsCannon ||
            !(spec.delayMs > 0 && spec.delayMs < unit.growsCannon.delayMs)
        )
            throw new Error(
                `병종 ${id}의 quickRoot는 growsCannon과 그 delayMs보다 짧은 양수 delayMs가 필요합니다.`,
            );
    },
    // UpgradeExtraSoldiers: the soldiers a launch carries.
    extraSoldiers(id, spec) {
        if (
            Object.keys(spec).join(',') !== 'soldiers' ||
            !(Number.isInteger(spec.soldiers) && spec.soldiers > 0)
        )
            throw new Error(`병종 ${id}의 extraSoldiers는 soldiers(양의 정수)만 가집니다.`);
    },
    // UpgradeDoubleShot: a second thorn after each one.
    doubleShot(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'gapMs' ||
            !unit.thornAttack ||
            !(spec.gapMs > 0 && spec.gapMs < (unit.attackIntervalMs ?? unit.cooldownMs))
        )
            throw new Error(
                `병종 ${id}의 doubleShot은 thornAttack과 공격 간격보다 짧은 양수 gapMs가 필요합니다.`,
            );
    },
    // UnitBreathAttack: the flame's length.
    longBreath(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'lengthScale' ||
            !(spec.lengthScale > 1) ||
            !unit.breathAttack
        )
            throw new Error(
                `병종 ${id}의 longBreath는 1보다 큰 lengthScale과 breathAttack이 필요합니다.`,
            );
    },
    // UpgradeInterceptFan: more seeds on a burst shot at an air target.
    interceptFan(id, spec, unit) {
        if (
            Object.keys(spec).sort().join(',') !== 'arcDegrees,shots' ||
            !(Number.isInteger(spec.shots) && spec.shots > 1) ||
            !(spec.arcDegrees > 0 && spec.arcDegrees <= 180) ||
            !unit.burstAttack ||
            !unit.canAttackAir
        )
            throw new Error(
                `병종 ${id}의 interceptFan은 shots(2 이상의 정수)·arcDegrees(0 초과 180 이하)와 burstAttack·canAttackAir가 필요합니다.`,
            );
    },
    // UnitChainAttack: how many enemies the chain holds.
    chainLinks(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'links' ||
            !unit.chainAttack ||
            !(Number.isInteger(spec.links) && spec.links > unit.chainAttack.links)
        )
            throw new Error(
                `병종 ${id}의 chainLinks는 chainAttack과 그 links보다 큰 정수 links가 필요합니다.`,
            );
    },
    // UpgradeHeavyShock: the shell's landing shock.
    heavyShock(id, spec, unit, payload) {
        if (
            Object.keys(spec).join(',') !== 'radiusScale' ||
            !(spec.radiusScale > 1) ||
            !(payload.impact > 0 && payload.splash > 0)
        )
            throw new Error(
                `병종 ${id}의 heavyShock은 1보다 큰 radiusScale과 포탄의 impact·splash가 필요합니다.`,
            );
    },
    // UnitFlight: the flight's speed.
    swiftFlight(id, spec, unit) {
        if (Object.keys(spec).join(',') !== 'speedScale' || !(spec.speedScale > 1) || !unit.flight)
            throw new Error(
                `병종 ${id}의 swiftFlight는 1보다 큰 speedScale과 flight가 필요합니다.`,
            );
    },
    // StickyCling: how long it holds a muzzle.
    longCling(id, spec, unit) {
        if (
            Object.keys(spec).join(',') !== 'durationMs' ||
            !unit.stickyCling ||
            !(spec.durationMs > unit.stickyCling.durationMs)
        )
            throw new Error(
                `병종 ${id}의 longCling은 stickyCling과 그 durationMs보다 긴 durationMs가 필요합니다.`,
            );
    },
});
