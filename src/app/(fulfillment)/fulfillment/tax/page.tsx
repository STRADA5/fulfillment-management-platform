import Link from "next/link";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import {notFound} from "next/navigation";
import {readTaxSetup,readTaxReporting,requestedManualTaxDefault} from "@/lib/fulfillment-tax/setup";
import {TaxSettingsForm} from "./form";
export const dynamic="force-dynamic";
export default async function TaxSettingsPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=z.object({client:z.uuid()}).safeParse(await searchParams);if(!q.success)notFound();
 const setup=await readTaxSetup(q.data.client);
 let reporting:Awaited<ReturnType<typeof readTaxReporting>>|null=null;
 try{reporting=await readTaxReporting(q.data.client);}catch{/* A failed read is not an empty successful report. */}
 const states={awaiting_payment:"Awaiting confirmed payment",pending:"Tax report pending",refund_pending:"Refund update pending",current:"Tax report current",review_required:"Needs tax-report review"};
 return <main className="mx-auto max-w-4xl p-4 text-slate-100 sm:p-7"><Link href={`/fulfillment/${q.data.client}/settings`} className="inline-flex min-h-11 items-center text-cyan-200 underline">Back to business settings</Link><h1 className="mt-4 text-3xl font-semibold">Tax settings</h1><p className="mt-3 text-sm text-slate-300">Choose manual rates or automatic calculation for this business. Previous orders keep their original tax totals.</p><TaxSettingsForm key={`${setup.tenant_id}:${setup.profile.version}`} setup={setup} request={randomUUID()} draftDefault={requestedManualTaxDefault(q.data.client)}/><p className="mt-6 text-sm"><Link className="inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/products?client=${q.data.client}`}>Review product tax categories</Link></p><section className="mt-8 rounded-xl border border-slate-600 p-4"><h2 className="text-lg font-semibold">Automatic tax reporting</h2><p className="mt-2 text-sm text-slate-300">Confirmed payments and refunds are reported separately from taking payment.</p>{reporting===null?<p className="mt-3 text-sm text-amber-200">Reporting status is unavailable. No report has been assumed complete.</p>:reporting.length?<ul className="mt-4 grid gap-3">{reporting.map(r=><li key={r.job_id} className="flex flex-wrap justify-between gap-2 text-sm"><span>{r.order_number}</span><span>{states[r.state]}</span></li>)}</ul>:<p className="mt-3 text-sm text-slate-300">No automatic-tax orders yet.</p>}</section></main>;
}
