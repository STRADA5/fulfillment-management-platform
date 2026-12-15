import {z} from 'zod';
import {InventoryCategory} from './categories';
import {ProductClassificationSchema,ProductDraftResultSchema} from './product-setup-contracts';
import {PackSizeSchema} from './packs';
const cents=z.number().int().min(1).max(100000000);
export const NewProductPack=z.strictObject({units_per_pack:PackSizeSchema,retail_cents:cents.nullable(),tier_2_cents:cents.nullable(),tier_3_cents:cents.nullable()}).refine(p=>p.retail_cents!==null||p.tier_2_cents!==null||p.tier_3_cents!==null);
export const NewCompanyProduct=z.strictObject({name:z.string().trim().min(2).max(120).regex(/^[^\x00-\x1f\x7f]+$/),
 family_code:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/),category:InventoryCategory,classification:ProductClassificationSchema,
 unit_label:z.string().trim().min(1).max(40).regex(/^[^\x00-\x1f\x7f]+$/),unit_cost_cents:cents,
 specification:z.string().trim().max(4000).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/).refine(s=>s===''||s.length>=2),requires_age_gate:z.boolean(),
 packs:z.array(NewProductPack).min(1).max(5).refine(p=>new Set(p.map(v=>v.units_per_pack)).size===p.length),reviewed:z.literal(true)}).refine(p=>!p.packs.some(x=>x.units_per_pack===100)||(p.family_code.length<=31&&p.category==='pharmaceuticals')); 
export const NewCompanyProductInput=z.strictObject({tenant:z.uuid(),request:z.uuid(),expected_book:z.uuid().nullable(),expected_binding_version:z.number().int().min(0).max(2147483646),product:NewCompanyProduct})
 .refine(p=>(p.expected_book===null)===(p.expected_binding_version===0));
export const NewCompanyProductReceipt=z.strictObject({tenant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),product_name:z.string().min(2).max(120),
 product:ProductDraftResultSchema,book_id:z.uuid(),binding_version:z.number().int().positive(),retail_index:z.number().int().nonnegative(),wholesale_index:z.number().int().nonnegative().nullable(),
 unit_label:z.string(),unit_cost_cents:cents,packs:z.array(NewProductPack).min(1).max(5),inventory_received:z.literal(false),payments_changed:z.literal(false),existing_orders_changed:z.literal(false)});
export type NewCompanyProductState={status:'idle'|'saved'|'changed'|'denied'|'invalid'|'uncertain';receipt?:z.infer<typeof NewCompanyProductReceipt>};
export const NewCompanyProductSetup=z.strictObject({tenant_id:z.uuid(),book_id:z.uuid().nullable(),binding_version:z.number().int().nonnegative(),currency:z.literal('USD')});
export function productMoney(value:string):number|null{
 if(!/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.'),n=Number(whole)*100+Number(fraction.padEnd(2,'0'));return cents.safeParse(n).success?n:null;
}
