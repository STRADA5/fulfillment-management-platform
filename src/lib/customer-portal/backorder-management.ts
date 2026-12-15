import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
const id=z.uuid();
export const BackorderManagement=z.object({owner_id:id,orders:z.array(z.object({order_id:id,order_number:z.string(),account_name:z.string(),payment_status:z.string(),payment_review:z.boolean().default(false),total_cents:z.number().int().nonnegative(),allocated:z.boolean(),lines:z.array(z.object({id,product_name:z.string(),sku:z.string(),quantity:z.number().int().positive(),batches:z.array(z.object({id,lot:z.string(),expires_at:z.string(),quantity:z.number().int().positive()}))}))})).max(100)});
export type ManagedBackorder=z.infer<typeof BackorderManagement>['orders'][number];
export async function readBackorderManagement(owner:string){
 const {client}=await getFulfillmentAccessSession();
 try{const response=await client.rpc('read_supplier_backorders',{p_owner:owner});const parsed=BackorderManagement.safeParse(response.data);return !response.error&&parsed.success&&parsed.data.owner_id===owner?parsed.data:null;}catch{return null;}
}
