// Additive local light, not a copied Canvas2D layer or full-frame bloom.
const LIMIT = 3;
const STRIDE = 12;
const QUAD = [-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1];
const vertex = `attribute vec3 position;attribute vec2 offset;attribute vec4 intensities;
attribute vec3 tint;uniform vec2 screen;varying highp vec2 uv;varying vec3 color;varying vec4 falloff;
void main(){
    vec2 p=position.xy/screen*2.0-1.0;
    gl_Position=vec4(p.x,-p.y,position.z,1.0);
    uv=offset; color=tint; falloff=intensities;
}`;
const fragment = `precision mediump float;varying highp vec2 uv;varying vec3 color;
varying vec4 falloff;
void main(){
    float d=length(uv);
    if(d>=1.0) discard;
    float a=d<.24 ? mix(falloff.x,falloff.y,d/.24)
                 : d<.56 ? mix(falloff.y,falloff.z,(d-.24)/.32)
                         : falloff.z*(1.0-(d-.56)/.44);
    vec3 rgb=mix(vec3(1.0,.922,.663),color,clamp(d/.24,0.0,1.0));
    gl_FragColor=vec4(rgb*a,a);
}`;

export class FieldLightHalos {
    constructor(device) {
        this.device = device;
        this.data = new Float32Array(LIMIT * 6 * STRIDE);
        this.drawn = 0;
        this.screen = new Float32Array(2);
    }
    draw(r, fx) {
        this.drawn = 0;
        if (!fx.count || !fx.bloomEnabled) return;
        let offset = 0;
        for (let i = 0; i < fx.count && this.drawn < LIMIT; i++) {
            const f = fx.emitters[i];
            const radius = f.radiusPx * 0.47;
            if (radius < 1) continue;
            const a = f.alpha;
            for (let k = 0; k < QUAD.length; k += 2) {
                const u = QUAD[k],
                    v = QUAD[k + 1],
                    data = this.data;
                data[offset++] = f.xScreen + radius * u;
                data[offset++] = f.yScreen + radius * v;
                data[offset++] = f.depth;
                data[offset++] = u;
                data[offset++] = v;
                data[offset++] = a * 0.7;
                data[offset++] = a * 0.46;
                data[offset++] = a * 0.15;
                data[offset++] = 0;
                data[offset++] = f.color[0];
                data[offset++] = f.color[1];
                data[offset++] = f.color[2];
            }
            this.drawn++;
        }
        if (!offset) return;
        if (!this.command) {
            const buffer = this.device.createVertexBuffer({ capacityBytes: this.data.byteLength });
            const pipeline = this.device.createPipeline({
                vertex,
                fragment,
                stride: STRIDE * 4,
                attributes: [
                    { name: 'position', size: 3, offset: 0 },
                    { name: 'offset', size: 2, offset: 12 },
                    { name: 'intensities', size: 4, offset: 20 },
                    { name: 'tint', size: 3, offset: 36 },
                ],
                uniforms: { screen: '2f' },
            });
            this.command = {
                buffer,
                pipeline,
                count: 0,
                blend: 'lighter',
                depth: { func: 'lequal', write: false },
                uniforms: { screen: this.screen },
            };
        }
        this.screen[0] = r.canvas.width;
        this.screen[1] = r.canvas.height;
        this.command.count = offset / STRIDE;
        // The device flushes deferred vector batches before mixing luminous color into the world.
        this.device.uploadVertices(this.command.buffer, this.data.subarray(0, offset));
        this.device.draw(this.command);
    }
    dispose() {
        if (!this.command) return;
        this.device.deleteVertexBuffer(this.command.buffer);
        this.device.deletePipeline(this.command.pipeline);
        this.command = null;
    }
}
