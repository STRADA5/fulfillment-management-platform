import {z} from "zod";
const cents=z.number().int().min(0).max(2000000000);
const basket=z.strictObject({
 lines:z.array(z.strictObject({amount_cents:cents,tax_treatment:z.enum(["taxable","exempt"])})).min(1).max(100),
 discount_cents:cents,rate_millionths:z.number().int().min(1).max(1000000),
});
/** Preview arithmetic only. Checkout must load current item policies and collection settings itself. */
export function itemTaxTotals(value:unknown){
 const parsed=basket.safeParse(value);if(!parsed.success)return null;
 const v=parsed.data,subtotal=v.lines.reduce((n,l)=>n+BigInt(l.amount_cents),BigInt(0));
 if(subtotal>BigInt(2000000000)||BigInt(v.discount_cents)>subtotal)return null;
 const taxableGross=v.lines.filter(l=>l.tax_treatment==="taxable").reduce((n,l)=>n+BigInt(l.amount_cents),BigInt(0));
 // Allocate the whole-cart discount proportionally. The remaining cent belongs
 // to exempt goods; this deterministic rule is also persisted by the server.
 const taxableDiscount=subtotal===BigInt(0)?BigInt(0):BigInt(v.discount_cents)*taxableGross/subtotal;
 const taxable=taxableGross-taxableDiscount;
 const tax=(taxable*BigInt(v.rate_millionths)+BigInt(500000))/BigInt(1000000);
 const total=subtotal-BigInt(v.discount_cents)+tax;if(total>BigInt(2000000000))return null;
 return {subtotal_cents:Number(subtotal),discount_cents:v.discount_cents,taxable_amount_cents:Number(taxable),tax_cents:Number(tax),total_cents:Number(total)};
}
