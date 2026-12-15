"use server";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {loginErrorPath} from '@/lib/auth/redirect';
import {parseSignInForm,signInReturnFromForm} from '@/lib/auth/login-input';
import {recordCompanyAuthHistory} from '@/lib/auth/company-history';
export async function signIn(form: FormData) {
  const input=parseSignInForm(form),next=signInReturnFromForm(form);
  if (!input) redirect(loginErrorPath('invalid',next));
  let failure:'invalid'|'unavailable'|'confirmation-required'|undefined;
  try {
    const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
    const { data, error } = await client.auth.signInWithPassword({ email:input.email,password:input.password });
    if (error) failure=error.code==='email_not_confirmed'?'confirmation-required':'invalid';
    else if(data?.user?.id)await recordCompanyAuthHistory(data.user.id,'sign_in');
  } catch {
    failure='unavailable';
  }
  // Framework redirects stay outside transport catches. Even a failed sign-in
  // must retain the sanitized portal/order return path, never credentials.
  if(failure)redirect(loginErrorPath(failure,next));
  redirect(next);
}
export async function signOut() {
  const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
  let verifiedActor:string|undefined;
  try{const {data,error}=await client.auth.getUser();if(!error)verifiedActor=data.user?.id;}catch{/* Sign-out still clears this device when identity lookup is unavailable. */}
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw new Error("Sign out could not be completed. Try again before leaving this device.");
  if(verifiedActor)await recordCompanyAuthHistory(verifiedActor,'sign_out');
  redirect("/login");
}
