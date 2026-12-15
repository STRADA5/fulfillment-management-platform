import {z} from 'zod';
const text=(max:number)=>z.string().trim().min(1).max(max).regex(/^[^\x00-\x1f\x7f]+$/);
export const CatalogDetails=z.strictObject({source_code:text(200),name:text(500),specification:z.string().trim().max(1000).regex(/^[^\x00-\x1f\x7f]*$/)});
export const CatalogChange=z.strictObject({section:z.enum(['retail','wholesale']),index:z.number().int().min(0).max(999),operation:z.enum(['edit','remove','restore']),details:CatalogDetails.nullable()}).refine(v=>(v.operation==='edit')===(v.details!==null));
export const CatalogEditInput=z.strictObject({seller:z.uuid(),book:z.uuid(),bindingVersion:z.number().int().positive().max(2147483646),request:z.uuid(),change:CatalogChange});
export const CatalogEditReceipt=z.strictObject({seller_tenant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),previous_book_id:z.uuid(),book_id:z.uuid(),binding_version:z.number().int().positive(),change:CatalogChange,invoices_changed:z.literal(false),orders_changed:z.literal(false),stock_changed:z.literal(false),payments_changed:z.literal(false)});
export type CatalogEditState={status:'idle'|'saved'|'changed'|'denied'|'invalid'|'linked'|'uncertain';receipt?:z.infer<typeof CatalogEditReceipt>};
export const isActiveCatalogRow=(row:{catalog_status?:string})=>row.catalog_status!=='removed';
