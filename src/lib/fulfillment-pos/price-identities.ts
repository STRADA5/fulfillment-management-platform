import {z} from 'zod';
export const StockPriceIdentityReview=z.object({actor_id:z.uuid(),client_id:z.uuid(),book_id:z.uuid(),binding_version:z.number().int().positive(),
 items:z.array(z.object({mode:z.enum(['retail','tier_2']),source_index:z.number().int().nonnegative(),
  seller_row:z.object({source_code:z.string(),name:z.string(),specification:z.string()}).passthrough(),
  source_product_id:z.uuid(),source_owner_id:z.uuid(),source_code:z.string(),source_name:z.string(),source_specification:z.string()})).max(2000)});
export const StockPriceIdentityResult=z.object({review_id:z.uuid(),client_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),reviewed_rows:z.number().int().positive(),reference:z.string()});
