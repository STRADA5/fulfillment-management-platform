import {z} from 'zod';
import {CustomerOrderLineSchema,CustomerOrderConfirmationSchema} from './order-confirmation-contracts';
import {CustomerProductSpecificationSchema,customerSpecificationLinesMatch} from './product-specification-contracts';
const uuid=z.uuid(),cents=z.number().int().min(0).max(2000000000),same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const stamp=z.iso.datetime({precision:6}).regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/).refine(v=>!v.startsWith('0000-'));
export const CustomerOrderIntentPayloadSchema=z.strictObject({lines:z.array(CustomerOrderLineSchema).min(1).max(50).refine(v=>new Set(v.map(i=>i.variant_id.toLowerCase())).size===v.length),
 expected_total:cents,notes:z.string().max(500).refine(v=>v!==''&&v.trim()===v).nullable(),portal:z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/)});
const label=CustomerOrderLineSchema.extend({product_name:z.string().min(1).max(1024),variant_name:z.string().min(1).max(1024),sku:z.string().max(1024).nullable(),customer_specification:CustomerProductSpecificationSchema.optional()});
const closure=z.strictObject({account_id:uuid,request_id:uuid,actor_user_id:uuid,disposition:z.enum(['submitted','abandoned']),order_id:uuid.nullable(),audit_id:uuid,created_at:z.iso.datetime({offset:true})});
export const CustomerOrderIntentSchema=z.strictObject({account_id:uuid,request_id:uuid,actor_user_id:uuid,tenant_id:uuid,payload:CustomerOrderIntentPayloadSchema,
 labels:z.array(label).min(1).max(50),audit_id:uuid,created_at:z.iso.datetime({offset:true}),state:z.enum(['prepared','submitted','abandoned']),closure:closure.nullable(),confirmation:CustomerOrderConfirmationSchema.nullable()})
 .refine(v=>{
  if(v.labels.length!==v.payload.lines.length||!v.labels.every((l,n)=>{const i=v.payload.lines[n];return same(l.variant_id,i.variant_id)&&same(l.batch_id,i.batch_id)&&l.quantity===i.quantity;}))return false;
  if(v.state==='prepared')return v.closure===null&&v.confirmation===null;
  const c=v.closure;if(!c||c.disposition!==v.state||!same(c.account_id,v.account_id)||!same(c.request_id,v.request_id)||!same(c.actor_user_id,v.actor_user_id))return false;
  if(v.state==='abandoned')return c.order_id===null&&v.confirmation===null;
  const p=v.confirmation;
  return Boolean(p&&c.order_id&&same(p.order_id,c.order_id)&&same(p.account_id,v.account_id)&&same(p.tenant_id,v.tenant_id)&&same(p.actor_user_id,v.actor_user_id)&&same(p.request_id,v.request_id)&&same(p.audit_id,c.audit_id)&&p.created_at===c.created_at&&
   customerSpecificationLinesMatch(v.labels,p.payload.lines)&&p.payload.expected_total===v.payload.expected_total&&p.payload.notes===v.payload.notes&&p.payload.portal===v.payload.portal&&p.payload.input_lines.length===v.payload.lines.length&&
   p.payload.input_lines.every((l,n)=>{const i=v.payload.lines[n];return same(l.variant_id,i.variant_id)&&same(l.batch_id,i.batch_id)&&l.quantity===i.quantity;}));
 });
export const CustomerOrderIntentReadSchema=z.strictObject({account_id:uuid,actor_user_id:uuid,request_id:uuid,read_only:z.literal(true),observed_at:stamp,intent:CustomerOrderIntentSchema.nullable()})
 .refine(v=>!v.intent||(same(v.intent.account_id,v.account_id)&&same(v.intent.actor_user_id,v.actor_user_id)&&same(v.intent.request_id,v.request_id)));
export const CustomerOrderIntentCursorSchema=z.strictObject({registered_at:stamp,request_id:uuid});
export type CustomerOrderIntentCursor=z.infer<typeof CustomerOrderIntentCursorSchema>;
const before=(a:CustomerOrderIntentCursor,b:CustomerOrderIntentCursor)=>a.registered_at<b.registered_at||(a.registered_at===b.registered_at&&a.request_id.toLowerCase()<b.request_id.toLowerCase());
const summary=CustomerOrderIntentCursorSchema.extend({state:z.enum(['prepared','submitted','abandoned']),expected_total:cents,line_count:z.number().int().min(1).max(50),first_label:label,order_id:uuid.nullable()})
 .refine(v=>v.state==='submitted'?v.order_id!==null:v.order_id===null);
export const CustomerOrderIntentIndexSchema=z.strictObject({account_id:uuid,actor_user_id:uuid,read_only:z.literal(true),items:z.array(summary).max(50),next_cursor:CustomerOrderIntentCursorSchema.nullable()})
 .refine(v=>new Set(v.items.map(i=>i.request_id.toLowerCase())).size===v.items.length&&v.items.every((i,n)=>n===0||before(i,v.items[n-1]))&&
  (v.next_cursor===null||(v.items.length===50&&v.next_cursor.registered_at===v.items[49].registered_at&&same(v.next_cursor.request_id,v.items[49].request_id))));
export type CustomerOrderIntent=z.infer<typeof CustomerOrderIntentSchema>;
export type CustomerOrderIntentState={error?:string;uncertain?:boolean;intent?:CustomerOrderIntent};
export function customerOrderIntentMatches(intent:CustomerOrderIntent,input:{accountId:string;requestId:string;actorId?:string;portal:string;expectedTotal:number;lines:{variant_id:string;batch_id:string;quantity:number}[];notes:string|null},actor:string){
 return same(intent.account_id,input.accountId)&&same(intent.request_id,input.requestId)&&same(intent.actor_user_id,actor)&&input.portal===intent.payload.portal&&input.expectedTotal===intent.payload.expected_total&&input.notes===intent.payload.notes&&
  input.lines.length===intent.payload.lines.length&&input.lines.every((line,n)=>{const p=intent.payload.lines[n];return same(line.variant_id,p.variant_id)&&same(line.batch_id,p.batch_id)&&line.quantity===p.quantity;});
}
export function parseCustomerOrderIntentQuery(value:unknown){
 const p=z.strictObject({account:uuid,request:uuid.optional(),beforeAt:stamp.optional(),beforeRequest:uuid.optional()}).safeParse(value);if(!p.success)return null;
 const q=p.data;if((q.beforeAt===undefined)!==(q.beforeRequest===undefined)||(q.request!==undefined&&q.beforeAt!==undefined))return null;
 return {account:q.account,request:q.request,before:q.beforeAt?{registered_at:q.beforeAt,request_id:q.beforeRequest!}:undefined};
}
