import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PrintPackingSlipButton } from "@/components/dashboard/print-packing-slip-button";
import { FulfillmentPackingSheet } from "@/components/fulfillment-operations/packing-sheet";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
import { PackingSheetSchema } from "@/lib/fulfillment-operations/packing-sheet";

export default async function PackingSheetPage({ params }: { params: Promise<{ tenantId: string; orderId: string }> }) {
  const { tenantId, orderId } = await params;
  if (!z.uuid().safeParse(tenantId).success || !z.uuid().safeParse(orderId).success) notFound();
  const { client } = await getFulfillmentSession();
  const { data, error } = await client.rpc("read_fulfillment_packing_sheet", { p_tenant: tenantId, p_order: orderId });
  if (error?.code === "42501") notFound();
  const back = `/fulfillment/${tenantId}/orders`;
  if (error?.code === "23514") return <main className="mx-auto max-w-3xl p-6"><Link href={back} className="underline">Back to orders</Link><h1 className="mt-5 text-2xl font-semibold">Order is not released for packing</h1><p className="mt-3">Confirm payment and resolve any order hold before printing its packing sheet.</p></main>;
  if (error) throw new Error("The packing sheet could not be loaded. Refresh and try again.");
  const sheet = PackingSheetSchema.parse(data);
  return <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6 print:max-w-none print:p-0"><div className="flex flex-wrap items-center justify-between gap-4 print:hidden"><Link href={back} className="inline-flex min-h-11 items-center underline">Back to orders</Link><Link className="inline-flex min-h-11 items-center underline" href={`/fulfillment/packing?client=${tenantId}&order=${orderId}`}>Verify scanned packages</Link><PrintPackingSlipButton /></div><FulfillmentPackingSheet sheet={sheet} /></main>;
}
