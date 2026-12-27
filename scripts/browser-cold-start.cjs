const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { serveSource } = require('./netcode-qa-module.cjs');

// Syntax/production bundling alone cannot detect temporal-dead-zone failures during native ESM evaluation.
// Exercise the ordinary title entry in a new browser context. No room, player, or signalling connection.
test(
    'native ESM cold-start dismisses the gate and exposes the versus screen',
    { timeout: 60000 },
    async () => {
        const server = await serveSource(path.resolve(__dirname, '../index.html'));
        let browser;
        try {
            browser = await chromium.launch({
                channel: 'chrome',
                args: process.env.CI
                    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
                    : [],
            });
            const page = await browser.newPage({ reducedMotion: 'reduce' });
            const local = new URL(server.url).origin;
            const errors = [];
            page.on('pageerror', (error) => errors.push(error.message));
            await page.route(/^https?:/, (route) =>
                new URL(route.request().url()).origin === local ? route.continue() : route.abort(),
            );
            await page.goto(server.url, { waitUntil: 'domcontentloaded' });
            try {
                await page.locator('#titleVersusBtn').click({ timeout: 45000 });
                await page.locator('#gameStartBtn').waitFor({ state: 'visible', timeout: 5000 });
            } catch (error) {
                throw new Error(
                    'Cold start failed: ' +
                        (errors.join('; ') || (await page.locator('#bootGate').innerText())),
                    { cause: error },
                );
            }
            assert.deepEqual(errors, []);
        } finally {
            await browser?.close();
            await server.close();
        }
    },
);
