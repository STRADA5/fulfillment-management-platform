import Link from "next/link";
import { z } from "zod";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { ClientBrandProfile, publicClientLogoPath } from "@/lib/fulfillment-access/branding-contracts";
import { BrandDetailsForm, BrandLogoForm } from "./forms";
export default async function ClientBrandingPage({ params, searchParams }: { params: Promise<{ client: string }>; searchParams: Promise<{ record?: string }> }) {
  const [{ client: tenant },query,{ client,user }] = await Promise.all([params,searchParams,getFulfillmentAccessSession()]);
  let profile: z.infer<typeof ClientBrandProfile> | undefined;
  if (z.uuid().safeParse(tenant).success) {
    const result = await client.rpc("read_client_branding",{p_tenant:tenant});
    const parsed = ClientBrandProfile.safeParse(result.data);
    if (!result.error && parsed.success && parsed.data.tenant_id === tenant) profile = parsed.data;
  }
  const scope = { actor: user.id, tenant, version: profile?.version ?? 0 };
  return <main className="mx-auto max-w-5xl px-6 py-10"><Link href="/fulfillment/clients" className="text-cyan-200">← Client workspaces</Link><h1 className="mt-6 text-3xl font-semibold">Company branding</h1>
    {!profile ? <p role="alert" className="mt-6">Branding could not be loaded for this account. Verify the company and your setup permissions before uploading a logo.</p> : <>
      <p className="mt-3 text-slate-300">{profile.details.company_name} · this client’s logo and company information</p>
      {query.record && query.record === profile.last_request_id ? <p role="status" className="mt-6 rounded border border-emerald-500 p-4">Branding saved and confirmed for this company.</p> : null}
      <section aria-label="Branding preview" className="mt-8 rounded-xl border border-slate-600 bg-slate-900 p-6" style={{borderTopColor:profile.details.accent_color,borderTopWidth:4}}>
        {profile.logo_id ? <img src={publicClientLogoPath(tenant,profile.logo_id)} alt={`${profile.details.company_name} logo`} className="mb-5 max-h-36 max-w-64 object-contain" /> : <p className="mb-5 text-sm text-slate-400">No company logo uploaded yet.</p>}
        <h2 className="text-2xl font-semibold">{profile.details.company_name}</h2><p className="mt-2">{profile.details.contact_email}{profile.details.phone ? ` · ${profile.details.phone}` : ""}</p><p className="mt-2 whitespace-pre-line text-sm">{[profile.details.address.line1,profile.details.address.line2,[profile.details.address.city,profile.details.address.region,profile.details.address.postal_code].filter(Boolean).join(", "),profile.details.address.country].filter(Boolean).join("\n")}</p>
      </section>
      <div key={`${tenant}:${user.id}:${query.record===profile.last_request_id?query.record:'editing'}`} className="mt-10 grid gap-10"><BrandLogoForm scope={{...scope,request:crypto.randomUUID()}} /><BrandDetailsForm scope={{...scope,request:crypto.randomUUID()}} details={profile.details} /></div>
    </>}
  </main>;
}
