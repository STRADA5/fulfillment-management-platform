import {z} from 'zod';
import {QuoteNamedSheetReference} from '@/lib/fulfillment-quotes/contracts';

export const SellingPriceMode=z.enum(['retail','tier_2','tier_3','top_tier']);
export type SellingPriceMode=z.infer<typeof SellingPriceMode>;
const cents=z.number().int().positive().max(1000000000);
const packagePrices=z.object({single:cents.nullable(),six:cents.nullable(),ten:cents.nullable(),twelve:cents.nullable(),hundred:cents.nullable().optional()}).strict();
const sourceRow=z.object({catalog_status:z.enum(['active','removed']).optional(),source_code:z.string(),name:z.string(),specification:z.string(),sale_unit_label:z.string().min(1).max(40).regex(/^[^\x00-\x1f\x7f]+$/).optional(),review_notes:z.array(z.string()).optional(),material_prices:z.object({six:cents,twelve:cents}).strict().optional()});
const offerKind=z.enum(['standard','with_materials']);
const terms=z.object({book_id:z.uuid(),book_version:z.number().int().positive(),link_version:z.number().int().positive(),price_mode:SellingPriceMode,pack_count:z.union([z.literal(1),z.literal(6),z.literal(10),z.literal(12),z.literal(100)]),offer_kind:offerKind.default('standard'),unit_price_cents:cents,named_sheet:QuoteNamedSheetReference.optional(),named_source_index:z.number().int().nonnegative().max(999).optional()}).refine(t=>t.price_mode!=='top_tier'||(t.named_sheet!==undefined&&t.named_source_index!==undefined));
export const ApprovedPosPrices=z.discriminatedUnion('configured',[
 z.object({configured:z.literal(false),seller_tenant_id:z.uuid()}),
 z.object({configured:z.literal(true),seller_tenant_id:z.uuid(),book_id:z.uuid(),book_version:z.number().int().positive(),currency:z.literal('USD'),
  can_view_costs:z.boolean().default(false),
  retail_rows:z.array(sourceRow.extend({prices:packagePrices})).max(1000),
  wholesale_rows:z.array(sourceRow.extend({tier_2:packagePrices,tier_3:packagePrices})).max(1000),
  cost_references:z.array(z.object({actual_cost_ten_cents:cents,shipping_input_cents:z.number().int().nonnegative().optional(),water_input_cents:z.number().int().nonnegative().optional()})).max(1000),
  reference_cost_is_sellable:z.literal(false),
  top_tier:z.object({reference:QuoteNamedSheetReference,rows:z.array(sourceRow.extend({prices:packagePrices})).max(1000)}).nullable().optional(),
  variants:z.array(z.object({variant_id:z.uuid(),pack_count:z.number().int().positive(),offer_kind:offerKind.default('standard'),retail:terms.nullable(),tier_2:terms.nullable(),tier_3:terms.nullable(),top_tier:terms.nullable().optional(),actual_cost_ten_cents:cents.nullable()}))}),
]);
export type ApprovedPosPrices=z.infer<typeof ApprovedPosPrices>;
export function approvedPackagePrice(book:ApprovedPosPrices|undefined,variant:string,mode:SellingPriceMode){
 if(!book?.configured)return null;
 const matches=book.variants.filter(v=>v.variant_id===variant);
 if(matches.length!==1)return null;
 const term=matches[0][mode];
 if(mode==='top_tier'&&(!book.top_tier||!term?.named_sheet||JSON.stringify(term.named_sheet)!==JSON.stringify(book.top_tier.reference)))return null;
 if(!term||term.book_id!==book.book_id||term.book_version!==book.book_version||term.price_mode!==mode||term.pack_count!==matches[0].pack_count||(term.offer_kind??'standard')!==(matches[0].offer_kind??'standard'))return null;
 return {each:term.unit_price_cents,bundle:null,bundleQuantity:null};
}
export function activeSellingPriceModes(book:ApprovedPosPrices|undefined):Array<Exclude<SellingPriceMode,'tier_3'>>{return ['retail','tier_2',...(book?.configured&&book.top_tier?['top_tier' as const]:[])];}
export function priceModeLabel(mode:SellingPriceMode){return mode==='retail'?'Retail':mode==='tier_2'?'Tier 2':mode==='top_tier'?'Top Tier':'Tier 3';}
export function salePackageName(book:ApprovedPosPrices|undefined,variantId:string,name:string){
 const matches=book?.configured?book.variants.filter(v=>v.variant_id===variantId):[];
 return matches.length===1&&matches[0].offer_kind==='with_materials'&&!/material/i.test(name)?`${name} · With materials`:name;
}

export const ApprovedPosReceipt=z.object({quote_id:z.uuid(),seller_tenant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),request_input:z.record(z.string(),z.unknown()),version:z.number().int().positive(),price_mode:SellingPriceMode,book_id:z.uuid(),named_sheet:QuoteNamedSheetReference.optional(),subtotal_cents:z.number().int().nonnegative().max(2000000000),shipping_cents:z.number().int().nonnegative().max(100000000).default(0),tax_cents:z.number().int().nonnegative().max(2000000000),total_cents:z.number().int().nonnegative().max(2000000000)})
 .refine(r=>r.price_mode!=='top_tier'||r.named_sheet!==undefined)
 .refine(r=>r.total_cents===r.subtotal_cents+r.shipping_cents+r.tax_cents);
