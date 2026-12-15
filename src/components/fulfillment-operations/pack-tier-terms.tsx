import type {PackTierTerms,ApprovedPackPricingSchema} from '@/lib/fulfillment-inventory/pack-tier-price-contracts';
import type {z}from'zod';
import{buyerPricePlanLabel}from'@/lib/customer-portal/buyer-price-plans';
export function PackTierTermsView({terms}:{terms:PackTierTerms|z.infer<typeof ApprovedPackPricingSchema>}) {
 const keys='tier_3'in terms?(['tier_2','tier_3']as const):(['retail','tier_2','top_tier']as const);
 return <div className="mt-3 grid gap-3">{keys.map(key=>{
  const policy=key in terms?(terms as Partial<Record<typeof key,PackTierTerms['tier_2']>>)[key]:undefined;return <div key={key} className="min-w-0 rounded-lg border border-slate-600 p-3 text-sm">
   <p className="font-semibold">{key==='tier_3'?'Tier 3':buyerPricePlanLabel(key)}: {policy?`$${(policy.unit_price_cents/100).toFixed(2)} USD per package`:'unavailable — no price supplied'}</p>
   {policy?<p className="mt-2 text-slate-300">Minimum {policy.minimum_quantity} packages · increments of {policy.quantity_increment} · maximum {policy.maximum_quantity}</p>:null}
  </div>;
 })}</div>;
}
