import Link from "next/link";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getCustomerApprovalSession } from "@/lib/customer-portal/access-approval";
import { PilotOfferApprovalForm } from "./form";

const querySchema = z.object({ client: z.uuid(), account: z.uuid() });
const packSchema = z.object({
  sku: z.string().min(1),
  unit_price_cents: z.number().int().positive(),
  maximum_quantity: z.literal(1),
});
const snapshotSchema = z.object({
  owner_id: z.uuid(),
  account_id: z.uuid(),
  actor_id: z.uuid(),
  location_id: z.uuid(),
  account_name: z.string().min(1),
  policy_context: z.object({
    binding: z.object({ dependencies: z.object({ source_context: z.object({ name: z.string().min(1) }) }) }),
  }),
  six: packSchema.extend({ size: z.literal(6) }),
  twelve: packSchema.extend({ size: z.literal(12) }),
  shipping_cents: z.number().int().nonnegative(),
  tax_cents: z.literal(0),
});
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export const dynamic = "force-dynamic";

export default async function PilotOffersPage({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const query = querySchema.safeParse(await searchParams);
  let review: { view: z.infer<typeof snapshotSchema>; original: string } | null = null;
  if (query.success) {
    try {
      const { client, user } = await getCustomerApprovalSession();
      const response = await client.rpc("private_pilot_offer_approval", {
        p_owner: query.data.client,
        p_account: query.data.account,
        p_request: null,
        p_snapshot: null,
      });
      const view = snapshotSchema.parse(response.data);
      if (!response.error && view.owner_id === query.data.client &&
          view.account_id === query.data.account && view.actor_id === user.id) {
        review = { view, original: JSON.stringify(response.data) };
      }
    } catch {
      // Missing prerequisites and denied reads leave the approval unavailable.
    }
  }

  return <main className="min-h-screen bg-[#031221] px-5 py-8 text-slate-100">
    <div className="mx-auto grid max-w-2xl gap-5">
      <Link href={query.success ? `/fulfillment/buyers?client=${query.data.client}` : "/fulfillment"} className="text-cyan-200 underline">Back to customer portal management</Link>
      <h1 className="text-3xl font-semibold">Private pilot offers</h1>
      {review ? <section className="grid gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="text-xl font-semibold">{review.view.account_name} · Tier 2</h2>
        <p>{review.view.policy_context.binding.dependencies.source_context.name} · One qualifying kit minimum per order</p>
        <ul className="grid gap-2">
          {[review.view.six, review.view.twelve].map(pack => <li key={pack.sku}>
            {pack.sku} · Kit of {pack.size} · {money(pack.unit_price_cents)} · One package maximum
          </li>)}
        </ul>
        <p>One of each with {money(review.view.shipping_cents)} shipping and {money(review.view.tax_cents)} tax totals{" "}
          {money(review.view.six.unit_price_cents + review.view.twelve.unit_price_cents + review.view.shipping_cents)}.</p>
        <p className="text-sm text-slate-300">Approval makes the two offers eligible for this buyer account. The buyer submits the unpaid request separately.</p>
        <PilotOfferApprovalForm request={randomUUID()} snapshot={review.original} />
      </section> : <p role="alert" className="text-amber-200">Offer review is unavailable. Check the registered pilot scope, buyer access, product publication, and Tier 2 price terms.</p>}
    </div>
  </main>;
}
