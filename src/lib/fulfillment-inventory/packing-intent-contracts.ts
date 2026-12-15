import {z} from 'zod';
import {PackingVerificationSchema,PackingResultSchema,parsePackingForm} from './packing-confirmation';
import {SavedPackingEvidenceSchema} from './packing-evidence-contracts';
import {equalEvidence} from './repack-work-contracts';
const stamp=z.iso.datetime({precision:6}).regex(/^\d{4}-.+\.\d{6}Z$/).refine(v=>!v.startsWith('0000-'));
// Date converts only whole calendar seconds/offsets. Keep all six fractional
// digits separately; never round a PostgreSQL proof through millisecond Date.
const utc=(v:string)=>{
 const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(v);if(!m)return null;
 const seconds=Date.parse(m[1]+m[3]);if(!Number.isFinite(seconds))return null;
 return new Date(seconds).toISOString().replace('.000Z',`.${(m[2]??'').padEnd(6,'0')}Z`);
};
export const PackingIntentSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),order_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),
 location_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),audit_id:z.uuid(),created_at:stamp,
 input:SavedPackingEvidenceSchema.shape.input,snapshot:PackingVerificationSchema,
 terminal:z.union([
  z.strictObject({status:z.literal('saved'),packing_event_id:z.uuid(),result:PackingResultSchema,reason:z.null(),audit_id:z.null(),created_at:stamp}),
  z.strictObject({status:z.literal('abandoned'),packing_event_id:z.null(),result:z.null(),reason:z.string().min(1).max(120).regex(/^[^\p{Cc}\u2028\u2029]+$/u),audit_id:z.uuid(),created_at:stamp})
 ]).nullable()
}).refine(i=>{
 const s=i.snapshot;
 if(s.owner_tenant_id!==i.owner_tenant_id||s.order_id!==i.order_id||s.location_id!==i.location_id||s.custodian_provider_id!==i.custodian_provider_id)return false;
 const form=new FormData();
 for(const [k,v] of Object.entries({snapshot:JSON.stringify(s),reservationId:i.input.reservation_id,rawSku:i.input.sku,requestId:i.request_id,identityChecked:'yes',lotChecked:'yes'}))form.set(k,v);
 const parsed=parsePackingForm(form);if(!parsed||!equalEvidence(parsed.data,i.input))return false;
 if(!i.terminal)return true;
 if(i.terminal.created_at<i.created_at)return false;
 if(i.terminal.status==='abandoned')return i.terminal.reason.trim()===i.terminal.reason;
 const r=i.terminal.result,l=parsed.line;
 return SavedPackingEvidenceSchema.safeParse({event_id:i.terminal.packing_event_id,actor_user_id:i.actor_user_id,request_id:i.request_id,
  recorded_at:r.recorded_at,input:i.input,result:r,historical:true}).success&&r.owner_tenant_id===i.owner_tenant_id&&r.order_id===i.order_id&&
  r.custodian_provider_id===i.custodian_provider_id&&r.location_id===i.location_id&&r.units_per_pack===l.units_per_pack&&
  r.allocated_packages===l.allocated_packages&&r.remaining_packages_after===l.remaining_packages-1&&r.lot_number===l.lot_number&&
  r.supplier_lot_number===l.supplier_lot_number&&r.expires_at===l.expires_at&&i.terminal.created_at===utc(r.recorded_at);
});
export const PackingIntentReadSchema=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),
 read_only:z.literal(true),inventory_changed:z.literal(false),intent:PackingIntentSchema.nullable()})
 .refine(v=>!v.intent||(v.intent.owner_tenant_id===v.owner_tenant_id&&v.intent.order_id===v.order_id&&v.intent.actor_user_id===v.actor_user_id&&v.intent.request_id===v.request_id));
export const PackingIntentIndexSchema=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),actor_user_id:z.uuid(),read_only:z.literal(true),inventory_changed:z.literal(false),
 items:z.array(z.strictObject({id:z.uuid(),request_id:z.uuid(),sku:SavedPackingEvidenceSchema.shape.input.shape.sku,
  status:z.enum(['prepared','saved','abandoned']),created_at:stamp})).max(50),next_cursor:z.uuid().nullable()})
 .refine(v=>new Set(v.items.map(i=>i.request_id.toLowerCase())).size===v.items.length&&v.items.every((i,n)=>n===0||i.id.toLowerCase()>v.items[n-1].id.toLowerCase())&&
  (v.next_cursor===null||(v.items.length===50&&v.next_cursor===v.items.at(-1)?.id)));
export type PackingIntent=z.infer<typeof PackingIntentSchema>;
// A prepared observation is not a promise that no request is in flight. Only
// the original-key confirmation or a verified terminal closes the uncertainty.
export const packingIntentWarning='Prepared is not packed. Missing or unavailable recovery is not proof of failure. Do not create a replacement scan.';
