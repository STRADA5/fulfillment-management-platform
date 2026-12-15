import {randomUUID} from 'node:crypto';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {listStaffKitRequests} from '@/lib/customer-portal/shared-stock-request-discovery';
import {StaffAssemblyScope,staffAssemblyRpc,staffAssemblyUrl,type StaffAssemblyDocument} from '@/lib/customer-portal/shared-stock-staff';
import {saveStaffAssembly} from './actions';

export const dynamic='force-dynamic';
const input='min-h-11 rounded border border-slate-600 bg-slate-950 px-3';
const button='min-h-11 rounded bg-cyan-300 px-4 font-semibold text-slate-950';
const check=(name:string,label:string)=><label className="flex min-h-11 items-center gap-2"><input type="checkbox" name={name} value="yes" required/>{label}</label>;
const count=(name:string,label:string)=><label className="grid gap-1">{label}<input className={input} name={name} type="number" min="0" step="1" required/></label>;
const titles={choose:'Choose assembly work',assemble:'Record physical assembly',inspect:'Independent quality inspection',independent_review_needed:'A different reviewer must inspect these lots',
 inspected:'Independent inspection recorded',closed:'Hold closed',assign:'Review lot assignment',assigned:'Lots assigned to the original request',waiting:'Waiting for independent inspections'};

export default async function StaffAssemblyPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const query=await searchParams,scope=StaffAssemblyScope.safeParse(query),key=z.uuid().safeParse(query.action);
 const owner = z.uuid().safeParse(query.owner).data;
 const showRequests = !scope.success && query.account === undefined && query.request === undefined && (query.owner === undefined || Boolean(owner));
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>|null=null;
 try{session=await getCustomerApprovalSession();}catch{/* Only a safe scoped GET is retained. */}
 if(!session)redirect('/login?next='+encodeURIComponent(scope.success?staffAssemblyUrl(scope.data):owner?`/fulfillment/assembly?owner=${owner}`:'/fulfillment/assembly'));
 const requests = showRequests ? await listStaffKitRequests(session.user.id,owner??null).catch(()=>null) : null;
 let document:StaffAssemblyDocument|undefined;
 if(scope.success)try{document=await staffAssemblyRpc(scope.data,scope.data.mode,null,null,session.user.id);}catch{/* No fallback workspace. */}
 const s=scope.success?scope.data:null,d=document;
 const operation=d?.phase==='assemble'?'complete':d?.phase==='inspect'?'inspect':d?.phase==='assign'?'assign':null;
 const m=d?.manifest,completion=d?.completion;
 return <main className="min-h-screen bg-[#031221] px-5 py-8 text-slate-100"><div className="mx-auto grid max-w-4xl gap-5">
  <a className="text-cyan-200 underline" href="/fulfillment">Fulfillment workspace</a>
  <h1 className="text-3xl font-semibold">Assembly and quality review</h1>
  <a className="min-h-11 text-cyan-200 underline" href="/fulfillment/shared-stock-work">Shared POS invoice stock work</a>
  <p>Open the original kit request. Assembly records the physical work, inspection keeps the outputs in quarantine, and seller assignment prepares only this buyer’s order.</p>
  {showRequests ? <section className="rounded-xl border border-slate-700 bg-slate-900 p-5">
   <h2 className="text-xl font-semibold">Kit requests ready for your review</h2>
   {requests === null ? <p className="mt-2 text-sm text-amber-100">Kit requests are temporarily unavailable.</p> : requests.length === 0 ? <p className="mt-2 text-sm text-slate-300">No kit requests are ready for your review.</p> : <ul className="mt-2 divide-y divide-slate-700">
    {requests.map(item => <li key={item.hold_id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
     <span>{item.product} · {item.location}</span>
     <a className="inline-flex min-h-11 items-center text-cyan-200 underline" href={staffAssemblyUrl({owner:item.owner_id,account:item.account_id,request:item.request_id,...(item.phase==='assign'?{mode:'assignment'}:{mode:'work',hold:item.hold_id})})}>{item.phase==='assign'?'Assign inspected lots':item.phase==='inspect'?'Open inspection':'Open assembly'}</a>
    </li>)}
   </ul>}
  </section> : <a className="text-cyan-200 underline" href={owner?`/fulfillment/assembly?owner=${owner}`:'/fulfillment/assembly'}>Find another kit request</a>}
  <form method="get" className="grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5 sm:grid-cols-2">
   <label className="grid gap-1">Business reference<input name="owner" defaultValue={s?.owner??z.uuid().safeParse(query.owner).data} className={input} required/></label>
   <label className="grid gap-1">Buyer account reference<input name="account" defaultValue={s?.account} className={input} required/></label>
   <label className="grid gap-1">Original request reference<input name="request" defaultValue={s?.request} className={input} required/></label>
   <label className="grid gap-1">Staff task<select name="mode" className={input} defaultValue={s?.mode??'work'}><option value="work">Assembly or inspection</option><option value="assignment">Seller lot assignment</option></select></label>
   <button className={button}>Open request</button>
  </form>
  {query.check==='yes'?<p role="alert" className="text-amber-100">The save was not independently verified. Read the status below. Keep this original reference before retrying.</p>:null}
  {s&&!d?<p role="alert" className="text-amber-100">No current staff review is available for this exact request and scope.</p>:null}
  {s&&d?<section className="grid gap-4 rounded-xl border border-cyan-800 bg-slate-900 p-5">
   <h2 className="text-xl font-semibold">{titles[d.phase]}</h2>
   {d.holds?.map(h=><a key={h.hold_id} className="min-h-11 text-cyan-200 underline" href={staffAssemblyUrl({...s,hold:h.hold_id})}>{h.product} · {h.location}</a>)}
   {m?<><h3 className="font-semibold">Held source lots</h3><ul>{m.source_packages.map(source=><li key={source.batch_id}>{source.lot} · {source.input_packages} package(s) of {source.pack_size} to open · expires {source.expires_on}</li>)}</ul>
    <h3 className="font-semibold">Output trace to verify</h3><ul>{m.requested_output.map(out=><li key={out.pack_size}>{out.packages} × {out.target.sku} · {out.contributions.map(c=>`${c.lot} → positions ${c.first_output_unit}–${c.last_output_unit}`).join('; ')}</li>)}
    {m.remaining_singles.map((out,i)=><li key={i}>{out.single_units} remaining single unit(s) from {out.lot}</li>)}</ul></>:null}
   {completion?<ul className="grid gap-3">{completion.outputs.map(out=><li key={out.batch_id}>
    {out.lot_number} · {out.target.sku} · {out.packages} package(s) · expires {completion.output_expiry}
    <ul className="ml-5 list-disc text-sm text-slate-300">{out.trace.map((entry,i)=><li key={i}>
     Source {entry.lot} (expires {entry.expires_on}): {entry.first_output_unit!==undefined?`positions ${entry.first_output_unit}–${entry.last_output_unit}`:`${entry.single_units} individual unit(s)`}
    </li>)}</ul>
   </li>)}</ul>:null}
   {d.lots?.length?<ul>{d.lots.map(lot=><li key={lot.batch_id}>{lot.lot} · {lot.sku} · {lot.packages} package(s) · ${(lot.unit_price_cents/100).toFixed(2)} per package · expires {lot.expiry}</li>)}</ul>:null}
   {operation?<form action={saveStaffAssembly} className="grid gap-3">
    {Object.entries(s).map(([name,value])=>value?<input key={name} type="hidden" name={name} value={value}/>:null)}
    <input type="hidden" name="actor" value={session.user.id}/><input type="hidden" name="action_key" value={query.check==='yes'&&key.success?key.data:randomUUID()}/>
    <input type="hidden" name="operation" value={operation}/><input type="hidden" name="snapshot" value={JSON.stringify(operation==='complete'?m:operation==='assign'?d.lots:null)}/>
    <label className="grid gap-1">Review reference<input className={input} name="reference" required maxLength={120}/></label>
    {operation==='complete'&&m?<>
     {m.source_packages.map(source=><div key={source.batch_id}>{count(`source:${source.batch_id}`,`Unopened packages counted for ${source.lot} (expected ${source.unopened_packages_to_check})`)}</div>)}
     {m.requested_output.filter(out=>out.pack_size!==1).map(out=><div key={out.pack_size}>{count(`output:${out.pack_size}`,`Completed ${out.target.sku} packages counted (expected ${out.packages})`)}</div>)}
     {count('output:1',`Individual output units counted (expected ${m.remaining_singles.reduce((sum,item)=>sum+item.single_units,0)+(m.requested_output.find(out=>out.pack_size===1)?.packages??0)})`)}
     <label className="grid gap-1">Reviewed output expiry<input type="date" name="expiry" className={input} required/></label>
     {check('assembled','I completed the physical assembly.')}{check('trace','I verified each output position against its source lot.')}{check('condition','I checked the unopened packages.')}
    </>:operation==='inspect'&&completion?<>
     {completion.outputs.map(out=><div key={out.batch_id}>{count(`lot:${out.batch_id}`,`Packages counted for ${out.lot_number} (expected ${out.packages})`)}</div>)}
     {check('trace','I independently checked the lot trace.')}{check('expiry_checked','I checked the output expiry.')}{check('condition','I checked the physical condition.')}
    </>:check('reviewed','I reviewed these exact inspected lots, quantities and prices for this buyer request.')}
    <button className={button}>{operation==='complete'?'Save assembly into quarantine':operation==='inspect'?'Record independent inspection':'Assign reviewed lots'}</button>
   </form>:null}
  </section>:null}
 </div></main>;
}
