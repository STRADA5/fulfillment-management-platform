import {z} from 'zod';

// Tier 3 remains readable in immutable historical evidence only.
export const BuyerAccountPricePlan=z.enum(['tier_2','tier_3','retail','top_tier','internal_cost']);
export const NewBuyerPricePlan=z.enum(['retail','tier_2','top_tier','internal_cost']);
export type BuyerAccountPricePlan=z.infer<typeof BuyerAccountPricePlan>;
export function buyerPricePlanLabel(plan:BuyerAccountPricePlan|'standard'){
 return plan==='internal_cost'?'Internal purchase at cost':plan==='top_tier'?'Top Tier':plan==='tier_2'?'Tier 2':plan==='tier_3'?'Tier 3 (retired)':plan==='standard'?'Standard':'Retail';
}
export function availableBuyerPricePlans(context:{pricing:{mode:'standard'|'organization_tier';account_plans?:z.infer<typeof NewBuyerPricePlan>[]}}):Array<z.infer<typeof NewBuyerPricePlan>|'standard'>{
 if(context.pricing.mode==='standard')return['standard'];
 return context.pricing.account_plans??['tier_2'];
}
