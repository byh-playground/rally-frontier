export class HeroDashMotion {
    static heroDashClips(pose) {
        const dash = pose(HERO_DASH_POSE.dash),
            rest = pose(HERO_DASH_POSE.dashRest),
            key = (timeMs, parts, easing = 'inOutSine') => ({ timeMs, parts, easing }),
            clip = (keyframes) => ({ durationMs: 1000, loop: 'once', keyframes });
        return {
            dash: clip([key(0, rest), key(180, dash, 'outQuad'), key(1000, dash)]),
            dashRest: clip([key(0, dash), key(1000, rest)]),
        };
    }
    static heroDashAction(action, renderTick) {
        if (!action || (action.phase !== 'dash' && action.phase !== 'dashRest')) return null;
        const share = Math.min(
            1,
            Math.max(
                0,
                (renderTick - action.startTick) / Math.max(1, action.endTick - action.startTick),
            ),
        );
        ACTION.clip = action.phase;
        ACTION.elapsed = share * 1000;
        ACTION.dx = action.dx;
        ACTION.dy = action.dy;
        ACTION.ghost = action.phase === 'dash' ? 1 : 1 - share;
        return ACTION;
    }
    // Use the original melon submission: body-only ghosts, farthest first, no depth writes.
    static drawHeroDashGhosts(renderer, data, actor, matrix, depth) {
        if (!actor.ghost || renderer.paint) return;
        const copy = (renderer.ghostMatrix ??= new Float32Array(6)),
            context = renderer.context,
            write = context.depthWrite;
        context.depthWrite = false;
        try {
            for (let k = HERO_DASH_GHOSTS.count; k >= 1; k--) {
                copy.set(matrix);
                copy[4] += actor.ghost[0] * k;
                copy[5] += actor.ghost[1] * k;
                renderer.draw(
                    data,
                    copy,
                    depth,
                    actor,
                    0,
                    (HERO_DASH_GHOSTS.alpha * (HERO_DASH_GHOSTS.count + 1 - k)) /
                        HERO_DASH_GHOSTS.count,
                );
            }
        } finally {
            context.depthWrite = write;
        }
    }
    // Map the melon's root/limb offsets to a rig's independent parts in ground coordinates.
    // Melon's body pivot is 40 sheet units above its ground, and its neutral feet/hands
    // are at ±45/90 and ±108/36. Keep the body/face transform identical.
    static heroDashPartPose(profile, position, limb = null) {
        const { body } = profile,
            x = position[0],
            y = position[1],
            cos = Math.cos(body.r),
            sin = Math.sin(body.r);
        if (limb) {
            const at = profile[limb],
                foot = limb.startsWith('foot'),
                left = limb.endsWith('L'),
                rx = (left ? -1 : 1) * (foot ? 45 : 108),
                ry = foot ? 90 : 36,
                r = foot ? 0 : left ? 0.2 : -0.2,
                scale = Math.max(0.4, Math.min(1, Math.abs(x) / Math.abs(rx)));
            return {
                x: (at.x - rx) * scale,
                y: (at.y - ry) * scale,
                rotation: at.r - r,
                scaleX: at.s ?? 1,
                scaleY: at.s ?? 1,
            };
        }
        const px = x * body.sx,
            py = (y + 40) * body.sy;
        return {
            x: body.x + px * cos - py * sin - x,
            y: body.y + px * sin + py * cos - 40 - y,
            rotation: body.r,
            scaleX: body.sx,
            scaleY: body.sy,
        };
    }
}
// Shared dash art, extracted from the original melon recovery dash.
// Rigs adapt the same pose profile to their own joints; phases and ghosts are identical.
export const HERO_DASH_GHOSTS = Object.freeze({ count: 3, spacing: 34, alpha: 0.45 });

export const HERO_DASH_POSE = Object.freeze({
    dash: Object.freeze({
        body: { x: 14, y: 18, r: 0.36, sx: 1.12, sy: 0.88 },
        stem: -0.6,
        handL: { x: -110, y: 10, r: 1.3, s: 0.95 },
        handR: { x: -58, y: 62, r: 1.1 },
        footL: { x: -82, y: 64, r: -0.9 },
        footR: { x: 54, y: 90, r: 0.15 },
    }),
    dashRest: Object.freeze({
        body: { x: -4, y: 14, r: -0.06, sx: 1.1, sy: 0.9 },
        stem: 0.3,
        handL: { x: -112, y: 52, r: 0.2 },
        handR: { x: 104, y: 52, r: -0.2 },
        footL: { x: -62, y: 90, r: -0.1 },
        footR: { x: 56, y: 90, r: 0.1 },
    }),
});

const ACTION = { clip: '', elapsed: 0, dx: 0, dy: 0, ghost: 0 };
