// WHITE + BLACK BOX on the serverless handlers, with an in-memory Supabase and a signature-checking Dodo fake.
import test,{before,beforeEach} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {EventEmitter} from 'node:events';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),tmp=path.join(here,'.tmp');
const SECRET=Buffer.from('test-secret').toString('base64');
const FAKE_SB=`const db=()=>globalThis.__db;
class Q{constructor(t){this.t=t;this.f=[];this.op='select'}
select(){return this}eq(k,v){this.f.push(r=>r[k]===v);return this}
insert(r){this.op='insert';this.r=r;return this}update(v){this.op='update';this.v=v;return this}upsert(r){this.op='upsert';this.r=r;return this}
single(){this.m='single';return this}maybeSingle(){this.m='maybe';return this}
then(a,b){return Promise.resolve(this.run()).then(a,b)}
run(){const T=db().tables[this.t],pk=db().pk[this.t];
if(this.op==='insert'){if(pk&&T.some(x=>x[pk]===this.r[pk]))return{error:{code:'23505'}};T.push({...this.r});return{error:null}}
if(this.op==='upsert'){const i=T.findIndex(x=>x[pk]===this.r[pk]);i>=0?Object.assign(T[i],this.r):T.push({...this.r});return{error:null}}
const rows=T.filter(r=>this.f.every(f=>f(r)));
if(this.op==='update'){rows.forEach(r=>Object.assign(r,this.v));return{error:null}}
if(this.m==='single')return rows[0]?{data:{...rows[0]},error:null}:{data:null,error:{message:'none'}};
if(this.m==='maybe')return{data:rows[0]?{...rows[0]}:null,error:null};
return{data:rows,error:null}}}
export const createClient=()=>({rpc:async(n,a)=>{if(db().rpcFail)return{error:{}};const T=db().tables;if(!T.payments.some(p=>p.payment_id===a.pid)){T.payments.push({payment_id:a.pid,user_id:a.uid,amount:a.amt});const p=T.profiles.find(p=>p.id===a.uid),b=Math.max(Date.now(),+new Date(p.access_until||0));p.access_until=new Date(b+30*864e5).toISOString()}return{error:null}},from:t=>new Q(t),auth:{getUser:async tok=>{const u=db().users[tok];return u?{data:{user:u},error:null}:{data:{user:null},error:{message:'bad'}}}}});`;
const FAKE_DODO=`import crypto from 'node:crypto';
export default class DodoPayments{constructor(o){this.o=o;
this.checkoutSessions={create:async x=>{globalThis.__dodo.calls.push(x);if(globalThis.__dodo.fail)throw new Error('boom');return{checkout_url:'https://checkout.dodo.test/s_1'}}};
this.webhooks={unwrap:(body,{headers})=>{const key=Buffer.from(String(this.o.webhookKey).replace('whsec_',''),'base64');
const exp='v1,'+crypto.createHmac('sha256',key).update(headers['webhook-id']+'.'+headers['webhook-timestamp']+'.'+body).digest('base64');
if(headers['webhook-signature']!==exp)throw new Error('bad signature');return JSON.parse(body)}}}}`;
let checkout,webhook;
before(async()=>{
  fs.rmSync(tmp,{recursive:true,force:true});
  const w=(f,c)=>{fs.mkdirSync(path.dirname(path.join(tmp,f)),{recursive:true});fs.writeFileSync(path.join(tmp,f),c)};
  w('package.json','{"type":"module"}');
  for(const f of ['create-checkout.js','dodo-webhook.js'])w('api/'+f,fs.readFileSync(path.join(here,'..','api',f),'utf8'));
  w('node_modules/dodopayments/package.json','{"name":"dodopayments","type":"module","main":"index.js"}');w('node_modules/dodopayments/index.js',FAKE_DODO);
  w('node_modules/@supabase/supabase-js/package.json','{"name":"@supabase/supabase-js","type":"module","main":"index.js"}');w('node_modules/@supabase/supabase-js/index.js',FAKE_SB);
  Object.assign(process.env,{DODO_WEBHOOK_SECRET:'whsec_'+SECRET,DODO_PRODUCT_ID:'pdt_1',SITE_URL:'https://shiplab.test',DODO_PAYMENTS_API_KEY:'k'});
  reset();
  checkout=(await import(pathToFileURL(path.join(tmp,'api/create-checkout.js')))).default;
  webhook=(await import(pathToFileURL(path.join(tmp,'api/dodo-webhook.js')))).default;
});
function reset(){globalThis.__db={tables:{profiles:[{id:'u1',email:'a@x.co',full_name:'Asha',access_until:null}],payments:[]},pk:{payments:'payment_id',profiles:'id'},users:{tok1:{id:'u1',email:'a@x.co'}}};globalThis.__dodo={calls:[],fail:false}}
beforeEach(reset);
const req=({method='POST',headers={},body=''}={})=>{const r=new EventEmitter();r.method=method;r.headers=headers;process.nextTick(()=>{if(body)r.emit('data',body);r.emit('end')});return r};
const res=()=>({code:200,body:undefined,status(c){this.code=c;return this},json(b){this.body=b;return this},end(){return this}});
const sign=(body,id='m1',ts=Math.floor(Date.now()/1000))=>({'webhook-id':id,'webhook-timestamp':String(ts),'webhook-signature':'v1,'+crypto.createHmac('sha256',Buffer.from(SECRET,'base64')).update(`${id}.${ts}.${body}`).digest('base64')});
const pay=(id,over={})=>JSON.stringify({type:'payment.succeeded',data:{payment_id:id,total_amount:14900,metadata:{user_id:'u1'},customer:{email:'a@x.co'},...over}});
const send=async(body,headers)=>{const r=res();await webhook(req({headers:headers||sign(body),body}),r);return r};
const days=()=>{const a=globalThis.__db.tables.profiles[0].access_until;return a?(new Date(a)-Date.now())/864e5:null};

test('checkout: rejects GET and missing/invalid token',async()=>{
  let r=res();await checkout(req({method:'GET'}),r);assert.equal(r.code,405);
  r=res();await checkout(req({headers:{}}),r);assert.equal(r.code,401);
  r=res();await checkout(req({headers:{authorization:'Bearer nope'}}),r);assert.equal(r.code,401);
  assert.equal(globalThis.__dodo.calls.length,0,'Dodo is never called without a valid user');
});
test('checkout: sends product, customer, return url and user id to Dodo',async()=>{
  const r=res();await checkout(req({headers:{authorization:'Bearer tok1'}}),r);
  assert.equal(r.code,200);assert.equal(r.body.url,'https://checkout.dodo.test/s_1');
  const c=globalThis.__dodo.calls[0];
  assert.deepEqual(c.product_cart,[{product_id:'pdt_1',quantity:1}]);
  assert.equal(c.customer.email,'a@x.co');assert.equal(c.customer.name,'Asha');
  assert.equal(c.return_url,'https://shiplab.test/');assert.equal(c.metadata.user_id,'u1');
});
test('checkout: a Dodo failure returns 500 and a friendly message',async()=>{
  globalThis.__dodo.fail=true;const r=res();await checkout(req({headers:{authorization:'Bearer tok1'}}),r);
  assert.equal(r.code,500);assert.match(r.body.error,/Could not start checkout/);
});
test('webhook: bad signature is rejected and changes nothing',async()=>{
  const b=pay('p1');const h=sign(b);h['webhook-signature']='v1,AAAA';
  const r=await send(b,h);assert.equal(r.code,400);
  assert.equal(globalThis.__db.tables.payments.length,0);assert.equal(days(),null);
});
test('webhook: payment adds 30 days and is recorded',async()=>{
  const r=await send(pay('p1'));assert.equal(r.code,200);
  assert.ok(Math.abs(days()-30)<.01,`got ${days()}`);
  assert.deepEqual(globalThis.__db.tables.payments.map(p=>[p.payment_id,p.user_id,p.amount]),[['p1','u1',14900]]);
});
test('webhook: a retried delivery of the same payment does not add days twice',async()=>{
  await send(pay('p1'),sign(pay('p1'),'m1'));const first=days();
  const r=await send(pay('p1'),sign(pay('p1'),'m2'));assert.equal(r.code,200);
  assert.ok(Math.abs(days()-first)<.001);assert.equal(globalThis.__db.tables.payments.length,1);
});
test('webhook: renewing early stacks; renewing after expiry restarts from today',async()=>{
  await send(pay('p1'));await send(pay('p2'));assert.ok(Math.abs(days()-60)<.01,`stack: ${days()}`);
  globalThis.__db.tables.profiles[0].access_until=new Date(Date.now()-5*864e5).toISOString();
  await send(pay('p3'));assert.ok(Math.abs(days()-30)<.01,`expired: ${days()}`);
});
test('webhook: falls back to customer email when metadata is missing',async()=>{
  const r=await send(pay('p1',{metadata:undefined}));assert.equal(r.code,200);assert.ok(Math.abs(days()-30)<.01);
});
test('webhook: unknown user, other events and failed payments change nothing',async()=>{
  let r=await send(pay('p1',{metadata:{user_id:'ghost'},customer:{email:'ghost@x.co'}}));assert.equal(r.code,200);
  assert.equal(globalThis.__db.tables.payments.length,0);
  const other=JSON.stringify({type:'payment.failed',data:{payment_id:'p9',metadata:{user_id:'u1'}}});
  r=await send(other);assert.equal(r.code,200);assert.equal(days(),null);assert.equal(globalThis.__db.tables.payments.length,0);
});
test('webhook: a database failure returns 500, and the retry grants access',async()=>{
  globalThis.__db.rpcFail=true;let r=await send(pay('p1'));assert.equal(r.code,500);assert.equal(days(),null);
  globalThis.__db.rpcFail=false;r=await send(pay('p1'));assert.equal(r.code,200);assert.ok(Math.abs(days()-30)<.01);
});
