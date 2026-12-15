'use client';
import {startTransition,useEffect,useRef,useState} from 'react';
import {PackingLocalContextSchema,type PackingLocalContext} from '@/lib/fulfillment-inventory/packing-local-restore-contracts';
import {runPackingLocalDraftOperation,type PackingLocalDraftView} from '@/lib/fulfillment-inventory/packing-local-draft-client';
import {type PackingRegistrationScope} from '@/lib/fulfillment-inventory/packing-registration-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {runPackingLocalEditOperation,type PackingLocalEditModel} from '@/lib/fulfillment-inventory/packing-local-edit-client';
import {PackingLocalRegistrationForm} from './packing-local-registration-form';
import {createPackingLocalAutosave,type PackingLocalAutosaveState} from '@/lib/fulfillment-inventory/packing-local-autosave';
import {PackingLocalLeaveGuard} from './packing-local-leave-guard';
import {packingLocalBrowser} from '@/lib/fulfillment-inventory/packing-local-browser';
const button='min-h-11 rounded-lg border border-slate-500 px-4 py-2 text-cyan-200 disabled:opacity-50';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
export function PackingLocalDraftForm({scope,context,fresh}:{scope:PackingRegistrationScope;context:PackingLocalContext;fresh:boolean}){
 const [original]=useState(()=>({scope,context,fresh})),[selected,setSelected]=useState(''),[sku,setSku]=useState(''),[consent,setConsent]=useState(false),[pending,setPending]=useState(false),[view,setView]=useState<PackingLocalDraftView|null>(null);
 const [edit,setEdit]=useState<PackingLocalEditModel|null>(null);
 const [registration,setRegistration]=useState<PackingLocalEditModel|null>(null);
 const [autoConsent,setAutoConsent]=useState(false),[autosave,setAutosave]=useState<PackingLocalAutosaveState|null>(null);
 const [storageConsent,setStorageConsent]=useState(false),[storageState,setStorageState]=useState<string|null>(null);
 const busy=useRef(false),alive=useRef(true),ready=useFormReady();
 const auto=useRef<ReturnType<typeof createPackingLocalAutosave>>(null),uncertain=useRef(false),currentStable=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;auto.current?.dispose();auto.current=null;};},[]);
 // Losing this mounted editor's reviewed scope is permanent. Returning the
 // original props cannot make an older in-flight acknowledgment current again.
 const invalidated=useRef(false);
 const indexCursor=useRef<string|null>(null);
 const storageApproved=useRef(false);
 const p=PackingLocalContextSchema.safeParse(context),matches=p.success&&equalEvidence(scope,original.scope)&&equalEvidence(p.data.scope,scope)&&equalEvidence(context,original.context)&&fresh===original.fresh;
 if(!matches)invalidated.current=true;
 const stable=matches&&!invalidated.current;
 currentStable.current=stable;
 useEffect(()=>{if(!stable){auto.current?.dispose();auto.current=null;uncertain.current=true;indexCursor.current=null;setEdit(null);setAutosave(null);setAutoConsent(false);setConsent(false);setStorageConsent(false);setStorageState(null);setView({mode:'unavailable',error:'Scope changed. An earlier local write may still finish. Read the same original key before continuing; no replacement was created.'});}},[stable]);
 const current=stable?p.data:null,snapshot=current?.mode==='inspect-text-only'?current.snapshot:null;
 const blocked=()=>!!auto.current||uncertain.current;
 const browser=()=>packingLocalBrowser(window,()=>alive.current&&currentStable.current);
 const run=(kind:'read'|'list'|'save'|'upgrade',after:string|null=null)=>{
  if(!ready||!alive.current||!currentStable.current||pending||busy.current||auto.current||!snapshot||!stable||kind==='save'&&uncertain.current)return;
  if(kind==='save'&&(!fresh||!consent||!selected))return;
  if(kind==='upgrade'&&(!storageApproved.current||!!edit||blocked()))return;
  if(kind==='list'&&after!==null&&indexCursor.current!==after)return;
  const input={kind,scope:original.scope,source:{location:snapshot.location_id,custodian:snapshot.custodian_provider_id},...(kind==='save'?{consent:true,text:{reservationId:selected,rawSku:sku}}:kind==='upgrade'?{consent:true}:kind==='list'?{after}:{})};
  busy.current=true;indexCursor.current=null;storageApproved.current=false;setPending(true);setView(null);setEdit(null);setConsent(false);setAutoConsent(false);setAutosave(null);setStorageConsent(false);if(kind==='upgrade')setStorageState(null);
  startTransition(()=>{void (async()=>{try{const result=await runPackingLocalDraftOperation(input,browser());if(alive.current&&currentStable.current){if(kind==='read'&&result.mode==='text')uncertain.current=false;if(result.mode==='storage-ready'){setStorageState('Local recovery storage verified. No new scan text, server registration or packed confirmation was saved.');}else{indexCursor.current=result.mode==='index'?result.next:null;setView(result);}}}catch{if(alive.current&&currentStable.current)setView({mode:'unavailable',error:'Local outcome is unverified. Keep this original URL and read the same key; no packing request was sent.'});}finally{busy.current=false;if(alive.current)setPending(false);}})();});
 };
 const runEdit=(kind:'resume'|'update')=>{
  if(!ready||!alive.current||!currentStable.current||pending||busy.current||blocked()||!snapshot||!stable||kind==='update'&&(!edit||!consent||!selected))return;
  const input={kind,scope:original.scope,source:{location:snapshot.location_id,custodian:snapshot.custodian_provider_id},...(kind==='update'&&edit?{review:edit.review,consent:true,text:{reservationId:selected,rawSku:sku}}:{})};
  busy.current=true;setPending(true);
  startTransition(()=>{void(async()=>{try{
   const result=await runPackingLocalEditOperation(input,browser());if(!alive.current||!currentStable.current)return;
   if(result.mode==='editing'){setEdit(result.model);setSelected(result.model.review.text.reservationId);setSku(result.model.review.text.rawSku);setConsent(false);setAutoConsent(false);setAutosave(null);setView(null);}
   else{setEdit(null);setView(result);}
  }catch{if(alive.current&&currentStable.current){setEdit(null);setView({mode:'unavailable',error:'Local edit outcome is unverified. Read the same original key; no packing request was sent.'});}}
  finally{busy.current=false;if(alive.current)setPending(false);}})();});
 };
 const startAutosave=()=>{
  if(!ready||!alive.current||!currentStable.current||!stable||pending||busy.current||blocked()||!autoConsent||!edit||selected!==edit.review.text.reservationId)return;
  const queue=createPackingLocalAutosave({consent:true,model:edit},{
   schedule:(fn,ms)=>window.setTimeout(fn,ms),cancel:handle=>window.clearTimeout(handle as number),
   update:input=>new Promise(resolve=>{startTransition(()=>{
    if(!alive.current||!currentStable.current||uncertain.current){resolve({mode:'unavailable'});return;}
    void runPackingLocalEditOperation(input,browser()).then(resolve,()=>resolve({mode:'unavailable'}));
   });}),
   observe:state=>{
    if(!alive.current||!currentStable.current)return;
    setAutosave(state);setEdit(state.model);setConsent(false);setAutoConsent(false);
    if(state.mode==='unavailable'){
     uncertain.current=true;setView({mode:'unavailable',error:'Autosave outcome is unverified. The text shown remains only in this tab unless independently saved. Keep this original key; discard unsent text and read the saved original before another save or review.'});
     if(!state.pending){auto.current?.dispose();auto.current=null;}
    }else if(state.mode==='paused'&&!state.pending){auto.current?.dispose();auto.current=null;}
   }
  });
  if(!queue){uncertain.current=true;setView({mode:'unavailable',error:'Autosave could not start. Keep the original key; discard unsent text and read the saved original.'});return;}
  auto.current=queue;setAutosave(queue.status());setAutoConsent(false);setConsent(false);queue.change({reservationId:selected,rawSku:sku});
 };
 if(!stable)return <p role="alert" className="text-amber-200">Local draft scope changed. Read the original URL before continuing. A local save already in progress may finish; no packing request is sent by this editor.</p>;
 if(registration)return <PackingLocalRegistrationForm model={registration}/>;
 const originalLink=<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={'/fulfillment/packing/prepare?'+new URLSearchParams(scope)}>Read original server registration</a>;
 if(current?.mode==='original-record-only'||view?.mode==='original')return <section aria-label="Original record recovery only" className="rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Use the original server record</h2><p className="mt-3">An original registration, packing record, closed key or local fence needs original-record recovery. No local editor or replacement key is offered.</p>{originalLink}</section>;
 return <section aria-label="Local unsent scan text" className="grid min-w-0 gap-4 rounded-xl border border-slate-600 bg-slate-900 p-5">
  <PackingLocalLeaveGuard active={pending||!!autosave?.pending||!!autosave?.dirty||uncertain.current||!!(edit?(selected!==edit.review.text.reservationId||sku!==edit.review.text.rawSku):(!view||view.mode==='unavailable')&&sku.length>0)}/>
  <h2 className="text-xl font-semibold">Keep unsent scan text on this device</h2>
  <p className="text-sm text-amber-200">Text only — not a saved server review or packed package. Only verified local saves are kept, for up to 8 hours from first capture. Saving is manual unless you explicitly enable autosave for a resumed edit. This is not a backup, permission to ship or proof that another scan failed.</p>
  <p className="break-all text-sm">Original local request {scope.request}</p>
  {fresh&&snapshot&&!view&&!edit&&!pending?<form aria-label="Save local unsent text" onSubmit={e=>e.preventDefault()} className="grid min-w-0 gap-4">
   <fieldset disabled={!ready||pending} className="grid min-w-0 gap-4"><legend className="mb-2 text-lg">Choose the exact reservation</legend>
    <label className="grid gap-1 text-sm">Order reservation and lot<select className={field} value={selected} onChange={e=>{setSelected(e.target.value);setSku('');}}><option value="">Choose pack and lot</option>{snapshot.lines.map(l=><option key={l.reservation_id} value={l.reservation_id} disabled={l.remaining_packages<1}>{l.sku} · {packLabel(l.units_per_pack)} · {l.lot_number}</option>)}</select></label>
    <label className="grid gap-1 text-sm">Unsent SKU text<input className={field} value={sku} onChange={e=>setSku(e.target.value)} autoComplete="off" maxLength={36} spellCheck={false}/></label>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Keep this text in this browser profile. Other users of this device or same-origin scripts may inspect local storage.</label>
   </fieldset><button type="button" className={button} disabled={!ready||pending||!consent||!selected} onClick={()=>run('save')}>Save local text only</button>
  </form>:null}
  {!edit?<section aria-label="Device recovery storage" className="grid gap-3 rounded-lg border border-slate-600 bg-slate-950 p-4">
   <h3 className="text-lg font-semibold">Prepare this device for local recovery</h3>
   <p className="text-sm text-amber-200">Required before first local use or when upgrading older storage. Preparation preserves original text and permanent fences; it is not a backup or a scan save. Pause local saves in other tabs and reload those tabs afterward. No tab is closed and nothing is reset for you.</p>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={storageConsent} disabled={!ready||pending||blocked()||!snapshot} onChange={e=>{storageApproved.current=e.target.checked;setStorageConsent(e.target.checked);}}/>Prepare or upgrade this browser's local recovery storage, preserving original records.</label>
   <button type="button" className={button} disabled={!ready||pending||blocked()||!snapshot||!storageConsent} onClick={()=>run('upgrade')}>Prepare local recovery storage</button>
   {storageState?<p role="status" aria-label="Local storage preparation" className="text-cyan-200">{storageState}</p>:null}
  </section>:null}
  {pending?<p role="status">Checking current login/source and local text…</p>:null}
  {edit?<form aria-label="Edit original local text" onSubmit={e=>e.preventDefault()} className="grid min-w-0 gap-4 rounded-lg border border-cyan-700 bg-slate-950 p-4">
   <h3 className="text-lg font-semibold">Edit the original saved text</h3><p className="text-sm text-amber-200">Local revision {edit.review.revision}. Only verified saves keep changes. Closing this tab discards unsaved edits. Pending or uncertain text may be lost. No physical check is restored. Registration needs a separate physical review.</p>
   <fieldset disabled={!ready||pending||uncertain.current||autosave?.mode==='paused'&&autosave.pending} className="grid min-w-0 gap-4">
    <label className="grid gap-1 text-sm">Edit reservation and lot<select className={field} value={selected} disabled={!!auto.current} onChange={e=>{if(blocked())return;setSelected(e.target.value);setSku('');setConsent(false);setAutoConsent(false);}}>{edit.review.snapshot.lines.map(l=><option key={l.reservation_id} value={l.reservation_id} disabled={l.remaining_packages<1}>{l.sku} · {packLabel(l.units_per_pack)} · {l.lot_number}</option>)}</select></label>
    <label className="grid gap-1 text-sm">Edit unsent SKU text<input className={field} value={sku} onChange={e=>{if(uncertain.current||autosave?.mode==='paused'&&autosave.pending)return;setSku(e.target.value);setConsent(false);setAutoConsent(false);auto.current?.change({reservationId:selected,rawSku:e.target.value});}} autoComplete="off" maxLength={36} spellCheck={false}/></label>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={consent} disabled={blocked()} onChange={e=>setConsent(e.target.checked)}/>I reviewed this local text change and want to save it in this browser profile.</label>
   </fieldset>
   <section aria-label="Local autosave controls" className="grid min-w-0 gap-3 rounded-lg border border-slate-600 p-3">
    <h4 className="font-semibold">Optional local autosave</h4><p className="text-sm text-amber-200">Only for this open edit and selected reservation. This browser stores unencrypted SKU text; other device users or same-origin scripts may inspect it. Only verified updates survive a close. No close-time flush, lifetime extension or automatic restart.</p>
    {!auto.current&&!uncertain.current?<><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={autoConsent} disabled={!ready||pending} onChange={e=>setAutoConsent(e.target.checked)}/>Automatically keep my SKU text changes in this browser for this open edit.</label><button type="button" className={button} disabled={!ready||pending||!autoConsent||selected!==edit.review.text.reservationId} onClick={startAutosave}>Enable local autosave for this edit</button></>:null}
    {auto.current?<button type="button" className={button} disabled={!ready||autosave?.mode==='paused'||autosave?.mode==='unavailable'} onClick={()=>auto.current?.pause()}>Pause local autosave</button>:null}
    {autosave?<p role="status" aria-label="Local autosave status" className="text-sm text-amber-200">{autosave.mode==='unavailable'?'Autosave stopped — outcome unverified.':autosave.pending?'Local save in progress — pause cannot undo it.':autosave.mode==='paused'?'Autosave paused. Later changes are not saved automatically.':autosave.dirty?'Autosave waiting — latest text is not saved yet.':`Local autosave verified at revision ${autosave.model.review.revision}.`}{autosave.dirty?' Unverified text shown in this tab is not guaranteed to survive a close.':''}</p>:null}
   </section>
   {edit.saved&&!autosave?.pending&&!uncertain.current&&selected===edit.review.text.reservationId&&sku===edit.review.text.rawSku?<p role="status" aria-label="Local edit verified" className="text-cyan-200">Local text update verified at revision {edit.review.revision}. This is not a server review or packed confirmation.</p>:null}
   <button type="button" className={button} disabled={!ready||pending||blocked()||!consent||!selected||selected===edit.review.text.reservationId&&sku===edit.review.text.rawSku} onClick={()=>runEdit('update')}>Save this local edit</button>
   <button type="button" className={button} disabled={!ready||pending||!!auto.current} onClick={()=>run('read')}>Discard unsaved edits and read saved text</button>
   <button type="button" className={button} disabled={!ready||pending||blocked()||selected!==edit.review.text.reservationId||sku!==edit.review.text.rawSku||!edit.review.snapshot.lines.some(l=>l.reservation_id===selected&&l.sku===sku&&l.remaining_packages>0)} onClick={()=>{
    if(!ready||!alive.current||!currentStable.current||pending||busy.current||blocked()||selected!==edit.review.text.reservationId||sku!==edit.review.text.rawSku||!edit.review.snapshot.lines.some(l=>l.reservation_id===selected&&l.sku===sku&&l.remaining_packages>0))return;
    setRegistration(structuredClone(edit));
   }}>Continue to fresh physical review</button>
  </form>:null}
  {view?.mode==='text'?<section role="status" aria-label="Local text verified" className="rounded-lg border border-cyan-700 bg-slate-950 p-4"><h3 className="text-lg font-semibold">{view.saved?'Local scan text saved':'Last saved local scan text'}</h3><p className="mt-3 break-all">Unsent text: {view.text.rawSku||'(blank)'}</p><p className="mt-3 text-sm">Current reservation: {view.sku} · {packLabel(view.pack)} · Lot {view.lot} · Expiry {view.expires}</p><p className="mt-3 text-sm text-amber-200">Neither physical check is restored. Resume the saved text before a separate physical review. Reading it never registers, packs, releases or deducts inventory.</p><a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={view.url}>Reopen this exact local draft</a></section>:null}
  {view?.mode==='unavailable'?<p role="alert" className="text-amber-200">{view.error}</p>:null}
  {view?.mode==='text'&&!edit?<button type="button" className={button} disabled={!ready||pending} onClick={()=>runEdit('resume')}>Resume local text editing</button>:null}
  {view?.mode==='index'?<section aria-label="Local draft index"><h3 className="text-lg font-semibold">Local drafts for this login and source</h3><p className="my-3 text-sm text-amber-200">At most 25 entries per page. Pages are fresh scoped reads, not a frozen export. A missing entry does not prove an operation failed. Do not replace an uncertain original.</p>{view.items.length?view.items.map(i=><article key={i.request} className="mt-3 rounded-lg border border-slate-600 p-3"><p className="break-all text-sm">{i.request} · {i.mode}</p><a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={i.url}>Inspect original local draft</a></article>):<p>No local entries are visible. No replacement scan was created.</p>}{view.next?<button type="button" className={button} disabled={!ready||pending||!!edit} onClick={()=>run('list',view.next)}>Next local drafts</button>:null}</section>:null}
  <div className="flex flex-wrap gap-3"><button type="button" className={button} disabled={!ready||pending||!snapshot||!!edit} onClick={()=>run('read')}>Read last saved text</button><button type="button" className={button} disabled={!ready||pending||!snapshot||!!edit} onClick={()=>run('list')}>Find local drafts for this order</button></div>
  {originalLink}<p className="text-sm text-slate-300">New capture never overwrites an original. Reviewed local edits compare its exact saved revision; registered or fenced originals remain recovery-only. The bounded store never evicts unresolved keys or clears storage automatically. No weaker fallback or retry is performed.</p>
 </section>;
}
