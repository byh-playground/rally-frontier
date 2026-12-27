import { RallyLocale } from '../i18n/locale.js';
import { BlightBoss } from '../sim/blight-boss.js';
import { CampaignMission } from '../sim/campaign-mission.js';
export class CampaignGoalPresentation {
    static formatCountdown(seconds) {
        const value = Math.max(0, Math.ceil(seconds));
        return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
    }
    static missionGoal(stage) {
        if (stage.mission?.surviveMs)
            return RallyLocale.msg(
                '{0} 버티기 · 대포 {1}곳 사수',
                CampaignGoalPresentation.formatCountdown(stage.mission.surviveMs / 1000),
                stage.mission.guard.cannons.length,
            );
        if (stage.mission?.firstCapture) return RallyLocale.t('전진 거점 완공');
        return RallyLocale.t(ATTACK_GOAL);
    }
    // The main goal on the new campaign's briefing: a stage that asks for the first outpost first still ends on the base.
    static briefGoal(stage) {
        return stage.mission?.firstCapture
            ? RallyLocale.t('전진 거점 짓고 적 본진 파괴')
            : CampaignGoalPresentation.missionGoal(stage);
    }
    // The side goal as the briefing states it, before the match (the declaration, campaign.js `sideGoal`).
    static sideGoalBrief(goal) {
        if (goal.kind === 'freeCaptives')
            return goal.count === undefined
                ? RallyLocale.t('포로 모두 구하기')
                : RallyLocale.msg('포로 {0}명 구하기', goal.count);
        if (goal.kind === 'breakRoots') return RallyLocale.t('감염 밭 모두 정화');
        if (goal.kind === 'withinMs')
            return RallyLocale.msg(
                '{0} 안에 이기기',
                CampaignGoalPresentation.formatCountdown(goal.ms / 1000),
            );
        if (goal.kind === 'lossesAtMost')
            return RallyLocale.msg('병력 손실 {0}명 이하로 이기기', goal.count);
        if (goal.kind === 'allReinforcements')
            return RallyLocale.t('주머니를 모두 깨서 지원군 가득 받기');
        const percent = Math.round(goal.hpRatio * 100);
        return goal.point === undefined
            ? RallyLocale.msg('본진 체력 {0}% 이상 유지', percent)
            : RallyLocale.msg('{1} 체력 {0}% 이상 유지', percent, RallyLocale.t(goal.name));
    }
    // The side goal's line under the objective (SideGoal, the snapshot's `sideGoal`): what it asks and how far it is.
    static sideGoalLine(goal, tick, tps) {
        const percent = (ratio) => `${Math.round(ratio * 100)}%`;
        let text, detail;
        if (goal.kind === 'freeCaptives') {
            text = RallyLocale.msg('포로 구하기 {0}/{1}', goal.freed, goal.need);
        } else if (goal.kind === 'breakRoots') {
            text = RallyLocale.t('감염 밭 정화');
            if (goal.roots) detail = RallyLocale.msg('남은 {0}개', goal.roots);
        } else if (goal.kind === 'withinMs') {
            text = RallyLocale.msg(
                '{0} 안에 이기기',
                CampaignGoalPresentation.formatCountdown(goal.ms / 1000),
            );
            detail = RallyLocale.msg(
                '남은 {0}',
                CampaignGoalPresentation.formatCountdown(
                    goal.deadlineTick === null ? goal.ms / 1000 : (goal.deadlineTick - tick) / tps,
                ),
            );
        } else if (goal.kind === 'allReinforcements') {
            text = RallyLocale.msg('지원군 주머니 {0}/{1}', goal.broken, goal.total);
        } else if (goal.kind === 'lossesAtMost') {
            text = RallyLocale.msg('병력 손실 {0}명 이하', goal.count);
            detail = RallyLocale.msg('지금 {0}명', goal.lost);
        } else {
            text =
                goal.point === undefined
                    ? RallyLocale.msg('본진 {0} 이상 유지', percent(goal.hpRatio))
                    : RallyLocale.msg(
                          '{1} {0} 이상 유지',
                          percent(goal.hpRatio),
                          RallyLocale.t(goal.name),
                      );
            detail = RallyLocale.msg('지금 {0}', percent(goal.hpNow));
        }
        if (goal.status === 'met') return `✓ ${text}`;
        if (goal.status === 'missed') return `✗ ${text}`;
        return detail ? `${text} · ${detail}` : text;
    }
    static firstShotPractice(stage, snapshot) {
        return stage?.id === 'paddy-first-shot' && snapshot.campaignPractice?.doneTick === null;
    }
    static currentGoal(stage, snapshot) {
        // A practice (CampaignPractice, the snapshot's `campaignPractice`) comes before every other goal: its cue stays
        // on the battle screen until the last target is down.
        const practice = snapshot.campaignPractice;
        if (practice && practice.doneTick === null)
            return {
                key: 'practice',
                label: RallyLocale.msg('써 보기 · 남은 표적 {0}', practice.left),
                cue: CampaignGoalPresentation.firstShotPractice(stage, snapshot)
                    ? {
                          title: RallyLocale.t('첫 발사'),
                          text: RallyLocale.t('표적 쪽을 길게 누르고, 조준 원이 닿으면 떼세요.'),
                      }
                    : { title: RallyLocale.t('써 보기'), text: RallyLocale.t(stage.practice.cue) },
            };
        // A boss stage's goal is the enemy main base too; the objective's second line says how the boss is (BlightBoss,
        // the snapshot's `blightBoss`), and a hero boss's awakening is announced.
        if (stage.boss && BlightBoss.field(stage.boss.type)) {
            const fog = snapshot.blightBoss;
            return {
                key: 'attack',
                label: RallyLocale.t(ATTACK_GOAL),
                detail:
                    fog &&
                    (fog.subduedTick !== null
                        ? RallyLocale.t('검은 안개가 흩어졌어요')
                        : fog.retreating
                          ? RallyLocale.t('뿌리로 물러나 회복해요')
                          : RallyLocale.msg(
                                '안개 {0}% 남음',
                                Math.ceil((100 * fog.hp) / fog.maxHp),
                            )),
            };
        }
        if (stage.boss) {
            const boss = snapshot.blightBoss,
                left = boss?.untilAwaken ?? 0,
                goal = { key: 'attack', label: RallyLocale.t(ATTACK_GOAL) };
            if (boss && boss.subduedTick !== null)
                return { ...goal, detail: RallyLocale.t('영웅이 정신을 차렸어요') };
            if (boss?.retreating)
                return { ...goal, detail: RallyLocale.t('영웅이 본진으로 물러나 회복해요') };
            return left
                ? { ...goal, detail: RallyLocale.msg('영웅 각성까지 {0}명', left) }
                : {
                      ...goal,
                      key: 'boss-awakened',
                      detail: RallyLocale.t('영웅이 각성했어요'),
                      cue: {
                          title: RallyLocale.t('영웅 각성'),
                          text: RallyLocale.t('깜부기 영웅이 각성했어요. 병사를 모아 막아요!'),
                      },
                  };
        }
        const mission = snapshot.campaignMission;
        if (stage.mission?.surviveMs) {
            if (mission?.phase === 'complete')
                return { key: 'complete', label: RallyLocale.t('버티기 성공') };
            const count = stage.mission.waves.length,
                wave = (mission?.waveIndex ?? -1) + 1,
                // The cannon the enemy is after now (CampaignDefense, the snapshot's `assault`).
                target = snapshot.assault?.cannons[snapshot.assault.target];
            return {
                key: `wave-${wave}`,
                label: target
                    ? RallyLocale.msg('적의 목표: {0}', RallyLocale.t(target.name))
                    : RallyLocale.t('버티기'),
                // Ticks left on the mission's clock (held while a practice runs).
                timerTicks: mission ? mission.endTick - CampaignMission.clock(snapshot) : null,
                ...(wave && {
                    cue: {
                        title: RallyLocale.msg('{0}차 공격', wave),
                        text:
                            wave === count
                                ? RallyLocale.t('마지막 공격이에요. 끝까지 버티세요!')
                                : RallyLocale.t('대포를 모두 사수하세요.'),
                    },
                }),
            };
        }
        if (stage.mission?.firstCapture && !mission?.firstCaptureComplete)
            return { key: 'first-capture', label: RallyLocale.t('전진 거점 완공') };
        return { key: 'attack', label: RallyLocale.t(ATTACK_GOAL) };
    }
    // What is announced on the map now: each black fog gathering (FogArrival, `fogArrival.coming`), each black potato
    // about to come down (BlackCannon, `blackCannon.coming`) and the enemy's next target while it is under warning (CampaignDefense, `assault`), with the whole seconds left. The edge alert, the
    // minimap ping and the cue line read this one list, so all three tell the same thing.
    static mapAlerts(snapshot, tps) {
        const seconds = (tick) => Math.max(0, Math.ceil((tick - snapshot.tick) / tps)),
            alerts = (snapshot?.fogArrival?.coming ?? []).map((fog) => ({
                id: `fog-${fog.arriveTick}`,
                kind: 'fog',
                x: fog.x,
                y: fog.y,
                seconds: seconds(fog.arriveTick),
            }));
        for (const landing of snapshot?.blackCannon?.coming ?? [])
            alerts.push({
                id: `cannon-${landing.landTick}-${Math.round(landing.x)}`,
                kind: 'cannon',
                x: landing.x,
                y: landing.y,
                seconds: seconds(landing.landTick),
            });
        const assault = snapshot?.assault;
        if (assault?.warnTick != null && snapshot.tick >= assault.warnTick) {
            const next = assault.cannons[assault.next];
            alerts.push({
                id: `target-${assault.switchTick}`,
                kind: 'target',
                x: next.x,
                y: next.y,
                name: next.name,
                seconds: seconds(assault.switchTick),
            });
        }
        return alerts;
    }
    // The cue line's words for the most urgent of them.
    static alertCue(alert) {
        if (alert.kind === 'cannon')
            return {
                title: RallyLocale.t('검은 감자'),
                text: RallyLocale.msg('검은 감자가 {0}초 뒤 떨어져요', alert.seconds),
            };
        return alert.kind === 'fog'
            ? {
                  title: RallyLocale.t('검은 안개'),
                  text: RallyLocale.msg('검은 안개가 {0}초 뒤 나타나요', alert.seconds),
              }
            : {
                  title: RallyLocale.t('목표 경고'),
                  text: RallyLocale.msg(
                      '{0}초 뒤 적의 목표가 바뀌어요: {1}',
                      alert.seconds,
                      RallyLocale.t(alert.name),
                  ),
              };
    }
}

const CUE_SECONDS = 3;
const ATTACK_GOAL = '적 본진 파괴';

export class CampaignPresentation {
    static openingTargets(stage, snapshot) {
        return CampaignGoalPresentation.firstShotPractice(stage, snapshot)
            ? snapshot.units.filter((unit) => unit.alive !== false && unit.practiceTarget)
            : [];
    }

    static install(find) {
        this.$ = find;
    }

    static renderBattle(stage, snapshot, tps, guide = null) {
        if (!stage) {
            this.clearBattle();
            return;
        }
        const tick = snapshot.tick;
        const goal = CampaignGoalPresentation.currentGoal(stage, snapshot);
        const $ = this.$;
        const side = snapshot.sideGoal;
        if (this.battle?.stage !== stage || tick < this.battle.tick) {
            this.battle = {
                stage,
                goal: goal.key,
                announced: new Set([goal.key]),
                sideStatus: side?.status,
                cueEnd: 0,
                cueTitle: '',
                cueText: '',
            };
            $('campaignObjective').classList.remove('hidden');
            if (goal.key === 'practice') this.showCue(goal.cue.title, goal.cue.text, tick, tps);
            else
                this.showCue(
                    RallyLocale.t('전투 목표'),
                    CampaignGoalPresentation.missionGoal(stage),
                    tick,
                    tps,
                );
        } else if (this.battle.goal !== goal.key) {
            const after = this.battle.goal;
            this.battle.goal = goal.key;
            // The practice is over: the stage's own mission starts now.
            if (after === 'practice')
                this.showCue(
                    RallyLocale.t('전투 목표'),
                    CampaignGoalPresentation.missionGoal(stage),
                    tick,
                    tps,
                );
            else if (!this.battle.announced.has(goal.key)) {
                this.battle.announced.add(goal.key);
                this.showCue(
                    after === 'first-capture'
                        ? RallyLocale.t('전진 거점 완공')
                        : (goal.cue?.title ?? RallyLocale.t('다음 목표')),
                    after === 'first-capture'
                        ? RallyLocale.t('병력이 논의 식량을 주워 대포로 옮겨요.')
                        : (goal.cue?.text ?? goal.label),
                    tick,
                    tps,
                );
            } else {
                this.battle.cueEnd = tick;
            }
        }
        if ($('campaignObjectiveLabel').textContent !== goal.label)
            $('campaignObjectiveLabel').textContent = goal.label;
        this.battle.tick = tick;
        // The objective's second line: the survival countdown, or the goal's own detail (the boss's awakening).
        const timer = $('campaignObjectiveTimer'),
            detail =
                goal.timerTicks == null
                    ? goal.detail
                    : RallyLocale.msg(
                          '남은 시간 {0}',
                          CampaignGoalPresentation.formatCountdown(goal.timerTicks / tps),
                      );
        timer.hidden = detail == null;
        if (!timer.hidden && timer.textContent !== detail) timer.textContent = detail;
        // The side goal's own line, and a short cue the moment it is met.
        const sideLine = $('campaignObjectiveSide'),
            sideText = side ? CampaignGoalPresentation.sideGoalLine(side, tick, tps) : null;
        sideLine.hidden = sideText == null;
        $('campaignSideToggle').hidden = sideText == null;
        $('campaignObjective').classList.toggle('has-side', sideText != null);
        const sideValue = $('campaignObjectiveSideText');
        if (sideText != null && sideValue.textContent !== sideText)
            sideValue.textContent = sideText;
        if (side && side.status !== this.battle.sideStatus) {
            this.battle.sideStatus = side.status;
            if (side.status === 'met')
                this.showCue(
                    RallyLocale.t('보조 목표 달성'),
                    CampaignGoalPresentation.sideGoalLine(side, tick, tps).slice(2),
                    tick,
                    tps,
                );
        }
        // A new target of the enemy's gets a short cue the tick it takes over.
        const target = snapshot.assault?.target;
        if (target !== undefined && target !== this.battle.target) {
            if (this.battle.target !== undefined)
                this.showCue(
                    RallyLocale.t('목표 전환'),
                    RallyLocale.msg(
                        '적의 새 목표예요: {0}',
                        RallyLocale.t(snapshot.assault.cannons[target].name),
                    ),
                    tick,
                    tps,
                );
            this.battle.target = target;
        }
        // The cue line shows the goal's cue while that runs. After it, what is announced on the map (`mapAlerts`) is
        // told for as long as it is under warning. An alert keeps no record of its own: it never uses up a goal's cue.
        // A running practice keeps its own cue on whenever no newer cue runs.
        const shortCue = tick < this.battle.cueEnd,
            goalCue =
                (shortCue &&
                    !(goal.key === 'practice' && guide && stage.id === 'paddy-first-shot')) ||
                (goal.key === 'practice' && !guide);
        let alert = null;
        if (!goalCue)
            for (const candidate of CampaignGoalPresentation.mapAlerts(snapshot, tps))
                if (!alert || candidate.seconds < alert.seconds) alert = candidate;
        if (goalCue || alert) {
            const cue = shortCue
                ? { title: this.battle.cueTitle, text: this.battle.cueText }
                : goalCue
                  ? goal.cue
                  : CampaignGoalPresentation.alertCue(alert);
            if ($('campaignCueTitle').textContent !== cue.title)
                $('campaignCueTitle').textContent = cue.title;
            if ($('campaignCueText').textContent !== cue.text)
                $('campaignCueText').textContent = cue.text;
        }
        $('campaignCue').classList.toggle('hidden', !goalCue && !alert);
    }

    static showCue(title, text, tick, tps) {
        this.battle.cueEnd = tick + Math.ceil(CUE_SECONDS * tps);
        this.battle.cueTitle = title;
        this.battle.cueText = text;
    }

    static clearBattle() {
        if (!this.battle) return;
        this.battle = null;
        this.$('campaignObjective').classList.add('hidden');
        this.$('campaignCue').classList.add('hidden');
    }
}
