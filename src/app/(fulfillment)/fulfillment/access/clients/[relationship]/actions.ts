'use server';
import{revalidatePath}from'next/cache';
import{z}from'zod';
import{getFulfillmentAccessSession}from'@/lib/fulfillment-access/data';
import{ClientControlInput,ClientControlRecovery,ClientControlState,type ControlResult}from'@/lib/fulfillment-access/client-control-contracts';
function changed(){revalidatePath('/fulfillment','layout');revalidatePath('/fulfillment/access');}
export async function changeClientControl(input:unknown):Promise<ControlResult>{
 const p=ClientControlInput.safeParse(input);if(!p.success)return{status:'invalid'};
 try{const{client}=await getFulfillmentAccessSession(),v=p.data,r=await client.rpc('change_strada_client_control',{p_relationship:v.relationship,p_expected:v.expected,p_operation:v.operation,p_reason:v.reason,p_verification:v.verification,p_request:v.request});
  if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':['22023','23514','22007','22008'].includes(r.error.code)?'invalid':'uncertain'};
  const result=ClientControlState.safeParse(r.data);if(!result.success||result.data.relationship_id!==v.relationship)return{status:'uncertain'};changed();return{status:'saved',result:result.data};
 }catch{return{status:'uncertain'};}
}
export async function checkClientControl(input:unknown):Promise<ControlResult>{
 const p=ClientControlRecovery.safeParse(input);if(!p.success)return{status:'invalid'};
 try{const{client}=await getFulfillmentAccessSession(),r=await client.rpc('check_strada_client_control_request',{p_relationship:p.data.relationship,p_request:p.data.request});
  if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':'uncertain'};
  if(r.data?.state==='not_applied')return{status:'not_applied'};
  const result=ClientControlState.safeParse(r.data?.result);if(r.data?.state!=='saved'||!result.success||result.data.relationship_id!==p.data.relationship)return{status:'uncertain'};changed();return{status:'saved',result:result.data};
 }catch{return{status:'uncertain'};}
}
export async function endClientRelationship(input:unknown):Promise<ControlResult>{
 const p=z.strictObject({relationship:z.uuid(),version:z.number().int().positive(),request:z.uuid(),confirmed:z.literal(true)}).safeParse(input);if(!p.success)return{status:'invalid'};
 try{const{client}=await getFulfillmentAccessSession(),v=p.data,r=await client.rpc('revoke_fulfillment_client_relationship',{p_relationship:v.relationship,p_expected_version:v.version,p_request:v.request});
  if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':'uncertain'};
  const state=await client.rpc('read_strada_client_control',{p_relationship:v.relationship}),result=ClientControlState.safeParse(state.data);if(state.error||!result.success||result.data.relationship_status!=='revoked')return{status:'uncertain'};changed();return{status:'saved',result:result.data};
 }catch{return{status:'uncertain'};}
}
