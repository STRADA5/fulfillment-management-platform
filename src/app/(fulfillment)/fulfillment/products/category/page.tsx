import Link from "next/link";
import {randomUUID} from "node:crypto";
import {notFound} from "next/navigation";
import {z} from "zod";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {ProductCategorySettings} from "@/lib/fulfillment-inventory/categories";
import {ItemCategoryForm} from "./form";
export const dynamic="force-dynamic";
export default async function ProductCategoryPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=z.object({client:z.uuid(),product:z.uuid()}).safeParse(await searchParams);if(!q.success)notFound();
 const {client}=await getFulfillmentSession();
 const response=await client.rpc("read_fulfillment_item_settings",{p_tenant:q.data.client,p_product:q.data.product});
 if(response.error?.code==="42501")notFound();
 const settings=ProductCategorySettings.safeParse(response.data);
 const valid=!response.error&&settings.success&&settings.data.tenant_id===q.data.client&&settings.data.product_id===q.data.product;
 const automaticLink=valid?<p className="mt-5"><Link className="inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/products/tax-code?client=${q.data.client}&product=${q.data.product}`}>Choose automatic tax category</Link></p>:null;
 return <main className="mx-auto max-w-3xl p-4 text-slate-100 sm:p-7"><Link href={`/fulfillment/products?client=${q.data.client}`} className="inline-flex min-h-11 items-center text-cyan-200 underline">Back to products</Link><h1 className="mt-4 text-3xl font-semibold">Product category & tax</h1>{valid&&settings.success?<ItemCategoryForm key={`${q.data.product}:${settings.data.version}:${settings.data.category_id}`} settings={settings.data} request={randomUUID()}/>:<p role="alert" className="mt-6 text-amber-200">Product settings are unavailable. No settings were changed.</p>}{automaticLink}</main>;
}
