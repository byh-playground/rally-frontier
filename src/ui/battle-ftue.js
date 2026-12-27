import { RallyLocale } from '../i18n/locale.js';
import { LaunchRules } from '../sim/launch-rules.js';
import { BuildingDefinition } from '../definitions/buildings.js';
import { CAPTURE_RADIUS } from '../definitions/combat-rules.js';
import { UnitDefinition } from '../definitions/units.js';
import { ConstructionRules } from '../sim/construction-rules.js';
export class BattleGuide {
    // A local presentation hint, never a command, saved game field, or network state.
    static chargeFeedback(heldMs, target = null) {
        const held = Math.max(0, Math.round(heldMs));
        const power = LaunchRules.power(held);
        const phase = LaunchRules.overheated(held)
            ? 'overheated'
            : power >= 1
              ? 'full'
              : target === 'practice' || target === 'capture'
                ? 'target'
                : 'charging';
        const label =
            phase === 'overheated'
                ? RallyLocale.t('과열 · 발사 불가')
                : target === 'capture'
                  ? RallyLocale.t('거점으로 집결 · 떼기')
                  : phase === 'full'
                    ? target === 'capture-miss'
                        ? RallyLocale.t('거점 범위 밖')
                        : RallyLocale.t('최대 · 지금 떼기')
                    : phase === 'target'
                      ? RallyLocale.t('표적 조준 · 떼기')
                      : RallyLocale.msg('충전 {0}%', Math.floor(power * 100));
        return { power, phase, label };
    }
    static pointOf(s, id) {
        return s.capturePoints?.find((point) => point.id === id);
    }
    static activeBuilding(s, point) {
        return s.buildings?.find((b) => b.id === point?.outpostId && b.alive !== false);
    }
    static pointGuide(s, point, side, kind, label) {
        if (!point) return null;
        const building = BattleGuide.activeBuilding(s, point);
        if (building?.construction && building.side === side)
            label =
                s.wallet[side] <= 0
                    ? RallyLocale.t('식량 대기 · 건설 재개')
                    : RallyLocale.msg(
                          '건설 {0}%',
                          Math.floor(ConstructionRules.progress(building.construction) * 100),
                      );
        return { id: point.id, x: point.x, y: point.y, kind, label };
    }
    static campaignGuide(stage, s, side) {
        if (!stage || !s || side !== 0) return null;
        const practice = stage.practice;
        if (practice && s.campaignPractice?.doneTick === null) {
            const target = s.units?.find((u) => u.practiceTarget && u.alive !== false);
            if (target)
                return {
                    id: target.id,
                    x: target.x,
                    y: target.y,
                    kind: 'practice',
                    label:
                        stage.id === 'paddy-first-shot' && !s.launchStats?.launches?.[side]
                            ? RallyLocale.t('표적 쪽을 꾹 누르기')
                            : RallyLocale.msg(
                                  '{0}로 표적 공격',
                                  RallyLocale.t(UnitDefinition.get(practice.card).name),
                              ),
                };
            const id = practice.built ?? practice.clamp ?? practice.building;
            return BattleGuide.pointGuide(
                s,
                BattleGuide.pointOf(s, id),
                side,
                'practice',
                RallyLocale.t('연습 목표'),
            );
        }
        if (stage.mission?.firstCapture && !s.campaignMission?.firstCaptureComplete) {
            const point = BattleGuide.pointOf(s, stage.mission.firstCapture);
            if (!point) return null;
            const captureAim = point.owner == null && point.enabled;
            const label =
                point.owner != null && point.owner !== side
                    ? RallyLocale.t('적 거점 공격')
                    : captureAim
                      ? RallyLocale.t('거점 쪽을 꾹 누르기')
                      : RallyLocale.t('병력 보내기');
            return {
                ...BattleGuide.pointGuide(s, point, side, 'capture', label),
                captureAim,
            };
        }
        if (stage.id === 'paddy-first-shot' && s.campaignMission?.firstCaptureComplete) {
            const point = BattleGuide.pointOf(s, stage.mission.firstCapture);
            if (
                point?.owner === side &&
                (point.harvest?.deliveredAmount ?? 0) === 0 &&
                s.wallet[side] < LaunchRules.walletCap
            ) {
                const gathering = s.units?.some(
                    (unit) =>
                        unit.side === side &&
                        unit.alive !== false &&
                        unit.harvestJob?.pointId === point.id,
                );
                if (gathering)
                    return BattleGuide.pointGuide(
                        s,
                        point,
                        side,
                        'harvest',
                        RallyLocale.t('식량 운반 중'),
                    );
                const troopsNearby = s.units?.some(
                    (unit) =>
                        unit.side === side &&
                        unit.alive !== false &&
                        (unit.x - point.x) ** 2 + (unit.y - point.y) ** 2 <= CAPTURE_RADIUS ** 2,
                );
                return troopsNearby
                    ? BattleGuide.pointGuide(
                          s,
                          point,
                          side,
                          'harvest',
                          RallyLocale.t('식량 준비 중'),
                      )
                    : BattleGuide.pointGuide(
                          s,
                          point,
                          side,
                          'capture',
                          RallyLocale.t('병력 보내기'),
                      );
            }
            const enemy = s.buildings?.find(
                (b) =>
                    b.side !== side && b.alive !== false && BuildingDefinition.isMainBase(b.type),
            );
            if (enemy)
                return {
                    id: enemy.id,
                    x: enemy.x,
                    y: enemy.y,
                    kind: 'base',
                    label: RallyLocale.t('적 본진'),
                };
        }
        return null;
    }
    static oilGuide(s, side) {
        const cannons = LaunchRules.launchCannons(s, side);
        let nearest = null,
            distance = Infinity;
        for (const point of s.capturePoints ?? []) {
            if (point.resourceType !== 'premium' || point.owner === side || point.enabled === false)
                continue;
            const d = Math.min(...cannons.map((b) => Math.hypot(point.x - b.x, point.y - b.y)));
            if (d < distance) {
                distance = d;
                nearest = point;
            }
        }
        return BattleGuide.pointGuide(s, nearest, side, 'oil', RallyLocale.t('기름 거점'));
    }
    // Compact silhouettes are generated from the same volley geometry as the aiming rings.
    // Single ordinary shells need no badge. No extra card row or new gameplay data.
    static patternMarkup(type) {
        const grain = LaunchRules.grain(type);
        if (!grain || LaunchRules.isHeroType(type)) return '';
        const fire = grain.fire;
        if (fire.mode === 'single' && !grain.airReleaseHeight) return '';
        let art;
        if (fire.mode === 'bounce')
            art =
                '<path d="M2 18Q6 2 12 18Q16 7 21 18Q24 12 27 18"/><circle cx="12" cy="18" r="1.8"/><circle cx="21" cy="18" r="1.8"/><circle cx="27" cy="18" r="1.8"/>';
        else if (fire.mode === 'airSplit')
            art =
                '<path d="M14 25V17M14 17L3 5M14 17L8 4M14 17V3M14 17L20 4M14 17L25 5"/><circle cx="14" cy="17" r="2"/>';
        else if (grain.airReleaseHeight)
            art =
                '<path d="M14 25V12M4 11Q14 0 24 11M4 11L14 16L24 11"/><circle cx="14" cy="19" r="2"/>';
        else {
            const cannon = { type: BuildingDefinition.forRole('mainBase'), x: 1500, y: 1500 };
            const shots = LaunchRules.volley(
                type,
                { x: cannon.x, y: cannon.y - LaunchRules.maxReachOf(type) },
                cannon,
                { width: 3000, height: 3000 },
            );
            const minX = Math.min(...shots.map((p) => p.x)),
                maxX = Math.max(...shots.map((p) => p.x)),
                minY = Math.min(...shots.map((p) => p.y)),
                maxY = Math.max(...shots.map((p) => p.y));
            const span = Math.max(1, maxX - minX, maxY - minY);
            const scale = 18 / span;
            const ordered = fire.mode === 'burst';
            const dots = shots.map((p, i) => {
                const x = 14 + (p.x - (minX + maxX) / 2) * scale;
                const y = 12 + (p.y - (minY + maxY) / 2) * scale;
                return { x: Math.round(x), y: Math.round(y), i };
            });
            art =
                (ordered && span > 1
                    ? '<path d="M' + dots.map((p) => p.x + ' ' + p.y).join('L') + '"/>'
                    : '') +
                dots.map((p) => '<circle cx="' + p.x + '" cy="' + p.y + '" r="2.3"/>').join('');
            if (span === 1 && shots.length > 1)
                art =
                    '<circle cx="14" cy="12" r="6"/><circle cx="14" cy="12" r="2.5"/><path d="M14 21v4M7 23h14"/>';
        }
        return (
            '<svg class="launch-pattern-icon" aria-hidden="true" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
            art +
            '</svg>'
        );
    }
}

export class BattleFtue {
    static target = null;
    static oilUntil = 0;
    static interceptionHintSeen = false;

    static update(stage, s, side, card) {
        this.target =
            BattleGuide.campaignGuide(stage, s, side) ??
            (performance.now() < this.oilUntil ? BattleGuide.oilGuide(s, side) : null);
        const root = document.getElementById('gameScreen');
        root.toggleAttribute('data-ftue-target', !!this.target);
        const target = this.target;
        const outOfRange =
            target &&
            (target.captureAim || target.kind === 'oil') &&
            card &&
            LaunchRules.launchCannons(s, side).every(
                (b) =>
                    Math.hypot(b.x - target.x, b.y - target.y) >
                    LaunchRules.maxReachOf(card, s.launchRangeLevel?.[side] ?? 0) +
                        LaunchRules.captureHoldRadius,
            );
        document.getElementById('launchRangeBtn').toggleAttribute('data-ftue-pulse', !!outOfRange);
        return target;
    }

    static clear() {
        this.target = null;
        this.oilUntil = 0;
        this.interceptionHintSeen = false;
        this.renderer = null;
        document.getElementById('gameScreen')?.removeAttribute('data-ftue-target');
        document.getElementById('launchRangeBtn')?.removeAttribute('data-ftue-pulse');
        const marker = document.getElementById('battleFtueMarker');
        if (marker) marker.hidden = true;
    }

    static requestOil() {
        this.oilUntil = performance.now() + 4500;
    }

    static chargeTarget(shots, type, snapshot) {
        const target = this.target;
        if (!target || !shots.length) return null;
        if (target.captureAim)
            return shots.some(
                ({ x, y }) =>
                    LaunchRules.captureHoldPoint(snapshot.capturePoints, type, x, y) === target.id,
            )
                ? 'capture'
                : 'capture-miss';
        return target.kind === 'practice' &&
            shots.some(
                (shot) =>
                    Math.hypot(shot.x - target.x, shot.y - target.y) <=
                    LaunchRules.landingArea(type, shot),
            )
            ? 'practice'
            : null;
    }

    static render(renderer, insets, hidden) {
        const marker = document.getElementById('battleFtueMarker');
        const target = this.target;
        this.renderer = renderer;
        if (!marker) return;
        if (!target || hidden || (target.kind === 'oil' && performance.now() >= this.oilUntil)) {
            marker.hidden = true;
            return;
        }
        const canvas = renderer.canvas;
        const width = canvas.clientWidth,
            height = canvas.clientHeight;
        if (!width || !height) {
            marker.hidden = true;
            return;
        }
        const [px, py] = renderer.worldToPx(renderer.viewX(target.x), renderer.viewY(target.y));
        const x = (px * width) / canvas.width,
            y = (py * height) / canvas.height;
        const margin = 24;
        const left = Math.min(width / 2, Math.max(margin, insets.left)),
            right = Math.max(width / 2, width - Math.max(margin, insets.right)),
            top = Math.min(height / 2, Math.max(margin + 18, insets.top)),
            bottom = Math.max(height / 2, height - Math.max(margin, insets.bottom));
        const edge = x < left || x > right || y < top || y > bottom;
        const dx = x - width / 2,
            dy = y - height / 2;
        const cx = Math.max(left, Math.min(right, x));
        const cy = Math.max(top, Math.min(bottom, y));
        marker.hidden = false;
        marker.toggleAttribute('data-edge', edge);
        marker.tabIndex = edge ? 0 : -1;
        marker.setAttribute('aria-hidden', String(!edge));
        const label = edge ? RallyLocale.msg('{0} · 이동', target.label) : target.label;
        if (marker.dataset.label !== label) {
            marker.dataset.label = label;
            marker.querySelector('span').textContent = label;
            marker.setAttribute('aria-label', label);
        }
        marker.style.transform = 'translate(' + Math.round(cx) + 'px,' + Math.round(cy) + 'px)';
        marker.style.setProperty('--guide-angle', Math.atan2(dy, dx) + Math.PI / 2 + 'rad');
        const labelHalf = Math.min(78, width / 2);
        marker.style.setProperty(
            '--guide-label-shift',
            Math.round(Math.max(labelHalf, Math.min(width - labelHalf, cx)) - cx) + 'px',
        );
        marker.toggleAttribute(
            'data-label-below',
            cy < top + 24 || (target.kind === 'capture' && !edge && cy <= bottom - 42),
        );
        if (!marker.onclick)
            marker.onclick = () => {
                const r = this.renderer,
                    goal = this.target;
                if (!marker.hidden && marker.hasAttribute('data-edge') && r && goal)
                    r.focusViewWorld(r.viewX(goal.x), r.viewY(goal.y));
            };
    }
}
