export class RenderFrameStats {
    constructor() {
        Object.assign(this, {
            frameWorkMs: 0,
            ewmaFrameWorkMs: 0,
            maxFrameWorkMs: 0,
            fps: 0,
            frames: 0,
            fpsWindowAt: performance.now(),
            lastFrameAt: performance.now(),
            frameIntervalMs: 0,
            ewmaFrameIntervalMs: 0,
            maxFrameIntervalMs: 0,
            frameIntervalWindowAt: performance.now(),
            cpuDepthSortMs: 0,
            drawCalls: 0,
            bufferUploadBytes: 0,
        });
    }
    beginFrame() {
        this.drawCalls = 0;
        this.bufferUploadBytes = 0;
        this.cpuDepthSortMs = 0;
    }
    sampleScene(renderer, vectorStats) {
        this.vectorAssetDraws = renderer.vectorAssetDrawnInstances;
        this.vectorAssetInstances = vectorStats.instances;
        this.vectorAssetDrawCalls = vectorStats.draws;
        this.vectorTerrainOcclusionTests = renderer.vectorTerrainOcclusionTests;
        this.vectorTerrainOcclusionRegions = renderer.vectorTerrainOcclusionRegions;
        this.vectorTerrainOcclusionTriangles = renderer.vectorTerrainOcclusionTriangles;
        this.vectorAssetGeometryBytes = vectorStats.geometryBytesUploaded;
        this.vectorAssetInstanceBytes = vectorStats.instanceBytesUploaded;
        this.vectorAssetRetainedBytes = vectorStats.retainedBytes;
        this.vectorAssetMeshes = vectorStats.meshCount;
        this.drawCalls += vectorStats.draws;
        this.bufferUploadBytes +=
            vectorStats.geometryBytesUploaded + vectorStats.instanceBytesUploaded;
        this.geometryTemplateHits = renderer.geometryTemplateHits;
        this.unitBodyMeshCacheHits = renderer.unitBodyMeshCacheHits;
        this.unitBodyMeshCacheMisses = renderer.unitBodyMeshCacheMisses;
        this.unitBodyMeshCacheSize = renderer.unitBodyMeshCache.size;
    }
    endFrame(frameStarted, passes) {
        this.passes = passes;
        const frameEnded = performance.now(),
            work = frameEnded - frameStarted;
        this.frameWorkMs = work;
        this.maxFrameWorkMs = Math.max(this.maxFrameWorkMs || 0, work);
        this.ewmaFrameWorkMs = this.ewmaFrameWorkMs
            ? this.ewmaFrameWorkMs * 0.85 + work * 0.15
            : work;
        const frameInterval = Math.max(0, frameEnded - (this.lastFrameAt || frameEnded));
        this.lastFrameAt = frameEnded;
        if (frameInterval > 0) {
            this.frameIntervalMs = frameInterval;
            this.ewmaFrameIntervalMs = this.ewmaFrameIntervalMs
                ? this.ewmaFrameIntervalMs * 0.85 + frameInterval * 0.15
                : frameInterval;
            this.maxFrameIntervalMs = Math.max(this.maxFrameIntervalMs || 0, frameInterval);
        }
        this.frames++;
        const fpsSpan = frameEnded - this.fpsWindowAt;
        if (fpsSpan >= 1000) {
            this.fps = (this.frames * 1000) / fpsSpan;
            this.frames = 0;
            this.fpsWindowAt = frameEnded;
            // Recent max, not lifetime max, so a mobile spike remains visible for about a second.
            this.maxFrameIntervalMs = this.frameIntervalMs || 0;
            this.maxFrameWorkMs = this.frameWorkMs || 0;
        }
    }
    recordSort(ms, n) {
        this.cpuDepthSortMs = ms;
        this.visibleSprites = n;
    }
    recordMapLook(stats) {
        this.mapLook = stats;
    }
    recordDraws(n) {
        this.drawCalls += n;
    }
    recordUpload(draws, bytes) {
        this.drawCalls = (this.drawCalls || 0) + draws;
        this.bufferUploadBytes = (this.bufferUploadBytes || 0) + bytes;
    }
    recordGrowth(n) {
        this.vertexBufferGrows = n;
    }
}
