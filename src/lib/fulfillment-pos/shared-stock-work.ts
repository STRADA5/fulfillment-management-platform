import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {StaffAssemblyDocumentSchema} from '@/lib/customer-portal/shared-stock-staff';
export const PosStockScope=z.object({sale:z.uuid(),owner:z.uuid(),hold:z.uuid()});
export type PosStockScope=z.infer<typeof PosStockScope>;
const allocationOutput=z.object({batch_id:z.uuid(),hold_id:z.uuid(),variant_id:z.uuid(),sku:z.string(),lot:z.string(),size:z.number().int().positive(),packages:z.number().int().positive(),allocated_packages:z.number().int().nonnegative(),expiry:z.string(),custodian_id:z.uuid().nullable(),location_id:z.uuid()}).refine(v=>v.allocated_packages<=v.packages);
export const PosAllocationReview=z.object({sale_id:z.uuid(),owner_id:z.uuid(),actor_id:z.uuid(),invoice_number:z.string(),outputs:z.array(allocationOutput).min(1).max(1000)});
export const PosAllocationReceipt=z.object({sale_id:z.uuid(),owner_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),reference:z.string(),outputs:z.array(allocationOutput).min(1).max(1000),status:z.literal('allocated'),payment_changed:z.literal(false)});
const document=StaffAssemblyDocumentSchema.omit({account_id:true,phase:true}).extend({account_id:z.uuid().nullable(),sale_id:z.uuid(),invoice_number:z.string(),release_key:z.uuid().nullable(),release_review:z.unknown(),phase:z.enum(['assemble','inspect','independent_review_needed','inspected','closed','allocated']),allocation:PosAllocationReceipt.nullable()});
export const posStockWorkUrl=(s:PosStockScope)=>'/fulfillment/shared-stock-work?'+new URLSearchParams(s);
export async function posStockWork(scope:PosStockScope,operation:'work'|'complete'|'inspect'|'release'='work',action:string|null=null,payload:unknown=null,actor?:string){
 const {client,user}=await getCustomerApprovalSession();if(actor&&actor!==user.id)throw Error('Sign-in changed');
 const r=await client.rpc('shared_pos_stock_work',{p_sale:scope.sale,p_owner:scope.owner,p_hold:scope.hold,p_operation:operation,p_action:action,p_payload:payload}),p=document.safeParse(r.data);
 if(r.error||!p.success||p.data.actor_id!==user.id||p.data.sale_id!==scope.sale||p.data.owner_id!==scope.owner||p.data.hold_id!==scope.hold)throw Error('Warehouse work unavailable');
 return p.data;
}
export async function listPosStockWork(owner:string|null=null){
 const {client,user}=await getCustomerApprovalSession();const r=await client.rpc('list_shared_pos_stock_work',{p_owner:owner});
 const p=z.object({actor_id:z.uuid(),owner_id:z.uuid().nullable(),items:z.array(z.object({sale_id:z.uuid(),invoice_number:z.string(),hold_id:z.uuid(),owner_id:z.uuid(),product:z.string(),location:z.string(),phase:z.enum(['assemble','inspect','independent_review_needed','inspected'])})).max(50)}).safeParse(r.data);
 if(r.error||!p.success||p.data.actor_id!==user.id||p.data.owner_id!==owner||owner&&p.data.items.some(i=>i.owner_id!==owner))throw Error('Warehouse work unavailable');
 return p.data.items;
}
export async function posAllocationReview(sale:string,owner:string){
 const{client,user}=await getCustomerApprovalSession();const r=await client.rpc('read_shared_pos_allocation_review',{p_sale:sale,p_owner:owner}),p=PosAllocationReview.safeParse(r.data);
 if(r.error||!p.success||p.data.sale_id!==sale||p.data.owner_id!==owner||p.data.actor_id!==user.id)throw Error('Allocation review unavailable');
 return p.data;
}
