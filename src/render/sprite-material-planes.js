export class SpriteMaterialMaps {
    // RGB normal / ORM data is generated once from the exact art crops. Each body
    // uses an independent shallow convex cross-section from the part silhouette.
    // Pigment (e.g. rind stripes) does not carve grooves or drive occlusion.
    static spriteMaterialPlanes(canvas, frames, profiles) {
        frames = Array.from(frames);
        const width = Math.max(...frames.map(([x, , w]) => x + w)) + 1;
        const height = Math.max(...frames.map(([, y, , h]) => y + h)) + 1;
        const albedo = canvas
            .getContext('2d', { willReadFrequently: true })
            .getImageData(0, 0, width, height);
        const normal = new Uint8ClampedArray(width * height * 4);
        const ormh = new Uint8ClampedArray(normal.length);
        for (let k = 0; k < normal.length; k += 4) {
            normal.set([128, 128, 255, 255], k);
            ormh.set([255, 201, 0, 255], k);
        }
        const rgb = albedo.data;
        for (const frame of frames) {
            const [fx, fy, fw, fh] = frame,
                lobes = profiles?.get(frame);
            let left = fx + fw,
                top = fy + fh,
                right = fx,
                bottom = fy;
            for (let y = fy; y < fy + fh; y++)
                for (let x = fx; x < fx + fw; x++) {
                    if (rgb[(y * width + x) * 4 + 3] < 145) continue;
                    left = Math.min(left, x);
                    right = Math.max(right, x);
                    top = Math.min(top, y);
                    bottom = Math.max(bottom, y);
                }
            const rx = Math.max(1, (right - left) * 0.51),
                ry = Math.max(1, (bottom - top) * 0.51);
            for (let y = fy; y < fy + fh; y++)
                for (let x = fx; x < fx + fw; x++) {
                    let u = (x - (left + right) * 0.5) / rx,
                        v = (y - (top + bottom) * 0.5) / ry;
                    // Author overlapping convex forms in paint order, independently of color.
                    for (let j = (lobes?.length ?? 0) - 1; j >= 0; j--) {
                        const [cx, cy, sx, sy] = lobes[j],
                            dx = (x - fx - cx) / sx,
                            dy = (y - fy - cy) / sy;
                        if (dx * dx + dy * dy > 1) continue;
                        u = dx;
                        v = dy;
                        break;
                    }
                    const nx = u * 0.82,
                        ny = -v * 0.82,
                        nz = Math.sqrt(Math.max(0.14, 1 - (u * u + v * v) * 0.72));
                    const length = Math.hypot(nx, ny, nz),
                        i = (y * width + x) * 4;
                    normal.set(
                        [
                            128 + (127 * nx) / length,
                            128 + (127 * ny) / length,
                            128 + (127 * nz) / length,
                            255,
                        ],
                        i,
                    );
                    const ao = Math.round(255 * (1 - 0.23 * Math.max(0, (v - 0.22) / 0.78) ** 2));
                    ormh.set([ao, Math.round(175 + 56 * Math.min(1, Math.hypot(u, v))), 0, 255], i);
                }
        }
        return {
            albedo,
            normal: { width, height, data: normal },
            ormh: { width, height, data: ormh },
        };
    }
}
