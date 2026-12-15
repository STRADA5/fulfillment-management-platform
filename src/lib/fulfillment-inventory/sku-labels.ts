import 'server-only';
import {z} from 'zod';
import {readProductSetup} from './product-setup';
import {encodeSkuBarcode} from './sku-barcode';
export async function readSkuLabels(owner:string,page=1) {
 z.uuid().parse(owner);
 const setup=await readProductSetup(owner,page);
 return {owner_tenant_id:owner,page:setup.page,total:setup.total,labels:setup.products.filter(p=>p.status!=='archived').flatMap(product=>
  product.variants.filter(v=>v.status!=='archived').map(pack=>({owner_tenant_id:owner,product_id:product.product_id,product_name:product.name,
   variant_id:pack.variant_id,sku:pack.sku,units_per_pack:pack.units_per_pack,product_status:product.status,pack_status:pack.status,
   ...(pack.inventory_only?{inventory_only:true as const}:{}),
   barcode:encodeSkuBarcode({sku:pack.sku,unitsPerPack:pack.units_per_pack})}))) };
}
export type SkuLabel=Awaited<ReturnType<typeof readSkuLabels>>['labels'][number];
