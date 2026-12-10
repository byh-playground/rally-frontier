// Rasterize each font glyph once into a reusable mask; the GPU draws fill,
// outline, opacity and motion. No field/screen Canvas2D layer is uploaded.
const CELL = 80,
    COLS = 19,
    SIZE = CELL * COLS,
    EM = 48,
    STRIDE = 18;
const CORNERS = [
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 1],
    [1, 0],
    [1, 1],
];
const vertex = `attribute vec2 pos;attribute vec4 local;attribute vec4 face;attribute vec4 edge;
attribute vec4 cell;uniform vec2 screen;
varying vec4 uv;varying vec4 c0;varying vec4 c1;varying vec4 bounds;
void main(){vec2 p=pos/screen*2.0-1.0;gl_Position=vec4(p.x,-p.y,0,1);
uv=local;c0=face;c1=edge;bounds=cell;}`;
const fragment = `precision highp float;precision mediump sampler2DArray;uniform sampler2DArray atlas;
varying vec4 uv;varying vec4 c0;varying vec4 c1;varying vec4 bounds;
float mask(vec2 p){return texture2D(atlas,vec3(clamp(p,bounds.xy,bounds.zw),0.0)).a;}
void main(){
 float a=mask(uv.xy);
 float b=a;
 for(int i=0;i<8;i++){
  float d=float(i)*.78539816;
  b=max(b,mask(uv.xy+vec2(cos(d),sin(d))*uv.z));
 }
 float f=a*c0.a,e=max(0.0,b-a)*c1.a;
 if(f+e<.001)discard;
 gl_FragColor=vec4(c0.rgb*f+c1.rgb*e,f+e);
}`;

export class FieldGlyphShader {
    constructor(device) {
        this.device = device;
        this.glyphs = new Map();
        this.data = new Float32Array(STRIDE * 3072);
        this.offset = 0;
        this.dirty = [];
        this.count = 0;
        this.screen = Float32Array.of(0, 0);
    }
    reset() {
        this.offset = 0;
        this.count = 0;
    }
    tile(character, font, weight = 900) {
        const key = weight + font + '\0' + character;
        if (this.glyphs.has(key)) return this.glyphs.get(key);
        if (!this.source) {
            this.source = document.createElement('canvas');
            this.source.width = SIZE;
            this.source.height = SIZE;
            this.ctx = this.source.getContext('2d');
        }
        if (this.glyphs.size >= COLS * COLS) throw new Error('Field feedback glyph atlas is full');
        const i = this.glyphs.size,
            x = (i % COLS) * CELL,
            y = Math.floor(i / COLS) * CELL,
            ctx = this.ctx;
        ctx.font = weight + ' ' + EM + 'px ' + font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(character, x + CELL * 0.5, y + CELL * 0.5);
        const g = { x, y, w: ctx.measureText(character).width };
        this.glyphs.set(key, g);
        this.dirty.push(g);
        return g;
    }
    measure(text, size, font, weight = 900) {
        return (
            (Array.from(String(text), (ch) => this.tile(ch, font, weight).w).reduce(
                (sum, w) => sum + w,
                0,
            ) *
                size) /
            EM
        );
    }
    text(
        brush,
        text,
        x,
        y,
        size,
        font,
        fill,
        stroke,
        alpha,
        width,
        weight = 900,
        maxWidth = Infinity,
    ) {
        if (alpha <= 0 || size <= 0 || !text) return;
        const glyphs = Array.from(String(text), (ch) => this.tile(ch, font, weight)),
            scale = size / EM;
        const natural = glyphs.reduce((sum, g) => sum + g.w, 0) * scale;
        const xscale = Math.min(1, maxWidth / Math.max(1, natural));
        let left = (-glyphs.reduce((sum, g) => sum + g.w, 0) * scale * xscale) / 2;
        const dist = Math.min(14, Math.max(0, width) / (2 * scale)) / SIZE;
        for (const g of glyphs) {
            const cx = x + left + g.w * scale * xscale * 0.5;
            const ox = cx - CELL * scale * xscale * 0.5,
                oy = y - CELL * scale * 0.5;
            const lowX = (g.x + 0.5) / SIZE,
                lowY = (g.y + 0.5) / SIZE;
            const highX = (g.x + CELL - 0.5) / SIZE,
                highY = (g.y + CELL - 0.5) / SIZE;
            for (const [u, v] of CORNERS) {
                if (this.offset + STRIDE > this.data.length) {
                    const next = new Float32Array(this.data.length * 2);
                    next.set(this.data);
                    this.data = next;
                }
                const at = this.offset,
                    [px, py] = brush.point(ox + u * CELL * scale * xscale, oy + v * CELL * scale),
                    d = this.data;
                d[at] = px;
                d[at + 1] = py;
                d[at + 2] = (g.x + u * CELL) / SIZE;
                d[at + 3] = (g.y + v * CELL) / SIZE;
                d[at + 4] = dist;
                d[at + 5] = 0;
                d[at + 6] = fill[0];
                d[at + 7] = fill[1];
                d[at + 8] = fill[2];
                d[at + 9] = fill[3] * alpha;
                d[at + 10] = stroke[0];
                d[at + 11] = stroke[1];
                d[at + 12] = stroke[2];
                d[at + 13] = stroke[3] * alpha;
                d.set([lowX, lowY, highX, highY], at + 14);
                this.offset += STRIDE;
            }
            left += g.w * scale * xscale;
        }
        this.count++;
    }
    draw(renderer) {
        if (!this.offset) return;
        if (!this.command) {
            const buffer = this.device.createVertexBuffer({ capacityBytes: this.data.byteLength });
            const pipeline = this.device.createPipeline({
                vertex,
                fragment,
                stride: STRIDE * 4,
                attributes: [
                    { name: 'pos', size: 2, offset: 0 },
                    { name: 'local', size: 4, offset: 8 },
                    { name: 'face', size: 4, offset: 24 },
                    { name: 'edge', size: 4, offset: 40 },
                    { name: 'cell', size: 4, offset: 56 },
                ],
                uniforms: { screen: '2f', atlas: '1i' },
            });
            this.texture = this.device.createTextureArray(SIZE, SIZE, 1, { contentKind: 'data' });
            this.command = {
                buffer,
                pipeline,
                count: 0,
                blend: 'source-over',
                depth: false,
                uniforms: { screen: this.screen, atlas: 0 },
                textures: [this.texture],
            };
        }
        for (const { x, y } of this.dirty) {
            const raw = this.ctx.getImageData(x, y, CELL, CELL);
            this.device.updateTextureRegion(this.texture, 0, x, y, raw);
        }
        this.dirty.length = 0;
        this.screen[0] = renderer.canvas.width;
        this.screen[1] = renderer.canvas.height;
        this.command.count = this.offset / STRIDE;
        this.device.uploadVertices(this.command.buffer, this.data.subarray(0, this.offset));
        this.device.draw(this.command);
    }
    dispose() {
        if (!this.command) return;
        this.device.deleteVertexBuffer(this.command.buffer);
        this.device.deletePipeline(this.command.pipeline);
        this.device.deleteTexture(this.texture);
        this.command = null;
    }
}
