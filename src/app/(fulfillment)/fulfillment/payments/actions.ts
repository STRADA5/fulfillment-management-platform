'use server';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {bindingForProvider,configuredBindings,stripeFor} from '@/lib/integrations/stripe';
export type LiveStripeReadiness={configured:boolean;accountVerified:boolean;chargesEnabled:boolean;registered:boolean;accountId?:string;error?:string};
/** Read-only verification in the server that holds the saved credential. No
 * credential is returned, copied, registered or substituted for actor identity. */
export async function verifySavedLiveStripe(owner:string):Promise<LiveStripeReadiness>{
 const unavailable={configured:false,accountVerified:false,chargesEnabled:false,registered:false};
 if(!z.uuid().safeParse(owner).success)return {...unavailable,error:'Choose an authorized company.'};
 const {client}=await getFulfillmentAccessSession();
 const allowed=await client.rpc('can_inspect_fulfillment_payment_provider',{p_tenant:owner});
 if(allowed.error||allowed.data!==true)return {...unavailable,error:'Your account cannot review this company’s payment setup.'};
 let phase:'configuration'|'merchant'|'provider'='configuration';
 try{
  const bindings=configuredBindings().filter(b=>b.tenantId===owner&&b.environment==='live'&&b.providerType==='stripe_direct');
  const primaryId=process.env.SHARED_STOCK_STRIPE_LIVE_PROVIDER?.trim();
  if(primaryId){const primary=bindingForProvider(primaryId);if(primary?.tenantId===owner)bindings.push(primary);}
  if(bindings.length!==1)return {...unavailable,error:bindings.length?'More than one live merchant is configured. Review the company mapping.':'A valid restricted live Stripe key and signing secret have not both been configured for this company.'};
  const binding=bindings[0];
  if(binding.environment!=='live'||binding.providerType!=='stripe_direct'||!/^rk_live_[A-Za-z0-9]+$/.test(binding.apiKey))return {...unavailable,error:'This company needs its restricted live Stripe key.'};
  phase='merchant';
  const account=await stripeFor(binding).accounts.retrieveCurrent();
  if(account.id!==binding.accountId)return {...unavailable,configured:true,error:'The saved credential belongs to a different Stripe merchant. Review the company mapping.'};
  phase='provider';
  const row=await client.from('payment_providers').select('id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at').eq('id',binding.providerId).eq('tenant_id',owner).maybeSingle();
  if(row.error)return {...unavailable,configured:true,accountVerified:true,chargesEnabled:account.charges_enabled,accountId:account.id,error:'Merchant verified, but the platform provider record could not be checked.'};
  const p=row.data;
  return {configured:true,accountVerified:true,chargesEnabled:account.charges_enabled,accountId:account.id,registered:!!p&&p.external_account_id===account.id&&p.provider_type==='stripe_direct'&&p.environment==='live'&&p.status==='active'&&p.onboarding_status==='connected'&&p.health_status==='healthy'&&!p.deleted_at};
 }catch(error){
  const type=error&&typeof error==='object'&&'type' in error?error.type:null;
  const message=phase==='configuration'?'The saved Stripe merchant configuration could not be read. It needs correction before any key is replaced.'
   :type==='StripePermissionError'?'Stripe denied account verification. The saved restricted key needs permission to read its merchant account.'
   :type==='StripeAuthenticationError'?'Stripe rejected the saved live key. Its full value or validity needs correction in the server secret manager.'
   :type==='StripeConnectionError'?'Stripe could not be reached. Keep the saved key and retry the connection check.'
   :phase==='provider'?'The merchant check finished, but the platform provider lookup failed. Keep the saved key.'
   :'The saved Stripe credential could not complete merchant verification. Contact support before replacing it.';
  return {...unavailable,configured:phase!=='configuration',error:message};
 }
}
