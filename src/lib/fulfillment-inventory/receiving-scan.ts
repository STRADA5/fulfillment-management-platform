import {z} from 'zod';
import {ReceivingSetupSchema} from './receiving-contracts';

const scanInput=z.strictObject({ownerTenantId:z.uuid(),variantId:z.uuid(),rawSku:z.string().min(1).max(36)});
// Entry aid only. No stock, lot, count, receipt, permission or hardware proof.
// Scans resolve only against the explicitly selected registered pack on this
// authorized setup page. Never normalize a code or guess across SKU pages.
export function checkReceivingScan(setup:unknown,input:unknown) {
 const snapshot=ReceivingSetupSchema.safeParse(setup),scan=scanInput.safeParse(input);
 if(!snapshot.success||!scan.success||scan.data.ownerTenantId!==snapshot.data.owner_tenant_id)return null;
 const matches=snapshot.data.packs.filter(pack=>pack.sku===scan.data.rawSku);
 if(matches.length!==1||matches[0].variant_id!==scan.data.variantId)return null;
 const pack=matches[0];
 return {owner_tenant_id:snapshot.data.owner_tenant_id,variant_id:pack.variant_id,sku:pack.sku,units_per_pack:pack.units_per_pack};
}
