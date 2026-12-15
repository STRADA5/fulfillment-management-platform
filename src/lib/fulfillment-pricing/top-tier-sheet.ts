import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
const amount=z.number().int().positive().max(1000000000).nullable();
export const TopTierSheet=z.strictObject({configured:z.literal(true),seller_tenant_id:z.uuid(),plan_name:z.literal('Top Tier'),version:z.number().int().positive(),currency:z.literal('USD'),checkout_configured:z.boolean(),rows:z.array(z.strictObject({source_code:z.string().min(1).max(200),name:z.string().min(1).max(500),specification:z.string().min(1).max(1000),prices:z.strictObject({single:amount,six:amount,ten:amount,twelve:amount,hundred:amount.nullable().optional()})})).max(1000)});
export async function readTopTierSheet(seller:string){
 const session=await getFulfillmentAccessSession();
 try{const result=await session.client.rpc('read_vitality_top_tier_sheet',{p_seller:seller});const parsed=TopTierSheet.safeParse(result.data);return !result.error&&parsed.success&&parsed.data.seller_tenant_id===seller?parsed.data:null;}catch{return null;}
}
