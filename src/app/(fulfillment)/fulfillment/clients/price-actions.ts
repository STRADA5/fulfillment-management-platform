'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {ClientSupplierSelection,ClientSupplierPriceMode} from '@/lib/fulfillment-access/client-pricing';
import {ClientPriceReceipt} from '@/lib/fulfillment-access/client-pricing';
export type AssignmentResult={status:'idle'|'invalid'|'unavailable'|'changed'|'denied'}|{status:'saved';mode:z.infer<typeof ClientSupplierPriceMode>;version:number};
export async function saveClientPriceAssignment(_:AssignmentResult,form:FormData):Promise<AssignmentResult>{
 const fields=['provider','client','actor','request','version','mode'];
 if(fields.some(key=>form.getAll(key).length!==1))return {status:'invalid'};
 const input=z.object({provider:z.uuid(),client:z.uuid(),actor:z.uuid(),request:z.uuid(),version:z.coerce.number().int().nonnegative().max(2147483646),mode:ClientSupplierSelection}).safeParse(Object.fromEntries(fields.map(key=>[key,form.get(key)])));
 if(!input.success)return {status:'invalid'};
 try{
  const client=await createSupabaseServerClient(),auth=await client.auth.getUser();
  if(auth.error||auth.data.user?.id!==input.data.actor)return {status:'denied'};
  const result=await client.rpc('set_client_selling_price',{p_provider:input.data.provider,p_client:input.data.client,p_mode:input.data.mode,p_expected_version:input.data.version,p_request:input.data.request});
  if(result.error)return {status:result.error.code==='40001'?'changed':result.error.code==='42501'?'denied':'unavailable'};
  const receipt=ClientPriceReceipt.safeParse(result.data);
  if(!receipt.success||receipt.data.provider_id!==input.data.provider||receipt.data.client_tenant_id!==input.data.client||receipt.data.actor_user_id!==input.data.actor||receipt.data.request_id!==input.data.request||receipt.data.price_mode!==input.data.mode||receipt.data.version!==input.data.version+1)return {status:'unavailable'};
  revalidatePath('/fulfillment/clients');revalidatePath('/fulfillment/purchasing');return {status:'saved',mode:receipt.data.price_mode,version:receipt.data.version};
 }catch{return {status:'unavailable'};}
}
