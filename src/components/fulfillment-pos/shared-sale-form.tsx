'use client';
import {useEffect,useRef,useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {z} from 'zod';
import {QuoteProductPicker} from '@/components/fulfillment-quotes/product-picker';
import {SharedSaleCustomerFields} from './shared-sale-customer-fields';
import {quoteApprovedPrice,quotePricePlanLabel} from '@/lib/fulfillment-quotes/price-plans';
import {type QuotePriceMode} from '@/lib/fulfillment-quotes/contracts';
import {blendDisplayName} from '@/lib/fulfillment-inventory/blend-display';
import {linkedSharedPriceRows,unpricedSharedStock} from '@/lib/fulfillment-pos/catalog-search';
import {PACK_SIZES,packLabel,type PackSize} from '@/lib/fulfillment-inventory/packs';
import {SharedSaleData,SharedSaleReview,type SharedPosCatalog,type SharedSaleItem,type SharedSaleReceipt,type SharedSaleState} from '@/lib/fulfillment-pos/shared-sales';
import {reviewSharedPosSale,issueSharedPosSale} from '@/app/(fulfillment)/fulfillment/pos/shared-sale-actions';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40';
const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const originalSchema=z.strictObject({client:z.uuid(),request:z.uuid(),review:SharedSaleReview});

export function SharedSaleForm({catalog,actor,initial=null}:{catalog:SharedPosCatalog;actor:string;initial?:SharedSaleReceipt|null}){
 const router=useRouter(),busy=useRef(false),[pending,startTransition]=useTransition();
 const [ready,setReady]=useState(false),[storageError,setStorageError]=useState(false),[name,setName]=useState(''),[email,setEmail]=useState('');
 const [mode,setMode]=useState<QuotePriceMode>('retail'),[selected,setSelected]=useState(''),[pack,setPack]=useState<PackSize>(1),[quantity,setQuantity]=useState('1'),[backorder,setBackorder]=useState(false);
 const [items,setItems]=useState<SharedSaleItem[]>([]),[checked,setChecked]=useState(false),[state,setState]=useState<SharedSaleState>({status:'idle'}),[lineError,setLineError]=useState('');
 const [original,setOriginal]=useState<z.infer<typeof originalSchema>|null>(null);
 const [stockSearch,setStockSearch]=useState('');
 const key=`shared-pos-sale:${actor}:${catalog.client_id}:${initial?.sale_id??'new'}`,rows=linkedSharedPriceRows(catalog,mode);
 const selectedRow=rows.find(r=>String(r.index)===selected),selectedLink=catalog.price_stock_links.find(r=>r.mode===mode&&String(r.source_index)===selected);
 useEffect(()=>{try{const saved=sessionStorage.getItem(key);if(saved){const p=originalSchema.safeParse(JSON.parse(saved));if(!p.success||p.data.client!==catalog.client_id)throw Error('Invalid original request');setOriginal(p.data);setState({status:'uncertain',review:p.data.review});}else if(initial){setName(initial.request_input.customer_name);setEmail(initial.request_input.customer_email??'');setMode(initial.request_input.price_mode);setItems(initial.lines.map(({source_index,units_per_pack,quantity,backorder})=>({source_index,units_per_pack,quantity,backorder})));}setReady(true);}catch{setStorageError(true);}},[key,catalog.client_id,initial]);
 const available=selectedLink?.available_units;
 const needsPrice=unpricedSharedStock(catalog,mode,stockSearch);
 function add(){
  const qty=/^[1-9][0-9]{0,3}$/.test(quantity)?Number(quantity):0;
  if(!selectedRow||!selectedLink||!qty||!quoteApprovedPrice(catalog.setup,mode,selectedRow.index,pack)||items.length>=50||items.some(l=>l.source_index===selectedRow.index&&l.units_per_pack===pack)){
   setLineError('Choose an exactly linked product, an approved package and a quantity from 1 to 9999. Add each package once.');return;
  }
  const already=items.filter(l=>!l.backorder&&catalog.price_stock_links.find(p=>p.mode===mode&&p.source_index===l.source_index)?.product_id===selectedLink.product_id).reduce((n,l)=>n+l.quantity*l.units_per_pack,0);
  if(!backorder&&qty*pack+already>selectedLink.available_units){setLineError('There are not enough available items for this selection. Mark the full line as a backorder to presell it.');return;}
  setItems(v=>[...v,{source_index:selectedRow.index,units_per_pack:pack,quantity:qty,backorder}]);setLineError('');setChecked(false);
 }
 async function prepare(){
  const p=SharedSaleData.safeParse({book_id:catalog.setup.book_id,binding_version:catalog.setup.binding_version,price_mode:mode,customer_name:name,customer_email:email.trim()?email.trim().toLowerCase():null,lines:items,reviewed:checked,...(mode==='top_tier'?{named_sheet:catalog.setup.top_tier?.reference}:{})});
  if(!p.success){setState({status:'invalid'});return;}
  setState(await reviewSharedPosSale({client:catalog.client_id,data:p.data}));
 }
 async function issue(){
  if(busy.current||!state.review)return;busy.current=true;
  const payload=original??{client:catalog.client_id,request:crypto.randomUUID(),review:state.review};
  try{
   try{sessionStorage.setItem(key,JSON.stringify(payload));}catch{setStorageError(true);return;}
   setOriginal(payload);const result=await issueSharedPosSale(payload);setState({...result,review:payload.review});
   if(result.status==='saved'&&result.receipt){sessionStorage.removeItem(key);router.push(`/fulfillment/shared-sales/${result.receipt.sale_id}?client=${catalog.client_id}`);}
   else if(['invalid','changed','denied'].includes(result.status)){sessionStorage.removeItem(key);setOriginal(null);}
  }catch{setState({status:'uncertain',review:payload.review});}finally{busy.current=false;}
 }
 const reviewed=state.review;
 const revision=Boolean(initial);
 const productHref=(sourceCode:string)=>`/fulfillment/products?client=${catalog.client_id}&search=${encodeURIComponent(sourceCode)}`;
 function updateLine(index:number,patch:Partial<SharedSaleItem>){setItems(v=>v.map((line,n)=>n===index?{...line,...patch}:line));setChecked(false);setState({status:'idle'});setLineError('');}
 return <section aria-label="Shared warehouse sale" className="mt-6 grid min-w-0 gap-5 text-slate-100">
  <div><h2 className="text-2xl font-semibold">{revision?'Revise regular invoice':'Sell from Fulfillment stock'}</h2><p className="mt-3 text-sm text-slate-300">Use the shared warehouse inventory at this business’s approved selling prices. {revision?'The original invoice stays unchanged; issuing this form creates a new reviewed invoice.':'This is a standard-price pickup invoice.'} Payment is recorded separately.</p><p className="mt-2 text-sm text-cyan-200">{catalog.stock.total} warehouse lots · {catalog.stock.rows.reduce((n,r)=>n+r.packages_available*r.units_per_pack,0).toLocaleString('en-US')} items currently available</p></div>
  {storageError?<p role="alert" className="text-amber-200">Allow browser session storage before issuing an invoice so an interrupted request can be recovered safely.</p>:null}
  {reviewed?<section className="grid min-w-0 gap-4 rounded-xl border border-cyan-700 bg-slate-900 p-5"><h3 className="text-xl font-semibold">Review invoice and stock</h3><p>{reviewed.request_input.customer_name} · {reviewed.request_input.customer_email??'No email entered'}</p><p>{quotePricePlanLabel(reviewed.request_input.price_mode)} · Pickup · Unpaid</p><ul className="grid gap-3">{reviewed.lines.map((l,i)=><li className="rounded-lg border border-slate-700 p-4" key={i}><p className="break-words font-semibold"><Link className="text-cyan-200 underline" target="_blank" rel="noopener noreferrer" href={productHref(l.source_code)}>{blendDisplayName(l.name,l.source_code)}</Link> · {l.specification}</p><p className="mt-2">{packLabel(l.units_per_pack)} × {l.quantity} · {money(l.line_total_cents)}</p><p className={`mt-2 text-sm ${l.backorder?'text-amber-200':'text-cyan-200'}`}>{l.backorder?`Entire line backordered — ${l.quantity*l.units_per_pack} items. Available singles stay separate.`:'Warehouse packages will be held for assembly and quality review.'}</p></li>)}</ul><dl className="grid grid-cols-2 gap-2"><dt>Products</dt><dd>{money(reviewed.subtotal_cents)}</dd><dt>Tax</dt><dd>{money(reviewed.tax_cents)}</dd><dt className="font-semibold">Total</dt><dd className="font-semibold">{money(reviewed.total_cents)}</dd></dl><p className="text-sm text-slate-300">Issuing saves the invoice and an unpaid order. Available source packages are held for packing; fully backordered lines take no stock. It does not charge the customer, confirm payment, or assert packing was completed.</p><div className="flex flex-wrap gap-3"><button className={button} disabled={!ready||pending||storageError} type="button" onClick={()=>startTransition(issue)}>{pending?'Checking original sale…':original?'Check original invoice':revision?'Issue revised unpaid invoice and hold stock':'Issue unpaid invoice and hold stock'}</button>{!original?<button className="min-h-11 rounded-lg border border-slate-600 px-4" type="button" disabled={pending} onClick={()=>setState({status:'idle'})}>Back to edit</button>:null}</div></section>:
  <form className="grid min-w-0 gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5" onSubmit={e=>{e.preventDefault();startTransition(prepare);}}><fieldset className="grid min-w-0 gap-4" disabled={!ready||pending||!!original}>
   <SharedSaleCustomerFields tenant={catalog.client_id} name={name} email={email} onName={setName} onEmail={setEmail}/>
   <label className="grid gap-2">Selling price plan<select aria-label="Shared sale price plan" className={field} value={mode} disabled={items.length>0} onChange={e=>{setMode(e.target.value as QuotePriceMode);setSelected('');setStockSearch('');}}><option value="retail">Retail</option><option value="tier_2">Tier 2</option>{catalog.setup.top_tier?<option value="top_tier">Top Tier</option>:null}</select></label>
   <QuoteProductPicker key={mode} rows={rows} value={selected} onChange={value=>{setSelected(value);if(quoteApprovedPrice(catalog.setup,mode,Number(value),pack)===null)setPack(1);}} onSearchChange={setStockSearch}/>
   {needsPrice.length?<section aria-label="Stock awaiting selling prices" className="grid gap-3 rounded-lg border border-amber-700 bg-slate-950 p-4"><h3 className="font-semibold text-amber-200">Stock found — selling-price setup needed</h3>{needsPrice.map(product=><p key={`${product.owner_id}:${product.product_id}`} className="break-words text-sm">{product.name} · {product.specification} · {product.available_units} items available. No approved {quotePricePlanLabel(mode)} price connection is ready.</p>)}<a className="min-h-11 text-cyan-200 underline" href={`/fulfillment/prices?client=${catalog.client_id}`}>Review selling prices</a></section>:null}
   {selectedRow?<p role="status" className="text-sm text-cyan-200">{selectedLink?`${available?.toLocaleString('en-US')} items available across warehouse packages.`:'This price identity is not yet connected to an exact shared warehouse product.'}</p>:null}
   <div className="grid gap-4 sm:grid-cols-2"><label className="grid gap-2">Package<select aria-label="Shared sale package" className={field} value={pack} onChange={e=>setPack(Number(e.target.value) as PackSize)}>{PACK_SIZES.filter(n=>!selectedRow||quoteApprovedPrice(catalog.setup,mode,selectedRow.index,n)!==null).map(n=><option key={n} value={n}>{packLabel(n)}</option>)}</select></label><label className="grid gap-2">Package quantity<input aria-label="Shared sale package quantity" className={field} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label></div>
   {selectedRow&&quoteApprovedPrice(catalog.setup,mode,selectedRow.index,pack)!==null?<p>{money(quoteApprovedPrice(catalog.setup,mode,selectedRow.index,pack)!)} per package · {quotePricePlanLabel(mode)}</p>:null}
   <label className="flex min-h-11 items-start gap-3"><input type="checkbox" checked={backorder} onChange={e=>setBackorder(e.target.checked)}/>Backorder this entire line, leaving existing available stock untouched.</label>
   <button type="button" className={button+' justify-self-start'} onClick={add}>Add product to invoice</button>{lineError?<p role="alert" className="text-amber-200">{lineError}</p>:null}
   <ul className="grid gap-3">{items.map((l,i)=>{const row=rows.find(r=>r.index===l.source_index)?.row;return <li key={i} className="rounded-lg border border-slate-700 p-4"><p className="break-words">{row?<Link className="text-cyan-200 underline" target="_blank" rel="noopener noreferrer" href={productHref(row.source_code)}>{blendDisplayName(row.name,row.source_code)}</Link>:'Product'} · {row?.specification}</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm">Package<select className={field} value={l.units_per_pack} onChange={e=>updateLine(i,{units_per_pack:Number(e.target.value) as PackSize})}>{PACK_SIZES.filter(n=>n===l.units_per_pack||quoteApprovedPrice(catalog.setup,mode,l.source_index,n)!==null).map(n=><option key={n} value={n}>{packLabel(n)}</option>)}</select></label><label className="grid gap-2 text-sm">Package quantity<input className={field} inputMode="numeric" value={l.quantity||''} onChange={e=>updateLine(i,{quantity:/^[1-9][0-9]{0,3}$/.test(e.target.value)?Number(e.target.value):0})}/></label></div><label className="mt-3 flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" checked={l.backorder} onChange={e=>updateLine(i,{backorder:e.target.checked})}/>Backorder this entire line</label><p className="mt-2 text-sm">{l.backorder?'Full line backorder':'Hold shared stock when issued'}</p><button type="button" className="min-h-11 text-cyan-200 underline" onClick={()=>{setItems(v=>v.filter((_,n)=>n!==i));setChecked(false);}}>Remove item {i+1}</button></li>;})}</ul>
   <label className="flex min-h-11 items-start gap-3"><input type="checkbox" required checked={checked} onChange={e=>setChecked(e.target.checked)}/>I reviewed this customer, price plan, package quantities and full-line backorders.</label>
   <button className={button+' justify-self-start'} disabled={!items.length||!checked}>{pending?'Checking current prices and stock…':'Review invoice'}</button>
  </fieldset></form>}
  {state.status==='invalid'?<p role="alert" className="text-amber-200">Check the customer, exact product connection, approved package, tax settings and quantities. No sale was issued.</p>:state.status==='changed'?<p role="alert" className="text-amber-200">Prices or stock changed. Return to edit and reload before issuing a new invoice.</p>:state.status==='denied'?<p role="alert" className="text-amber-200">An active company sales role and your approved supplier buyer connection are required. No new access was granted.</p>:state.status==='uncertain'?<p role="alert" className="text-amber-200">The original invoice needs confirmation. Use Check original invoice to recover it; do not create a duplicate.</p>:null}
 </section>;
}

