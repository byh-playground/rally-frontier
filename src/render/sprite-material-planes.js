// The material-bearing body layouts from the Rally PBR review. Face/foreground art is not a candidate.
export const PBR_BODY_TYPES = Object.freeze(['watermelon', 'rice', 'pea', 'redbean']);

// RGB normal / ORM data is generated once from the exact art crops. Each body
// uses a shallow convex cross-section; small luminance detail is embossed without
// changing existing silhouettes. Front/face pixels keep their original ink.
export function spriteMaterialPlanes(canvas, frames) {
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
    const lum = (x, y) => {
        const i = (y * width + x) * 4;
        return (rgb[i] * 0.2126 + rgb[i + 1] * 0.7152 + rgb[i + 2] * 0.0722) / 255;
    };
    for (const [fx, fy, fw, fh] of frames) {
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
                const u = (x - (left + right) * 0.5) / rx,
                    v = (y - (top + bottom) * 0.5) / ry;
                const xx = Math.max(fx, x - 2),
                    xx2 = Math.min(fx + fw - 1, x + 2);
                const yy = Math.max(fy, y - 2),
                    yy2 = Math.min(fy + fh - 1, y + 2);
                const detailX =
                    rgb[(y * width + xx) * 4 + 3] > 250 && rgb[(y * width + xx2) * 4 + 3] > 250
                        ? (lum(xx, y) - lum(xx2, y)) * 0.75
                        : 0;
                const detailY =
                    rgb[(yy * width + x) * 4 + 3] > 250 && rgb[(yy2 * width + x) * 4 + 3] > 250
                        ? (lum(x, yy2) - lum(x, yy)) * 0.75
                        : 0;
                const nx = u * 0.82 + detailX,
                    ny = -v * 0.82 + detailY,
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
    return { albedo, normal: { width, height, data: normal }, ormh: { width, height, data: ormh } };
}
function crops(data, region) {
    return Array.from({ length: data.parts.length }, (_, i) => {
        const offset = i * 4,
            uv = data.uvRects;
        return [
            Math.round(uv[offset] * region.atlas.width - region.x),
            Math.round(uv[offset + 1] * region.atlas.height - region.y),
            Math.round(uv[offset + 2] * region.atlas.width),
            Math.round(uv[offset + 3] * region.atlas.height),
        ];
    });
}
// Derive the swatches from the same atlas placements and the exact set of rendered body poses.
export function spriteMaterialFrames(sprite) {
    const region = sprite.region ?? sprite.atlas.region;
    const layouts = sprite.rollBody ? [...sprite.body, sprite.rollBody] : [sprite.atlas.back];
    return [
        ...new Map(
            layouts
                .flatMap((layout) => crops(layout, region))
                .map((frame) => [frame.join(','), frame]),
        ).values(),
    ];
}
