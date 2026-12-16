import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = path.resolve(process.env.ST_REMOTE_EXT_ROOT || fileURLToPath(new URL('../extension/',import.meta.url)));
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage'] });
try {
    const p = await browser.newPage({ viewport:{width:390,height:740},isMobile:true,hasTouch:true });
    await p.route('http://fixture.test/**', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
            <link rel="stylesheet" href="/style.css">
            <style>
                .fixture-pane {width:360px;height:340px;padding:2px;}
                .fixture-row {margin:0;}
                .fixture-wide {width:660px;white-space:nowrap;background:rgb(41,60,100);padding:7px;}
                .fixture-wide p {margin:0;}
            </style>
            <div class="fixture-pane nvui-panel-body">
                <div class="nvui-remote-chatpane is-active">
                <div class="nvui-remote-stream">
                    <article class="nvui-remote-message fixture-row">
                        <div class="nvui-remote-message-text nvui-remote-message-text--html" id="card">
                            <div class="fixture-wide"><p>正文美化卡片远侧文字</p></div>
                        </div>
                    </article>
                    <article class="nvui-remote-message fixture-row" id="next">
                        <div class="nvui-remote-message-text nvui-remote-message-text--html">下一楼正常正文</div>
                    </article>
                </div>
                </div>
                <dialog class="nvui-remote-detail"><div class="nvui-remote-message-text nvui-remote-detail-text nvui-remote-message-text--html">
                    <div class="fixture-wide"><p>详情内的宽卡片</p></div>
                </div></dialog>
            </div>`});
        const file = path.resolve(root,'.'+url.pathname);
        if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:''});
        return route.fulfill({contentType:'text/css',body:fs.readFileSync(file)});
    });
    await p.goto('http://fixture.test/',{waitUntil:'load'});
    const metrics=await p.evaluate(() => {
        const stream=document.querySelector('.nvui-remote-stream');
        const card=document.querySelector('#card');
        const next=document.querySelector('#next');
        const before=next.getBoundingClientRect().left;
        const originalTop=stream.scrollTop;
        stream.scrollLeft=100;
        const streamX=stream.scrollLeft;
        stream.scrollLeft=0;
        card.scrollLeft=100;
        const cardX=card.scrollLeft;
        const adjacentMovement=next.getBoundingClientRect().left-before;
        const verticalMovement=stream.scrollTop-originalTop;
        const overflow=card.scrollWidth-card.clientWidth;
        const whiteSpace=getComputedStyle(card.querySelector('p')).whiteSpace;
        const bg=getComputedStyle(card.querySelector('.fixture-wide')).backgroundColor;
        const dialog=document.querySelector('dialog');
        dialog.showModal();
        const detail=dialog.querySelector('.nvui-remote-detail-text');
        detail.scrollLeft=100;
        return {streamX,cardX,overflow,adjacentMovement,verticalMovement,whiteSpace,bg,detailX:detail.scrollLeft};
    });
    assert.equal(metrics.streamX,0,JSON.stringify(metrics));
    assert.ok(metrics.cardX>0 && metrics.overflow>250,JSON.stringify(metrics));
    assert.equal(metrics.adjacentMovement,0);
    assert.equal(metrics.verticalMovement,0);
    assert.equal(metrics.whiteSpace,'nowrap');
    assert.equal(metrics.bg,'rgb(41, 60, 100)');
    assert.ok(metrics.detailX>0,JSON.stringify(metrics));
    console.log('wide CSS cards scroll independently, preserve authored wrapping, and fit the reader: PASS',metrics);
} finally { await browser.close(); }
