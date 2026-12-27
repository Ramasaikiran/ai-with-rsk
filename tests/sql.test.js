// INTEGRATION: runs supabase.sql on a real Postgres (PGlite) with a stand-in for Supabase auth.
import test,{before} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const U={m:'00000000-0000-0000-0000-00000000000a',m2:'00000000-0000-0000-0000-00000000000b',x:'00000000-0000-0000-0000-00000000000c',adm:'00000000-0000-0000-0000-00000000000d',exp:'00000000-0000-0000-0000-00000000000e'};
const as=async(u)=>{await db.exec('reset role');await db.exec(`select set_config('request.jwt.claim.sub','${u}',false);set role authenticated`)};
const root=()=>db.exec('reset role');
const fails=async(p,re)=>{try{await p;}catch(e){assert.match(String(e.message),re);return}assert.fail('expected an error')};
const sess=async(id,startH,endH,url)=>{await root();
  await db.query(`insert into sessions(id,title,starts_at,ends_at) values($1,'T',now()+($2||' hours')::interval,now()+($3||' hours')::interval)`,[id,String(startH),String(endH)]);
  await db.query(`insert into session_links values($1,$2)`,[id,url])};
before(async()=>{
  await db.exec(`create schema auth;create table auth.users(id uuid primary key default gen_random_uuid(),email text,raw_user_meta_data jsonb default '{}'::jsonb);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create role authenticated nologin;create role anon nologin;create role service_role nologin;`);
  await db.exec(fs.readFileSync(new URL('../supabase.sql',import.meta.url),'utf8'));
  await db.exec(`grant usage on schema public to authenticated;grant select,insert,update,delete on all tables in schema public to authenticated;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
  const v2=fs.readFileSync(new URL('../supabase-v2.sql',import.meta.url),'utf8');await db.exec(v2);await db.exec(v2);
  for(const [k,id] of Object.entries(U))await db.query(`insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)`,[id,k+'@x.co',JSON.stringify(k==='m'?{full_name:'Mia'}:{})]);
  await db.query(`update profiles set access_until=now()+interval '10 days' where id in ($1,$2)`,[U.m,U.m2]);
  await db.query(`update profiles set access_until=now()-interval '1 day' where id=$1`,[U.exp]);
  await db.query(`update profiles set role='admin' where id=$1`,[U.adm]);
});
test('signup trigger creates a profile with email and name',async()=>{
  const r=await db.query(`select email,full_name,role from profiles where id=$1`,[U.m]);
  assert.deepEqual(r.rows[0],{email:'m@x.co',full_name:'Mia',role:'member'});
  assert.equal((await db.query(`select full_name from profiles where id=$1`,[U.x])).rows[0].full_name,'x');
});
test('join_session: denied without a paid, unexpired plan',async()=>{
  await sess('10000000-0000-0000-0000-000000000001',0.1,1.5,'https://meet.test/a');
  await as(U.x);await fails(db.query(`select join_session('10000000-0000-0000-0000-000000000001')`),/Subscription required/);
  await as(U.exp);await fails(db.query(`select join_session('10000000-0000-0000-0000-000000000001')`),/Subscription required/);
});
test('join_session: 24-hour window, 15-minute attendance rule, idempotent, closes at end',async()=>{
  const S1='20000000-0000-0000-0000-000000000001',S2='20000000-0000-0000-0000-000000000002',S3='20000000-0000-0000-0000-000000000003',S4='20000000-0000-0000-0000-000000000004',S5='20000000-0000-0000-0000-000000000005';
  await sess(S1,25,26.5,'https://meet.test/far');await sess(S2,23,24.5,'https://meet.test/near');await sess(S3,0.1,1.5,'https://meet.test/now');await sess(S4,-3,-1.5,'https://meet.test/over');await sess(S5,0.5,2,'https://meet.test/half');
  await as(U.m);
  await fails(db.query(`select join_session($1)`,[S1]),/Link not open/);
  assert.equal((await db.query(`select join_session($1) as u`,[S2])).rows[0].u,'https://meet.test/near');
  assert.equal((await db.query(`select count(*)::int c from attendance where session_id=$1`,[S2])).rows[0].c,0,'23h before: link opens, no attendance');
  assert.equal((await db.query(`select join_session($1) as u`,[S3])).rows[0].u,'https://meet.test/now');
  await db.query(`select join_session($1)`,[S3]);
  assert.equal((await db.query(`select count(*)::int c from attendance where session_id=$1`,[S3])).rows[0].c,1,'6 min before: counted once');
  assert.equal((await db.query(`select join_session($1) as u`,[S5])).rows[0].u,'https://meet.test/half');
  assert.equal((await db.query(`select count(*)::int c from attendance where session_id=$1`,[S5])).rows[0].c,0,'30 min before: link opens, attendance not counted yet');
  await fails(db.query(`select join_session($1)`,[S4]),/Link not open/);
});
test('RLS: members never read links, others\' data, or forge attendance and roles',async()=>{
  await as(U.m);
  assert.equal((await db.query(`select count(*)::int c from session_links`)).rows[0].c,0);
  assert.ok((await db.query(`select count(*)::int c from sessions`)).rows[0].c>0,'sessions list is readable');
  assert.deepEqual((await db.query(`select id from profiles`)).rows.map(r=>r.id),[U.m]);
  await fails(db.query(`insert into attendance(session_id,user_id) values('20000000-0000-0000-0000-000000000001',$1)`,[U.m]),/row-level security/);
  await db.query(`update profiles set role='admin',access_until=now()+interval '999 days' where id=$1`,[U.m]);
  await root();const p=(await db.query(`select role,access_until<now()+interval '20 days' as ok from profiles where id=$1`,[U.m])).rows[0];
  assert.equal(p.role,'member');assert.equal(p.ok,true,'a member cannot extend their own access');
  await as(U.m);await db.query(`insert into member_prefs(user_id,role) values($1,'Backend')`,[U.m]);
  await fails(db.query(`insert into member_prefs(user_id,role) values($1,'Backend')`,[U.m2]),/row-level security/);
});
test('RLS: admin reads everything and can manage sessions',async()=>{
  await as(U.adm);
  assert.ok((await db.query(`select count(*)::int c from profiles`)).rows[0].c>=5);
  assert.ok((await db.query(`select count(*)::int c from attendance`)).rows[0].c>=1);
  assert.ok((await db.query(`select count(*)::int c from session_links`)).rows[0].c>=1);
  await db.query(`insert into sessions(title,starts_at,ends_at) values('Admin made',now(),now())`);
});
test('my_team returns teammates only',async()=>{
  await root();const t=(await db.query(`insert into teams(cohort,score) values('2027-01',90) returning id`)).rows[0].id;
  await db.query(`insert into team_members values($1,$2),($1,$3)`,[t,U.m,U.m2]);await db.query(`insert into member_prefs(user_id,role) values($1,'Product')`,[U.m2]);
  await as(U.m);const r=(await db.query(`select name from my_team() order by name`)).rows.map(x=>x.name);
  assert.equal(r.length,2);assert.ok(r.includes('Mia'));
  await as(U.x);assert.equal((await db.query(`select * from my_team()`)).rows.length,0);
});
test('payments table: unique payment id, own-row reads',async()=>{
  await root();await db.query(`insert into payments values('pay_1',$1,14900)`,[U.m]);
  await fails(db.query(`insert into payments values('pay_1',$1,14900)`,[U.m]),/duplicate key/);
  await as(U.m);assert.equal((await db.query(`select count(*)::int c from payments`)).rows[0].c,1);
  await as(U.m2);assert.equal((await db.query(`select count(*)::int c from payments`)).rows[0].c,0);
});
test('v2: payments are atomic, server-only and idempotent',async()=>{
  await as(U.x);await fails(db.query(`select apply_payment('h',$1,1)`,[U.x]),/permission denied/);
  await root();assert.equal((await db.query(`select apply_payment('v2p',$1,14900) r`,[U.x])).rows[0].r,true);
  assert.equal((await db.query(`select apply_payment('v2p',$1,14900) r`,[U.x])).rows[0].r,false);
  assert.ok((await db.query(`select access_until between now()+interval '29 days' and now()+interval '31 days' ok from profiles where id=$1`,[U.x])).rows[0].ok);
});
test('v2: board, votes, posting, prefs and sessions are guarded',async()=>{
  await as(U.exp);await fails(db.query(`insert into problems(title) values('Expired member posting')`),/row-level security/);
  await as(U.m);await db.query(`insert into problems(title) values('Late client payments hurt')`);
  const id=(await db.query(`select id from board()`)).rows[0].id;
  await db.query(`insert into problem_votes(problem_id) values($1)`,[id]);
  const b=(await db.query(`select * from board()`)).rows[0];assert.deepEqual([b.author,b.votes,b.mine],['Mia',1,true]);
  await fails(db.query(`update member_prefs set role='<img src=x>' where user_id=$1`,[U.m]),/prefs_values/);
  await fails(db.query(`select add_session('x',now(),60,'https://a.b')`),/Admins only/);
  await as(U.adm);await db.query(`select add_session('New',now(),60,'https://meet.test/z')`);
});
test('free accounts read no sessions or problems',async()=>{
  await as(U.exp);
  for(const q of ['select * from sessions','select * from problems','select * from board()'])assert.equal((await db.query(q)).rows.length,0,q);
  await as(U.m);assert.ok((await db.query('select * from sessions')).rows.length>0);
});
