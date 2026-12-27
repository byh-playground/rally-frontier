export class FieldLightOcclusion {
    // Test the source-to-receiver segment in world space, not the camera depth
    // buffer. Decks are thin opaque planes over the lower terrain.
    static bridgeBlocksLight(atlas, x, z, height, toX, toZ, toHeight) {
        if (!atlas.bridges.length || height === toHeight) return false;
        const candidates = atlas.bridgeIndex.query(
            Math.min(x, toX),
            Math.min(z, toZ),
            Math.max(x, toX),
            Math.max(z, toZ),
        );
        for (const bridge of candidates) {
            const t = (bridge.elevation - height) / (toHeight - height);
            if (t <= 0 || t >= 1) continue;
            const dx = x + (toX - x) * t - bridge.x;
            const dz = z + (toZ - z) * t - bridge.y;
            const c = Math.cos(bridge.angle || 0);
            const s = Math.sin(bridge.angle || 0);
            if (
                Math.abs(dx * c + dz * s) <= bridge.halfLength &&
                Math.abs(dz * c - dx * s) <= bridge.halfWidth
            )
                return true;
        }
        return false;
    }
}
