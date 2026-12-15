import type {CustomerPortal} from './contracts';
import {customerLineTotal,customerQuantityValid,customerTotals,customerCartTotals} from './pricing';
import {parseCustomerOrderForm} from './order-confirmation-contracts';
import type {CustomerOrderIntent} from './order-intent-contracts';
import type {CustomerProductSpecification} from './product-specification-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export type ReadyCustomerPortal=CustomerPortal&{status:'ready';account:NonNullable<CustomerPortal['account']>};
export const customerItemLabel=(item:CustomerPortal['catalog'][number])=>item.variant_name.toLowerCase()==='default'?item.product_name:`${item.product_name} · ${item.variant_name}`;
export function customerOrderBoundary(actor:string,portal:unknown,account:unknown){return JSON.stringify([actor.toLowerCase(),portal??null,account??null]);}
export function customerOrderForm(input:NonNullable<ReturnType<typeof parseCustomerOrderForm>>){
 const form=new FormData();for(const[key,value]of Object.entries({...input,lines:JSON.stringify(input.lines),notes:input.notes??'',orderIntent:'product_purchase'}))if(value!==undefined)form.set(key,String(value));return form;
}
export type CustomerOrderReview={input:NonNullable<ReturnType<typeof parseCustomerOrderForm>>;accountName:string;totals:ReturnType<typeof customerTotals>|null;items:{id:string;label:string;sku:string|null;quantity:number;total:number|null;specification?:CustomerProductSpecification}[]};
export function customerReviewSpecificationMatches(review:CustomerOrderReview,lines:{variant_id:string;batch_id:string;customer_specification?:CustomerProductSpecification}[]){
 return lines.length===review.input.lines.length&&review.input.lines.every((line,n)=>{const actual=lines.find(v=>v.variant_id.toLowerCase()===line.variant_id.toLowerCase()&&v.batch_id.toLowerCase()===line.batch_id.toLowerCase());return actual&&equalEvidence(actual.customer_specification??null,review.items[n]?.specification??null);});
}
export function prepareCustomerOrderReview(portal:ReadyCustomerPortal,cart:Record<string,number>,notes:string,actor:string,request:string):CustomerOrderReview|null{
 const items=portal.catalog.filter(item=>(cart[item.id]??0)>0);
 if(!items.length||items.some(item=>!customerQuantityValid(item,cart[item.id])))return null;
 const totals=customerCartTotals(items,cart,portal.account.shipping_cents,portal.account.tax_basis_points);
 const input=parseCustomerOrderForm(customerOrderForm({requestId:request,actorId:actor,accountId:portal.account.id,portal:portal.portal?.slug??'',expectedTotal:totals.total,
  lines:items.map(item=>({variant_id:item.variant_id,batch_id:item.batch_id,quantity:cart[item.id]})),notes}));
 if(!input?.actorId||portal.account.currency!=='USD')return null;
 return {input,accountName:portal.account.name,totals,items:items.map(item=>({id:item.id,label:customerItemLabel(item),sku:item.sku,quantity:cart[item.id],total:customerLineTotal(item,cart[item.id]),...(item.customer_specification?{specification:{...item.customer_specification}}:{})}))};
}
export function customerReviewFromIntent(intent:CustomerOrderIntent):CustomerOrderReview {
 return {input:{requestId:intent.request_id,accountId:intent.account_id,actorId:intent.actor_user_id,portal:intent.payload.portal,expectedTotal:intent.payload.expected_total,lines:intent.payload.lines,notes:intent.payload.notes},
  accountName:'Original customer account',totals:null,items:intent.labels.map(l=>({id:`${l.variant_id}:${l.batch_id}`,label:l.variant_name.toLowerCase()==='default'?l.product_name:`${l.product_name} · ${l.variant_name}`,sku:l.sku,quantity:l.quantity,total:null,...(l.customer_specification?{specification:{...l.customer_specification}}:{})}))};
}
