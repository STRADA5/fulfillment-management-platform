import {z} from 'zod';
const uuid=z.uuid(),same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const line=z.strictObject({reservation_id:uuid,order_item_id:uuid,variant_id:uuid,batch_id:uuid,
 quantity:z.number().int().min(1).max(100000),product_name:z.string(),variant_name:z.string(),sku:z.string().nullable(),release_ledger_id:uuid});
export const CustomerCancellationSchema=z.strictObject({order_id:uuid,tenant_id:uuid,account_id:uuid,actor_user_id:uuid,request_id:uuid,
 submission_request_id:uuid,order_number:z.string().min(1).max(100),portal:z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),
 linked_order_id:uuid,cancellation_event_id:uuid,audit_id:uuid,created_at:z.iso.datetime({offset:true}),
 snapshot:z.strictObject({order_status_at_cancellation:z.literal('cancelled'),payment_status_at_cancellation:z.literal('pending'),
  linked_status_at_cancellation:z.literal('cancelled'),hold_code_at_cancellation:z.null(),currency:z.literal('USD'),
  total_cents:z.number().int().min(0).max(2000000000),source_location_id:uuid,provider_id:uuid.nullable(),
  workflow:z.enum(['local','client_warehouse']),payment_transaction_count:z.literal(0),shipment_count:z.literal(0)}),
 released_lines:z.array(line).min(1).max(50)})
 .refine(v=>(v.snapshot.provider_id===null?v.snapshot.workflow==='local':v.snapshot.workflow==='client_warehouse')&&
  (['reservation_id','order_item_id','variant_id','batch_id','release_ledger_id'] as const).every(field=>new Set(v.released_lines.map(l=>l[field].toLowerCase())).size===v.released_lines.length));
export const CustomerCancellationReadSchema=z.strictObject({account_id:uuid,order_id:uuid,actor_user_id:uuid,read_only:z.literal(true),
 observed_at:z.iso.datetime({precision:6}).regex(/Z$/),cancellation:CustomerCancellationSchema.nullable()})
 .refine(v=>!v.cancellation||(same(v.account_id,v.cancellation.account_id)&&same(v.order_id,v.cancellation.order_id)&&same(v.actor_user_id,v.cancellation.actor_user_id)));
export type CustomerCancellation=z.infer<typeof CustomerCancellationSchema>;
export type CustomerCancellationState={error?:string;uncertain?:boolean;saved?:CustomerCancellation;replayed?:boolean};
export function parseCustomerCancellationForm(form:FormData,confirm=false){
 const required=['accountId','orderId','requestId','actorId'],optional=['confirm'];
 if([...form.keys()].some(n=>!required.includes(n)&&!optional.includes(n)&&!n.startsWith('$ACTION_'))||required.some(n=>form.getAll(n).length!==1)||form.getAll('confirm').length>1)return null;
 const p=z.strictObject({accountId:uuid,orderId:uuid,requestId:uuid,actorId:uuid,confirm:z.literal('yes').optional()})
  .safeParse(Object.fromEntries([...required.map(n=>[n,form.get(n)]),...(form.has('confirm')?[['confirm',form.get('confirm')]]:[])]));
 return p.success&&(!confirm||p.data.confirm==='yes')?p.data:null;
}
export function customerCancellationMatches(saved:CustomerCancellation,input:{accountId:string;orderId:string},actor:string){
 // One original cancellation per order. A competing request may have won;
 // return its ORIGINAL key, never claim that this later key released stock.
 return same(saved.account_id,input.accountId)&&same(saved.order_id,input.orderId)&&same(saved.actor_user_id,actor);
}
export function retainCustomerCancellationUncertainty(previous:CustomerCancellationState,next:CustomerCancellationState):CustomerCancellationState{
 return previous.uncertain&&!next.saved?{...next,uncertain:true,error:'The original cancellation outcome is still unverified. Keep its order and request reference; do not assume stock was released or cancel a replacement.'}:next;
}
