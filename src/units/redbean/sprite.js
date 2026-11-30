import {
    beanSpritePortrait,
    BeanSpriteRenderer,
    loadBeanSpriteCanvases,
} from '../../render/bean-sprite.js';

// Red bean's place on the shared bean sheet.
const RED_BEAN = Object.freeze({
    prefix: 'red',
    body: [-110, -141.5, 220, 265],
    legY: 117,
    face: [-61, -64, 148, 72],
});

// This unit's sprite contract (src/units/define-unit.js), loaded only by the page, never the Worker.
export const SPRITE = Object.freeze({
    load: loadBeanSpriteCanvases,
    renderer: BeanSpriteRenderer,
    art: RED_BEAN,
    portrait: (canvas, width) => beanSpritePortrait(canvas, RED_BEAN, width),
    groundY: 145,
    // The leap landing (main.js, `leapLand`): a small ring in the bean's own red, `reach` of the impact radius,
    // so that a crowd's landings leave its colour and the blow stars readable.
    leapLandMark: Object.freeze({ color: '#d9534d', edge: '#5e1f22', reach: 0.55 }),
    motion: Object.freeze({
        grainSwing: true,
        swing: 'smash',
        spark: [1, 0.36, 0.34],
        juice: [0.76, 0.27, 0.28],
        stain: [0.55, 0.16, 0.19],
    }),
});
