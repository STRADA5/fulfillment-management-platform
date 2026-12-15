import {z} from 'zod';

export const pricePacks=['single','six','ten','twelve','hundred'] as const;
const cents=z.number().int().min(1).max(1000000000);
const identity={source_code:z.string().max(200),name:z.string().max(500),specification:z.string().max(1000)};
export const EditablePackPrices=z.strictObject({single:cents.nullable(),six:cents.nullable(),ten:cents.nullable(),twelve:cents.nullable(),hundred:cents.nullable().optional()});
export const PriceRule=z.strictObject({numerator:z.number().int().min(0).max(1000000000),denominator:z.number().int().min(1).max(1000000000),fee_cents:z.number().int().min(0).max(1000000000)});
export const PackRules=z.strictObject({single:PriceRule.nullable(),six:PriceRule.nullable(),ten:PriceRule.nullable(),twelve:PriceRule.nullable(),hundred:PriceRule.nullable().optional()});
const materialRules=z.strictObject({six:PriceRule,twelve:PriceRule}).nullable();
export const CompanyPriceChange=z.strictObject({
 retail_index:z.number().int().min(0).max(999).nullable(),wholesale_index:z.number().int().min(0).max(999).nullable(),
 retail:z.strictObject({...identity,prices:EditablePackPrices,material_prices:z.strictObject({six:cents,twelve:cents}).optional()}).nullable(),
 wholesale:z.strictObject({...identity,tier_2:EditablePackPrices,tier_3:EditablePackPrices}).nullable(),
 cost_cents:cents.nullable(),cost_version:z.number().int().min(0).max(2147483646),
 behavior:z.enum(['recalculate','keep','manual']),
 rules:z.strictObject({retail:PackRules.nullable(),tier_2:PackRules.nullable(),tier_3:PackRules.nullable(),materials:materialRules}),
}).refine(v=>(v.retail_index!==null)===(v.retail!==null)&&(v.wholesale_index!==null)===(v.wholesale!==null)&&(v.retail!==null||v.wholesale!==null))
 .refine(v=>v.behavior!=='recalculate'||v.cost_cents!==null);
export type CompanyPriceChange=z.infer<typeof CompanyPriceChange>;
export type Formula=z.infer<typeof PriceRule>;
export function calculatePrice(cost:number,rule:Formula):number{
 if(!cents.safeParse(cost).success||!PriceRule.safeParse(rule).success)throw new Error('Invalid price formula.');
 const denominator=BigInt(rule.denominator),n=BigInt(cost)*BigInt(rule.numerator);
 const result=Number((n*BigInt(2)+denominator)/(denominator*BigInt(2)))+rule.fee_cents;
 if(!cents.safeParse(result).success)throw new Error('Calculated price is outside the supported range.');
 return result;
}
/** Preserve every approved package amount at the recorded cost; never infer missing packs. */
export function proportionalRules(prices:z.infer<typeof EditablePackPrices>,cost:number):z.infer<typeof PackRules>{
 if(!cents.safeParse(cost).success)throw new Error('A purchase cost is required.');
 return Object.fromEntries(pricePacks.filter(pack=>prices[pack]!==undefined).map(pack=>[pack,prices[pack]===null?null:{numerator:prices[pack]!,denominator:cost,fee_cents:0}])) as z.infer<typeof PackRules>;
}
export function calculatePacks(cost:number,rules:z.infer<typeof PackRules>):z.infer<typeof EditablePackPrices>{
 return Object.fromEntries(pricePacks.filter(pack=>rules[pack]!==undefined).map(pack=>[pack,rules[pack]===null?null:calculatePrice(cost,rules[pack]!)])) as z.infer<typeof EditablePackPrices>;
}
export const CompanyCostProfile=z.strictObject({retail_index:z.number().int().nullable(),wholesale_index:z.number().int().nullable(),version:z.number().int().positive(),cost_cents:cents.nullable(),rules:CompanyPriceChange.shape.rules});
export const CompanyEditorAccess=z.discriminatedUnion('allowed',[
 z.strictObject({allowed:z.literal(false),seller_tenant_id:z.uuid()}),
 z.strictObject({allowed:z.literal(true),seller_tenant_id:z.uuid(),book_id:z.uuid(),binding_version:z.number().int().positive(),shared_master:z.boolean(),cost_profiles:z.array(CompanyCostProfile).max(2000)}),
]);
export const CompanyEditInput=z.strictObject({seller:z.uuid(),book:z.uuid(),bindingVersion:z.number().int().positive().max(2147483646),request:z.uuid(),change:CompanyPriceChange});
export const CompanyEditReceipt=z.strictObject({seller_tenant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),previous_book_id:z.uuid(),book_id:z.uuid(),binding_version:z.number().int().positive(),cost_version:z.number().int().positive(),invoices_changed:z.literal(false),stock_changed:z.literal(false),payments_changed:z.literal(false),change:CompanyPriceChange});
export type CompanyEditState={status:'idle'|'saved'|'changed'|'denied'|'invalid'|'uncertain';receipt?:z.infer<typeof CompanyEditReceipt>};

/** Exact name/strength comparison only. Never match repeated codes or approximate strengths. */
export function matchingWholesaleRow(retail:{name:string;specification:string},rows:Array<{name:string;specification:string;catalog_status?:string}>):number|null{
 const name=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g,' ').trim();
 const strength=(s:string)=>name(s).replace(/\s*\b10\s+vials?\s*$/,'').replace(/\s+/g,'');
 const found=rows.map((r,i)=>({r,i})).filter(({r})=>r.catalog_status!=='removed'&&name(r.name)===name(retail.name)&&strength(r.specification)===strength(retail.specification));
 return found.length===1?found[0].i:null;
}
