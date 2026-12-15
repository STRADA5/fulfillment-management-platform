import assert from 'node:assert/strict';
import {loadProduction} from '../../tests/helpers/load-production.mjs';
import {selectCapacityVariants} from './mixed-kit-selected-capacity.mjs';

// Explicit sampled acceptance only. No shopper, tenant or application setting.
export function assertSelectedBrowserFlags(env){
 if(env.STRADA_SELECTED_BROWSER_CHECKS!=='1')return;
 for(const key of ['STRADA_LARGE_BROWSER_CHECKS','STRADA_LONG_SPEC_CHECKS','STRADA_POSTGREST_CHECKS','STRADA_POSTGREST_BROWSER'])assert.equal(env[key],'1','Selected-browser acceptance requires the existing isolated large/long-spec HTTP/browser corpus.');
 for(const key of ['STRADA_SELECTED_CAPACITY_CHECKS','STRADA_CATALOG_SCALE_CHECKS'])assert.notEqual(env[key],'1','Selected-browser acceptance cannot mix native capacity/scale cohorts.');
}
export function selectBrowserOrderKits(items){
 assert.equal(items.length,62);const chosen=selectCapacityVariants(items,28);
 assert.equal(new Set(items.map(it=>it.variant_id)).size,28);
 return chosen;
}
// React Server Action multipart field prefixes are transport details, not
// identity. Locate exactly one complete valid review without pruning evidence.
export async function readBrowserRegistration(body,contentType){
 const form=await new Response(body,{headers:{'content-type':contentType}}).formData(),candidates=[];
 const {decodeMixedKitOriginalTransport}=loadProduction('lib/customer-portal/mixed-kit-original-transport.ts');
 for(const value of form.values()){
  if(typeof value!=='string'||!value.startsWith('{'))continue;
  let parsed;try{parsed=JSON.parse(value);}catch{continue;}
  if(parsed?.status==='mixed_order_review'||parsed?.transport!==undefined){
   const decoded=decodeMixedKitOriginalTransport(value);assert.equal(decoded.status,'ready','Posted review must remain complete coherent canonical evidence.');
   candidates.push({review:decoded.review,serialized_review:decoded.serialized_review,serialized_transport:value,kind:decoded.kind});
  }
 }
 assert.equal(candidates.length,1,'Exactly one complete original review must be posted.');return candidates[0];
}
