'use client';
import { ConfirmationRequired } from "@/components/fulfillment-access/confirmation-required";
import { InvitationConfirmationForm } from "@/components/fulfillment-access/invitation-confirmation-form";
import Link from 'next/link';
import {useActionState} from 'react';
import {registerInvitedStaff,type StaffRegistrationResult} from './actions';
export function RegisterInvitedStaff({invitation,signIn}:{invitation:string;signIn:string}){
 const [state,submit,pending]=useActionState(registerInvitedStaff,{status:'idle'} as StaffRegistrationResult);
  if (state.status === "check-email" || state.status === "unavailable") return <ConfirmationRequired invitation={invitation} kind="staff" uncertain={state.status === "unavailable"} />;
 return <><Link href={signIn} className="mt-6 inline-flex min-h-12 items-center text-cyan-200 underline">I already have an account - sign in</Link><form action={submit} className="mt-8 grid gap-5"><h2 className="text-xl font-semibold">New team account</h2><input type="hidden" name="invitation" value={invitation}/><label className="grid gap-2">Invited email<input name="email" type="email" required maxLength={254} autoComplete="email" className="min-h-12 rounded-lg border border-slate-600 bg-slate-950 px-3"/></label><label className="grid gap-2">Choose a password<input name="password" type="password" required minLength={12} maxLength={1024} autoComplete="new-password" className="min-h-12 rounded-lg border border-slate-600 bg-slate-950 px-3"/></label>{state.status==='invalid'?<p role="alert">Enter your invited email and a password of at least 12 characters.</p>:null}<button disabled={pending} className="min-h-12 rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950">{pending?'Submitting…':'Create my sign-in account'}</button></form><InvitationConfirmationForm invitation={invitation} kind="staff" /></>;
}
