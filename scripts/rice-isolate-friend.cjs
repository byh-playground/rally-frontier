/* Private, test-only overlay for scripts/friend-match-e2e.cjs in a temporary checkout. */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(process.argv[2] || process.cwd(), 'scripts', 'friend-match-e2e.cjs');
const namespace = 'rally-qa-' + randomUUID();
const mode = process.argv[3] || 'local';
assert(['local', 'nostr'].includes(mode));
const source = fs.readFileSync(file, 'utf8');
const hook = [
    'const qaOpen = RoomTransport.prototype.open;',
    'RoomTransport.prototype.open = function () {',
    '  this.matchNamespace = ' + JSON.stringify(namespace) + ';',
    ...(mode === 'local' ? ['  this.signalMode = "local";'] : []),
    '  return qaOpen.call(this);',
    '};',
    ...(mode === 'local'
        ? [
              'globalThis.RallyNetcode = Object.freeze({',
              '  ...RallyNetcode,',
              '  async createLocalSignaler({ room, namespace, onStatus = () => {}, signal, identity }) {',
              '    if (signal?.aborted) throw new Error("QA signaler aborted");',
              '    const id = identity?.id ?? Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,"0")).join("");',
              '    const channel = new BroadcastChannel(namespace+":"+room), listeners = new Set();',
              '    let closed = false;',
              '    const close = () => {',
              '      if (closed) return; closed = true; channel.close(); listeners.clear();',
              '      signal?.removeEventListener("abort", close); identity?.close?.();',
              '    };',
              '    channel.onmessage = ({ data }) => {',
              '      if (data?.from===id || (data?.to!=="*" && data?.to!==id)) return;',
              '      for (const accept of listeners) accept(data);',
              '    };',
              '    signal?.addEventListener("abort", close, { once:true });',
              '    onStatus({ type:"signaler", transport:"local", status:"connected" });',
              '    return { id, room,',
              '      async send(to, message) { if (closed) throw Error("QA signaler closed"); channel.postMessage({from:id,to,message}); },',
              '      subscribe(accept) { listeners.add(accept); return () => listeners.delete(accept); }, close',
              '    };',
              '  },',
              '});',
          ]
        : []),
].join('\n');
const prefix = 'const observer = `window.__friend=';
assert(source.includes(prefix), 'Unmodified friend QA observer not found');
let updated = source.replace(prefix, 'const observer = `' + hook + '\nwindow.__friend=');
if (mode === 'local') {
    const opening =
        '        for (let i = 0; i < 2; i++) {\n            const context = await browser.newContext({';
    const replacement = '        {\n            const context = await browser.newContext({';
    assert(updated.includes(opening));
    updated = updated
        .replace(opening, replacement)
        .replace(
            '            const page = await context.newPage();',
            '            for (let i = 0; i < 2; i++) {\n            const page = await context.newPage();',
        )
        .replace(
            '        const [host, guest] = pages;',
            '        }\n        const [host, guest] = pages;',
        );
}
updated = updated
    .replace(
        'ignoreHTTPSErrors: true,',
        'ignoreHTTPSErrors: true,\n                reducedMotion: "reduce",',
    )
    .replace(
        "channel: process.env.QA_BROWSER_CHANNEL || 'chromium',",
        `channel: process.env.QA_BROWSER_PATH ? undefined : (process.env.QA_BROWSER_CHANNEL || 'chrome'),
        executablePath: process.env.QA_BROWSER_PATH,
        args: process.env.QA_SOFTWARE_GPU === '1'
            ? ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-features=WebRtcHideLocalIpsWithMdns']
            : [],`,
    )
    .replaceAll("        if (process.env.QA_CHECK_SETUP !== '0') {", '        if (false) {')
    .replace(
        "'Chromium software WebGL; isolated contexts on one machine; real public Nostr and WebRTC; verified SDK cache',",
        JSON.stringify(
            mode === 'local'
                ? 'Chrome; actual loopback WebRTC; same-origin private cross-tab signaling; verified SDK cache'
                : 'Chrome; actual public Nostr and WebRTC; random private test namespace; verified SDK cache',
        ) + ',',
    );
if (mode === 'local') {
    const busyStart = updated.indexOf(
        "        assert.equal(\n            await guest.locator('#joinConfirmBtn').isDisabled()",
    );
    const busyEnd = updated.indexOf('        for (const page of pages) {', busyStart);
    assert(busyStart >= 0 && busyEnd > busyStart);
    updated = updated.slice(0, busyStart) + updated.slice(busyEnd);
    updated = updated.replace(
        '            pages.push(page);',
        "            pages.push(page);\n            await page.route('https://**/*', (route) => route.abort());",
    );
    const relayStart = updated.indexOf('        assert(\n            relays.some(');
    const relayEnd = updated.indexOf(
        '        assert(\n            await host.evaluate(',
        relayStart,
    );
    assert(relayStart >= 0 && relayEnd > relayStart);
    updated =
        updated.slice(0, relayStart) +
        "        assert.equal(relays.length, 0, 'private signaling never opens a WebSocket');\n" +
        updated.slice(relayEnd);
}
fs.writeFileSync(file, updated);
console.log('Temporary friend QA isolation added:', mode, namespace);
