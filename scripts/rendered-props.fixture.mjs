import { MapPropLayout } from '../src/render/map-look-props.js';
import { MAP_THEMES } from '../src/definitions/map-themes.js';
globalThis.rallyPropGeometry = () => {
    const kinds = [
        'tree',
        'pine',
        'log',
        'stump',
        'hollowTree',
        'cabin',
        'cottage',
        'beacon',
        'silo',
        'stack',
        'reeds',
        'cart',
        'scarecrow',
        'hoe',
        'windmill',
        'barn',
    ];
    let shapes = [];
    for (const [name, theme] of Object.entries(MAP_THEMES))
        for (const heightScale of [0.4, 1.1]) {
            const look = {
                width: 1000,
                height: 900,
                props: kinds.map((kind, i) => ({
                    kind,
                    x: i * 50 - 60,
                    y: i * 33,
                    scale: 1 + i * 0.025,
                })),
                rocks: [],
                fences: [],
                bases: [],
                terrain: { heightAt: () => 0, bridgeAt: () => null },
            };
            shapes.push(
                ...MapPropLayout.buildMapProps(
                    look,
                    {
                        ...theme,
                        palette: {
                            ...theme.palette,
                            prop: Object.assign(
                                {},
                                ...Object.values(MAP_THEMES).map((t) => t.palette.prop),
                                theme.palette.prop,
                            ),
                        },
                    },
                    { groundScale: 0.9, heightScale },
                    name,
                ),
            );
        }
    return shapes;
};
