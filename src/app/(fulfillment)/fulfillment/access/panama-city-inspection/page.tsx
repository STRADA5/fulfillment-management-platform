import Link from "next/link";
import { notFound } from "next/navigation";
import { readPanamaInspectionGrant } from "@/lib/fulfillment-access/panama-inspection";
import { PanamaInspectionGrantForm } from "./grant-form";

export default async function PanamaInspectionPage() {
  const review = await readPanamaInspectionGrant();
  if (review.status === "hidden") notFound();

  return <main className="min-h-screen bg-[#031221] px-5 py-8 text-slate-100">
    <div className="mx-auto grid max-w-2xl gap-5">
      <Link href="/fulfillment/access" className="w-fit text-sm text-cyan-200 underline">Access and teams</Link>
      <h1 className="text-3xl font-semibold">Grant independent inspection</h1>
      <section aria-label="Inspection scope" className="grid gap-5 rounded-xl border border-slate-700 bg-slate-900 p-5">
        <dl className="grid gap-3 sm:grid-cols-3">
          <div><dt className="text-sm text-slate-300">Inspector</dt><dd className="font-semibold">Heaven</dd></div>
          <div><dt className="text-sm text-slate-300">Stock owner</dt><dd className="font-semibold">Strada Vitality</dd></div>
          <div><dt className="text-sm text-slate-300">Warehouse</dt><dd className="font-semibold">Panama City</dd></div>
        </dl>
        <p className="text-sm text-slate-300">Heaven can record independent inspection of completed kits in this scope. The grant adds no assembly, stock release, or transfer permissions.</p>
        {review.status === "ready" ? <PanamaInspectionGrantForm /> :
          <p role="alert" className="text-amber-200">The current owner, custody relationship, or Viewer assignment could not be verified. Refresh and review access.</p>}
      </section>
    </div>
  </main>;
}
