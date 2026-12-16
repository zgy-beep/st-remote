import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const cwd=fileURLToPath(new URL('../',import.meta.url));
const port=process.env.ST_REMOTE_SWITCH_TEST_PORT || '18934';
const base='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['tests/mock-host.mjs'],{cwd,env:{...process.env,ST_POC_TEST_PORT:port},stdio:['ignore','ignore','inherit']});
let browser;
try {
    let ready=false;
    for(let i=0;i<160;i++){
        try{if((await fetch(base+'/test/count')).ok){ready=true;break;}}catch{}
        await new Promise(r=>setTimeout(r,100));
    }
    assert.ok(ready);
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
    const pc=await browser.newPage();
    const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    for(const p of [pc,phone])p.on('pageerror',e=>errors.push(String(e)));
    for(const [p,mode,role] of [[pc,'pc','电脑接单'],[phone,'phone','手机遥控']]){
        await p.goto(base+'/?mode='+mode);
        await p.getByRole('button',{name:'st-remote · 跨设备遥控'}).click();
        await p.getByRole('button',{name:role,exact:true}).click();
    }
    const waitReady=()=>phone.waitForFunction(()=>!document.querySelector('.nvui-remote-compose button.is-primary')?.disabled,null,{timeout:15000});
    const choose=title=>phone.evaluate(title=>window.__mockPickChat(title),title);
    const switchButton=phone.getByRole('button',{name:'让电脑切到当前聊天',exact:true});
    const switchReady=()=>phone.waitForFunction(()=>Array.from(document.querySelectorAll('.nvui-remote-bound button'))
        .some(el=>el.textContent==='让电脑切到当前聊天'&&!el.disabled),null,{timeout:15000});
    await waitReady();
    await phone.getByRole('textbox',{name:'发给电脑酒馆'}).fill('原聊天私有草稿');
    await pc.locator('#send_textarea').fill('电脑正在写草稿');
    await phone.getByText(/电脑输入框有草稿/).waitFor();
    await choose('第二条聊天');
    assert.ok(await switchButton.isDisabled());
    assert.ok(await phone.getByRole('button',{name:'发送到电脑',exact:true}).isDisabled());
    assert.equal(await pc.evaluate(()=>window.__mockSwitchCount ?? 0),0);
    await pc.locator('#send_textarea').fill('');
    await switchReady();
    await choose('不存在的测试聊天');
    await switchReady();
    await switchButton.click();
    await phone.getByText(/只能切换到同一角色下已保存的聊天/).waitFor();
    assert.equal(await pc.evaluate(()=>window.__mockSwitchCount ?? 0),0);

    // Drop the enqueue response after the server accepted it. The phone is allowed
    // to look the original task up, not to submit a second switch.
    await choose('第二条聊天');
    await switchReady();
    let posts=0;
    await phone.route('**/api/plugins/st-remote-poc/enqueue',async route=>{
        if(route.request().postDataJSON().action!=='switch')return route.continue();
        posts++;
        const response=await route.fetch();
        assert.ok(response.ok());
        await route.abort('timedout');
    });
    await switchButton.click();
    await phone.getByText('第二条聊天的开场',{exact:true}).waitFor({timeout:15000});
    await waitReady();
    assert.equal(posts,1);
    assert.equal(await pc.evaluate(()=>window.__mockSwitchCount),1);
    assert.equal(await pc.evaluate(()=>window.SillyTavern.getContext().getCurrentChatId()),'第二条聊天');
    assert.equal(await phone.getByRole('textbox',{name:'发给电脑酒馆'}).inputValue(),'');
    await phone.getByRole('textbox',{name:'发给电脑酒馆'}).fill('新聊天专属');
    await phone.getByRole('button',{name:'发送到电脑',exact:true}).click();
    await phone.getByText('模拟回复 1',{exact:true}).waitFor({timeout:14000});
    const read = async file=>await (await fetch(base+'/api/chats/get',{method:'POST',body:JSON.stringify({file_name:file})})).json();
    assert.equal((await read('测试')).some(x=>x.mes==='新聊天专属'),false);
    assert.equal((await read('第二条聊天')).some(x=>x.mes==='新聊天专属'),true);
    assert.equal((await (await fetch(base+'/test/count')).json()).sends,1);
    assert.deepEqual(errors,[]);
    console.log('same-character saved-chat switch, draft block, missing target, lost receipt and exact destination: PASS');
} finally {
    await browser?.close();
    child.kill();
}
