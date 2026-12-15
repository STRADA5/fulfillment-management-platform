// Synthetic transport for the disposable Square runtime only; never imported by application code.
import {writeFileSync} from 'node:fs';
export const id=n=>`fade1000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const binding={providerId:id(1),tenantId:id(2),accountId:'EXAMPLE_MERCHANT',locationId:'EXAMPLE_LOCATION',providerType:'square',environment:'test',accessToken:'synthetic-only',webhookSignatureKey:'synthetic-only',webhookNotificationUrl:`https://example.invalid/api/payments/square/webhook/${id(1)}`};
if(process.env.SOLSEAL_SQUARE_RUNTIME==='1'){
 const records=new Map(),metrics={committed:0,attempts:0,reads:0};
 const report=()=>writeFileSync(process.env.SQUARE_RUNTIME_PROOF_PATH,JSON.stringify(metrics));
 const response=v=>Response.json(v),money=amount=>({amount,currency:'USD'});
 globalThis.fetch=async(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);metrics.reads++;
  if(url.hostname==='connect.squareupsandbox.com'){
   if(url.pathname==='/v2/merchants/me')return response({merchant:{id:binding.accountId,status:'ACTIVE',currency:'USD'}});
   if(url.pathname==='/v2/locations/'+binding.locationId)return response({location:{id:binding.locationId,merchant_id:binding.accountId,status:'ACTIVE',currency:'USD'}});
   if(url.pathname==='/v2/refunds/REFUND')return response({refund:{id:'REFUND',payment_id:'PAYMENT',location_id:binding.locationId,status:'COMPLETED',amount_money:money(200)}});
   if(url.pathname==='/v2/disputes/DISPUTE')return response({dispute:{id:'DISPUTE',disputed_payment:{payment_id:'PAYMENT'},location_id:binding.locationId,state:'WON',amount_money:money(500)}});
   if(url.pathname==='/v2/payments/PAYMENT')return response({payment:{id:'PAYMENT',order_id:'SQUARE_ORDER',location_id:binding.locationId,status:'COMPLETED',amount_money:money(1000),total_money:money(1000),refunded_money:money(200)}});
   if(url.pathname==='/v2/orders/SQUARE_ORDER')return response({order:{id:'SQUARE_ORDER',location_id:binding.locationId,reference_id:id(3),metadata:{tenant_id:binding.tenantId,tenant_payment_provider_id:binding.providerId,order_id:id(4),payment_transaction_id:id(3)},total_money:money(1000),tenders:[{payment_id:'PAYMENT'}]}});
  }
  if(url.hostname==='abcdefghijklmnopqrst.supabase.co'){
   if(url.pathname==='/rest/v1/payment_providers')return response({id:binding.providerId,tenant_id:binding.tenantId,provider_type:'square',environment:'test',external_account_id:binding.accountId,status:'active',onboarding_status:'connected',health_status:'healthy',deleted_at:null});
   if(url.pathname==='/rest/v1/payment_transactions'){
    for(const[k,v]of[['tenant_id',binding.tenantId],['provider_id',binding.providerId],['provider_type','square'],['external_id','SQUARE_ORDER']])if(url.searchParams.get(k)!=='eq.'+v)throw Error('Synthetic transaction scope mismatch');
    return response({id:id(3),order_id:id(4),external_id:'SQUARE_ORDER',amount_cents:1000,currency:'USD'});
   }
   if(url.pathname==='/rest/v1/rpc/process_square_financial_event'){
    const e=JSON.parse(options.body).p_evidence;metrics.attempts++;
    if(e.tenant_id!==binding.tenantId||e.provider_id!==binding.providerId||e.transaction_id!==id(3))throw Error('Synthetic financial evidence mismatch');
    if(records.has(e.event_id)){report();return response({reason:'already-processed'});}
    records.set(e.event_id,e);metrics.committed++;report();
    if(e.event_id==='LOST_REPLY')return Response.json({message:'Simulated lost response after durable commit'},{status:503});
    return response({reason:'recorded-review-required'});
   }
  }
  throw Error('Unrecognized network request in isolated Square runtime');
 };
}

