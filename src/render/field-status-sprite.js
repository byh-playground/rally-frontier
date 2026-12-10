// World status decals retain their authored sprite sheet, position and pose.
// Only static source art is uploaded. Alpha/coverage are computed per decal here.
const vertex = `attribute vec2 pos;attribute vec2 texCoord;attribute float coverage;
uniform vec2 screen;varying vec2 p;varying float a;
void main(){vec2 q=pos/screen*2.0-1.0;gl_Position=vec4(q.x,-q.y,0,1);
 p=texCoord;a=coverage;}`;
const fragment = `precision mediump float;uniform sampler2D sheet;
varying vec2 p;varying float a;
void main(){vec4 c=texture2D(sheet,p);if(c.a*a<.001)discard;gl_FragColor=c*a;}`;
const CORNERS = [
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 1],
    [1, 0],
    [1, 1],
];
export class FieldStatusSprite {
    constructor(device) {
        this.device = device;
        this.textureBySource = new Map();
        this.commands = [];
        this.data = new Float32Array(5 * 6 * 64);
        this.screen = new Float32Array(2);
        this.count = 0;
    }
    reset() {
        this.commands.length = 0;
        this.count = 0;
    }
    sprite(brush, source, sx, sy, sw, sh, x, y, w, h) {
        if (!source || !sw || !sh || w <= 0 || h <= 0 || brush.globalAlpha <= 0) return;
        let tex = this.textureBySource.get(source);
        if (!tex) {
            tex = this.device.createTexture(source);
            this.textureBySource.set(source, tex);
        }
        const offset = this.count * 5;
        if (offset + 30 > this.data.length) {
            const next = new Float32Array(this.data.length * 2);
            next.set(this.data);
            this.data = next;
        }
        for (const [u, v] of CORNERS) {
            const [px, py] = brush.point(x + w * u, y + h * v),
                i = this.count++ * 5;
            this.data[i] = px;
            this.data[i + 1] = py;
            this.data[i + 2] = (sx + 0.5 + (sw - 1) * u) / tex.width;
            this.data[i + 3] = (sy + 0.5 + (sh - 1) * v) / tex.height;
            this.data[i + 4] = brush.globalAlpha;
        }
        const last = this.commands.at(-1);
        if (last?.tex === tex) last.count += 6;
        else this.commands.push({ first: offset / 5, count: 6, tex });
    }
    draw(r) {
        if (!this.count) return;
        const d = this.device;
        if (!this.pipeline) {
            this.pipeline = d.createPipeline({
                vertex,
                fragment,
                stride: 20,
                attributes: [
                    { name: 'pos', size: 2, offset: 0 },
                    { name: 'texCoord', size: 2, offset: 8 },
                    { name: 'coverage', size: 1, offset: 16 },
                ],
                uniforms: { screen: '2f', sheet: '1i' },
            });
            this.buffer = d.createVertexBuffer({ capacityBytes: this.data.byteLength });
        }
        this.screen[0] = r.canvas.width;
        this.screen[1] = r.canvas.height;
        d.uploadVertices(this.buffer, this.data.subarray(0, this.count * 5));
        for (const { first, count, tex } of this.commands)
            d.draw({
                pipeline: this.pipeline,
                buffer: this.buffer,
                first,
                count,
                depth: false,
                blend: 'source-over',
                uniforms: { screen: this.screen, sheet: 0 },
                textures: [tex],
            });
    }
    dispose() {
        const d = this.device;
        for (const t of this.textureBySource.values()) d.deleteTexture(t);
        this.textureBySource.clear();
        if (this.pipeline) {
            d.deletePipeline(this.pipeline);
            d.deleteVertexBuffer(this.buffer);
            this.pipeline = null;
        }
    }
}
