import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const cwd = fileURLToPath(new URL('../', import.meta.url));
const hosts = [];
const address = async (script, port) => {
    const processHandle = spawn(process.execPath, ['tests/'+script], {cwd,env:{...process.env,ST_POC_TEST_PORT:String(port),ST_REMOTE_PERF_PORT:String(port)},stdio:['ignore','ignore','inherit']});
    hosts.push(processHandle);
    const base='http://127.0.0.1:'+port;
    const route=script.startsWith('perf')?'/__control/count':'/test/count';
    for (let i=0;i<280;i++) {
        try { if ((await fetch(base+route)).ok) return base; } catch {}
        await new Promise(r=>setTimeout(r,100));
    }
    throw Error('mock host did not respond');
};
async function open(page, role) {
    await page.getByRole('button',{name:'st-remote · 跨设备遥控'}).click();
    await page.getByRole('button',{name:role,exact:true}).click();
}
const waitValue = (page,value) => page.waitForFunction(v=>document.querySelector('.nvui-remote-compose textarea')?.value===v,value,{timeout:12000});
const reopen = async page => { await page.reload(); await open(page,'手机遥控'); };
const textFor = page => page.getByRole('textbox',{name:'发给电脑酒馆'});
const submitFor = page => page.getByRole('button',{name:'发送到电脑',exact:true});
const expectReady = page => page.waitForFunction(()=>!document.querySelector('.nvui-remote-compose button')?.disabled,null,{timeout:14000});
let browser;
try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
    const base=await address('mock-host.mjs',18931);
    const pc=await browser.newPage();
    const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    [pc,phone].forEach(p=>p.on('pageerror',e=>errors.push(String(e))));
    await pc.goto(base+'/?mode=pc');
    await open(pc,'电脑接单');
    await phone.goto(base+'/?mode=phone');
    await open(phone,'手机遥控');
    await expectReady(phone);

    await textFor(phone).fill('原会话草稿');
    await reopen(phone);
    await waitValue(phone,'原会话草稿');
    assert.equal((await (await fetch(base+'/test/count')).json()).sends,0);

    async function switchChat(to) {
        await phone.locator('.nvui-remote-reader-summary').click();
        await phone.getByRole('button',{name:'退出当前模式',exact:true}).click();
        await phone.evaluate(chat => {
            window.__baseContext ??= window.SillyTavern.getContext;
            window.SillyTavern.getContext = chat ? () => ({
                ...window.__baseContext(), chatId:chat,getCurrentChatId:()=>chat,
            }) : window.__baseContext;
            window.__mockChatChanged();
        }, to);
        await phone.getByRole('button',{name:'手机遥控',exact:true}).click();
        await phone.waitForFunction(()=>document.querySelector('.nvui-remote-state')?.textContent.includes('接单'));
    }
    await switchChat('另一条会话');
    await waitValue(phone,'');
    await textFor(phone).fill('另一个草稿');
    await switchChat(null);
    await waitValue(phone,'原会话草稿');
    await expectReady(phone);

    async function loseResponse(accepted) {
        let settle;
        let fail;
        const hit = new Promise((resolve,reject)=>{settle=resolve;fail=reject;});
        const url='**/api/plugins/st-remote-poc/enqueue';
        const handler=async route=>{
            try {
                if (accepted) assert.equal((await route.fetch()).ok(),true);
                await route.abort('timedout');
                settle();
            } catch(e) { fail(e); }
        };
        await phone.route(url,handler);
        await submitFor(phone).click();
        await hit;
        await phone.unroute(url,handler);
        await reopen(phone);
    }
    await loseResponse(true);
    await phone.getByText('模拟回复 1',{exact:false}).first().waitFor({timeout:16000});
    await expectReady(phone);
    await waitValue(phone,'');
    assert.equal((await (await fetch(base+'/test/count')).json()).sends,1);
    await textFor(phone).fill('未送达的模拟文本');
    await loseResponse(false);
    const resolve=phone.getByRole('button',{name:'已核对电脑，解除发送限制',exact:true});
    await resolve.waitFor({timeout:10000});
    await waitValue(phone,'未送达的模拟文本');
    assert.equal(await textFor(phone).isEditable(),false);
    assert.equal(await submitFor(phone).isDisabled(),true);
    assert.equal((await (await fetch(base+'/test/count')).json()).sends,1);
    await phone.getByRole('button',{name:'确认电脑没收到，恢复草稿',exact:true}).click();
    await expectReady(phone);
    assert.equal(await textFor(phone).isEditable(),true);
    assert.equal((await (await fetch(base+'/test/count')).json()).sends,1);
    await switchChat('另一条会话');
    await waitValue(phone,'另一个草稿');
    assert.deepEqual(errors,[]);

    const perf=await address('perf-host.mjs',18932);
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await page.goto(perf+'/');
    await open(page,'手机遥控');
    const count = () => page.locator('.nvui-remote-message').count();
    const older=page.getByRole('button',{name:'更早的楼层',exact:true});
    await page.waitForFunction(()=>document.querySelectorAll('.nvui-remote-message').length===30);
    const range=page.locator('.nvui-remote-history-range');
    const starting=await range.innerText();
    await older.click();
    assert.notEqual(await range.innerText(),starting);
    assert.ok(await count()<=30);
    while (await older.isEnabled()) {
        await older.click();
        assert.ok(await count()<=30);
    }
    assert.match(await range.innerText(),/^第 1–/);
    const first=await range.innerText();
    await fetch(perf+'/__control/append-reply',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"n":4}'});
    await page.getByRole('button',{name:'有新回复 ↓',exact:true}).waitFor({timeout:12000});
    assert.equal((await range.innerText()).split(' / ')[0],first.split(' / ')[0]);
    assert.ok(await count()<=30);
    await page.getByRole('button',{name:'较新的楼层',exact:true}).click();
    assert.notEqual((await range.innerText()).split(' / ')[0],first.split(' / ')[0]);
    assert.ok(await count()<=30);
    await page.getByRole('button',{name:'回到最新',exact:true}).click();
    await page.getByText('性能追加回复 4',{exact:false}).first().waitFor();
    assert.ok(await count()<=30);
    console.log('history pages stay bounded; drafts are separate; sent/unknown requests are not replayed: PASS');
} finally {
    await browser?.close();
    for(const child of hosts) child.kill();
}
