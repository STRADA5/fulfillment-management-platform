import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';

const id=z.uuid();
const count=z.number().int().nonnegative();
const sized=z.object({size:count,packages:count});
const output=z.object({batch_id:id,lot_number:z.string(),size:count,packages:count,target:z.object({sku:z.string()}),
 trace:z.array(z.object({lot:z.string(),expires_on:z.string(),first_output_unit:count.optional(),last_output_unit:count.optional(),
  units:count.optional(),single_units:count.optional()})).min(1)});
const manifest=z.looseObject({hold_id:id,source_packages:z.array(z.looseObject({batch_id:id,lot:z.string(),expires_on:z.string(),pack_size:count,
 input_packages:count,unopened_packages_to_check:count})).min(1),requested_output:z.array(z.looseObject({pack_size:count,packages:count,target:z.looseObject({sku:z.string()}),
 contributions:z.array(z.looseObject({lot:z.string(),first_output_unit:count,last_output_unit:count,units:count}))})).min(1),
 remaining_singles:z.array(z.looseObject({lot:z.string(),single_units:count}))});
const reply=z.object({actor_id:id,owner_id:id,account_id:id,request_id:id,hold_id:id.optional(),
 phase:z.enum(['choose','assemble','inspect','independent_review_needed','inspected','closed','assign','assigned','waiting']),
 holds:z.array(z.object({hold_id:id,product:z.string(),location:z.string()})).optional(),manifest:manifest.nullable().optional(),
 completion:z.object({output_expiry:z.string(),outputs:z.array(output)}).nullable().optional(),
 completion_key:id.nullable().optional(),inspection_key:id.nullable().optional(),assignment_reference:z.string().nullable().optional(),
 completion_review:z.unknown().optional(),inspection_review:z.unknown().optional(),
 lots:z.array(sized.omit({size:true}).extend({batch_id:id,lot:z.string(),sku:z.string(),expiry:z.string(),unit_price_cents:count,quality_checked:z.literal(true)})).optional()});
export const StaffAssemblyScope=z.object({owner:id,account:id,request:id,hold:id.optional(),mode:z.enum(['work','assignment']).default('work')});
export type StaffAssemblyScope=z.infer<typeof StaffAssemblyScope>;
export type StaffAssemblyDocument=z.infer<typeof reply>;
export const StaffAssemblyDocumentSchema=reply;
export const staffAssemblyUrl=(s:StaffAssemblyScope)=>'/fulfillment/assembly?'+new URLSearchParams({owner:s.owner,account:s.account,request:s.request,mode:s.mode,...(s.hold?{hold:s.hold}:{})});

export async function staffAssemblyRpc(scope:StaffAssemblyScope,operation:'work'|'assignment'|'complete'|'inspect'|'assign',action:string|null=null,payload:unknown=null,actor?:string){
 const {client,user}=await getCustomerApprovalSession();
 if(actor&&actor!==user.id)throw Error('Sign-in changed');
 const response=await client.rpc('shared_stock_staff',{p_owner:scope.owner,p_account:scope.account,p_request:scope.request,p_hold:scope.hold??null,
  p_operation:operation,p_action:action,p_payload:payload});
 const result=reply.safeParse(response.data);
 if(response.error||!result.success||result.data.actor_id!==user.id||result.data.owner_id!==scope.owner||result.data.account_id!==scope.account||
   result.data.request_id!==scope.request||(scope.mode==='work'&&scope.hold&&result.data.hold_id!==scope.hold))throw Error('Staff assembly unavailable');
 return result.data;
}
