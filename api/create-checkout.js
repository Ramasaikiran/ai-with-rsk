import DodoPayments from 'dodopayments';
import {createClient} from '@supabase/supabase-js';
const dodo=new DodoPayments({bearerToken:process.env.DODO_PAYMENTS_API_KEY,environment:process.env.DODO_ENV||'test_mode'});
const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_KEY);
export default async function handler(req,res){
  if(req.method!=='POST')return res.status(405).end();
  const token=(req.headers.authorization||'').replace('Bearer ','');
  const{data:{user},error}=await sb.auth.getUser(token);
  if(error||!user)return res.status(401).json({error:'Log in first'});
  try{
    const{data:p}=await sb.from('profiles').select('full_name').eq('id',user.id).single();
    const s=await dodo.checkoutSessions.create({
      product_cart:[{product_id:process.env.DODO_PRODUCT_ID,quantity:1}],
      customer:{email:user.email,name:p?.full_name||user.email},
      return_url:process.env.SITE_URL+'/',
      metadata:{user_id:user.id}
    });
    res.json({url:s.checkout_url});
  }catch(e){res.status(500).json({error:'Could not start checkout'})}
}
