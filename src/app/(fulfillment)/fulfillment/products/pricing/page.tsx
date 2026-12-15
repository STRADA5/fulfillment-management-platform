import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {PackTierPriceForm} from '@/components/fulfillment-operations/pack-tier-price-form';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {readPackTierPrice,readPackTierPriceEvent,PackTierPriceUnavailable} from '@/lib/fulfillment-inventory/pack-tier-price';
import type {PackTierPriceSnapshot,PackTierPriceState} from '@/lib/fulfillment-inventory/pack-tier-price-contracts';
export const dynamic='force-dynamic';
export default async function PackTierPricePage({searchParams}:{searchParams:Promise<{client?:string;variant?:string;event?:string}>}) {
 const q=await searchParams,[session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=workspaces.find(w=>w.id===q.client)??null;
 let snapshot:PackTierPriceSnapshot|null=null,saved:PackTierPriceState['saved'],unavailable='Select an existing pack in an authorized business. No price is approved.';
 if(workspace&&z.uuid().safeParse(q.variant).success&&(!q.event||z.uuid().safeParse(q.event).success))try{
  if(q.event){const event=await readPackTierPriceEvent(workspace.id,q.variant!,q.event);snapshot=event.snapshot;saved=event.result;}
  else snapshot=await readPackTierPrice(workspace.id,q.variant!);
 }catch(error){if(!(error instanceof PackTierPriceUnavailable))throw error;
  unavailable=error.reason==='missing'?'Pack tier price setup is not installed. Hosted installation needs separate approval.':error.reason==='pricing'?
   'An already approved organization-tier business basis is required. This screen cannot replace missing setup or switch pricing modes.':error.reason==='denied'?
   'Current business-admin, catalog and pricing permissions are required. No access is granted here.':error.reason==='recorded'?
   'An initial price approval already exists. Do not overwrite it or start another request. Use your saved evidence link; price replacement is not supported here.':'The current pack or saved evidence could not be verified. Keep any unresolved price review and retry key unchanged.';
 }
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link href={workspace?`/fulfillment/products?client=${workspace.id}`:'/fulfillment'} className="inline-block min-h-11 py-3 text-cyan-300 underline">Back to products and SKUs</Link>
   <h1 className="mt-3 text-3xl font-semibold">Pack tier pricing</h1><p className="mt-3 text-sm text-slate-300">Record the exact supplied price and ordering rules for this package. Missing Tier 3 stays unavailable; publication, inventory and buyer assignment remain separate.</p>
   <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><PackTierPriceForm key={JSON.stringify([q.client,q.variant,q.event])} snapshot={snapshot} initialSaved={saved} initialRequestId={randomUUID()} unavailable={unavailable}/></section>
  </div>
 </OperationsShell>;
}
