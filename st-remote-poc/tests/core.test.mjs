import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {makeRouter} from '../server/st-remote-poc.mjs';
import {parseSnapshot,sameChat,hasNewReply,imagePaths} from '../extension/model.js';

function fixture() {
    const routes = new Map();
    let t = 100;
    makeRouter({post:(p,f)=>routes.set(p,f)},()=>t);
    const target={avatar:'角色.png',chat:'poc'};
    const tab='a'.repeat(32);
    const requestId='c'.repeat(32);
    let epoch;
    const call=(path,body={},handle='test')=>{
        let status=200,data;
        const res={set(){},status(n){status=n;return this;},json(x){data=x;return this;}};
        routes.get('/'+path)({user:handle ? {profile:{handle}}:null,body:{epoch,target,...body}},res);
        if (path==='observe' && handle==='test' && data?.epoch) epoch=data.epoch;
        return {status,data};
    };
    call('observe');
    return {call,target,tab,requestId,advance:n=>t+=n};
}
test('single receiver, duplicate submission, private by account and chat, no plaintext in observe',()=>{
    const {call,tab,requestId}=fixture();
    assert.equal(call('observe',{},null).status,401);
    assert.equal(call('enqueue',{requestId,text:'hello'}).data.error,'WORKER_OFFLINE');
    call('worker',{tab,take:true});
    assert.equal(call('worker',{tab:'b'.repeat(32)}).data.error,'ANOTHER_WORKER');
    assert.equal(call('enqueue',{requestId,text:' /send a'}).status,400);
    call('enqueue',{requestId,text:'hello'});
    assert.equal(call('enqueue',{requestId,text:'different'}).data.state,'queued');
    assert.equal(call('observe',{},'other').data.jobs.length,0);
    assert.equal(call('observe',{target:{avatar:'角色.png',chat:'other'}}).data.jobs.length,0);
    assert.ok(!JSON.stringify(call('observe').data).includes('hello'));
    const {job}=call('worker',{tab,take:true}).data;
    assert.equal(job.text,'hello');
    assert.equal(call('worker',{tab,take:true}).data.job,null);
    assert.notEqual(call('finish',{tab,id:requestId,claim:'invalid',state:'replied'}).status,200);
    assert.equal(call('finish',{tab,id:requestId,claim:job.claim,state:'replied'}).data.state,'replied');
    call('worker',{tab,take:true});
    assert.equal(call('enqueue',{requestId:'f'.repeat(32),text:'second'}).data.error,'WORKER_BUSY');
    assert.equal(call('finish',{tab,id:requestId,claim:job.claim,state:'done'}).data.state,'done');
    assert.equal(call('finish',{tab,id:requestId,claim:job.claim,state:'done'}).data.state,'done');
    assert.equal(call('enqueue',{requestId,text:'hello'}).data.state,'done');
});
test('expired queued request does not replay when worker returns',()=>{
    const {call,tab,requestId,advance}=fixture();
    call('worker',{tab,take:true}); call('enqueue',{requestId,text:'hello'});
    advance(120001);
    assert.equal(call('worker',{tab,take:true}).data.job,null);
    assert.equal(call('observe').data.jobs[0].state,'blocked');
});
test('lost receipt is marked unknown, never re-delivered',()=>{
    const {call,tab,requestId,advance}=fixture();
    call('worker',{tab,take:true}); call('enqueue',{requestId,text:'hello'}); call('worker',{tab,take:true});
    advance(600001);
    assert.equal(call('worker',{tab,take:true}).data.job,null);
    assert.equal(call('observe').data.jobs[0].state,'unknown');
});
test('snapshot validation, prefix check, source origin, swipe and tag matching',()=>{
    assert.equal(sameChat({chat:'a',avatar:'x'},{chat:'a',avatar:'y'}),false);
    assert.throws(()=>parseSnapshot({}));
    const before=parseSnapshot([{chat_metadata:{}},{mes:'hello'}]);
    const tag='<bbi_image>cat</bbi_image>';
    const reply={mes:'reply'+tag,extra:{bbiImage:{0:{a:[
        {status:'ready',prompt:tag,path:'/user/images/cat.png'},
        {status:'ready',prompt:tag,path:'//elsewhere.invalid/user/images/g.png'},
        {status:'ready',prompt:'old',path:'/user/images/old.png'},
    ]}}}};
    assert.equal(hasNewReply(before,[...before,{is_user:true,mes:'test'},reply]),true);
    assert.equal(hasNewReply(before,[{mes:'changed'},{is_user:true,mes:'test'},reply]),false);
    assert.deepEqual(imagePaths(reply,'https://st.test'),['/user/images/cat.png']);
    assert.deepEqual(imagePaths({...reply,swipe_id:1},'https://st.test'),[]);
});

test('new queue epoch rejects retry; heartbeat may report online without accepting work',()=>{
    const {call,tab,requestId}=fixture();
    call('worker',{tab,take:false});
    assert.equal(call('observe').data.online,true);
    assert.equal(call('observe').data.ready,false);
    assert.equal(call('enqueue',{requestId,text:'test'}).data.error,'WORKER_NOT_READY');
    call('worker',{tab,take:true});
    assert.equal(call('observe').data.ready,true);
    assert.equal(call('enqueue',{epoch:'previous',requestId,text:'test'}).data.error,'QUEUE_RESET');
    assert.equal(call('observe').data.jobs.length,0);
    assert.equal(call('enqueue',{requestId,text:'test'}).data.state,'queued');
});


test('repository root manifest exposes installable extension entry points', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const rootManifest = JSON.parse(readFileSync(path.join(repoRoot, 'manifest.json'), 'utf8'));
    const extensionDir = path.join(repoRoot, 'st-remote-poc', 'extension');
    const nestedManifest = JSON.parse(readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8'));
    assert.equal(rootManifest.version, nestedManifest.version);
    assert.equal(rootManifest.display_name, nestedManifest.display_name);
    assert.match(rootManifest.js, /^st-remote-poc\/extension\//);
    assert.match(rootManifest.css, /^st-remote-poc\/extension\//);
    assert.ok(existsSync(path.join(repoRoot, rootManifest.js)));
    assert.ok(existsSync(path.join(repoRoot, rootManifest.css)));
    assert.ok(existsSync(path.join(extensionDir, 'model.js')));
});
