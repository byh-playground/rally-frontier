import { fixedMath } from '../core/simulation-math.js';
import { PvpLayout } from './pvp-map-layout.js';

// Complete fixed-map blueprints. Every build returns fresh geometry; only the match descriptor cache may reuse it.
export class AuthoredPvpMaps {
    static artilleryBasin() {
        const width = 4000;
        const height = 4300;

        const opposite = PvpLayout.halfTurn(width, height);
        const host = { x: 640, y: 3690 };
        const guest = opposite(host);
        const center = { x: width / 2, y: height / 2 };
        const natural = { x: 950, y: 3350 };
        const oil = { x: 1410, y: 3850 };
        const shoulder = { x: 1870, y: 3150 };
        const edge = { x: 570, y: 2520 };
        const rim = { x: 1060, y: 1880 };

        const capturePoints = [
            ['natural', '본진 앞 식량 거점', 'mid', natural, 'basic'],
            ['oil', '본진 측면 기름 거점', 'bot', oil, 'premium'],
            ['shoulder', '분지 입구 식량 거점', 'bot', shoulder, 'basic'],
            ['edge', '외곽 식량 거점', 'top', edge, 'basic'],
            ['rim', '포격 고지 식량 거점', 'top', rim, 'basic'],
        ].flatMap(([id, label, laneKey, position, resourceType]) => {
            const mirroredLane = laneKey === 'mid' ? laneKey : laneKey === 'top' ? 'bot' : 'top';
            return [
                { id: `basin-${id}-1`, label, laneKey, resourceType, stage: 1, ...position },
                {
                    id: `basin-${id}-2`,
                    label,
                    laneKey: mirroredLane,
                    resourceType,
                    stage: 2,
                    ...opposite(position),
                },
            ];
        });
        capturePoints.push({
            id: 'basin-center',
            label: '분지 중앙 기름 거점',
            laneKey: 'mid',
            resourceType: 'premium',
            stage: 0,
            ...center,
        });
        for (const cp of capturePoints) cp.lane = cp.laneKey.toUpperCase();

        // The low floor opens at both ends of the main diagonal. Each raised rim
        // has two inset ramps along the outer route.
        const basinHalf = [
            [1390, 2850],
            [1210, 2410],
            [1580, 1950],
            [2130, 1425],
        ].map(PvpLayout.point);
        const westRim = [
            [265, 1310],
            [1150, 1250],
            [1440, 1550],
            [1380, 1940],
            [1200, 2240],
            [515, 2110],
            [305, 1790],
        ].map(PvpLayout.point);
        const layers = [
            { id: 'basin-floor', level: -1, points: [...basinHalf, ...basinHalf.map(opposite)] },
            { id: 'basin-west-rim', level: 1, points: westRim },
            { id: 'basin-east-rim', level: 1, points: westRim.map(opposite) },
        ];
        const ramps = [
            {
                id: 'basin-floor-south',
                layerId: 'basin-floor',
                edge: 7,
                t0: 0.125,
                t1: 0.875,
                run: 150,
            },
            {
                id: 'basin-floor-north',
                layerId: 'basin-floor',
                edge: 3,
                t0: 0.125,
                t1: 0.875,
                run: 150,
            },
            ...['west', 'east'].flatMap((side) => {
                const layerId = `basin-${side}-rim`;
                return [
                    { id: `${layerId}-entry`, layerId, edge: 4, t0: 0.55, t1: 0.92, run: 140 },
                    { id: `${layerId}-exit`, layerId, edge: 0, t0: 0.4, t1: 0.78, run: 140 },
                ];
            }),
        ];

        const southApproach = [
            host,
            natural,
            PvpLayout.point([1620, 2980]),
            PvpLayout.point([1620, 2640]),
        ];
        const westRoute = [
            host,
            edge,
            PvpLayout.point([680, 2250]),
            PvpLayout.point([730, 1950]),
            rim,
            PvpLayout.point([800, 1490]),
            PvpLayout.point([780, 1170]),
            PvpLayout.point([1300, 820]),
            opposite(shoulder),
            opposite(oil),
            guest,
        ];
        const mirroredRoute = (route) => route.map(opposite).reverse();
        return {
            width,
            height,
            spawns: { host, guest },
            theme: 'paddy',
            topology: 'artillery-basin',
            flags: [guest, host].map((p) => ({ ...p, forced: false })),
            laneControlPoints: {
                top: westRoute,
                mid: [...southApproach, center, ...mirroredRoute(southApproach)],
                bot: mirroredRoute(westRoute),
            },
            capturePoints,
            terrain: {
                layers,
                ramps,
                blockers: [],
                riverPath: [],
                riverBranches: [],
                riverPolygon: [],
                riverBranchPolygons: [],
                riverHalfWidth: 0,
                bridges: [],
            },
        };
    }

    // A wide river crosses the whole map at right angles to the base axis; two straight causeways along that axis
    // cross it without the water's penalty. No safe oil: each side's oil stands on its own bank.
    static causewayFlats() {
        const width = 4000;
        const height = 4400;
        const turn = PvpLayout.halfTurn(width, height);
        const host = { x: 600, y: 3800 };
        const guest = turn(host);
        const center = { x: width / 2, y: height / 2 };
        const axis = fixedMath.atan2(guest.y - host.y, guest.x - host.x);
        // The river's centre line meets the west and east edges. Its water, 220 to either side of that line, runs 500
        // past both edges: the drawn surface's lighter inner band is inset toward the ribbon's middle and would
        // otherwise stop short of the edges.
        const riverPath = [
            { x: 0, y: 450 },
            { x: width, y: 3950 },
        ];
        const riverPolygon = [
            { x: -231, y: -45 },
            { x: 4521, y: 4114 },
            { x: 4231, y: 4445 },
            { x: -521, y: 286 },
        ];
        // Causeways stand on the centre line 1000 to either side of the middle and run along the base axis.
        const causeway = { x: 1247, y: 1542 };
        const bridges = [causeway, turn(causeway)].map((p, i) => ({
            id: `causeway-${i}`,
            level: 0,
            ...p,
            angle: axis,
            halfLength: 360,
            halfWidth: 60,
        }));
        const natural = { x: 1050, y: 3250 };
        const oil = { x: 1600, y: 2650 };
        // Each causeway's host end has a supply point a little off the road, the guest end its half turn.
        const westHead = { x: 900, y: 2050 };
        const eastHead = { x: 2400, y: 3350 };

        const capturePoints = PvpLayout.pairedCapturePoints(turn, [
            ['natural', 'mid', '앞마당 식량 거점', natural, 'basic'],
            ['rear', 'bot', '후방 식량 거점', { x: 1650, y: 4050 }, 'basic'],
            ['oil', 'mid', '강변 기름 거점', oil, 'premium'],
            ['west-head', 'top', '서쪽 둑길 거점', westHead, 'basic'],
            ['east-head', 'bot', '동쪽 둑길 거점', eastHead, 'basic'],
        ]);
        const top = [host, natural, westHead, causeway, turn(eastHead), turn(natural), guest];
        return {
            width,
            height,
            spawns: { host, guest },
            theme: 'paddy',
            topology: 'causeway-flats',
            flags: [guest, host].map((p) => ({ ...p, forced: false })),
            laneControlPoints: {
                top,
                mid: [host, oil, center, turn(oil), guest],
                bot: PvpLayout.turnedLane(turn, top),
            },
            capturePoints,
            terrain: {
                layers: [],
                ramps: [],
                blockers: [],
                riverPath,
                riverBranches: [],
                riverPolygon,
                riverBranchPolygons: [],
                riverHalfWidth: 220,
                bridges,
            },
        };
    }

    // One octagonal hill in the middle carries the only contested oil; each side reaches its top by two ramps.
    static kingsHill() {
        const width = 3800;
        const height = 4200;
        const turn = PvpLayout.halfTurn(width, height);
        const host = { x: 560, y: 3650 };
        const guest = turn(host);
        const center = { x: width / 2, y: height / 2 };
        const natural = { x: 1000, y: 3200 };
        const west = { x: 450, y: 2200 };
        const south = { x: 2350, y: 3450 };
        const hill = Array.from({ length: 8 }, (_, k) => {
            const angle = ((22.5 + 45 * k) * Math.PI) / 180;
            return {
                x: Math.round(center.x + 560 * fixedMath.cos(angle)),
                y: Math.round(center.y + 560 * fixedMath.sin(angle)),
            };
        });
        // Edge k faces 45·(k+1)°: 1 south and 3 west face the host, 5 north and 7 east the guest.
        const ramps = [1, 3, 5, 7].map((edge) => ({
            id: `kings-hill-ramp-${edge}`,
            layerId: 'kings-hill',
            edge,
            t0: 0.2,
            t1: 0.8,
            run: 160,
        }));
        const rock = [
            { x: 900, y: 1250 },
            { x: 1250, y: 1150 },
            { x: 1350, y: 1450 },
            { x: 1000, y: 1550 },
        ];

        const capturePoints = [
            ...PvpLayout.pairedCapturePoints(turn, [
                ['oil', 'mid', '본진 기름 거점', { x: 1250, y: 3950 }, 'premium'],
                ['natural', 'mid', '앞마당 식량 거점', natural, 'basic'],
                ['west', 'top', '서쪽 식량 거점', west, 'basic'],
                ['south', 'bot', '남쪽 식량 거점', south, 'basic'],
            ]),
            PvpLayout.neutralCapturePoint(
                'hill-oil',
                'mid',
                '언덕 꼭대기 기름 거점',
                'premium',
                center,
            ),
        ];
        const top = [host, west, { x: 650, y: 1050 }, turn(south), guest];
        return {
            width,
            height,
            spawns: { host, guest },
            theme: 'paddy',
            topology: 'kings-hill',
            flags: [guest, host].map((p) => ({ ...p, forced: false })),
            laneControlPoints: {
                top,
                mid: [host, natural, center, turn(natural), guest],
                bot: PvpLayout.turnedLane(turn, top),
            },
            capturePoints,
            terrain: {
                layers: [{ id: 'kings-hill', level: 1, points: hill }],
                ramps,
                blockers: [
                    { id: 'west-rock', kind: 'cliff', points: rock },
                    { id: 'east-rock', kind: 'cliff', points: rock.map(turn) },
                ],
                ...PvpLayout.noWater(),
            },
        };
    }

    // A short field: each base sits on a hill with a narrow side ramp and a wide front ramp, the west food point on a
    // low hill of its own, two rocks pinching the road out of the front yard, and one contested oil in the middle.
    // Everything is laid out for the host and turned half a turn for the guest.
    static smallField() {
        const width = 3000;
        const height = 3600;
        const turn = PvpLayout.halfTurn(width, height);
        const host = { x: 500, y: 3150 };
        const guest = turn(host);
        const center = { x: width / 2, y: height / 2 };
        const natural = { x: 900, y: 2650 };
        const west = { x: 350, y: 2000 };
        const east = { x: 1800, y: 2700 };
        // Where the roads leave the base hill by its front ramp, and where the east road leaves that ramp.
        const baseExit = { x: 925, y: 3195 };
        const rampExit = { x: 1175, y: 2812 };

        // Raised ground (level 1), clockwise on screen. A ramp is [name, edge, t0, t1, run]: cut `run` deep into the
        // hill from the stretch t0..t1 of that edge.
        const hills = [
            {
                id: 'hill',
                points: [
                    [0, 2700],
                    [240, 2632],
                    [630, 2648],
                    [700, 2946],
                    [1270, 2854],
                    [1400, 3000],
                    [1540, 3220],
                    [1570, 3440],
                    [1500, 3600],
                    [0, 3600],
                ],
                ramps: [
                    ['west', 1, 0.2051, 0.8205, 220],
                    // The front ramp stays wide: its west wall stands clear of the road from the base.
                    ['main', 3, 0.12, 1, 210],
                ],
            },
            {
                id: 'west-hill',
                points: [
                    [0, 1650],
                    [200, 1590],
                    [480, 1590],
                    [620, 1760],
                    [770, 1810],
                    [770, 2030],
                    [620, 2130],
                    [520, 2410],
                    [260, 2410],
                    [0, 2330],
                ],
                ramps: [
                    ['north', 1, 0.1429, 0.8571, 150],
                    ['east', 4, 0.0455, 0.9545, 160],
                    ['south', 7, 0.1154, 0.8846, 150],
                ],
            },
        ];
        // Rocks as [[host id, guest id], points]: the old one out in the field, and two beside the road out of the front yard. The west one of the pair
        // runs into the west hill's cliff, so no gap is left there for troops to squeeze through.
        const rocks = [
            [
                ['west-rock', 'east-rock'],
                [
                    [700, 1500],
                    [1040, 1400],
                    [1095, 1550],
                    [760, 1650],
                ],
            ],
            [
                ['host-choke-west', 'guest-choke-west'],
                [
                    [622, 2146],
                    [680, 2065],
                    [945, 2256],
                    [887, 2337],
                ],
            ],
            [
                ['host-choke-east', 'guest-choke-east'],
                [
                    [1163, 2536],
                    [1221, 2455],
                    [1367, 2560],
                    [1309, 2641],
                ],
            ],
        ];
        const sides = [
            ['host', (p) => p],
            ['guest', turn],
        ];

        const capturePoints = [
            ...PvpLayout.pairedCapturePoints(turn, [
                ['natural', 'mid', '앞마당 식량 거점', natural, 'basic'],
                ['west', 'top', '서쪽 식량 거점', west, 'basic'],
                ['east', 'bot', '동쪽 식량 거점', east, 'basic'],
                ['oil', 'mid', '본진 기름 거점', { x: 1150, y: 3350 }, 'premium'],
            ]),
            PvpLayout.neutralCapturePoint('center-oil', 'mid', '중앙 기름 거점', 'premium', center),
        ];
        const top = [
            host,
            west,
            { x: 450, y: 1150 },
            turn(east),
            turn(rampExit),
            turn(baseExit),
            guest,
        ];
        return {
            width,
            height,
            spawns: { host, guest },
            theme: 'paddy',
            topology: 'small-field',
            flags: [guest, host].map((p) => ({ ...p, forced: false })),
            laneControlPoints: {
                top,
                mid: [host, baseExit, natural, center, turn(natural), turn(baseExit), guest],
                bot: PvpLayout.turnedLane(turn, top),
            },
            capturePoints,
            terrain: {
                layers: sides.flatMap(([side, place]) =>
                    hills.map((hill) => ({
                        id: `${side}-${hill.id}`,
                        level: 1,
                        points: hill.points.map((p) => place(PvpLayout.point(p))),
                    })),
                ),
                ramps: sides.flatMap(([side]) =>
                    hills.flatMap((hill) =>
                        hill.ramps.map(([name, edge, t0, t1, run]) => ({
                            id: `${side}-${hill.id}-ramp-${name}`,
                            layerId: `${side}-${hill.id}`,
                            edge,
                            t0,
                            t1,
                            run,
                        })),
                    ),
                ),
                blockers: sides.flatMap(([, place], side) =>
                    rocks.map(([ids, points]) => ({
                        id: ids[side],
                        kind: 'cliff',
                        points: points.map((p) => place(PvpLayout.point(p))),
                    })),
                ),
                ...PvpLayout.noWater(),
            },
        };
    }

    static twinGates() {
        const width = 3800;
        const height = 4200;
        const mirror = PvpLayout.halfTurn(width, height);
        const host = { x: 560, y: 3550 };
        const guest = mirror(host);
        const natural = { x: 900, y: 3230 };
        const oil = { x: 1300, y: 3830 };
        const westStaging = { x: 520, y: 2450 };
        const southStaging = { x: 2250, y: 3320 };
        const northGate = { x: 520, y: 1500 };

        const top = [
            host,
            natural,
            westStaging,
            northGate,
            { x: 435, y: 855 },
            { x: 739, y: 647 },
            { x: 1122, y: 610 },
            mirror(southStaging),
            mirror(natural),
            guest,
        ];
        const bot = top.slice().reverse().map(mirror);
        const capturePoints = [
            ['natural', 'mid', '앞마당 식량 거점', '앞마당 식량 거점', natural, 'basic'],
            ['oil', 'mid', '본진 기름 거점', '본진 기름 거점', oil, 'premium'],
            ['outer-staging', 'top', '서쪽 전진 거점', '동쪽 전진 거점', westStaging, 'basic'],
            ['inner-staging', 'bot', '남쪽 전진 거점', '북쪽 전진 거점', southStaging, 'basic'],
            ['gate', 'top', '북서 관문', '남동 관문', northGate, 'basic'],
        ].flatMap(([id, homeLane, homeLabel, awayLabel, position, resourceType]) => {
            const awayLane = { top: 'bot', mid: 'mid', bot: 'top' }[homeLane];
            return [
                { stage: 1, laneKey: homeLane, label: homeLabel, position },
                { stage: 2, laneKey: awayLane, label: awayLabel, position: mirror(position) },
            ].map(({ stage, laneKey, label, position }) => ({
                id: `${id}-${stage}`,
                lane: laneKey.toUpperCase(),
                laneKey,
                label,
                stage,
                resourceType,
                ...position,
            }));
        });
        // Both sides contest one oil inside each gate.
        const gateOil = { x: 505, y: 810 };
        capturePoints.push(
            PvpLayout.neutralCapturePoint(
                'gate-oil-1',
                'top',
                '북서 관문 기름 거점',
                'premium',
                gateOil,
            ),
            PvpLayout.neutralCapturePoint(
                'gate-oil-2',
                'bot',
                '남동 관문 기름 거점',
                'premium',
                mirror(gateOil),
            ),
        );

        const rockWall = [
            { x: 660, y: 952 },
            { x: 1003, y: 830 },
            { x: 1689, y: 1392 },
            { x: 2349, y: 1770 },
        ];
        return {
            width,
            height,
            spawns: { host, guest },
            theme: 'paddy',
            topology: 'twin-gates',
            flags: [guest, host].map((p) => ({ ...p, forced: false })),
            laneControlPoints: { top, mid: [], bot },
            capturePoints,
            terrain: {
                layers: [],
                ramps: [],
                blockers: [
                    {
                        id: 'central-rock-wall',
                        kind: 'cliff',
                        points: [...rockWall, ...rockWall.map(mirror)],
                    },
                ],
                riverPath: [],
                riverBranches: [],
                riverPolygon: [],
                riverBranchPolygons: [],
                riverHalfWidth: 0,
                bridges: [],
            },
        };
    }

    // Three staggered cliff walls fold the ground road into an S: far on foot, near through the air. Each side has a
    // safe oil behind its base and an oil in one pass at the ends of the middle wall.
    static windRavines() {
        const width = 3600;
        const height = 4400;
        const turn = PvpLayout.halfTurn(width, height);
        const host = { x: 520, y: 3880 };
        const guest = turn(host);
        const natural = { x: 1000, y: 3450 };
        const eastStaging = { x: 3000, y: 3150 };
        const ravine = { x: 1400, y: 2520 };
        const passOil = { x: 2850, y: 1950 };
        // The north wall runs from x 1250 to the east edge; the south wall is its half turn.
        const northWall = [
            { x: 1250, y: 1630 },
            { x: 3600, y: 1300 },
            { x: 3600, y: 1440 },
            { x: 1250, y: 1770 },
        ];
        const middleWall = [
            { x: 950, y: 2260 },
            { x: 2650, y: 2000 },
            { x: 2650, y: 2140 },
            { x: 950, y: 2400 },
        ];

        const capturePoints = PvpLayout.pairedCapturePoints(turn, [
            ['oil', 'mid', '본진 기름 거점', { x: 1150, y: 4150 }, 'premium'],
            ['natural', 'top', '앞마당 식량 거점', natural, 'basic'],
            ['east-staging', 'bot', '동쪽 전진 거점', eastStaging, 'basic'],
            ['ravine', 'top', '골짜기 식량 거점', ravine, 'basic'],
            ['pass-oil', 'bot', '고개 기름 거점', passOil, 'premium'],
        ]);
        // Past the south wall's east end, through the west pass of the middle wall and round the north wall's west end.
        const top = [
            host,
            natural,
            eastStaging,
            { x: 2950, y: 2750 },
            { x: 2450, y: 2500 },
            ravine,
            turn(passOil),
            { x: 650, y: 1650 },
            turn(eastStaging),
            turn(natural),
            guest,
        ];
        return {
            width,
            height,
            spawns: { host, guest },
            theme: 'paddy',
            topology: 'wind-ravines',
            flags: [guest, host].map((p) => ({ ...p, forced: false })),
            laneControlPoints: { top, mid: [], bot: PvpLayout.turnedLane(turn, top) },
            capturePoints,
            terrain: {
                layers: [],
                ramps: [],
                blockers: [
                    { id: 'north-wall', kind: 'cliff', points: northWall },
                    { id: 'middle-wall', kind: 'cliff', points: middleWall },
                    { id: 'south-wall', kind: 'cliff', points: northWall.map(turn) },
                ],
                ...PvpLayout.noWater(),
            },
        };
    }
}
