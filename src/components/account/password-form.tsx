"use client";
import {useActionState,useEffect,useRef} from 'react';
import {changeAccountPassword} from '@/app/(fulfillment)/fulfillment/account/actions';
import type {AccountPasswordState} from '@/lib/auth/account-password';
const messages:Record<AccountPasswordState['status'],string>={idle:'',invalid:'Enter your current password, then matching new passwords of 12 to 128 characters.','signed-out':'Sign in again before changing your password.','current-password':'Your current password could not be verified. Check it and try again.','same-password':'Choose a new password that differs from your current password.',reauthenticate:'Sign out and sign back in, then try changing your password again.',uncertain:'The password change could not be verified. Try signing in with the new password before submitting another change.',saved:'Your password has been changed.'};
export function AccountPasswordForm(){
 const [state,action,pending]=useActionState<AccountPasswordState,FormData>(changeAccountPassword,{status:'idle'}),ref=useRef<HTMLFormElement>(null);
 useEffect(()=>{if(state.status==='saved')ref.current?.reset();},[state]);
 return <form ref={ref} action={action} aria-label="Change your password" className="mt-5 grid gap-4"><p className="text-sm text-slate-300">This changes only your own sign-in password. Enter your current password to verify the change.</p>
 {([['currentPassword','Current password','current-password'],['newPassword','New password','new-password'],['confirmPassword','Confirm new password','new-password']] as const).map(([name,label,complete])=><label key={name} className="grid gap-2 text-sm">{label}<input className="min-h-11 min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100" type="password" name={name} autoComplete={complete} required minLength={name==='currentPassword'?1:12} maxLength={name==='currentPassword'?1024:128} disabled={pending}/></label>)}
 <p className="text-xs text-slate-400">Use at least 12 characters for your new password.</p><button className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-5 font-semibold text-slate-950 disabled:opacity-50" disabled={pending}>{pending?'Changing password…':'Change password'}</button>
 {state.status!=='idle'?<p role={state.status==='saved'?'status':'alert'} className={state.status==='saved'?'text-emerald-200':'text-amber-200'}>{messages[state.status]}</p>:null}</form>;
}
