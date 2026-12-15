'use client';
import {isActiveCatalogRow} from '@/lib/fulfillment-pricing/catalog-editor';
import {startTransition,useEffect,useState} from 'react';
import {saveCompanyPriceRevision} from '@/app/(fulfillment)/fulfillment/prices/actions';
import type {ApprovedPosPrices} from '@/lib/fulfillment-pos/approved-prices';
import {CompanyEditInput,calculatePacks,calculatePrice,proportionalRules,pricePacks,matchingWholesaleRow,type CompanyEditState,type CompanyPriceChange,type Formula,CompanyEditorAccess} from '@/lib/fulfillment-pricing/company-editor';
import type {z} from 'zod';
import {WorkspaceText} from '@/components/localization/workspace-language';

type Book=Extract<ApprovedPosPrices,{configured:true}>;
type Access=Extract<z.infer<typeof CompanyEditorAccess>,{allowed:true}>;
const money=(n:number|null)=>n===null?'':(n/100).toFixed(2);
const parseMoney=(s:string)=>/^\d{1,8}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):null;
const label=(r:{source_code:string;name:string;specification:string})=>`${r.name} · ${r.specification} · ${r.source_code}`;
const clean=(r:Book['retail_rows'][number])=>({source_code:r.source_code,name:r.name,specification:r.specification,prices:{...r.prices},...(r.material_prices?{material_prices:{...r.material_prices}}:{})});
const cleanWholesale=(r:Book['wholesale_rows'][number])=>({source_code:r.source_code,name:r.name,specification:r.specification,tier_2:{...r.tier_2},tier_3:{...r.tier_3}});
const baseRules=(retail:CompanyPriceChange['retail'],wholesale:CompanyPriceChange['wholesale'],cost:number|null):CompanyPriceChange['rules']=>({
 retail:cost&&retail?proportionalRules(retail.prices,cost):null,tier_2:cost&&wholesale?proportionalRules(wholesale.tier_2,cost):null,tier_3:cost&&wholesale?proportionalRules(wholesale.tier_3,cost):null,
 materials:cost&&retail?.material_prices?{six:{numerator:retail.material_prices.six,denominator:cost,fee_cents:0},twelve:{numerator:retail.material_prices.twelve,denominator:cost,fee_cents:0}}:null,
});
export function CompanyPriceEditor({book,access,actor}:{book:Book;access:Access;actor:string}){
 const [selection,setSelection]=useState(''),[change,setChange]=useState<CompanyPriceChange|null>(null),[pending,setPending]=useState(false),[result,setResult]=useState<CompanyEditState>({status:'idle'}),[stored,setStored]=useState<z.infer<typeof CompanyEditInput>|null>(null),[storageReady,setStorageReady]=useState(false);
 const [invalidFields,setInvalidFields]=useState<Record<string,boolean>>({});
 const invalid=Object.values(invalidFields).some(Boolean);
 const mark=(field:string,bad:boolean)=>setInvalidFields(values=>({...values,[field]:bad}));
 const key=`company-price-save:${actor}:${book.seller_tenant_id}`;
 useEffect(()=>{try{const raw=localStorage.getItem(key);if(raw){const v=CompanyEditInput.parse(JSON.parse(raw));if(v.seller!==book.seller_tenant_id)throw Error();setStored(v);setResult({status:'uncertain'});}setStorageReady(true);}catch{setStorageReady(false);}},[key,book.seller_tenant_id]);
 const locked=pending||!!stored||result.status==='saved'||result.status==='changed'||result.status==='denied';
 const costUnit=change?.retail_index!=null?book.retail_rows[change.retail_index]?.sale_unit_label:change?.wholesale_index!=null?book.wholesale_rows[change.wholesale_index]?.sale_unit_label:undefined;
 function choose(value:string,wholesaleIndex?:number|null){
  const [kind,n]=value.split(':'),index=Number(n);setSelection(value);setResult({status:'idle'});setInvalidFields({});
  const existing=access.cost_profiles.find(p=>kind==='retail'?p.retail_index===index:p.wholesale_index===index);
  const ri=kind==='retail'?index:existing?.retail_index??null;
  const wi=wholesaleIndex!==undefined?wholesaleIndex:existing?existing.wholesale_index:kind==='wholesale'?index:matchingWholesaleRow(book.retail_rows[index],book.wholesale_rows);
  const retail=ri===null?null:clean(book.retail_rows[ri]),wholesale=wi===null?null:cleanWholesale(book.wholesale_rows[wi]);
  const cost=existing?.cost_cents??(book.can_view_costs&&ri!==null?book.cost_references[ri]?.actual_cost_ten_cents??null:null);
  setChange({retail_index:ri,wholesale_index:wi,retail,wholesale,cost_cents:cost,cost_version:existing?.version??0,behavior:cost?'recalculate':'manual',rules:existing?.rules??baseRules(retail,wholesale,cost)});
 }
 function updatePrices(section:'retail'|'tier_2'|'tier_3'|'materials',pack:string,text:string){
  if(!change)return;const value=parseMoney(text);mark(`${section}:${pack}`,value===null||value<1||value>1000000000);if(value===null||value<1||value>1000000000)return;
  const v=structuredClone(change);v.behavior='manual';
  if(section==='retail'&&v.retail)v.retail.prices[pack as typeof pricePacks[number]]=value;
  else if(section==='materials'&&v.retail?.material_prices)v.retail.material_prices[pack as 'six'|'twelve']=value;
  else if((section==='tier_2'||section==='tier_3')&&v.wholesale)v.wholesale[section][pack as typeof pricePacks[number]]=value;
  const group=v.rules[section] as Record<string,Formula|null>|null;if(group&&v.cost_cents)group[pack]={numerator:value,denominator:v.cost_cents,fee_cents:0};setChange(v);
 }
 function costChange(text:string){if(!change)return;const cost=text===''?null:parseMoney(text);mark('cost',text!==''&&(!cost||cost>1000000000));if(text!==''&&(!cost||cost>1000000000))return;
  const v=structuredClone(change);v.cost_cents=cost;
  if(v.behavior==='recalculate'&&cost){try{if(v.retail&&v.rules.retail)v.retail.prices=calculatePacks(cost,v.rules.retail);if(v.retail?.material_prices&&v.rules.materials)v.retail.material_prices={six:calculatePrice(cost,v.rules.materials.six),twelve:calculatePrice(cost,v.rules.materials.twelve)};if(v.wholesale&&v.rules.tier_2&&v.rules.tier_3){v.wholesale.tier_2=calculatePacks(cost,v.rules.tier_2);v.wholesale.tier_3=calculatePacks(cost,v.rules.tier_3);}}catch{setResult({status:'invalid'});return;}}
  else v.rules=baseRules(v.retail,v.wholesale,cost);
  setChange(v);
 }
 function behaviorChange(behavior:CompanyPriceChange['behavior']){if(!change)return;const v=structuredClone(change);v.behavior=behavior;
  if(behavior==='keep'){v.retail=v.retail_index===null?null:clean(book.retail_rows[v.retail_index]);v.wholesale=v.wholesale_index===null?null:cleanWholesale(book.wholesale_rows[v.wholesale_index]);v.rules=baseRules(v.retail,v.wholesale,v.cost_cents);}
  if(behavior==='recalculate'){
   const p=access.cost_profiles.find(p=>p.retail_index===v.retail_index&&p.wholesale_index===v.wholesale_index);
   const originalCost=book.can_view_costs&&v.retail_index!==null?book.cost_references[v.retail_index]?.actual_cost_ten_cents:null;
   if((!p?.cost_cents&&!originalCost)||!v.cost_cents){setResult({status:'invalid'});return;}
   v.rules=p?.cost_cents?p.rules:baseRules(v.retail_index===null?null:clean(book.retail_rows[v.retail_index]),v.wholesale_index===null?null:cleanWholesale(book.wholesale_rows[v.wholesale_index]),originalCost??null);
   try{if(v.retail&&v.rules.retail)v.retail.prices=calculatePacks(v.cost_cents,v.rules.retail);if(v.retail?.material_prices&&v.rules.materials)v.retail.material_prices={six:calculatePrice(v.cost_cents,v.rules.materials.six),twelve:calculatePrice(v.cost_cents,v.rules.materials.twelve)};if(v.wholesale&&v.rules.tier_2&&v.rules.tier_3){v.wholesale.tier_2=calculatePacks(v.cost_cents,v.rules.tier_2);v.wholesale.tier_3=calculatePacks(v.cost_cents,v.rules.tier_3);}}catch{setResult({status:'invalid'});return;}
  }setResult({status:'idle'});setChange(v);
 }
 function formulaChange(section:keyof CompanyPriceChange['rules'],pack:string,field:keyof Formula,value:string){
  const bad=!/^\d{1,10}$/.test(value)||Number(value)>1000000000||(field==='denominator'&&Number(value)<1);mark(`${section}:${pack}:${field}`,bad);if(!change?.cost_cents||bad)return;const v=structuredClone(change),group=v.rules[section] as Record<string,Formula|null>|null;
  if(!group?.[pack])return;group[pack]![field]=Number(value);v.behavior='manual';
  try{const price=calculatePrice(v.cost_cents!,group[pack]!);if(section==='retail'&&v.retail)v.retail.prices[pack as typeof pricePacks[number]]=price;
   else if(section==='materials'&&v.retail?.material_prices)v.retail.material_prices[pack as 'six'|'twelve']=price;
   else if((section==='tier_2'||section==='tier_3')&&v.wholesale)v.wholesale[section][pack as typeof pricePacks[number]]=price;
  }catch{setResult({status:'invalid'});return;}setResult({status:'idle'});setChange(v);
 }
 async function save(){if(!storageReady||pending||invalid)return;const input=stored??CompanyEditInput.safeParse({seller:book.seller_tenant_id,book:book.book_id,bindingVersion:access.binding_version,request:crypto.randomUUID(),change}).data;if(!input){setResult({status:'invalid'});return;}
  try{localStorage.setItem(key,JSON.stringify(input));setStored(input);}catch{setStorageReady(false);return;}
  setPending(true);const response=await saveCompanyPriceRevision(input);setResult(response);setPending(false);
  if(response.status!=='uncertain'){try{localStorage.removeItem(key);}catch{/* Keep the verified receipt visible. A later replay is safe. */}setStored(null);}
 }
 function fields(section:'retail'|'tier_2'|'tier_3'|'materials',title:string,prices:Record<string,number|null>){return <fieldset className="mt-4 rounded-xl border border-slate-700 p-4"><legend><WorkspaceText text={title}/></legend><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(prices).map(([pack,price])=><label key={pack} className="grid gap-2 text-sm">{pack==='hundred'?'Box of 100':pack==='single'?<WorkspaceText text="Single"/>:`${section==='materials'?'Kit + materials':'Kit'} ${pack==='six'?6:pack==='ten'?10:pack==='twelve'?12:pack}`}<input key={`${selection}:${section}:${pack}:${price}`} aria-label={`${title} ${pack}`} type="text" inputMode="decimal" defaultValue={money(price)} placeholder={price===null?'Not quoted':undefined} disabled={locked||price===null||change?.behavior!=='manual'} onBlur={e=>updatePrices(section,pack,e.target.value)} className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 disabled:opacity-60"/></label>)}</div></fieldset>;}
 return <details id="company-price-editor" className="mt-6 rounded-xl border border-cyan-700 bg-slate-900 p-4"><summary className="min-h-11 cursor-pointer py-3 font-semibold"><WorkspaceText text="Edit selling prices and costs"/></summary>
  <p className="my-3 text-sm text-slate-300"><WorkspaceText text="Existing invoices and orders in fulfillment keep their original prices. Changes apply to new invoices."/></p>
  {access.shared_master?<p className="mb-3 text-sm text-amber-200">This is the supplier master: new prices also update clients’ assigned purchase prices and workspaces still sharing this book.</p>:<p className="mb-3 text-sm text-slate-300">Edit only this company’s selling prices and recorded purchase costs. The supplier’s prices and private costs stay separate.</p>}
  {!storageReady?<p role="alert">Browser storage is required to recover a price save safely. Enable storage and reload.</p>:null}
  {stored?<p role="alert">A previous save needs confirmation. Check that original save before editing another item.</p>:null}
  <label className="grid min-w-0 gap-2">Product<select aria-label="Product" value={selection} disabled={locked} onChange={e=>choose(e.target.value)} className="min-h-11 w-full min-w-0 max-w-full rounded-lg border border-slate-600 bg-slate-950 px-3"><option value="" disabled>Choose a product and price section</option><optgroup label="Retail">{book.retail_rows.map((r,i)=>isActiveCatalogRow(r)?<option key={i} value={`retail:${i}`}>{label(r)}</option>:null)}</optgroup><optgroup label="Wholesale">{book.wholesale_rows.map((r,i)=>isActiveCatalogRow(r)?<option key={i} value={`wholesale:${i}`}>{label(r)}</option>:null)}</optgroup></select></label>
  {change?<>
   {change.retail&&change.cost_version===0&&book.wholesale_rows.length?<label className="mt-4 grid gap-2">Also recalculate this wholesale product (optional; verify the strength)<select value={change.wholesale_index??''} disabled={locked} onChange={e=>choose(selection,e.target.value===''?null:Number(e.target.value))} className="min-h-11 max-w-full rounded-lg border border-slate-600 bg-slate-950 px-3"><option value="">Keep wholesale separate</option>{book.wholesale_rows.map((r,i)=>isActiveCatalogRow(r)?<option key={i} value={i}>{label(r)}</option>:null)}</select></label>:null}
   <label className="mt-4 grid max-w-sm gap-2">{costUnit?`Your recorded purchase cost · 10 × ${costUnit}`:book.can_view_costs?'Your actual cost · kit 10':'Your recorded purchase cost · kit 10'}<input key={`${selection}:cost`} type="text" inputMode="decimal" defaultValue={money(change.cost_cents)} disabled={locked} onBlur={e=>costChange(e.target.value)} className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3"/></label>
   {costUnit?<p className="mt-2 text-xs text-slate-300">This formula reference is the cost of ten stock units. It does not create a ten-unit package. The available packages and their selling prices are listed below.</p>:null}
   <p className="mt-2 text-xs text-slate-300">Reference only; this is never a checkout price. Recording your purchase cost does not change what your supplier charges you.</p>
   <label className="mt-4 grid max-w-lg gap-2">When saving this cost<select value={change.behavior} disabled={locked} onChange={e=>behaviorChange(e.target.value as CompanyPriceChange['behavior'])} className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3"><option value="manual">Use the selling prices I enter below</option><option value="keep">Keep current selling prices</option><option value="recalculate" disabled={!change.cost_cents||(!access.cost_profiles.find(p=>p.retail_index===change.retail_index&&p.wholesale_index===change.wholesale_index)?.cost_cents&&!(book.can_view_costs&&change.retail_index!==null&&book.cost_references[change.retail_index]?.actual_cost_ten_cents))}>Recalculate using saved formulas</option></select></label>
   {change.retail?fields('retail','Retail',change.retail.prices):null}{change.retail?.material_prices?fields('materials','With materials',change.retail.material_prices):null}{change.wholesale?<>{fields('tier_2','Tier 2',change.wholesale.tier_2)}{fields('tier_3','Tier 3',change.wholesale.tier_3)}</>:null}
   <details className="mt-4"><summary className="min-h-11 cursor-pointer py-3">Price formulas</summary><p className="text-sm text-slate-300">First save records each current selling price divided by your recorded cost. Later cost changes use those ratios. Manual prices or “Keep current” replace the ratios with your chosen prices at the new cost. You can also edit a formula below: cost × multiplier ÷ divisor + fee in cents. The price preview updates before saving.</p>{Object.entries(change.rules).map(([section,rules])=>rules?<div key={section} className="mt-3"><h3>{section==='retail'?'Retail':section==='materials'?'With materials':section==='tier_2'?'Tier 2':'Tier 3'}</h3>{Object.entries(rules).map(([pack,rule])=>rule?<fieldset key={pack} className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-slate-700 p-3 sm:grid-cols-3"><legend>{pack}</legend>{(['numerator','denominator','fee_cents'] as const).map(field=><label key={field} className="grid gap-1 text-xs">{field==='numerator'?'Multiplier':field==='denominator'?'Divisor':'Fee (cents)'}<input key={`${selection}:${section}:${pack}:${field}:${rule[field]}`} type="number" min={field==='denominator'?1:0} max={1000000000} step={1} disabled={locked} defaultValue={rule[field]} onBlur={e=>formulaChange(section as keyof CompanyPriceChange['rules'],pack,field,e.target.value)} className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3"/></label>)}</fieldset>:null)}</div>:null)}</details>
  </>:null}
  {invalid?<p role="alert">Enter valid positive amounts and formulas before saving.</p>:null}
  {result.status==='saved'?<p role="status" className="mt-4 text-emerald-200">Prices saved for new invoices. Existing invoices are unchanged. <a className="underline" href={`/fulfillment/prices?client=${book.seller_tenant_id}`}>Reload prices before another edit</a>.</p>:<button type="button" onClick={()=>startTransition(()=>save())} disabled={pending||invalid||!storageReady||(!change&&!stored)||['changed','denied'].includes(result.status)} className="mt-5 min-h-11 rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-50">{pending?'Saving…':stored?'Check or finish original save':'Save reviewed prices'}</button>}
  {result.status==='changed'?<p role="alert">Prices or access changed. Reload and review before saving again.</p>:result.status==='denied'?<p role="alert">An active company owner or pricing manager is required.</p>:result.status==='invalid'?<p role="alert">Check the product, package prices, purchase cost, and formulas. Nothing was saved.</p>:result.status==='uncertain'?<p role="alert">Save not confirmed. Check the original save above; do not start a second request.</p>:null}
 </details>;
}
