import Link from "next/link";
import { notFound } from "next/navigation";
import { readPanamaReceivingGrant } from "@/lib/fulfillment-access/panama-receiving";
import { PanamaQualityManagerActive, PanamaQualityManagerGrantForm, PanamaReceivingGrantForm } from "./grant-form";

export default async function PanamaReceivingPage() {
  const review = await readPanamaReceivingGrant();
  if (review.status === "hidden") notFound();

  return <main className="min-h-screen bg-[#031221] px-5 py-8 text-slate-100">
    <div className="mx-auto grid max-w-2xl gap-5">
      <Link href="/fulfillment/access" className="w-fit text-sm text-cyan-200 underline">Access and teams</Link>
      <h1 className="text-3xl font-semibold">Panama City receiving access</h1>
      <section aria-label="Receiving access scope" className="grid gap-5 rounded-xl border border-slate-700 bg-slate-900 p-5">
        {review.status === "ready" ? <>
          <p>Assign the Receiver role at the Panama City warehouse to your existing Strada Fulfillment manager membership.</p>
          <PanamaReceivingGrantForm />
        </> : review.status === "active" ? <>
          <p role="status" className="text-emerald-200">Receiver access is active for your owner sign-in at Panama City.</p>
          {review.upgrade ? <PanamaQualityManagerGrantForm /> : null}
        </> : review.status === "manager" ? <PanamaQualityManagerActive qualityUrl={review.qualityUrl} /> :
          <p role="alert" className="text-amber-200">The approved membership, warehouse, or current assignment could not be verified.</p>}
      </section>
    </div>
  </main>;
}
