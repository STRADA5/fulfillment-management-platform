"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {recordCompanyAuthHistory} from '@/lib/auth/company-history';
import { getCustomerPortalSession } from "@/lib/customer-portal/data";
import { applicationOrigin } from "@/lib/auth/origin";
import { confirmCustomerOrderAction } from "./confirmation-actions";
import { confirmCustomerCancellationAction } from "./cancellation-actions";
import {parseCustomerAccessForm,parseCustomerSignupForm,parseCustomerAccessResult,customerPortalFromForm} from '@/lib/customer-portal/access-input';

function message(kind: "error" | "notice", value: string, portal?: string, accountId?: string) {
  const params = new URLSearchParams({ [kind]: value });
  if (portal) params.set("portal", portal);
  if (accountId) params.set("account", accountId);
  return `/order?${params.toString()}`;
}

export async function requestCustomerAccessAction(formData: FormData) {
  const value=parseCustomerAccessForm(formData);
  if (!value) redirect(message("error", "invalid-request",customerPortalFromForm(formData)));
  const { client } = await getCustomerPortalSession(value.portal);
  return requestAccessAndRedirect(client,value);
}

async function requestAccessAndRedirect(client:Awaited<ReturnType<typeof createSupabaseServerClient>>,value:{portal:string;name:string}){
  let response;
  try { response=await client.rpc('request_bulk_buyer_access',{p_portal_slug:value.portal,p_name:value.name}); }
  catch { /* The write may have committed. Do not claim failure or retry it. */ }
  if(response?.error?.code==='40400')redirect(message('error','portal-unavailable',value.portal));
  const receipt=!response?.error?parseCustomerAccessResult(response?.data):null;
  if(!receipt)redirect(message('error','access-unverified',value.portal));
  // Existing membership is observed, never created by this action. Redirects
  // are outside the transport try/catch and the portal re-reads current access.
  redirect(message('notice',receipt.status==='pending'?'requested':'access-observed',value.portal));
}

export async function submitCustomerOrderAction(formData: FormData) {
  // Retained export, deliberately no legacy success/error redirect. Every
  // application purchase entry now requires original immutable evidence.
  return confirmCustomerOrderAction({}, formData);
}

export async function cancelCustomerOrderAction(formData: FormData) {
  // Retained entry requires the same explicit confirmation and original proof.
  // Old forms without actor/confirmation cannot fall back to pointer redirects.
  return confirmCustomerCancellationAction({}, formData);
}

export async function signOutCustomerAction() {
  const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
  let verifiedActor:string|undefined;try{const {data,error}=await client.auth.getUser();if(!error)verifiedActor=data.user?.id;}catch{}
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw new Error("Sign out could not be completed. Try again before leaving this device.");
  if(verifiedActor)await recordCompanyAuthHistory(verifiedActor,'sign_out');
  redirect("/order");
}

export async function signUpCustomerAction(formData: FormData) {
  const value=parseCustomerSignupForm(formData);
  if (!value) redirect(`/order/signup?error=invalid&portal=${encodeURIComponent(customerPortalFromForm(formData))}`);
  let origin: string;
  try { origin = applicationOrigin(); } catch { redirect(`/order/signup?error=configuration&portal=${encodeURIComponent(value.portal)}`); }
  const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
  const next = `/order?portal=${encodeURIComponent(value.portal)}`;
  let response;
  try { response=await client.auth.signUp({
    email: value.email,
    password: value.password,
    options: {
      data: { full_name: value.name },
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  }); } catch { /* Auth may have accepted signup; keep the outcome unknown. */ }
  const actor=z.uuid().safeParse(response?.data?.user?.id);
  if(!response||response.error||!actor.success)redirect(`/order/signup?error=signup-unverified&portal=${encodeURIComponent(value.portal)}`);
  const session=response.data.session;
  if(session===null)redirect(`/order/signup?notice=check-email&portal=${encodeURIComponent(value.portal)}`);
  if(!session||session.user?.id!==actor.data||typeof session.access_token!=='string'||!session.access_token.length)redirect(`/order/signup?error=signup-unverified&portal=${encodeURIComponent(value.portal)}`);
  return requestAccessAndRedirect(client,value);
}
