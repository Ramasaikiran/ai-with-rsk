// Fill these three values. The anon key and keys are safe in the browser.
const SUPABASE_URL='https://azzfxkakjnegfsvclslc.supabase.co',SUPABASE_ANON='sb_publishable_w6mMQ89P3GwAJV73XTd-Fg_OCUosCOh';
const hp=new URLSearchParams(location.hash.slice(1)),qp=new URLSearchParams(location.search);
const fromEmail=hp.has('access_token'),linkError=hp.get('error_description')||qp.get('error_description'),tokenHash=qp.get('token_hash');
const sb=supabase.createClient(SUPABASE_URL,SUPABASE_ANON);
let uid=null;
async function getProfile(u){const{data}=await sb.from('profiles').select('full_name,role,access_until').eq('id',u.id).single();return data}
const fmt=x=>{const d=new Date(x.starts_at);return [d.toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'}),d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}),esc(x.title),d.getTime(),x.id]};
async function loadData(){
  const{data:ss}=await sb.from('sessions').select('*').order('starts_at');
  const{data:at}=await sb.from('attendance').select('session_id').eq('user_id',uid);
  const now=Date.now();
  S.sessions=(ss||[]).filter(x=>new Date(x.ends_at)>now).map(fmt);
  S.conducted=(ss||[]).filter(x=>new Date(x.ends_at)<=now).length;
  S.attended=(at||[]).map(a=>a.session_id);
  const m=new Date().toISOString().slice(0,7);S.used=(ss||[]).filter(x=>x.starts_at.startsWith(m)&&S.attended.includes(x.id)).length;
  const{data:pf}=await sb.from('member_prefs').select('*').eq('user_id',uid).maybeSingle();
  S.prefs=pf?{role:pf.role,level:pf.level,problem:pf.problem,slots:pf.slots}:{};
  const{data:t}=await sb.rpc('my_team');
  S.published=t&&t.length?[{m:t.map(m=>({n:esc(m.name||'Member'),role:m.role||'',me:esc(m.name)===S.user}))}]:null;
  if(S.admin){
    const[{data:pr},{data:ar},{data:mp},{data:tm}]=await Promise.all([sb.from('profiles').select('id,full_name,access_until').eq('role','member'),sb.from('attendance').select('user_id'),sb.from('member_prefs').select('*'),sb.from('team_members').select('team_id,user_id')]);
    const g={};(tm||[]).forEach(x=>(g[x.team_id]=g[x.team_id]||[]).push(x.user_id));
    S.members=pr.map(p=>{const q=mp.find(x=>x.user_id===p.id)||{},c=ar.filter(x=>x.user_id===p.id).length;
      return{id:p.id,n:esc(p.full_name||'Member'),role:q.role,level:q.level,problem:q.problem,slots:q.slots?[q.slots]:[],c,a:S.conducted?Math.round(c/S.conducted*100):0,active:!!p.access_until&&new Date(p.access_until)>new Date(),
        prev:Object.values(g).filter(a=>a.includes(p.id)).flat().filter(i=>i!==p.id)}});
  }
}
async function loadSession(s){if(!s)return;uid=s.user.id;const p=await getProfile(s.user);
  S.user=esc(p?.full_name||s.user.email.split('@')[0]);S.paid=!!p?.access_until&&new Date(p.access_until)>new Date();S.until=p?.access_until?fmtD(p.access_until):'';S.admin=p?.role==='admin';
  await loadData();draw();
  try{if(sessionStorage.getItem('sl_intent')&&!S.paid){sessionStorage.removeItem('sl_intent');pay('resume')}}catch(e){}}
sb.auth.getSession().then(async({data})=>{await loadSession(data.session);if(fromEmail&&data.session)go('dashboard')});
// Expired or already used link: say so and show how to get a new one.
if(linkError){history.replaceState(null,'',location.pathname+'#login');S.mode='register';draw();$('#err').textContent='That link expired or was already used. Try logging in. If that fails, create the account again for a new link.'}
// Token is spent only on click, so email scanners cannot use it up.
if(tokenHash){const type=qp.get('type')||'email';
  $('#modal').innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-label="Confirm email"><div class="card"><h3>Confirm your email</h3><p class="mut">One click to finish signing up.</p><button class="btn" id="cf" style="width:100%">Confirm my email</button></div></div>';
  $('#cf').onclick=async()=>{$('#cf').disabled=true;const{data,error}=await sb.auth.verifyOtp({token_hash:tokenHash,type});
    $('#modal').innerHTML='';history.replaceState(null,'',location.pathname);
    if(error){go('login');toast('Link expired. Sign up again for a new one.');return}
    await loadSession(data.session);go('dashboard')}}
// Dodo sends the member back to SITE_URL with ?status=... after checkout. The webhook activates access, so poll briefly.
if(/status=(succeeded|active)/.test(location.search)){history.replaceState(null,'',location.pathname+'#dashboard');toast('Payment received. Activating your access…');let n=0;const iv=setInterval(async()=>{const{data}=await sb.auth.getSession();await loadSession(data.session);if(S.paid){track('paid');clearInterval(iv)}else if(++n>8)clearInterval(iv)},2500)}
else if(/status=failed/.test(location.search)){history.replaceState(null,'',location.pathname);toast('Payment did not go through. Try again.')}
window.SL={
 async email(mode,email,password,name){
  const r=mode==='register'?await sb.auth.signUp({email,password,options:{data:{full_name:name},emailRedirectTo:location.origin+'/'}}):await sb.auth.signInWithPassword({email,password});
  if(r.error)throw r.error.message;
  if(!r.data.session)throw 'Check your email to confirm your account, then log in.';
  await loadSession(r.data.session);
  return{name:S.user,admin:S.admin}},
 async join(id){
  const{data,error}=await sb.rpc('join_session',{sid:id});
  if(error){toast(error.message.includes('Link')?'Link opens 24 hours before the session':'Could not join. Check your subscription.');return}
  window.open(data,'_blank','noopener');await loadData();draw()},
 async prefs(p){await sb.from('member_prefs').upsert({user_id:uid,...p})},
 async publish(T){const cohort=new Date().toISOString().slice(0,7);
  for(const t of T){const{data:tm}=await sb.from('teams').insert({cohort,score:t.s,why:t.why}).select().single();
   await sb.from('team_members').insert(t.m.filter(m=>m.id).map(m=>({team_id:tm.id,user_id:m.id})))}},
 async pay(){
  const{data:{session}}=await sb.auth.getSession();
  const r=await fetch('/api/create-checkout',{method:'POST',headers:{Authorization:'Bearer '+session.access_token}});
  const j=await r.json();if(!r.ok){toast(j.error||'Could not start checkout');return}
  location.href=j.url},
 async out(){await sb.auth.signOut()}
};
