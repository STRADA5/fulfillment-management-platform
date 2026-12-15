import {z} from 'zod';
import type {CustomerPortal} from './contracts';
export const CustomerCancellationReviewSchema=z.strictObject({actorId:z.uuid(),accountId:z.uuid(),orderId:z.uuid(),requestId:z.uuid(),orderNumber:z.string().min(1).max(100),totalCents:z.number().int().min(0).max(2000000000)});
export type CustomerCancellationReview=z.infer<typeof CustomerCancellationReviewSchema>;
export function prepareCustomerCancellation(portal:CustomerPortal,actor:string,order:string,request:string):CustomerCancellationReview|null{
 const row=portal.orders.find(o=>o.id===order);
 if(portal.status!=='ready'||portal.account?.currency!=='USD'||!row||row.status!=='awaiting_payment'||row.payment_status!=='pending')return null;
 const p=CustomerCancellationReviewSchema.safeParse({actorId:actor,accountId:portal.account.id,orderId:row.id,requestId:request,orderNumber:row.order_number,totalCents:row.total_cents});return p.success?p.data:null;
}
export function customerCancellationForm(input:{actorId:string;accountId:string;orderId:string;requestId:string},confirm=false){
 const f=new FormData();for(const k of ['actorId','accountId','orderId','requestId'] as const)f.set(k,input[k]);if(confirm)f.set('confirm','yes');return f;
}
export function parseCustomerCancellationQuery(value:unknown){
 const p=z.strictObject({account:z.uuid(),order:z.uuid().optional(),request:z.uuid().optional()}).safeParse(value);
 return p.success&&(!p.data.request||p.data.order)?p.data:null;
}
