'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {closePackingRequestAction} from '@/lib/fulfillment-inventory/packing-key-closure-actions';
import {parsePackingKeyClosureQuery,parsePackingKeyClosureForm,verifiedPackingKeyClosure,packingKeyClosureUrl,packingKeyClosureWarning,type PackingKeyClosureQuery,type PackingKeyClosure,type PackingKeyClosureState} from '@/lib/fulfillment-inventory/packing-key-closure-contracts';
import {packingReviewRecoveryUrl} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg border border-amber-500 px-4 py-2 text-amber-200 disabled:opacity-50';
export function PackingKeyClosureForm({scope:incoming,closure,canClose,registered,unavailable}:{scope:PackingKeyClosureQuery;closure:PackingKeyClosure|null;canClose:boolean;registered:boolean;unavailable:boolean}){
 const [original]=useState(()=>{const scope=parsePackingKeyClosureQuery(incoming),closed=scope?verifiedPackingKeyClosure(closure,scope):null;
  const denied=unavailable||closure!==null&&!closed;return {scope,closed,registered,unavailable:denied,canClose:!!scope&&canClose&&!registered&&!denied&&!closed};});
 const [reason,setReason]=useState(''),[checked,setChecked]=useState(false),[limits,setLimits]=useState(false),[review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false),scope=original.scope;
 const sameScope=(q:PackingKeyClosureQuery)=>scope&&q.client===scope.client&&q.order===scope.order&&q.request===scope.request&&q.reviewer===scope.reviewer;
 const [state,action,pending]=useActionState(async():Promise<PackingKeyClosureState>=>{
  const unknown={uncertain:true as const,error:'Request closure outcome unverified. The original request and reason stay locked. Retry only this closure or read evidence; do not create another scan.'};
  try{const form=prepared.current,q=parsePackingKeyClosureForm(form);if(!q||!form||!sameScope(q))return unknown;
   const result=await closePackingRequestAction({},form),closed=verifiedPackingKeyClosure(result.closed,q,q.reason);return closed?{closed}:unknown;
  }catch{return unknown;}finally{busy.current=false;}
 },{});
 const ready=useFormReady();if(!scope)return <p role="alert" className="text-amber-200">Original request scope is invalid. No key was closed.</p>;
 const path=packingKeyClosureUrl(scope),reviewPath=packingReviewRecoveryUrl(scope),closed=state.closed??original.closed;
 if(closed)return <section role="status" aria-label="Original packing request closed" className="rounded-xl border border-amber-500 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original request key closed — not packed</h2>
  <p className="mt-3 break-words">Recorded reason: {closed.reason}</p><p className="mt-3 break-all text-sm">Original request {closed.request_id}<br/>Closure {closed.id}<br/>Closure audit {closed.audit_id}<br/><time dateTime={closed.recorded_at}>{closed.recorded_at}</time></p>
  <p className="mt-3 text-sm">This certificate fences only the original unused key against later registration or packing. It does not cancel the order, release reservations, move stock, waive payment or establish what happened to the physical package. It creates no replacement key.</p>
  <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={path}>Read original closure certificate</a>
 </section>;
 if(!original.canClose)return <section aria-label="Original request closure unavailable" className="rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original request evidence</h2>
  <p className="mt-3">{original.unavailable?'Original closure/review evidence is unavailable under the current login or warehouse authority.':original.registered?'A registered review already exists. Recover that original review instead of closing an unregistered key.':'No closure control is available for this original request.'}</p>
  <p className="mt-3 text-sm text-amber-200">{packingKeyClosureWarning}</p><p className="mt-3 break-all text-sm">Original request {scope.request}</p><a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={reviewPath}>Read original review evidence</a>
 </section>;
 return <form method="post" aria-label="Close original packing request key" className="grid min-w-0 gap-5 rounded-xl border border-amber-500 bg-slate-900 p-5" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current)return;
  const form=new FormData(event.currentTarget),q=parsePackingKeyClosureForm(form);if(!q||!sameScope(q)){setError('Keep the original request unchanged, enter a clean reason without surrounding spaces or line breaks and check both limits.');return;}
  prepared.current=form;setReason(q.reason);setError('');setReview(true);
 }}>
  <h2 className="text-xl font-semibold">Deliberately close this unused request key</h2>
  <p className="text-sm text-amber-200">Missing history does not prove a request failed: registration or packing may still arrive. The server will refuse closure if a review, packing event or used request already exists. This closes only a known original key; never guess one.</p>
  <p className="break-all text-sm">Original request {scope.request}<br/>Original reviewer {scope.reviewer}</p>
  {Object.entries(scope).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
  <fieldset hidden={review} disabled={!ready||review||pending||state.uncertain} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Reason and closure limits</legend>
   <label className="grid gap-1 text-sm">Closure reason<input className={field} name="reason" value={reason} onChange={e=>{setReason(e.target.value);setError('');}} maxLength={120} required autoComplete="off"/></label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="originalKeyChecked" value="yes" checked={checked} onChange={e=>setChecked(e.target.checked)}/>I checked this exact original business, order, request key and reviewer</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="noPackingClaimChecked" value="yes" checked={limits} onChange={e=>setLimits(e.target.checked)}/>I understand closure is not packed stock, an order cancellation, a stock/payment release or permission to replace a physical package</label>
  </fieldset>
  {review?<section aria-label="Original request closure review" className="rounded-lg border border-slate-600 bg-slate-950 p-4"><h3 className="text-lg font-semibold">{pending||state.uncertain?'Original closure — outcome unverified':'Review request closure — not submitted'}</h3><p className="mt-3 break-words">Reason: {reason}</p><p className="mt-3 break-all text-sm">Original request {scope.request}</p><p className="mt-3 text-sm">Close this original unused key only. No package confirmation, stock release or replacement key.</p></section>:null}
  {error||state.error?<p role="alert" className="text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending}>Review request closure</button>:<button key="close" type="button" className={button} disabled={!ready||pending} onClick={()=>{if(!ready||pending||busy.current||!prepared.current)return;busy.current=true;setError('');startTransition(()=>action());}}>{pending?'Verifying original closure…':state.uncertain?'Retry original request closure':'Close original request key'}</button>}
   {review&&!state.uncertain?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{if(busy.current)return;prepared.current=null;setReview(false);setError('');}}>Edit local closure review</button>:null}
  </div>
  {state.uncertain?<p className="text-sm text-amber-200">The original request, reason and checks stay locked. <a href={path} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 text-cyan-300 underline">Read closure certificate in another tab</a> Missing or unavailable proof never authorizes a replacement.</p>:null}
 </form>;
}
