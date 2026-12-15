'use server';
import {createHash} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {ClientControlInput,ClientControlRecovery,ClientControlReceipt,ClientControlState,type ControlResult} from '@/lib/fulfillment-access/client-control-contracts';
import {clientControlIntent} from '@/lib/fulfillment-access/client-control-intent';
const fingerprint=(value:unknown)=>createHash('sha256').update(clientControlIntent(value)).digest('hex');
function verifyReceipt(data:unknown,actor:string,original:z.infer<typeof ClientControlRecovery>){
 const r=ClientControlReceipt.safeParse(data);if(!r.success)return null;const value=r.data;
 if(value.actor_user_id!==actor||value.relationship_id!==original.relationship||value.review.relationship!==original.relationship||value.request_id!==original.request||value.operation!==original.operation||value.review.operation!==original.operation)return null;
 if(fingerprint({...value.review,request:value.request_id})!==original.fingerprint||value.payment_verification_recorded!==value.operation.startsWith('restore_'))return null;
 const expected=value.review.expected,isWorkspace=value.operation.endsWith('workspace');
 if(value.versions.relationship!==expected.relationship||value.versions.workspace!==expected.workspace+(isWorkspace?1:0)||value.versions.control!==expected.control+(isWorkspace?0:1)||value.versions.service!==(isWorkspace?expected.service:expected.service===null?null:expected.service+1))return null;
 if(value.relationship_status!=='active'||(isWorkspace?value.workspace_paused:value.fulfillment_paused)!==value.operation.startsWith('pause_'))return null;
 if(!isWorkspace&&value.fulfillment_status!==(value.operation==='pause_fulfillment'?'disabled':'enabled'))return null;
 if(value.operation.startsWith('restore_')&&!value.entitlement_active)return null;
 // Return the control state only. Internal payment evidence stays server-side.
 const {request_id,actor_user_id,operation,payment_verification_recorded,review,...state}=value;
 return ClientControlState.parse(state);
}
export async function applyStradaClientControl(input:unknown):Promise<ControlResult>{
 const p=ClientControlInput.safeParse(input);if(!p.success)return{status:'invalid'};
 try{const {user,client}=await getFulfillmentAccessSession(),v=p.data;
 const r=await client.rpc('change_strada_client_control',{p_relationship:v.relationship,p_expected:v.expected,p_operation:v.operation,p_reason:v.reason,p_verification:v.verification,p_request:v.request});
 if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':r.error.code==='22023'||r.error.code==='23514'?'invalid':'uncertain'};
 const state=verifyReceipt(r.data,user.id,{relationship:v.relationship,request:v.request,operation:v.operation,fingerprint:fingerprint(v)});if(!state)return{status:'uncertain'};
 revalidatePath('/fulfillment/access');revalidatePath('/fulfillment');return{status:'saved',result:state};
 }catch{return{status:'uncertain'};}
}
export async function recoverStradaClientControl(input:unknown):Promise<ControlResult>{
 const p=ClientControlRecovery.safeParse(input);if(!p.success)return{status:'invalid'};
 try{const {user,client}=await getFulfillmentAccessSession(),r=await client.rpc('check_strada_client_control_request',{p_relationship:p.data.relationship,p_request:p.data.request});
 if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':'uncertain'};
 const absent=z.strictObject({state:z.literal('not_applied')}).safeParse(r.data);if(absent.success)return{status:'not_applied'};
 const saved=z.strictObject({state:z.literal('saved'),result:ClientControlReceipt}).safeParse(r.data);if(!saved.success)return{status:'uncertain'};
 const state=verifyReceipt(saved.data.result,user.id,p.data);if(!state)return{status:'uncertain'};
 revalidatePath('/fulfillment/access');return{status:'saved',result:state};
 }catch{return{status:'uncertain'};}
}
