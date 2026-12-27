// Page + integrations.js against a fake Supabase client (the real production path).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {loadPage,ev,doc,text,wait} from './helpers.js';
test('live mode: real data only, stored HTML never executes',async()=>{
  const d=loadPage({stored:'A'}),w=d.window,evil='<img src=x>';
  const rows={profiles:[{id:'a',full_name:'Boss',role:'admin',created_at:'2026-01-01',access_until:null},{id:'b',full_name:evil,created_at:'2026-01-01',access_until:'2099-01-01'}],
    member_prefs:[{user_id:'b',role:evil,level:evil,problem:evil,slots:evil}],payments:[{user_id:'b',amount:14900,created_at:new Date().toISOString()}]};
  const q=t=>{let one=false;const o=new Proxy({},{get:(_,k)=>k==='then'?r=>r({data:one?(t==='profiles'?rows.profiles[0]:null):rows[t]||[]}):()=>{if(/single/i.test(k))one=true;return o}});return o};
  w.supabase={createClient:()=>({from:q,rpc:async n=>({data:n==='board'?[{id:1,title:evil,author:evil,votes:2,mine:false}]:[]}),
    auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:'a',email:'a@x.co'}}}})}})};
  const s=w.document.createElement('script');s.textContent=fs.readFileSync(new URL('../integrations.js',import.meta.url),'utf8');w.document.body.append(s);
  await wait(100);ev(d,`go('admin')`);await wait(50);
  assert.match(text(d),/₹149/);assert.match(text(d),/1Active members/);
  assert.equal(doc(d).querySelectorAll('img').length,0);
  ev(d,`S.paid=true;S.tab='Problems';go('dashboard')`);await wait(50);
  assert.match(text(d),/▲ 2/);assert.doesNotMatch(text(d),/Anjali/);assert.equal(doc(d).querySelectorAll('img').length,0);
});
test('profile saves with an empty problem board',async()=>{
  const d=loadPage({stored:'A'});ev(d,`signin('U');paid();S.problems=[];S.tab='Circle';draw()`);await wait(20);
  ev(d,`saveProf()`);assert.equal(ev(d,'S.prefs.problem'),null);
});
test('checkout failure shows a message instead of doing nothing',async()=>{
  const d=loadPage({stored:'A'}),w=d.window;
  const q=()=>{const o=new Proxy({},{get:(_,k)=>k==='then'?r=>r({data:null}):()=>o});return o};
  w.supabase={createClient:()=>({from:q,rpc:async()=>({data:[]}),auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:'a',email:'a@x.co'},access_token:'t'}}})}})};
  w.fetch=async()=>({ok:false,status:500,json:async()=>{throw new Error('html page')}});
  const s=w.document.createElement('script');s.textContent=fs.readFileSync(new URL('../integrations.js',import.meta.url),'utf8');w.document.body.append(s);
  await wait(60);ev(d,`pay('hero')`);await wait(60);
  assert.match(text(d),/Payments are unavailable right now \(500\)/);
});
