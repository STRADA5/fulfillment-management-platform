'use client';
import {PackingVerificationSchema,type PackingVerification} from '@/lib/fulfillment-inventory/packing-confirmation';
import {packingRecoveryUrl} from '@/lib/fulfillment-inventory/packing-recovery-contracts';
// Retained export for source compatibility only; new scanning uses registration.
export function PackingForm({snapshot}:{snapshot:PackingVerification|null;initialRequestId:string}){
 const p=PackingVerificationSchema.safeParse(snapshot);
 return <p role="alert" className="text-sm text-amber-200">The legacy scanner is retired. No new packing can be submitted here. Keep any uncertain original request unchanged.
  {p.success?<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={packingRecoveryUrl({client:p.data.owner_tenant_id,order:p.data.order_id})}>Find original saved packing</a>:null}
 </p>;
}
