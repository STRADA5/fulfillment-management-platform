'use server';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {OpeningCountFile,OpeningCountWorkspace,type OpeningCountResult,type CountAdjustmentResult} from '@/lib/fulfillment-inventory/opening-count-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const scalar=(f:FormData,k:string)=>f.getAll(k).length===1?f.get(k):null;
export async function importOpeningCounts(previous:OpeningCountResult,form:FormData):Promise<OpeningCountResult>{
 const retain=(v:OpeningCountResult)=>previous.uncertain&&!v.saved?{...v,uncertain:true}:v;
 const tenant=z.uuid().safeParse(scalar(form,'tenant')),request=z.uuid().safeParse(scalar(form,'request'));let parsed;
 try{const raw=scalar(form,'source');if(typeof raw!=='string'||raw.length>2097152)throw Error();parsed=OpeningCountFile.parse(JSON.parse(raw));}catch{return retain({error:'Choose a complete inventory review file.'});}
 if(!tenant.success||!request.success)return retain({error:'Reopen this company’s inventory review.'});
 const unknown=()=>({uncertain:true,error:'The import could not be confirmed. Retry this same file, or reload to check saved counts before importing again.'});
 try{const{client}=await getFulfillmentAccessSession();const r=await client.rpc('import_fulfillment_opening_counts',{p_tenant:tenant.data,p_source_key:parsed.source_key,p_source_label:parsed.source_label,p_source_sha256:parsed.source_sha256,p_lines:parsed.lines,p_request:request.data});
  if(r.error){if(r.error.code==='42501')return retain({error:'A company inventory manager must import these counts.'});if(r.error.code==='23505')return retain({error:'This source is already recorded with different details. Check the saved list; do not import it under another name.'});if(['PGRST202','42883'].includes(r.error.code))return retain({error:'Inventory review setup is not available yet.'});return unknown();}
  const p=OpeningCountWorkspace.safeParse(r.data);if(!p.success||p.data.tenant_id!==tenant.data||!p.data.selected_id)return unknown();const imported=p.data.imports.find(i=>i.id===p.data.selected_id);
  if(!imported||imported.source_key!==parsed.source_key||imported.source_sha256!==parsed.source_sha256||p.data.lines.length!==parsed.lines.length||!equalEvidence(p.data.lines.map(({quantity,version,adjustment_reason,...original})=>original),[...parsed.lines].sort((a,b)=>a.row_number-b.row_number)))return unknown();
  const follow=await client.rpc('read_fulfillment_opening_counts',{p_tenant:tenant.data,p_import:p.data.selected_id});const checked=OpeningCountWorkspace.safeParse(follow.data);if(follow.error||!checked.success||checked.data.selected_id!==p.data.selected_id||checked.data.tenant_id!==tenant.data)return unknown();return{saved:checked.data};
 }catch{return unknown();}
}
export async function adjustOpeningCount(previous:CountAdjustmentResult,form:FormData):Promise<CountAdjustmentResult>{
 const retain=(v:CountAdjustmentResult)=>previous.uncertain&&!v.saved?{...v,uncertain:true}:v;
 const parsed=z.object({tenant:z.uuid(),import:z.uuid(),request:z.uuid(),row:z.string().regex(/^[1-9]\d{0,3}$/).transform(Number),version:z.string().regex(/^(0|[1-9]\d{0,8})$/).transform(Number),quantity:z.string().regex(/^(0|[1-9]\d{0,8})$/).transform(Number),reason:z.string().trim().min(1).max(500)}).safeParse(Object.fromEntries(['tenant','import','request','row','version','quantity','reason'].map(k=>[k,scalar(form,k)])));
 if(!parsed.success)return retain({error:'Enter a whole, non-negative quantity.'});const v=parsed.data;
 const unknown=()=>({uncertain:true,error:'The quantity update is unconfirmed. Retry this same update or reload the saved list.'});
 try{const{client}=await getFulfillmentAccessSession();const r=await client.rpc('adjust_fulfillment_opening_count',{p_tenant:v.tenant,p_import:v.import,p_row:v.row,p_expected_version:v.version,p_quantity:v.quantity,p_reason:v.reason,p_request:v.request});
  if(r.error){if(r.error.code==='40001')return retain({error:'This count changed. Reload it before editing again.'});if(r.error.code==='42501')return retain({error:'Your account cannot update this company’s counts.'});return unknown();}
  const p=z.object({tenant_id:z.uuid(),import_id:z.uuid(),row_number:z.number().int(),quantity:z.number().int(),version:z.number().int(),request_id:z.uuid()}).safeParse(r.data);
  if(!p.success||p.data.tenant_id!==v.tenant||p.data.import_id!==v.import||p.data.row_number!==v.row||p.data.quantity!==v.quantity||p.data.version!==v.version+1||p.data.request_id!==v.request)return unknown();return{saved:p.data};
 }catch{return unknown();}
}
