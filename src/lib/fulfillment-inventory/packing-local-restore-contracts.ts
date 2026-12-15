import {z} from 'zod';
import {PackingVerificationSchema} from './packing-confirmation';
import {parsePackingRequestRecoveryQuery} from './packing-request-recovery-contracts';
import {parsePackingLocalRecord,viewPackingLocalRecord} from './packing-local-journal';
import {packingRegistrationUrl} from './packing-registration-contracts';
const scope=z.strictObject({client:z.uuid(),order:z.uuid(),reviewer:z.uuid(),request:z.uuid()});
export const PackingLocalContextSchema=z.discriminatedUnion('mode',[
 z.strictObject({mode:z.literal('inspect-text-only'),scope,snapshot:PackingVerificationSchema,read_only:z.literal(true),may_submit:z.literal(false)}),
 z.strictObject({mode:z.literal('original-record-only'),scope,read_only:z.literal(true),may_submit:z.literal(false)})
]).refine(v=>v.mode!=='inspect-text-only'||v.snapshot.owner_tenant_id===v.scope.client&&v.snapshot.order_id===v.scope.order);
export type PackingLocalContext=z.infer<typeof PackingLocalContextSchema>;
// This is an inspection model, never a resume/registration permission or proof
// that a previously sent request failed. All restored physical checks are false.
export function inspectPackingLocalText(context:unknown,record:unknown,now:unknown){
 const c=PackingLocalContextSchema.safeParse(context);if(!c.success)return {mode:'unavailable' as const,may_submit:false as const};
 const q=parsePackingRequestRecoveryQuery(c.data.scope);if(!q)return {mode:'unavailable' as const,may_submit:false as const};
 const original=packingRegistrationUrl(q),recover={mode:'original-record-only' as const,original,may_submit:false as const};
 if(c.data.mode==='original-record-only')return recover;
 const s=c.data.snapshot,view=viewPackingLocalRecord(record,{client:q.client,order:q.order,reviewer:q.reviewer,custodian:s.custodian_provider_id,location:s.location_id},q.request,now);
 if(view.mode==='fenced')return recover;
 if(view.mode!=='editing'||!view.record?.text)return {mode:'unavailable' as const,may_submit:false as const};
 const r=parsePackingLocalRecord(view.record),text=r?.text,line=s.lines.find(l=>l.reservation_id===text?.reservationId);
 if(!r||!text||!line||line.remaining_packages<1||!line.sku.startsWith(text.rawSku))return {mode:'unavailable' as const,may_submit:false as const};
 return {mode:'text-only' as const,scope:q,reservationId:line.reservation_id,rawSku:text.rawSku,identityChecked:false as const,lotChecked:false as const,
  may_submit:false as const,original};
}
