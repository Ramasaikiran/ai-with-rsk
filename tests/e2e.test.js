// BLACK BOX: drives the page only through buttons, inputs and visible text.
import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadPage,ev,doc,text,btn,clickText,val,wait} from './helpers.js';

test('landing: content rules',()=>{
  const d=loadPage({stored:'A'}),t=text(d);
  assert.match(doc(d).querySelector('h1').textContent,/Ship your first AI app in 30 days/);
  assert.match(t,/No autopay/);
  assert.doesNotMatch(t,/free trial|try one session free/i);
  assert.doesNotMatch(t,/Razorpay|\/month|auto-renew/i);
  assert.ok([...doc(d).querySelectorAll('button')].filter(b=>/^Join/.test(b.textContent.trim())).length>=6,'at least 6 Join buttons');
  assert.doesNotMatch(t,/scam checker|udhaar|ledger/i);
});
test('landing: SEO markup is valid',()=>{
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const ld=JSON.parse(html.match(/ld\+json">(.*?)<\/script>/s)[1]);
  const types=ld['@graph'].map(x=>x['@type']);
  assert.deepEqual(types,['Organization','Course','FAQPage']);
  assert.equal(ld['@graph'][1].offers.price,'149');
  const d=loadPage(),md=doc(d).querySelector('meta[name=description]').content;
  assert.ok(md.length>=80&&md.length<=170,`description length ${md.length}`);
  assert.ok(doc(d).querySelector('link[rel=canonical]'));assert.ok(doc(d).querySelector('meta[property="og:title"]'));
  assert.match(doc(d).title,/₹149/);
});
test('logged-out Join goes to login, then resumes to checkout; full pay flow',async()=>{
  const d=loadPage({stored:'A'});
  clickText(d,'Join for ₹149');await wait(30);
  assert.equal(d.window.location.hash,'#register');assert.match(text(d),/Step 1 of 2/);
  val(d,'#nm','Test User');val(d,'#em','bad');val(d,'#pw','Longenough1!');
  clickText(d,'Continue to payment');assert.match(text(d),/valid email/);
  val(d,'#em','t@x.co');val(d,'#pw','short');clickText(d,'Continue to payment');assert.match(text(d),/8\+ characters/);
  val(d,'#pw','Longenough1!');clickText(d,'Continue to payment');await wait(700);
  assert.equal(d.window.location.hash,'#dashboard');
  assert.ok(btn(d,'Pay ₹149'),'checkout opens after login');
  assert.match(text(d),/No autopay/);
  clickText(d,'Pay ₹149');await wait(50);
  assert.match(text(d),/Access until/);assert.ok(!btn(d,'Cancel membership'));
});
test('gating: unpaid member sees only the paywall',async()=>{
  const d=loadPage({stored:'A'});
  ev(d,`signin('Guest');S.admin=false;draw()`);await wait(20);
  assert.match(text(d),/unlock your dashboard/);assert.ok(btn(d,'Unlock for ₹149'));
  assert.ok(!btn(d,'Admin'));assert.ok([...doc(d).querySelectorAll('.tab')].every(b=>b.disabled));
  assert.doesNotMatch(text(d),/Next session|Problem board\b.*Post|meet\.google/);
});
test('paid: link opens only inside 24h, join logs attendance',async()=>{
  const d=loadPage({stored:'A'});
  ev(d,`signin('Pay User');paid()`);await wait(20);
  assert.match(text(d),/67%/);assert.match(text(d),/4 attended of 6/);
  clickText(d,'Sessions');
  assert.equal([...doc(d).querySelectorAll('button')].filter(b=>b.textContent.includes('Join session')).length,1,'only the first session is open');
  assert.match(text(d),/Link opens in/);
  clickText(d,'Join session');await wait(20);
  clickText(d,'Overview');assert.match(text(d),/83%/);assert.match(text(d),/5 attended of 6/);
});
test('problem board: votes toggle and HTML is not executed',async()=>{
  const d=loadPage({stored:'A'});ev(d,`signin('Pay User');paid()`);await wait(20);
  clickText(d,'Problems');
  const before=text(d).match(/▲ (\d+)/)[1];clickText(d,'▲');
  assert.equal(+text(d).match(/▲ (\d+)/)[1],+before+1);clickText(d,'▲');
  assert.equal(+text(d).match(/▲ (\d+)/)[1],+before);
  val(d,'#np','<img src=x onerror=alert(1)>');clickText(d,'Post problem');
  assert.equal(doc(d).querySelectorAll('img').length,0);assert.match(text(d),/<img src=x/);
});
test('team flow: member profile, admin matching, publish, member sees team',async()=>{
  const d=loadPage({stored:'A'});ev(d,`signin('Pay User');paid()`);await wait(20);
  clickText(d,'Circle');clickText(d,'Save profile');
  ev(d,`go('admin')`);await wait(30);
  clickText(d,'Run matching');
  assert.match(text(d),/Team 3/);assert.match(text(d),/Match \d+\/100/);
  clickText(d,'Publish teams');
  ev(d,`go('dashboard')`);await wait(30);clickText(d,'Circle');
  assert.match(text(d),/You/);
});
test('admin: hidden for non-admins',async()=>{
  const d=loadPage({stored:'A'});ev(d,`signin('Pay User');S.admin=false;draw()`);await wait(20);
  ev(d,`go('admin')`);await wait(30);
  assert.equal(d.window.location.hash,'#dashboard');assert.doesNotMatch(text(d),/Admin panel/);
});
test('A/B black box: forced variant, stored variant, event stream',async()=>{
  const b=loadPage({search:'?ab=B'});assert.match(doc(b).querySelector('h1').textContent,/meet your co-founder/);
  assert.equal(ev(b,`localStorage.getItem('sl_ab')`),'B');
  const s=loadPage({stored:'B'});assert.match(doc(s).querySelector('h1').textContent,/meet your co-founder/);
  const a=loadPage({stored:'B',search:'?ab=A'});assert.match(doc(a).querySelector('h1').textContent,/Ship your first/);
  clickText(a,'Join ₹149');
  const ev1=JSON.parse(ev(a,'JSON.stringify(window.dataLayer)'));
  assert.ok(ev1.some(e=>e.event==='cta_header'&&e.variant==='A'));
});
test('signup: password rule, no navbar, direct admin link, paid CTAs',async()=>{
  const d=loadPage({stored:'A'});ev(d,`go('register')`);await wait(30);
  assert.ok(doc(d).querySelector('header').hidden);
  val(d,'#nm','A');val(d,'#em','a@x.co');
  for(const p of ['Short1!','alllower1!','NoSpecial11']){val(d,'#pw',p);clickText(d,'Create account');assert.match(text(d),/capital letter/,p)}
  ev(d,`go('admin')`);await wait(30);assert.equal(ev(d,'S.next'),'admin');
  ev(d,`signin('Boss')`);await wait(30);assert.equal(d.window.location.hash,'#admin');assert.ok(!doc(d).querySelector('header').hidden);
  ev(d,`S.paid=true;go('home')`);await wait(30);assert.ok(btn(d,'Open dashboard'));assert.ok(!btn(d,'Join for ₹149'));
});
test('admin login offers no signup; normal login does',async()=>{
  const d=loadPage({stored:'A'});ev(d,`go('admin')`);await wait(60);
  assert.match(text(d),/Admin log in/);assert.ok(!btn(d,'Create account'));
  clickText(d,'Back to ShipLab');await wait(30);clickText(d,'Log in');await wait(30);
  assert.ok(btn(d,'Create account'));assert.doesNotMatch(text(d),/Admin log in/);
});
