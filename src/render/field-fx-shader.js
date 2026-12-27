import { FieldStatusSprite } from './field-status-sprite.js';
import { FieldGlyphShader } from './field-glyph-shader.js';
// Preserve each effect's authored timing and paths while shading its primitives directly on the GPU.
// Supported grammar is intentionally small: a new unsupported paint command is a review failure,
// not a fallback to a Canvas2D texture.
const STRIDE = 16;
const ID = [1, 0, 0, 1, 0, 0];
const QUAD = [-1, -1, 1, -1, -1, 1, 1, 1];
const vertex = `attribute vec2 pos;attribute vec4 local;attribute vec4 c0;attribute vec4 c1;attribute vec2 info;
uniform vec2 screen;varying highp vec4 q;varying vec4 start;varying vec4 end;varying vec2 shape;
void main(){vec2 p=pos/screen*2.0-1.0;gl_Position=vec4(p.x,-p.y,0.0,1.0);
q=local;start=c0;end=c1;shape=info;}`;
const fragment = `precision mediump float;varying highp vec4 q;varying vec4 start;
varying vec4 end;varying vec2 shape;
void main(){
 vec4 c=start;
 if(shape.x>.5 && shape.x<1.5) {
   float d=length(q.xy);
   c=mix(start,end,clamp(d,0.0,1.0));
   c.a*=1.0-smoothstep(1.0-shape.y,1.0+shape.y,d);
 } else if(shape.x>1.5 && shape.x<2.5){
   float d=length(vec2(q.x-clamp(q.x,0.0,q.z),q.y));
   c.a*=1.0-smoothstep(q.w-.55,q.w+.55,d);
 }
 if(shape.x>3.5){
   float rad=length(q.xy);
   vec2 n=q.xy/max(.001,rad);
   float slope=max(.0001,length(n/max(vec2(.01),q.zw)));
   float d=abs(rad-1.0)/slope;
   c.a*=1.0-smoothstep(shape.y-.55,shape.y+.55,d);
 }
 if(c.a<.001)discard;
 gl_FragColor=vec4(c.rgb*c.a,c.a);
}`;
class FxPigments {
    #pigments = new Map();
    color(value) {
        let cached = this.#pigments.get(value);
        if (cached) return cached;
        if (typeof value === 'string' && /^#[\da-f]{3}$/i.test(value)) {
            cached = Array.from(value.slice(1), (x) => parseInt(x + x, 16) / 255).concat(1);
        } else if (/^#[\da-f]{6}$/i.test(value)) {
            cached = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255).concat(1);
        } else if (typeof value === 'string' && /^rgba?\(/.test(value)) {
            const nums = value
                .slice(value.indexOf('(') + 1, -1)
                .split(',')
                .map(Number);
            cached = [nums[0] / 255, nums[1] / 255, nums[2] / 255, nums[3] ?? 1];
        } else throw new TypeError('Unregistered field FX pigment: ' + value);
        this.#pigments.set(value, cached);
        return cached;
    }
}
const pigments = new FxPigments();

const arcSteps = 24;
const ARC = Array.from({ length: arcSteps }, (_, i) => [
    Math.cos((i * 2 * Math.PI) / arcSteps),
    Math.sin((i * 2 * Math.PI) / arcSteps),
]);
class FieldEffectBrush {
    constructor(batch) {
        this.batch = batch;
        this.stack = [];
        this.reset();
    }
    reset() {
        this.globalAlpha = 1;
        this.fillStyle = '#ffffff';
        this.strokeStyle = '#ffffff';
        this.lineWidth = 1;
        this.lineCap = 'butt';
        this.lineJoin = 'miter';
        this.matrix = ID;
        this.font = '900 12px system-ui,sans-serif';
        this.textAlign = 'start';
        this.textBaseline = 'alphabetic';
        this.dash = [];
        this.queuedStroke = null;
        this.stack.length = 0;
        this.beginPath();
    }
    save() {
        this.stack.push([
            this.globalAlpha,
            this.fillStyle,
            this.strokeStyle,
            this.lineWidth,
            this.lineCap,
            this.lineJoin,
            this.matrix,
            this.font,
            this.textAlign,
            this.textBaseline,
            this.dash,
        ]);
    }
    restore() {
        const s = this.stack.pop();
        if (!s) throw new Error('Unbalanced field paint stack');
        [
            this.globalAlpha,
            this.fillStyle,
            this.strokeStyle,
            this.lineWidth,
            this.lineCap,
            this.lineJoin,
            this.matrix,
            this.font,
            this.textAlign,
            this.textBaseline,
            this.dash,
        ] = s;
    }
    setTransform(a, b, c, d, x, y) {
        this.matrix = [a, b, c, d, x, y];
    }
    drawImage(source, sx, sy, sw, sh, x, y, w, h) {
        this.batch.sprites.sprite(this, source, sx, sy, sw, sh, x, y, w, h);
    }
    setLineDash(list) {
        this.dash = list.filter((x) => x > 0);
        if (this.dash.length % 2) this.dash = this.dash.concat(this.dash);
    }
    quadraticCurveTo(cx, cy, x, y) {
        if (!this.current) {
            this.moveTo(cx, cy);
        }
        const origin = this.current.points.at(-1),
            control = this.point(cx, cy),
            end = this.point(x, y);
        for (let i = 1; i <= 10; i++) {
            const t = i / 10,
                u = 1 - t;
            this.current.points.push([
                u * u * origin[0] + 2 * u * t * control[0] + t * t * end[0],
                u * u * origin[1] + 2 * u * t * control[1] + t * t * end[1],
            ]);
        }
    }
    strokeRect(x, y, w, h) {
        const previous = this.parts,
            cur = this.current;
        this.beginPath();
        this.moveTo(x, y);
        this.lineTo(x + w, y);
        this.lineTo(x + w, y + h);
        this.lineTo(x, y + h);
        this.closePath();
        this.stroke();
        this.parts = previous;
        this.current = cur;
    }
    fontArgs() {
        const m = this.font.match(/^(?:(\d{3}) )?([\d.]+)px\s+(.+)$/);
        if (!m) throw new Error('Undeclared field text font: ' + this.font);
        return [Number(m[2]), m[3], Number(m[1] ?? 900)];
    }
    measureText(text) {
        const [size, font, weight] = this.fontArgs();
        return { width: this.batch.glyphs.measure(text, size, font, weight) };
    }
    queueText(text, x, y, maxWidth, fill, stroke, width) {
        const [size, font, weight] = this.fontArgs();
        const w = this.batch.glyphs.measure(text, size, font, weight);
        const span = Math.min(w, maxWidth ?? w);
        if (this.textAlign === 'left' || this.textAlign === 'start') x += span / 2;
        else if (this.textAlign === 'right' || this.textAlign === 'end') x -= span / 2;
        if (this.textBaseline !== 'middle') y -= size * 0.28;
        this.batch.glyphs.text(
            this,
            text,
            x,
            y,
            size,
            font,
            fill,
            stroke,
            this.globalAlpha,
            width,
            weight,
            maxWidth,
        );
    }
    strokeText(text, x, y, maxWidth) {
        this.finishText();
        this.queuedStroke = {
            text,
            x,
            y,
            maxWidth,
            stroke: pigments.color(this.strokeStyle),
            width: this.lineWidth,
        };
    }
    fillText(text, x, y, maxWidth) {
        const s = this.queuedStroke;
        const same = s && s.text === text && s.x === x && s.y === y;
        if (same) this.queuedStroke = null;
        else this.finishText();
        this.queueText(
            text,
            x,
            y,
            maxWidth,
            pigments.color(this.fillStyle),
            same ? s.stroke : [0, 0, 0, 0],
            same ? s.width : 0,
        );
    }
    finishText() {
        const s = this.queuedStroke;
        if (!s) return;
        this.queuedStroke = null;
        this.queueText(s.text, s.x, s.y, s.maxWidth, [0, 0, 0, 0], s.stroke, s.width);
    }
    transform(a, b, c, d, x, y) {
        const [m, n, o, p, u, v] = this.matrix;
        this.matrix = [
            m * a + o * b,
            n * a + p * b,
            m * c + o * d,
            n * c + p * d,
            m * x + o * y + u,
            n * x + p * y + v,
        ];
    }
    translate(x, y) {
        this.transform(1, 0, 0, 1, x, y);
    }
    scale(x, y) {
        this.transform(x, 0, 0, y, 0, 0);
    }
    rotate(angle) {
        const c = Math.cos(angle),
            s = Math.sin(angle);
        this.transform(c, s, -s, c, 0, 0);
    }
    roundRect(x, y, w, h, r) {
        r = Math.min(r, w * 0.5, h * 0.5);
        const points = [
            [x + w - r, y + r, -Math.PI / 2],
            [x + w - r, y + h - r, 0],
            [x + r, y + h - r, Math.PI / 2],
            [x + r, y + r, Math.PI],
        ];
        let first = true;
        for (const [cx, cy, start] of points)
            for (let i = 0; i <= 5; i++) {
                const t = start + (i * Math.PI) / 10,
                    px = cx + Math.cos(t) * r,
                    py = cy + Math.sin(t) * r;
                if (first) {
                    this.moveTo(px, py);
                    first = false;
                } else this.lineTo(px, py);
            }
        this.closePath();
    }
    drawFieldText(text, x, y, size, font, fill, stroke, alpha, width) {
        this.batch.glyphs.text(
            this,
            text,
            x,
            y,
            size,
            font,
            pigments.color(fill),
            pigments.color(stroke),
            alpha,
            width,
        );
    }
    point(x, y) {
        const [a, b, c, d, e, f] = this.matrix;
        return [a * x + c * y + e, b * x + d * y + f];
    }
    beginPath() {
        this.parts = [];
        this.current = null;
    }
    moveTo(x, y) {
        this.current = { type: 'path', points: [this.point(x, y)] };
        this.parts.push(this.current);
    }
    lineTo(x, y) {
        if (!this.current) this.moveTo(x, y);
        else this.current.points.push(this.point(x, y));
    }
    closePath() {
        if (this.current) this.current.closed = true;
    }
    arc(x, y, r, from, to) {
        this.ellipse(x, y, r, r, 0, from, to);
    }
    ellipse(x, y, rx, ry, rot, from, to) {
        if (rx <= 0 || ry <= 0) return;
        const span = Math.max(0, Math.min(Math.PI * 2, to - from));
        if (span < Math.PI * 2 - 1e-7) {
            const co = Math.cos(rot),
                si = Math.sin(rot),
                steps = Math.max(2, Math.ceil(span * 8));
            for (let i = 0; i <= steps; i++) {
                const t = from + (span * i) / steps,
                    a = Math.cos(t) * rx,
                    b = Math.sin(t) * ry;
                if (i === 0 && !this.current) this.moveTo(x + a * co - b * si, y + a * si + b * co);
                else this.lineTo(x + a * co - b * si, y + a * si + b * co);
            }
            return;
        }
        const co = Math.cos(rot),
            si = Math.sin(rot);
        const c = this.point(x, y),
            u = this.point(x + rx * co, y + rx * si),
            v = this.point(x - ry * si, y + ry * co);
        if (this.current?.points.length === 1) this.parts.pop(); // authored moveTo before full-circle paths
        this.current = null;
        this.parts.push({
            type: 'ellipse',
            c,
            u: [u[0] - c[0], u[1] - c[1]],
            v: [v[0] - c[0], v[1] - c[1]],
        });
    }
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
        if (x0 || y0 || r0 || x1 || y1 || r1 !== 1)
            throw new Error('Field FX gradient must be concentric and unit-sized');
        const g = {
            stops: [],
            addColorStop(t, value) {
                g.stops.push([t, pigments.color(value)]);
            },
        };
        return g;
    }
    fillRect(x, y, w, h) {
        if (w <= 0 || h <= 0) return;
        const c = pigments.color(this.fillStyle),
            a = this.point(x, y),
            b = this.point(x + w, y),
            d = this.point(x, y + h),
            e = this.point(x + w, y + h),
            alpha = this.globalAlpha;
        this.batch.triangle(a, b, d, c, alpha);
        this.batch.triangle(b, e, d, c, alpha);
    }
    fill() {
        const style = this.fillStyle;
        const stops = typeof style === 'string' ? null : style.stops;
        if (stops && (stops.length !== 2 || stops[0][0] !== 0 || stops[1][0] !== 1))
            throw new Error('Invalid field FX radial stops');
        const lo = stops ? stops[0][1] : pigments.color(style),
            hi = stops ? stops[1][1] : lo;
        for (const p of this.parts) {
            if (p.type === 'ellipse') this.batch.disk(p.c, p.u, p.v, lo, hi, this.globalAlpha);
            else {
                if (stops) throw new Error('Gradient cannot shade a field polygon');
                for (let i = 2; i < p.points.length; i++)
                    this.batch.triangle(
                        p.points[0],
                        p.points[i - 1],
                        p.points[i],
                        lo,
                        this.globalAlpha,
                    );
            }
        }
    }
    stroke() {
        const color = pigments.color(this.strokeStyle);
        const [a, b, c, d] = this.matrix;
        const scale = Math.max(0.001, Math.sqrt(Math.abs(a * d - b * c))),
            width = this.lineWidth * scale;
        const dash = scale === 1 ? this.dash : this.dash.map((v) => v * scale);
        for (const path of this.parts) {
            if (path.type === 'ellipse' && !dash.length) {
                this.batch.ellipseStroke(
                    path.c,
                    path.u,
                    path.v,
                    width * 0.5,
                    color,
                    this.globalAlpha,
                );
                continue;
            }
            const pts =
                path.type === 'ellipse'
                    ? ARC.map(([x, y]) => [
                          path.c[0] + x * path.u[0] + y * path.v[0],
                          path.c[1] + x * path.u[1] + y * path.v[1],
                      ])
                    : path.points;
            const count = pts.length + (path.closed || path.type === 'ellipse' ? 1 : 0);
            let dashIndex = 0,
                used = 0;
            for (let i = 1; i < count; i++) {
                const a = pts[i - 1],
                    b = pts[i % pts.length];
                if (!dash.length) {
                    this.batch.capsule(a, b, width / 2, color, this.globalAlpha);
                    continue;
                }
                const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
                const at = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
                for (let walked = 0; walked < l - 1e-7;) {
                    const n = Math.min(l - walked, dash[dashIndex] - used);
                    if (!(dashIndex % 2))
                        this.batch.capsule(
                            at(walked / l),
                            at((walked + n) / l),
                            width / 2,
                            color,
                            this.globalAlpha,
                        );
                    walked += n;
                    used += n;
                    if (used >= dash[dashIndex] - 1e-7) {
                        dashIndex = (dashIndex + 1) % dash.length;
                        used = 0;
                    }
                }
            }
        }
    }
}

export class FieldFxShader {
    constructor(device) {
        this.device = device;
        this.data = new Float32Array(STRIDE * 1536);
        this.brush = new FieldEffectBrush(this);
        this.glyphs = new FieldGlyphShader(device);
        this.sprites = new FieldStatusSprite(device);
        this.screen = Float32Array.of(0, 0);
        this.indices = new Uint16Array(1536);
        this.splits = [];
        this.reset();
    }
    reset() {
        this.glyphs.reset();
        this.sprites.reset();
        this.offset = 0;
        this.indexCount = 0;
        this.firstVertex = 0;
        this.splits.length = 0;
        this.draws = Object.create(null);
    }
    effect(kind, author, fixture) {
        this.brush.reset();
        const before = this.indexCount,
            glyphsBefore = this.glyphs.count,
            spritesBefore = this.sprites.count;
        author(this.brush, fixture);
        this.brush.finishText();
        if (this.brush.stack.length) throw new Error('Incomplete field FX state for ' + kind);
        const n = this.indexCount - before;
        const shapes =
            n / 3 + (this.glyphs.count - glyphsBefore) + (this.sprites.count - spritesBefore) / 3;
        if (shapes) this.draws[kind] = (this.draws[kind] ?? 0) + shapes;
    }
    // Preserve painter order. Split only between primitives, before the WebGL2
    // unsigned-short primitive restart index (0xffff) could be referenced.
    primitive(vertices) {
        const vertex = this.offset / STRIDE;
        if (vertex - this.firstVertex + vertices > 0xffff) {
            this.splits.push(this.offset, this.indexCount);
            this.firstVertex = vertex;
        }
        if (this.indexCount + 6 > this.indices.length) {
            const next = new Uint16Array(this.indices.length * 2);
            next.set(this.indices);
            this.indices = next;
        }
        const base = vertex - this.firstVertex,
            indices = this.indices;
        indices[this.indexCount++] = base;
        indices[this.indexCount++] = base + 1;
        indices[this.indexCount++] = base + 2;
        if (vertices === 4) {
            indices[this.indexCount++] = base + 2;
            indices[this.indexCount++] = base + 1;
            indices[this.indexCount++] = base + 3;
        }
    }
    v(x, y, u, v, l, w, c0, c1, a, kind, aa) {
        const at = this.offset;
        if (at + STRIDE > this.data.length) {
            const next = new Float32Array(this.data.length * 2);
            next.set(this.data);
            this.data = next;
        }
        const d = this.data;
        d[at] = x;
        d[at + 1] = y;
        d[at + 2] = u;
        d[at + 3] = v;
        d[at + 4] = l;
        d[at + 5] = w;
        d[at + 6] = c0[0];
        d[at + 7] = c0[1];
        d[at + 8] = c0[2];
        d[at + 9] = c0[3] * a;
        d[at + 10] = c1[0];
        d[at + 11] = c1[1];
        d[at + 12] = c1[2];
        d[at + 13] = c1[3] * a;
        d[at + 14] = kind;
        d[at + 15] = aa;
        this.offset += STRIDE;
    }
    triangle(a, b, c, p, alpha) {
        if (alpha <= 0) return;
        this.primitive(3);
        for (const [x, y] of [a, b, c]) this.v(x, y, 0, 0, 0, 0, p, p, alpha, 0, 0);
    }
    disk(c, u, v, p, q, a, mode = 1) {
        if (a <= 0) return;
        this.primitive(4);
        const aa = Math.min(
            0.6,
            0.55 / Math.max(0.5, Math.min(Math.hypot(...u), Math.hypot(...v))),
        );
        for (let i = 0; i < QUAD.length; i += 2) {
            const x = QUAD[i] * (1 + aa),
                y = QUAD[i + 1] * (1 + aa);
            this.v(
                c[0] + u[0] * x + v[0] * y,
                c[1] + u[1] * x + v[1] * y,
                x,
                y,
                0,
                0,
                p,
                q,
                a,
                mode,
                aa,
            );
        }
    }
    ellipseStroke(c, u, v, r, color, alpha) {
        if (alpha <= 0) return;
        this.primitive(4);
        const rx = Math.hypot(...u),
            ry = Math.hypot(...v);
        const ex = 1 + (r + 0.6) / Math.max(0.01, rx),
            ey = 1 + (r + 0.6) / Math.max(0.01, ry);
        for (let i = 0; i < QUAD.length; i += 2) {
            const x = QUAD[i] * ex,
                y = QUAD[i + 1] * ey;
            this.v(
                c[0] + u[0] * x + v[0] * y,
                c[1] + u[1] * x + v[1] * y,
                x,
                y,
                rx,
                ry,
                color,
                color,
                alpha,
                4,
                r,
            );
        }
    }
    capsule(a, b, r, p, alpha) {
        if (r <= 0) return;
        const x = b[0] - a[0],
            y = b[1] - a[1],
            l = Math.hypot(x, y);
        if (l < 0.0001 || alpha <= 0) return;
        this.primitive(4);
        const nx = x / l,
            ny = y / l,
            extent = r + 0.6;
        for (let i = 0; i < QUAD.length; i += 2) {
            const u = QUAD[i] < 0 ? -extent : l + extent,
                v = QUAD[i + 1] * extent;
            this.v(a[0] + nx * u - ny * v, a[1] + ny * u + nx * v, u, v, l, r, p, p, alpha, 2, 0);
        }
    }
    draw(r) {
        if (!this.offset) {
            this.sprites.draw(r);
            this.glyphs.draw(r);
            return;
        }
        if (!this.command) {
            const buffer = this.device.createVertexBuffer({ capacityBytes: this.data.byteLength });
            const pipeline = this.device.createPipeline({
                vertex,
                fragment,
                stride: STRIDE * 4,
                attributes: [
                    { name: 'pos', size: 2, offset: 0 },
                    { name: 'local', size: 4, offset: 8 },
                    { name: 'c0', size: 4, offset: 24 },
                    { name: 'c1', size: 4, offset: 40 },
                    { name: 'info', size: 2, offset: 56 },
                ],
                uniforms: { screen: '2f' },
            });
            this.command = {
                buffer,
                indexBuffer: this.device.createIndexBuffer({
                    capacityBytes: this.indices.byteLength,
                }),
                pipeline,
                count: 0,
                blend: 'source-over',
                depth: false,
                uniforms: { screen: this.screen },
            };
        }
        this.screen[0] = r.canvas.width;
        this.screen[1] = r.canvas.height;
        let start = 0,
            first = 0;
        for (let i = 0; i <= this.splits.length; i += 2) {
            const end = this.splits[i] ?? this.offset,
                last = this.splits[i + 1] ?? this.indexCount;
            this.command.count = last - first;
            this.device.uploadVertices(this.command.buffer, this.data.subarray(start, end));
            this.device.uploadIndices(this.command.indexBuffer, this.indices.subarray(first, last));
            this.device.draw(this.command);
            start = end;
            first = last;
        }
        this.sprites.draw(r);
        this.glyphs.draw(r);
    }
    dispose() {
        this.sprites.dispose();
        this.glyphs.dispose();
        if (!this.command) return;
        this.device.deleteVertexBuffer(this.command.buffer);
        this.device.deleteIndexBuffer(this.command.indexBuffer);
        this.device.deletePipeline(this.command.pipeline);
        this.command = null;
    }
}

export { FieldEffectBrush };
