'use client';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {applyStradaClientControl,recoverStradaClientControl} from '@/app/(fulfillment)/fulfillment/access/client-control-actions';
import {ClientControlInput,ClientControlRecovery,type ControlState,type ControlRecovery} from '@/lib/fulfillment-access/client-control-contracts';
import {clientControlIntent} from '@/lib/fulfillment-access/client-control-intent';
const labels={pause_workspace:'Pause workspace access',restore_workspace:'Restore workspace access',pause_fulfillment:'Pause fulfillment',restore_fulfillment:'Restore fulfillment'} as const;
const money=(text:string)=>/^\d{1,8}(?:\.\d{1,2})?$/.test(text)?Math.round(Number(text)*100):NaN;
export function ClientControlForm({initial,actor}:{initial:ControlState;actor:string}){
 const router=useRouter(),[operation,setOperation]=useState<keyof typeof labels|' ' >(' '),[reason,setReason]=useState(''),[reference,setReference]=useState(''),[amount,setAmount]=useState(''),[paid,setPaid]=useState(''),[through,setThrough]=useState(''),[confirmed,setConfirmed]=useState(false),[reviewed,setReviewed]=useState(false),[reviewedRevision,setReviewedRevision]=useState(''),[ready,setReady]=useState(false),[pending,setPending]=useState(false),[message,setMessage]=useState(''),[original,setOriginal]=useState<ControlRecovery|null>(null),busy=useRef(false),epoch=useRef(0);
 const identity=`${actor}:${initial.relationship_id}`,revision=JSON.stringify([initial.versions,initial.workspace_paused,initial.fulfillment_paused,initial.fulfillment_status,initial.relationship_status]),current=useRef(identity);current.current=identity;
 const key=`strada-client-control:${identity}`,restoring=operation.startsWith('restore_');
 useEffect(()=>{const generation=++epoch.current;busy.current=false;setPending(false);setReady(false);setOriginal(null);setReviewed(false);setOperation(' ');
  try{const raw=localStorage.getItem(key);if(raw){const v=ClientControlRecovery.parse(JSON.parse(raw));if(v.relationship!==initial.relationship_id)throw Error();setOriginal(v);}setReady(true);}catch{if(generation===epoch.current)setMessage('Browser storage is unavailable or the saved request needs review. No new change will be sent.');}
  return()=>{epoch.current++;};
 },[key,initial.relationship_id]);
 useEffect(()=>{if(!busy.current){setReviewed(false);setOperation(' ');}},[revision]);
 async function run(recovery=false){
  if(busy.current||!ready||(!recovery&&original))return;busy.current=true;setPending(true);setMessage('');const generation=epoch.current,expectedIdentity=identity;
  const active=()=>current.current===expectedIdentity&&epoch.current===generation;
  try{
   let saved=original,result;
   if(recovery){if(!saved)return;result=await recoverStradaClientControl(saved);}
   else{
    if(!reviewed||reviewedRevision!==revision){setMessage('Review and confirm this company change first.');return;}
    let paidAt='';if(restoring){const d=new Date(paid);if(!Number.isNaN(d.valueOf()))paidAt=d.toISOString();}
    const parsed=ClientControlInput.safeParse({relationship:initial.relationship_id,expected:initial.versions,operation,reason,request:crypto.randomUUID(),verification:restoring?{source:'manual_membership_payment_verification',confirmed,reference,amount_cents:money(amount),currency:'USD',paid_at:paidAt,period_end:through}:null});
    if(!parsed.success){setMessage(restoring?'Enter the reason, payment reference, USD amount, payment date and membership end date, and confirm that payment was verified.':'Choose a change and enter a reason of at least three characters.');return;}
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(clientControlIntent(parsed.data)));if(!active())return;
    saved={relationship:initial.relationship_id,request:parsed.data.request,operation:parsed.data.operation,fingerprint:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')};
    localStorage.setItem(key,JSON.stringify(saved));if(localStorage.getItem(key)!==JSON.stringify(saved))throw Error('Request could not be stored');if(!active())return;setOriginal(saved);
    result=await applyStradaClientControl(parsed.data);
   }
   if(!active())return;
   if(result.status==='uncertain'){setMessage('The result is not confirmed. Check the original change below before making another change.');return;}
   if(result.status==='saved'||result.status==='not_applied'||result.status==='invalid'||result.status==='denied'||result.status==='changed'){
    localStorage.removeItem(key);if(localStorage.getItem(key)!==null)throw Error('Request remains saved');setOriginal(null);
   }
   if(result.status==='saved'){setMessage('Company access change saved. History and existing transactions are preserved.');setReviewed(false);setReason('');setReference('');setAmount('');setPaid('');setThrough('');setConfirmed(false);setOperation(' ');router.refresh();}
   else setMessage(result.status==='not_applied'?'The original change was not applied and cannot arrive late. Review the current company state before submitting a new change.':result.status==='denied'?'Strada Fulfillment manager access is required.':result.status==='changed'?'The company state changed or is busy. Refresh and review it before submitting.':'The change was rejected. Check the reason and payment verification details.');
  }catch{if(active())setMessage('The result is not confirmed. Refresh and check the original change before making another change.');}
  finally{if(active()){busy.current=false;setPending(false);}}
 }
 const canEdit=initial.relationship_status==='active'&&ready&&!pending&&!original;
 return <section className="mt-4 grid min-w-0 gap-3 rounded-lg border border-slate-600 bg-slate-950 p-4 text-slate-100" aria-label={`Access controls for ${initial.company}`}>
  <h3 className="font-semibold">Company access and fulfillment</h3>
  <p className="text-sm">Workspace access: {initial.workspace_paused?'Paused':'Available'} · Fulfillment: {initial.fulfillment_paused?'Paused':initial.fulfillment_status==='enabled'?'Enabled':'Not enabled'}</p>
  <p className="text-xs text-slate-300">These are separate controls. Pausing access does not change ownership, delete history or charge a payment.</p>
  {initial.relationship_status!=='active'?<p className="text-sm">This relationship is {initial.relationship_status.replaceAll('_',' ')}. Its existing records are retained.</p>:null}
  {!ready?<p role="alert" className="text-sm text-amber-200">Browser storage must be available to safely recover a change after a lost response.</p>:null}
  {original?<div className="grid gap-2"><p className="text-sm">A previous {labels[original.operation].toLowerCase()} request needs confirmation.</p><button type="button" disabled={!ready||pending} onClick={()=>run(true)} className="min-h-11 justify-self-start rounded-lg border border-cyan-300 px-3">Check original change</button></div>:null}
  {initial.relationship_status==='active'&&!original?<form className="grid min-w-0 gap-3" onSubmit={e=>{e.preventDefault();void run();}}>
   <label className="grid gap-1 text-sm">Change<select disabled={!canEdit} value={operation} onChange={e=>{setOperation(e.target.value as typeof operation);setReviewed(false);setConfirmed(false);}} className="min-h-11 min-w-0 w-full rounded-lg border border-slate-500 bg-slate-900 px-2"><option value=" ">Choose a change</option><option value={initial.workspace_paused?'restore_workspace':'pause_workspace'}>{initial.workspace_paused?'Restore workspace access':'Pause workspace access'}</option>{initial.fulfillment_paused&&initial.fulfillment_status==='disabled'?<option value="restore_fulfillment">Restore fulfillment</option>:initial.fulfillment_status==='enabled'?<option value="pause_fulfillment">Pause fulfillment</option>:null}</select></label>
   <label className="grid gap-1 text-sm">Reason<textarea required minLength={3} maxLength={500} disabled={!canEdit} value={reason} onChange={e=>{setReason(e.target.value);setReviewed(false);}} className="min-h-20 w-full rounded-lg border border-slate-500 bg-slate-900 p-2"/></label>
   {restoring?<fieldset disabled={!canEdit} className="grid min-w-0 gap-3 rounded-lg border border-slate-600 p-3"><legend className="px-1 text-sm">Verified membership payment</legend>
    <label className="grid gap-1 text-sm">Payment reference<input required maxLength={200} value={reference} onChange={e=>{setReference(e.target.value);setReviewed(false);}} className="min-h-11 w-full rounded border border-slate-500 bg-slate-900 px-2"/></label>
    <label className="grid gap-1 text-sm">Amount paid (USD)<input required inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);setReviewed(false);}} className="min-h-11 w-full rounded border border-slate-500 bg-slate-900 px-2"/></label>
    <label className="grid min-w-0 gap-1 text-sm">Payment date and time<input required type="datetime-local" value={paid} onChange={e=>{setPaid(e.target.value);setReviewed(false);}} className="min-h-11 min-w-0 w-full rounded border border-slate-500 bg-slate-900 px-2"/></label>
    <label className="grid min-w-0 gap-1 text-sm">Membership paid through<input required type="date" value={through} onChange={e=>{setThrough(e.target.value);setReviewed(false);}} className="min-h-11 min-w-0 w-full rounded border border-slate-500 bg-slate-900 px-2"/></label>
    <label className="flex min-h-11 items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setReviewed(false);}}/>I verified this payment. This records verification only; it does not charge the client or create a processor transaction.</label>
   </fieldset>:null}
   <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" disabled={!canEdit||operation===' '} checked={reviewed&&reviewedRevision===revision} onChange={e=>{setReviewed(e.target.checked);setReviewedRevision(revision);}}/>I reviewed {initial.company} and want to {operation===' '?'apply this change':labels[operation].toLowerCase()}.</label>
   <button type="submit" disabled={!canEdit||!reviewed||reviewedRevision!==revision||operation===' '} className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-50">{pending?'Saving...':'Apply reviewed change'}</button>
  </form>:null}
  {message?<p role="status" className="text-sm text-amber-100">{message}</p>:null}
 </section>;
}
