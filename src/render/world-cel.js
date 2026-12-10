import {
    MAP_ATLAS_SIZE,
    MAP_TILE,
    MAP_PROP_MATERIALS,
    SurfaceMaterial,
} from './map-material-atlas.js';
export const GROUND_GPU_FLOATS = 9;
// Shared material response for the private 2.5D review. Source art is the albedo;
// the ground supplies actual slopes/faces, and upright art supplies authored
// or scoped 2.5D normals. AO, roughness and metalness are inline material data,
// not extra maps or a full-screen effect.
// Relighting QA only: the public match retains the existing direction and intensity.
const lightQuery = new URLSearchParams(globalThis.location?.search);
const reflectSun = lightQuery.get('debug') === '1' && lightQuery.get('material-sun') === 'right';
export const WORLD_SUN = Object.freeze({
    type: 'directional',
    direction: Object.freeze([reflectSun ? 0.69 : -0.69, -0.43, 0.58]),
    color: [1, 0.94, 0.79],
    intensity: 1.6,
});
export { SurfaceMaterial };
const M = SurfaceMaterial;
// [roughness, metalness, occlusion]. The same table also drives the upright art.
const PROFILES = [
    [0.92, 0, 1],
    [0.97, 0, 0.93],
    [0.77, 0, 0.89],
    [0.72, 0, 0.95],
    [0.27, 0, 1],
    [0.81, 0, 0.94],
    [0.78, 0, 0.97],
    [1, 0, 1],
    [0.36, 0.64, 0.96],
    [0.92, 0, 0.98],
];
const SUN = WORLD_SUN.direction;
const length = Math.hypot(...SUN);
const light = SUN.map((x) => x / length);
const halfLen = Math.hypot(light[0], light[1], light[2] + 1);
const half = [light[0] / halfLen, light[1] / halfLen, (light[2] + 1) / halfLen];
const WHITE = [1, 1, 1, 1];
const actorTints = new Map();

function exposure(nx, ny, nz, material) {
    const [roughness, metal, ao] = PROFILES[material];
    const bound = Math.hypot(nx, ny, nz) || 1;
    const ndl = (nx * light[0] + ny * light[1] + nz * light[2]) / bound;
    const ndh = Math.max(0, (nx * half[0] + ny * half[1] + nz * half[2]) / bound);
    const band = ndl < 0.26 ? 0.82 : ndl < 0.68 ? 1.0 : 1.29;
    const sheen = Math.pow(ndh, 10 + (1 - roughness) * 30) * (0.04 + metal * 0.16);
    const scale = Math.sqrt(band * (0.78 + 0.22 * ao) + sheen);
    return [
        scale * (ndl < 0.26 ? 0.98 : 1.02),
        scale * (ndl < 0.26 ? 0.99 : 1.01),
        scale * (ndl < 0.26 ? 1.03 : 0.99),
    ];
}

// Exact presentation kinds from map-look-props; no fallback hides a new decoration.
export function propMaterial(kind) {
    const material = Object.hasOwn(MAP_PROP_MATERIALS, kind) ? MAP_PROP_MATERIALS[kind] : undefined;
    if (material === undefined) throw new Error('Missing shader material for map prop: ' + kind);
    return material;
}

// Precompute the static prop's color once; A retains the old paint. Rocks
// declare real 2.5D face normals. Cut-out art uses a convex proxy per shape.
export function bakePropLighting(shape, kind) {
    const material = propMaterial(kind);
    const rx = Math.max(1, (shape.right - shape.left) * 0.5),
        ry = Math.max(1, (shape.bottom - shape.top) * 0.5);
    for (const part of shape.parts) {
        let x = 0,
            y = 0;
        for (let i = 0; i < part.points.length; i += 2) {
            x += part.points[i];
            y += part.points[i + 1];
        }
        const count = part.points.length / 2;
        const u = (x / count - shape.left - rx) / rx;
        const v = (y / count - shape.top - ry) / ry;
        const normal = part.normal ?? [u * 0.94, v * 0.74 - 0.2, 0.72];
        part.textureNormal = normal;
        // Team fabric keeps its faction albedo; its fold, weave and roughness are independent.
        part.textureMaterial = part.team == null ? (part.materialOverride ?? material) : M.cloth;
        const gain = exposure(...normal, part.textureMaterial);
        part.litGain = gain;
        part.litColor = part.color?.map((c, i) => (i < 3 ? Math.min(1, c * gain[i]) : c));
    }
}

// Vector cannon parts retain their artwork, axes, paint regions and hit flash.
export function buildingCelColor(part, at) {
    const barrel = part.startsWith('barrel');
    const dx = at[0],
        dy = at[1],
        length = Math.hypot(dx, dy) || 1;
    const ux = dx / length,
        uy = dy / length;
    const n =
        part === 'base'
            ? [0, -0.19, 1]
            : barrel
              ? part === 'barrel'
                  ? [-uy * 0.61, ux * 0.52 - 0.19, 0.79]
                  : [ux * 0.81, uy * 0.81, 0.54]
              : [part.endsWith('back') ? 0.38 : -0.3, -0.1, 0.89];
    const gx = Math.round(n[0] * 8),
        gy = Math.round(n[1] * 8),
        gz = Math.round(n[2] * 8);
    const id = barrel ? M.metal : M.timber;
    const key = `${id}:${gx}:${gy}:${gz}`;
    if (!actorTints.has(key)) {
        const gain = exposure(gx, gy, gz, id);
        const facing = Math.max(
            0,
            (gx * half[0] + gy * half[1] + gz * half[2]) / (Math.hypot(gx, gy, gz) || 1),
        );
        const glint = barrel ? Math.pow(facing, 30) * 0.24 : 0;
        actorTints.set(key, [
            ...gain.map((x, i) => Math.min(1, x * (barrel ? 0.96 : 1) + glint * [0.78, 0.9, 1][i])),
            1,
        ]);
    }
    return actorTints.get(key) ?? WHITE;
}

function shaderFloat(x) {
    return Number.isInteger(x) ? `${x}.0` : String(x);
}
const selector = PROFILES.map(
    (p, i) => `if (m < ${i + 0.5}) return vec3(${p.map(shaderFloat).join(',')});`,
).join('\n');
export const WORLD_CEL_GLSL = `
vec3 worldMaterial(float m){
    ${selector}
    return vec3(.94,0.0,1.0);
}
uniform sampler2D mapMaterialAtlas;
uniform lowp float sceneTextures;
uniform highp vec2 sceneWoodAxis;
uniform highp float mapScale;
vec3 materialTexel(highp vec2 uv, float row, float kind) {
    const highp float cell = ${MAP_TILE + 2}.0;
    highp vec2 pixel=vec2(kind,row)*cell+1.0+fract(uv)*${MAP_TILE}.0;
    return texture2D(mapMaterialAtlas,pixel/vec2(${MAP_ATLAS_SIZE[0]}.0,${MAP_ATLAS_SIZE[1]}.0)).rgb;
}
vec3 celWorldColor(vec3 albedo, vec3 n, float kind, highp vec2 position, vec3 sun, highp float time, float facing) {
    if(kind>6.5 && kind<7.5) return albedo;
    vec3 orm=worldMaterial(kind);
    // Water is a dielectric with lower roughness and directional reflection.
    // Its ripples vary at the water plane, never on the banks or the foreground.
    if(kind>3.5 && kind<4.5) {
        highp vec2 p=position*vec2(.016,.084);
        float along=sin(p.x*.88 + p.y*.052 - time*.66);
        float crest=sin(p.y+p.x*.56+along*1.04-time*1.3);
        n=normalize(n+vec3(along*.084,crest*.205,0.0));
    }
    if(sceneTextures>.5 && kind<6.5) {
        highp vec2 tex=position/236.0;
        float visibility=smoothstep(.15,.42,mapScale);
        bool timber=kind>2.5 && kind<3.5;
        bool water=kind>3.5 && kind<4.5;
        if(timber) {
            tex=vec2(dot(position,sceneWoodAxis),dot(position,vec2(-sceneWoodAxis.y,sceneWoodAxis.x)))/vec2(146,224);
        } else if(water) {
            tex=position/vec2(270,200)+vec2(time*.088,-time*.044);
        }
        float detail=(materialTexel(tex,0.0,kind).r-.5)*1.28;
        vec2 xy=(materialTexel(tex,1.0,kind).rg*2.0-1.0);
        if(timber) xy=mat2(sceneWoodAxis,vec2(-sceneWoodAxis.y,sceneWoodAxis.x))*xy;
        vec3 maps=materialTexel(tex,2.0,kind);
        orm=mix(orm,maps.gbr,visibility*.86);
        albedo=clamp(albedo*(1.0+detail*visibility),0.0,1.0);
        n=normalize(n+vec3(xy*facing*(water ? 2.25 : 1.75)*visibility,0.0));
    }
    vec3 L=normalize(sun), H=normalize(L+vec3(0,0,1));
    float nl=dot(n,L), h=max(0.0,dot(n,H));
    float band=.82 + .18*smoothstep(.25,.28,nl) + .29*smoothstep(.66,.70,nl);
    float gloss=pow(h,mix(42.0,7.0,orm.x))*(.010+.10*orm.y)*pow(1.0-orm.x,2.0);
    if(kind>3.5 && kind<4.5) {
        float glint=smoothstep(.32,.68,pow(h,13.0));
        float d=sin(position.x*.022-position.y*.011+time*.44);
        gloss+=glint*(.007+.023*smoothstep(.22,.87,d));
    }
    vec3 grade=mix(vec3(.98,.99,1.03),vec3(1.02,1.01,.99),step(.26,nl));
    vec3 linear=albedo*albedo*(band*mix(1.0,orm.z,.22))*grade+vec3(gloss*.84,gloss*.95,gloss)*(1.0-orm.y*.3);
    return clamp(sqrt(max(vec3(0.0),linear)),0.0,1.0);
}`;
