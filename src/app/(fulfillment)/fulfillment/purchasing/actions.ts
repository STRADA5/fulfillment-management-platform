"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { PurchaseReceipt } from "@/lib/client-purchasing/contracts";

export type PurchaseFormResult = { status: "idle" | "invalid" | "denied" | "changed" | "unavailable" | "saved"; uncertain?:boolean; receipt?: z.infer<typeof PurchaseReceipt> };
const scope = { actor: z.uuid(), client: z.uuid(), request: z.uuid() };
const integer = z.string().regex(/^(0|[1-9][0-9]*)$/).transform(Number).pipe(z.number().int().min(0).max(2147483647));
function readFields(form: FormData, names: string[]) {
  return names.some(name => form.getAll(name).length !== 1) ? null : Object.fromEntries(names.map(name => [name,form.get(name)]));
}
function failure(error: { code?: string } | null): PurchaseFormResult {
  return { status: error?.code === "42501" ? "denied" : ["40001","23505"].includes(error?.code ?? "") ? "changed" : error?.code === "22023" || error?.code === "23514" ? "invalid" : "unavailable" };
}
async function receivePurchase(form: FormData): Promise<PurchaseFormResult> {
  const names=["actor","client","request","line","mapping","location","version","total","notes","labelsChecked"];
  const parsed=z.strictObject({...scope,line:z.uuid(),mapping:z.uuid(),location:z.uuid(),version:integer,total:integer.refine(n=>n>0),notes:z.string().max(2000),labelsChecked:z.literal("on")}).safeParse(readFields(form,names));
  if(!parsed.success)return{status:"invalid"};
  const value=parsed.data;
  try{
    const {client,user}=await getFulfillmentAccessSession();if(user.id!==value.actor)return{status:"denied"};
    const response=await client.rpc("receive_client_purchase_packages",{p_client:value.client,p_line:value.line,p_mapping:value.mapping,p_location:value.location,p_expected_version:value.version,p_total_received:value.total,p_labels_checked:true,p_notes:value.notes,p_request:value.request});
    if(response.error)return failure(response.error);
    const result=PurchaseReceipt.safeParse(response.data);
    if(!result.success||result.data.client_id!==value.client||result.data.source_line_id!==value.line||result.data.total_received!==value.total||result.data.version!==value.version+1)return{status:"unavailable"};
    revalidatePath("/fulfillment/purchasing");revalidatePath("/fulfillment/receiving");
    return{status:"saved",receipt:result.data};
  }catch{return{status:"unavailable"};}
}
async function acceptConnection(form:FormData):Promise<PurchaseFormResult>{
 const names=["actor","client","request","link","version","reviewed"];
 const parsed=z.strictObject({...scope,link:z.uuid(),version:integer.refine(n=>n>0),reviewed:z.literal("on")}).safeParse(readFields(form,names));if(!parsed.success)return{status:"invalid"};
 const v=parsed.data;try{const{client,user}=await getFulfillmentAccessSession();if(user.id!==v.actor)return{status:"denied"};const r=await client.rpc("accept_client_supplier_account",{p_client:v.client,p_link:v.link,p_version:v.version,p_request:v.request});if(r.error)return failure(r.error);if(r.data?.id!==v.link||r.data.client_id!==v.client||r.data.status!=="active"||r.data.version!==v.version+1)return{status:"unavailable"};revalidatePath('/fulfillment/purchasing');return{status:'saved'};}catch{return{status:'unavailable'};}
}
function retain(previous:PurchaseFormResult,next:PurchaseFormResult):PurchaseFormResult{return {...next,uncertain:next.status!=='saved'&&(previous.uncertain===true||next.status==='unavailable')};}
export async function receiveClientPurchase(previous:PurchaseFormResult,form:FormData){return retain(previous,await receivePurchase(form));}
export async function acceptSupplierConnection(previous:PurchaseFormResult,form:FormData){return retain(previous,await acceptConnection(form));}
export async function mapSupplierSku(previous:PurchaseFormResult,form:FormData):Promise<PurchaseFormResult>{
 const parsed=z.strictObject({...scope,link:z.uuid(),source:z.uuid(),destination:z.uuid(),reviewed:z.literal('on')}).safeParse(readFields(form,['actor','client','request','link','source','destination','reviewed']));
 if(!parsed.success)return retain(previous,{status:'invalid'});
 const v=parsed.data;try{const{client,user}=await getFulfillmentAccessSession();if(user.id!==v.actor)return retain(previous,{status:'denied'});const r=await client.rpc('map_client_supplier_sku',{p_client:v.client,p_link:v.link,p_source:v.source,p_destination:v.destination,p_reviewed:true,p_request:v.request});if(r.error)return retain(previous,failure(r.error));if(!z.strictObject({id:z.uuid(),client_id:z.literal(v.client)}).safeParse(r.data).success)return retain(previous,{status:'unavailable'});revalidatePath('/fulfillment/purchasing');return {status:'saved'};}catch{return retain(previous,{status:'unavailable'});}
}
export async function proposeSupplierConnection(previous:PurchaseFormResult,form:FormData):Promise<PurchaseFormResult>{
 const parsed=z.strictObject({...scope,account:z.uuid(),code:z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),reviewed:z.literal('on')}).safeParse(readFields(form,['actor','client','request','account','code','reviewed']));if(!parsed.success)return retain(previous,{status:'invalid'});
 const v=parsed.data;try{const{client,user}=await getFulfillmentAccessSession();if(user.id!==v.actor)return retain(previous,{status:'denied'});const r=await client.rpc('propose_client_supplier_account',{p_supplier:v.client,p_client_code:v.code,p_account:v.account,p_request:v.request});if(r.error)return retain(previous,failure(r.error));if(!z.strictObject({id:z.uuid(),client_id:z.uuid(),status:z.literal('pending'),version:z.literal(1)}).safeParse(r.data).success)return retain(previous,{status:'unavailable'});revalidatePath('/fulfillment/purchasing');return {status:'saved'};}catch{return retain(previous,{status:'unavailable'});}
}
