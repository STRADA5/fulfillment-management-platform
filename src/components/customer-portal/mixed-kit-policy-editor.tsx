'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {saveMixedKitPolicyAction,inspectMixedKitPolicyAction} from '@/app/(reviewed-operations)/fulfillment/buyers/policy/actions';
import {mixedKitPolicyChoices,mixedKitPolicySaveForm,mixedKitPolicyLookupForm,mixedKitPolicyOriginalScope,checkedMixedKitPolicyDocument,pinMixedKitPolicyOriginal,type MixedKitStaffScope,type MixedKitPolicyScreenState} from '@/lib/customer-portal/mixed-kit-staff-screen-contracts';
import {MixedKitStaffWriteSchema,matchesMixedKitStaffWrite,type MixedKitStaffWrite} from '@/lib/customer-portal/mixed-kit-staff-write-contracts';
import {mixedKitStaffUrl} from '@/lib/customer-portal/mixed-kit-staff-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const button='min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40';
const secondary='min-h-12 rounded border border-slate-500 px-4 py-3 text-cyan-100 disabled:opacity-40';
type Frozen={input:MixedKitStaffWrite;form:FormData};
export function MixedKitPolicyEditor({scope,context,history}:{scope:MixedKitStaffScope;context:unknown;history:unknown}){
 const boundary=useRef({...scope}),seed=useRef(mixedKitPolicyChoices(scope,context,history)),mode=useRef<'reviewed'|'revoked'|null>(null);
 const frozen=useRef<Frozen|null>(null),saved=useRef<MixedKitPolicyScreenState['document']>(undefined),busy=useRef(false),active=useRef(true),op=useRef<'save'|'read'>('read');
 const reference=useRef(''),error=useRef(''),uncertain=useRef(false),checks=useRef([false,false,false]),[,redraw]=useState(0),ready=useFormReady();
 active.current=equalEvidence(scope,boundary.current);const incoming=mixedKitPolicyChoices(scope,context,history);
 const fresh=mode.current==='revoked'?!!seed.current.withdrawal&&equalEvidence(incoming.withdrawal,seed.current.withdrawal):seed.current.canReview&&incoming.canReview&&equalEvidence(incoming.context,seed.current.context)&&equalEvidence(incoming.history?.latest,seed.current.history?.latest);
 const [,dispatch,pending]=useActionState(async(previous:number)=>{
  try{const original=frozen.current;if(!active.current||!original)return previous+1;
   const s=mixedKitPolicyOriginalScope(original.input);
   if(op.current==='save'&&!pinMixedKitPolicyOriginal(s,window)){error.current='Original navigation could not be verified. Nothing was sent by this attempt; keep this same key and full review.';return previous+1;}
   const result=op.current==='save'?await saveMixedKitPolicyAction({},original.form):await inspectMixedKitPolicyAction({},mixedKitPolicyLookupForm(s));
   const document=checkedMixedKitPolicyDocument(result.document,s);
   if(active.current&&document&&matchesMixedKitStaffWrite(document,original.input)){saved.current=document;error.current='';uncertain.current=false;}
   else{uncertain.current=true;error.current='Original policy outcome is unverified. Keep this complete review and key; inspect or retry only that original. Do not create a replacement.';}
  }catch{uncertain.current=true;error.current='Original policy outcome is unverified. Keep the full original review and key; no replacement or current activation is inferred.';}
  finally{busy.current=false;}return previous+1;
 },0);
 const working=busy.current||pending,original=frozen.current;
 if(!active.current)return <p role="alert" className="text-amber-100">Business, account or sign-in changed. No policy controls are available in this boundary.</p>;
 const run=(operation:'save'|'read')=>{if(!ready||working||busy.current||!frozen.current||saved.current||!active.current)return;busy.current=true;op.current=operation;startTransition(()=>dispatch());};
 if(saved.current&&original)return <section role="status" className="grid gap-3 rounded-xl border border-emerald-500 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original policy operation verified</h2>
  <p>Saved {saved.current.event!.decision} event · version {saved.current.event!.policy_version}. Historical evidence only, not a current checkout eligibility guarantee.</p><p className="break-words">Reference: {original.input.decision==='reviewed'?original.input.review.reference:original.input.reference}</p>
  <p className="break-all text-xs">Original request {original.input.request_id}</p><a className="min-h-12 py-3 text-cyan-200 underline" href={mixedKitStaffUrl({client:scope.owner_tenant_id,account:scope.account_id,request:original.input.request_id})}>Read saved original policy evidence</a></section>;
 if(!original&&!mode.current)return <section aria-label="Deliberate policy controls" className="grid gap-3 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Quantity policy review</h2>
  <p>Choose an explicit current review or withdrawal. Viewing history never changes policy, prices, stock, access or payment.</p>
  {!seed.current.canReview&&!seed.current.withdrawal?<p role="alert" className="text-amber-100">Current policy controls are unavailable. Missing context or history is not permission to activate an account policy.</p>:<div className="flex flex-wrap gap-3">
   <button type="button" className={button} disabled={!ready||working||!incoming.canReview||!equalEvidence(incoming,seed.current)} onClick={()=>{if(!ready||busy.current||!incoming.canReview||!equalEvidence(incoming,seed.current))return;mode.current='reviewed';redraw(v=>v+1);}}>Start current policy review</button>
   <button type="button" className={secondary} disabled={!ready||working||!incoming.withdrawal||!equalEvidence(incoming.withdrawal,seed.current.withdrawal)} onClick={()=>{if(!ready||busy.current||!incoming.withdrawal||!equalEvidence(incoming.withdrawal,seed.current.withdrawal))return;mode.current='revoked';redraw(v=>v+1);}}>Review policy withdrawal</button>
  </div>}</section>;
 return <section aria-label="Exact policy operation" className="grid min-w-0 gap-4 rounded-xl border border-cyan-700 bg-slate-900 p-4 sm:p-6">
  <h2 className="text-xl font-semibold">{original?(uncertain.current?'Original policy outcome unverified':'Original policy review locked'):mode.current==='reviewed'?'Review one-kit account policy':'Review policy withdrawal'}</h2>
  <p className="break-all text-xs">Business {scope.owner_tenant_id}<br/>Account {scope.account_id}<br/>Staff {scope.actor_user_id}</p>
  {!fresh?<p role="alert" className="text-amber-100">Current context or head changed or is unavailable. No new review may be locked; an already locked original remains intact.</p>:null}
  {original?<><p className="break-all text-xs">Original request {original.input.request_id}</p><p className="break-words">Reference: {original.input.decision==='reviewed'?original.input.review.reference:original.input.reference}</p><p>{original.input.decision==='reviewed'?'One physical kit per order, approved sizes6/10/12 and products/strengths; further kits one at a time.':'Withdraw only the originally reviewed latest policy event.'}</p>
   <p className="text-amber-100">Reload opens original-key evidence only. It cannot reconstruct an unsaved full review or authorize a replacement.</p>
   <div className="flex flex-wrap gap-3"><button type="button" className={button} disabled={!ready||working} onClick={()=>run('save')}>{uncertain.current?'Retry original policy save':'Save original policy operation'}</button><button type="button" className={secondary} disabled={!ready||working} onClick={()=>run('read')}>Check original policy operation</button>
    <a className="min-h-12 py-3 text-cyan-200 underline" target="_blank" rel="noopener noreferrer" href={mixedKitStaffUrl({client:scope.owner_tenant_id,account:scope.account_id,request:original.input.request_id})}>Open original policy evidence in another tab</a></div></>:
   <form method="post" aria-label="Policy attestations" onSubmit={e=>e.preventDefault()} className="grid gap-4"><fieldset disabled={!ready||working||!fresh} className="grid min-w-0 gap-4">
    {mode.current==='reviewed'?<><p className="break-words">Source: {seed.current.context?.context.binding.dependencies.source_context.name}</p><p className="break-all text-xs">Source {seed.current.context?.context.binding.context.source_location_id}<br/>Account generation {seed.current.context?.context.binding.context.account_version}<br/>Source generation {seed.current.context?.context.binding.context.source_version}<br/>Previous policy {seed.current.context?.context.previous_policy_id??'None'} · version {seed.current.context?.context.previous_policy_version}</p><p>Minimum one physical kit per order across approved products, strengths and registered sizes6/10/12; additional kits one at a time. No Single eligibility, price rewrite or invented maximum.</p></>:
     <p className="break-all">Expected latest event {seed.current.withdrawal?.id} · version {seed.current.withdrawal?.policy_version}. This does not cancel orders, remove holds or clear history.</p>}
    <label className="grid gap-2">Review reference<input maxLength={120} value={reference.current} onChange={e=>{if(working||frozen.current||!fresh)return;reference.current=e.target.value;checks.current=[false,false,false];redraw(v=>v+1);}} className="min-h-12 w-full rounded border border-slate-500 bg-slate-950 px-3"/></label>
    {(mode.current==='reviewed'?['I checked this exact business, account and source.','I approve one physical kit minimum per order, sizes6/10/12, then increments of one.','Independent approved prices, stock, quality and authority remain required.']:['I reviewed withdrawal of this exact latest policy; no order, stock or payment change is authorized.']).map((label,n)=><label key={label} className="flex min-h-11 gap-3"><input type="checkbox" checked={checks.current[n]} onChange={e=>{if(working||frozen.current||!fresh)return;checks.current[n]=e.target.checked;redraw(v=>v+1);}}/>{label}</label>)}
   </fieldset><button type="button" className={button} disabled={!ready||working||!fresh||!reference.current||!(mode.current==='reviewed'?checks.current.every(Boolean):checks.current[0])} onClick={()=>{
    if(!ready||working||busy.current||!active.current||!fresh||frozen.current||!mode.current||!(mode.current==='reviewed'?checks.current.every(Boolean):checks.current[0]))return;
    try{const parsed=MixedKitStaffWriteSchema.safeParse({...boundary.current,request_id:crypto.randomUUID(),decision:mode.current,...(mode.current==='reviewed'?{context:structuredClone(seed.current.context!.context),review:{reference:reference.current,account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true}}:{expected_policy_id:seed.current.withdrawal!.id,reference:reference.current})});
     if(!parsed.success){error.current='Exact reference and reviewed context are required. No operation was locked or sent.';redraw(v=>v+1);return;}
     frozen.current={input:parsed.data,form:mixedKitPolicySaveForm(parsed.data)};if(!pinMixedKitPolicyOriginal(mixedKitPolicyOriginalScope(parsed.data),window))error.current='Original navigation could not be verified. Nothing was sent; keep this same key and full review.';
    }catch{error.current='Could not lock an original policy operation safely. No mutation was sent.';}redraw(v=>v+1);
   }}>Lock exact policy operation</button></form>}
  {error.current?<p role="alert" className="text-amber-100">{error.current}</p>:null}<p className="text-xs text-slate-300">Only a separate explicit save sends this operation. Independent immutable original proof is required; no payment or inventory action occurs here.</p>
 </section>;
}
