import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const extensionRoot = path.resolve(process.env.ST_REMOTE_EXT_ROOT || path.join(here, '../extension'));
const port = Number(process.env.ST_REMOTE_PERF_PORT || 18977);
const base = `http://127.0.0.1:${port}`;
const output = path.resolve(process.env.ST_REMOTE_BENCH_OUT || path.join(repo, 'docs', 'measurements', `${process.env.ST_REMOTE_BENCH_LABEL || 'run'}.json`));
const chromePath = process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const playwrightPath = process.env.PLAYWRIGHT_CORE || 'T:/Github/SillyTavern/Plugins/ui-kit/node_modules/playwright-core';
const require = createRequire(import.meta.url);
const { chromium } = require(playwrightPath);
const cpuRate = Number(process.env.CPU_THROTTLE || 4);

const host = spawn(process.execPath, [path.join(here, 'perf-host.mjs')], {
    cwd: path.join(repo, 'st-remote-poc'),
    env: { ...process.env, ST_REMOTE_PERF_PORT: String(port), ST_REMOTE_EXT_ROOT: extensionRoot },
    stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
    let acc = '';
    const timer = setTimeout(() => reject(new Error('perf host start timeout')), 20000);
    host.stdout.on('data', (chunk) => {
        acc += chunk;
        if (acc.includes('"ready":true')) { clearTimeout(timer); resolve(); }
    });
    host.once('exit', (code) => reject(new Error(`perf host exited ${code}`)));
});

const report = {
    capturedAt: new Date().toISOString(),
    fixture: 'st-remote-long-multimage-v1',
    environment: { browser: 'Google Chrome (headless via Playwright)', version: '', viewport: '390x844 DPR2 touch', cpuThrottle: cpuRate, base },
    phases: {},
};

function round(n) { return Math.round(n * 100) / 100; }
function summarizeFrames(frames) {
    if (frames.length < 2) return { count: frames.length, p50ms: 0, p95ms: 0, maxMs: 0, over25ms: 0, over50ms: 0 };
    const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
    return {
        count: frames.length,
        p50ms: round(intervals[Math.floor(intervals.length * 0.5)]),
        p95ms: round(intervals[Math.floor(intervals.length * 0.95)]),
        maxMs: round(intervals.at(-1)),
        over25ms: intervals.filter((v) => v > 25).length,
        over50ms: intervals.filter((v) => v > 50).length,
    };
}
function summarizeProfile(profile) {
    if (!profile?.nodes) return [];
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const self = new Map();
    for (let i = 0; i < profile.samples.length; i++) {
        const node = byId.get(profile.samples[i]);
        const micros = profile.timeDeltas[i] || 0;
        const call = node.callFrame;
        const key = `${call.functionName || '(anonymous)'} @ ${call.url || '(native)'}:${call.lineNumber + 1}`;
        self.set(key, (self.get(key) || 0) + micros);
    }
    return [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, micros]) => ({ name, selfMs: round(micros / 1000) }));
}

let browser;
try {
    browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    report.environment.version = browser.version();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(() => {
        window.__bench = { frames: [], long: [] };
        const tick = (t) => { window.__bench.frames.push(t); requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
        try {
            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) window.__bench.long.push({ start: e.startTime, duration: e.duration });
            }).observe({ entryTypes: ['longtask'] });
        } catch {}
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Network.enable');
    await cdp.send('Profiler.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    const network = [];
    cdp.on('Network.requestWillBeSent', (e) => network.push({ id: e.requestId, url: e.request.url, method: e.request.method, ts: e.timestamp }));
    const bytesById = new Map();
    cdp.on('Network.loadingFinished', (e) => bytesById.set(e.requestId, e.encodedDataLength));
    cdp.on('Network.loadingFailed', (e) => bytesById.set(e.requestId, 0));

    async function begin() {
        await page.evaluate(() => {
            window.__bench.long.length = 0;
            window.__bench.phaseStart = performance.now();
            window.__bench.frames.length = 0;
            window.__bench.mutations = { childList: 0, characterData: 0, addedNodes: 0, removedNodes: 0 };
            window.__bench.observer?.disconnect();
            const stream = document.querySelector('.nvui-remote-stream');
            window.__bench.observer = new MutationObserver((records) => {
                for (const r of records) {
                    if (r.type === 'childList') { window.__bench.mutations.childList++; window.__bench.mutations.addedNodes += r.addedNodes.length; window.__bench.mutations.removedNodes += r.removedNodes.length; }
                    if (r.type === 'characterData') window.__bench.mutations.characterData++;
                }
            });
            if (stream) window.__bench.observer.observe(stream, { subtree: true, childList: true, characterData: true });
        });
        await cdp.send('Profiler.start');
        return { networkStart: network.length, t0: Date.now() };
    }
    async function end(start, label) {
        const { profile } = await cdp.send('Profiler.stop');
        const raw = await page.evaluate(() => ({
            now: performance.now(),
            start: window.__bench.phaseStart,
            frames: window.__bench.frames.slice(),
            long: window.__bench.long.slice(),
            mutations: window.__bench.mutations,
            resources: performance.getEntriesByType('resource').filter((e) => e.startTime >= window.__bench.phaseStart).map((e) => ({
                name: e.name, initiatorType: e.initiatorType, transferSize: e.transferSize, encodedBodySize: e.encodedBodySize, decodedBodySize: e.decodedBodySize, duration: e.duration,
            })),
        }));
        const reqs = network.slice(start.networkStart).filter((e) => e.url.startsWith(base));
        const groups = {};
        const networkResources = {};
        for (const r of reqs) {
            const u = new URL(r.url);
            const key = u.pathname.startsWith('/api/plugins/st-remote-poc/') ? u.pathname.split('/').at(-1) : u.pathname.startsWith('/api/chats/get') ? 'chats/get' : u.pathname.startsWith('/user/images/') ? 'images' : u.pathname.startsWith('/ext/') ? 'extension-assets' : u.pathname;
            groups[key] = (groups[key] || 0) + 1;
            networkResources[key] ||= { requests: 0, transferBytes: 0 };
            networkResources[key].requests++;
            networkResources[key].transferBytes += bytesById.get(r.id) || 0;
        }
        const resources = {};
        for (const r of raw.resources) {
            const u = new URL(r.name);
            const key = u.pathname.startsWith('/api/plugins/st-remote-poc/') ? u.pathname.split('/').at(-1) : u.pathname.startsWith('/api/chats/get') ? 'chats/get' : u.pathname.startsWith('/user/images/') ? 'images' : 'other';
            resources[key] ||= { requests: 0, transferBytes: 0, encodedBytes: 0, decodedBytes: 0 };
            const x = resources[key];
            x.requests++; x.transferBytes += r.transferSize; x.encodedBytes += r.encodedBodySize; x.decodedBytes += r.decodedBodySize;
        }
        const longEntries = raw.long.filter((e) => e.start >= raw.start);
        const long = longEntries.map((e) => e.duration);
        report.phases[label] = {
            elapsedMs: round(raw.now - raw.start),
            requests: reqs.length,
            requestsByEndpoint: groups,
            resources,
            networkResources,
            totalTransferBytes: Object.values(networkResources).reduce((a, x) => a + x.transferBytes, 0),
            totalDecodedBytes: Object.values(resources).reduce((a, x) => a + x.decodedBytes, 0),
            longTasks: { count: long.length, totalMs: round(long.reduce((a, b) => a + b, 0)), maxMs: round(Math.max(0, ...long)) },
            longTaskEntries: longEntries.map((e) => ({ startAfterPhaseMs: round(e.start - raw.start), durationMs: round(e.duration) })),
            frames: summarizeFrames(raw.frames),
            domMutations: raw.mutations,
            cpuProfileTop: summarizeProfile(profile),
        };
    }

    await page.goto(`${base}/?mode=phone`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'st-remote · 跨设备遥控', exact: true }).click();
    let phase = await begin();
    await page.getByRole('button', { name: '此页遥控（手机）', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.nvui-remote-message').length >= 30, null, { timeout: 20000 });
    await page.waitForFunction(() => window.__bench.frames.length > 10);
    let quietSince = null;
    while (true) {
        const settled = network.every((entry) => bytesById.has(entry.id));
        if (settled) {
            quietSince ??= Date.now();
            if (Date.now() - quietSince >= 350) break;
        } else {
            quietSince = null;
        }
        await page.waitForTimeout(40);
    }
    await end(phase, 'open');
    await page.waitForTimeout(400);

    phase = await begin();
    await page.waitForTimeout(9000);
    await end(phase, 'idlePolling');

    const streamBox = await page.locator('.nvui-remote-stream').boundingBox();
    const x = Math.round(streamBox.x + streamBox.width / 2);
    const y = Math.round(streamBox.y + streamBox.height / 2);
    phase = await begin();
    for (let i = 0; i < 8; i++) {
        await cdp.send('Input.synthesizeScrollGesture', { x, y, yDistance: -315, speed: 1200, gestureSourceType: 'touch', repeatCount: 1, repeatDelayMs: 0 });
        await cdp.send('Input.synthesizeScrollGesture', { x, y, yDistance: 315, speed: 1200, gestureSourceType: 'touch', repeatCount: 1, repeatDelayMs: 0 });
    }
    await page.waitForTimeout(200);
    await end(phase, 'continuousScroll');

    await page.evaluate(() => { const s = document.querySelector('.nvui-remote-stream'); s.scrollTop = s.scrollHeight; });
    await page.waitForTimeout(300);
    phase = await begin();
    const replyStart = Date.now();
    await fetch(`${base}/__control/append-reply`, { method: 'POST', body: JSON.stringify({ n: 1 }), headers: { 'Content-Type': 'application/json' } });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.nvui-remote-message')).some((e) => e.textContent.includes('性能追加回复 1')), null, { timeout: 12000 });
    report.phases.replyVisibleMs = Date.now() - replyStart;
    await page.waitForTimeout(250);
    await end(phase, 'replyArrival');

    phase = await begin();
    const imageStart = Date.now();
    await fetch(`${base}/__control/add-image`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.nvui-remote-message')).some((e) => e.textContent.includes('性能追加回复 1') && e.querySelector('.nvui-remote-image')?.naturalWidth > 0), null, { timeout: 12000 });
    report.phases.imageVisibleMs = Date.now() - imageStart;
    await page.waitForTimeout(250);
    await end(phase, 'imageArrival');
    report.errors = errors;
    report.finalState = await page.evaluate(() => ({
        messages: document.querySelectorAll('.nvui-remote-message').length,
        images: document.querySelectorAll('.nvui-remote-image').length,
        loadedImages: Array.from(document.querySelectorAll('.nvui-remote-image')).filter((i) => i.naturalWidth > 0).length,
        streamClientHeight: document.querySelector('.nvui-remote-stream')?.clientHeight,
        streamScrollHeight: document.querySelector('.nvui-remote-stream')?.scrollHeight,
        panelBodyClientHeight: document.querySelector('.nvui-panel-body')?.clientHeight,
        chatPaneHeight: document.querySelector('.nvui-remote-chatpane')?.getBoundingClientRect().height,
        leakedSecret: document.body.innerText.includes('隐藏的内部备注') || document.body.innerText.includes('不应显示'),
        logTextHasSecret: document.querySelector('.nvui-remote-logs')?.textContent.includes('隐藏') || false,
    }));
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ output, environment: report.environment, phases: report.phases, errors, finalState: report.finalState }, null, 2));
} finally {
    await browser?.close().catch(() => {});
    host.kill();
}
