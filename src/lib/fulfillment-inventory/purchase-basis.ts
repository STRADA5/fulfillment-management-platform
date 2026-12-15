import {z} from 'zod';

/** Preserve the supplier's actual purchase package, including fractional unit costs. */
export const PurchaseBasis=z.strictObject({
  purchase_units:z.number().int().positive().max(100000),
  purchase_cost_cents:z.number().int().positive().max(100000000),
});
export type PurchaseBasis=z.infer<typeof PurchaseBasis>;
export const PackagePriceRule=z.strictObject({
  numerator:z.number().int().positive().max(1000000),
  denominator:z.number().int().positive().max(1000000),
});
const unitCount=z.number().int().positive().max(100000);
const zero=BigInt(0),two=BigInt(2),maxPrice=BigInt(100000000);
function gcd(a:bigint,b:bigint):bigint{return b===zero?a:gcd(b,a%b);}

/** Exact rational cents for one physical unit; never save a rounded substitute as cost. */
export function purchaseUnitCost(input:unknown){
  const basis=PurchaseBasis.parse(input),n=BigInt(basis.purchase_cost_cents),d=BigInt(basis.purchase_units),factor=gcd(n,d);
  return{numerator:Number(n/factor),denominator:Number(d/factor)};
}

/** Apply the approved rule to the whole billed package, then round half up once. */
export function purchaseBasisPackagePrice(input:unknown,billedUnits:unknown,ruleInput:unknown):number{
  const basis=PurchaseBasis.parse(input),units=unitCount.parse(billedUnits),rule=PackagePriceRule.parse(ruleInput);
  const n=BigInt(basis.purchase_cost_cents)*BigInt(units)*BigInt(rule.numerator);
  const d=BigInt(basis.purchase_units)*BigInt(rule.denominator);
  const cents=(two*n+d)/(two*d);
  if(cents<BigInt(1)||cents>maxPrice)throw new RangeError('Calculated package price is outside the supported range.');
  return Number(cents);
}
