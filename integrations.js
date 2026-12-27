// Fill these three values. The anon key and keys are safe in the browser.
const SUPABASE_URL='https://azzfxkakjnegfsvclslc.supabase.co',SUPABASE_ANON='sb_publishable_w6mMQ89P3GwAJV73XTd-Fg_OCUosCOh';
const hp=new URLSearchParams(location.hash.slice(1)),qp=new URLSearchParams(location.search);
const fromEmail=hp.has('access_token'),linkError=hp.get('error_description')||qp.get('error_description'),tokenHash=qp.get('token_hash');
const sb=supabase.createClient(SUPABASE_URL,SUPABASE_ANON);
let uid=null;
const unesc=s=>String(s).replace(/&(lt|gt|quot|amp);/g,(m,k)=>({lt:'<',gt:'>',quot:'"',amp:'&'})[k]);
async function getProfile(u){const{data}=await sb.from('profiles').select('full_name,role,access_until,created_at').eq('id',u.id).single();return data}
const fmt=x=>{const d=new Date(x.starts_at);return [d.toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'}),d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}),esc(x.title),d.getTime(),x.id]};
let joined=0;
async function loadData(){
  const{data:ss}=await sb.from('sessions').select('*').order('starts_at');
  const{data:at}=await sb.from('attendance').select('session_id').eq('user_id',uid);
  const now=Date.now();
  S.sessions=(ss||[]).filter(x=>new Date(x.ends_at)>now).map(fmt);
  const done=(ss||[]).filter(x=>new Date(x.ends_at)<=now),held=t=>done.filter(x=>new Date(x.ends_at)>new Date(t||0));
  S.conducted=held(joined).length;
  S.attended=(at||[]).map(a=>a.session_id);
  const{data:bd}=await sb.rpc('board');
  S.problems=(bd||[]).map(p=>({id:p.id,t:esc(p.title),by:esc(p.author),v:p.votes-(p.mine?1:0),m:p.mine?1:0}));
  const last=done.filter(x=>S.attended.includes(x.id)).pop();
  const{data:fb}=last?await sb.from('feedback').select('rating').eq('session_id',last.id).eq('user_id',uid).maybeSingle():{data:null};
  S.rate=fb?fb.rating:0;S.last=last?last.id:null;
  const m=new Date().toISOString().slice(0,7);S.used=(ss||[]).filter(x=>x.starts_at.startsWith(m)&&S.attended.includes(x.id)).length;
  const{data:pf}=await sb.from('member_prefs').select('*').eq('user_id',uid).maybeSingle();
  S.prefs=pf?{role:pf.role,level:pf.level,problem:esc(pf.problem||''),slots:pf.slots}:{};
  const{data:t}=await sb.rpc('my_team');
  S.published=t&&t.length?[{m:t.map(m=>({n:esc(m.name||'Member'),role:esc(m.role||''),me:esc(m.name)===S.user}))}]:null;
  if(S.admin){
    const[{data:pr},{data:ar},{data:mp},{data:tm},{data:py}]=await Promise.all([sb.from('profiles').select('id,full_name,access_until,created_at').eq('role','member'),sb.from('attendance').select('user_id'),sb.from('member_prefs').select('*'),sb.from('team_members').select('team_id,user_id'),sb.from('payments').select('user_id,amount,created_at').order('created_at',{ascending:false})]);
    const g={};(tm||[]).forEach(x=>(g[x.team_id]=g[x.team_id]||[]).push(x.user_id));
    const x=v=>v?esc(v):undefined;
    S.members=(pr||[]).map(p=>{const q=(mp||[]).find(y=>y.user_id===p.id)||{},c=(ar||[]).filter(y=>y.user_id===p.id).length,h=held(p.created_at).length;
      return{id:p.id,n:esc(p.full_name||'Member'),role:x(q.role),level:x(q.level),problem:x(q.problem),slots:q.slots?[esc(q.slots)]:[],c,held:h,a:h?Math.min(100,Math.round(c/h*100)):100,active:!!p.access_until&&new Date(p.access_until)>new Date(),
        prev:Object.values(g).filter(a=>a.includes(p.id)).flat().filter(i=>i!==p.id)}});
    S.payments=(py||[]).map(p=>({...p,name:(S.members.find(m=>m.id===p.user_id)||{}).n||'Member'}));
  }
}
async function loadSession(s){if(!s)return;uid=s.user.id;const p=await getProfile(s.user);joined=p?.created_at;
  S.user=esc(p?.full_name||s.user.email.split('@')[0]);S.paid=!!p?.access_until&&new Date(p.access_until)>new Date();S.until=p?.access_until?fmtD(p.access_until):'';S.admin=p?.role==='admin';
  await loadData();draw();
  try{const at=+localStorage.getItem('sl_intent');localStorage.removeItem('sl_intent');if(at&&Date.now()-at<36e5&&!S.paid)pay('resume')}catch(e){}}
function newPassword(){$('#modal').innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-label="New password"><div class="card"><h3>Set a new password</h3><label for="npw">New password</label><input id="npw" type="password" autocomplete="new-password"><button class="btn" id="sv" style="width:100%">Save password</button></div></div>';
  $('#sv').onclick=async()=>{const password=$('#npw').value;if(!strong(password)){toast(PWMSG);return}
    const{error}=await sb.auth.updateUser({password});if(error){toast(error.message);return}$('#modal').innerHTML='';toast('Password saved');go('dashboard')}}
sb.auth.onAuthStateChange(e=>{if(e==='PASSWORD_RECOVERY')setTimeout(newPassword,0)});
sb.auth.getSession().then(async({data})=>{await loadSession(data.session);if(data.session&&S.next){go(S.next);S.next=null}else if(fromEmail&&data.session)go('dashboard')});
// Expired or already used link: say so and show how to get a new one.
if(linkError){history.replaceState(null,'',location.pathname+'#register');draw();$('#err').textContent='That link expired or was already used. Try logging in. If that fails, create the account again for a new link.'}
// Token is spent only on click, so email scanners cannot use it up.
if(tokenHash){const type=qp.get('type')||'email';
  $('#modal').innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-label="Confirm email"><div class="card"><h3>'+(type==='recovery'?'Reset your password':'Confirm your email')+'</h3><p class="mut">One click to continue.</p><button class="btn" id="cf" style="width:100%">Continue</button></div></div>';
  $('#cf').onclick=async()=>{$('#cf').disabled=true;const{data,error}=await sb.auth.verifyOtp({token_hash:tokenHash,type});
    $('#modal').innerHTML='';history.replaceState(null,'',location.pathname);
    if(error){go('login');toast('Link expired. Request a new one.');return}
    await loadSession(data.session);go('dashboard');if(type==='recovery')newPassword()}}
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
 async prefs(p){const{error}=await sb.from('member_prefs').upsert({user_id:uid,...p,problem:p.problem&&unesc(p.problem)});if(error)toast('Profile not saved. Try again.')},
 async publish(T){const cohort=new Date().toISOString().slice(0,7);
  for(const t of T){const{data:tm,error}=await sb.from('teams').insert({cohort,score:t.s,why:t.why.map(unesc)}).select().single();
   const r=error?{error}:await sb.from('team_members').insert(t.m.filter(m=>m.id).map(m=>({team_id:tm.id,user_id:m.id})));
   if(r.error){toast('Publish failed. Try again.');return}}},
 async vote(id,on){const q=sb.from('problem_votes');const{error}=on?await q.insert({problem_id:id}):await q.delete().eq('problem_id',id).eq('user_id',uid);if(error){toast('Vote not saved');await loadData();draw()}},
 async post(title){const{error}=await sb.from('problems').insert({title});if(error){toast(S.paid?'Use 10 to 200 characters':'Join to post problems');return}toast('Problem posted');await loadData();draw()},
 async rate(rating){if(!S.last){toast('Attend a session first');return}const{error}=await sb.from('feedback').upsert({session_id:S.last,user_id:uid,rating});if(error){toast('Feedback not saved');return}S.rate=rating;toast('Feedback saved');draw()},
 async addSession(t,s,mins,url){const{error}=await sb.rpc('add_session',{t,s,mins,url});if(error){toast('Session not added');return}toast('Session added');await loadData();draw()},
 async forgot(email){const{error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/'});if(error)throw error.message},
 async pay(){
  toast('Opening checkout…');
  try{const{data:{session}}=await sb.auth.getSession();
   if(!session){S.user=null;go('login');toast('Log in again to pay');return}
   const r=await fetch('/api/create-checkout',{method:'POST',headers:{Authorization:'Bearer '+session.access_token}});
   const j=await r.json().catch(()=>({}));
   if(!r.ok||!j.url){toast(j.error||'Payments are unavailable right now ('+r.status+')');return}
   location.href=j.url}
  catch(e){toast('Could not reach checkout. Try again.')}},
 async out(){await sb.auth.signOut()}
};
