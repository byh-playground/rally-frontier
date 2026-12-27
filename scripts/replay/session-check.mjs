import { serveSource } from '../netcode-qa-module.cjs';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const server = await serveSource(resolve('index.html'), {
    observer: `
window.replayQA = {MatchLifecycle,ActiveViewState,get usageMetrics(){return usageMetrics}};
`,
});
const browser = await chromium.launch({ channel: process.env.QA_BROWSER_CHANNEL || 'chrome' });
try {
    const page = await browser.newPage();
    page.on('pageerror', (err) => console.log(err.message));
    await page.goto(server.url);
    await page.waitForFunction(() => !!window.replayQA?.usageMetrics, {}, { timeout: 60000 });
    await mkdir('.qa/replay', { recursive: true });
    const peer = await page.evaluate(async () => {
        const { GameSession } = await import('./src/session/game-session.js');
        const { usageMetrics } = window.replayQA;
        const packets = [[], []];
        const transport = (i) => ({
            signalMode: 'local',
            isOpen: () => true,
            isNetcodeOpen: () => true,
            send(msg) {
                packets[1 - i].push(structuredClone(msg));
                return true;
            },
            async sendStartAndWait(msg) {
                return this.send(msg);
            },
            sendNetcode(bytes) {
                packets[1 - i].push(bytes.slice());
                return true;
            },
            subscribeNetcode(fn) {
                this.accept = fn;
                return () => {};
            },
            close() {},
            onError(e) {
                throw Error(JSON.stringify(e));
            },
        });
        const peers = ['host', 'guest'].map(
            (role, i) => new GameSession(role, transport(i), '4242'),
        );
        try {
            for (const p of peers) {
                p.onSimulationStarted = () => usageMetrics.matchStarted(p, { mode: 'friend' });
                p.onTransportOpen();
            }
            let sent = false;
            for (let n = 0; n < 500 && !peers.every((s) => s.simEnded); n++) {
                for (const [i, p] of peers.entries()) {
                    for (const msg of packets[i].splice(0)) {
                        if (msg instanceof Uint8Array) p.transport.accept(msg);
                        else p.transport.onMessage(msg);
                    }
                    p.advanceSimulation();
                    if (p.simulationFatal) throw Error(JSON.stringify(p.simulationFatalInfo));
                }
                if (!sent && peers.every((p) => p.publishedGameTick >= 12))
                    sent = peers[1].surrender();
                await new Promise((r) => setTimeout(r, 15));
            }
            if (!peers.every((s) => s.simEnded))
                throw Error(
                    'peer timeout ' +
                        peers.map((s) => [
                            s.sim?.tick,
                            s.publishedGameTick,
                            s.netcodeSession?.ready,
                        ]),
                );
            const [host, guest] = peers;
            if (!host.metricsMatchId || host.metricsMatchId !== guest.metricsMatchId)
                throw Error('id');
            host.worldReplay = host.replayRecorder.worldReplay(host.publishedGameTick);
            if (host.worldReplay.endTick !== host.publishedGameTick) throw Error('unconfirmed end');
            if (
                host.worldReplay.checks.at(-1).checksum !==
                guest.replayRecorder.checkpoints.at(-1).checksum
            )
                throw Error('peer checksum');
            for (const p of peers)
                await usageMetrics.matchEnded(p, {
                    result: p === host ? 'win' : 'loss',
                    reason: 'surrender',
                });
            return {
                payload: host.worldReplay,
                encoded: usageMetrics.matches.get(host).recorder.capture().replay,
            };
        } finally {
            for (const p of peers) p.dispose();
        }
    });
    assert.equal(peer.payload.winner, 'host');
    console.log('friend', peer.payload.checks);
    await writeFile('.qa/replay/friend.json', JSON.stringify(peer));
    await page.evaluate(() =>
        window.replayQA.MatchLifecycle.startSinglePlayer('host', 'paddy-first-shot'),
    );
    await page.waitForFunction(() => window.replayQA.ActiveViewState.session?.sim?.tick >= 18);
    await page.evaluate(() => window.replayQA.ActiveViewState.session.surrender());
    await page.waitForFunction(() => window.replayQA.ActiveViewState.session?.worldReplay);
    const campaign = await page.waitForFunction(() => {
        const { ActiveViewState, usageMetrics } = window.replayQA;
        const s = ActiveViewState.session;
        try {
            return {
                payload: s.worldReplay,
                encoded: usageMetrics.matches.get(s).recorder.capture().replay,
            };
        } catch {
            return false;
        }
    });
    const data = await campaign.jsonValue();
    assert(data.payload.rules.campaign);
    console.log('campaign', data.payload.checks);
    await writeFile('.qa/replay/campaign.json', JSON.stringify(data));
} finally {
    await browser.close();
    await server.close();
}
