"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NewClientDetails, NewClientReceipt, ClientOnboardingRow } from "@/lib/fulfillment-access/client-onboarding";
import {PricedClientReceipt} from '@/lib/fulfillment-access/client-pricing';
import {clientPricingRequestId} from '@/lib/fulfillment-access/client-request-ids';
import {generatedClientWorkspaceCode} from '@/lib/fulfillment-access/client-workspace-code';
import {deliverClientOwnerInvitation} from '@/lib/fulfillment-access/staff-mail';
import {StaffMailSummary,type MailSummary} from '@/lib/fulfillment-access/staff-mail-contracts';
import {ClientSupplierSelection} from '@/lib/fulfillment-access/client-pricing';

export type ClientSetupResult =
 | {status:'idle'|'unavailable'|'duplicate'|'denied'}
 | {status:'invalid';issues?:Record<string,string>}
 | {status:'prepared';invitation:string;company:string;client:string;workspaceCode?:string;alreadySaved?:boolean;email?:MailSummary};
const fields=['actor','provider','request','company_name','owner_email','contact_email','timezone','parent_company','phone','line1','line2','city','region','postal_code','country','authorized','supplier_price_mode'] as const;
const labels:Record<string,string>={company_name:'Company name',owner_email:'Owner email',contact_email:'Business contact email',timezone:'Business time zone',country:'Country code',parent_company:'Parent company',phone:'Phone',line1:'Address',line2:'Address line 2',city:'City',region:'State or region',postal_code:'Postal code'};
const canonicalCompany=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const ExistingClient=ClientOnboardingRow.extend({workspace_code:z.string().min(3).max(63).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)});

export async function createClientWorkspace(_:ClientSetupResult,form:FormData):Promise<ClientSetupResult>{
 const issues:Record<string,string>={};
 for(const name of fields)if(form.getAll(name).length!==1)issues[name]=`Enter ${labels[name]??name} once.`;
 if(form.getAll('slug').length>1)issues.session='The form changed. Refresh before creating a workspace.';
 if(form.get('authorized')!=='on')issues.authorized='Confirm that you are authorized to create this workspace and invite its owner.';
 const ids=z.object({actor:z.uuid(),provider:z.uuid(),request:z.uuid()}).safeParse(Object.fromEntries(['actor','provider','request'].map(name=>[name,form.get(name)])));
 if(!ids.success)issues.session='Your form session is invalid. Refresh and sign in again.';
 const priceMode=ClientSupplierSelection.safeParse(form.get('supplier_price_mode'));
 if(!priceMode.success)issues.supplier_price_mode='Choose Retail, Tier 2 or Top Tier for the prices this client pays the supplier.';
 const details=NewClientDetails.safeParse({...Object.fromEntries(['company_name','owner_email','contact_email','timezone','parent_company','phone'].map(name=>[name,form.get(name)])),slug:'client',address:Object.fromEntries(['line1','line2','city','region','postal_code','country'].map(name=>[name,form.get(name)]))});
 if(!details.success)for(const issue of details.error.issues){const name=String(issue.path.at(-1));issues[name]=name==='owner_email'?'Enter a valid owner email address.':name==='contact_email'?'Enter a valid business contact email address.':name==='timezone'?'Enter a valid time zone, such as America/Chicago.':name==='country'?'Enter the two-letter country code, such as US.':name==='company_name'?'Enter a company name between 2 and 160 characters.':`Check ${labels[name]??'this field'} for its length and unsupported characters.`;}
 if(Object.keys(issues).length||!ids.success||!details.success||!priceMode.success)return{status:'invalid',issues};
 const input={...details.data,slug:generatedClientWorkspaceCode(ids.data.provider,details.data.company_name,details.data.owner_email)};
 try{
  const client=await createSupabaseServerClient(),auth=await client.auth.getUser();
  if(auth.error||auth.data.user?.id!==ids.data.actor)return{status:'denied'};
  // A scoped exact lookup avoids creating a second workspace for a saved client.
  // It only returns an existing record; it never merges businesses or grants access.
  const lookup=await client.rpc('find_fulfillment_client_setup',{p_provider:ids.data.provider,p_company:input.company_name,p_owner_email:input.owner_email});
  const existing=z.array(ExistingClient).max(2).safeParse(lookup.data);
  if(lookup.error||!existing.success)return{status:lookup.error?.code==='42501'?'denied':'unavailable'};
  if(existing.data.some(row=>canonicalCompany(row.company_name)!==canonicalCompany(input.company_name)||row.owner_email!==input.owner_email))return{status:'unavailable'};
  if(existing.data.length>1||existing.data[0]?.status==='cancelled')return{status:'duplicate'};
  const saved=existing.data[0];
  const existingResult=():ClientSetupResult=>({status:'prepared',invitation:saved!.id,company:saved!.company_name,client:saved!.client_tenant_id,workspaceCode:saved!.workspace_code,alreadySaved:true});
  if(saved&&(saved.status!=='pending'||saved.workspace_code!==input.slug))return existingResult();
  const result=await client.rpc('create_fulfillment_client_with_prices',{p_provider:ids.data.provider,p_details:input,p_mode:priceMode.data,p_request:ids.data.request});
  if(result.error){if(result.error.code==='23505'&&saved)return existingResult();return{status:result.error.code==='23505'?'duplicate':result.error.code==='42501'?'denied':'unavailable'};}
  const combined=PricedClientReceipt.safeParse(result.data);
  if(!combined.success||combined.data.actor_user_id!==ids.data.actor||combined.data.provider_id!==ids.data.provider||combined.data.request_id!==ids.data.request||combined.data.supplier_pricing.request_id!==clientPricingRequestId(ids.data.request)||combined.data.supplier_pricing.actor_user_id!==ids.data.actor||combined.data.supplier_pricing.provider_id!==ids.data.provider||combined.data.supplier_pricing.version!==1||combined.data.supplier_pricing.price_mode!==priceMode.data||combined.data.supplier_pricing.client_tenant_id!==combined.data.workspace.client_tenant_id)return{status:'unavailable'};
  const receipt=NewClientReceipt.safeParse(combined.data.workspace);
  if(!receipt.success||receipt.data.company_name!==input.company_name||receipt.data.owner_email!==input.owner_email)return{status:'unavailable'};
  // A failed or lost email result cannot undo a verified workspace creation.
  let email:MailSummary={state:'unconfirmed'};
  try{const sent=await deliverClientOwnerInvitation({invitation:receipt.data.invitation_id,version:receipt.data.version,request:ids.data.request,resend:false,unconfirmedAck:false});email=StaffMailSummary.safeParse(sent).data??{state:'unconfirmed'};}catch{/* Preserve the confirmed workspace and show separate mail uncertainty. */}
  revalidatePath('/fulfillment/clients');
  return{status:'prepared',invitation:receipt.data.invitation_id,company:receipt.data.company_name,client:receipt.data.client_tenant_id,workspaceCode:input.slug,email};
 }catch{return{status:'unavailable'};}
}

export type OwnerAcceptResult = { status: "idle" | "invalid" | "unavailable" } | { status: "active"; client: string };
export async function acceptClientWorkspace(_: OwnerAcceptResult, form: FormData): Promise<OwnerAcceptResult> {
  const names = ["invitation", "version", "request", "authorized"];
  if (names.some(name => form.getAll(name).length !== 1) || form.get("authorized") !== "on") return { status: "invalid" };
  const parsed = z.object({ invitation: z.uuid(), version: z.coerce.number().int().positive(), request: z.uuid() }).safeParse(Object.fromEntries(names.slice(0, 3).map(n => [n, form.get(n)])));
  if (!parsed.success) return { status: "invalid" };
  try {
    const client = await createSupabaseServerClient();
    const auth = await client.auth.getUser();
    if (auth.error || !auth.data.user) return { status: "unavailable" };
    const result = await client.rpc("accept_client_workspace_invitation", { p_invitation: parsed.data.invitation, p_expected_version: parsed.data.version, p_request: parsed.data.request });
    const receipt = z.object({ client_tenant_id: z.uuid(), status: z.literal("active") }).strict().safeParse(result.data);
    if (result.error || !receipt.success) return { status: "unavailable" };
    revalidatePath("/fulfillment", "layout");
    return { status: "active", client: receipt.data.client_tenant_id };
  } catch { return { status: "unavailable" }; }
}

export async function cancelClientInvitation(form: FormData) {
  const parsed = z.object({ invitation: z.uuid(), version: z.coerce.number().int().positive(), request: z.uuid() }).safeParse(Object.fromEntries(["invitation", "version", "request"].map(name => [name, form.get(name)])));
  if (!parsed.success || form.get("cancelConfirmed") !== "on") throw new Error("Confirm the pending invitation to cancel.");
  const client = await createSupabaseServerClient();
  const auth = await client.auth.getUser();
  if (auth.error || !auth.data.user) throw new Error("Sign in before changing the invitation.");
  const result = await client.rpc("cancel_client_workspace_invitation", { p_invitation: parsed.data.invitation, p_expected_version: parsed.data.version, p_request: parsed.data.request });
  if (result.error || result.data?.status !== "cancelled" || result.data?.invitation_id !== parsed.data.invitation) throw new Error("Cancellation could not be confirmed. Refresh the client list before trying again.");
  revalidatePath("/fulfillment/clients");
}
