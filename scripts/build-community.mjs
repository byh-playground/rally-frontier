// Editable pixel materials and world-space geometry for the granary arena.
// Run from the game root with Node 22.13+; no browser rasterization or fonts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { format, resolveConfig } from 'prettier';
import { crc32, deflateSync } from 'node:zlib';
mkdirSync('community', { recursive: true });

function chunk(name, data) {
    const result = Buffer.alloc(12 + data.length);
    result.writeUInt32BE(data.length);
    result.write(name, 4);
    data.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, -4)), data.length + 8);
    return result;
}
function image(name, w, h, draw, scale = 1) {
    const width = w * scale,
        height = h * scale,
        row = width * 4 + 1;
    const bitmap = Buffer.alloc(height * row);
    draw((x, y, c) => {
        if (c == null || x < 0 || y < 0 || x >= w || y >= h) return;
        for (let dy = 0; dy < scale; dy++)
            for (let dx = 0; dx < scale; dx++) {
                bitmap.writeUInt32BE(
                    c * 256 + 255,
                    (y * scale + dy) * row + (x * scale + dx) * 4 + 1,
                );
            }
    });
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width);
    head.writeUInt32BE(height, 4);
    head[8] = 8;
    head[9] = 6;
    writeFileSync(
        'community/' + name + '.png',
        Buffer.concat([
            Buffer.from('89504e470d0a1a0a', 'hex'),
            chunk('IHDR', head),
            chunk('IDAT', deflateSync(bitmap, { level: 9 })),
            chunk('IEND', Buffer.alloc(0)),
        ]),
    );
}
const ink = 0x38223a,
    gold = 0xe69933,
    cream = 0xffecae,
    white = 0xfff9e4,
    wood = 0x884539,
    black = 0x23182c;
const blue = [0x1d3157, 0x275189, 0x288bac, 0x65d5e5],
    red = [0x6b2a46, 0xab3348, 0xe55739, 0xff9973];
function noise(x, y) {
    return Math.imul(x + 127 * y, 2654435761) >>> 24;
}
const material = new Map();
function tile(name, w, h, pixel) {
    material.set(name, { w, h, pixel });
}
function plank(x, y) {
    return [ink, 0xb3603a, 0xe48f48, 0xaa5134, wood, wood, 0x652c31, 0x542438][y % 8];
}
function stone(x, y) {
    const u = (x + Math.floor(y / 8) * 8) % 16;
    return !u || y % 8 === 0
        ? 0x644341
        : y % 8 === 1
          ? 0xffd68f
          : u === 1
            ? 0xe8945b
            : y % 8 === 7
              ? 0x9a583e
              : [0xcc8353, 0xc27549, 0xd88b4c][Math.floor((x + 8) / 16 + y / 8) % 3];
}
tile('wall', 64, 48, stone);
tile('beam', 24, 8, plank);
tile('brass', 16, 8, (x, y) => [ink, cream, 0xffcd54, gold, gold, 0xc1712f, 0x78333a, ink][y]);
tile('door', 42, 48, (x, y) => {
    const r = Math.hypot(x - 20.5, Math.min(y - 21, 0));
    if (r > 21) return null;
    if (r > 18) return (x + y) % 8 ? gold : cream;
    if (r > 15) return ink;
    if (r > 13) return 0x7c3438;
    if (y > 42) return y % 2 === 0 ? 0xffce70 : wood;
    if (y < 27 && x > 13 && x < 28 && Math.abs(x - 21) + Math.abs(y - 21) < 6) return cream;
    return y < 27 ? 0x321e35 : y < 36 ? 0x66313b : 0x994633;
});
function mascot(x, y, bean) {
    const dx = x - 12,
        dy = y - 13;
    const r = Math.hypot(dx / 10, dy / 11);
    if (r > 1) {
        if (bean && y < 5 && Math.abs(dx) < 7 && Math.abs(y - 1) < 2 && dx !== 0) return 0x6fa238;
        return null;
    }
    if (r > 0.88) return ink;
    if (Math.abs(dx) >= 3 && Math.abs(dx) <= 4 && y >= 11 && y < 15) return black;
    if (y === 16 && Math.abs(dx) < 2) return ink;
    if (y === 15 && Math.abs(dx) >= 5 && Math.abs(dx) <= 7) return 0xf08565;
    if (bean) return r > 0.65 && dx + dy > 0 ? 0x5c9e32 : 0xb5dd41;
    return r > 0.6 && dx + dy > 0 ? 0xe7c5a0 : white;
}
for (const [i, palette] of [blue, red].entries()) {
    tile('roof' + i, 44, 32, (x, y) => {
        const u = (x + (y >> 3) * 4) % 9;
        return palette[
            y % 8 === 7 ? 0 : y % 8 === 6 ? 3 : u === 0 ? 0 : u < 3 ? 1 : u === 4 ? 3 : 2
        ];
    });
    tile('flag' + i, 25, 17, (x, y) => {
        if (x >= 25 - Math.abs(8 - Math.abs(y - 8))) return null;
        if (x < 2 || y < 2 || y > 14) return gold;
        return Math.abs(x - 9) + Math.abs(y - 8) < 5 ? cream : palette[2];
    });
    tile('window' + i, 32, 42, (x, y) => {
        if (x < 3 || x > 28 || y >= 38 || y < 2) return ink;
        if (x < 5 || x > 26 || y < 4 || y >= 35) return gold;
        if (y > 30) return plank(x, y);
        return mascot(x - 4, y - 6, i === 1) ?? palette[0];
    });
}
tile('crowd', 96, 26, (x, y) => mascot(x % 24, y - ((2 * (x >> 5)) % 3), (x >> 4) % 2) ?? null);
tile('lamp', 12, 16, (x, y) =>
    x < 2 || x > 9 || y < 2 || y > 13 ? ink : y % 5 === 2 ? gold : cream,
);
for (const [i, c] of [
    black,
    0x2b2740,
    0x403c5c,
    0x635677,
    0x928399,
    gold,
    cream,
    0xffc448,
    0x643632,
    0x9c5530,
].entries())
    tile('flat' + i, 4, 4, () => c);
tile('muzzle', 36, 36, (x, y) => {
    const r = Math.hypot(x - 17.5, y - 17.5);
    if (r > 18) return null;
    return r > 16
        ? ink
        : r > 14
          ? gold
          : r > 12
            ? cream
            : r > 9
              ? 0x745371
              : r > 7
                ? 0x49334b
                : black;
});
tile('wheel', 24, 24, (x, y) => {
    const r = Math.hypot(x - 11.5, y - 11.5);
    if (r > 12) return null;
    return r > 10
        ? ink
        : r > 8
          ? gold
          : r < 4
            ? cream
            : r < 5
              ? ink
              : Math.abs(x - 12) < 2 || Math.abs(y - 12) < 2
                ? 0xd57c3d
                : wood;
});
image('fort', 256, 256, (put) => {
    let x = 2,
        y = 2,
        line = 0;
    for (const item of material.values()) {
        const { w, h, pixel } = item;
        if (x + w > 254) {
            x = 2;
            y += line + 4;
            line = 0;
        }
        if (y + h > 254) throw Error('Atlas full');
        item.uv = [x, y, w, h];
        for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) put(x + u, y + v, pixel(u, v));
        line = Math.max(line, h);
        x += w + 4;
    }
});
function mesh() {
    const faces = [];
    function quad(points, name, light = 0) {
        const face = {
            points: points.map((p) => p.map((v) => Math.round(v * 100) / 100)),
            uv: material.get(name).uv,
        };
        if (light) face.light = light;
        faces.push(face);
    }
    function front(x, y, z, w, h, name, light) {
        quad(
            [
                [x, y, z + h],
                [x + w, y, z + h],
                [x + w, y, z],
                [x, y, z],
            ],
            name,
            light,
        );
    }
    function box(x, y, z, w, d, h, name, cap = name) {
        const X = x + w,
            Y = y + d,
            Z = z + h;
        front(x, Y, z, w, h, name);
        front(X, y, z, -w, h, name);
        quad(
            [
                [X, Y, Z],
                [X, y, Z],
                [X, y, z],
                [X, Y, z],
            ],
            name,
        );
        quad(
            [
                [x, y, Z],
                [x, Y, Z],
                [x, Y, z],
                [x, y, z],
            ],
            name,
        );
        quad(
            [
                [x, y, Z],
                [X, y, Z],
                [X, Y, Z],
                [x, Y, Z],
            ],
            cap,
        );
    }
    function roof(x, y, z, r, color) {
        const corners = (w, h) =>
            [
                [-1, 1],
                [1, 1],
                [1, -1],
                [-1, -1],
            ].map(([a, b]) => [x + w * a, y + w * b, h]);
        const top = corners(r * 0.24, z + r * 0.86),
            bottom = corners(r, z);
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            quad([top[i], top[j], bottom[j], bottom[i]], 'roof' + color);
        }
        box(x - r, y - r, z - 4, 2 * r, 2 * r, 4, 'brass', 'flat8');
        box(x - r * 0.25, y - r * 0.25, z + r * 0.84, r * 0.5, r * 0.5, 4, 'brass', 'flat7');
    }
    function flag(x, y, z, color) {
        box(x - 1, y - 1, z, 2, 2, 28, 'flat8');
        box(x - 2, y - 2, z + 26, 4, 4, 4, 'brass');
        front(x, y, z + 8, color ? -22 : 22, 16, 'flag' + color);
    }
    function cannon(x, y, z, scale) {
        const point = (a, l, r) => [
            x + scale * r * Math.cos(a),
            y + scale * (l - r * Math.sin(a) * 0.55),
            z + scale * (l * 0.55 + r * Math.sin(a)),
        ];
        const section = [
            [-15, 10],
            [-10, 15],
            [0, 15],
            [2, 12],
            [14, 12],
            [14, 15],
            [20, 15],
        ];
        const shades = [3, 4, 4, 3, 2, 1, 1, 1, 1, 2, 2, 3];
        for (let k = 1; k < section.length; k++) {
            const [a, r] = section[k - 1],
                [b, s] = section[k];
            for (let i = 0; i < 12; i++) {
                const t = (i * Math.PI) / 6,
                    u = ((i + 1) * Math.PI) / 6;
                quad(
                    [point(t, b, s), point(u, b, s), point(u, a, r), point(t, a, r)],
                    'flat' + (k === 6 || k === 3 ? [5, 6, 7][i % 3] : shades[i]),
                );
            }
        }
        const end = (a, b) => [
            x + 16 * scale * a,
            y + scale * (20.2 - 8.8 * b),
            z + scale * (11.1 + 16 * b),
        ];
        quad([end(-1, 1), end(1, 1), end(1, -1), end(-1, -1)], 'muzzle');
        for (const side of [-1, 1])
            front(
                x + scale * (side * 14 - 10),
                y + 6 * scale,
                z - 20 * scale,
                20 * scale,
                20 * scale,
                'wheel',
            );
    }
    return { faces, box, front, roof, flag, cannon };
}
const fort = mesh();
fort.box(1, 7, 0, 154, 52, 50, 'wall', 'beam');
fort.box(-1, 5, 46, 158, 56, 6, 'brass', 'beam');
for (const [i, x] of [23, 133].entries()) {
    fort.box(x - 20, 8, 0, 40, 57, 63, 'wall', 'beam');
    fort.front(x - 16, 65.3, 11, 32, 42, 'window' + i, 0.13);
    fort.box(x - 22, 10, 0, 44, 56, 9, 'beam');
    fort.roof(x, 40, 64, 26, i);
    fort.flag(x, 40, 87, i);
    const a = i ? 106 : 50;
    fort.box(a - 3, 55, 0, 6, 8, 51, 'beam');
    fort.front(a - 6, 63.2, 24, 12, 16, 'lamp', 0.72);
}
fort.front(57, 60, 0, 42, 48, 'door', 0.14);
fort.box(57, 59, 0, 42, 9, 3, 'brass', 'beam');
fort.box(52, 12, 50, 52, 35, 10, 'beam', 'flat8');
fort.cannon(78, 37, 77, 1.25);
const options = await resolveConfig('community/building.json');
async function save(name, data) {
    const filename = 'community/' + name + '.json';
    writeFileSync(filename, await format(JSON.stringify(data), { ...options, filepath: filename }));
}
await save('building', {
    texture: 'fort.png',
    width: 156,
    depth: 66,
    door: [60, 66, 36, 31],
    faces: fort.faces,
});

// The audience, balcony and gate posts use the same materials as the keep.
const objects = [];
function stand(x, y, w, d, h, draw) {
    const m = mesh();
    draw(m);
    objects.push({ x, y, width: w, depth: d, height: h, faces: m.faces });
}
for (const [i, x] of [218, 742].entries()) {
    for (const y of [184, 271, 358, 445]) {
        stand(x, y, 94, 83, 44, (m) => {
            m.box(x - 47, y - 41, 0, 94, 83, 23, 'wall', 'beam');
            m.box(x - 49, y - 43, 22, 98, 86, 6, 'brass', 'beam');
            for (let row = 0; row < 2; row++) {
                m.front(x - 44, y + row * 28 - 12, 26, 88, 24, 'crowd');
                m.box(x - 46, y + row * 28 - 10, 26, 92, 4, 6, 'beam');
            }
            m.box(x - 47, y + 30, 29, 94, 9, 7, 'roof' + i);
            m.front(x - 38, y + 40, 8, 34, 22, 'flag' + i);
        });
    }
    for (const y of [125, 390]) {
        stand(x + (i ? -32 : 32), y, 26, 26, 70, (m) => {
            const a = x + (i ? -32 : 32);
            m.box(a - 10, y - 10, 0, 20, 20, 54, 'beam');
            m.box(a - 13, y - 13, 46, 26, 26, 7, 'brass');
            m.front(a - 7, y + 11, 23, 14, 19, 'lamp', 0.68);
            m.flag(a, y, 53, i);
        });
    }
}
for (const [i, x] of [325, 635].entries()) {
    stand(x, 84, 112, 63, 95, (m) => {
        m.box(x - 52, 54, 0, 104, 60, 58, 'wall', 'beam');
        m.box(x - 56, 53, 54, 112, 63, 8, 'brass', 'beam');
        m.cannon(x, 82, 79, 1);
        m.front(x - 21, 115, 7, 42, 42, 'window' + i);
        for (const side of [-40, 40]) {
            m.front(x + side - 6, 115, 16, 12, 16, 'lamp', 0.6);
            m.box(x + side - 5, 102, 56, 10, 10, 15, 'wall');
        }
    });
}
stand(480, 89, 210, 42, 55, (m) => {
    m.box(376, 55, 0, 208, 48, 34, 'wall', 'beam');
    m.box(374, 68, 32, 212, 38, 6, 'brass', 'beam');
    for (let j = 0; j < 3; j++) m.front(377 + j * 69, 89, 38, 69, 20, 'crowd');
    for (let j = 0; j < 10; j++) m.front(380 + j * 20, 104, 10, 20, 16, 'flag' + Number(j >= 5));
});
image(
    'arena',
    480,
    276,
    (put) => {
        for (let y = 0; y < 276; y++)
            for (let x = 0; x < 480; x++) {
                const dx = x - 240,
                    dy = y - 148,
                    a = Math.abs(dx),
                    b = Math.abs(dy);
                const edge = Math.max(a - 104, b - 89);
                const n = noise(x ^ ((y >> 1) * 97), y);
                let c = 0x211c33;
                if (edge < 22) {
                    const stripe = Math.floor((dx + dy + 640) / 12) % 2;
                    c = stripe ? 0x3b9274 : 0x39896b;
                    if (n < 19) c = 0x4c9b75;
                    if (n > 241) c = 0x2e805f;
                    if (n === 200) c = 0x83bc72;
                    const r = Math.hypot(dx, dy);
                    if (r > 59 && r < 65) c = 0x3f9875;
                    if (
                        Math.abs(r - 60) < 0.7 ||
                        Math.abs(r - 64) < 0.7 ||
                        a === 0 ||
                        Math.abs(r - 24) < 0.8
                    )
                        c = 0x85bf87;
                    if (a >= 82 && a <= 94 && b < 36 && (a === 82 || b === 35)) c = 0xafd591;
                    // Pairs of wheat heads in the four outer corners of the pitch.
                    if (a > 60 && b > 42) {
                        const u = a - 83,
                            v = b - 65;
                        if (u === v && v >= -12 && v < 6) c = 0xe3c16a;
                        for (let k = 0; k < 4; k++) {
                            const off = k * 5;
                            if (
                                Math.hypot((u + off + 3) * 0.45, (v + off - 2) * 0.22) < 1 ||
                                Math.hypot((v + off + 3) * 0.45, (u + off - 2) * 0.22) < 1
                            )
                                c = n % 4 === 0 ? 0xffe88e : 0xe8ba54;
                        }
                    }
                    if (Math.abs(edge + 8) < 1 || Math.abs(edge + 10) < 1) c = 0xc8dd9c;
                    if (a > 64 && a < 77 && b < 8 && a - 64 === b) c = 0xd8e193;
                    if (edge >= 0) c = plank(x, y);
                    if (edge === 0 || edge === 3) c = gold;
                    if (edge === 1 || edge === 2) c = cream;
                    if (a >= 96 && a <= 103 && b < 79)
                        c = (dx < 0 ? blue : red)[a === 96 || a === 103 ? 1 : 2];
                    if (edge === 5 || edge === 9) c = ink;
                    if (edge > 9) c = stone(x, y);
                    if (y > 194 && a < 22) {
                        c = a < 19 ? (a < 16 ? 0x1c5d6a : 0x297679) : a < 21 ? gold : ink;
                        if (a === 13 && y % 4 < 2) c = cream;
                    }
                }
                put(x, y, c);
            }
    },
    2,
);
const symbols = [
    [
        '......ww..',
        '..wwwwww..',
        '..wyywwww.',
        '..wyyyyww.',
        '..wyywww..',
        '..wwww....',
        '..w.......',
        '..w.......',
        '.www......',
        'wwwww.....',
    ],
    [
        '...wwww...',
        '..wyyyyw..',
        '.wwwwwwww.',
        'wyywwwwyyw',
        'wyyw..wyyw',
        'wyyw..wyyw',
        'wwwwwwwwww',
        '..wyyyyw..',
        '..wwwwww..',
        '...w..w...',
    ],
    [
        'ww......ww',
        'www....www',
        '.www..www.',
        '..wwwwww..',
        '...wwww...',
        '..ywwwwy..',
        '.yww..wwy.',
        'yywy..ywyy',
        '.y..yy..y.',
        'y........y',
    ],
    [
        'wwwww.....',
        'wyyyw..w..',
        'wyyw...ww.',
        'wyyw....ww',
        'wyywwwwwww',
        'wyywwwwwww',
        'wyyw....ww',
        'wyyw...ww.',
        'wyyyw..w..',
        'wwwww.....',
    ],
];
image(
    'icons',
    48,
    12,
    (put) =>
        symbols.forEach((symbol, i) =>
            symbol.forEach((line, y) =>
                [...line].forEach((color, x) =>
                    put(i * 12 + x + 1, y + 1, color === 'w' ? white : color === 'y' ? gold : null),
                ),
            ),
        ),
    2,
);
const pads = [
    ['campaign', 480, 188, '#ffcb62'],
    ['ai', 380, 278, '#71daff'],
    ['online', 580, 278, '#ff946f'],
    ['exit', 480, 430, '#ffdb94'],
    ['ready', 480, 270, '#72ffc0'],
].map(([id, x, y, color], i) => ({
    id,
    x,
    y,
    color,
    radius: 31,
    ...(id === 'ready' ? {} : { icon: [i * 24, 0, 24, 24] }),
}));
await save('interior', {
    version: 1,
    bounds: { left: 284, right: 676, top: 133, bottom: 460 },
    spawn: [480, 335],
    floor: 'arena.png',
    icons: 'icons.png',
    texture: 'fort.png',
    objects,
    pads,
});
