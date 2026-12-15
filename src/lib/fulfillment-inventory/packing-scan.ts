import {z} from 'zod';
import {PackSizeSchema} from './packs';
const sku=z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/);
const source={orderId:z.uuid(),ownerTenantId:z.uuid(),custodianProviderId:z.uuid().nullable(),locationId:z.uuid()};
const line=z.strictObject({...source,reservationId:z.uuid(),orderItemId:z.uuid(),variantId:z.uuid(),batchId:z.uuid(),sku,unitsPerPack:PackSizeSchema,remainingPackages:z.number().int().nonnegative().max(2147483647)})
 .refine(l=>l.sku.endsWith(l.unitsPerPack===1?'-S1':`-K${l.unitsPerPack}`));
const input=z.strictObject({...source,selectedReservationId:z.uuid(),scanRequestId:z.uuid(),rawSku:sku,lines:z.array(line).min(1).max(200)})
 .refine(v=>new Set(v.lines.map(l=>l.reservationId)).size===v.lines.length&&v.lines.every(l=>l.orderId===v.orderId&&l.ownerTenantId===v.ownerTenantId&&l.custodianProviderId===v.custodianProviderId&&l.locationId===v.locationId)&&
 v.lines.every(l=>v.lines.filter(other=>other.sku===l.sku).every(other=>other.variantId===l.variantId&&other.unitsPerPack===l.unitsPerPack)));
/**
 * Pure scan-intent preparation, deliberately NOT connected to a packing UI/RPC.
 * An exact internal SKU is field text after an Enter-terminated scanner input;
 * no UPC/GTIN, prefixes, case/whitespace normalization or quantity encoding.
 * The selected reservation disambiguates equal SKUs across lots. This neither
 * proves the candidate snapshot's authority/payment/expiry/current safety nor
 * increments stock/packed counts. A future transaction must lock and recheck
 * those contracts, bind actor/request and save immutable proof exactly once.
 */
export function preparePackingScan(value:unknown) {
 const parsed=input.safeParse(value);if(!parsed.success)return null;const v=parsed.data,l=v.lines.find(l=>l.reservationId===v.selectedReservationId);
 if(!l||l.remainingPackages<1||l.sku!==v.rawSku)return null;
 return {kind:'uncommitted_packing_scan' as const,request_id:v.scanRequestId,order_id:v.orderId,owner_tenant_id:v.ownerTenantId,custodian_provider_id:v.custodianProviderId,location_id:v.locationId,
  reservation_id:l.reservationId,order_item_id:l.orderItemId,variant_id:l.variantId,batch_id:l.batchId,sku:l.sku,units_per_pack:l.unitsPerPack,package_count:1 as const,inventory_changed:false as const,packed_confirmed:false as const};
}
