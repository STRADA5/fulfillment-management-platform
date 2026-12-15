import type {PublicTaxReview} from "./review-contracts";
import type {CustomerOrderReview} from "@/lib/customer-portal/order-review";
/** Tax can complete the first review, but cannot silently reprice its goods. */
export function applyCustomerTaxReview(original:CustomerOrderReview,tax:PublicTaxReview):CustomerOrderReview|null{
 const i=original.input;
 if(tax.actor_id!==i.actorId||tax.scope_kind!=="supplier"||tax.scope_id!==i.accountId||tax.request_id!==i.requestId)return null;
 if(tax.status==="legacy")return original;
 if(tax.status!=="calculated"||tax.tax_cents===null||tax.total_cents===null||!original.totals||tax.subtotal_cents!==original.totals.subtotal||tax.shipping_cents!==original.totals.shipping||tax.lines.length!==i.lines.length)return null;
 for(let n=0;n<i.lines.length;n++){
  const line=i.lines[n],priced=original.items[n],actual=tax.lines.find(v=>v.reference===`${line.variant_id}:${line.batch_id}`);
  if(!actual||actual.quantity!==line.quantity||priced.total===null||actual.amount_cents!==priced.total)return null;
 }
 return {...original,input:{...i,expectedTotal:tax.total_cents},totals:{subtotal:tax.subtotal_cents,shipping:tax.shipping_cents,tax:tax.tax_cents,total:tax.total_cents}};
}
