"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCustomerPortalSession } from "@/lib/customer-portal/data";
import { parseBuyerCatalogForm } from "@/lib/customer-portal/catalog-input";

const uuid = z.uuid();

function back(tenantId: string, result: "saved" | "failed") {
  revalidatePath("/fulfillment/buyers");
  revalidatePath("/order");
  redirect(`/fulfillment/buyers?client=${tenantId}&${result === "saved" ? "notice=saved" : "error=save-failed"}`);
}

export async function configureBuyerAccountAction(formData: FormData) {
  // Retired compatibility entry: never submit or mint a replacement request.
  const tenant=formData instanceof FormData&&formData.getAll('tenantId').length===1?uuid.safeParse(formData.get('tenantId')):null;
  const hasRequest=formData instanceof FormData&&formData.getAll('requestId').length>0;
  const request=hasRequest&&formData.getAll('requestId').length===1?uuid.safeParse(formData.get('requestId')):null;
  redirect(`/fulfillment/buyers?${tenant?.success?`client=${tenant.data}&`:''}${request?.success?`request=${request.data}&`:''}error=${hasRequest?'setup-unverified':'account-review-required'}`);
}

export async function configureBuyerCatalogAction(formData: FormData) {
  const value = parseBuyerCatalogForm(formData);
  if (!value) redirect("/fulfillment/buyers?error=invalid-catalog");
  const { client } = await getCustomerPortalSession();
  const { error } = await client.rpc("configure_bulk_buyer_catalog", {
    p_tenant: value.tenantId,
    p_input: { account_id: value.accountId, variant_id: value.product[0], batch_id: value.product[1],
      unit_price_cents: value.price, minimum_quantity: value.minimum, quantity_increment: value.increment,
      maximum_quantity: value.maximum, active: true,
      price_tiers: value.tierMinimum ? [{ minimum_quantity: value.tierMinimum, unit_price_cents: value.tierPrice }] : [] },
  });
  back(value.tenantId, error ? "failed" : "saved");
}

export async function setBuyerSourceAction(formData: FormData) {
  // Retired compatibility entry. Never authenticate, write, refresh caches or
  // create another key; preserve an original valid recovery boundary if given.
  const one=(name:string)=>formData instanceof FormData&&formData.getAll(name).length===1?uuid.safeParse(formData.get(name)):null;
  const tenant=one('tenantId'),account=one('accountId'),request=one('requestId');
  if(tenant?.success&&account?.success&&request?.success)redirect(`/fulfillment/buyers/source?client=${tenant.data}&account=${account.data}&request=${request.data}`);
  const uncertain=formData instanceof FormData&&formData.getAll('requestId').length>0;
  redirect(`/fulfillment/buyers?${tenant?.success?`client=${tenant.data}&`:''}${request?.success?`request=${request.data}&`:''}error=${uncertain?'setup-unverified':'source-review-required'}`);
}

export async function configureCustomerPortalAction(formData: FormData) {
  // Retired no-I/O compatibility gate, not a fresh or replayed portal write.
  const tenant=formData instanceof FormData&&formData.getAll('tenantId').length===1?uuid.safeParse(formData.get('tenantId')):null;
  const hasRequest=formData instanceof FormData&&formData.getAll('requestId').length>0;
  const request=hasRequest&&formData.getAll('requestId').length===1?uuid.safeParse(formData.get('requestId')):null;
  redirect(`/fulfillment/buyers?${tenant?.success?`client=${tenant.data}&`:''}${request?.success?`request=${request.data}&`:''}error=${hasRequest?'setup-unverified':'portal-review-required'}`);
}

export async function approveCustomerAccessAction(formData: FormData) {
  // Compatibility entry only. Do not bypass the reviewed approval foundation
  // or interpret an empty legacy response as a saved permission grant.
  const tenant=formData.getAll('tenantId').length===1?uuid.safeParse(formData.get('tenantId')):null;
  redirect(`/fulfillment/buyers?${tenant?.success?`client=${tenant.data}&`:''}error=approval-review-required`);
}
