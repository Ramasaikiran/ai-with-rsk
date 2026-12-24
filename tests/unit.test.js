// WHITE BOX: calls page functions directly and checks branches and boundaries.
import test from 'node:test';import assert from 'node:assert/strict';
import {loadPage,ev,doc} from './helpers.js';
const page=()=>loadPage({stored:'A'});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const M=(role,level,problem,slots,a,extra='')=>`{n:'x',role:'${role}',level:'${level}',problem:'${problem}',slots:${JSON.stringify(slots)},a:${a}${extra}}`;
const sc=(d,team)=>ev(d,`score([${team.join(',')}])`);

test('esc escapes HTML characters',()=>{
  assert.equal(ev(page(),`esc('<b a="x">&')`),'&lt;b a=&quot;x&quot;&gt;&amp;');
});
test('att: normal, zero, and attended > conducted',()=>{
  const d=page();
  assert.equal(ev(d,`S.attended=['a','b','c','d'];S.conducted=6;JSON.stringify(att())`),'{"A":4,"C":6,"p":67}');
  assert.equal(ev(d,`S.attended=[];S.conducted=0;att().p`),0);
  assert.equal(ev(d,`S.attended=['a','b','c'];S.conducted=2;att().p`),100);
});
test('act: unpaid, locked, open, attended tag',()=>{
  const d=page();const s=h=>`['d','t','T',Date.now()+${h}*H,'x1']`;
  assert.match(ev(d,`S.paid=false;act(${s(1)})`),/Subscribe/);
  assert.match(ev(d,`S.paid=true;S.attended=[];act(${s(30)})`),/Link opens in 6h/);
  assert.match(ev(d,`act(${s(24.5)})`),/Link opens in/);
  assert.match(ev(d,`act(${s(23.9)})`),/Join session/);
  assert.match(ev(d,`S.attended=['x1'];act(${s(1)})`),/Attended/);
});
test('join: 24h gate and 15-minute attendance rule',()=>{
  const d=page();
  const run=h=>{ev(d,`S.paid=true;S.attended=[];S.sessions=[['d','t','T',Date.now()+(${h})*H,'x1']];join('x1')`);return JSON.parse(ev(d,'JSON.stringify(S.attended)'))};
  assert.deepEqual(run(30),[],'30h: link must stay locked');
  assert.match(doc(d).querySelector('.toast').textContent,/24 hours/);
  assert.deepEqual(run(20),[],'20h: link opens but no attendance yet');
  assert.deepEqual(run(15.5/60),[],'15.5 min before: not counted');
  assert.deepEqual(run(14.5/60),['x1'],'14.5 min before: counted');
  assert.deepEqual(run(-0.5),['x1'],'30 min after start: counted');
});
test('score: weights, partial credit, penalty',()=>{
  const d=page();
  const A=M('Frontend','Beginner','P',['WE'],100),B=M('Backend','Intermediate','P',['WE'],100),C=M('Product','Advanced','P',['WE'],100);
  near(sc(d,[A,B,C]),100);
  near(sc(d,[A,B,M('Product','Advanced','Q',['WE'],100)]),87.5);           // two share a problem
  near(sc(d,[A,B,M('Product','Advanced','P',['WM'],100)]),85);               // no common slot
  near(sc(d,[M('Frontend','Beginner','P',['WE'],100),M('Frontend','Beginner','P',['WE'],100),M('Frontend','Beginner','P',['WE'],100)]),100*(40/3+25+15+0+10)/100);
  const N=(n,role,level,extra='')=>`{n:'${n}',role:'${role}',level:'${level}',problem:'P',slots:['WE'],a:100${extra}}`;
  near(sc(d,[N('a','Frontend','Beginner'),N('b','Backend','Intermediate'),N('c','Product','Advanced',",prev:['a']")]),85); // one repeat pair: -15
  near(sc(d,[N('a','Frontend','Beginner'),N('b','Backend','Intermediate',",prev:['a']"),N('c','Product','Advanced',",prev:['a']")]),70); // two pairs: -30
  ev(d,`W.role=100;W.problem=0;W.slots=0;W.level=0;W.commit=0`);
  near(sc(d,[A,B,C]),100);near(sc(d,[A,A,A]),100/3);
});
test('why: reports skills, shared problem, common slot',()=>{
  const d=page();
  const w=JSON.parse(ev(d,`JSON.stringify(why([${M('Frontend','Beginner','P',['WE'],80)},${M('Backend','Advanced','P',['WE'],60)},${M('Product','Advanced','Q',['WM'],100)}]))`));
  assert.match(w[0],/Frontend, Backend, Product/);assert.match(w[1],/2 picked/);assert.match(w[2],/No common time slot/);assert.match(w[3],/80%/);
});
const adminPage=()=>{const d=page();ev(d,`S.user='T';S.admin=true;location.hash='admin';draw()`);return d};
const seed=(d,N)=>ev(d,`S.members=Array.from({length:${N}},(_,i)=>({n:'m'+i,role:ROLES[i%4],level:LEVELS[i%3],problem:'P'+(i%2),slots:[SLOTS[i%2]],a:60+(i%5)*8,active:true}));S.teams=null;runMatch()`);
test('runMatch: team sizes stay 3 or 4, everyone placed once or waitlisted',()=>{
  const want={3:[3],4:[4],5:[4],6:[3,3],7:[3,4],8:[4,4],9:[3,3,3],10:[3,3,4],11:[3,4,4],12:[3,3,3,3]};
  for(const N of Object.keys(want)){
    const d=adminPage();seed(d,N);
    const sizes=JSON.parse(ev(d,`JSON.stringify(S.teams.map(t=>t.m.length).sort())`));
    assert.deepEqual(sizes,want[N],`N=${N}`);
    const placed=JSON.parse(ev(d,`JSON.stringify(S.teams.flatMap(t=>t.m.map(m=>m.n)))`));
    assert.equal(new Set(placed).size,placed.length,'no duplicates');
    assert.equal(placed.length+ev(d,'S.waitlist.length'),+N,'placed + waitlist = eligible');
  }
});
test('runMatch: eligibility rules',()=>{
  const d=adminPage();
  ev(d,`const b={role:'Frontend',level:'Beginner',problem:'P',slots:['WE'],active:true};
   S.members=[{...b,n:'ok1',a:80},{...b,n:'ok2',a:80},{...b,n:'ok3',a:80},{...b,n:'edge',a:50},{...b,n:'inactive',a:90,active:false},{...b,n:'low',a:49},{...b,n:'norole',a:90,role:undefined}];runMatch()`);
  const names=JSON.parse(ev(d,`JSON.stringify(S.teams.flatMap(t=>t.m.map(m=>m.n)).sort())`));
  assert.deepEqual(names,['edge','ok1','ok2','ok3']);
});
test('runMatch: 49% attendance is excluded, 50% is included (boundary)',()=>{
  const d=adminPage();
  const run=a=>{ev(d,`const b={role:'Frontend',level:'Beginner',problem:'P',slots:['WE'],active:true};
   S.members=[{...b,n:'k1',a:80},{...b,n:'k2',a:80},{...b,n:'k3',a:80},{...b,n:'edge',a:${a}}];S.teams=null;runMatch()`);
   return JSON.parse(ev(d,`JSON.stringify(S.teams.flatMap(t=>t.m.map(m=>m.n)).sort())`))};
  assert.deepEqual(run(49),['k1','k2','k3']);
  assert.deepEqual(run(50),['edge','k1','k2','k3']);
});
test('runMatch: fewer than 3 eligible shows message and makes no teams',()=>{
  const d=adminPage();seed(d,2);
  assert.equal(ev(d,'S.teams'),null);assert.match(doc(d).querySelector('.toast').textContent,/at least 3/);
});
test('runMatch: deterministic and never worse than the starting split',()=>{
  const d=adminPage();seed(d,10);
  const a=ev(d,`JSON.stringify(S.teams.map(t=>t.m.map(m=>m.n)))`);
  const init=ev(d,`(()=>{const all=S.members.filter(m=>m.active&&m.a>=MINATT&&m.role).sort((x,y)=>y.a-x.a),n=Math.floor(all.length/3),T=Array.from({length:n},()=>[]);all.slice(0,4*n).forEach((m,i)=>T[i%n].push(m));return T.reduce((s,t)=>s+score(t),0)})()`);
  const fin=ev(d,`S.teams.reduce((s,t)=>s+score(t.m),0)`);
  assert.ok(fin>=init-1e-9,`final ${fin} < initial ${init}`);
  seed(d,10);assert.equal(ev(d,`JSON.stringify(S.teams.map(t=>t.m.map(m=>m.n)))`),a);
});
// A/B unit tests
test('pickVariant: stored wins, forced beats stored, random splits at 0.5',()=>{
  const d=page(),p=(...a)=>ev(d,`pickVariant(${a.map(x=>JSON.stringify(x)).join(',')})`);
  assert.equal(p('A',.9),'A');assert.equal(p('B',.1),'B');
  assert.equal(p(null,.49),'A');assert.equal(p(null,.5),'B');
  assert.equal(p('X',.2),'A');assert.equal(p('A',.1,'B'),'B');assert.equal(p(null,.1,'Z'),'A');
});
test('pickVariant: 50/50 split over 20,000 seeded visitors',()=>{
  const d=page();
  const a=ev(d,`(()=>{let s=12345,c=0;const r=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296};for(let i=0;i<20000;i++)if(pickVariant(null,r())==='A')c++;return c})()`);
  assert.ok(a>9600&&a<10400,`A got ${a} of 20000`);
});
test('A/B: each variant renders its own headline and nothing else changes',()=>{
  const d=page();
  const A=ev(d,`S.ab='A';home()`),B=ev(d,`S.ab='B';home()`);
  assert.ok(A.includes('Ship your first AI app in 30 days.')&&!A.includes('meet your co-founder in 30 days'));
  assert.ok(B.includes('Build an AI app and meet your co-founder in 30 days.')&&!B.includes('Ship your first AI app'));
  assert.equal(A.replace('Ship your first AI app in 30 days.','H'),B.replace('Build an AI app and meet your co-founder in 30 days.','H'));
});
test('track: every event carries the variant',()=>{
  const d=loadPage({stored:'B'});
  ev(d,`pay('hero')`);
  const dl=JSON.parse(ev(d,'JSON.stringify(window.dataLayer)'));
  assert.ok(dl.length>=2&&dl.every(e=>e.variant==='B'));
  assert.deepEqual(dl.map(e=>e.event).slice(0,2),['exp_view','cta_hero']);
});
