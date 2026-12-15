import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Run against an isolated SillyTavern 1.19.0 instance:
// ST_REAL_URL=http://127.0.0.1:18978 ST_REAL_DATA=<temp data root>
// ST_CARD_PNG=<SillyTavern/default/content/default_Seraphina.png>
const url = process.env.ST_REAL_URL || 'http://127.0.0.1:18978';
const dataRoot = process.env.ST_REAL_DATA || path.join(process.env.TEMP || '', 'st-remote-real-st');
const cardPng = process.env.ST_CARD_PNG || 'T:/Github/SillyTavern/APP/SillyTavern/default/content/default_Seraphina.png';
if (!fs.existsSync(path.join(dataRoot, 'default-user'))) throw new Error('ST_REAL_DATA must point to the initialized isolated data root');
const here = path.dirname(fileURLToPath(import.meta.url));
const extensionRoot = path.resolve(here, '../extension');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'T:/Github/SillyTavern/Plugins/ui-kit/node_modules/playwright-core');
const chromePath = process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const user = path.join(dataRoot, 'default-user');
const characterName = '角色.png';
const chatName = '测试';
fs.mkdirSync(path.join(user, 'characters'), { recursive: true });
fs.mkdirSync(path.join(user, 'chats', '角色'), { recursive: true });
fs.mkdirSync(path.join(user, 'user', 'images'), { recursive: true });
fs.copyFileSync(cardPng, path.join(user, 'characters', characterName));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZoAAAAASUVORK5CYII=', 'base64');
fs.writeFileSync(path.join(user, 'user', 'images', 'native_current.png'), png);
fs.writeFileSync(path.join(user, 'user', 'images', 'native_old.png'), png);

const currentTag = '<bbi_image>native current prompt</bbi_image>';
const oldTag = '<bbi_image>native old prompt</bbi_image>';
const rows = [
    { chat_metadata: { fixture: 'st-remote-native-render-v1' }, user_name: '测试用户', character_name: '测试角色' },
    { name: '测试用户', is_user: true, mes: '普通用户文本', send_date: 'native-u1' },
    {
        name: '测试角色', is_user: false, swipe_id: 0, send_date: 'native-a1',
        mes: `正常正文第一段。\n\n**Markdown 加粗有效**\n\nGLOBAL_SECRET_SHOULD_HIDE\n\nCHARACTER_SECRET_SHOULD_HIDE\n\n${currentTag}`,
        extra: { bbiImage: { 0: { current: [{ status: 'ready', path: '/user/images/native_current.png', prompt: currentTag, createdAt: 1, slotSeq: 0 }] } } },
    },
    {
        name: '测试角色', is_user: false, swipe_id: 1, send_date: 'native-a2',
        mes: `当前 swipe 的正文。\n\n${currentTag}`,
        extra: { bbiImage: {
            0: { old: [{ status: 'ready', path: '/user/images/native_old.png', prompt: oldTag, createdAt: 1, slotSeq: 0 }] },
            1: { current: [{ status: 'ready', path: '/user/images/native_current.png', prompt: currentTag, createdAt: 2, slotSeq: 0 }] },
        } },
    },
];
fs.writeFileSync(path.join(user, 'chats', '角色', `${chatName}.jsonl`), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');

const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.route('**/scripts/extensions/third-party/st-remote-poc/**', async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        const rel = decodeURIComponent(pathname.split('/st-remote-poc/')[1] || '');
        const file = path.resolve(extensionRoot, rel);
        if (!file.startsWith(extensionRoot + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        const type = file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
        return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(file) });
    });
    await page.route('**/api/plugins/st-remote-poc/observe', (route) => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ epoch: 'a'.repeat(32), online: true, ready: true, jobs: [], chatVersion: 'native-v1' }),
    }));

    await page.goto(`${url}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => typeof window.SillyTavern?.getContext === 'function', null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const welcomeInput = page.locator('.popup-input').first();
    if (await welcomeInput.isVisible().catch(() => false)) {
        await welcomeInput.fill('远程测试');
        await page.locator('.popup-button-ok').first().click();
    }
    await page.waitForFunction(() => (window.SillyTavern.getContext().characters?.length || 0) > 0, null, { timeout: 30000 });
    const selected = await page.evaluate(async ({ chat }) => {
        const c = window.SillyTavern.getContext();
        let index = c.characters.findIndex((item) => item.avatar === '角色.png');
        if (index < 0) index = 0;
        await c.selectCharacterById(index);
        if (c.getCurrentChatId?.() !== chat) await c.openCharacterChat(chat);
        for (let i = 0; i < 50 && (c.getCurrentChatId?.() !== chat || c.chat?.length !== 3); i++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return { index, avatar: c.characters[index]?.avatar, chatId: c.getCurrentChatId?.(), length: c.chat?.length };
    }, { chat: chatName });
    assert.equal(selected.chatId, chatName, JSON.stringify(selected));
    assert.equal(selected.length, 3, JSON.stringify(selected));

    const configured = await page.evaluate(({ avatar }) => {
        const c = window.SillyTavern.getContext();
        const settings = c.extensionSettings;
        settings.disabledExtensions = (settings.disabledExtensions || []).filter((name) => name !== 'regex');
        const base = { trimStrings: [], placement: [1, 2, 3], disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null };
        settings.regex = [
            { ...base, id: 'fixture-global', scriptName: 'Fixture global display-only', findRegex: '/GLOBAL_SECRET_SHOULD_HIDE/g', replaceString: '[全局显示生效]' },
            // Exact shape of Baobaohui's managed display script.
            { ...base, id: 'bbi-image-tag-slot', scriptName: '柏宝绘 · 生图标签占位', findRegex: '/<bbi_image>[\\s\\S]+?<\\/bbi_image>/gi', replaceString: '<div data-bbi-slot=""></div>' },
        ];
        settings.character_allowed_regex = [avatar];
        const character = c.characters[c.characterId];
        character.data ||= {};
        character.data.extensions ||= {};
        character.data.extensions.regex_scripts = [
            { ...base, id: 'fixture-character', scriptName: 'Fixture character display-only', findRegex: '/CHARACTER_SECRET_SHOULD_HIDE/g', replaceString: '[角色显示生效]' },
        ];
        return { scripts: settings.regex.length, allowed: settings.character_allowed_regex.slice() };
    }, { avatar: selected.avatar });
    assert.equal(configured.scripts, 2);

    const beforeRaw = await page.evaluate(() => window.SillyTavern.getContext().chat.map((row) => row.mes));
    await page.addStyleTag({ url: `${url}/scripts/extensions/third-party/st-remote-poc/style.css` });
    await page.addScriptTag({ type: 'module', url: `${url}/scripts/extensions/third-party/st-remote-poc/index.js` });
    await page.waitForSelector('#st-remote-poc-open', { state: 'attached' });
    await page.evaluate(() => document.querySelector('#st-remote-poc-open').click());
    await page.getByRole('button', { name: '此页遥控（手机）', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.nvui-remote-message').length === 3, null, { timeout: 15000 });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.nvui-remote-message')).every((row) => {
        const image = row.querySelector('.nvui-remote-image');
        return !image || image.naturalWidth > 0;
    }), null, { timeout: 15000 });

    const initial = await page.evaluate(() => {
        const stream = document.querySelector('.nvui-remote-stream');
        const rows = Array.from(document.querySelectorAll('.nvui-remote-message'));
        return {
            text: stream.innerText,
            html: stream.innerHTML,
            titles: Array.from(stream.querySelectorAll('*')).map((el) => el.getAttribute('title') || '').join('\n'),
            strong: rows[1]?.querySelector('.nvui-remote-message-text strong')?.textContent || '',
            firstImages: Array.from(rows[1]?.querySelectorAll('img') || []).map((img) => img.getAttribute('src')),
            secondImages: Array.from(rows[2]?.querySelectorAll('img') || []).map((img) => img.getAttribute('src')),
            raw: window.SillyTavern.getContext().chat.map((row) => row.mes),
            logs: document.querySelector('.nvui-remote-logs')?.textContent || '',
        };
    });
    assert.match(initial.text, /正常正文第一段/);
    assert.equal(initial.strong, 'Markdown 加粗有效');
    assert.match(initial.text, /\[全局显示生效\]/);
    assert.match(initial.text, /\[角色显示生效\]/);
    assert.ok(!initial.text.includes('GLOBAL_SECRET_SHOULD_HIDE'));
    assert.ok(!initial.text.includes('CHARACTER_SECRET_SHOULD_HIDE'));
    assert.ok(!initial.html.includes('native current prompt'));
    assert.ok(!initial.html.includes('native old prompt'));
    assert.ok(!initial.html.includes('<bbi_image'));
    assert.ok(!initial.titles.includes('native current prompt'));
    assert.deepEqual(initial.firstImages.map((src) => new URL(src).pathname), ['/user/images/native_current.png']);
    assert.deepEqual(initial.secondImages.map((src) => new URL(src).pathname), ['/user/images/native_current.png']);
    assert.deepEqual(initial.raw, beforeRaw, 'display conversion must not write raw chat rows');

    await page.evaluate(() => {
        const c = window.SillyTavern.getContext();
        c.extensionSettings.regex[0].replaceString = '[全局显示已更新]';
    });
    await page.waitForFunction(() => document.querySelector('.nvui-remote-stream')?.innerText.includes('[全局显示已更新]'), null, { timeout: 6000 });
    const updated = await page.evaluate(() => ({
        text: document.querySelector('.nvui-remote-stream').innerText,
        raw: window.SillyTavern.getContext().chat.map((row) => row.mes),
    }));
    assert.ok(!updated.text.includes('[全局显示生效]'));
    assert.deepEqual(updated.raw, beforeRaw);

    await page.locator('.nvui-bottom-nav').getByText('诊断', { exact: true }).click();
    const logText = await page.locator('.nvui-remote-logs').innerText();
    for (const forbidden of ['GLOBAL_SECRET_SHOULD_HIDE', 'CHARACTER_SECRET_SHOULD_HIDE', 'native current prompt', 'native old prompt', '正常正文第一段']) {
        assert.ok(!logText.includes(forbidden), `log leaked ${forbidden}`);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ok: true, selected, markdownStrong: initial.strong, firstImages: initial.firstImages, secondImages: initial.secondImages, cacheInvalidated: true, errors }, null, 2));
} finally {
    await browser.close();
}
