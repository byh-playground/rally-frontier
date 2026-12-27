import { FP } from '../core/config.js';
import { BuildingDefinition } from '../definitions/buildings.js';

export class ScenarioCombatReadout {
    // How widely one side's live units are scattered: their count, and the mean and largest distance from their centre.
    static spread(sim, side) {
        let count = 0,
            sumX = 0,
            sumY = 0;
        for (const u of sim.units)
            if (u.alive && u.side === side) {
                count++;
                sumX += u.x;
                sumY += u.y;
            }
        if (!count) return { count, mean: 0, max: 0 };
        let sum = 0,
            max = 0;
        for (const u of sim.units)
            if (u.alive && u.side === side) {
                const d = Math.hypot(u.x - sumX / count, u.y - sumY / count);
                sum += d;
                max = Math.max(max, d);
            }
        return {
            count,
            mean: ScenarioCombatReadout.round(sum / count),
            max: ScenarioCombatReadout.round(max),
        };
    }
    // A unit's disc at (x, y) reaches more than half a unit into terrain or into a building's body (overlap.embedded).
    static embeddedAt(sim, x, y, unitId) {
        const unit = sim.units.find((u) => u.id === unitId),
            radius = sim.radiusFP(unit) / FP - 0.5;
        if (!sim.world.terrain.field.polygonCircleClear(x, y, radius)) return true;
        return sim.buildings.some(
            (building) =>
                building.alive !== false &&
                Math.hypot(x - building.x, y - building.y) <
                    radius + (BuildingDefinition.get(building.type)?.size || 0),
        );
    }
    // Pairs of live units whose collision discs overlap now, and the summed overlap depth (world units).
    static overlap(sim) {
        const units = sim.units.filter((unit) => unit.alive);
        let pairs = 0,
            depth = 0;
        for (let i = 0; i < units.length; i++)
            for (let j = i + 1; j < units.length; j++) {
                const reach = sim.radiusFP(units[i]) + sim.radiusFP(units[j]),
                    distance = Math.hypot(units[i].fx - units[j].fx, units[i].fy - units[j].fy);
                if (distance >= reach) continue;
                pairs++;
                depth += (reach - distance) / FP;
            }
        // Live units whose disc reaches more than half a unit into terrain or into a building's body.
        let terrain = 0,
            buildings = 0;
        for (const unit of units) {
            const radius = sim.radiusFP(unit) / FP - 0.5;
            if (!sim.world.terrain.field.polygonCircleClear(unit.x, unit.y, radius)) terrain++;
            for (const building of sim.buildings)
                if (
                    building.alive !== false &&
                    Math.hypot(unit.x - building.x, unit.y - building.y) <
                        radius + (BuildingDefinition.get(building.type)?.size || 0)
                ) {
                    buildings++;
                    break;
                }
        }
        return {
            pairs,
            depth: ScenarioCombatReadout.round(depth),
            embedded: { terrain, buildings },
        };
    }
    // The coconuts still rolling: how many, and their mean and top speed (world units per second).
    static coconutSpeeds(sim) {
        let rolling = 0,
            sum = 0,
            top = 0;
        for (const unit of sim.units) {
            if (!unit.alive || !unit.rolling) continue;
            const motion = unit.impactMotion,
                speed = motion ? Math.hypot(motion.vxFP || 0, motion.vyFP || 0) / FP : 0;
            rolling++;
            sum += speed;
            top = Math.max(top, speed);
        }
        return {
            coconuts: {
                alive: rolling,
                meanSpeed: rolling ? ScenarioCombatReadout.round(sum / rolling) : 0,
                topSpeed: ScenarioCombatReadout.round(top),
            },
        };
    }
    // The last drawn frame's submission (`render()` draws one after each step). `deviceDraws` is every draw call the GL
    // device made; `draws` is the renderer's own `perfStats` sum, which leaves out the GameKit sprite submits.
    static renderStats(renderer) {
        const rp = renderer.perfStats,
            mesh = renderer.vectorContext.stats().mesh;
        return {
            draws: rp.drawCalls,
            deviceDraws: renderer.device.stats.drawCalls,
            instancedDraws: renderer.device.stats.instancedDrawCalls,
            vertices: renderer.device.stats.vertices,
            vectorDraws: rp.vectorAssetDrawCalls,
            vectorInstances: rp.vectorAssetInstances,
            uploadBytes: rp.bufferUploadBytes,
            // GPU resources alive now: a count that grows between two ticks of a match is a first-use load.
            programs: renderer.device.pipelines.size,
            textures: renderer.device.stats.textureCount,
            textureBytes: renderer.device.stats.gpuTextureBytes,
            // The map's look (render/map-look.js): its ground mesh, its standing props, what the layout placed.
            mapLook: rp.mapLook,
            flushReasons: mesh.flushReasons,
            drawDispatchReasons: mesh.drawDispatchReasons,
        };
    }
    static round(value) {
        return Math.round(value * 100) / 100;
    }
}
