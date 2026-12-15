"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import {INVENTORY_CATEGORIES,categoryLabel} from "@/lib/fulfillment-inventory/categories";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
import {setOpeningCategory,type OpeningCategoryState} from "./category-action";
export function OpeningCategoryForm({tenant,importId,row,version,category,request}:{tenant:string;importId:string;row:number;version:number;category:string|null;request:string}){
 const [selected,setSelected]=useState(category??""),original=useRef<FormData|null>(null),busy=useRef(false),ready=useFormReady();
 const [state,submit,pending]=useActionState(async(previous:OpeningCategoryState,form:FormData)=>{try{const next=await setOpeningCategory({},original.current??form);return previous.uncertain&&!next.saved?{...next,uncertain:true}:next;}catch{return {error:"Connection interrupted. Retry the same category update.",uncertain:true};}finally{busy.current=false;}},{} as OpeningCategoryState);
 if(state.saved)return <p role="status" className="mt-3 text-sm text-emerald-300">Category saved: {categoryLabel(state.saved.category)}. <a className="underline" href={`/fulfillment/inventory/opening-counts?client=${tenant}&import=${importId}`}>Reload list</a></p>;
 return <details className="mt-2"><summary className="min-h-11 cursor-pointer py-3 text-sm text-cyan-200">{category?"Change category":"Choose category"}</summary><form className="mt-3 grid max-w-md gap-3" onSubmit={e=>{e.preventDefault();if(!ready||busy.current||pending)return;original.current??=new FormData(e.currentTarget);busy.current=true;startTransition(()=>submit(original.current!));}}>
 <input type="hidden" name="tenant" value={tenant}/><input type="hidden" name="import" value={importId}/><input type="hidden" name="row" value={row}/><input type="hidden" name="version" value={version}/><input type="hidden" name="request" value={request}/>
 <label className="grid gap-2 text-sm">Category<select required aria-label="Category" name="category" value={selected} disabled={!ready||pending||!!original.current} onChange={e=>setSelected(e.target.value)} className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100"><option value="">Choose category</option>{INVENTORY_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
 {state.error?<p role="alert" className="text-sm text-amber-200">{state.error}</p>:null}<button disabled={!ready||pending} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?"Saving…":original.current?"Check or finish this update":"Save category"}</button></form></details>;
}
