import {z} from 'zod';
import {SavedPackingEvidenceSchema} from './packing-evidence-contracts';
const query=z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid(),reviewer:z.uuid()});
export type PackingRequestRecoveryQuery=z.infer<typeof query>;
export type PackingRequestRecoveryState={error?:string;uncertain?:true;recovered?:z.infer<typeof SavedPackingEvidenceSchema>};
export function parsePackingRequestRecoveryQuery(value:unknown):PackingRequestRecoveryQuery|null{
 const p=query.safeParse(value);return p.success?p.data:null;
}
export function parsePackingRequestRecoveryForm(form:unknown){
 if(!(form instanceof FormData))return null;
 const fields=['client','order','request','reviewer'];
 for(const key of form.keys())if(!fields.includes(key)&&!key.startsWith('$ACTION_'))return null;
 if(fields.some(key=>form.getAll(key).length!==1||typeof form.get(key)!=='string'))return null;
 return parsePackingRequestRecoveryQuery(Object.fromEntries(fields.map(key=>[key,form.get(key)])));
}
export const PackingRequestRecoverySchema=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),
 read_only:z.literal(true),inventory_changed:z.literal(false),event:SavedPackingEvidenceSchema.nullable(),
}).refine(v=>!v.event||(v.event.actor_user_id===v.actor_user_id&&v.event.request_id===v.request_id&&
 v.event.result.owner_tenant_id===v.owner_tenant_id&&v.event.result.order_id===v.order_id));
