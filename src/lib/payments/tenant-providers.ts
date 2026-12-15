import "server-only";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { configuredBindings } from "@/lib/integrations/stripe";
import { configuredSquareBindings } from "@/lib/integrations/square";
export type TenantPaymentProvider = { id:string; providerType:string; displayName:string; checkoutReady:boolean };
/** Actor JWT/RLS chooses visible providers; configuration narrows readiness without exposing secrets. */
export async function getActiveTenantPaymentProviders(tenantId:string): Promise<TenantPaymentProvider[]> {
 const {client} = await getFulfillmentAccessSession();
 const bindings = [...configuredBindings(), ...configuredSquareBindings()].filter(binding => binding.tenantId === tenantId);
 if (!bindings.length) return [];
 const {data,error} = await client.from("payment_providers").select("id,tenant_id,provider_type,display_name,external_account_id,environment,status,onboarding_status,health_status").eq("tenant_id",tenantId).eq("status","active").is("deleted_at",null);
 if (error) return [];
 return (data ?? []).flatMap(row => {
  const binding = bindings.find(value => value.providerId === row.id && value.providerType === row.provider_type && value.accountId === row.external_account_id && value.environment === row.environment);
  return binding ? [{id:String(row.id),providerType:String(row.provider_type),displayName:String(row.display_name),checkoutReady:row.onboarding_status === "connected" && row.health_status === "healthy" && !(binding.providerType === "square" && binding.environment === "live")}] : [];
 });
}
export function isTenantPaymentProviderCheckoutReady(provider:TenantPaymentProvider) { return provider.checkoutReady; }
