"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import type {z} from "zod";
import type {ProductTaxCode,StripeProductTaxCode} from "@/lib/fulfillment-tax/product-codes";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
import {saveProductTaxCode,type ProductTaxCodeState} from "./actions";
export function ProductTaxCodeForm({current,provider,codes,request}:{current:z.infer<typeof ProductTaxCode>;provider:string;codes:z.infer<typeof StripeProductTaxCode>[];request:string}){
 const [search,setSearch]=useState(""),[choice,setChoice]=useState(current.tax_code??""),original=useRef<FormData|null>(null),busy=useRef(false),ready=useFormReady();
 const [state,submit,pending]=useActionState(async(previous:ProductTaxCodeState,form:FormData)=>{try{const next=await saveProductTaxCode({},original.current??form);return previous.uncertain&&!next.saved?{...next,uncertain:true}:next;}catch{return {error:"Connection interrupted. Retry the same category.",uncertain:true};}finally{busy.current=false;}},{} as ProductTaxCodeState);
 if(state.saved)return <section role="status" className="mt-6 rounded-xl border border-emerald-600 p-5"><h2 className="font-semibold">Product tax category saved</h2><p className="mt-2">{state.saved.label}</p><a className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/products/category?client=${current.tenant_id}&product=${current.product_id}`}>Return to product settings</a></section>;
 const visible=codes.filter(c=>c.id===choice||`${c.name} ${c.description}`.toLowerCase().includes(search.trim().toLowerCase())),selected=codes.find(c=>c.id===choice);
 const field="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100";
 return <form className="mt-6 grid min-w-0 max-w-2xl gap-4" onSubmit={e=>{e.preventDefault();if(!ready||busy.current||pending)return;original.current??=new FormData(e.currentTarget);busy.current=true;startTransition(()=>submit(original.current!));}}>
 {Object.entries({tenant:current.tenant_id,product:current.product_id,provider,version:String(current.version),request}).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
 <fieldset disabled={!ready||pending||!!original.current} className="grid min-w-0 gap-4"><label className="grid gap-2">Find a tax category<input aria-label="Find a tax category" value={search} onChange={e=>setSearch(e.target.value)} className={field} placeholder="For example, cosmetics"/></label><label className="grid gap-2">Product tax category<select aria-label="Product tax category" name="code" value={choice} onChange={e=>setChoice(e.target.value)} className={field} required><option value="">Choose the closest accurate description</option>{visible.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>{selected?<p className="text-sm text-slate-300">{selected.description}</p>:null}</fieldset>
 {state.error?<p role="alert" className="text-sm text-amber-200">{state.error}</p>:null}<button disabled={!ready||pending||!choice} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?"Saving…":original.current?"Check or finish this category":"Save tax category"}</button></form>;
}
