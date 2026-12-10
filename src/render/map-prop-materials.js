import { WORLD_CEL_GLSL } from './world-cel.js';

// Optional second prop path for the material A/B; original per-polygon depth and fog stay intact.
const STRIDE = 16;
const VERTEX = `attribute vec3 position;attribute vec4 albedo;attribute vec2 uv;
attribute vec3 normal;attribute vec4 material;uniform vec2 screen;
varying lowp vec4 c;varying highp vec2 p;varying mediump vec3 n;varying mediump vec4 m;
void main(){vec2 q=position.xy/screen*2.0-1.0;gl_Position=vec4(q.x,-q.y,position.z,1.0);
c=albedo;p=uv;n=normal;m=material;}`;
const FRAGMENT = `precision mediump float;varying lowp vec4 c;varying highp vec2 p;
varying mediump vec3 n;varying mediump vec4 m;uniform vec3 sun;
${WORLD_CEL_GLSL}
void main(){
    if(c.a<=0.0)discard;
    float visibility=(1.0-m.y)*smoothstep(.15,.4,mapScale);
    vec3 result=c.rgb;
    if(visibility>.001){
        vec2 uv=p/(m.x>8.5 ? vec2(42.0,46.0) : vec2(124.0,108.0));
        float detail=(materialTexel(uv,0.0,m.x).r-.5)*1.42;
        vec2 xy=(materialTexel(uv,1.0,m.x).rg*2.0-1.0);
        vec3 data=materialTexel(uv,2.0,m.x);
        vec3 baseN=normalize(n), L=normalize(sun);
        vec3 texturedN=normalize(baseN+vec3(xy*1.65,0));
        float relief=(dot(texturedN,L)-dot(baseN,L))*.65;
        float sheen=pow(max(0.0,dot(texturedN,normalize(L+vec3(0,0,1)))),mix(30.0,9.0,data.g))*(1.0-data.g)*(.045+data.b*.14);
        result=clamp(result*(1.0+visibility*(detail+relief+(data.r-.93)*.25))+sheen*visibility,0.0,1.0);
    }
    gl_FragColor=vec4(result,c.a);
}`;

export class MapPropMaterials {
    constructor(device) {
        this.buffer = device.createVertexBuffer({ capacityBytes: 4096 });
        this.pipeline = device.createPipeline({
            vertex: VERTEX,
            fragment: FRAGMENT,
            stride: STRIDE * 4,
            attributes: [
                { name: 'position', size: 3, offset: 0 },
                { name: 'albedo', size: 4, offset: 12 },
                { name: 'uv', size: 2, offset: 28 },
                { name: 'normal', size: 3, offset: 36 },
                { name: 'material', size: 4, offset: 48 },
            ],
            uniforms: { screen: '2f', sun: '3f', mapMaterialAtlas: '1i', mapScale: '1f' },
        });
        this.device = device;
        this.data = new Float32Array(STRIDE * 2048);
        this.runs = [];
        this.size = 0;
    }
    reset() {
        this.size = 0;
        this.runCount = 0;
    }
    triangle(x, y, sc, z, color, points, a, b, c, part, shade) {
        if (this.size + STRIDE * 3 > this.data.length) {
            const next = new Float32Array(this.data.length * 2);
            next.set(this.data);
            this.data = next;
        }
        const first = this.size / STRIDE,
            solid = color[3] >= 0.999;
        let run = this.runs[this.runCount - 1];
        if (!run || run.solid !== solid) {
            run = this.runs[this.runCount] ?? (this.runs[this.runCount] = {});
            this.runCount++;
            run.first = first;
            run.count = 0;
            run.solid = solid;
        }
        run.count += 3;
        const n = part.textureNormal,
            mat = part.textureMaterial;
        for (let k = 0; k < 3; k++) {
            const i = k === 0 ? a : k === 1 ? b : c;
            const u = points[i],
                v = points[i + 1],
                data = this.data,
                o = this.size;
            data[o] = x + u * sc;
            data[o + 1] = y + v * sc;
            data[o + 2] = z;
            data[o + 3] = color[0];
            data[o + 4] = color[1];
            data[o + 5] = color[2];
            data[o + 6] = color[3];
            data[o + 7] = u;
            data[o + 8] = v;
            data[o + 9] = n[0];
            data[o + 10] = n[1];
            data[o + 11] = n[2];
            data[o + 12] = mat;
            data[o + 13] = shade;
            this.size += STRIDE;
        }
    }
    draw(r, texture) {
        if (!this.size) return;
        this.device.uploadVertices(this.buffer, this.data.subarray(0, this.size));
        const uniform = {
            screen: [r.canvas.width, r.canvas.height],
            sun: r.worldMaterials.groundLight(),
            mapMaterialAtlas: 0,
            mapScale: r.sc(),
        };
        const previous = r.passState.depthWrite;
        for (let i = 0; i < this.runCount; i++) {
            const run = this.runs[i];
            r.passState.depthWrite = run.solid;
            r.drawBatch(this.pipeline, this.buffer, run.first, run.count, uniform, [texture]);
        }
        r.passState.depthWrite = previous;
        r.perfStats.drawCalls += this.runCount;
    }
    dispose() {
        this.device.deleteVertexBuffer(this.buffer);
        this.device.deletePipeline(this.pipeline);
    }
}
