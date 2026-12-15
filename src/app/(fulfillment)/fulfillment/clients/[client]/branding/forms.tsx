"use client";
import { useActionState, useState } from "react";
import { saveBrandDetails, uploadClientLogo, type BrandEditResult } from "./actions";
import type { z } from "zod";
import { ClientBrandDetails } from "@/lib/fulfillment-access/branding-contracts";
const initial: BrandEditResult = { status: "idle" };
type Scope = { actor: string; tenant: string; version: number; request: string };
function Identity({ scope }: { scope: Scope }) {
  return <>{Object.entries(scope).map(([name,value]) => <input key={name} type="hidden" name={name} value={value} />)}</>;
}
function Outcome({ result, href }: { result: BrandEditResult; href: string }) {
  const text = { idle: "", invalid: "Review the form. Logos must be PNG, JPEG or WebP, no larger than 2 MB, and approved for display.", denied: "Your current account cannot change this company’s branding.", changed: "Branding changed while this form was open. Reload the latest details before editing.", unavailable: "The save could not be confirmed. Retry this same request, or reload branding to inspect the current result." }[result.status];
  return text ? <div role="alert"><p>{text}</p><a className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={href}>Reload current branding</a></div> : null;
}
const inputClass = "min-h-11 rounded border border-slate-600 bg-slate-950 px-3 text-slate-100";
export function BrandDetailsForm({ scope, details }: { scope: Scope; details: z.infer<typeof ClientBrandDetails> }) {
  const [original] = useState(scope), [values,setValues] = useState({ company_name: details.company_name, contact_email: details.contact_email, phone: details.phone, accent_color: details.accent_color, ...details.address });
  const [result, submit, pending] = useActionState(saveBrandDetails, initial);
  const locked = pending || result.status === "unavailable" || result.status === "changed";
  const labels = { company_name: "Company name on documents", contact_email: "Company email", phone: "Company phone", accent_color: "Brand color", line1: "Address line 1", line2: "Address line 2", city: "City", region: "State or region", postal_code: "Postal code", country: "Country" };
  return <form action={submit} className="grid gap-4"><Identity scope={original} /><h2 className="text-xl font-semibold">Company information</h2><div className="grid gap-4 sm:grid-cols-2">{(Object.keys(values) as (keyof typeof values)[]).map(name => <label key={name} className="grid gap-2 text-sm">{labels[name]}<input className={inputClass} name={name} required={["company_name","contact_email","accent_color"].includes(name)} type={name === "contact_email" ? "email" : "text"} maxLength={name === "contact_email" ? 254 : name === "phone" ? 40 : 200} value={values[name]} readOnly={locked} onChange={e => setValues({ ...values, [name]: e.target.value })} /></label>)}</div><Outcome result={result} href={`/fulfillment/clients/${scope.tenant}/branding`} /><button type="submit" disabled={pending} className="min-h-11 w-fit rounded bg-cyan-300 px-4 font-semibold text-slate-950">{pending ? "Saving…" : result.status === "unavailable" ? "Check or finish details save" : "Save company branding"}</button></form>;
}
export function BrandLogoForm({ scope }: { scope: Scope }) {
  const [original] = useState(scope), [file,setFile] = useState<File | null>(null), [publish,setPublish] = useState(false);
  const [result,submit,pending] = useActionState(uploadClientLogo,initial);
  const locked = pending || result.status === "unavailable" || result.status === "changed";
  return <form action={data=>{if(file)data.set("logo",file);submit(data);}} className="grid gap-4"><Identity scope={original} /><h2 className="text-xl font-semibold">Company logo</h2><label className="grid gap-2 text-sm">Upload logo<input name="logo" type="file" accept="image/png,image/jpeg,image/webp" required disabled={locked} onChange={e => { if (!locked) setFile(e.target.files?.[0] ?? null); }} className={inputClass} /></label><p className="text-sm text-slate-300">PNG, JPEG or WebP, up to 2 MB. The uploaded logo is resized for clear display and its embedded metadata is removed.</p><input type="hidden" name="publishLogo" value={publish ? "on" : "off"} /><label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={publish} disabled={locked} onChange={e=>setPublish(e.target.checked)} className="mt-1" />This is this company’s approved logo, and I authorize displaying it on branded pages and documents.</label><Outcome result={result} href={`/fulfillment/clients/${scope.tenant}/branding`} /><button type="submit" disabled={pending || !file || !publish} className="min-h-11 w-fit rounded bg-cyan-300 px-4 font-semibold text-slate-950">{pending ? "Uploading…" : result.status === "unavailable" ? "Check or finish logo upload" : "Upload company logo"}</button></form>;
}
