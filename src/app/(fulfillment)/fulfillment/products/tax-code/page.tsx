import Link from "next/link";
import {z} from "zod";
import {randomUUID} from "node:crypto";
import {notFound} from "next/navigation";
import {getFulfillmentAccessSession} from "@/lib/fulfillment-access/data";
import {readTaxSetup} from "@/lib/fulfillment-tax/setup";
import {ProductTaxCode,readStripeProductTaxCodes} from "@/lib/fulfillment-tax/product-codes";
import {ProductTaxCodeForm} from "./form";
export const dynamic="force-dynamic";
export default async function ProductTaxCodePage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const p=z.object({client:z.uuid(),product:z.uuid(),provider:z.uuid().optional()}).safeParse(await searchParams);if(!p.success)notFound();const q=p.data;
 const {client}=await getFulfillmentAccessSession(),read=await client.rpc("read_fulfillment_product_tax_code",{p_tenant:q.client,p_product:q.product}),current=ProductTaxCode.safeParse(read.data);
 if(read.error||!current.success||current.data.tenant_id!==q.client||current.data.product_id!==q.product)notFound();
 const setup=await readTaxSetup(q.client),provider=q.provider??setup.profile.stripe_provider_id;
 let codes:Awaited<ReturnType<typeof readStripeProductTaxCodes>>|null=null;
 if(provider&&setup.providers.some(v=>v.id===provider)){try{codes=await readStripeProductTaxCodes(q.client,provider);}catch{/* The saved choice remains unchanged when the connection is unavailable. */}}
 return <main className="mx-auto max-w-3xl p-4 text-slate-100 sm:p-7"><Link className="inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/products/category?client=${q.client}&product=${q.product}`}>Back to product settings</Link><h1 className="mt-4 text-3xl font-semibold">Automatic tax category</h1><p className="mt-3 text-sm text-slate-300">Choose the description Stripe Tax should use for this product. Its medical or regulatory classification and inventory counts remain separate.</p>{current.data.label?<p className="mt-3">Saved category: {current.data.label}</p>:null}
 {codes&&provider?<ProductTaxCodeForm current={current.data} codes={codes} provider={provider} request={randomUUID()}/>:<section className="mt-6 rounded-xl border border-slate-600 p-5"><p className="text-sm">Connect this company's Stripe account to load the available descriptions. Manual tax settings remain available.</p>{setup.providers.map(v=><Link key={v.id} className="mt-3 block min-h-11 py-3 text-cyan-200 underline" href={`/fulfillment/products/tax-code?client=${q.client}&product=${q.product}&provider=${v.id}`}>{v.name} · {v.environment}</Link>)}<Link className="mt-3 block min-h-11 py-3 text-cyan-200 underline" href={`/fulfillment/tax?client=${q.client}`}>Business tax settings</Link></section>}</main>;
}
