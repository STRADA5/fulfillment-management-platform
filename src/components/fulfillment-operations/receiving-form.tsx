"use client";
import { startTransition, useActionState, useRef, useState } from "react";
import { receivePackagesAction } from "@/app/(fulfillment)/fulfillment/receiving/actions";
import { parseReceivingForm, retainReceivingOutcome, type ReceivingSetup, type ReceivingState } from "@/lib/fulfillment-inventory/receiving-contracts";
import {checkReceivingScan} from "@/lib/fulfillment-inventory/receiving-scan";
import { packLabel } from "@/lib/fulfillment-inventory/packs";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";

const field="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100";
const button="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50";
export function ReceivingForm({setup,initialRequestId}:{setup:ReceivingSetup;initialRequestId:string}) {
  const [request,setRequest]=useState(initialRequestId);
  return <ReceivingEditor key={setup.owner_tenant_id+request} setup={setup} request={request} onNew={()=>setRequest(crypto.randomUUID())} />;
}
function ReceivingEditor({setup:incoming,request,onNew}:{setup:ReceivingSetup;request:string;onNew:()=>void}) {
  // Keep the reviewed identity snapshot with this request during refresh/retry.
  // Current authority and registered pack eligibility remain database checks.
  const [setup]=useState(incoming);
  const [entryMode,setEntryMode]=useState(""),[rawSku,setRawSku]=useState(""),[scanChecked,setScanChecked]=useState(false);
  const [values,setValues]=useState({locationId:"",variantId:"",packageCount:"",receivingReference:"",supplierLot:"",
    manufacturedKnowledge:"",manufacturedAt:"",expiryKnowledge:"",expiresAt:"",conditionNotes:""});
  const [review,setReview]=useState<ReturnType<typeof parseReceivingForm>>(null);
  const [localError,setLocalError]=useState("");
  const submitted=useRef<FormData|null>(null);
  const busy=useRef(false);
  const [state,action,pending]=useActionState(async (previous:ReceivingState):Promise<ReceivingState>=>{
    try {
      const next=submitted.current?await receivePackagesAction({},submitted.current):{error:"Review the receipt before saving."};
      return retainReceivingOutcome(previous,next);
    }
    catch { return {error:"Connection interrupted. Retry the same receipt; do not receive the delivery again.",uncertain:true}; }
    finally {busy.current=false;}
  },{});
  const ready=useFormReady();
  const change=(key:keyof typeof values,value:string)=>setValues(current=>({...current,[key]:value}));
  const source=setup.sources.find(item=>item.location_id===values.locationId);
  const pack=setup.packs.find(item=>item.variant_id===values.variantId);
  const scan=()=>{
    const matched=checkReceivingScan(setup,{ownerTenantId:setup.owner_tenant_id,variantId:values.variantId,rawSku});
    setScanChecked(Boolean(matched));setLocalError(matched?"":"Choose the exact pack SKU on this page and scan its exact internal code. Unknown, different-pack, ambiguous or altered codes are not accepted. No stock was received.");
  };
  if(state.saved) return <section role="status" aria-label="Receipt saved" className="rounded-xl border border-emerald-600 bg-slate-900 p-5">
    <h2 className="text-xl font-semibold text-emerald-300">Received into quarantine</h2>
    <p className="mt-3 break-words">{state.saved.package_count} × {packLabel(state.saved.units_per_pack)} · <span className="font-mono">{state.saved.sku}</span></p>
    <p className="mt-2 text-sm">{state.saved.item_count} items accounted for · {source?.name} ({source?.code})</p>
    <p className="mt-2 break-words text-sm">Supplier lot: {state.saved.supplier_lot_number} · Reference: {state.saved.receiving_reference}</p>
    <p className="mt-2 text-sm text-slate-300">Saved receipt: {state.saved.receipt_id}. Sellable quantity at receipt: 0. Quality review and stock release are separate; this is not current availability.</p>
    <a className="mt-4 block text-sm text-cyan-300 underline" href={`/fulfillment/receiving?client=${setup.owner_tenant_id}&location=${state.saved.location_id}#receipts`}>Review saved receipts at this location</a>
    <button type="button" className={button+" mt-5"} onClick={onNew}>Receive another delivery line</button>
  </section>;
  return <form method="post" aria-label="Receive packages" className="grid gap-5" onSubmit={event=>{
    event.preventDefault(); if(review||pending||busy.current||state.uncertain)return; setLocalError("");
    if(!review) {
      if(!["manual","scan"].includes(entryMode)||(entryMode==="scan"&&(!scanChecked||!checkReceivingScan(setup,{ownerTenantId:setup.owner_tenant_id,variantId:values.variantId,rawSku})))) {
        setLocalError("Choose manual selection or scan identification. For scanning, check the exact selected pack code before reviewing this receipt.");return;
      }
      const data=new FormData(event.currentTarget),parsed=parseReceivingForm(data);
      if(!parsed || !source || !pack) {setLocalError("Choose a source and SKU, enter a whole package count, lot and delivery reference, and choose known or unknown for both dates.");return;}
      data.set("reviewed","yes"); submitted.current=data; setReview(parsed); return;
    }
  }}>
    <input type="hidden" name="ownerTenantId" value={setup.owner_tenant_id}/><input type="hidden" name="requestId" value={request}/>
    <input type="hidden" name="custodianProviderId" value={source?.custodian_provider_id??""}/>
    <p className="text-sm text-slate-300">Count physical packages, not the items inside them. Saving records a quarantined receipt, not sellable inventory.</p>
    <fieldset disabled={!ready||pending||Boolean(review)||state.uncertain} hidden={Boolean(review)} className="grid min-w-0 gap-4">
      <legend className="mb-3 text-lg font-semibold">1. Count and identify the delivery</legend>
      <p className="text-sm font-semibold text-cyan-300">Receive / scan in — not packing or dispatch</p>
      <div className="grid gap-1 text-sm"><label htmlFor="receiving-identification">SKU identification</label><select id="receiving-identification" className={field} required value={entryMode} onChange={e=>{setEntryMode(e.target.value);setRawSku("");setScanChecked(false);setLocalError("");}}><option value="">Choose scan or manual selection</option><option value="manual">Select SKU manually</option><option value="scan">Scan and check SKU</option></select></div>
      <div className="grid gap-1 text-sm"><label htmlFor="receiving-location">Receiving location</label><select id="receiving-location" className={field} name="locationId" required value={values.locationId} onChange={e=>change("locationId",e.target.value)}><option value="">Choose authorized location</option>{setup.sources.map(item=><option key={item.location_id} value={item.location_id}>{item.name} ({item.code}) · {item.custodian_provider_id?"Warehouse custody":"Business location"}</option>)}</select></div>
      <div className="grid gap-1 text-sm"><label htmlFor="receiving-variant">Product and pack SKU</label><select id="receiving-variant" className={field} name="variantId" required value={values.variantId} onChange={e=>{change("variantId",e.target.value);setRawSku("");setScanChecked(false);setLocalError("");}}><option value="">Choose exact SKU</option>{setup.packs.map(item=><option key={item.variant_id} value={item.variant_id}>{item.product_name} · {packLabel(item.units_per_pack)} · {item.sku}</option>)}</select></div>
      {entryMode==="scan"?<section aria-label="Receiving scan check" className="grid min-w-0 gap-3 rounded-lg border border-slate-600 p-4">
        <label className="grid gap-1 text-sm">Scan receiving SKU<input className={field} autoComplete="off" spellCheck={false} maxLength={36} value={rawSku} onChange={e=>{setRawSku(e.target.value);setScanChecked(false);setLocalError("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();scan();}}}/></label>
        <button type="button" className="min-h-11 rounded-lg border border-cyan-600 px-4 py-2" onClick={scan}>Check receiving scan</button>
        <p className="text-sm text-slate-300">Enter checks identity only. Repeated scans never add packages. Enter the counted quantity, lot and dates separately. Only internal SKUs on this page are supported; no UPC/GTIN, automatic lot choice or offline receiving.</p>
        {scanChecked&&pack?<p role="status" aria-label="Receiving SKU checked" className="break-words text-sm text-cyan-300">Code matches {pack.sku} · {packLabel(pack.units_per_pack)}. Not received or saved; this is not hardware or physical-package proof.</p>:null}
      </section>:null}
      <label className="grid gap-1 text-sm">Number of packages<input className={field} name="packageCount" inputMode="numeric" required pattern="[1-9][0-9]{0,9}" value={values.packageCount} onChange={e=>change("packageCount",e.target.value)}/></label>
      <p className="text-xs text-slate-400">Example: three kits of ten = 3 packages containing 30 items.</p>
      <label className="grid gap-1 text-sm">Delivery reference and line<input className={field} name="receivingReference" required maxLength={120} value={values.receivingReference} onChange={e=>change("receivingReference",e.target.value)}/></label>
      <p className="text-xs text-slate-400">Use a unique document/line reference, such as Invoice 100 / line 1. Reusing it is blocked across locations.</p>
      <label className="grid gap-1 text-sm">Supplier lot number<input className={field} name="supplierLot" required maxLength={120} value={values.supplierLot} onChange={e=>change("supplierLot",e.target.value)}/></label>
      <div className="grid gap-4 sm:grid-cols-2">{([['manufacturedKnowledge','manufacturedAt','Manufacture'],['expiryKnowledge','expiresAt','Expiry']] as const).map(([knowledge,date,label])=><div key={date} className="grid gap-3">
        <div className="grid gap-1 text-sm"><label htmlFor={`receiving-${knowledge}`}>{label} date knowledge</label><select id={`receiving-${knowledge}`} className={field} name={knowledge} required value={values[knowledge]} onChange={e=>{change(knowledge,e.target.value);if(e.target.value==="unknown")change(date,"");}}><option value="">Choose known or unknown</option><option value="known">Date is known</option><option value="unknown">Date is unknown</option></select></div>
        {values[knowledge]==="known"?<label className="grid gap-1 text-sm">{label} date<input className={field} type="date" required name={date} value={values[date]} onChange={e=>change(date,e.target.value)}/></label>:<input type="hidden" name={date} value=""/>}
      </div>)}</div>
      <label className="grid gap-1 text-sm">Condition notes (optional)<textarea className={field+" min-h-20 py-2"} name="conditionNotes" maxLength={2000} value={values.conditionNotes} onChange={e=>change("conditionNotes",e.target.value)}/></label>
    </fieldset>
    {review&&pack&&source?<section aria-label="Receipt review" className="rounded-xl border border-cyan-700 bg-slate-950 p-5">
      <h2 className="text-xl font-semibold">2. Review before saving</h2><p className="mt-3 break-words">{review.data.package_count} × {packLabel(pack.units_per_pack)} · {pack.sku}</p>
      <p className="mt-2 text-sm">Identification: {entryMode==="scan"?"exact SKU checked":"manual SKU selection"}. Lot and package count were entered separately; no scanner proof is recorded.</p>
      <p className="mt-2">{review.data.package_count*pack.units_per_pack} total items · {source.name} ({source.code})</p>
      <p className="mt-2 break-words text-sm">Supplier lot: {review.data.supplier_lot_number}<br/>Reference: {review.data.receiving_reference}</p>
      <p className="mt-2 text-sm">Manufactured: {review.data.manufactured_at??"Unknown"} · Expires: {review.data.expires_at??"Unknown"}</p>
      {review.data.condition_notes?<p className="mt-2 break-words text-sm">Condition: {review.data.condition_notes}</p>:null}
      <p className="mt-3 text-sm text-amber-200">This saves into quarantine with zero sellable availability. It does not release, publish or repack goods.</p>
    </section>:null}
    {localError||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{localError||state.error}</p>:null}
    <div className="flex flex-wrap gap-3">{!review?<button key="review" className={button} type="submit" disabled={!ready||pending||state.uncertain}>Review receipt</button>:<button key="confirm" className={button} type="button" disabled={!ready||pending} onClick={()=>{if(busy.current)return;busy.current=true;startTransition(()=>action());}}>{pending?"Saving…":state.uncertain?"Retry same receipt":"Confirm quarantined receipt"}</button>}
      {review&&!state.uncertain?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4" onClick={()=>{setReview(null);submitted.current=null;}}>Edit details</button>:null}</div>
    {state.uncertain?<p className="text-sm text-slate-300">The original details and retry key are locked. Do not start a new receipt for this line until its outcome is resolved. <a className="text-cyan-300 underline" target="_blank" rel="noopener noreferrer" href={`/fulfillment/receiving?client=${setup.owner_tenant_id}&location=${values.locationId}#receipts`}>Review existing receipts in another tab</a></p>:null}
  </form>;
}
