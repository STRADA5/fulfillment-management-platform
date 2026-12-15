import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CustomerPortalSchema } from "./contracts";
import {customerPortalLoginPath} from './access-input';

export const getCustomerPortalSession = cache(async (portalCode?:unknown) => {
  const client = await createSupabaseServerClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect(customerPortalLoginPath(portalCode));
  return { client, user: data.user };
});

export async function readCustomerPortal(slug?: string, accountId?: string) {
  const { client } = await getCustomerPortalSession(slug);
  const { data, error } = await client.rpc("read_bulk_buyer_portal", {
    p_portal_slug: slug ?? null,
    p_account: accountId ?? null,
  });
  if (error) throw new Error("The customer ordering portal is temporarily unavailable.");
  return CustomerPortalSchema.parse(data);
}
