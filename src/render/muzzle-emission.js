class MuzzleArtwork {
    #plane;
    #swatch;
    muzzleEmissionMap() {
        if (this.#plane) return this.#plane;
        const size = MUZZLE_MAP_SIZE;
        const data = new Uint8ClampedArray(size * size * 4);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                const r = Math.hypot(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);
                const edge = Math.min(1, r);
                data.set(
                    [255, 250 - 97 * edge, 190 - 153 * edge, 255 * Math.max(0, 1 - r * r)],
                    (y * size + x) * 4,
                );
            }
        return (this.#plane = { width: size, height: size, data });
    }
    bakeMuzzleWeapon(sheet, source, target, [x, y, w, h]) {
        if (!this.#swatch) {
            const { data, width, height } = this.muzzleEmissionMap();
            this.#swatch = document.createElement('canvas');
            this.#swatch.width = width;
            this.#swatch.height = height;
            this.#swatch.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
        }
        const ctx = sheet.getContext('2d');
        ctx.drawImage(sheet, ...source, ...target);
        ctx.drawImage(this.#swatch, target[0] + x, target[1] + y, w, h);
    }
}

export class MuzzleEmission {
    static resources = new MuzzleArtwork();
    static muzzleEmissionAlpha(shotAgeMs) {
        return shotAgeMs >= 0 && shotAgeMs < SHOT_EMISSION_MS
            ? 1 - shotAgeMs / SHOT_EMISSION_MS
            : 0;
    }
}
// Unlit color/coverage for the bore itself, not the flame or muzzle flash outside it.
// All guns reuse this map and a short presentation-clock window; mounts define the aperture size.
export const MUZZLE_MAP_SIZE = 16;
const SHOT_EMISSION_MS = 105;

// Build the firing artwork in a spare cell of each existing sheet. Compositing once
// keeps the glow at the weapon's exact depth/pose without a second translucent quad.
