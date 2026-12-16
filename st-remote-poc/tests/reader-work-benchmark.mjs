import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
const baseline=execFileSync('git',['show','354ff46ccc1345bd44bbbdc0ce6cb17b6c0fb9a3:st-remote-poc/extension/index.js'],{cwd:repo,encoding:'utf8'});
const candidate=fs.readFileSync(new URL('../extension/index.js',import.meta.url),'utf8');
try { for(const [label,source,port] of [['baseline',baseline,18791],['candidate',candidate,18792]]){
 const base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['st-remote-poc/tests/perf-host.mjs'],{cwd:repo,stdio:['ignore','ignore','inherit'],env:{...process.env,ST_REMOTE_PERF_PORT:port}});
 try{
  let ready=false;
  for(let i=0;i<400;i++){try{if((await fetch(base+'/__control/count')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100))}
  assert.ok(ready,'perf fixture did not start');
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.route('**/ext/index.js',r=>r.fulfill({contentType:'text/javascript',body:source.replace("    const depths = snapshotDepthMap(rows);","    globalThis.__depth=(globalThis.__depth||0)+1; const depths = snapshotDepthMap(rows);")}));
  await page.route('**/ext/model.js',async r=>{const res=await r.fetch();await r.fulfill({response:res,body:(await res.text()).replace("export function imagePaths(message, origin) {","export function imagePaths(message, origin) {globalThis.__paths=(globalThis.__paths||0)+1;")});});
  await page.goto(base);
  await page.getByRole('button',{name:'st-remote · 跨设备遥控',exact:true}).click();
  await page.getByRole('button',{name:'手机遥控',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.nvui-remote-message').length===30);
  const metrics=()=>page.evaluate(()=>({paths:globalThis.__paths,depth:globalThis.__depth}));
  const startup=await metrics();
  const actions=[];
  for(const [route,expect] of [['append-reply text',()=>page.getByText('性能追加回复 7',{exact:false}).waitFor()],['add-image img',()=>page.waitForFunction(()=>[...document.images].some(i=>i.src.includes('late_01.png')&&i.naturalWidth))]]){
   await fetch(base+'/__control/'+route.split(' ')[0],{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({n:7})});
   await expect();
   actions.push(await metrics());
  }
  const first=actions[0], second=actions[1];
  console.log(label,JSON.stringify({startup,textAppend:{paths:first.paths-startup.paths,depth:first.depth-startup.depth},lateImage:{paths:second.paths-first.paths,depth:second.depth-first.depth}}));
  if(label==='candidate'){assert.equal(startup.paths,64);assert.equal(startup.depth,1);assert.equal(first.paths-startup.paths,0);assert.equal(second.paths-first.paths,1)}
  await page.close();
 }finally{child.kill()}
} } finally { await browser.close(); }
