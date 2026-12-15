import 'server-only';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {requireSupabasePublicConfig} from '@/lib/supabase/env';
import {z} from 'zod';
// Called only after the Auth provider confirms a successful operation. No browser
// actor, timestamp, event kind or company is accepted as an authority claim.
export async function recordCompanyAuthHistory(actor:unknown,event:'sign_in'|'sign_out'){
 if(!z.uuid().safeParse(actor).success)return false;
 try{
  const secret=process.env.SUPABASE_SECRET_KEY;if(!secret)return false;
  const {url}=requireSupabasePublicConfig();let valid=secret.startsWith('sb_secret_');
  if(!valid)try{const p=secret.split('.'),v=JSON.parse(Buffer.from(p[1]??'','base64url').toString());valid=p.length===3&&v.role==='service_role'&&(!v.ref||new URL(url).hostname===v.ref+'.supabase.co');}catch{}
  if(!valid)return false;
  const service=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(1500)})}}),request=randomUUID();
  for(let attempt=0;attempt<2;attempt++){
   const {error}=await service.rpc('record_company_auth_history',{p_actor:actor,p_event:event,p_request:request});if(!error)return true;
  }
 }catch{/* Authentication must remain usable if the separate audit transport fails. */}
 console.warn('Company authentication history could not be recorded.');return false;
}
