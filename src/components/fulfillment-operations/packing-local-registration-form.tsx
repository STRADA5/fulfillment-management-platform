'use client';
import {startTransition,useEffect,useRef,useState} from 'react';
import {type PackingLocalEditModel} from '@/lib/fulfillment-inventory/packing-local-edit-client';
import {registerPackingLocalReview,type PackingLocalRegistrationResult} from '@/lib/fulfillment-inventory/packing-local-registration-client';
import {parsePackingRegistrationForm,packingRegistrationUrl} from '@/lib/fulfillment-inventory/packing-registration-contracts';
import {registeredPackingUrl} from '@/lib/fulfillment-inventory/packing-registered-confirmation-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {PackingLocalLeaveGuard} from './packing-local-leave-guard';
import {packingLocalBrowser} from '@/lib/fulfillment-inventory/packing-local-browser';
const button='min-h-11 rounded-lg border border-slate-500 px-4 py-2 text-cyan-200 disabled:opacity-50';
export function PackingLocalRegistrationForm({model}:{model:PackingLocalEditModel}){
 const [original]=useState(()=>structuredClone(model)),[identity,setIdentity]=useState(false),[lot,setLot]=useState(false),[review,setReview]=useState<FormData|null>(null),[pending,setPending]=useState(false),[result,setResult]=useState<PackingLocalRegistrationResult|null>(null),[error,setError]=useState('');
 const busy=useRef(false),attempted=useRef(false),alive=useRef(true),ready=useFormReady();
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const invalidated=useRef(false),currentStable=useRef(false);
 if(!equalEvidence(model,original))invalidated.current=true;
 const stable=!invalidated.current,scope=original.scope,line=original.review.snapshot.lines.find(l=>l.reservation_id===original.review.text.reservationId);
 currentStable.current=stable;
 const originalLink=<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={packingRegistrationUrl(scope)}>Read original server registration</a>;
 if(!stable)return <p role="alert" className="text-amber-200">Original local review changed. Reload the original URL; no replacement scan is offered.</p>;
 if(result)return <section aria-label="Recovered scan registration result" className="grid gap-4 rounded-xl border border-slate-600 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">{result.mode!=='registered'?'Original outcome needs recovery':result.intent.terminal?.status==='saved'?'Original packing already recorded — read evidence':result.intent.terminal?.status==='abandoned'?'Original review already abandoned':'Original scan review verified — not packed'}</h2>
  <p className="break-all text-sm">Original request {scope.request}</p>
  <p className="text-sm text-amber-200">{result.mode==='registered'?'Only the original registration was verified. No inventory deduction, packing confirmation or dispatch was performed.':'Registration may or may not have reached the server. Local text stays fenced. Read the original evidence; do not create a replacement key or assume this package failed.'}</p>
  {originalLink}{result.mode==='registered'&&!result.intent.terminal?<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={registeredPackingUrl(scope)}>Continue original packing review</a>:null}
 </section>;
 return <form aria-label="Register recovered local scan" onSubmit={e=>e.preventDefault()} className="grid min-w-0 gap-4 rounded-xl border border-slate-600 bg-slate-900 p-5">
  <PackingLocalLeaveGuard active={pending}/>
  <h2 className="text-xl font-semibold">Review this recovered scan separately</h2>
  <p className="text-sm text-amber-200">Saved text is not a physical check. Check this package again. Review and saving are separate clicks; scanner Enter never saves. Saving closes local editing under this original key before registration. It does not confirm packing or permit shipping.</p>
  <p className="break-all text-sm">Original request {scope.request} · local revision {original.review.revision}</p>
  {line?<p className="break-words">1 × {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number} · Supplier lot {line.supplier_lot_number}<br/>Expiry {line.expires_at}</p>:null}
  {!review?<fieldset disabled={!ready||pending||attempted.current} className="grid gap-3"><legend className="mb-2 text-lg">Fresh physical checks</legend>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={identity} onChange={e=>setIdentity(e.target.checked)}/>I rechecked this physical product and pack size</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={lot} onChange={e=>setLot(e.target.checked)}/>I rechecked this package belongs to the selected lot</label>
  </fieldset>:<p role="status" aria-label="Recovered registration review" className="rounded-lg border border-cyan-700 bg-slate-950 p-4">{pending?'Original registration outcome unverified. Keep this key.':'Local physical review complete — not registered yet. Save only this original review.'}</p>}
  {error?<p role="alert" className="text-amber-200">{error}</p>:null}
  {!review?<button type="button" className={button} disabled={!ready||!identity||!lot} onClick={()=>{
   if(!ready||!alive.current||!currentStable.current||!identity||!lot||busy.current||attempted.current)return;
   const f=new FormData();for(const[k,v]of Object.entries({client:scope.client,order:scope.order,reviewer:scope.reviewer,requestId:scope.request,snapshot:JSON.stringify(original.review.snapshot),reservationId:original.review.text.reservationId,rawSku:original.review.text.rawSku,identityChecked:'yes',lotChecked:'yes'}))f.set(k,v);
   if(!parsePackingRegistrationForm(f)){setError('The saved text must match the complete current SKU and safe lot. Return to the same original URL to inspect it.');return;}
   setError('');setReview(f);
  }}>Review recovered scan registration</button>:<button type="button" className={button} disabled={!ready||pending||attempted.current} onClick={()=>{
   if(!ready||!alive.current||!currentStable.current||pending||busy.current||attempted.current||!review)return;
   busy.current=true;attempted.current=true;setPending(true);setError('');
   startTransition(()=>{void(async()=>{try{const out=await registerPackingLocalReview({scope,source:original.source,revision:original.review.revision,form:review},packingLocalBrowser(window,()=>alive.current&&currentStable.current));if(alive.current&&currentStable.current)setResult(out);}catch{if(alive.current&&currentStable.current)setResult({mode:'original-only',url:packingRegistrationUrl(scope)});}finally{busy.current=false;if(alive.current)setPending(false);}})();});
  }}>{pending?'Verifying original registration…':'Save recovered scan review only'}</button>}
  {review&&!pending&&!attempted.current?<button type="button" className={button} onClick={()=>{if(!alive.current||!currentStable.current||busy.current||attempted.current)return;setReview(null);setIdentity(false);setLot(false);setError('');}}>Recheck physical package</button>:null}
  {originalLink}
 </form>;
}
