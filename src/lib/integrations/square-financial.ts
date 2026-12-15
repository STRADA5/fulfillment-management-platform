import type {SquareBinding,SquareOrder,SquarePayment,SquareTransaction} from './square-core.ts';
const identity=/^[A-Za-z0-9_-]{1,255}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type Money={amount:number;currency:string};
export type SquareRefund={id:string;payment_id?:string;location_id?:string;status:string;amount_money?:Money;unlinked?:boolean};
export type SquareDispute={id:string;location_id?:string;state:string;amount_money?:Money;disputed_payment?:{payment_id?:string}};
export type SquareFinancialEvent={event_id:string;merchant_id:string;type:string;created_at:string;data:{id:string;type:string;object:{refund?:{id:string};dispute?:{id:string}}}};
export const squareFinancialEvents=new Set(['refund.created','refund.updated','dispute.created','dispute.state.updated']);
const disputeStates=new Set(['INQUIRY_EVIDENCE_REQUIRED','INQUIRY_PROCESSING','INQUIRY_CLOSED','EVIDENCE_REQUIRED','PROCESSING','WON','LOST','ACCEPTED']);
export type SquareFinancialDependencies={retrieveRefund(id:string):Promise<SquareRefund>;retrieveDispute(id:string):Promise<SquareDispute>;retrievePayment(id:string):Promise<SquarePayment>;retrieveOrder(id:string):Promise<SquareOrder>;findTransaction(orderId:string):Promise<SquareTransaction|null>;commit(evidence:Record<string,unknown>):Promise<{reason:string}>};
const money=(v:Money|undefined,max:number)=>!!v&&v.currency==='USD'&&Number.isSafeInteger(v.amount)&&v.amount>=0&&v.amount<=max;
/** A signed notification identifies the resource. Re-read its current Square state;
 * bind it to the attached merchant/location/order before writing any financial effect. */
export async function reconcileSquareFinancialEvent(event:SquareFinancialEvent,binding:SquareBinding,hash:string,deps:SquareFinancialDependencies){
 if(!squareFinancialEvents.has(event.type)||!identity.test(event.event_id??'')||event.merchant_id!==binding.accountId||!Number.isFinite(Date.parse(event.created_at))||!/^[a-f0-9]{64}$/.test(hash))throw Error('Square financial event identity does not match.');
 const kind=event.type.startsWith('refund.')?'refund':'dispute',objectId=event.data?.object?.[kind]?.id;
 if(event.data?.type!==kind||!objectId||!identity.test(objectId)||event.data.id!==objectId)throw Error('Square financial resource identity is incomplete.');
 const resource=kind==='refund'?await deps.retrieveRefund(objectId):await deps.retrieveDispute(objectId);
 const refund=kind==='refund'?resource as SquareRefund:null,dispute=kind==='dispute'?resource as SquareDispute:null;
 const state=refund?.status??dispute?.state,paymentId=refund?.payment_id??dispute?.disputed_payment?.payment_id;
 if(resource.id!==objectId||resource.location_id!==binding.locationId||!paymentId||!identity.test(paymentId)||refund?.unlinked||!(refund?['PENDING','COMPLETED','REJECTED','FAILED'].includes(state??''):disputeStates.has(state??'')))throw Error('Square financial resource ownership or state does not match.');
 const payment=await deps.retrievePayment(paymentId);
 if(payment.id!==paymentId||payment.location_id!==binding.locationId||!payment.order_id||!identity.test(payment.order_id)||payment.status!=='COMPLETED')throw Error('Square financial payment ownership does not match.');
 const order=await deps.retrieveOrder(payment.order_id),tx=await deps.findTransaction(payment.order_id);
 if(!tx){if(order.metadata?.tenant_id===binding.tenantId||order.metadata?.tenant_payment_provider_id===binding.providerId)throw Error('Square financial checkout attachment requires reconciliation.');return{reason:'unrelated-payment'};}
 const amount=tx.amount_cents,m=order.metadata;
 if(!uuid.test(tx.id)||!uuid.test(tx.order_id)||!Number.isSafeInteger(amount)||amount<=0||tx.currency!=='USD'||tx.external_id!==order.id||order.id!==payment.order_id||order.location_id!==binding.locationId||order.reference_id!==tx.id||m?.tenant_id!==binding.tenantId||m?.tenant_payment_provider_id!==binding.providerId||m?.order_id!==tx.order_id||m?.payment_transaction_id!==tx.id
  ||[payment.amount_money,payment.total_money,order.total_money].some(v=>!money(v,amount)||v?.amount!==amount)||!money(resource.amount_money,amount)||resource.amount_money?.amount===0
  ||(payment.tip_money&&(!money(payment.tip_money,0)))||!order.tenders?.some(t=>(t.payment_id??t.id)===paymentId))throw Error('Square financial order correlation or amount does not match.');
 const refunded=payment.refunded_money??{amount:0,currency:'USD'};
 if(!money(refunded,amount)||(refund?.status==='COMPLETED'&&refunded.amount<(refund.amount_money?.amount??Infinity)))throw Error('Square refund total is not verified.');
 const result=await deps.commit({tenant_id:binding.tenantId,provider_id:binding.providerId,provider_account_id:binding.accountId,order_id:tx.order_id,transaction_id:tx.id,external_order_id:order.id,payment_id:payment.id,location_id:binding.locationId,amount_cents:amount,currency:'USD',event_id:event.event_id,event_type:event.type,event_created_at:event.created_at,verified_payload_sha256:hash,kind,object_id:objectId,object_state:state,object_amount_cents:resource.amount_money!.amount,cumulative_refunded_cents:refunded.amount});
 if(!['recorded-review-required','already-processed'].includes(result.reason))throw Error('Square financial evidence was not committed.');return result;
}
