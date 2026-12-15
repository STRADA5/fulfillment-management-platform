import 'server-only';
import {z} from 'zod';
import {verifiedProvider} from '@/lib/integrations/stripe';
import {getCustomerPortalSession} from './data';
import {backorderRpc} from './backorders';
import {approvedBackorderCheckoutUrl} from './backorder-contracts';
const details=z.object({tenant_id:z.uuid(),order_id:z.uuid(),payment_transaction_id:z.uuid(),amount_cents:z.number().int().positive().max(2_000_000_000),created_at:z.iso.datetime({offset:true}),external_id:z.string().nullable()});
export async function startBackorderPayment(account:string,request:string,actor:string){
 const {client,user}=await getCustomerPortalSession();if(user.id!==actor)throw Error('Sign-in changed');
 const {document}=await backorderRpc(account,request,'read',null,actor);
 if(!document||document.status!=='awaiting_payment'||document.payment_status!=='pending'||!document.payment_provider)throw Error('Backorder unavailable for payment');
 const origin=new URL(process.env.APP_ORIGIN?.trim()??'');
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Payment origin unavailable');
 const {binding,client:settlement,stripe}=await verifiedProvider(document.payment_provider,true);
 if(binding.environment!=='live'||binding.providerType!=='stripe_direct')throw Error('Live merchant required');
 const response=await client.rpc('begin_supplier_backorder_payment',{p_account:account,p_request:request,p_provider:binding.providerId});
 const checked=details.safeParse(response.data);
 if(response.error||!checked.success||checked.data.tenant_id!==binding.tenantId||checked.data.order_id!==document.order_id||checked.data.amount_cents!==document.review.total_cents)throw Error('Payment requires review');
 const order=checked.data;if(order.external_id&&!/^cs_live_[a-zA-Z0-9]+$/.test(order.external_id))throw Error('Payment mode mismatch');
 const returnUrl=new URL('/order/backorders',origin);returnUrl.search=new URLSearchParams({account,request}).toString();
 const metadata={tenant_id:order.tenant_id,tenant_payment_provider_id:binding.providerId,order_id:order.order_id,payment_transaction_id:order.payment_transaction_id,checkout_source:'supplier_backorder_live'};
 const session=order.external_id?await stripe.checkout.sessions.retrieve(order.external_id):await stripe.checkout.sessions.create({mode:'payment',payment_method_types:['card'],
  line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:order.amount_cents,product_data:{name:`Backorder ${document.order_number} — payment in full`}}}],
  metadata,payment_intent_data:{metadata},expires_at:Math.floor(Date.parse(order.created_at)/1000)+46*60,
  success_url:returnUrl.href,cancel_url:returnUrl.href},{idempotencyKey:`supplier-backorder-live:${order.payment_transaction_id}`});
 const url=approvedBackorderCheckoutUrl(session.url);
 if(!url||!/^cs_live_[a-zA-Z0-9]+$/.test(session.id)||!session.livemode||session.status!=='open'||session.amount_total!==order.amount_cents||session.currency!=='usd'||
  Object.entries(metadata).some(([k,v])=>session.metadata?.[k]!==v))throw Error('Payment requires reconciliation');
 if(!order.external_id){const attached=await settlement.rpc('attach_supplier_backorder_session',{p_transaction:order.payment_transaction_id,p_provider:binding.providerId,p_session:session.id});if(attached.error||attached.data!==true)throw Error('Payment attachment unverified');}
 return url;
}
