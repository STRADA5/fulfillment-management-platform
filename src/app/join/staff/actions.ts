'use server';
import {z} from 'zod';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {applicationOrigin} from '@/lib/auth/origin';
export type StaffRegistrationResult={status:'idle'|'invalid'|'unavailable'|'check-email'};
export async function registerInvitedStaff(_:StaffRegistrationResult,form:FormData):Promise<StaffRegistrationResult>{
 const names=['invitation','email','password'];
 if([...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1))return{status:'invalid'};
 const input=z.strictObject({invitation:z.uuid(),email:z.email().max(254).transform(s=>s.toLowerCase()),password:z.string().min(12).max(1024)}).safeParse(Object.fromEntries(names.map(k=>[k,form.get(k)])));
 if(!input.success)return{status:'invalid'};
 try{
  const client=await createSupabaseServerClient({cookieWriteMode:'required'}),eligible=await client.rpc('staff_invitation_signup_eligible',{p_invitation:input.data.invitation,p_email:input.data.email});
  if(eligible.error||eligible.data!==true)return{status:'unavailable'};
  const callback=new URL('/auth/callback',applicationOrigin());callback.searchParams.set('next','/fulfillment/invitations');
  const result=await client.auth.signUp({email:input.data.email,password:input.data.password,options:{emailRedirectTo:callback.toString()}});
  return{status:result.error?'unavailable':'check-email'};
 }catch{return{status:'unavailable'};}
}
