"use client";
import {useRef,useState} from 'react';
import {connectInvitationGmail} from '@/app/(fulfillment)/fulfillment/access/email/google-actions';
import {WorkspaceInput,WorkspaceText} from '@/components/localization/workspace-language';
export function GoogleMailConnectionForm({sender,version}:{sender:string;version:number}){
 const [value,setValue]=useState(sender),[pending,setPending]=useState(false),[message,setMessage]=useState(''),busy=useRef(false);
 return <form className="grid gap-4" onSubmit={async event=>{
  event.preventDefault();if(busy.current)return;busy.current=true;setPending(true);setMessage('');
  try{const r=await connectInvitationGmail({sender:value,version});
   if(r.status==='redirect'){const url=new URL(r.url);if(url.protocol!=='https:'||url.origin!=='https://accounts.google.com')throw Error('Invalid authorization destination');window.location.assign(url.href);return;}
   setMessage(r.status==='invalid'?'Enter the Gmail address you want to send invitations from.':r.status==='denied'?'Only an authorized Strada Fulfillment manager can connect the sender.':r.status==='changed'?'The sender changed. Refresh before connecting.':'Google sender setup is unavailable. Your workspaces and invitations remain saved.');
  }catch{setMessage('Google sender setup is unavailable. Your workspaces and invitations remain saved.');}
  finally{busy.current=false;setPending(false);}
 }}>
  <p className="text-sm text-slate-300"><WorkspaceText text="Connect Gmail once. New workspace invitations will then send automatically."/></p>
  <label className="grid gap-2 text-sm"><WorkspaceText text="Sending Gmail address"/><WorkspaceInput type="email" name="sender" required maxLength={254} autoComplete="email" value={value} disabled={pending} onChange={event=>setValue(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3"/></label>
  <p className="text-xs text-slate-300"><WorkspaceText text="Sign in securely on Google's page and approve sending invitations. SolSeal never asks for your Gmail password."/></p>
  <button type="submit" disabled={pending} className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50"><WorkspaceText text={pending?'Opening Google...':'Connect Gmail'}/></button>
  {message?<p role="alert" className="text-sm text-amber-200">{message}</p>:null}
 </form>;
}
