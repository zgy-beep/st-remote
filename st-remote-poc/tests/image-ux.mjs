import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const cwd = fileURLToPath(new URL('../', import.meta.url));
const port = process.env.ST_REMOTE_IMAGE_TEST_PORT || '18923';
const base = 'http://127.0.0.1:' + port;
const host = spawn(process.execPath, ['tests/mock-host.mjs'], {cwd, env:{...process.env,ST_POC_TEST_PORT:port,ST_REMOTE_MOCK_IMAGE_DELAY:'5600'}, stdio:'inherit'});
let browser;
const fallback = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGZoAAAAASUVORK5CYII=','base64');
try {
    const check = async () => {
        for (let i=0;i<80;i++) {
            try { const r=await fetch(base+'/test/count'); if (r.ok) return await r.json(); } catch {}
            await new Promise(resolve=>setTimeout(resolve,125));
        }
        throw Error('mock host did not answer');
    };
    await check();
    browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage'] });
    const pc = await browser.newPage();
    const phone = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    for (const p of [pc,phone]) p.on('pageerror',e=>errors.push(String(e)));
    let pictureRequests = 0;
    await phone.route('**/user/images/sample.png*', route => {
        pictureRequests++;
        return pictureRequests <= 3 ? route.fulfill({status:404,body:''}) :
            route.fulfill({status:200,contentType:'image/png',body:fallback});
    });
    for (const [page, mode, button] of [[pc,'pc','电脑接单'],[phone,'phone','手机遥控']]) {
        await page.goto(base+'/?mode='+mode);
        await page.getByRole('button',{name:'st-remote · 跨设备遥控',exact:true}).click();
        await page.getByRole('button',{name:button,exact:true}).click();
    }
    await phone.getByRole('textbox',{name:'发给电脑酒馆'}).fill('图片读卡回归');
    await phone.getByRole('button',{name:'发送到电脑',exact:true}).click();
    await phone.waitForFunction(() => document.querySelector('.nvui-remote-state')?.textContent.includes('等待电脑写入配图'),null,{timeout:16000});
    const floor = phone.locator('.nvui-remote-message').filter({hasText:'模拟回复 1'});
    await floor.waitFor();
    assert.equal(await floor.locator('img').count(),0);
    await phone.waitForFunction(() => document.querySelector('.nvui-remote-state')?.textContent.includes('电脑已保存文字和配图'),null,{timeout:16000});
    await floor.getByText('配图已保存，但手机加载失败。可只重载图片，不会重新生成。',{exact:true}).waitFor();
    assert.equal(pictureRequests,3);
    assert.equal((await check()).sends,1);
    await floor.getByRole('button',{name:'重新加载图片',exact:true}).click();
    await phone.waitForFunction(() => !!document.querySelector('.nvui-remote-message .nvui-remote-image')?.naturalWidth);
    assert.equal(await floor.getByRole('button',{name:'重新加载图片',exact:true}).isHidden(),true);
    await floor.getByRole('button',{name:'全屏查看图片',exact:true}).click();
    const lightbox=phone.getByRole('dialog',{name:'全屏配图'});
    await lightbox.waitFor();
    await phone.waitForFunction(() => !!document.querySelector('.nvui-remote-lightbox[open] img')?.naturalWidth);
    const area = await lightbox.boundingBox();
    assert.ok(area.width >= 389 && area.height >= 840,JSON.stringify(area));
    await lightbox.getByRole('button',{name:'关闭大图'}).click();
    await lightbox.waitFor({state:'hidden'});
    await floor.getByRole('button',{name:'全屏查看图片',exact:true}).click();
    await phone.keyboard.press('Escape');
    await lightbox.waitFor({state:'hidden'});
    assert.equal((await check()).sends,1,'reloading or inspecting the picture must not generate again');
    assert.equal((await check()).rolls,0);
    assert.deepEqual(errors,[]);
    console.log('image states, retry without generation, and full-screen viewer: PASS');
} finally {
    await browser?.close();
    host.kill();
}
