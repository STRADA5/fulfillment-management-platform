'use client';
import {useRef,useState} from 'react';
import {connectStaffMail} from '@/app/(fulfillment)/fulfillment/access/email/actions';
import type {MailConnectionState} from '@/lib/fulfillment-access/staff-mail-contracts';
import {WorkspaceText} from '@/components/localization/workspace-language';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3';
export function MailConnectionForm({sender,version}:{sender:string|null;version:number}){
 const [state,setState]=useState<MailConnectionState>({status:'idle'}),[pending,setPending]=useState(false),busy=useRef(false),password=useRef<HTMLInputElement>(null);
 return <form aria-label="Connect invitation email" className="grid min-w-0 gap-5" onSubmit={async e=>{
  e.preventDefault();if(busy.current)return;const f=new FormData(e.currentTarget);busy.current=true;setPending(true);
  try{setState(await connectStaffMail({sender:f.get('sender'),appPassword:f.get('appPassword'),version,request:crypto.randomUUID(),authorized:f.get('authorized')==='yes'}));}catch{setState({status:'uncertain'});}finally{if(password.current)password.current.value='';busy.current=false;setPending(false);}
 }}>
  <label className="grid gap-2 text-sm"><WorkspaceText text="Sending Gmail address"/><input className={field} name="sender" type="email" required maxLength={254} defaultValue={sender??'stradavitality@gmail.com'} disabled={pending||state.status==='saved'} autoComplete="email"/></label>
  <label className="grid gap-2 text-sm"><WorkspaceText text="Google app password"/><input ref={password} className={field} name="appPassword" type="password" required maxLength={32} autoComplete="new-password" disabled={pending||state.status==='saved'}/></label>
  <p className="text-sm text-slate-300">Use this mailbox’s 16-character Google app password. Google requires 2-Step Verification. <a className="text-cyan-200 underline" href="https://support.google.com/accounts/answer/185833" target="_blank" rel="noopener noreferrer">Google’s instructions</a>. Enter it only here; it is never shown again.</p>
  <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="authorized" value="yes" required disabled={pending||state.status==='saved'} className="mt-1"/><WorkspaceText text="I authorize this mailbox to send SolSeal staff invitations."/></label>
  {state.status==='saved'?<p role="status" className="text-emerald-200"><WorkspaceText text="Sender connected and verified."/> <a className="underline" href="/fulfillment/access/email"><WorkspaceText text="Refresh connection status"/></a>. <WorkspaceText text="New staff invitations can now send automatically."/></p>:<button className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50" disabled={pending}><WorkspaceText text={pending?'Verifying mailbox…':'Connect and verify sender'}/></button>}
  {state.status==='unavailable'?<p role="alert">The mailbox could not be verified. Check the email address and Google app password.</p>:state.status==='denied'?<p role="alert">Only a current Strada Fulfillment manager can connect the sender.</p>:state.status==='changed'?<p role="alert">Sender settings changed. Refresh before editing again.</p>:state.status==='invalid'?<p role="alert">Enter a valid email and app password, and authorize the connection.</p>:state.status==='uncertain'?<p role="alert">Connection save could not be confirmed. Refresh to check the saved sender before trying again.</p>:null}
 </form>;
}
