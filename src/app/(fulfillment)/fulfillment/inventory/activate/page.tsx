import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {readReceivingSetup,ReceivingUnavailable} from '@/lib/fulfillment-inventory/receiving';
import {OpeningActivationForm} from './form';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {OpeningActivationFile} from '@/lib/fulfillment-inventory/opening-activation-contracts';
export const dynamic='force-dynamic';
export default async function OpeningActivationPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=z.object({client:z.uuid()}).safeParse(await searchParams);if(!q.success)notFound();
 try{
  const setup=await readReceivingSetup(q.data.client);
  const {client}=await getFulfillmentAccessSession();
  const response=await client.rpc('read_prepared_opening_inventory_source',{p_owner:q.data.client});
  const envelope=z.object({owner_tenant_id:z.uuid(),source:OpeningActivationFile.nullable(),stock_changed:z.literal(false)}).safeParse(response.data);
  const prepared=!response.error&&envelope.success&&envelope.data.owner_tenant_id===q.data.client&&envelope.data.source?.owner===q.data.client?envelope.data.source:null;
  return <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-7"><Link className="inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/inventory/opening-counts?client=${q.data.client}`}>Back to inventory review</Link><h1 className="text-3xl font-semibold">Release reviewed opening inventory</h1><p className="text-sm leading-relaxed text-slate-300">Use your prepared counts and lot labels. Each released entry is received and recorded once, with its product, package size, expiration and review. Review any product requirements before making it available to order.</p><OpeningActivationForm owner={q.data.client} sources={setup.sources} initial={prepared}/></main>;
 }catch(e){if(e instanceof ReceivingUnavailable&&e.reason==='denied')notFound();return <main className="p-7"><h1 className="text-2xl font-semibold">Opening inventory</h1><p role="alert" className="mt-5 text-amber-200">Inventory release setup could not be verified. No stock was posted.</p></main>;}
}
