'use client';
import {useState} from 'react';
import type {SkuLabel} from '@/lib/fulfillment-inventory/sku-labels';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
// Standalone print page only; this DOM stylesheet is removed on navigation.
const printCss=`
.sku-label-scroll{max-width:100%;overflow-x:auto;border-radius:12px;border:1px solid #475569;padding:12px}
.sku-label-card{box-sizing:border-box;width:160mm;padding:4mm;background:#fff;color:#000;border:1px solid #000;break-inside:avoid;page-break-inside:avoid;margin-bottom:4mm;font:11pt Arial,Helvetica,sans-serif;overflow-wrap:anywhere}
.sku-label-barcode{display:block;max-width:none;height:20mm;shape-rendering:crispEdges}
.sku-label-calibration{width:100mm;border-top:1px solid #000;margin-top:4mm;font-size:8pt}
@media print{
 @page{size:auto;margin:10mm}
 html:has(.sku-label-workspace),body:has(.sku-label-workspace){background:white!important;color:black!important;color-scheme:light!important}
 .sku-label-workspace{max-width:none!important;width:160mm!important;margin:0!important;padding:0!important}
 .sku-label-controls,.sku-label-page-heading{display:none!important}
 .sku-label-scroll{overflow:visible!important;border:0!important;padding:0!important;max-width:none!important}
 .sku-label-card{print-color-adjust:exact;-webkit-print-color-adjust:exact}
}
`;
function LabelCard({label,business}:{label:SkuLabel;business:string}) {
 return <article className="sku-label-card" aria-label={`SKU label ${label.sku}`}>
  <p className="font-semibold">{business}</p><p className="mt-1 text-sm">Owner: {label.owner_tenant_id}</p>
  <h3 className="mt-2 text-lg font-semibold">{label.product_name} · {packLabel(label.units_per_pack)}</h3>
  <p className="mt-1 font-mono text-base font-bold">{label.sku}</p>
  {label.inventory_only?<p className="mt-1 text-sm font-bold">Inventory only - not for sale</p>:null}
  <svg xmlns="http://www.w3.org/2000/svg" className="sku-label-barcode mt-3" role="img" aria-label={`Code 128 ${label.sku}`} data-barcode-payload={label.sku}
   viewBox={`0 0 ${label.barcode.modules} 60`} width={`${label.barcode.modules*0.33}mm`} height="20mm" preserveAspectRatio="none">
   <title>{label.sku}</title><rect x="0" y="0" width={label.barcode.modules} height="60" fill="#fff"/>
   {label.barcode.bars.map(bar=><rect key={bar.x} x={bar.x} y="0" width={bar.width} height="60" fill="#000"/>)}</svg>
  <p className="mt-2 text-xs">Internal SKU / pack identity only. Not a unique package ID; match business and lot separately.</p>
  <p className="mt-1 text-xs">Setup snapshot: {label.product_status} product / {label.pack_status} pack. Not stock, sale or quality approval.</p>
  <div className="sku-label-calibration">100 mm calibration line - verify on a test print at 100% scale</div>
 </article>;
}
export function SkuLabelForm({labels,business}:{labels:SkuLabel[];business:string}) {
 const [selected,setSelected]=useState(''),[copies,setCopies]=useState(''),[review,setReview]=useState<{label:SkuLabel;copies:number}|null>(null),[checked,setChecked]=useState(false),[error,setError]=useState('');
 const ready=useFormReady();
 const reset=()=>{setReview(null);setChecked(false);setError('');};
 return <><style>{printCss}</style><form aria-label="Prepare SKU labels" method="post" className="sku-label-controls mt-6 grid gap-4 rounded-xl border border-slate-600 bg-slate-900 p-5" onSubmit={event=>{
  event.preventDefault();const label=labels.find(l=>l.variant_id===selected);
  if(!label||!/^(?:[1-9]|1[0-9]|20)$/.test(copies)){setError('Choose one registered pack and enter 1–20 label copies. Copies are not stock quantities.');return;}
  setReview({label,copies:Number(copies)});setChecked(false);setError('');
 }}>
  <fieldset disabled={!ready} className="grid min-w-0 gap-4"><legend className="mb-3 text-xl font-semibold">Choose a registered pack</legend>
   <label className="grid min-w-0 gap-1 text-sm">Product and pack<select className={field} value={selected} name="variantId" required onChange={e=>{setSelected(e.target.value);reset();}}><option value="">Choose Single or the exact kit size</option>
    {labels.map(l=><option key={l.variant_id} value={l.variant_id}>{l.product_name} · {packLabel(l.units_per_pack)} · {l.sku}{l.inventory_only?' · Inventory only - not for sale':''}</option>)}</select></label>
   <label className="grid gap-1 text-sm">Label copies, not inventory quantity<input className={field} name="copies" value={copies} inputMode="numeric" pattern="([1-9]|1[0-9]|20)" maxLength={2} required onChange={e=>{setCopies(e.target.value);reset();}}/></label>
   <button type="submit" className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950">Review label sheet</button>
  </fieldset>
  {error?<p role="alert" className="text-amber-200">{error}</p>:null}
 </form>
 {review?<><section className="sku-label-controls mt-5 grid gap-3 rounded-xl border border-slate-600 bg-slate-900 p-5" aria-label="Label print review">
  <h2 className="text-xl font-semibold">Review {review.copies} label {review.copies===1?'copy':'copies'}</h2>
  <p className="text-sm">White 160 mm sheet labels with 0.33 mm barcode modules. Use A4 or Letter paper at 100% scale, with browser headers/footers off. Do not shrink to fit a small label roll. Test print, measure the 100 mm line and scan with the actual device before operational use.</p>
  <p className="text-sm text-amber-200">The barcode contains the exact business-scoped SKU only: no lot, expiry, quantity or unique package serial. Printing receives, reserves, releases and publishes nothing.</p>
  <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={checked} onChange={e=>setChecked(e.target.checked)}/>I checked the business, product, pack size and SKU on this preview</label>
  <button type="button" disabled={!ready||!checked} className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" onClick={()=>window.print()}>Print reviewed labels</button>
 </section><div className="sku-label-scroll mt-5" role="region" aria-label="Label preview"><div className="sku-label-print">{Array.from({length:review.copies},(_,i)=><LabelCard key={i} label={review.label} business={business}/>)}</div></div></>:null}
 </>;
}
