import {z} from 'zod';
import {BuyerAccountPricePlan} from './buyer-price-plans';
import {CompanyBuyerPriceEvidenceSchema}from'./company-buyer-price-evidence';
import {CustomerProductSpecificationSchema} from './product-specification-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const cents=z.number().int().min(0).max(2000000000),uuid=z.uuid();
const companyTaxEvidence=z.strictObject({basis_points:z.number().int().min(0).max(10000),tax_cents:cents,category:z.string(),
 settings_version:z.number().int().nonnegative(),route_id:uuid,route_version:z.number().int().positive(),approval_reference:z.string()});
export const CustomerOrderLineSchema=z.strictObject({variant_id:uuid,batch_id:uuid,quantity:z.number().int().min(1).max(100000)});
const lines=z.array(CustomerOrderLineSchema).min(1).max(50).refine(v=>new Set(v.map(i=>i.variant_id.toLowerCase())).size===v.length);
const portal=z.string().max(63).refine(v=>v===''||/^[a-z0-9][a-z0-9-]{2,62}$/.test(v));
function uniqueJson(raw:string):unknown {
 const value:unknown=JSON.parse(raw),stack:{object:boolean;key:boolean;keys:Set<string>}[]=[];
 // JSON.parse validates grammar first. Scan complete string/structure tokens
 // separately so duplicate keys (including Unicode-escaped aliases) cannot be
 // silently replaced by the last value. Valid whitespace/order is preserved.
 for(const [token]of raw.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]/g)){
  if(token==='{'||token==='[')stack.push({object:token==='{',key:token==='{',keys:new Set()});
  else if(token==='}'||token===']')stack.pop();
  else if(token===','){if(stack.at(-1)?.object)stack.at(-1)!.key=true;}
  else if(token.startsWith('"')&&stack.at(-1)?.object&&stack.at(-1)!.key){
   const frame=stack.at(-1)!,name=JSON.parse(token) as string;if(frame.keys.has(name))throw Error('Duplicate field');frame.keys.add(name);frame.key=false;
  }
 }
 return value;
}
export function parseCustomerOrderForm(form:FormData) {
 const required=['requestId','accountId','portal','expectedTotal','lines'],optional=['notes','orderIntent','actorId'];
 if([...form.keys()].some(n=>!required.includes(n)&&!optional.includes(n)&&!n.startsWith('$ACTION_'))||
  required.some(n=>form.getAll(n).length!==1)||optional.some(n=>form.getAll(n).length>1))return null;
 const intent=form.get('orderIntent');if(intent!==null&&intent!=='product_purchase')return null;
 const raw=form.get('lines'),total=form.get('expectedTotal'),note=form.get('notes');
 if(typeof raw!=='string'||raw.length>20000||typeof total!=='string'||!/^(0|[1-9][0-9]{0,9})$/.test(total)||
  (note!==null&&typeof note!=='string'))return null;
 let input:unknown;try{input=uniqueJson(raw);}catch{return null;}
 const parsed=z.strictObject({requestId:uuid,accountId:uuid,actorId:uuid.optional(),portal,expectedTotal:cents,lines,notes:z.string().trim().max(500).nullable()}).safeParse({
  requestId:form.get('requestId'),accountId:form.get('accountId'),actorId:form.get('actorId')??undefined,portal:form.get('portal'),expectedTotal:Number(total),lines:input,notes:note});
 return parsed.success?{...parsed.data,notes:parsed.data.notes||null}:null;
}
const pricedLine=CustomerOrderLineSchema.extend({product_id:uuid,product_name:z.string(),variant_name:z.string(),sku:z.string().nullable(),unit_price_cents:cents,total_cents:cents,
 pricing_basis:z.literal('registered_pack_tier').optional(),pack_price_event_id:uuid.optional(),pricing_tier:BuyerAccountPricePlan.optional(),customer_specification:CustomerProductSpecificationSchema.optional(),company_price_evidence:CompanyBuyerPriceEvidenceSchema.nullable().optional(),company_tax_evidence:companyTaxEvidence.nullable().optional()})
 .refine(v=>!v.company_tax_evidence||v.company_tax_evidence.tax_cents===Math.floor((v.total_cents*v.company_tax_evidence.basis_points+5000)/10000))
 .refine(v=>!v.company_price_evidence||v.company_price_evidence.anchor_id===v.pack_price_event_id&&v.company_price_evidence.plan===v.pricing_tier&&v.company_price_evidence.terms.unit_price_cents===v.unit_price_cents)
 .refine(v=>!['retail','top_tier','internal_cost'].includes(v.pricing_tier??'')||!!v.company_price_evidence)
 .refine(v=>v.pricing_basis===undefined?v.pack_price_event_id===undefined&&v.pricing_tier===undefined:
  v.pack_price_event_id!==undefined&&v.pricing_tier!==undefined&&v.total_cents===v.unit_price_cents*v.quantity);
export const CustomerOrderConfirmationSchema=z.strictObject({order_id:uuid,tenant_id:uuid,account_id:uuid,actor_user_id:uuid,request_id:uuid,audit_id:uuid,
 payload:z.strictObject({lines:z.array(pricedLine).min(1).max(50),input_lines:lines,notes:z.string().max(500).nullable(),portal:z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),expected_total:cents}),
 snapshot:z.strictObject({order_id:uuid,order_number:z.string().min(1).max(100),currency:z.literal('USD'),subtotal_cents:cents,shipping_cents:cents,tax_cents:cents,total_cents:cents,
  order_status_at_submission:z.literal('awaiting_payment'),payment_status_at_submission:z.literal('pending'),linked_order_id:uuid,source_location_id:uuid,provider_id:uuid.nullable(),workflow:z.enum(['local','client_warehouse']),hold_code_at_submission:z.literal('payment_review')}),
 created_at:z.iso.datetime({offset:true})})
 .refine(v=>v.order_id===v.snapshot.order_id&&v.payload.expected_total===v.snapshot.total_cents&&
  v.snapshot.subtotal_cents+v.snapshot.shipping_cents+v.snapshot.tax_cents===v.snapshot.total_cents&&
  v.payload.lines.reduce((sum,line)=>sum+line.total_cents,0)===v.snapshot.subtotal_cents&&
  v.payload.lines.length===v.payload.input_lines.length&&new Set(v.payload.lines.map(i=>i.variant_id.toLowerCase())).size===v.payload.lines.length&&
  v.payload.input_lines.every(i=>v.payload.lines.some(p=>p.variant_id.toLowerCase()===i.variant_id.toLowerCase()&&p.batch_id.toLowerCase()===i.batch_id.toLowerCase()&&p.quantity===i.quantity))&&
  (v.snapshot.provider_id===null?v.snapshot.workflow==='local':v.snapshot.workflow==='client_warehouse'));
export const CustomerOrderConfirmationReadSchema=z.strictObject({account_id:uuid,actor_user_id:uuid,request_id:uuid,read_only:z.literal(true),confirmation:CustomerOrderConfirmationSchema.nullable()})
 .refine(v=>!v.confirmation||(v.account_id===v.confirmation.account_id&&v.actor_user_id===v.confirmation.actor_user_id&&v.request_id===v.confirmation.request_id));
export type CustomerOrderConfirmation=z.infer<typeof CustomerOrderConfirmationSchema>;
export type CustomerOrderConfirmationState={error?:string;uncertain?:boolean;stale?:boolean;saved?:CustomerOrderConfirmation;replayed?:boolean};
export function retainCustomerOrderUncertainty(previous:CustomerOrderConfirmationState,next:CustomerOrderConfirmationState):CustomerOrderConfirmationState {
 return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false,error:'The original order outcome is still unverified. Keep the original account, items, total and retry key locked; do not start another order on this basis.'}:next;
}
export function customerOrderConfirmationMatches(confirmation:CustomerOrderConfirmation,input:NonNullable<ReturnType<typeof parseCustomerOrderForm>>,actor:string,order:string) {
 return confirmation.actor_user_id.toLowerCase()===actor.toLowerCase()&&confirmation.account_id.toLowerCase()===input.accountId.toLowerCase()&&
  confirmation.request_id.toLowerCase()===input.requestId.toLowerCase()&&confirmation.order_id.toLowerCase()===order.toLowerCase()&&
  confirmation.payload.expected_total===input.expectedTotal&&confirmation.payload.notes===input.notes&&equalEvidence(confirmation.payload.input_lines,input.lines)&&
  (input.portal===''||confirmation.payload.portal===input.portal);
}
