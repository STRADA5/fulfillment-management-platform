import {z} from 'zod';
export const ClientSupplierPriceMode=z.enum(['retail','tier_2','tier_3','top_tier']);
export const ClientSupplierSelection=z.enum(['retail','tier_2','top_tier']);
export type ClientSupplierPriceMode=z.infer<typeof ClientSupplierPriceMode>;
export const clientSupplierPriceLabel=(mode:ClientSupplierPriceMode)=>mode==='retail'?'Retail':mode==='tier_2'?'Tier 2':mode==='top_tier'?'Top Tier':'Tier 3 (retired)';
import {NewClientReceipt} from './client-onboarding';
export const ClientPriceAssignment=z.object({client_tenant_id:z.uuid(),name:z.string(),relationship_status:z.enum(['pending_client_acceptance','active']),price_mode:ClientSupplierPriceMode.nullable(),version:z.number().int().nonnegative(),book_id:z.uuid().nullable()});
// Nested request IDs are MD5-derived PostgreSQL UUIDs, not RFC-versioned identity IDs.
const databaseRequestId=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
export const ClientPriceReceipt=z.object({provider_id:z.uuid(),client_tenant_id:z.uuid(),price_mode:ClientSupplierPriceMode,version:z.number().int().positive(),book_id:z.uuid(),request_id:databaseRequestId,actor_user_id:z.uuid(),access_granted:z.literal(false)}).strict();
export const PricedClientReceipt=z.object({workspace:NewClientReceipt,supplier_pricing:ClientPriceReceipt,request_id:z.uuid(),actor_user_id:z.uuid(),provider_id:z.uuid()}).strict();
