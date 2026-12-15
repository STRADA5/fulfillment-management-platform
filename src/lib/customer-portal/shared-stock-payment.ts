import 'server-only';
import {z} from 'zod';
import {bindingForProvider,verifiedProvider} from '@/lib/integrations/stripe';
import {getCustomerPortalSession} from './data';
import {sharedStockRpc} from './shared-stock-checkout';

const paymentDetails=z.object({
  tenant_id:z.uuid(),order_id:z.uuid(),payment_transaction_id:z.uuid(),
  amount_cents:z.number().int().positive(),created_at:z.iso.datetime({offset:true}),
  external_id:z.string().nullable(),
});

type PaymentMode='test'|'live';

function sharedStockProvider(mode:PaymentMode,account:string){
  const test=mode==='test';
  if(test&&account!==process.env.SHARED_STOCK_STRIPE_TEST_ACCOUNT?.trim())return undefined;
  const provider=(test?process.env.SHARED_STOCK_STRIPE_TEST_PROVIDER:process.env.SHARED_STOCK_STRIPE_LIVE_PROVIDER)?.trim();
  if(!provider)return undefined;
  const binding=bindingForProvider(provider);
  return binding?.environment===mode&&binding.providerType==='stripe_direct'?binding:undefined;
}

export function sharedStockPaymentAvailability(account:string){
  return {liveProvider:sharedStockProvider('live',account)?.providerId,test:!!sharedStockProvider('test',account)};
}

export async function startSharedStockPayment(account:string,request:string,actor:string,mode:PaymentMode){
  const {client,user}=await getCustomerPortalSession();
  if(actor!==user.id)throw new Error('Sign-in changed.');
  const {document}=await sharedStockRpc(account,request,'read',null,actor);
  if(document?.status!=='confirmed'||document.payment_status!=='pending'||!!document.live_payment_provider!==(mode==='live'))
    throw new Error('Order unavailable for payment.');

  const configured=sharedStockProvider(mode,account);
  if(!configured||(mode==='live'&&document.live_payment_provider!==configured.providerId))throw new Error('Checkout unavailable.');
  const origin=new URL(process.env.APP_ORIGIN?.trim()??'');
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)
    throw new Error('Checkout origin unavailable.');

  const {binding,client:settlement,stripe}=await verifiedProvider(configured.providerId,true);
  const {data,error}=await client.rpc(`begin_shared_stock_${mode}_payment`,{
    p_account:account,p_request:request,p_provider:binding.providerId,
  });
  const payment=paymentDetails.safeParse(data);
  if(error||!payment.success||payment.data.tenant_id!==binding.tenantId)throw new Error('Checkout unavailable.');
  const order=payment.data;
  const sessionId=new RegExp(`^cs_${mode}_[a-zA-Z0-9]+$`);
  if(order.external_id&&!sessionId.test(order.external_id))throw new Error('Payment session mode mismatch.');

  const returnUrl=new URL('/order/assembly',origin);
  returnUrl.search=new URLSearchParams({account,request}).toString();
  const metadata={
    tenant_id:order.tenant_id,tenant_payment_provider_id:binding.providerId,order_id:order.order_id,
    payment_transaction_id:order.payment_transaction_id,checkout_source:`shared_stock_${mode}`,
  };
  const session=order.external_id
    ? await stripe.checkout.sessions.retrieve(order.external_id)
    : await stripe.checkout.sessions.create({
      mode:'payment',payment_method_types:['card'],
      line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:order.amount_cents,
        product_data:{name:mode==='live'?'Strada Fulfillment order':'Strada Fulfillment pilot order'}}}],
      metadata,
      ...(mode==='live'?{payment_intent_data:{metadata}}:{}),
      expires_at:Math.floor(Date.parse(order.created_at)/1000)+46*60,
      success_url:returnUrl.href,cancel_url:returnUrl.href,
    },{idempotencyKey:`shared-stock-${mode}:${order.payment_transaction_id}`});
  const checkoutUrl=new URL(session.url??'');
  if(!sessionId.test(session.id)||session.livemode!==(mode==='live')||session.status!=='open'||
    session.amount_total!==order.amount_cents||session.currency!=='usd'||
    Object.entries(metadata).some(([key,value])=>session.metadata?.[key]!==value)||
    checkoutUrl.protocol!=='https:'||checkoutUrl.hostname!=='checkout.stripe.com'||
    checkoutUrl.port||checkoutUrl.username||checkoutUrl.password)throw new Error('Checkout requires review.');
  if(!order.external_id){
    const attached=await settlement.rpc(`attach_shared_stock_${mode}_session`,{
      p_transaction:order.payment_transaction_id,p_provider:binding.providerId,p_session:session.id,
    });
    if(attached.error||attached.data!==true)throw new Error('Checkout requires reconciliation.');
  }
  return checkoutUrl.href;
}
