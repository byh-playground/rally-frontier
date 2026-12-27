// A sprite actor owns a local animation clock. Its specialized seek() interprets that clock for its rig.
export class SpriteActor {
    seekFrom(startedAt, time) {
        this.startedAt = startedAt;
        return this.seek(time);
    }
}
// CAN-BE: only a dash-capable rig accepts the screen-space afterimage offset.
// Reuse one two-number buffer; a disabled trail is a null reference, not an extra draw.
export const WithDashTrail = (Base) =>
    class extends Base {
        clearGhost() {
            this.ghost = null;
        }
        setGhostOffset(x, y) {
            const step = (this.ghostStep ??= [0, 0]);
            step[0] = x;
            step[1] = y;
            this.ghost = step;
        }
    };
