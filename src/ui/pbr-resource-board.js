import { CANNON_MATERIAL_PARTS, CannonMaterials } from '../render/cannon-materials.js';
import { DEFAULT_LIVE_ZOOM } from '../render/view-zoom.js';
import { PaddyArt } from '../render/paddy-atlas.js';
import { MuzzleEmission } from '../render/muzzle-emission.js';
import {
    MAP_PROP_MATERIALS,
    SurfaceMaterial,
    MapMaterialAtlas,
} from '../render/map-material-atlas.js';
import { BUILDING_MATERIALS, WorldMaterials } from '../render/world-materials.js';
export class PbrResourceBoard {
    static element(tag, text, className) {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (className) el.className = className;
        return el;
    }
    static texturePreview(planes, view, frames) {
        const plane = planes[Object.hasOwn(CHANNEL, view) ? 'ormh' : view];
        const canvas = PbrResourceBoard.element('canvas');
        const columns = frames ? Math.ceil(Math.sqrt(frames.length)) : 1;
        const size = frames ? 80 : plane.width;
        canvas.width = columns * size;
        canvas.height = frames ? Math.ceil(frames.length / columns) * size : plane.height;
        const context = canvas.getContext('2d');
        const tile = PbrResourceBoard.element('canvas');
        const pixels = frames ?? [[0, 0, plane.width, plane.height]];
        for (const [index, [sx, sy, w, h]] of pixels.entries()) {
            tile.width = w;
            tile.height = h;
            const buffer = new Uint8ClampedArray(w * h * 4);
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    const from = ((sy + y) * plane.width + sx + x) * 4;
                    const to = (y * w + x) * 4;
                    if (Object.hasOwn(CHANNEL, view))
                        buffer.fill(plane.data[from + CHANNEL[view]], to, to + 3);
                    else buffer.set(plane.data.subarray(from, from + 3), to);
                    // Keep the source art silhouette on data maps; alter only display alpha.
                    buffer[to + 3] =
                        view === 'emissive' ? plane.data[from + 3] : planes.albedo.data[from + 3];
                }
            tile.getContext('2d').putImageData(new ImageData(buffer, w, h), 0, 0);
            const padding = frames ? 8 : 0;
            const scale = Math.min((size - padding) / w, (size - padding) / h);
            const dw = w * scale,
                dh = h * scale;
            context.drawImage(
                tile,
                (index % columns) * size + (size - dw) / 2,
                Math.floor(index / columns) * size + (size - dh) / 2,
                dw,
                dh,
            );
        }
        return canvas;
    }
    static collectBodies(gamekit, specs, sheets, unitName) {
        const canvas = PbrResourceBoard.element('canvas');
        const textureAtlas = { width: 2048, height: 1024, gutter: 1 };
        textureAtlas.layers =
            gamekit.estimateTextureAtlasLayers(
                [...gamekit.VECTOR_RENDERER_ATLAS_REGIONS, ...new Set(Object.values(sheets))],
                textureAtlas,
            ) + 1;
        const device = new gamekit.WebGLDevice(canvas, { textureAtlas });
        try {
            const context = new gamekit.VectorContext(device);
            try {
                return Object.keys(specs).map((id) => {
                    const spec = specs[id],
                        sheet = sheets[id];
                    const sprite = new spec.renderer(context, sheet, gamekit, spec.art);
                    const { frames, planes } = WorldMaterials.resources.collectUnitMaterial(
                        id,
                        sprite,
                        sheet,
                    );
                    return {
                        id,
                        name: unitName(id),
                        category: 'unit',
                        frames,
                        planes,
                        source: `스프라이트 기반 자동 생성 · 몸체 패스 파츠 ${frames.length}개`,
                    };
                });
            } finally {
                context.dispose();
            }
        } finally {
            device.dispose();
        }
    }
    static openPbrResourceBoard({
        gamekit,
        specs,
        sheets,
        unitName,
        unitPortrait,
        buildings,
        fogSheet,
    }) {
        const css = PbrResourceBoard.element('link');
        css.rel = 'stylesheet';
        css.href = new URL('../styles/pbr-resource-board.css', import.meta.url).href;
        document.head.append(css);
        const root = PbrResourceBoard.element('main', '', 'pbr-board');
        const back = PbrResourceBoard.element('a', '‹ 디버그 메뉴');
        back.href = '?debug=1';
        const header = PbrResourceBoard.element('header');
        header.append(
            back,
            PbrResourceBoard.element('h1', 'PBR 리소스 검수'),
            PbrResourceBoard.element(
                'p',
                '인게임 재질과 같은 맵을 표시합니다. 원본 맵과 실제 전장 적용 결과를 각각 확인할 수 있습니다.',
            ),
            PbrResourceBoard.element(
                'p',
                '전장 알베도는 테마 색에 곱하는 디테일 맵입니다. 장식은 전용 맵이 아니라 공용 재질을 참조합니다. ORM: R=AO, G=거칠기, B=금속성.',
            ),
        );
        root.append(header);
        const sceneURL = (group, id, materials = true) => {
            const params = new URLSearchParams({
                debug: '1',
                scene: 'material-roster',
                map: 'small-field',
                seed: '1',
                tick: '0',
                group,
            });
            if (id) params.set('id', id);
            if (!materials) params.set('materials', '0');
            return '?' + params.toString();
        };
        const paddyChoices = {
            home: '본진 논',
            basic: '식량 거점 논',
            premium: '기름 거점 밭',
            green: '바깥 모내기 논',
            fallow: '바깥 휴경 밭',
            water: '바깥 물논',
        };
        const paddyMaps = PbrResourceBoard.element('div', '', 'pbr-planes');
        paddyMaps.hidden = true;
        const compare = PbrResourceBoard.element('details', '', 'pbr-result');
        compare.append(PbrResourceBoard.element('summary', '실제 전장 적용 결과 비교'));
        const resultControls = PbrResourceBoard.element('div', '', 'pbr-controls');
        const resultGroupLabel = PbrResourceBoard.element('label', '장면 ');
        const resultGroup = PbrResourceBoard.element('select');
        for (const [value, label] of [
            ['all', '유닛·대포·지형 함께'],
            ['unit', '전체 유닛'],
            ['building', '전체 대포·건물'],
            ['landscape', '지형·장식'],
            ['creature', '검은 안개'],
            ...Object.entries(paddyChoices).map(([key, name]) => ['paddy-' + key, name]),
        ])
            resultGroup.add(new Option(label, value));
        resultGroupLabel.append(resultGroup);
        const before = PbrResourceBoard.element('button', '적용 전');
        const after = PbrResourceBoard.element('button', '적용 후');
        const heightMode = PbrResourceBoard.element('button', '하이트맵 표면');
        heightMode.hidden = true;
        const full = PbrResourceBoard.element('a', '전체 화면으로');
        resultControls.append(resultGroupLabel, before, after, heightMode, full);
        const viewport = PbrResourceBoard.element('iframe', '', 'pbr-game-preview');
        viewport.title = '쌀콩팡 인게임 재질 적용 결과';
        compare.append(resultControls, paddyMaps, viewport);
        root.append(compare);
        let applied = true;
        let raised = false;
        const show = (on, height = false) => {
            applied = on;
            raised = false;
            heightMode.hidden = true;
            const scene = resultGroup.value;
            let url = sceneURL(scene, null, on);
            paddyMaps.hidden = true;
            paddyMaps.replaceChildren();
            if (scene.startsWith('paddy-')) {
                const type = scene.slice(6);
                const params = new URLSearchParams(sceneURL('landscape', null).slice(1));
                params.set('paddy', type);
                params.set('theme', 'paddy');
                params.set(
                    'zoom',
                    ['home', 'basic', 'premium'].includes(type)
                        ? String(DEFAULT_LIVE_ZOOM)
                        : '0.98',
                );
                const round = ['home', 'basic', 'premium'].includes(type);
                raised = round && height;
                if (!on) params.set('paddy-relief', '0');
                if (raised) params.set('paddy-height', '1');
                url = '?' + params;
                paddyMaps.hidden = false;
                if (round) {
                    heightMode.hidden = false;
                    paddyMaps.append(
                        PbrResourceBoard.element(
                            'p',
                            raised
                                ? '높이 원본으로 지면 표면을 직접 올림 · 논 노멀 텍스처는 끔'
                                : '노멀을 켜거나, 하이트맵으로 표면을 직접 올려 비교할 수 있습니다.',
                        ),
                    );

                    const { normal, height, size } = PaddyArt.resources.paddyReliefTile(type);
                    for (const [data, label] of [
                        [height, '높이 원본'],
                        [normal, '같은 자리의 노멀'],
                    ]) {
                        const preview = PbrResourceBoard.element('canvas');
                        preview.width = preview.height = size;
                        preview.setAttribute('role', 'img');
                        preview.setAttribute('aria-label', label);
                        preview
                            .getContext('2d')
                            .putImageData(new ImageData(data, size, size), 0, 0);
                        const fig = PbrResourceBoard.element('figure');
                        fig.append(preview, PbrResourceBoard.element('figcaption', label));
                        paddyMaps.append(fig);
                    }
                } else
                    paddyMaps.append(
                        PbrResourceBoard.element(
                            'p',
                            '바깥 이랑과 논둑은 화면에 그린 도형의 경계를 그대로 써서 노멀을 만듭니다. 물 위에는 기존 물결만 유지합니다.',
                        ),
                    );
            }
            before.setAttribute('aria-pressed', String(!on));
            after.setAttribute('aria-pressed', String(on && !raised));
            heightMode.setAttribute('aria-pressed', String(raised));
            full.href = url;
            viewport.src = url;
        };
        before.onclick = () => show(false);
        after.onclick = () => show(true);
        heightMode.onclick = () => show(true, true);
        resultGroup.onchange = () => show(applied, raised);
        compare.addEventListener('toggle', () => {
            if (compare.open) show(applied, raised);
            else viewport.removeAttribute('src');
        });
        const controls = PbrResourceBoard.element('div', '', 'pbr-controls');
        const filterLabel = PbrResourceBoard.element('label', '리소스 ');
        const filter = PbrResourceBoard.element('select');
        filter.setAttribute('aria-label', '리소스');
        const scopeLabels = {
            all: '전체',
            building: '대포·건물',
            unit: '유닛',
            surface: '공용 재질',
            prop: '맵 장식',
            creature: '캠페인 생물',
        };
        for (const [value, label] of Object.entries(scopeLabels))
            filter.add(new Option(label, value));
        filterLabel.append(filter);
        const viewLabel = PbrResourceBoard.element('label', '보기 ');
        const view = PbrResourceBoard.element('select');
        view.setAttribute('aria-label', '보기');
        for (const [id, label] of VIEWS) view.add(new Option(label, id));
        viewLabel.append(view);
        const coverageLabel = PbrResourceBoard.element('label', '적용 상태 ');
        const coverage = PbrResourceBoard.element('select');
        coverage.setAttribute('aria-label', '적용 상태');
        coverage.add(new Option('전체', 'all'));
        coverage.add(new Option('노멀·ORM 중 누락', 'missing'));
        coverage.add(new Option('노멀·ORM 맵 있음', 'mapped'));
        coverage.add(new Option('에미시브 맵 있음', 'emissive'));
        const query = new URLSearchParams(location.search);
        if (Object.hasOwn(scopeLabels, query.get('group'))) filter.value = query.get('group');
        if (['missing', 'mapped', 'emissive'].includes(query.get('coverage')))
            coverage.value = query.get('coverage');
        if (VIEWS.some(([id]) => id === query.get('view'))) view.value = query.get('view');
        coverageLabel.append(coverage);
        const count = PbrResourceBoard.element('output');
        count.setAttribute('aria-live', 'polite');
        controls.append(filterLabel, coverageLabel, viewLabel, count);
        root.append(controls);
        const grid = PbrResourceBoard.element('section', '', 'pbr-grid');
        grid.setAttribute('aria-label', 'PBR 리소스');
        root.append(grid);
        document.body.append(root);

        const surfaces = Object.entries(SurfaceMaterial).map(([id, index]) => ({
            id,
            name: NAMES[id],
            category: 'surface',
            planes: MapMaterialAtlas.resources.mapMaterialPlanes(index),
            source: id === 'shadow' ? '중립 타일 · 표면 조명 미적용' : '절차 생성 · 공용 아틀라스',
        }));
        const props = Object.entries(MAP_PROP_MATERIALS).map(([id, index]) => ({
            id,
            name: NAMES[id],
            category: 'prop',
            planes: surfaces[index].planes,
            source: `공용 재질: ${surfaces[index].name} · 개별 맵 없음`,
            extra:
                id === 'flag'
                    ? surfaces[SurfaceMaterial.cloth]
                    : id === 'hoe'
                      ? surfaces[SurfaceMaterial.timber]
                      : null,
        }));
        const sharedMuzzle = { emissive: MuzzleEmission.resources.muzzleEmissionMap() };
        const structureEntries = Object.entries(buildings).map(([id, form]) => {
            const [primary, secondary] = BUILDING_MATERIALS[id];
            const root = id === 'blight-root';
            const cannon = form.launch ? CannonMaterials.cannonAssetId(id) : null;
            return {
                id,
                name: form.name,
                category: 'building',
                cannon,
                planes: root
                    ? WorldMaterials.resources.fogMaterialPlanes(fogSheet, 'root')
                    : cannon
                      ? CannonMaterials.resources.cannonMaterialPlanes(cannon, 'barrel')
                      : surfaces[primary].planes,
                frames: root ? [[0, 0, 200, 170]] : null,
                emissionPlanes: form.launch ? sharedMuzzle : null,
                extra: cannon ? null : surfaces[secondary],
                source: root
                    ? '기존 뿌리 아트에서 생성'
                    : form.launch
                      ? '대포 파츠 전용 노멀·ORM · 원화 색 유지 · 포구 에미시브'
                      : '몸통 공용 노멀/ORM',
            };
        });
        let units = [];
        let failed = '';
        try {
            units = PbrResourceBoard.collectBodies(gamekit, specs, sheets, unitName);
        } catch (error) {
            failed = error.message;
            console.error(error);
        }
        const mapped = new Map(units.map((unit) => [unit.id, unit]));
        const chili = specs.chili?.mouthMaterial?.(sheets.chili);
        const unitEntries = Object.keys(specs).map((id) => ({
            ...(mapped.get(id) ?? {
                id,
                name: unitName(id),
                category: 'unit',
                unavailable: true,
                source: '재질 확인 실패',
            }),
            emissionPlanes:
                id === 'chili' && chili
                    ? { emissive: chili.emissive }
                    : specs[id].muzzleEmissionMap
                      ? sharedMuzzle
                      : null,
        }));
        const creatures = ['normal', 'small'].map((id) => ({
            id,
            name: id === 'normal' ? '검은 안개' : '검은 안개 · 약화',
            category: 'creature',
            planes: WorldMaterials.resources.fogMaterialPlanes(fogSheet, id),
            frames: [[0, 0, 360, 290]],
            source: '기존 검은 안개 원본에서 생성',
        }));
        const entries = [...structureEntries, ...unitEntries, ...creatures, ...surfaces, ...props];
        header.append(
            PbrResourceBoard.element(
                'p',
                `유닛 몸체 ${units.length}/${Object.keys(specs).length}종 · 전장 재질 ${surfaces.length - 1}개(중립 별도) · 장식 참조 ${props.length}종 · 대포·건물 ${structureEntries.length}종. 표정·HUD·발광 이펙트는 표면 재질 집계에서 제외합니다.`,
            ),
        );
        if (failed)
            header.append(
                PbrResourceBoard.element(
                    'p',
                    '유닛 파츠를 불러오지 못했습니다: ' + failed,
                    'pbr-error',
                ),
            );
        const cached = new WeakMap();
        function mapAvailable(entry, view) {
            if (view === 'emissive') return !!entry.emissionPlanes?.emissive;
            if (!entry.planes) return false;
            return !!entry.planes[Object.hasOwn(CHANNEL, view) ? 'ormh' : view];
        }
        function missingMaterial(entry) {
            return (
                !entry.unavailable &&
                entry.id !== 'shadow' &&
                (!mapAvailable(entry, 'normal') || !mapAvailable(entry, 'ormh'))
            );
        }
        function originalArt(entry) {
            const image = PbrResourceBoard.element('img');
            image.alt = entry.name + ' 원본 아트';
            image.loading = 'lazy';
            if (entry.sourceArt) {
                image.src = new URL('../../assets/units/' + entry.sourceArt, import.meta.url).href;
                return image;
            }
            if (entry.category === 'unit') {
                // Existing game portrait factory, not generated PBR albedo.
                void Promise.resolve()
                    .then(() => unitPortrait(entry.id))
                    .then((src) => {
                        if (src) image.src = src;
                    })
                    .catch(() => image.remove());
                return image;
            }
            return null;
        }
        function draw() {
            const visible = entries.filter((entry) => {
                if (filter.value !== 'all' && entry.category !== filter.value) return false;
                if (coverage.value === 'missing') return missingMaterial(entry);
                if (coverage.value === 'emissive') return mapAvailable(entry, 'emissive');
                if (coverage.value === 'mapped')
                    return entry.id !== 'shadow' && !entry.unavailable && !missingMaterial(entry);
                return true;
            });

            const fragment = document.createDocumentFragment();
            for (const entry of visible) {
                const card = PbrResourceBoard.element('article', '', 'pbr-card');
                card.dataset.resource = entry.category + ':' + entry.id;
                card.dataset.coverage = entry.unavailable
                    ? 'unknown'
                    : missingMaterial(entry)
                      ? 'missing'
                      : entry.id === 'shadow'
                        ? 'neutral'
                        : 'mapped';
                card.append(
                    PbrResourceBoard.element('h2', entry.name),
                    PbrResourceBoard.element('p', entry.source),
                );
                const maps =
                    view.value === 'all'
                        ? [
                              'albedo',
                              'normal',
                              'ormh',
                              ...(mapAvailable(entry, 'emissive') ? ['emissive'] : []),
                          ]
                        : [view.value];
                const row = PbrResourceBoard.element('div', '', 'pbr-planes');
                const paintMaps = () => {
                    row.replaceChildren();
                    for (const key of maps) {
                        const planes = key === 'emissive' ? entry.emissionPlanes : entry.planes;
                        const frames = key === 'emissive' ? null : entry.frames;
                        const label = VIEWS.find(([id]) => id === key)[1];
                        if (!mapAvailable(entry, key)) {
                            const figure = PbrResourceBoard.element('figure');
                            const art = key === 'albedo' ? originalArt(entry) : null;
                            const state = entry.unavailable
                                ? '확인 실패'
                                : key === 'emissive'
                                  ? '맵 없음'
                                  : '맵 미적용';
                            figure.append(
                                art ?? PbrResourceBoard.element('div', state, 'pbr-missing'),
                                PbrResourceBoard.element(
                                    'figcaption',
                                    art ? '원본 아트 (맵 아님)' : label,
                                ),
                            );
                            row.append(figure);
                            continue;
                        }
                        let previews = cached.get(planes);
                        if (!previews) cached.set(planes, (previews = new Map()));
                        if (!previews.has(key))
                            previews.set(key, PbrResourceBoard.texturePreview(planes, key, frames));
                        const preview = previews.get(key);
                        const image = PbrResourceBoard.element('canvas');
                        image.width = preview.width;
                        image.height = preview.height;
                        image.setAttribute('role', 'img');
                        image.setAttribute('aria-label', entry.name + ' ' + label);
                        image.getContext('2d').drawImage(preview, 0, 0);
                        const figure = PbrResourceBoard.element('figure');
                        figure.append(image, PbrResourceBoard.element('figcaption', label));
                        row.append(figure);
                    }
                };
                if (entry.cannon) {
                    const partLabel = PbrResourceBoard.element('label', '파츠 ');
                    const select = PbrResourceBoard.element('select');
                    const labels = ['받침', '거치대', '포신', '앞면·포구', '뒷면'];
                    for (const [i, part] of CANNON_MATERIAL_PARTS.entries())
                        select.add(new Option(labels[i], part));
                    select.value = entry.part ?? 'barrel';
                    select.onchange = () => {
                        entry.part = select.value;
                        entry.planes = CannonMaterials.resources.cannonMaterialPlanes(
                            entry.cannon,
                            entry.part,
                        );
                        paintMaps();
                    };
                    partLabel.append(select);
                    card.append(partLabel);
                }
                paintMaps();
                card.append(row);
                const focused = ['unit', 'building', 'creature'].includes(entry.category);
                const result = PbrResourceBoard.element('a', '인게임 적용 결과');
                if (focused) result.href = sceneURL(entry.category, entry.id);
                else {
                    const params = new URLSearchParams(sceneURL('landscape', null).slice(1));
                    const prop = entry.category === 'prop' ? entry.id : SURFACE_PROPS[entry.id];
                    if (prop) {
                        params.set('prop', prop);
                        params.set('theme', PROP_THEMES[prop] ?? 'paddy');
                    } else if (entry.id === 'timber' || entry.id === 'water')
                        params.set('map', 'causeway-flats');
                    result.href = '?' + params.toString();
                }
                card.append(result);
                if (entry.cannon) {
                    const previous = PbrResourceBoard.element('a', '이전 대포 재질로 비교');
                    previous.href = result.href + '&cannon-legacy=1';
                    const line = PbrResourceBoard.element('p');
                    line.append(previous);
                    card.append(line);
                }
                if (entry.extra) {
                    const extra = PbrResourceBoard.element(
                        'p',
                        `추가 공용 재질: ${entry.extra.name} (공용 재질 목록)`,
                    );
                    card.append(extra);
                }
                fragment.append(card);
            }
            grid.replaceChildren(fragment);
            count.textContent = `${visible.length}개 표시`;
        }
        filter.addEventListener('change', draw);
        view.addEventListener('change', draw);
        coverage.addEventListener('change', draw);
        draw();
    }
}

const NAMES = {
    grass: '잔디',
    soil: '다진 흙',
    stone: '바위',
    timber: '목재',
    water: '물',
    leaf: '잎',
    paddy: '논',
    shadow: '그림자용 중립 타일',
    metal: '금속',
    cloth: '천',
    rock: '바위 장식',
    beacon: '표지등',
    silo: '저장탑',
    tree: '나무',
    pine: '소나무',
    reeds: '갈대',
    hollowTree: '속 빈 나무',
    log: '통나무',
    stump: '그루터기',
    cabin: '오두막',
    cottage: '집',
    stack: '곡식 더미',
    cart: '수레',
    scarecrow: '허수아비',
    hoe: '괭이',
    windmill: '풍차',
    barn: '헛간',
    fence: '울타리',
    flag: '깃발',
};
const PROP_THEMES = Object.freeze({
    cabin: 'nut-forest',
    hollowTree: 'nut-forest',
    log: 'nut-forest',
    pine: 'nut-forest',
    stump: 'nut-forest',
    cottage: 'field-town',
    silo: 'field-town',
    beacon: 'wind-hill',
});
const SURFACE_PROPS = Object.freeze({ stone: 'rock', leaf: 'tree', metal: 'hoe', cloth: 'flag' });
const VIEWS = [
    ['all', '전체 맵'],
    ['albedo', '알베도'],
    ['normal', '노멀'],
    ['ormh', 'ORM'],
    ['emissive', '에미시브'],
    ['ao', 'AO'],
    ['roughness', '거칠기'],
    ['metallic', '금속성'],
];
const CHANNEL = { ao: 0, roughness: 1, metallic: 2 };
