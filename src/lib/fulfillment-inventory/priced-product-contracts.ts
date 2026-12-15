import {z} from 'zod';
import {InventoryCategory} from './categories';
import {PackSizeSchema,type PackSize} from './packs';
import {ProductClassificationSchema,ProductDraftResultSchema} from './product-setup-contracts';
const money=z.number().int().positive().max(100000000);
const prices=z.object({single:money.nullable(),six:money.nullable(),ten:money.nullable(),twelve:money.nullable(),hundred:money.nullable().optional()});
const source=z.object({source_code:z.string().max(100),name:z.string().min(2).max(120),specification:z.string().max(4000),catalog_status:z.enum(['active','removed']).optional(),sale_unit_label:z.string().max(40).optional()});
export const PricedRetailRow=source.extend({prices});
export const PricedWholesaleRow=source.extend({tier_2:prices,tier_3:prices});
export const PricedProductSetup=z.object({tenant_id:z.uuid(),book_id:z.uuid(),binding_version:z.number().int().positive(),retail_rows:z.array(z.object({index:z.number().int().nonnegative().max(999),row:PricedRetailRow,registered_product_id:z.uuid().nullable()})).max(1000),wholesale_rows:z.array(z.object({index:z.number().int().nonnegative().max(999),row:PricedWholesaleRow,registered_product_id:z.uuid().nullable()})).max(1000)});
const product=z.strictObject({retail_index:z.number().int().nonnegative().max(999).nullable(),wholesale_index:z.number().int().nonnegative().max(999).nullable(),category:InventoryCategory,classification:ProductClassificationSchema,unit_label:z.string().trim().min(1).max(40).regex(/^[^\x00-\x1f\x7f]+$/),requires_age_gate:z.boolean(),packs:z.array(PackSizeSchema).min(1).max(5).refine(v=>new Set(v).size===v.length),reviewed:z.literal(true)}).refine(p=>p.retail_index!==null||p.wholesale_index!==null).refine(p=>!p.packs.includes(100)||p.category==='pharmaceuticals');
const snapshot=z.object({retail:PricedRetailRow.nullable(),wholesale:PricedWholesaleRow.nullable()});
export const PricedProductInput=z.strictObject({tenant:z.uuid(),book:z.uuid(),version:z.number().int().positive(),request:z.uuid(),product,reviewed_sources:snapshot}).refine(p=>(p.product.retail_index===null)===(p.reviewed_sources.retail===null)&&(p.product.wholesale_index===null)===(p.reviewed_sources.wholesale===null));
export const PricedProductReceipt=z.object({tenant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),book_id:z.uuid(),binding_version:z.number().int().positive(),retail_index:z.number().int().nonnegative().nullable(),wholesale_index:z.number().int().nonnegative().nullable(),unit_label:z.string(),product:ProductDraftResultSchema,source_snapshot:snapshot,inventory_received:z.literal(false),prices_changed:z.literal(false),existing_orders_changed:z.literal(false)});
export function pricedPackValues(s:z.infer<typeof snapshot>,n:PackSize){const k=({1:'single',6:'six',10:'ten',12:'twelve',100:'hundred'} as const)[n];return{retail:s.retail?.prices[k]??null,tier_2:s.wholesale?.tier_2[k]??null,tier_3:s.wholesale?.tier_3[k]??null};}
export type PricedProductState={status:'idle'|'saved'|'invalid'|'changed'|'denied'|'uncertain';receipt?:z.infer<typeof PricedProductReceipt>};
