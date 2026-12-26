// Visual-floor post processing (GameKit med quality preset) for the battlefield.
//
// The scene itself still renders exactly as before into the default framebuffer:
// the world passes rely on the canvas depth/stencil buffers and on display-space
// (sRGB) colors, and GameKit render targets carry no depth attachment, so the
// scene cannot move into PostProcess2D's target directly. Instead the finished
// frame is copied once, decoded from sRGB to linear while blitting into the
// post target, and resolved with the med preset (HDR + bloom + filmic +
// vignette; low fallback on devices without HDR targets). The decode is what
// keeps the authored colors from double-encoding in the resolve.
//
// Exposure below 1 compensates the filmic curve for a scene that was authored
// in display space: at exposure 1 the midtones lift visibly. The bloom
// threshold sits under 1 because a decoded display-space scene tops out at
// linear 1.0, so the preset threshold would bloom almost nothing.
const PRESET_OVERRIDES = Object.freeze({
    exposure: 0.72,
    bloomThreshold: 0.85,
    saturation: 1.05,
});

const DECODE_VERTEX = 'attribute vec2 position;void main(){gl_Position=vec4(position,0.0,1.0);}';
const DECODE_FRAGMENT = `precision highp float;
uniform sampler2D scene;
uniform vec2 size;
vec3 decode(vec3 c){
    return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(0.04045,c));
}
void main(){
    vec3 c=texture2D(scene,gl_FragCoord.xy/size).rgb;
    gl_FragColor=vec4(decode(c),1.0);
}`;

export class RallyPostProcess {
    constructor(device, gamekit, enabled = true) {
        this.device = device;
        this.gamekit = gamekit;
        this.enabled = enabled;
        this.preset = null;
        this.post = null;
        this.width = 0;
        this.height = 0;
        this.frameTexture = null;
        this.decodePipeline = null;
        this.quadBuffer = null;
    }

    // Called from Renderer.resize(), outside a frame. Recreates the post
    // targets only when the backing size actually changed.
    resize(width, height, cssWidth, cssHeight) {
        if (!this.enabled) return;
        if (this.post && this.width === width && this.height === height) return;
        if (this.device.active || this.device.state !== 'ready') return;
        this.preset = this.gamekit.resolveVisualFloorPreset(this.device, {
            tier: 'med',
            width: cssWidth,
            height: cssHeight,
            devicePixelRatio: cssWidth > 0 ? width / cssWidth : 1,
            overrides: PRESET_OVERRIDES,
        });
        this.post?.dispose();
        this.post = new this.gamekit.PostProcess2D(this.device, {
            width,
            height,
            hdr: this.preset.hdr,
            bloomScale: this.preset.bloomScale,
        });
        if (this.frameTexture) this.device.deleteTexture(this.frameTexture);
        this.frameTexture = this.device.createTexture({ width, height, data: null });
        this.width = width;
        this.height = height;
    }

    // Inside the frame, after the scene passes and before camera composition:
    // copy the finished scene, decode it into the post target, resolve back
    // onto the default framebuffer. DOM HUD and the minimap canvas are drawn
    // outside this path and stay ungraded.
    render() {
        if (!this.enabled || !this.post) return;
        const device = this.device;
        device.flushBatchers('post-process');
        device.copyFrameToTexture(this.frameTexture);
        if (!this.decodePipeline) {
            this.decodePipeline = device.createPipeline({
                vertex: DECODE_VERTEX,
                fragment: DECODE_FRAGMENT,
                stride: 8,
                attributes: [{ name: 'position', size: 2, offset: 0 }],
                uniforms: { scene: '1i', size: '2f' },
            });
            this.quadBuffer = device.createVertexBuffer({ capacityBytes: 48 });
            device.uploadVertices(
                this.quadBuffer,
                new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            );
        }
        device.bindRenderTarget(this.post.target);
        try {
            device.draw({
                pipeline: this.decodePipeline,
                buffer: this.quadBuffer,
                count: 6,
                uniforms: { scene: 0, size: [this.width, this.height] },
                textures: [this.frameTexture],
                blend: false,
                depth: false,
            });
        } finally {
            device.unbindRenderTarget(this.post.target);
        }
        this.post.resolve(this.preset);
    }

    dispose() {
        this.post?.dispose();
        this.post = null;
        if (this.frameTexture) this.device.deleteTexture(this.frameTexture);
        this.frameTexture = null;
        this.width = 0;
        this.height = 0;
    }
}
