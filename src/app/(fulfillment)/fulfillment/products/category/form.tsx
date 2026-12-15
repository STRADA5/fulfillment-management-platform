"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import {z} from "zod";
import {INVENTORY_CATEGORIES,defaultTaxTreatment,ProductCategorySettings,type InventoryCategory,type CategorySaveState} from "@/lib/fulfillment-inventory/categories";
import {saveItemCategory} from "./actions";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
const field="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100";
export function ItemCategoryForm({settings,request}:{settings:z.infer<typeof ProductCategorySettings>;request:string}){
 const [category,setCategory]=useState(settings.category??""),[tax,setTax]=useState(settings.tax_treatment),[reference,setReference]=useState(settings.exemption_reference??"");
 const original=useRef<FormData|null>(null),busy=useRef(false),ready=useFormReady();
 const [state,submit,pending]=useActionState(async(previous:CategorySaveState,form:FormData)=>{
   try{const next=await saveItemCategory({},original.current??form);return previous.uncertain&&!next.saved?{...next,uncertain:true}:next;}
   catch{return {error:"Connection interrupted. Check or finish this same update.",uncertain:true};}
   finally{busy.current=false;}
 },{} as CategorySaveState);
 if(state.saved)return <section role="status" className="mt-6 rounded-xl border border-emerald-600 p-5"><p>Category and tax treatment saved.</p><a className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/products?client=${settings.tenant_id}`}>Back to products</a></section>;
 return <form className="mt-6 grid max-w-xl gap-5" onSubmit={e=>{e.preventDefault();if(busy.current||pending||!ready)return;original.current??=new FormData(e.currentTarget);busy.current=true;startTransition(()=>submit(original.current!));}}>
  <input type="hidden" name="tenant" value={settings.tenant_id}/><input type="hidden" name="product" value={settings.product_id}/><input type="hidden" name="version" value={settings.version}/><input type="hidden" name="expectedCategoryId" value={settings.category_id??""}/><input type="hidden" name="request" value={request}/>
  <fieldset disabled={!ready||pending||!!original.current} className="grid min-w-0 gap-5 disabled:opacity-70">
   <label className="grid gap-2">Category<select required className={field} aria-label="Category" name="category" value={category} onChange={e=>{const value=e.target.value as InventoryCategory;setCategory(value);setTax(defaultTaxTreatment(value));setReference("");}}><option value="">Choose category</option>{INVENTORY_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
   <label className="grid gap-2">Tax treatment<select className={field} aria-label="Tax treatment" name="taxTreatment" value={tax} onChange={e=>{setTax(e.target.value as typeof tax);setReference("");}}><option value="review">Needs review before sale</option><option value="taxable">Taxable</option><option value="exempt">Exempt — reference required</option></select></label>
   {tax==="exempt"?<label className="grid gap-2">Exemption reference<input className={field} required maxLength={200} name="exemptionReference" value={reference} onChange={e=>setReference(e.target.value)}/></label>:<input type="hidden" name="exemptionReference" value=""/>}
  </fieldset>
  <p className="text-sm text-slate-300">Medical Supplies and Cosmetics default to taxable. Tax rates and collection locations are configured separately. This category does not change the product’s regulatory classification.</p>
  {state.error?<p role="alert" className="text-sm text-amber-200">{state.error}</p>:null}
  <button disabled={!ready||pending} className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?"Saving…":original.current?"Check or finish this update":"Save category and tax treatment"}</button>
 </form>;
}
