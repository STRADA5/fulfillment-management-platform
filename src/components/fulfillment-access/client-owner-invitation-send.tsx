'use client';
import {useEffect,useRef,useState} from 'react';
import {sendSavedClientOwnerInvitation,checkClientOwnerInvitationDelivery} from '@/app/(fulfillment)/fulfillment/clients/mail-actions';
import {StaffMailInput,StaffMailSummary,type MailSummary} from '@/lib/fulfillment-access/staff-mail-contracts';
import type {z} from 'zod';
import {WorkspaceText} from '@/components/localization/workspace-language';
const labels:Record<MailSummary['state'],string>={not_sent:'No automatic email send recorded',sending:'Sending or awaiting confirmation',sent:'Email sent',failed:'Email failed — ready to retry',unconfirmed:'Email result unconfirmed',setup_required:'Automatic email needs a connected sender',rate_limited:'Please wait before sending another invitation',denied:'Invitation sending access is unavailable',changed:'Invitation changed or is busy — refresh to review it'};
export function ClientOwnerInvitationSend({invitation,version,actor,initial,canConnect,label}:{invitation:string;version:number;actor:string;initial:MailSummary;canConnect:boolean;label:string}){
 const [state,setState]=useState(initial),[pending,setPending]=useState(false),[original,setOriginal]=useState<z.infer<typeof StaffMailInput>|null>(null),[ready,setReady]=useState(false),[ack,setAck]=useState(false),busy=useRef(false),key=`client-owner-email:${actor}:${invitation}:${version}`;
 useEffect(()=>{try{const raw=localStorage.getItem(key);if(raw){const p=StaffMailInput.parse(JSON.parse(raw));if(p.invitation!==invitation||p.version!==version)throw Error();setOriginal(p);}setReady(true);}catch{setReady(false);}},[key,invitation,version]);
 async function run(checkOnly=false){
  if(busy.current||!ready)return;busy.current=true;setPending(true);
  try{
   if(checkOnly){const result=StaffMailSummary.parse(await checkClientOwnerInvitationDelivery(invitation));setState(result);if(['sent','failed','not_sent','setup_required','denied','changed'].includes(result.state)){try{localStorage.removeItem(key);}catch{}setOriginal(null);setAck(false);}return;}
   const input=original??{invitation,version,request:crypto.randomUUID(),resend:state.state==='sent'||ack,unconfirmedAck:ack};
   try{localStorage.setItem(key,JSON.stringify(input));}catch{setReady(false);return;}setOriginal(input);
   const result=StaffMailSummary.parse(await sendSavedClientOwnerInvitation(input));setState(result);
   if(['sent','failed','setup_required','denied','changed','rate_limited'].includes(result.state)){try{localStorage.removeItem(key);}catch{/* A retained original request safely rechecks its receipt after reload. */}setOriginal(null);setAck(false);}
  }catch{setState({state:'unconfirmed'});}finally{busy.current=false;setPending(false);}
 }
 const unknown=state.state==='unconfirmed',blocked=['denied','changed'].includes(state.state);
 return <div role="group" aria-label={label} className="mt-3 grid gap-3 rounded-lg border border-slate-600 p-3"><p role="status" className="text-sm"><WorkspaceText text={labels[state.state]}/></p>
 {!ready?<p role="alert" className="text-xs text-amber-200">Enable browser storage and refresh to recover email requests safely.</p>:null}
 {state.state==='setup_required'?<p className="text-xs text-slate-300">{canConnect?<a className="text-cyan-200 underline" href="/fulfillment/access/email"><WorkspaceText text="Connect the invitation sender"/></a>:<WorkspaceText text="Ask Strada Fulfillment to connect the invitation sender."/>}</p>:null}
 {unknown?<><p className="text-xs text-slate-300">Check delivery first. A lost reply can mean the email was already accepted.</p><button type="button" className="min-h-11 justify-self-start rounded-lg border border-slate-500 px-3" disabled={pending||!ready} onClick={()=>run(true)}>Check delivery</button><label className="flex min-h-11 items-start gap-2 text-xs"><input type="checkbox" checked={ack} disabled={pending} className="mt-1" onChange={e=>{setAck(e.target.checked);if(e.target.checked){setOriginal(null);try{localStorage.removeItem(key);}catch{setReady(false);}}}}/>I checked with the invitee and want to send another email even if the earlier one arrived.</label></>:null}
 {!blocked&&state.state!=='setup_required'&&(!unknown||ack||original)?<button type="button" className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" disabled={pending||!ready} onClick={()=>run()}><WorkspaceText text={pending?'Checking…':original?'Check or finish original email':state.state==='sent'?'Resend invitation':'Send invitation'}/></button>:null}
 {state.state==='sending'?<button type="button" className="min-h-11 justify-self-start text-cyan-200 underline" disabled={pending||!ready} onClick={()=>run(true)}>Check delivery</button>:null}
 </div>;
}
