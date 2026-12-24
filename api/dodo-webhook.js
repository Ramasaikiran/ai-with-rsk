import DodoPayments from 'dodopayments';
import {createClient} from '@supabase/supabase-js';
export const config={api:{bodyParser:false}};
const dodo=new DodoPayments({bearerToken:process.env.DODO_PAYMENTS_API_KEY,environment:process.env.DODO_ENV||'test_mode',webhookKey:process.env.DODO_WEBHOOK_SECRET});
const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_KEY);
const raw=req=>new Promise(r=>{let d='';req.on('data',c=>d+=c);req.on('end',()=>r(d))});
export default async function handler(req,res){
  const body=await raw(req);
  let ev;
  try{ev=dodo.webhooks.unwrap(body,{headers:{'webhook-id':req.headers['webhook-id'],'webhook-signature':req.headers['webhook-signature'],'webhook-timestamp':req.headers['webhook-timestamp']}})}
  catch(e){return res.status(400).end()}
  const d=ev.data;
  if(ev.type==='payment.succeeded'&&d?.payment_id){
    let uid=null;
    if(d.metadata?.user_id){const{data}=await sb.from('profiles').select('id').eq('id',d.metadata.user_id).maybeSingle();uid=data?.id}
    if(!uid&&d.customer?.email){const{data}=await sb.from('profiles').select('id').eq('email',d.customer.email).maybeSingle();uid=data?.id}
    if(!uid){console.error('Unmatched Dodo payment, needs manual review:',d.payment_id);return res.json({ok:true,unmatched:true})}
    if(uid){
      // The payment_id primary key makes webhook retries safe: a repeat insert fails and we skip.
      const{error}=await sb.from('payments').insert({payment_id:d.payment_id,user_id:uid,amount:d.total_amount});
      if(!error){
        const{data:p}=await sb.from('profiles').select('access_until').eq('id',uid).single();
        const base=p?.access_until&&new Date(p.access_until)>new Date()?new Date(p.access_until):new Date();
        base.setDate(base.getDate()+30);
        await sb.from('profiles').update({access_until:base.toISOString()}).eq('id',uid);
      }
    }
  }
  res.json({ok:true});
}
