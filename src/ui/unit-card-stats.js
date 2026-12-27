import { BOWLING_BALLS } from '../definitions/bowling-balls.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { KnockbackRules } from '../definitions/knockback-rules.js';
import { UnitDefinition } from '../definitions/units.js';
import { HeroGrowth } from '../sim/hero-growth.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { locale, RallyLocale } from '../i18n/locale.js';
import { ResourceDisplay } from './resource-display.js';
export class UnitCardStats {
    static seconds(ms) {
        return RallyLocale.msg('{0}초', number.format(ms / 1000));
    }
    static perShell(shots, key) {
        const values = shots.map((shot) => shot[key]);
        return values.every((value) => value === values[0])
            ? number.format(values[0])
            : values.map((value) => number.format(value)).join(' / ');
    }
    // `heroLevel`: a hero's level in the match on screen; its health and attack are that level's (HeroGrowth).
    static unitCardStats(type, rangeLevel, copy, heroLevel = 1) {
        const unit = UnitDefinition.get(type),
            hero = LaunchRules.isHeroType(type),
            hp = hero ? HeroGrowth.maxHp(type, heroLevel) : unit.hp,
            atk = hero ? HeroGrowth.atkAt(type, heroLevel) : unit.atk,
            grain = LaunchRules.grain(type),
            siege = UnitDefinition.onlyAttacksBuildings(type),
            shots = LaunchRules.volleyStats(type),
            payload = LaunchRules.payload(type),
            burst = unit.burstAttack,
            suicide = unit.selfDestruct,
            spin = unit.spinAttack,
            cloud = unit.ginkgoCloud,
            acid = unit.plumAcid;

        const movement = [
            ...(hero ? [['레벨', RallyLocale.msg('{0}레벨', number.format(heroLevel))]] : []),
            ['체력', number.format(hp)],
            ['이동 속도', number.format(unit.speed)],
        ];
        if (unit.damageTaken && !unit.damageTaken.whileBuilding)
            movement.push(['받는 피해', `${number.format(unit.damageTaken.scale * 100)}%`]);
        if (unit.flight)
            movement.push(
                ['비행 속도', number.format(unit.flight.speed)],
                ['비행 고도', number.format(unit.flight.altitude)],
            );
        movement.push(['시야', number.format(unit.sight)]);

        const breath = unit.breathAttack,
            sustain = unit.sustain;
        // A sustained attack (SustainedAttack) reads its own timing: how long one attack lasts, its damage step, its
        // cooldown, and the damage per second while it lasts.
        const sustained = sustain
            ? [
                  ['지속 중 초당 피해', number.format((atk * 1000) / sustain.tickMs)],
                  ['지속 시간', UnitCardStats.seconds(sustain.durationMs)],
                  ['피해 간격', `${UnitCardStats.seconds(sustain.tickMs)} · ${number.format(atk)}`],
                  ['재사용 대기', UnitCardStats.seconds(sustain.cooldownMs)],
              ]
            : [];
        const chain = unit.chainAttack;
        const attack = chain
            ? [
                  ['번개 사거리', number.format(unit.range)],
                  ['연결 수', RallyLocale.msg('{0}명', number.format(chain.links))],
                  ['튀는 거리', number.format(chain.bounceRange)],
                  ['건물 피해', `${number.format(chain.buildingDamageScale * 100)}%`],
                  ['대공', '공중 적 타격(투입탄 제외)'],
              ]
            : breath
              ? [
                    ['불줄기 길이', number.format(breath.length)],
                    ['불줄기 각도', `${number.format(breath.arcDegrees)}°`],
                    [
                        '방향 전환',
                        RallyLocale.msg('초당 {0}°', number.format(breath.turnDegreesPerSecond)),
                    ],
                    ['건물 피해', `${number.format(breath.buildingDamageScale * 100)}%`],
                ]
              : [
                    [
                        suicide
                            ? '자폭 피해'
                            : siege
                              ? '건물 공격력'
                              : cloud || acid
                                ? '공격 착탄 피해'
                                : '기본 공격력',
                        number.format(suicide?.damage ?? atk),
                    ],
                    [
                        suicide ? '자폭 반경' : siege ? '건물 돌격 거리' : '지상 공격 사거리',
                        number.format(suicide?.radius ?? unit.range),
                    ],
                ];
        attack.unshift(...sustained);
        if (unit.canAttackAir)
            attack.push(
                ['대공 공격력', number.format(atk * (burst?.airDamageMultiplier ?? 1))],
                ['대공 사거리', number.format(burst?.airRange ?? unit.range)],
            );
        if (spin && !spin.arcSweep) attack.push(['회전 공격 반경', number.format(spin.radius)]);
        else if (!suicide && !sustain)
            attack.push([
                '기본 공격 주기',
                UnitCardStats.seconds(unit.attackIntervalMs ?? unit.cooldownMs),
            ]);
        if (unit.leapAttack) attack.push(['도약 발동 거리', number.format(unit.leapAttack.range)]);
        const bowling = unit.bowlingAttack;
        if (bowling) {
            const ball = BOWLING_BALLS[bowling.ball];
            attack.push(
                ['볼링 투구', RallyLocale.msg('{0}번째 공격마다', number.format(bowling.every))],
                ['멜론볼 최대 피해', number.format(ball.damage)],
                ['멜론볼 건물 피해', number.format(ball.buildingDamage)],
            );
        }
        if (unit.basicSplash)
            attack.push([
                '기본 공격 주변 피해',
                RallyLocale.msg(
                    '반경 {0} · {1}%',
                    number.format(unit.basicSplash.radius),
                    number.format(unit.basicSplash.damageRatio * 100),
                ),
            ]);
        if (cloud)
            attack.push(
                ['최소 사거리', number.format(unit.minRange)],
                ['공격 착탄 반경', number.format(unit.lobAttack.explosionRadius)],
            );
        if (acid) attack.push(['공격 착탄 반경', number.format(acid.radius)]);

        const grows = unit.growsCannon,
            cannon = grows && BuildingDefinition.get(grows.building);
        // A potato neither walks nor fights: it roots where it lands and becomes a forward cannon.
        const troop = grows
            ? [
                  [
                      '생존',
                      [
                          ['체력', number.format(hp)],
                          ['시야', number.format(unit.sight)],
                      ],
                  ],
                  [
                      '변신',
                      [
                          [
                              RallyLocale.msg('{0}까지', RallyLocale.t(cannon.name)),
                              UnitCardStats.seconds(grows.delayMs),
                          ],
                          ['대포 체력', number.format(cannon.hp)],
                          ['초당 체력 감소', number.format(cannon.decay.hpPerSecond)],
                          [
                              '유지 시간',
                              UnitCardStats.seconds((cannon.hp / cannon.decay.hpPerSecond) * 1000),
                          ],
                      ],
                      copy.notes.slice(1),
                  ],
              ]
            : [
                  ['생존·기동', movement],
                  ['공격', attack, chain ? copy.notes.slice(1) : []],
              ];
        if (cloud)
            troop.push([
                '악취',
                [
                    ['악취 반경', number.format(cloud.radius)],
                    ['지속 시간', UnitCardStats.seconds(cloud.durationMs)],
                    ['이동 감속', `${number.format(cloud.slowPct)}%`],
                    [
                        '피해 간격',
                        `${UnitCardStats.seconds(cloud.tickMs)} · ${number.format(
                            cloud.totalDamage / 2 / (cloud.durationMs / cloud.tickMs),
                        )}`,
                    ],
                    ['장판 최대 피해', number.format(cloud.totalDamage / 2)],
                ],
                copy.notes.slice(1),
            ]);
        if (acid)
            troop.push([
                '산성 표식',
                [
                    ['최대 중첩', number.format(acid.maxStacks)],
                    ['지속 시간', UnitCardStats.seconds(acid.durationMs)],
                    ['중첩당 추가 피해', number.format(acid.bonusPerStack)],
                    ['타격당 최대 추가 피해', number.format(acid.bonusPerStack * acid.maxStacks)],
                ],
                copy.notes.slice(1),
            ]);
        if (unit.stickyCling)
            troop.push([
                '스킬',
                [
                    ['포구 붙기', UnitCardStats.seconds(unit.stickyCling.durationMs)],
                    ['재사용 대기', UnitCardStats.seconds(unit.stickyCling.cooldownMs)],
                ],
                copy.notes.slice(1),
            ]);
        // A building specialist: work per hit above the plain soldier's, and the damage share while it builds.
        const construction = unit.construction,
            taken = unit.damageTaken;
        if (taken?.whileBuilding)
            troop.push([
                '건설',
                [
                    ['타격당 작업량', number.format(construction.workPerHit)],
                    ['건설 중 받는 피해', `${number.format(taken.scale * 100)}%`],
                ],
                copy.notes.slice(1),
            ]);
        const rolling = unit.rolling;
        if (rolling) {
            // The motor's speed curve: top - (top - start)·e^(-drag·t).
            const start =
                rolling.topSpeed *
                ((grain.rollingDeployPct ?? rolling.launchSpeedRatio * 100) / 100);
            troop.splice(1, 1, [
                '구르기',
                [
                    ['최고 속도', number.format(rolling.topSpeed)],
                    ['착지 속도', number.format(start)],
                    [
                        '최고 속도의 95%까지',
                        UnitCardStats.seconds(
                            Math.round(
                                (Math.log((rolling.topSpeed - start) / (rolling.topSpeed * 0.05)) /
                                    rolling.drag) *
                                    10,
                            ) * 100,
                        ),
                    ],
                    ['무게', number.format(unit.mass)],
                    ['같은 적 재타격', UnitCardStats.seconds(rolling.rehitMs)],
                    ['넉백 배수', `×${number.format(KnockbackRules.gain.roll)}`],
                    ['벽 반발', number.format(rolling.wallRestitution)],
                    ['최고 속도 건물 피해', number.format(rolling.buildingDamageAtTop)],
                ],
                copy.notes.slice(1),
            ]);
        }
        const rider = unit.cannonRider;
        if (rider)
            troop.push([
                '스킬',
                [
                    ['적에게 떨어진 뒤 재탑승까지', UnitCardStats.seconds(rider.reboardDelayMs)],
                    ['탑승 시간', UnitCardStats.seconds(rider.boardMs)],
                    ['복귀 이동 속도', number.format(unit.speed * rider.returnSpeedMultiplier)],
                    [
                        '대포 탐색 거리',
                        number.format(
                            LaunchRules.maxReachOf(type, rangeLevel) *
                                rider.cannonSearchReachMultiplier,
                        ),
                    ],
                    ['재발사 인원', RallyLocale.msg('{0}명', 1)],
                    ['재발사 비용', '무료'],
                ],
                copy.notes.slice(1),
            ]);

        const deployment = [
            ['투입 비용', ResourceDisplay.costText(payload, true)],
            ['투입 인원', RallyLocale.msg('{0}명', number.format(payload.count))],
            ['착지 배치', copy.land],
        ];
        // Card ammo (CardAmmo); a hero has none.
        const ammo = LaunchRules.ammo(type);
        if (ammo)
            deployment.splice(1, 0, [
                '탄약',
                RallyLocale.msg(
                    '{0}발 · 한 발 충전 {1}',
                    number.format(ammo.max),
                    UnitCardStats.seconds(ammo.rechargeMs),
                ),
            ]);
        const firing = [
            ['발사 방식', copy.fire],
            [
                '포탄 수',
                grain.fire.mode === 'airSplit'
                    ? RallyLocale.msg('1발 → {0}발', number.format(shots.length))
                    : RallyLocale.msg(
                          '{0}발',
                          number.format(grain.fire.mode === 'bounce' ? 1 : shots.length),
                      ),
            ],
            ...(grain.fire.mode === 'bounce'
                ? [['착탄 횟수', RallyLocale.msg('{0}회', number.format(shots.length))]]
                : []),
            ['최대 발사 거리', number.format(LaunchRules.maxReachOf(type, rangeLevel))],
        ];
        if (grain.fire.mode === 'burst')
            firing.push(['발사 간격', UnitCardStats.seconds(grain.fire.gapMs)]);
        // A hero's shell has no landing shock: its landing strike (HeroLandingStrike) takes its place.
        const strike = grain.landingStrike,
            // A bowling hero's landing is its opening throw (HeroBowling).
            blast = strike?.delivery ? null : strike;
        const shellStats = [
            [
                '포탄 체력 · 발당',
                grain.fire.mode === 'airSplit'
                    ? RallyLocale.msg(
                          '{0} → {1}',
                          number.format(grain.shellHp),
                          number.format(grain.shellHp / shots.length),
                      )
                    : number.format(grain.shellHp),
            ],
            ['기준 비행 속도', number.format(LaunchRules.shellSpeed(type))],
            ...(strike?.delivery ? [['착지 공격', '앞으로 개시 투구']] : []),
            ...(blast
                ? [
                      [
                          '착지 공격',
                          RallyLocale.msg(
                              '{0}반경 {1} · 피해 {2}',
                              strike.scatter
                                  ? RallyLocale.msg(
                                        '{0}곳 · ',
                                        number.format(strike.scatter.count + 1),
                                    )
                                  : '',
                              number.format(strike.radius),
                              strike.atkRatio
                                  ? RallyLocale.msg('공격 ×{0}', number.format(strike.atkRatio))
                                  : number.format(strike.damage),
                          ),
                      ],
                      [
                          '착지 뒤 빠지기',
                          RallyLocale.msg(
                              strike.retreat.motion === 'roll' ? '굴러서 {0}' : '뛰어서 {0}',
                              number.format(Math.round(strike.retreat.distance)),
                          ),
                      ],
                  ]
                : strike
                  ? []
                  : grain.airReleaseHeight
                    ? [
                          ['공중 방출 높이', number.format(grain.airReleaseHeight)],
                          ['착탄 위력 · 발당', number.format(0)],
                      ]
                    : [
                          ['착탄 위력 · 발당', UnitCardStats.perShell(shots, 'impact')],
                          ...(shots.some((shot) => shot.buildingImpact != null)
                              ? [
                                    [
                                        '건물 착탄 위력 · 발당',
                                        UnitCardStats.perShell(shots, 'buildingImpact'),
                                    ],
                                ]
                              : []),
                          ...(rider?.relaunchImpact != null
                              ? [['재발사 착탄 위력 · 발당', number.format(rider.relaunchImpact)]]
                              : []),
                          ['착탄 반경 · 발당', UnitCardStats.perShell(shots, 'splash')],
                      ]),
        ];
        const shell = [
            ['투입', deployment],
            ['발사', firing],
            ['포탄 성능', shellStats],
        ];
        const localized = (groups) =>
            groups.map(([title, rows, notes]) => [
                RallyLocale.t(title),
                rows.map(([label, value]) => [RallyLocale.t(label), RallyLocale.t(value)]),
                notes?.map((note) => RallyLocale.t(note)),
            ]);
        return { troop: localized(troop), shell: localized(shell) };
    }
}

const number = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'ko-KR');
