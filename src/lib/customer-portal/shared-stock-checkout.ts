import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';

const id=z.uuid();
const cents=z.number().int().nonnegative().max(2_000_000_000);
const pack=z.union([z.literal(6),z.literal(10),z.literal(12),z.literal(100)]);
const quantity=z.number().int().min(1).max(100000);
const offer=z.object({variant_id:id,name:z.string(),sku:z.string(),size:pack,unit_price_cents:cents,maximum_quantity:quantity});
const review=z.looseObject({account_id:id,total_cents:cents,subtotal_cents:cents,shipping_cents:cents,tax_cents:cents,currency:z.literal('USD'),
 lines:z.array(z.looseObject({variant_id:id,sku:z.string(),size:pack,quantity,unit_price_cents:cents})).min(1).max(50)});
const document=z.object({request_id:id,review,status:z.enum(['awaiting_assembly','awaiting_quality_review','assembly_hold_changed','confirmed','cancelled']),
 can_confirm:z.boolean(),can_cancel:z.boolean().optional(),order_number:z.string().optional(),payment_status:z.string().optional(),
 test_payment_started:z.boolean().optional(),live_payment_provider:id.nullable().optional(),live_payment_started:z.boolean().optional()});
const envelope=z.object({account_id:id,actor_id:id,request_id:id.optional(),offers:z.array(offer).optional(),review:review.optional(),document:document.nullable().optional()});
export type SharedStockOffer=z.infer<typeof offer>;
export type SharedStockReview=z.infer<typeof review>;
export type SharedStockDocument=z.infer<typeof document>;
export type SharedStockActionState={review?:SharedStockReview;document?:SharedStockDocument;error?:string;uncertain?:boolean};

export async function sharedStockRpc(account:string,request:string|null,operation:'list'|'review'|'hold'|'read'|'confirm'|'cancel',payload:unknown=null,actor?:string){
 const {client,user}=await getCustomerPortalSession();
 if(actor&&actor!==user.id)throw Error('Sign-in changed');
 const {data,error}=await client.rpc('shared_stock_checkout',{p_account:account,p_request:request,p_operation:operation,p_payload:payload});
 const result=envelope.safeParse(data);
 if(error||!result.success||result.data.actor_id!==user.id||result.data.account_id!==account||
   (request&&result.data.request_id!==request)||
   (result.data.document&&(result.data.document.request_id!==request||result.data.document.review.account_id!==account))||
   (result.data.review&&result.data.review.account_id!==account))throw Error('Shared stock unavailable');
 return result.data;
}
