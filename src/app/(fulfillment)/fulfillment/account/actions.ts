"use server";
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {parseAccountPasswordForm,type AccountPasswordState} from '@/lib/auth/account-password';
export async function changeAccountPassword(_previous:AccountPasswordState,form:FormData):Promise<AccountPasswordState>{
 const input=parseAccountPasswordForm(form);if(!input)return {status:'invalid'};
 try{
  const client=await createSupabaseServerClient({cookieWriteMode:'required'});
  const current=await client.auth.getUser();if(current.error||!current.data.user)return {status:'signed-out'};
  if(!current.data.user.email)return {status:'reauthenticate'};
  const verified=await client.auth.signInWithPassword({email:current.data.user.email,password:input.current});
  if(verified.error)return {status:verified.error.code==='invalid_credentials'?'current-password':'uncertain'};
  if(verified.data.user?.id!==current.data.user.id)return {status:'uncertain'};
  // Never accept an account ID or email from the form.
  const changed=await client.auth.updateUser({password:input.next,current_password:input.current});
  if(changed.error){const code=changed.error.code;return {status:code==='same_password'?'same-password':code==='reauthentication_needed'||code==='reauthentication_not_valid'?'reauthenticate':code==='invalid_credentials'||code==='invalid_password'?'current-password':'uncertain'};}
  return {status:changed.data.user?.id===current.data.user.id?'saved':'uncertain'};
 }catch{return {status:'uncertain'};}
}
