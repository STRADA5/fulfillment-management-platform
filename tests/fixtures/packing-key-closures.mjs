// Fictional runtime protocol only; native PG proves races, fences and authority.
import {packId} from './packing.mjs';
export function packingKeyClosureProtocol({sourceFor,findReview,findPacking}){
 const records=new Map(),failedReads=new Map();
 return {records,fences:request=>records.has(request),handle(name,p){
  if(!['read_fulfillment_packing_key_closure','close_unregistered_fulfillment_packing_key'].includes(name))return null;
  const s=sourceFor(p.p_order);if(!s||p.p_owner!==s.owner_tenant_id||typeof p.p_request!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.p_request))return {body:{code:'42501'},status:403};
  const base={owner_tenant_id:p.p_owner,order_id:p.p_order,actor_user_id:packId(99),request_id:p.p_request,read_only:true,inventory_changed:false};
  const old=records.get(p.p_request);
  if(old&&(old.owner_tenant_id!==p.p_owner||old.order_id!==p.p_order))return {body:{code:'23505'},status:409};
  if(name==='read_fulfillment_packing_key_closure'){
   const n=failedReads.get(p.p_request)??0;if(n){failedReads.set(p.p_request,n-1);return {body:{code:'42501',message:'SYNTHETIC_LOST_CLOSURE_READ'},status:403};}
   return {body:structuredClone({...base,closure:old??null})};
  }
  if(typeof p.p_reason!=='string'||!p.p_reason.length||p.p_reason.length>120||p.p_reason.trim()!==p.p_reason||/[\p{Cc}\u2028\u2029]/u.test(p.p_reason))return {body:{code:'22023'},status:400};
  if(findReview(p.p_request)||findPacking(p.p_request))return {body:{code:'23514',message:'Synthetic original evidence exists'},status:400};
  if(old)return old.reason===p.p_reason?{body:structuredClone({...base,closure:old})}:{body:{code:'23505'},status:409};
  const closure={id:'d'+p.p_request.slice(1),owner_tenant_id:p.p_owner,order_id:p.p_order,custodian_provider_id:s.custodian_provider_id,location_id:s.location_id,
   actor_user_id:packId(99),request_id:p.p_request,audit_id:'e'+p.p_request.slice(1),reason:p.p_reason,recorded_at:'2026-10-20T05:30:00.123456Z',
   request_closed:true,packing_saved:false,inventory_changed:false,closed_unregistered:true};
  records.set(p.p_request,closure);failedReads.set(p.p_request,2);return {body:structuredClone({...base,closure})};
 }};
}

