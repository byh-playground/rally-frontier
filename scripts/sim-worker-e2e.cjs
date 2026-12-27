const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveSource } = require('./netcode-qa-module.cjs');

const root = path.resolve(__dirname, '..');
const mode = process.env.QA_SIMULATION_MODE || 'transfer';
assert(['shared', 'transfer', 'inline'].includes(mode));
const output = path.join(root, '.qa', 'simulation-host-' + mode);
// Read only: the page still enters through native controls and the actual host.
const observer = `
const sent = [], send = RallyGamekit.MemoryAdapter.prototype.send;
RallyGamekit.MemoryAdapter.prototype.send = function(body) {
    const batch = JSON.parse(body);
    if (batch.matches.length) sent.push(batch);
    return send.call(this, body);
};
window.__simulationHostQA = {
  state() {
    const session=ActiveViewState.session,core=session?.netcodeSession;
    return {mode:session?.host?.mode,tick:session?.sim?.tick,tps:session?.sim?.tps,
      role:session?.role,phase:MatchLifecycle.singleStart.phase,
      count:Object.keys(MatchLifecycle.singleMatch?.sessions||{}).length,
      rtc:!!session?.transport,snapshot:ActiveViewState.snap?.tick,
      ready:!!core?.ready,hashMismatches:core?.metrics?.hashMismatches,
      result:session?.matchResult,simPerf:session?.sim?.perfStats};
  },
  rememberWorld() {
    const { renderer, snap }=ActiveViewState;
    this.world=renderer.world;
    this.map=snap.mapDescriptor;
    return snap.tick;
  },
  sameWorld() {
    return ActiveViewState.renderer.world===this.world &&
      ActiveViewState.snap.mapDescriptor===this.map;
  },
  archive(){
    const session=ActiveViewState.session;
    return sent.length && {payload:session.worldReplay, encoded:sent[0].matches[0].replay, sent};
  },
  payload:()=>ReplayPresentation.currentReplayPayload(),
  replay() { const player=ReplayPresentation.replayPlayer; return player && {tick:player.sim.tick,checksum:player.sim.checksum()}; }
};`;

async function eventually(page, fn, timeout = 20000) {
    const deadline = Date.now() + timeout;
    do {
        const value = await page.evaluate(fn);
        if (value) return value;
        await page.waitForTimeout(300);
    } while (Date.now() < deadline);
    throw Error('조건에 맞는 경기 결과를 받지 못했습니다.');
}

async function main() {
    fs.mkdirSync(output, { recursive: true });
    const server = await serveSource(path.join(root, 'index.html'), {
        observer,
        isolated: mode === 'shared',
    });
    let browser;
    try {
        const executablePath = process.env.QA_BROWSER_PATH;
        browser = await chromium.launch({
            ...(executablePath
                ? { executablePath }
                : { channel: process.env.QA_BROWSER_CHANNEL || 'chrome' }),
            headless: process.env.QA_HEADED !== '1',
            args:
                process.env.QA_SOFTWARE_GPU === '1'
                    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
                    : [],
        });
        const page = await browser.newPage({
                locale: 'ko-KR',
                viewport: { width: 412, height: 915 },
                reducedMotion: 'reduce',
                acceptDownloads: true,
            }),
            workers = [],
            errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('worker', (worker) => {
            if (worker.url().endsWith('/simulation-host-worker.js')) workers.push(worker.url());
        });
        page.on('dialog', (dialog) => dialog.accept());
        if (mode === 'inline')
            await page.addInitScript(() => {
                const NativeWorker = globalThis.Worker;
                globalThis.Worker = class extends NativeWorker {
                    constructor(url, options) {
                        if (String(url).endsWith('/simulation-host-worker.js'))
                            throw Error('Worker unavailable in this compatibility scenario');
                        super(url, options);
                    }
                };
            });
        await page.goto(server.url, { waitUntil: 'domcontentloaded' });
        await page.locator('#titleVersusBtn').click({ timeout: 45000 });
        await page.locator('#gameStartBtn').click({ timeout: 45000 });
        const running = await eventually(page, () => {
            const s = window.__simulationHostQA.state();
            return s.tick > 1 && s.snapshot > 0 && s.phase === 'started' && s.ready && s;
        });
        assert.equal(running.mode, mode);
        assert.equal(running.count, 1);
        assert.equal(running.rtc, false);
        assert.equal(workers.length, mode === 'inline' ? 0 : 1);
        assert.equal(running.hashMismatches, 0);
        const worldTick = await page.evaluate(() => window.__simulationHostQA.rememberWorld());

        await page.locator('[data-launch-card="rice"]').click();
        const point = await page.locator('#glCanvas').evaluate((element) => {
            const r = element.getBoundingClientRect();
            for (const fy of [0.4, 0.5, 0.3])
                for (const fx of [0.5, 0.6, 0.4]) {
                    const x = r.left + r.width * fx,
                        y = r.top + r.height * fy;
                    if (document.elementFromPoint(x, y) === element) return { x, y };
                }
            throw Error('가려지지 않은 발사 입력 위치가 없습니다.');
        });
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        await page.waitForTimeout(650);
        await page.mouse.move(point.x + 8, point.y - 24);
        await page.mouse.up();

        const playing = await eventually(
            page,
            async () => {
                const probe = window.__simulationHostQA;
                const state = probe.state();
                const payload = await probe.payload();
                const actors = new Set(
                    payload?.commands
                        .filter(({ action }) => action.type === 'LAUNCH')
                        .map((c) => c.actor),
                );
                return actors.size === 2 && { state, launches: [...actors].sort() };
            },
            30000,
        );
        assert(playing.state.tick > worldTick);
        assert(await page.evaluate(() => window.__simulationHostQA.sameWorld()));
        await page.screenshot({ path: path.join(output, 'battle.png') });
        await page.locator('#matchMenuBtnGame').click();
        await page.locator('#matchMenuSurrenderBtn').click();
        const result = await eventually(page, () => window.__simulationHostQA.state().result);
        assert.equal(result.reason, 'surrender');
        assert.equal(result.winner, running.role === 'host' ? 'guest' : 'host');
        const replay = await eventually(page, () => window.__simulationHostQA.payload());
        const world = await eventually(page, () => window.__simulationHostQA.archive());
        assert.equal(world.sent.length, 1);
        assert.equal(world.sent[0].matches[0].summary.ticks, result.tick);
        assert.equal(world.payload.endTick, result.tick);
        assert.equal(world.payload.winner, result.winner);
        assert(!('roomCode' in world.payload));
        fs.writeFileSync(path.join(output, 'world.json'), JSON.stringify(world));
        await page.locator('#replayWatchBtn').click();
        await eventually(page, () => window.__simulationHostQA.replay());
        await page.locator('#replayTimeInput').fill(String(replay.result.endTick / running.tps));
        await page.locator('#replayTimeInput').press('Enter');
        const end = await page.waitForFunction(
            (tick) =>
                window.__simulationHostQA.replay()?.tick === tick &&
                window.__simulationHostQA.replay(),
            replay.result.endTick,
        );
        assert.equal((await end.jsonValue()).checksum, replay.result.checksum);
        assert.equal(replay.result.endTick, result.tick);
        assert.equal(replay.result.winner, result.winner);
        assert.equal(replay.result.reason, result.reason);
        assert(replay.checkpoints.length > 0);
        assert.deepEqual(errors, []);
        const summary = {
            running,
            playing,
            result,
            replay: replay.result,
            workerCount: workers.length,
        };
        fs.writeFileSync(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2));
        console.log(JSON.stringify(summary));
    } finally {
        await browser?.close();
        await server.close();
    }
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
